import { Suspense } from "react";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { ProductCatalog } from "@/components/storefront/product-catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tìm kiếm sản phẩm",
  description: "Tìm kiếm giày sneaker, giày thể thao theo tên sản phẩm và thương hiệu tại SneakerStore.",
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const sp = await searchParams;
  const [brands, categories, variantMeta] = await Promise.all([
    prisma.brand.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } }),
    prisma.category.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, slug: true } }),
    prisma.productVariant.findMany({ where: { isActive: true }, select: { size: true, color: true } }),
  ]);

  const sizes = Array.from(new Set(variantMeta.map((v) => v.size))).sort((a, b) => Number(a) - Number(b));
  const colors = Array.from(new Set(variantMeta.map((v) => v.color))).sort();

  return (
    <Suspense fallback={<div className="mx-auto max-w-7xl px-4 py-12 text-sm text-zinc-500">Đang tìm kiếm...</div>}>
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
