// Đo hiệu năng website public bằng Chrome thật (headless), lạnh/nóng, nhiều lượt.
// node measure.mjs <label> <runs> <outDir>
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE || 'https://sneakerstore.duonghieuduc.id.vn';
const label = process.argv[2] || 'before';
const RUNS = Number(process.argv[3] || 5);
const outDir = process.argv[4] || '.';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const ONLY = process.env.PROFILE;
const PROFILES0 = {
  desktop: { viewport: { width: 1366, height: 768, deviceScaleFactor: 1 }, mobile: false, throttle: null },
  // Mạng cố định để so sánh trước/sau công bằng: ~ "4G chậm" của Lighthouse (1,6 Mbps, RTT 150 ms), CPU x4
  mobile4g: { viewport: { width: 412, height: 823, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true }, mobile: true,
    throttle: { latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 }, cpu: 4 },
};

const PROFILES = ONLY ? { [ONLY]: PROFILES0[ONLY] } : PROFILES0;
const pages = (process.env.PAGES || 'home,products').split(',').map(p => p === 'home' ? '/' : '/' + p);

const OBS = `
  window.__lcp = 0; window.__lcpEl = ''; window.__cls = 0;
  new PerformanceObserver(l => { for (const e of l.getEntries()) { window.__lcp = e.startTime; window.__lcpEl = (e.element && (e.element.currentSrc || e.element.src || e.element.tagName)) || e.url || ''; } })
    .observe({ type: 'largest-contentful-paint', buffered: true });
  window.__ls = []; new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; if (e.value > 0.005) window.__ls.push({ t: Math.round(e.startTime), v: +e.value.toFixed(4), y: Math.round(window.scrollY), src: e.sources.map(x => x.node ? (x.node.nodeName + '.' + String(x.node.className || '').slice(0, 60) + ' y' + Math.round(x.previousRect.y) + '->' + Math.round(x.currentRect.y) + ' h' + Math.round(x.previousRect.height) + '->' + Math.round(x.currentRect.height)) : '?') }); } })
    .observe({ type: 'layout-shift', buffered: true });
`;

async function loadOnce(page, client, url, headersByUrl) {
  headersByUrl.clear();
  const t0 = Date.now();
  const resp = await page.goto(url, { waitUntil: 'networkidle0', timeout: 90000 });
  const wall = Date.now() - t0;
  // LCP/CLS as a visitor sees them: taken BEFORE the synthetic scroll below (a programmatic scroll is
  // not user input, so Chrome would keep promoting lazy images further down to "largest").
  const atLoad = await page.evaluate(() => ({ lcp: window.__lcp, lcpEl: window.__lcpEl, cls: window.__cls }));
  // Cuộn hết trang để ảnh lazy cũng được tính (giống người dùng xem hết trang), rồi chờ mạng yên
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); }
    window.scrollTo(0, 0);
  });
  await page.waitForNetworkIdle({ idleTime: 800, timeout: 60000 }).catch(() => {});
  const m = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    const res = performance.getEntriesByType('resource').map(r => ({
      url: r.name, type: r.initiatorType, start: r.startTime, end: r.responseEnd, dur: r.duration,
      transfer: r.transferSize, encoded: r.encodedBodySize, decoded: r.decodedBodySize,
    }));
    return {
      ttfb: nav.responseStart - nav.startTime, // gồm DNS/TLS khi lạnh
      ttfbReq: nav.responseStart - nav.requestStart, // thời gian chờ máy chủ thuần
      domContentLoaded: nav.domContentLoadedEventEnd, load: nav.loadEventEnd,
      docTransfer: nav.transferSize, fcp: fcp ? fcp.startTime : null,
      lcp: window.__lcp, lcpEl: window.__lcpEl, cls: window.__cls, ls: window.__ls, res,
    };
  });
  const imgs = m.res.filter(r => /\.(jpe?g|png|webp|avif)(\?|$)/i.test(r.url) || r.url.includes('/_next/image'));
  for (const i of imgs) i.cf = headersByUrl.get(i.url) || {};
  const sum = (a, k) => a.reduce((s, x) => s + (x[k] || 0), 0);
  const isBanner = i => /\/images\/(_v\/)?banners\//.test(i.url);
  const banner = imgs.filter(isBanner);
  const product = imgs.filter(i => !isBanner(i));
  return {
    status: resp ? resp.status() : null, wall, ls: m.ls, ttfb: m.ttfb, ttfbReq: m.ttfbReq, fcp: m.fcp, lcp: atLoad.lcp, lcpEl: atLoad.lcpEl, cls: atLoad.cls, lcpAfterScroll: m.lcp, lcpElAfterScroll: m.lcpEl, clsAfterScroll: m.cls,
    heroEndMs: (imgs.find(i => /hero-/.test(i.url)) || {}).end ?? null, heroKiB: ((imgs.find(i => /hero-/.test(i.url)) || {}).encoded || 0) / 1024,
    dcl: m.domContentLoaded, load: m.load, docCf: headersByUrl.get(url) || {},
    images: imgs.length, imgTransferKiB: sum(imgs, 'transfer') / 1024, imgBodyKiB: sum(imgs, 'encoded') / 1024,
    bannerCount: banner.length, bannerBodyKiB: sum(banner, 'encoded') / 1024,
    bannerMaxEndMs: banner.length ? Math.max(...banner.map(b => b.end)) : null,
    bannerMaxDurMs: banner.length ? Math.max(...banner.map(b => b.dur)) : null,
    productCount: product.length, productBodyKiB: sum(product, 'encoded') / 1024,
    productMaxEndMs: product.length ? Math.max(...product.map(b => b.end)) : null,
    productAvgDurMs: product.length ? sum(product, 'dur') / product.length : null,
    totalTransferKiB: (sum(m.res, 'transfer') + (m.docTransfer || 0)) / 1024,
    imgDetail: imgs.map(i => ({ url: i.url.replace(BASE, ''), dur: Math.round(i.dur), end: Math.round(i.end), kib: +(i.encoded / 1024).toFixed(1), transfer: i.transfer, cf: i.cf['cf-cache-status'] || '', cc: i.cf['cache-control'] || '', ct: i.cf['content-type'] || '' })),
  };
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-first-run', '--disable-extensions'] });
const results = [];
try {
  for (const [pname, prof] of Object.entries(PROFILES)) {
    for (const p of pages) {
      for (let run = 1; run <= RUNS; run++) {
        const ctx = await browser.createBrowserContext(); // hồ sơ mới = cache trình duyệt lạnh
        const page = await ctx.newPage();
        const client = await page.createCDPSession();
        await client.send('Network.enable');
        const headersByUrl = new Map();
        client.on('Network.responseReceived', e => {
          const h = Object.fromEntries(Object.entries(e.response.headers).map(([k, v]) => [k.toLowerCase(), v]));
          headersByUrl.set(e.response.url, h);
        });
        await page.setViewport(prof.viewport);
        if (prof.throttle) await client.send('Network.emulateNetworkConditions', { offline: false, ...prof.throttle });
        if (prof.cpu) await client.send('Emulation.setCPUThrottlingRate', { rate: prof.cpu });
        await page.evaluateOnNewDocument(OBS);
        const url = BASE + p;
        for (const phase of ['cold', 'warm']) {
          try {
            const r = await loadOnce(page, client, url, headersByUrl);
            results.push({ label, profile: pname, page: p, run, phase, ...r, at: new Date().toISOString() });
            console.log(`${label} ${pname} ${p} #${run} ${phase}: st=${r.status} ttfb=${r.ttfb.toFixed(0)} lcp=${r.lcp.toFixed(0)} cls=${r.cls.toFixed(3)} img=${r.images} ${r.imgBodyKiB.toFixed(0)}KiB xfer=${r.imgTransferKiB.toFixed(0)}KiB banner_end=${r.bannerMaxEndMs?.toFixed(0)} lcpEl=${String(r.lcpEl).replace(BASE, '').slice(0, 60)}`);
          } catch (e) {
            console.log(`${label} ${pname} ${p} #${run} ${phase}: ERROR ${e.message}`);
            results.push({ label, profile: pname, page: p, run, phase, error: e.message });
          }
        }
        await ctx.close();
        await new Promise(r => setTimeout(r, 1500)); // nghỉ giữa lượt, không tạo tải dồn
      }
    }
  }
} finally {
  await browser.close();
}
fs.mkdirSync(outDir, { recursive: true });
const f = path.join(outDir, `web-${label}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
fs.writeFileSync(f, JSON.stringify(results, null, 1));
console.log('saved', f);
