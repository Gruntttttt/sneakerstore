import { Suspense } from "react";
import type { Metadata } from "next";
import { backendFetch } from "@/lib/api";
import { ProductCatalog } from "@/components/storefront/product-catalog";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tất cả sản phẩm",
  description:
    "Lọc và tìm kiếm giày sneaker, giày chạy bộ và giày thời trang nam nữ theo thương hiệu, size, màu sắc và giá.",
};

interface FiltersPayload {
  brands: { id: string; name: string; slug: string }[];
  categories: { id: string; name: string; slug: string }[];
  sizes: string[];
  colors: string[];
}

export default async function ProductsPage() {
  const res = await backendFetch<FiltersPayload>("/api/storefront/filters", {
    forwardCookies: false,
  });

  if (!res.ok) {
    return <BackendUnavailable />;
  }

  const { brands, categories, sizes, colors } = res.data;

  return (
    <Suspense
      fallback={
        // min-h-screen: keep the footer below the fold until the catalog streams in (no layout shift).
        <div className="mx-auto min-h-screen max-w-7xl px-4 py-12 text-sm text-zinc-500">
          Đang tải danh sách sản phẩm...
        </div>
      }
    >
      <ProductCatalog brands={brands} categories={categories} sizes={sizes} colors={colors} />
    </Suspense>
  );
}
