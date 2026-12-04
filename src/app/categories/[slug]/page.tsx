import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { ProductCatalog } from "@/components/storefront/product-catalog";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const category = await prisma.category.findUnique({ where: { slug } });
  if (!category) return { title: "Danh mục không tồn tại" };
  return {
    title: category.name,
    description: category.description || `Khám phá các mẫu giày thuộc danh mục ${category.name} tại SneakerStore.`,
  };
}

export default async function CategoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [category, brands, categories, variantMeta] = await Promise.all([
    prisma.category.findUnique({ where: { slug } }),
    prisma.brand.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } }),
    prisma.category.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, slug: true } }),
    prisma.productVariant.findMany({ where: { isActive: true }, select: { size: true, color: true } }),
  ]);

  if (!category || !category.isActive) {
    notFound();
  }

  const sizes = Array.from(new Set(variantMeta.map((v) => v.size))).sort((a, b) => Number(a) - Number(b));
  const colors = Array.from(new Set(variantMeta.map((v) => v.color))).sort();

  return (
    <Suspense fallback={<div className="mx-auto max-w-7xl px-4 py-12 text-sm text-zinc-500">Đang tải...</div>}>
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
