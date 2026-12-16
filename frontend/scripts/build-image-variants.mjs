#!/usr/bin/env node
// Builds responsive WebP variants of public/images/** at BUILD time (npm "prebuild").
// Nothing runs on the VPS: Next.js image optimisation stays off (images.unoptimized),
// so the frontend container needs no Sharp work and no extra RAM at runtime.
//
// Output (generated, git-ignored):  public/images/_v/<dir>/<name>-<width>.<hash>.webp
//   <hash> = first 10 hex of the source's SHA-256, so each variant URL is immutable
//   and may be cached for a year by browsers and Cloudflare.
// Manifest (committed, small JSON): src/lib/image-variants.json
//   { "/images/banners/hero-1.jpg": { "w": 1600, "h": 2400, "widths": [320, ...], "hash": "..." } }
// The original JPEG/PNG is kept untouched and stays the <img src> fallback.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(root, "public", "images");
const outDir = path.join(srcDir, "_v");
const manifestFile = path.join(root, "src", "lib", "image-variants.json");

// Candidate widths. A variant is only produced below the source width; the
// source width itself is always produced so the largest candidate keeps full resolution.
const WIDTHS = [320, 480, 640, 800, 1024, 1280, 1600];
// WebP quality 86 (q82/86/90 compared): mean SSIM 0.986, min 0.966 vs the source JPEG at the
// same width, 43% fewer bytes before resizing (docs/p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md).
const WEBP = { quality: 86, effort: 6, smartSubsample: true };

sharp.concurrency(1); // build machines only, but stay predictable
sharp.cache(false);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === "_v" ? [] : walk(p);
    return /\.(jpe?g|png)$/i.test(d.name) ? [p] : [];
  });
}

fs.rmSync(outDir, { recursive: true, force: true }); // never ship stale variants
const files = walk(srcDir).sort();
const manifest = {};
let inBytes = 0;
let outBytes = 0;

for (const file of files) {
  const rel = path.relative(srcDir, file).split(path.sep).join("/");
  const key = `/images/${rel}`;
  const meta = await sharp(file).metadata();
  // EXIF orientation: browsers apply it to the JPEG; bake it into the WebP too.
  const swap = (meta.orientation ?? 1) >= 5;
  const w = swap ? meta.height : meta.width;
  const h = swap ? meta.width : meta.height;
  const widths = [...WIDTHS.filter((x) => x < w), w];
  const base = rel.replace(/\.(jpe?g|png)$/i, "");
  fs.mkdirSync(path.join(outDir, path.dirname(base)), { recursive: true });
  const buf = fs.readFileSync(file);
  inBytes += buf.length;
  const hash = createHash("sha256").update(buf).digest("hex").slice(0, 10);

  for (const width of widths) {
    const out = path.join(outDir, `${base}-${width}.${hash}.webp`);
    await sharp(buf).rotate().resize({ width, withoutEnlargement: true }).webp(WEBP).toFile(out);
    outBytes += fs.statSync(out).size;
  }
  manifest[key] = { w, h, widths, hash };
}

fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(
  `[image-variants] ${files.length} sources, ${Object.values(manifest).reduce((s, m) => s + m.widths.length, 0)} WebP files ` +
    `(${(inBytes / 1024).toFixed(0)} KiB sources -> ${(outBytes / 1024).toFixed(0)} KiB all variants)`,
);
