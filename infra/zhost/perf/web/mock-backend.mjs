import http from 'node:http'; import fs from 'node:fs';
const rec = JSON.parse(fs.readFileSync('/m/api-recorded.json', 'utf8'));
http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x'); let hit = rec[u.pathname + u.search] || rec[u.pathname];
  if (!hit) { const k = Object.keys(rec).find(k => k.split('?')[0] === u.pathname); hit = k && rec[k]; }
  if (u.pathname === '/api/health/live' || u.pathname === '/api/health') hit = { status: 200, ct: 'application/json', body: '{"ok":true}' };
  if (!hit) { s.writeHead(404, { 'content-type': 'application/json' }); return s.end('{"error":"not recorded"}'); }
  s.writeHead(hit.status, { 'content-type': hit.ct }); s.end(hit.body);
}).listen(4000, '0.0.0.0', () => console.log('mock on 4000'));
