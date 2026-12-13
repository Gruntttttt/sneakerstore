import { backendFetch } from "@/lib/api";
import { ProductForm } from "@/components/admin/product-form";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

export default async function AdminNewProductPage() {
  const [brandsRes, categoriesRes] = await Promise.all([
    backendFetch<{ brands: { id: string; name: string }[] }>("/api/admin/brands"),
    backendFetch<{ categories: { id: string; name: string }[] }>("/api/admin/categories"),
  ]);

  if (!brandsRes.ok || !categoriesRes.ok) {
    return <BackendUnavailable />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-zinc-950">Thêm sản phẩm mới</h1>
        <p className="text-sm text-zinc-500">
          Tạo sản phẩm giày mới kèm hình ảnh và các biến thể size/màu.
        </p>
      </div>
      <ProductForm brands={brandsRes.data.brands} categories={categoriesRes.data.categories} />
    </div>
  );
}
