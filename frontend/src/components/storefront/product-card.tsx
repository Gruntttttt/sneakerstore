"use client";

import Link from "next/link";
import { useState } from "react";
import { Heart, Star, ArrowUpRight } from "lucide-react";
import { useStore } from "@/store/use-store";
import { calcDiscountPercent, formatVND } from "@/lib/utils";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { ResponsiveImage } from "@/components/ui/responsive-image";

export interface ProductCardData {
  id: string;
  name: string;
  slug: string;
  basePrice: number;
  salePrice: number | null;
  catalogPrice: number;
  catalogPriceVaries: boolean;
  ratingAvg?: number;
  ratingCount?: number;
  brand: { name: string; slug: string };
  images: { url: string; alt?: string | null }[];
  variants: { stock: number }[];
}

// Slot width in the usual grid "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4" (max-w-7xl):
// lets the browser pick the smallest WebP variant that is still sharp on this screen.
const GRID4_SIZES =
  "(min-width: 1280px) 296px, (min-width: 1024px) 23vw, (min-width: 640px) 47vw, calc(100vw - 32px)";

export function ProductCard({
  product,
  imageSizes = GRID4_SIZES,
}: {
  product: ProductCardData;
  /** CSS width of the card image for srcset selection; override when the grid differs. */
  imageSizes?: string;
}) {
  const router = useRouter();
  const { wishlistIds, toggleWishlist } = useStore();
  const isWished = wishlistIds.includes(product.id);
  const [updatingWishlist, setUpdatingWishlist] = useState(false);

  const totalStock = product.variants.reduce((sum, v) => sum + v.stock, 0);
  const inStock = totalStock > 0;
  const displayPrice = product.catalogPrice;
  const discount = product.catalogPriceVaries ? 0 : calcDiscountPercent(product.basePrice, displayPrice);
  const primaryImg = product.images[0]?.url || "";

  const handleWishlist = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (updatingWishlist) return;
    setUpdatingWishlist(true);
    const res = await toggleWishlist(product.id).finally(() => setUpdatingWishlist(false));
    if (!res.ok) {
      toast.error(res.error || "Vui lòng đăng nhập để yêu thích sản phẩm");
      if (res.status === 401) router.push("/login");
      return;
    }
    toast.success(res.wished ? "Đã thêm vào danh sách yêu thích" : "Đã xóa khỏi danh sách yêu thích");
  };

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-zinc-200/80 bg-white transition-all duration-300 hover:-translate-y-1 hover:border-zinc-300 hover:shadow-lg">
      {/* Image container */}
      <Link
        href={`/products/${product.slug}`}
        className="relative block aspect-[4/3] overflow-hidden bg-zinc-100"
      >
        <ResponsiveImage
          src={primaryImg}
          alt={product.images[0]?.alt || product.name}
          sizes={imageSizes}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
        />

        {/* Badges */}
        <div className="absolute left-3 top-3 flex flex-col gap-1.5">
          {discount > 0 && (
            <span className="rounded-full bg-orange-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm">
              -{discount}%
            </span>
          )}
          {!inStock && (
            <span className="rounded-full bg-zinc-900/85 px-2.5 py-1 text-[11px] font-semibold text-white">
              Hết hàng
            </span>
          )}
        </div>

        {/* Wishlist button */}
        <button
          type="button"
          onClick={handleWishlist}
          disabled={updatingWishlist}
          aria-label={isWished ? "Bỏ yêu thích" : "Thêm vào yêu thích"}
          className={`absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-sm transition cursor-pointer ${
            isWished
              ? "border-red-200 bg-red-50 text-red-600"
              : "border-white/70 bg-white/85 text-zinc-700 hover:bg-white hover:text-red-500"
          }`}
        >
          <Heart className={`h-4 w-4 ${isWished ? "fill-current" : ""}`} />
        </button>
      </Link>

      {/* Info */}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
            {product.brand.name}
          </span>
          {product.ratingCount && product.ratingCount > 0 ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-700">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
              {product.ratingAvg?.toFixed(1)}
            </span>
          ) : (
            <span className={`text-[11px] font-semibold ${inStock ? "text-emerald-600" : "text-red-500"}`}>
              {inStock ? "Còn hàng" : "Tạm hết"}
            </span>
          )}
        </div>

        <Link
          href={`/products/${product.slug}`}
          className="mt-1.5 line-clamp-1 text-sm font-bold text-zinc-900 group-hover:text-orange-600 transition-colors"
        >
          {product.name}
        </Link>

        <div className="mt-3 flex items-baseline gap-2">
          <span className="text-base font-extrabold text-zinc-950">{product.catalogPriceVaries ? "Từ " : ""}{formatVND(displayPrice)}</span>
          {discount > 0 && (
            <span className="text-xs font-medium text-zinc-400 line-through">
              {formatVND(product.basePrice)}
            </span>
          )}
        </div>

        <div className="mt-4 pt-3 border-t border-zinc-100">
          <Link
            href={`/products/${product.slug}`}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-950 py-2 text-xs font-semibold text-white transition hover:bg-orange-600"
          >
            Xem chi tiết
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </article>
  );
}
