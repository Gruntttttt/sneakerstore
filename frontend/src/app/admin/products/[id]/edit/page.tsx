import { notFound } from "next/navigation";
import { backendFetch } from "@/lib/api";
import type { Gender } from "@/lib/types";
import { ProductForm } from "@/components/admin/product-form";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

interface ProductEditPayload {
  product: {
    id: string;
    inventoryVersion: string;
    name: string;
    slug: string;
    shortDesc: string | null;
    description: string;
    gender: Gender;
    basePrice: number;
    salePrice: number | null;
    brandId: string;
    categoryId: string;
    isFeatured: boolean;
    isBestSeller: boolean;
    isActive: boolean;
    seoTitle: string | null;
    seoDescription: string | null;
    images: { url: string; alt: string | null; isPrimary: boolean }[];
    variants: {
      id: string;
      sku: string;
      size: string;
      color: string;
      colorHex: string | null;
      stock: number;
      priceOverride: number | null;
      isActive: boolean;
    }[];
  };
}

export default async function AdminEditProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [productRes, brandsRes, categoriesRes] = await Promise.all([
    backendFetch<ProductEditPayload>(`/api/admin/products/${encodeURIComponent(id)}`),
    backendFetch<{ brands: { id: string; name: string }[] }>("/api/admin/brands"),
    backendFetch<{ categories: { id: string; name: string }[] }>("/api/admin/categories"),
  ]);

  if (!productRes.ok) {
    if (productRes.unavailable) return <BackendUnavailable />;
    notFound();
  }
  if (!brandsRes.ok || !categoriesRes.ok) {
    return <BackendUnavailable />;
  }

  const { product } = productRes.data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-zinc-950">Chỉnh sửa: {product.name}</h1>
        <p className="text-sm text-zinc-500">
          Cập nhật thông tin, giá bán, hình ảnh và tồn kho từng biến thể.
        </p>
      </div>
      <ProductForm
        brands={brandsRes.data.brands}
        categories={categoriesRes.data.categories}
        initialData={{
          id: product.id,
          inventoryVersion: product.inventoryVersion,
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
