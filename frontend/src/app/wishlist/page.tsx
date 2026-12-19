"use client";

import Link from "next/link";
import { Heart, ArrowRight } from "lucide-react";
import { useStore } from "@/store/use-store";
import { ProductCard, type ProductCardData } from "@/components/storefront/product-card";
import { useClientList } from "@/lib/use-client-list";

export default function WishlistPage() {
  const { user, initialized, wishlistIds } = useStore();
  const { items: visible, loading, error, reload } = useClientList<ProductCardData>(
    user ? `/api/wishlist?requireAuth=true&saved=${wishlistIds.length}` : "", "items"
  );

  if (initialized && !user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <Heart className="mx-auto h-12 w-12 text-zinc-300" />
        <h1 className="mt-4 text-2xl font-extrabold text-zinc-950">Đăng nhập để xem sản phẩm yêu thích</h1>
        <p className="mt-2 text-sm text-zinc-500">Lưu những đôi giày bạn quan tâm để theo dõi giá và mua sắm nhanh hơn.</p>
        <Link
          href="/login?next=/wishlist"
          className="mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-zinc-950 px-7 text-sm font-semibold text-white"
        >
          Đăng nhập ngay <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-black text-zinc-950 sm:text-3xl">Sản phẩm yêu thích</h1>
      {initialized && !loading && !error && <p className="mt-1 text-sm text-zinc-500">{visible.length} sản phẩm đã lưu</p>}

      {error ? (
        <p role="alert" className="mt-10 text-sm text-red-700">{error} <button className="underline" onClick={reload}>Thử lại</button></p>
      ) : !initialized || loading ? (
        <p className="mt-10 text-sm text-zinc-500">Đang tải danh sách yêu thích...</p>
      ) : visible.length === 0 ? (
        <div className="mt-10 rounded-3xl border border-dashed border-zinc-300 bg-white py-16 text-center">
          <Heart className="mx-auto h-10 w-10 text-zinc-300" />
          <p className="mt-3 text-base font-bold text-zinc-800">Danh sách yêu thích đang trống</p>
          <Link
            href="/products"
            className="mt-5 inline-flex h-10 items-center rounded-full bg-zinc-950 px-6 text-xs font-semibold text-white"
          >
            Khám phá sản phẩm
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {visible.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  );
}
