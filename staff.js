'use strict';
const crypto=require('crypto');
const {promisify}=require('util');
const scrypt=promisify(crypto.scrypt);
module.exports=function staff(pool,sessions){
 const token=()=>crypto.randomBytes(32).toString('hex');
 const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
 const passwordOK=p=>typeof p==='string'&&p.length>=10&&p.length<=128;
 const usernameOK=u=>typeof u==='string'&&/^[a-z0-9_.-]{3,32}$/.test(u);
 async function encode(p){const salt=crypto.randomBytes(16).toString('hex');const key=await scrypt(p,salt,64);return salt+':'+key.toString('hex');}
 async function verify(p,stored){if(typeof p!=='string'||p.length>128||typeof stored!=='string'||!/^([a-f0-9]{32}):([a-f0-9]{128})$/.test(stored))return false;const [salt,hex]=stored.split(':');const got=await scrypt(p,salt,64);return crypto.timingSafeEqual(got,Buffer.from(hex,'hex'));}
 const cookie=req=>(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('dline_session='))?.slice(14);
 function session(req){return req.staffSession||null;}
 async function revoke(id){await pool.query('DELETE FROM staff_sessions WHERE account_id=$1',[id]);for(const [key,s] of sessions)if(s.accountId===id)sessions.delete(key);}
 async function authorize(req){const id=cookie(req);if(!id||!/^[a-f0-9]{64}$/.test(id))return;const r=await pool.query('SELECT a.id,a.role,a.display_name,a.driver_identity FROM staff_sessions s JOIN staff_accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>NOW() AND a.enabled AND s.password_hash=a.password_hash',[hash(id)]);if(r.rowCount){const a=r.rows[0];req.staffSession={role:a.role,accountId:a.id,name:a.display_name,driverIdentity:a.driver_identity};}}
 async function init(){await pool.query("CREATE TABLE IF NOT EXISTS staff_accounts (id BIGSERIAL PRIMARY KEY, username VARCHAR(32) NOT NULL UNIQUE, display_name VARCHAR(80) NOT NULL, role VARCHAR(10) NOT NULL CHECK(role IN ('admin','driver')), password_hash TEXT NOT NULL, driver_identity CHAR(64) NOT NULL UNIQUE, enabled BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS staff_single_admin ON staff_accounts ((role)) WHERE role='admin'");await pool.query("CREATE TABLE IF NOT EXISTS staff_sessions (token_hash CHAR(64) PRIMARY KEY, account_id BIGINT NOT NULL REFERENCES staff_accounts(id) ON DELETE CASCADE, password_hash TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL)");}
 async function handle(req,res,p,body,json){
  if(p==='/api/staff/setup-status'&&req.method==='GET'){const r=await pool.query("SELECT EXISTS(SELECT 1 FROM staff_accounts WHERE role='admin') AS ready");json(res,200,{ready:r.rows[0].ready});return true;}
  if(p==='/api/staff/bootstrap'&&req.method==='POST'){
   const d=await body(req),u=typeof d.username==='string'?d.username.trim().toLowerCase():'',n=typeof d.name==='string'?d.name.trim():'';
   if(!usernameOK(u)||!passwordOK(d.password)||n.length<2||n.length>80){json(res,400,{error:'Nama minimal 2 karakter, nama pengguna 3–32 karakter, dan kata sandi minimal 10 karakter.'});return true;}
   const old=typeof d.oldPassword==='string'?Buffer.from(d.oldPassword):Buffer.alloc(0),expected=Buffer.from(process.env.DLINE_ADMIN_PASSWORD||'');
   const key='bootstrap:'+req.socket.remoteAddress,now=Date.now(),entry=bootstrapAttempts.get(key);if(entry&&entry.until>now&&entry.count>=8){json(res,429,{error:'Terlalu banyak percobaan. Coba lagi dalam 15 menit.'});return true;}
   if(!expected.length||old.length!==expected.length||!crypto.timingSafeEqual(old,expected)){const e=entry&&entry.until>now?entry:{count:0,until:now+900000};e.count++;bootstrapAttempts.set(key,e);json(res,401,{error:'Kata sandi admin lama salah.'});return true;}
   const ph=await encode(d.password);try{await pool.query("WITH created AS (INSERT INTO staff_accounts(username,display_name,role,password_hash,driver_identity) VALUES($1,$2,'admin',$3,$4) RETURNING id), cleared AS (DELETE FROM push_subscriptions WHERE role IN ('admin','driver') AND EXISTS (SELECT 1 FROM created)) SELECT id FROM created",[u,n,ph,token()]);}catch(e){if(e.code==='23505'){json(res,409,{error:'Akun admin sudah dibuat atau nama pengguna telah dipakai.'});return true;}throw e;}
   sessions.clear();bootstrapAttempts.delete(key);json(res,201,{ok:true});return true;
  }
  if((p==='/api/login'||p==='/api/staff/app-login')&&req.method==='POST'){
   const d=await body(req),r=d.role,u=typeof d.username==='string'?d.username.trim().toLowerCase():'';if(!['admin','driver'].includes(r)){json(res,400,{error:'Peran tidak valid'});return true;}
   const key=req.socket.remoteAddress+':'+r,now=Date.now(),e=loginAttempts.get(key);if(e&&e.until>now&&e.count>=8){json(res,429,{error:'Terlalu banyak percobaan. Coba lagi dalam 15 menit.'});return true;}
   const q=await pool.query('SELECT id,username,display_name,role,password_hash,driver_identity,enabled FROM staff_accounts WHERE username=$1 AND role=$2',[u,r]);const a=q.rows[0];
   if(!a||!a.enabled||!(await verify(d.password,a.password_hash))){const n=e&&e.until>now?e:{count:0,until:now+900000};n.count++;loginAttempts.set(key,n);json(res,401,{error:'Nama pengguna atau kata sandi salah.'});return true;}
   loginAttempts.delete(key);const id=token(),old=cookie(req);if(old&&/^[a-f0-9]{64}$/.test(old))await pool.query('DELETE FROM staff_sessions WHERE token_hash=$1',[hash(old)]);await pool.query("INSERT INTO staff_sessions(token_hash,account_id,password_hash,expires_at) VALUES($1,$2,$3,NOW()+INTERVAL '10 years')",[hash(id),a.id,a.password_hash]);json(res,200,p==='/api/staff/app-login'?{role:a.role,name:a.display_name,token:id}:{role:a.role,name:a.display_name},{'Set-Cookie':`dline_session=${id}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=315360000`});return true;
  }
  if(['/api/staff/app-session','/api/staff/app-restore'].includes(p)&&req.method==='POST'){
   const d=await body(req),id=d.token;if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)){json(res,401,{error:'Sesi tidak valid.'});return true;}
   const check={headers:{cookie:`dline_session=${id}`}};await authorize(check);if(!session(check)){json(res,401,{error:'Sesi sudah berakhir. Silakan masuk kembali.'});return true;}
   if(p==='/api/staff/app-session'){json(res,200,{role:check.staffSession.role,name:check.staffSession.name});return true;}
   res.writeHead(303,{'Location':'/pesan','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Set-Cookie':`dline_session=${id}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=315360000`});res.end();return true;
  }
  if(p==='/api/staff/session'&&req.method==='GET'){const s=session(req);json(res,200,{role:s?.role||null,name:s?.name||null});return true;}
  if(p.startsWith('/api/staff/drivers')){
   const s=session(req);if(!s||s.role!=='admin'||!s.accountId){json(res,401,{error:'Masuk sebagai admin.'});return true;}
   if(p==='/api/staff/drivers'&&req.method==='GET'){const q=await pool.query("SELECT id,username,display_name,enabled FROM staff_accounts WHERE role='driver' ORDER BY id DESC");json(res,200,{drivers:q.rows});return true;}
   if(p==='/api/staff/drivers'&&req.method==='POST'){const d=await body(req),u=typeof d.username==='string'?d.username.trim().toLowerCase():'',n=typeof d.name==='string'?d.name.trim():'';if(!usernameOK(u)||!passwordOK(d.password)||n.length<2||n.length>80){json(res,400,{error:'Isi nama, nama pengguna 3–32 karakter, dan kata sandi minimal 10 karakter.'});return true;}const ph=await encode(d.password);try{await pool.query("INSERT INTO staff_accounts(username,display_name,role,password_hash,driver_identity) VALUES($1,$2,'driver',$3,$4)",[u,n,ph,token()]);}catch(e){if(e.code==='23505'){json(res,409,{error:'Nama pengguna sudah dipakai.'});return true;}throw e;}json(res,201,{ok:true});return true;}
   if(p==='/api/staff/drivers/update'&&req.method==='POST'){const d=await body(req);if(!/^\d+$/.test(String(d.id))||!['disable','enable','reset'].includes(d.action)||(d.action==='reset'&&!passwordOK(d.password))){json(res,400,{error:'Permintaan tidak valid.'});return true;}const q=await pool.query("SELECT id,driver_identity FROM staff_accounts WHERE id=$1 AND role='driver'",[d.id]);if(!q.rowCount){json(res,404,{error:'Akun tidak ditemukan.'});return true;}const a=q.rows[0];if(d.action==='reset'){const ph=await encode(d.password);await pool.query('UPDATE staff_accounts SET password_hash=$1 WHERE id=$2',[ph,a.id]);}else await pool.query('UPDATE staff_accounts SET enabled=$1 WHERE id=$2',[d.action==='enable',a.id]);if(d.action!=='enable'){await revoke(a.id);await pool.query("DELETE FROM push_subscriptions WHERE role='driver' AND driver_hash=$1",[hash(a.driver_identity)]);}json(res,200,{ok:true});return true;}
  }
  return false;
 }
 const bootstrapAttempts=new Map(),loginAttempts=new Map();
 return {init,handle,session,authorize};
};
