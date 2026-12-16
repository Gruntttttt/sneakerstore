// SSIM (luma 8x8, step 4) of WebP q82/q86/q90 vs the JPEG source, at the source width. Usage: node ssim-q.mjs <frontend dir>
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path';
const root=path.resolve(process.argv[2]); const sharp=createRequire(path.join(root,'package.json'))('sharp'); sharp.concurrency(1);
const man=JSON.parse(fs.readFileSync(path.join(root,'src/lib/image-variants.json'),'utf8'));
async function gray(input,w){const {data,info}=await sharp(input).rotate().resize({width:w}).greyscale().raw().toBuffer({resolveWithObject:true});return {data,w:info.width,h:info.height};}
function ssim(a,b){const C1=(0.01*255)**2,C2=(0.03*255)**2;let s=0,n=0;for(let y=0;y+8<=a.h;y+=4)for(let x=0;x+8<=a.w;x+=4){let ma=0,mb=0;for(let j=0;j<8;j++)for(let i=0;i<8;i++){const k=(y+j)*a.w+x+i;ma+=a.data[k];mb+=b.data[k];}ma/=64;mb/=64;let va=0,vb=0,cv=0;for(let j=0;j<8;j++)for(let i=0;i<8;i++){const k=(y+j)*a.w+x+i;const da=a.data[k]-ma,db=b.data[k]-mb;va+=da*da;vb+=db*db;cv+=da*db;}va/=63;vb/=63;cv/=63;s+=((2*ma*mb+C1)*(2*cv+C2))/((ma*ma+mb*mb+C1)*(va+vb+C2));n++;}return s/n;}
const rows=[],Q=[82,86,90];
for(const [k,m] of Object.entries(man)){const src=path.join(root,'public',k);const srcB=fs.statSync(src).size;const a=await gray(src,m.w);
 for(const q of Q){const buf=await sharp(src).rotate().resize({width:m.w}).webp({quality:q,effort:6,smartSubsample:true}).toBuffer();const b=await gray(buf,m.w);rows.push({img:k,w:m.w,q,ssim:+ssim(a,b).toFixed(4),srcKiB:+(srcB/1024).toFixed(1),webpKiB:+(buf.length/1024).toFixed(1)});}}
const summary=Q.map(q=>{const r=rows.filter(x=>x.q===q);const src=r.reduce((s,x)=>s+x.srcKiB,0),wp=r.reduce((s,x)=>s+x.webpKiB,0);return {q,n:r.length,meanSSIM:+(r.reduce((s,x)=>s+x.ssim,0)/r.length).toFixed(4),minSSIM:Math.min(...r.map(x=>x.ssim)),minImg:r.find(x=>x.ssim===Math.min(...r.map(y=>y.ssim))).img,srcKiB:+src.toFixed(0),webpKiB:+wp.toFixed(0),bytesChangePct:+((wp/src-1)*100).toFixed(1)};});
console.log(JSON.stringify({generated:new Date().toISOString(),sharp:sharp.versions,method:'SSIM luma 8x8 step 4, full source width, effort 6, smartSubsample',summary,rows},null,1));
for(const s of summary)console.error(JSON.stringify(s));
