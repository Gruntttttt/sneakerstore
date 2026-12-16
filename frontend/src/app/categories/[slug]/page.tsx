import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { backendFetch } from "@/lib/api";
import type { CategoryDTO } from "@/lib/types";
import { ProductCatalog } from "@/components/storefront/product-catalog";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

interface CategoryPayload {
  category: CategoryDTO;
  brands: { id: string; name: string; slug: string }[];
  categories: { id: string; name: string; slug: string }[];
  sizes: string[];
  colors: string[];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const res = await backendFetch<CategoryPayload>(
    `/api/storefront/categories/${encodeURIComponent(slug)}`,
    { forwardCookies: false }
  );
  if (!res.ok) return { title: "Danh mục sản phẩm" };
  return {
    title: res.data.category.name,
    description:
      res.data.category.description ||
      `Khám phá các mẫu giày thuộc danh mục ${res.data.category.name} tại SneakerStore.`,
  };
}

export default async function CategoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const res = await backendFetch<CategoryPayload>(
    `/api/storefront/categories/${encodeURIComponent(slug)}`,
    { forwardCookies: false }
  );

  if (!res.ok) {
    if (res.unavailable) return <BackendUnavailable />;
    notFound();
  }

  const { category, brands, categories, sizes, colors } = res.data;

  return (
    <Suspense
      fallback={
        // min-h-screen: keep the footer below the fold until the catalog streams in (no layout shift).
        <div className="mx-auto min-h-screen max-w-7xl px-4 py-12 text-sm text-zinc-500">Đang tải...</div>
      }
    >
      <ProductCatalog
        brands={brands}
        categories={categories}
        sizes={sizes}
        colors={colors}
        lockedCategorySlug={category.slug}
        title={category.name}
        subtitle={category.description || `Bộ sưu tập ${category.name} tại SneakerStore`}
      />
    </Suspense>
  );
}
