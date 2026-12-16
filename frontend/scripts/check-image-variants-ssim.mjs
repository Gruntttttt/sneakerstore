// Quality check of the build-time WebP variants: node scripts/check-image-variants-ssim.mjs .  (run after npm run images)
// SSIM (luma, 8x8 windows) of each WebP variant vs the source resized to the same width with the same kernel.
import sharp from 'sharp'; import fs from 'node:fs'; import path from 'node:path';
const root = process.argv[2]; const man = JSON.parse(fs.readFileSync(path.join(root,'src/lib/image-variants.json'),'utf8'));
async function gray(input, w){ const {data,info}=await sharp(input).rotate().resize({width:w}).greyscale().raw().toBuffer({resolveWithObject:true}); return {data,w:info.width,h:info.height}; }
function ssim(a,b){ const C1=(0.01*255)**2,C2=(0.03*255)**2; let s=0,n=0; for(let y=0;y+8<=a.h;y+=4)for(let x=0;x+8<=a.w;x+=4){let ma=0,mb=0;for(let j=0;j<8;j++)for(let i=0;i<8;i++){const k=(y+j)*a.w+x+i;ma+=a.data[k];mb+=b.data[k];}ma/=64;mb/=64;let va=0,vb=0,cv=0;for(let j=0;j<8;j++)for(let i=0;i<8;i++){const k=(y+j)*a.w+x+i;const da=a.data[k]-ma,db=b.data[k]-mb;va+=da*da;vb+=db*db;cv+=da*db;}va/=63;vb/=63;cv/=63;s+=((2*ma*mb+C1)*(2*cv+C2))/((ma*ma+mb*mb+C1)*(va+vb+C2));n++;} return s/n; }
const rows=[]; for (const [k,m] of Object.entries(man)) { const src=path.join(root,'public',k); const srcKiB=fs.statSync(src).size/1024;
  for (const w of [m.widths[m.widths.length-1], ...m.widths.filter(x=>x===640||x===800)]) { const v=path.join(root,'public','images','_v',k.slice(8).replace(/\.(jpe?g|png)$/i,'')+`-${w}.${m.hash}.webp`);
    const a=await gray(src,w), b=await gray(v,w); rows.push({img:k,w,ssim:+ssim(a,b).toFixed(4),srcKiB:+srcKiB.toFixed(1),webpKiB:+(fs.statSync(v).size/1024).toFixed(1)}); } }
console.log(JSON.stringify(rows)); const full=rows.filter(r=>r.w===man[r.img].w);
console.error('full-width: n',full.length,'mean SSIM',(full.reduce((s,r)=>s+r.ssim,0)/full.length).toFixed(4),'min',Math.min(...full.map(r=>r.ssim)),'bytes src',full.reduce((s,r)=>s+r.srcKiB,0).toFixed(0),'webp',full.reduce((s,r)=>s+r.webpKiB,0).toFixed(0));
const all=rows; console.error('all checked: n',all.length,'min SSIM',Math.min(...all.map(r=>r.ssim)));
