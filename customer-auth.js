'use strict';
const crypto=require('crypto');
const {promisify}=require('util');
const net=require('net');
const scrypt=promisify(crypto.scrypt);
module.exports=function customerAuth(pool){
 const sessions=new Map(), attempts=new Map();
 const normalize=value=>{if(typeof value!=='string')return '';let s=value.trim().replace(/[\s()-]/g,'');if(s.startsWith('+62'))s='0'+s.slice(3);else if(s.startsWith('62'))s='0'+s.slice(2);return /^08\d{8,13}$/.test(s)?s:'';};
 const cookie=req=>(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('dline_customer='))?.slice(15);
 function session(req){const key=cookie(req),s=sessions.get(key);if(!s||s.expires<=Date.now()){if(key)sessions.delete(key);return null;}return s;}
 async function init(){await pool.query("CREATE TABLE IF NOT EXISTS customer_accounts (id BIGSERIAL PRIMARY KEY, phone VARCHAR(16) NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");}
 async function encode(password){const salt=crypto.randomBytes(16).toString('hex');return salt+':'+(await scrypt(password,salt,64)).toString('hex');}
 async function verify(password,stored){if(typeof password!=='string'||password.length>128||!/^([a-f0-9]{32}):([a-f0-9]{128})$/.test(stored||''))return false;const [salt,hash]=stored.split(':');return crypto.timingSafeEqual(await scrypt(password,salt,64),Buffer.from(hash,'hex'));}
 const passOK=p=>typeof p==='string'&&p.length>=10&&p.length<=128;
 function limit(req){const remote=(req.socket.remoteAddress||'').replace(/^::ffff:/,''),forwarded=String(req.headers['x-forwarded-for']||'').split(',')[0].trim(),key=remote==='172.17.0.1'&&net.isIP(forwarded)?forwarded:remote,now=Date.now();if(attempts.size>5000)for(const [k,v] of attempts)if(v.until<=now)attempts.delete(k);let entry=attempts.get(key);if(!entry||entry.until<=now){entry={count:0,until:now+900000};attempts.set(key,entry);}entry.count++;return entry.count<=20;}
 async function handle(req,res,p,body,json){
  if(p==='/api/customer/session'&&req.method==='GET'){const s=session(req);json(res,200,{phone:s?.phone||null});return true;}
  if(p==='/api/customer/logout'&&req.method==='POST'){sessions.delete(cookie(req));json(res,200,{ok:true},{'Set-Cookie':'dline_customer=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0'});return true;}
  if(!['/api/customer/register','/api/customer/login'].includes(p)||req.method!=='POST')return false;
  if(!limit(req)){json(res,429,{error:'Terlalu banyak percobaan. Coba lagi dalam 15 menit.'});return true;}
  const d=await body(req),phone=normalize(d.phone);if(!phone||!passOK(d.password)){json(res,400,{error:'Isi nomor WhatsApp Indonesia dan kata sandi 10–128 karakter.'});return true;}
  let account;
  if(p.endsWith('/register')){const ph=await encode(d.password);try{const q=await pool.query('INSERT INTO customer_accounts(phone,password_hash) VALUES($1,$2) RETURNING id,phone',[phone,ph]);account=q.rows[0];}catch(e){if(e.code==='23505'){json(res,409,{error:'Nomor sudah terdaftar. Silakan masuk.'});return true;}throw e;}}
  else{const q=await pool.query('SELECT id,phone,password_hash FROM customer_accounts WHERE phone=$1',[phone]);account=q.rows[0];if(!account||!await verify(d.password,account.password_hash)){json(res,401,{error:'Nomor atau kata sandi salah.'});return true;}}
  const old=cookie(req);if(old)sessions.delete(old);const id=crypto.randomBytes(32).toString('hex');sessions.set(id,{id:account.id,phone:account.phone,expires:Date.now()+28800000});json(res,200,{phone:account.phone},{'Set-Cookie':`dline_customer=${id}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`});return true;
 }
 return {init,handle,session,normalize};
};
