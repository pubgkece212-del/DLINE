const http = require('http');
const fs = require('fs');
const path = require('path');
const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'] };
http.createServer((req, res) => {
  const item = files[new URL(req.url, 'http://localhost').pathname];
  if (!item) { res.writeHead(404); return res.end('Tidak ditemukan'); }
  fs.readFile(path.join(__dirname, item[0]), (err, data) => {
    if (err) { res.writeHead(500); return res.end('Terjadi kesalahan'); }
    res.writeHead(200, { 'Content-Type': item[1], 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  });
}).listen(Number(process.env.PORT || process.env.SERVER_PORT || 10807), '0.0.0.0', () => console.log('Website listening'));
