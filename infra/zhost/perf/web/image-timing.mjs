// Per-image download time (Resource Timing duration) and bytes, by kind, from measure.mjs JSON files.
// Fair across lazy loading: "banner finished" also counts the scripted scroll, this does not.
// Usage: node image-timing.mjs before.json after.json  -> Markdown table (median per image, all runs pooled)
import fs from 'node:fs';
const [a, b] = process.argv.slice(2).map(f => JSON.parse(fs.readFileSync(f, 'utf8')).filter(r => !r.error));
const med = x => { const s = [...x].sort((p, q) => p - q), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const kind = u => /\/banners\/hero-/.test(u) ? 'hero' : /\/banners\//.test(u) ? 'banner' : /\/shoes\//.test(u) ? 'product' : 'other';
const pick = (set, p, pg, ph, k) => set.filter(r => r.profile === p && r.page === pg && r.phase === ph).flatMap(r => r.imgDetail.filter(i => kind(i.url) === k && i.transfer > 0));
const pct = (x, y) => (isFinite(x) && x ? ((y - x) / x * 100).toFixed(1).replace('.', ',') + '%' : '—');
const cf = l => { const c = {}; l.forEach(i => c[i.cf || '-'] = (c[i.cf || '-'] || 0) + 1); return Object.entries(c).map(([k, v]) => k + ' ' + v).join(', '); };
console.log('| Cấu hình | Trang | Loại ảnh | Số lần tải trước / sau | ms/ảnh trước | ms/ảnh sau | Thay đổi | KiB/ảnh trước | KiB/ảnh sau | Thay đổi | Cloudflare sau |');
console.log('|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|');
for (const p of ['desktop', 'mobile4g']) for (const pg of ['/', '/products', '/products/nike-air-velocity-1']) for (const k of ['hero', 'banner', 'product']) {
  const x = pick(a, p, pg, 'cold', k), y = pick(b, p, pg, 'cold', k); if (!x.length && !y.length) continue;
  const dx = med(x.map(i => i.dur)), dy = med(y.map(i => i.dur)), kx = med(x.map(i => i.kib)), ky = med(y.map(i => i.kib));
  console.log(`| ${p} | ${pg} | ${k} | ${x.length} / ${y.length} | ${Math.round(dx)} | ${Math.round(dy)} | ${pct(dx, dy)} | ${kx.toFixed(1)} | ${ky.toFixed(1)} | ${pct(kx, ky)} | ${cf(y)} |`);
}
