// Grouped horizontal bar chart (before/after) -> PNG for the Word report.
// node chart.mjs spec.json out.png
// spec: { title, subtitle, unit, note, series: ["Trước","Sau"], rows: [{ label, values: [a, b] }] }
// Palette: reference categorical slots 1-2 (validated), text in text inks, one axis, 2px gap between bars.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const [specFile, outFile] = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
const C = ['#257de0', '#f47230'];
const W = 960, labelW = 260, right = 150, barH = 18, gap = 2, groupGap = 22, top = 96;
const max = Math.max(...spec.rows.flatMap(r => r.values)) || 1;
const plotW = W - labelW - right;
const fmt = v => (spec.decimals != null ? v.toLocaleString('vi-VN', { minimumFractionDigits: spec.decimals, maximumFractionDigits: spec.decimals }) : (v >= 100 ? Math.round(v).toLocaleString('vi-VN') : v.toLocaleString('vi-VN', { maximumFractionDigits: 2 })));
let y = top, body = '';
for (const r of spec.rows) {
  body += `<text x="${labelW - 12}" y="${y + barH + gap / 2 + 5}" text-anchor="end" class="lbl">${r.label}</text>`;
  r.values.forEach((v, i) => {
    const w = Math.max(2, v / max * plotW), yy = y + i * (barH + gap);
    body += `<path d="M${labelW},${yy} h${w - 4} a4,4 0 0 1 4,4 v${barH - 8} a4,4 0 0 1 -4,4 h-${w - 4} z" fill="${C[i]}"/>`;
    body += `<text x="${labelW + w + 6}" y="${yy + barH - 4}" class="val">${fmt(v)} ${spec.unit || ''}</text>`;
  });
  if (r.values.length === 2 && r.values[0] > 0) {
    const d = (r.values[1] - r.values[0]) / r.values[0] * 100;
    body += `<text x="${W - 8}" y="${y + barH + gap / 2 + 5}" text-anchor="end" class="delta">${d > 0 ? '+' : ''}${d.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%</text>`;
  }
  y += 2 * barH + gap + groupGap;
}
// Wrap the source note (13px, ~6.9 px per character) so it never runs past the right edge.
const noteLines = []; for (const w of String(spec.note || '').split(' ')) { const l = noteLines.length - 1; if (l >= 0 && (noteLines[l] + ' ' + w).length <= 132) noteLines[l] += ' ' + w; else noteLines.push(w); }
const H = y + 22 + 18 * Math.max(1, noteLines.length);
let lx = 16; const legend = spec.series.map((s, i) => { const x = lx; lx += 18 + s.length * 7.4 + 28; return `<rect x="${x}" y="62" width="12" height="12" rx="2" fill="${C[i]}"/><text x="${x + 18}" y="72" class="leg">${s}</text>`; }).join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#191919}.t{font-size:20px;font-weight:600}.s,.note{font-size:13px;fill:#666}.lbl{font-size:14px}.val{font-size:13px}.leg{font-size:13px}.delta{font-size:13px;font-weight:600}</style>
<rect width="100%" height="100%" fill="#ffffff"/>
<text x="16" y="30" class="t">${spec.title}</text><text x="16" y="50" class="s">${spec.subtitle || ''}</text>
${legend}<text x="${W - 8}" y="72" text-anchor="end" class="s">Thay đổi</text>
<line x1="${labelW}" y1="${top - 8}" x2="${labelW}" y2="${y - groupGap}" stroke="#d0d0d0"/>
${body}${noteLines.map((t, i) => `<text x="16" y="${y + 8 + 18 * i}" class="note">${t}</text>`).join('')}</svg>`;
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
const p = await b.newPage();
await p.setViewport({ width: W, height: H, deviceScaleFactor: 2 });
await p.setContent(`<html><body style="margin:0">${svg}</body></html>`);
await p.screenshot({ path: outFile, clip: { x: 0, y: 0, width: W, height: H } });
fs.writeFileSync(outFile.replace(/\.png$/, '.svg'), svg);
await b.close();
console.log('chart', outFile);
