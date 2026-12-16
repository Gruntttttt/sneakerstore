"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "motion/react";
import { ArrowRight, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { ResponsiveImage } from "@/components/ui/responsive-image";

export interface HeroBannerItem {
  id: string;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  linkUrl: string | null;
  ctaText: string | null;
}

export function HeroSection({ banners }: { banners: HeroBannerItem[] }) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (banners.length <= 1) return;
    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % banners.length);
    }, 6500);
    return () => clearInterval(timer);
  }, [banners.length]);

  if (banners.length === 0) return null;
  const active = banners[index] ?? banners[0];

  return (
    <section className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
      <div className="relative overflow-hidden rounded-3xl bg-zinc-950 text-white shadow-xl">
        <div className="relative min-h-[380px] sm:min-h-[440px] lg:min-h-[500px] flex items-center">
          {/* initial={false}: the first banner is server-rendered fully visible, so the LCP image
              paints without waiting for JS hydration; later slides still animate as before. */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={active.id}
              initial={{ opacity: 0, scale: 1.02 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.45 }}
              className="absolute inset-0"
            >
              <ResponsiveImage
                src={active.imageUrl}
                alt={active.title}
                sizes="(min-width: 1280px) 1232px, calc(100vw - 32px)"
                loading={index === 0 ? "eager" : "lazy"}
                fetchPriority={index === 0 ? "high" : "auto"}
                className="h-full w-full object-cover opacity-85"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/90 via-zinc-950/55 to-transparent" />
            </motion.div>
          </AnimatePresence>

          <div className="relative z-10 max-w-2xl px-6 py-12 sm:px-12 lg:px-16">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/40 bg-orange-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-orange-300">
              <Sparkles className="h-3.5 w-3.5" /> New Drop 2026
            </span>
            <h1 className="mt-4 text-3xl font-black tracking-tight text-white sm:text-5xl lg:text-6xl leading-[1.08]">
              {active.title}
            </h1>
            {active.subtitle && (
              <p className="mt-4 max-w-xl text-sm text-zinc-200 sm:text-base leading-relaxed">
                {active.subtitle}
              </p>
            )}
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href={active.linkUrl || "/products"}
                className="inline-flex h-12 items-center gap-2 rounded-full bg-orange-600 px-7 text-sm font-bold text-white shadow-lg shadow-orange-600/25 transition hover:bg-orange-500"
              >
                {active.ctaText || "Mua sắm ngay"}
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/products?sort=best_selling"
                className="inline-flex h-12 items-center rounded-full border border-white/25 bg-white/10 px-6 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/20"
              >
                Xem bán chạy
              </Link>
            </div>
          </div>

          {banners.length > 1 && (
            <div className="absolute bottom-6 right-6 z-20 flex items-center gap-2">
              <button
                type="button"
                aria-label="Banner trước"
                onClick={() => setIndex((prev) => (prev - 1 + banners.length) % banners.length)}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/40 text-white backdrop-blur-sm hover:bg-black/70 cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label="Banner tiếp theo"
                onClick={() => setIndex((prev) => (prev + 1) % banners.length)}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/40 text-white backdrop-blur-sm hover:bg-black/70 cursor-pointer"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
