import puppeteer from 'puppeteer-core';
const out = process.argv[2];
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
const views = { desktop: { width: 1366, height: 768, deviceScaleFactor: 1 }, mobile: { width: 412, height: 823, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true } };
for (const [vn, vp] of Object.entries(views)) for (const [pn, path] of [['home', '/'], ['products', '/products'], ['detail', '/products/nike-air-velocity-1']]) for (const [ver, port] of [['old', 3101], ['new', 3102]]) {
  const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport(vp);
  await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await p.goto(`http://127.0.0.1:${port}${path}`, { waitUntil: 'networkidle0' });
  await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 80)); } window.scrollTo(0, 0); });
  await p.waitForNetworkIdle({ idleTime: 500 }); await new Promise(r => setTimeout(r, 1500));
  // Ảnh thực sự được chọn: currentSrc + kích thước hiển thị/tự nhiên (đủ nét hay không)
  const picked = await p.$$eval('img', a => a.slice(0, 40).map(i => ({ cur: i.currentSrc.replace(location.origin, ''), css: Math.round(i.getBoundingClientRect().width), nat: i.naturalWidth })));
  await p.screenshot({ path: `${out}/${vn}-${pn}-${ver}.png`, fullPage: true });
  const dpr = vp.deviceScaleFactor; const soft = picked.filter(x => { const m = x.cur.match(/-(\d+)\.[0-9a-f]{10}\.webp$/); if (!m) return false; const w = +m[1]; return w < x.css * dpr * 0.98 && w < 900; });
  console.log(`${vn} ${pn} ${ver}: imgs=${picked.length} undersized=${soft.length} ${soft.slice(0,3).map(s=>s.cur.split('/').pop()+'@'+s.css+'css/'+s.nat).join(' ')}`);
  await ctx.close();
}
await b.close();
