const sharp = require(process.argv[2] + '/node_modules/sharp'); const fs = require('fs'); const dir = process.argv[3];
(async () => { for (const f of fs.readdirSync(dir).filter(f => f.endsWith('-old.png'))) {
  const a = sharp(dir + '/' + f), bpath = dir + '/' + f.replace('-old', '-new'); const ma = await a.metadata(), mb = await sharp(bpath).metadata();
  const w = Math.min(ma.width, mb.width), h = Math.min(ma.height, mb.height);
  const A = await sharp(dir + '/' + f).extract({ left: 0, top: 0, width: w, height: h }).removeAlpha().raw().toBuffer();
  const B = await sharp(bpath).extract({ left: 0, top: 0, width: w, height: h }).removeAlpha().raw().toBuffer();
  let diff = 0, sum = 0; const n = w * h; const out = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) { const d = Math.max(Math.abs(A[3*i]-B[3*i]), Math.abs(A[3*i+1]-B[3*i+1]), Math.abs(A[3*i+2]-B[3*i+2])); sum += d; if (d > 32) { diff++; out[3*i] = 255; } else { out[3*i] = out[3*i+1] = out[3*i+2] = A[3*i] * 0.3; } }
  await sharp(out, { raw: { width: w, height: h, channels: 3 } }).png().toFile(dir + '/' + f.replace('-old.png', '-diff.png'));
  console.log(`${f.replace('-old.png','')}: size old ${ma.width}x${ma.height} new ${mb.width}x${mb.height} | pixels with channel diff >32: ${(diff/n*100).toFixed(3)}% | mean abs diff ${(sum/n).toFixed(2)}/255`);
} })();
