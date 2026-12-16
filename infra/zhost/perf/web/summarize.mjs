// node summarize.mjs before.json [after.json]  -> bảng Markdown trung vị (min–max), n lượt
import fs from 'node:fs';
const load = f => JSON.parse(fs.readFileSync(f, 'utf8')).filter(r => !r.error);
const files = process.argv.slice(2);
const sets = files.map(load);
const med = a => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const METRICS = [
  ['ttfb', 'TTFB ms', 0], ['fcp', 'FCP ms', 0], ['lcp', 'LCP ms (lúc tải, trước cuộn)', 0], ['cls', 'CLS (trước cuộn)', 3], ['clsAfterScroll', 'CLS (cả khi cuộn)', 3],
  ['heroEndMs', 'Ảnh hero tải xong ms', 0], ['heroKiB', 'Ảnh hero KiB', 0],
  ['bannerMaxEndMs', 'Banner tải xong ms', 0], ['productMaxEndMs', 'Ảnh SP cuối xong ms', 0], ['productAvgDurMs', 'Ảnh SP TB/ảnh ms', 0],
  ['images', 'Số ảnh', 0], ['bannerBodyKiB', 'Banner KiB', 0], ['productBodyKiB', 'Ảnh SP KiB', 0], ['imgBodyKiB', 'Tổng ảnh KiB', 0],
  ['imgTransferKiB', 'Ảnh qua mạng KiB', 0], ['totalTransferKiB', 'Tổng qua mạng KiB', 0], ['load', 'onload ms', 0],
];
const keys = [...new Set(sets.flat().map(r => `${r.profile}|${r.page}|${r.phase}`))];
const out = [];
const errors = files.map(f => JSON.parse(fs.readFileSync(f, 'utf8')).filter(r => r.error).length);
out.push(`Nguồn: ${files.map((f, i) => `${f.split(/[\\/]/).pop()} (lỗi ${errors[i]})`).join(' · ')}\n`);
for (const k of keys) {
  const [profile, page, phase] = k.split('|');
  const rows = sets.map(s => s.filter(r => r.profile === profile && r.page === page && r.phase === phase));
  out.push(`\n### ${profile} · ${page} · ${phase === 'cold' ? 'cache trình duyệt lạnh' : 'cache trình duyệt nóng'} (n=${rows.map(r => r.length).join('/')})\n`);
  out.push(sets.length === 2 ? '| Chỉ số | Trước: trung vị (min–max) | Sau: trung vị (min–max) | Thay đổi |\n|---|---:|---:|---:|' : '| Chỉ số | Trung vị (min–max) |\n|---|---:|');
  for (const [m, name, dp] of METRICS) {
    const cells = rows.map(rs => { const v = rs.map(r => r[m]).filter(x => typeof x === 'number'); return v.length ? { med: med(v), min: Math.min(...v), max: Math.max(...v) } : null; });
    const fmt = c => c ? `${c.med.toFixed(dp)} (${c.min.toFixed(dp)}–${c.max.toFixed(dp)})` : '—';
    let line = `| ${name} | ${cells.map(fmt).join(' | ')} |`;
    if (sets.length === 2) {
      const [a, b] = cells;
      const d = a && b && a.med !== 0 ? `${((b.med - a.med) / a.med * 100).toFixed(1)}%` : '—';
      line += ` ${d} |`;
    }
    out.push(line);
  }
  const lcpEls = rows.map(rs => [...new Set(rs.map(r => String(r.lcpEl).replace(/^https?:\/\/[^/]+/, '')))].join(', '));
  out.push(`\nPhần tử LCP: ${lcpEls.join(' → ')}`);
}
console.log(out.join('\n'));
