import { prisma } from "@/lib/prisma";
import { ProductForm } from "@/components/admin/product-form";

export const dynamic = "force-dynamic";

export default async function AdminNewProductPage() {
  const [brands, categories] = await Promise.all([
    prisma.brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.category.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-zinc-950">Thêm sản phẩm mới</h1>
        <p className="text-sm text-zinc-500">Tạo sản phẩm giày mới kèm hình ảnh và các biến thể size/màu.</p>
      </div>
      <ProductForm brands={brands} categories={categories} />
    </div>
  );
}
