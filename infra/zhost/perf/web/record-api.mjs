// Ghi lại các phản hồi JSON /api/* công khai (khách ẩn danh) khi duyệt vài trang, để mock backend cục bộ.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const BASE = 'https://sneakerstore.duonghieuduc.id.vn';
const out = process.argv[2];
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
const p = await b.newPage();
const rec = {};
p.on('response', async r => {
  const u = new URL(r.url());
  if (u.origin !== BASE || !u.pathname.startsWith('/api/')) return;
  try { const body = await r.text(); rec[u.pathname + u.search] = { status: r.status(), ct: r.headers()['content-type'] || 'application/json', body }; } catch {}
});
for (const path of ['/', '/products', '/products/nike-air-velocity-1', '/categories/giay-chay-bo']) {
  await p.goto(BASE + path, { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 800));
}
// SSR-only endpoints (the browser never calls them): fetch them in page context, same origin.
for (const ep of ['/api/storefront/home', '/api/storefront/filters', '/api/storefront/products/nike-air-velocity-1', '/api/storefront/categories/giay-chay-bo', '/api/storefront/settings']) {
  const r = await p.evaluate(async ep => { const x = await fetch(ep, { credentials: 'omit' }); return { status: x.status, ct: x.headers.get('content-type'), body: await x.text() }; }, ep);
  rec[ep] = r;
}
fs.writeFileSync(out, JSON.stringify(rec, null, 1));
console.log(Object.entries(rec).map(([k, v]) => `${v.status} ${k} ${v.body.length}B`).join('\n'));
await b.close();
