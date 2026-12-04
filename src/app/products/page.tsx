import { Suspense } from "react";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { ProductCatalog } from "@/components/storefront/product-catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tất cả sản phẩm",
  description: "Lọc và tìm kiếm giày sneaker, giày chạy bộ và giày thời trang nam nữ theo thương hiệu, size, màu sắc và giá.",
};

export default async function ProductsPage() {
  const [brands, categories, variantMeta] = await Promise.all([
    prisma.brand.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } }),
    prisma.category.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, slug: true } }),
    prisma.productVariant.findMany({
      where: { isActive: true },
      select: { size: true, color: true },
    }),
  ]);

  const sizes = Array.from(new Set(variantMeta.map((v) => v.size))).sort((a, b) => Number(a) - Number(b));
  const colors = Array.from(new Set(variantMeta.map((v) => v.color))).sort();

  return (
    <Suspense fallback={<div className="mx-auto max-w-7xl px-4 py-12 text-sm text-zinc-500">Đang tải danh sách sản phẩm...</div>}>
      <ProductCatalog brands={brands} categories={categories} sizes={sizes} colors={colors} />
    </Suspense>
  );
}
