import Link from "next/link";
import { Plus } from "lucide-react";
import { backendFetch } from "@/lib/api";
import { formatVND } from "@/lib/utils";
import { ProductTableActions } from "@/components/admin/product-table-actions";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

interface AdminProductItem {
  id: string;
  name: string;
  soldCount: number;
  basePrice: number;
  salePrice: number | null;
  isActive: boolean;
  brand: { id: string; name: string };
  category: { id: string; name: string };
  images: { url: string }[];
  variants: { stock: number }[];
}

export default async function AdminProductsPage() {
  const res = await backendFetch<{ products: AdminProductItem[] }>("/api/admin/products");
  if (!res.ok) return <BackendUnavailable />;

  const { products } = res.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-zinc-950">Quản lý sản phẩm & Kho</h1>
          <p className="text-sm text-zinc-500">{products.length} sản phẩm đang quản lý</p>
        </div>
        <Link
          href="/admin/products/new"
          className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-zinc-950 px-4 text-sm font-semibold text-white hover:bg-orange-600 transition"
        >
          <Plus className="h-4 w-4" /> Thêm sản phẩm
        </Link>
      </div>

      <div className="overflow-x-auto rounded-3xl border border-zinc-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-xs font-bold uppercase text-zinc-500">
              <th className="px-4 py-3.5">Sản phẩm</th>
              <th className="px-4 py-3.5">Thương hiệu / Danh mục</th>
              <th className="px-4 py-3.5">Giá bán</th>
              <th className="px-4 py-3.5">Biến thể / Tồn kho</th>
              <th className="px-4 py-3.5">Trạng thái</th>
              <th className="px-4 py-3.5 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {products.map((p) => {
              const totalStock = p.variants.reduce((s, v) => s + v.stock, 0);
              return (
                <tr key={p.id} className="hover:bg-zinc-50/60">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={p.images[0]?.url || "/images/shoes/sneaker-01.jpg"}
                        alt={p.name}
                        className="h-11 w-14 rounded-lg bg-zinc-100 object-cover"
                      />
                      <div>
                        <p className="font-bold text-zinc-950">{p.name}</p>
                        <p className="text-xs text-zinc-400">Đã bán: {p.soldCount}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-zinc-800">{p.brand.name}</p>
                    <p className="text-xs text-zinc-500">{p.category.name}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-bold text-zinc-950">
                      {formatVND(p.salePrice ?? p.basePrice)}
                    </p>
                    {p.salePrice && (
                      <p className="text-xs text-zinc-400 line-through">{formatVND(p.basePrice)}</p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        totalStock === 0
                          ? "bg-red-100 text-red-700"
                          : totalStock <= 10
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-700"
                      }`}
                    >
                      {totalStock} đôi ({p.variants.length} biến thể)
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        p.isActive ? "bg-zinc-900 text-white" : "bg-zinc-200 text-zinc-600"
                      }`}
                    >
                      {p.isActive ? "Đang bán" : "Đang ẩn"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <ProductTableActions id={p.id} isActive={p.isActive} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
