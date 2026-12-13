import { Suspense } from "react";
import type { Metadata } from "next";
import { backendFetch } from "@/lib/api";
import { ProductCatalog } from "@/components/storefront/product-catalog";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tìm kiếm sản phẩm",
  description:
    "Tìm kiếm giày sneaker, giày thể thao theo tên sản phẩm và thương hiệu tại SneakerStore.",
};

interface FiltersPayload {
  brands: { id: string; name: string; slug: string }[];
  categories: { id: string; name: string; slug: string }[];
  sizes: string[];
  colors: string[];
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const sp = await searchParams;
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
        <div className="mx-auto max-w-7xl px-4 py-12 text-sm text-zinc-500">
          Đang tìm kiếm...
        </div>
      }
    >
      <ProductCatalog
        brands={brands}
        categories={categories}
        sizes={sizes}
        colors={colors}
        title={sp.q ? `Kết quả tìm kiếm: "${sp.q}"` : "Tìm kiếm sản phẩm"}
        subtitle="Lọc thêm theo thương hiệu, size, màu sắc và mức giá để tìm đôi giày ưng ý"
      />
    </Suspense>
  );
}
