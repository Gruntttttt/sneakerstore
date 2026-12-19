"use client";

import { useEffect, useRef, useState, type ImgHTMLAttributes } from "react";
import variants from "@/lib/image-variants.json";

type Manifest = Record<string, { w: number; h: number; widths: number[]; hash: string }>;
const manifest = variants as Manifest;

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet" | "sizes"> & {
  src: string;
  alt: string;
  /** CSS width of the slot, e.g. "(min-width: 1024px) 25vw, 50vw". Required for srcset. */
  sizes: string;
};

/** srcset of the build-time WebP variants for a public /images/... file, or null. */
export function webpSrcSet(src: string): string | null {
  const m = manifest[src];
  if (!m) return null;
  const base = src.slice("/images/".length).replace(/\.(jpe?g|png)$/i, "");
  return m.widths.map((w) => `/images/_v/${base}-${w}.${m.hash}.webp ${w}w`).join(", ");
}

/**
 * <img> that serves build-time WebP variants (see scripts/build-image-variants.mjs) to
 * browsers that accept WebP, picking the width from `sizes`; the original JPEG stays the
 * fallback, so the image itself never changes. Uploads (/uploads/...) and external URLs
 * are rendered as a plain <img>, exactly as before. No runtime image work on the server.
 */
export function ResponsiveImage({
  src,
  alt,
  sizes,
  loading = "lazy",
  decoding = "async",
  width,
  height,
  onError,
  className,
  ...rest
}: Props) {
  const [failure, setFailure] = useState<{ src: string; final: boolean }>();
  const imgRef = useRef<HTMLImageElement>(null);
  const failed = failure?.src === src;
  const srcSet = failed ? null : webpSrcSet(src);
  const m = manifest[src];
  useEffect(() => {
    const img = imgRef.current;
    // An eager image can fail in the server-rendered HTML before React attaches onError.
    if (img?.complete && img.naturalWidth === 0) {
      queueMicrotask(() => {
        if (imgRef.current === img) setFailure({ src, final: !srcSet });
      });
    }
  }, [src, srcSet]);
  if ((failed && failure.final) || !/^(?:\/(?!\/)|https?:\/\/)/i.test(src)) {
    return (
      <span role={alt ? "img" : undefined} aria-label={alt ? `${alt} · ảnh chưa có` : undefined}
        className={`${className ?? ""} grid place-items-center bg-zinc-100 text-center text-xs text-zinc-500`}>
        Ảnh chưa có
      </span>
    );
  }
  const img = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...rest}
      ref={imgRef}
      className={className}
      src={src}
      alt={alt}
      loading={loading}
      decoding={decoding}
      onError={(event) => { setFailure({ src, final: !srcSet }); onError?.(event); }}
      // Intrinsic size: lets the browser reserve the box before the bytes arrive (CLS).
      width={width ?? m?.w}
      height={height ?? m?.h}
    />
  );
  if (!srcSet) return img;
  return (
    // display:contents keeps the existing layout: the <img> stays the styled box.
    <picture style={{ display: "contents" }}>
      <source type="image/webp" srcSet={srcSet} sizes={sizes} />
      {img}
    </picture>
  );
}
