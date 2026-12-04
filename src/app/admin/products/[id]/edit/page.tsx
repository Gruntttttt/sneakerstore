import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ProductForm } from "@/components/admin/product-form";

export const dynamic = "force-dynamic";

export default async function AdminEditProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [product, brands, categories] = await Promise.all([
    prisma.product.findUnique({
      where: { id },
      include: {
        images: { orderBy: { sortOrder: "asc" } },
        variants: { where: { isActive: true }, orderBy: [{ color: "asc" }, { size: "asc" }] },
      },
    }),
    prisma.brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.category.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
  ]);

  if (!product) notFound();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-zinc-950">Chỉnh sửa: {product.name}</h1>
        <p className="text-sm text-zinc-500">Cập nhật thông tin, giá bán, hình ảnh và tồn kho từng biến thể.</p>
      </div>
      <ProductForm
        brands={brands}
        categories={categories}
        initialData={{
          id: product.id,
          name: product.name,
          slug: product.slug,
          shortDesc: product.shortDesc || "",
          description: product.description,
          gender: product.gender,
          basePrice: product.basePrice,
          salePrice: product.salePrice,
          brandId: product.brandId,
          categoryId: product.categoryId,
          isFeatured: product.isFeatured,
          isBestSeller: product.isBestSeller,
          isActive: product.isActive,
          seoTitle: product.seoTitle || "",
          seoDescription: product.seoDescription || "",
          images: product.images.map((i) => ({
            url: i.url,
            alt: i.alt || "",
            isPrimary: i.isPrimary,
          })),
          variants: product.variants.map((v) => ({
            id: v.id,
            sku: v.sku,
            size: v.size,
            color: v.color,
            colorHex: v.colorHex || "#18181b",
            stock: v.stock,
            priceOverride: v.priceOverride ? String(v.priceOverride) : "",
            isActive: v.isActive,
          })),
        }}
      />
    </div>
  );
}
