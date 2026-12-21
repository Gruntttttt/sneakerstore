import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Sparkles, Tag } from "lucide-react";
import { backendFetch } from "@/lib/api";
import type { BannerDTO, BrandDTO, ProductCardDTO } from "@/lib/types";
import { HeroSection } from "@/components/storefront/hero-section";
import { ProductCard } from "@/components/storefront/product-card";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";
import { ResponsiveImage } from "@/components/ui/responsive-image";

export const dynamic = "force-dynamic";

interface HomePayload {
  heroBanners: BannerDTO[];
  promo: BannerDTO | null;
  collectionBanners: BannerDTO[];
  bestSellers: ProductCardDTO[];
  newArrivals: ProductCardDTO[];
  brands: BrandDTO[];
  aboutStory: string | null;
}

export default function HomePage() {
  return (
    <Suspense fallback={<p role="status" className="mx-auto max-w-7xl px-4 py-12 text-sm text-zinc-600">Đang tải trang chủ…</p>}>
      <HomeContent />
    </Suspense>
  );
}

async function HomeContent() {
  const res = await backendFetch<HomePayload>("/api/storefront/home", {
    forwardCookies: false,
  });

  if (!res.ok) {
    return <BackendUnavailable />;
  }

  const { heroBanners, promo, collectionBanners, bestSellers, newArrivals, brands, aboutStory } =
    res.data;

  const categoryHighlights = [
    {
      title: "Giày Nam",
      subtitle: "Năng động & mạnh mẽ",
      href: "/products?gender=MEN",
      image: "/images/shoes/sneaker-12.jpg",
    },
    {
      title: "Giày Nữ",
      subtitle: "Thanh lịch & tôn dáng",
      href: "/products?gender=WOMEN",
      image: "/images/shoes/sneaker-28.jpg",
    },
    {
      title: "Giày Chạy Bộ",
      subtitle: "Êm nhẹ từng bước chạy",
      href: "/categories/giay-chay-bo",
      image: "/images/shoes/sneaker-26.jpg",
    },
    {
      title: "Sneaker Lifestyle",
      subtitle: "Phối đồ chuẩn streetwear",
      href: "/categories/sneaker-lifestyle",
      image: "/images/shoes/sneaker-25.jpg",
    },
  ];

  return (
    <div className="space-y-16 pb-8">
      {/* 1. Hero Banner */}
      <HeroSection banners={heroBanners} />

      {/* 2. Categories Section */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-orange-600">
              Danh mục nổi bật
            </p>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-zinc-950 sm:text-3xl">
              Chọn phong cách của bạn
            </h2>
          </div>
          <Link
            href="/products"
            className="inline-flex items-center gap-1 text-sm font-semibold text-zinc-700 hover:text-orange-600 transition"
          >
            Xem tất cả <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {categoryHighlights.map((cat) => (
            <Link
              key={cat.title}
              href={cat.href}
              className="group relative overflow-hidden rounded-2xl border border-zinc-200 bg-white transition hover:border-zinc-300 hover:shadow-md"
            >
              <div className="aspect-[4/3] overflow-hidden bg-zinc-100">
                <ResponsiveImage
                  src={cat.image}
                  alt={cat.title}
                  sizes="(min-width: 1280px) 300px, (min-width: 1024px) 25vw, 50vw"
                  className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                />
              </div>
              <div className="p-4">
                <h3 className="text-base font-bold text-zinc-950 group-hover:text-orange-600 transition">
                  {cat.title}
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500">{cat.subtitle}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* 3. Best Sellers */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-orange-600">
              Được yêu thích nhất
            </p>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-zinc-950 sm:text-3xl">
              Sản phẩm bán chạy
            </h2>
          </div>
          <Link
            href="/products?sort=best_selling"
            className="inline-flex items-center gap-1 text-sm font-semibold text-zinc-700 hover:text-orange-600 transition"
          >
            Xem thêm <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {bestSellers.length === 0 && <p className="text-sm text-zinc-600">Chưa có sản phẩm bán chạy.</p>}
          {bestSellers.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      </section>

      {/* 4. Promo Banner */}
      {promo && (
        <section className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="relative overflow-hidden rounded-3xl bg-zinc-950 text-white">
            <ResponsiveImage
              src={promo.imageUrl}
              alt={promo.title}
              sizes="(min-width: 1280px) 1232px, calc(100vw - 32px)"
              className="absolute inset-0 h-full w-full object-cover opacity-55"
            />
            <div className="relative z-10 flex flex-col items-start justify-between gap-6 p-8 sm:p-12 lg:flex-row lg:items-center">
              <div className="max-w-xl">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-600 px-3 py-1 text-xs font-bold uppercase">
                  <Tag className="h-3.5 w-3.5" /> Ưu đãi có hạn
                </span>
                <h2 className="mt-3 text-2xl font-black sm:text-4xl">{promo.title}</h2>
                {promo.subtitle && (
                  <p className="mt-2 text-sm text-zinc-200 sm:text-base">{promo.subtitle}</p>
                )}
              </div>
              <Link
                href={promo.linkUrl || "/products"}
                className="inline-flex h-12 shrink-0 items-center gap-2 rounded-full bg-white px-7 text-sm font-bold text-zinc-950 transition hover:bg-orange-500 hover:text-white"
              >
                {promo.ctaText || "Săn ưu đãi ngay"}
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* 5. New Arrivals */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-orange-600">
              Vừa cập bến
            </p>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-zinc-950 sm:text-3xl">
              Sản phẩm mới nhất
            </h2>
          </div>
          <Link
            href="/products?sort=newest"
            className="inline-flex items-center gap-1 text-sm font-semibold text-zinc-700 hover:text-orange-600 transition"
          >
            Xem tất cả <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {newArrivals.length === 0 && <p className="text-sm text-zinc-600">Chưa có sản phẩm mới.</p>}
          {newArrivals.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      </section>

      {/* 6. Featured Collections */}
      {collectionBanners.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 sm:px-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-orange-600">
              Curated Lookbook
            </p>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-zinc-950 sm:text-3xl">
              Bộ sưu tập nổi bật
            </h2>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-3">
            {collectionBanners.map((col) => (
              <Link
                key={col.id}
                href={col.linkUrl || "/products"}
                className="group relative overflow-hidden rounded-2xl bg-zinc-900 min-h-[240px] flex items-end p-6 text-white"
              >
                <ResponsiveImage
                  src={col.imageUrl}
                  alt={col.title}
                  sizes="(min-width: 1280px) 400px, (min-width: 768px) 33vw, calc(100vw - 32px)"
                  className="absolute inset-0 h-full w-full object-cover opacity-80 transition duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
                <div className="relative z-10">
                  <h3 className="text-xl font-extrabold">{col.title}</h3>
                  {col.subtitle && <p className="mt-1 text-xs text-zinc-200">{col.subtitle}</p>}
                  <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-orange-400">
                    {col.ctaText || "Khám phá"} <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 7. Brands Bar + Brand Story */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="rounded-3xl border border-zinc-200 bg-white p-8 sm:p-12">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-2 lg:items-center">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-orange-600">
                <Sparkles className="h-3.5 w-3.5" /> Về SneakerStore
              </span>
              <h2 className="mt-2 text-2xl font-extrabold text-zinc-950 sm:text-3xl">
                Trải nghiệm mua giày chuẩn hiện đại, minh bạch từng biến thể
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-zinc-600 sm:text-base">
                {aboutStory ||
                  "SneakerStore mang đến các dòng giày sneaker, chạy bộ và thời trang nam nữ được tuyển chọn kỹ lưỡng với tồn kho minh bạch theo từng size và màu sắc."}
              </p>
              <ul className="mt-6 space-y-2.5 text-sm text-zinc-700">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-orange-600" /> Quản lý tồn kho chuẩn xác
                  theo từng size & màu
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-orange-600" /> Đặt hàng COD nhanh chóng,
                  kiểm tra trước khi nhận
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-orange-600" /> Hỗ trợ đổi size miễn phí
                  trong vòng 14 ngày
                </li>
              </ul>
              <div className="mt-7">
                <Link
                  href="/about"
                  className="inline-flex items-center gap-2 rounded-full bg-zinc-950 px-6 py-3 text-sm font-semibold text-white hover:bg-zinc-800 transition"
                >
                  Tìm hiểu thêm <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                Thương hiệu đối tác (Demo Catalog)
              </p>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {brands.map((brand) => (
                  <Link
                    key={brand.id}
                    href={`/products?brand=${brand.slug}`}
                    className="flex h-20 items-center justify-center rounded-2xl border border-zinc-200 bg-zinc-50 px-4 text-center text-sm font-extrabold tracking-wide text-zinc-800 transition hover:border-zinc-900 hover:bg-white hover:text-orange-600"
                  >
                    {brand.name}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
