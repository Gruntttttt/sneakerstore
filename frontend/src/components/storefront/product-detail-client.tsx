"use client";

import { useState, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  Heart,
  ShoppingBag,
  Zap,
  Minus,
  Plus,
  Ruler,
  ShieldCheck,
  Truck,
  RefreshCw,
  Star,
  X,
  Check,
} from "lucide-react";
import { useStore } from "@/store/use-store";
import { calcDiscountPercent, formatVND, getEffectivePrice } from "@/lib/utils";
import { Button, Textarea, Input } from "@/components/ui/primitives";
import { toast } from "sonner";
import { ResponsiveImage } from "@/components/ui/responsive-image";
import { requestJson, requestMessage } from "@/lib/client-request";

interface VariantDTO {
  id: string;
  sku: string;
  size: string;
  color: string;
  colorHex: string | null;
  stock: number;
  priceOverride: number | null;
}

interface ReviewDTO {
  id: string;
  rating: number;
  title: string | null;
  comment: string;
  createdAt: string;
  user: { name: string };
}

interface ProductDetailProps {
  product: {
    id: string;
    name: string;
    slug: string;
    shortDesc: string | null;
    description: string;
    gender: string;
    basePrice: number;
    salePrice: number | null;
    ratingAvg: number;
    ratingCount: number;
    brand: { name: string; slug: string };
    category: { name: string; slug: string };
    images: { id: string; url: string; alt: string | null }[];
    variants: VariantDTO[];
  };
  reviews: ReviewDTO[];
  canReview: boolean;
  returnPolicy: string;
}

export function ProductDetailClient({
  product,
  reviews: initialReviews,
  canReview,
  returnPolicy,
}: ProductDetailProps) {
  const router = useRouter();
  const { addToCart, toggleWishlist, wishlistIds, user } = useStore();
  const isWished = wishlistIds.includes(product.id);

  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const sizeGuide = useRef<HTMLDialogElement>(null);

  // Extract unique colors
  const colors = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const v of product.variants) {
      if (!map.has(v.color)) map.set(v.color, v.colorHex);
    }
    return Array.from(map.entries()).map(([name, hex]) => ({ name, hex }));
  }, [product.variants]);

  const [selectedColor, setSelectedColor] = useState(colors[0]?.name || "");

  // Variants for selected color
  const colorVariants = useMemo(
    () =>
      product.variants
        .filter((v) => v.color === selectedColor)
        .sort((a, b) => Number(a.size) - Number(b.size)),
    [product.variants, selectedColor]
  );

  const defaultVariant =
    colorVariants.find((v) => v.stock > 0) || colorVariants[0] || product.variants[0];

  const [selectedVariantId, setSelectedVariantId] = useState(defaultVariant?.id || "");
  const selectedVariant =
    product.variants.find((v) => v.id === selectedVariantId) || defaultVariant;

  const [quantity, setQuantity] = useState(1);
  const [submittingCart, setSubmittingCart] = useState(false);

  // Reviews state
  const [reviews, setReviews] = useState<ReviewDTO[]>(initialReviews);
  const reviewAverage = reviews.length ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length : 0;
  const [rating, setRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState("");
  const [reviewComment, setReviewComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);

  const handleColorChange = (colorName: string) => {
    setSelectedColor(colorName);
    const matching = product.variants.filter((v) => v.color === colorName);
    const firstInStock = matching.find((v) => v.stock > 0) || matching[0];
    if (firstInStock) {
      setSelectedVariantId(firstInStock.id);
      setQuantity(1);
    }
  };

  const effectivePrice = getEffectivePrice(
    product.basePrice,
    product.salePrice,
    selectedVariant?.priceOverride
  );
  const discount = calcDiscountPercent(product.basePrice, effectivePrice);
  const maxStock = selectedVariant?.stock ?? 0;
  const totalProductStock = product.variants.reduce((sum, v) => sum + v.stock, 0);

  const handleAdd = async (buyNow = false) => {
    if (!selectedVariant) {
      toast.error("Vui lòng chọn size và màu sắc");
      return;
    }
    if (selectedVariant.stock <= 0) {
      toast.error("Biến thể này hiện đã hết hàng");
      return;
    }
    setSubmittingCart(true);
    try {
      const res = await addToCart(selectedVariant.id, quantity);
      if (!res.ok) {
        toast.error(res.error || "Không thể thêm vào giỏ hàng");
        return;
      }
      if (buyNow) {
        router.push("/checkout");
      } else {
        toast.success(`Đã thêm ${product.name} (Size ${selectedVariant.size}) vào giỏ hàng`);
      }
    } finally {
      setSubmittingCart(false);
    }
  };

  const handleWishlist = async () => {
    const res = await toggleWishlist(product.id);
    if (!res.ok) {
      toast.error(res.error || "Vui lòng đăng nhập");
      if (res.status === 401) router.push("/login");
      return;
    }
    toast.success(res.wished ? "Đã thêm vào danh sách yêu thích" : "Đã bỏ khỏi danh sách yêu thích");
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingReview) return;
    if (!reviewComment.trim()) {
      toast.error("Vui lòng nhập nội dung nhận xét");
      return;
    }
    setSubmittingReview(true);
    try {
      const { review } = await requestJson<{ review: ReviewDTO }>("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          rating,
          title: reviewTitle,
          comment: reviewComment,
        }),
      });
      toast.success("Cảm ơn bạn đã đánh giá sản phẩm!");
      setReviews((prev) => [review, ...prev.filter((entry) => entry.id !== review.id)]);
      setReviewTitle("");
      setReviewComment("");
      router.refresh();
    } catch (error) {
      toast.error(requestMessage(error));
    } finally {
      setSubmittingReview(false);
    }
  };

  const images =
    product.images.length > 0
      ? product.images
      : [{ id: "fallback", url: "/images/shoes/sneaker-01.jpg", alt: product.name }];

  return (
    <div className="space-y-16">
      {/* Main Product Grid */}
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        {/* Left: Gallery */}
        <div className="lg:col-span-7 space-y-4">
          <div className="relative aspect-[4/3] overflow-hidden rounded-3xl border border-zinc-200 bg-zinc-100">
            <ResponsiveImage
              src={images[activeImageIdx]?.url || images[0].url}
              alt={images[activeImageIdx]?.alt || product.name}
              sizes="(min-width: 1280px) 720px, (min-width: 1024px) 58vw, calc(100vw - 32px)"
              loading="eager"
              fetchPriority="high"
              className="h-full w-full object-cover"
            />
            {discount > 0 && (
              <span className="absolute left-4 top-4 rounded-full bg-orange-600 px-3 py-1 text-xs font-bold text-white">
                Giảm {discount}%
              </span>
            )}
          </div>

          {images.length > 1 && (
            <div className="grid grid-cols-4 gap-3">
              {images.map((img, idx) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => setActiveImageIdx(idx)}
                  className={`aspect-[4/3] overflow-hidden rounded-2xl border-2 transition cursor-pointer ${
                    idx === activeImageIdx
                      ? "border-zinc-950"
                      : "border-transparent opacity-70 hover:opacity-100"
                  }`}
                >
                  <ResponsiveImage
                    src={img.url}
                    alt={img.alt || product.name}
                    sizes="(min-width: 1280px) 170px, (min-width: 1024px) 14vw, 25vw"
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Info & Variant Picker */}
        <div className="lg:col-span-5 space-y-6">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-widest text-orange-600">
                {product.brand.name} • {product.category.name}
              </span>
              {reviews.length > 0 && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-zinc-800">
                  <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                  {reviewAverage.toFixed(1)} ({reviews.length} đánh giá)
                </span>
              )}
            </div>
            <h1 className="mt-2 text-2xl font-black tracking-tight text-zinc-950 sm:text-3xl">
              {product.name}
            </h1>
            {product.shortDesc && <p className="mt-2 text-sm text-zinc-600">{product.shortDesc}</p>}

            <div className="mt-4 flex items-baseline gap-3">
              <span className="text-3xl font-black text-zinc-950">{formatVND(effectivePrice)}</span>
              {discount > 0 && (
                <span className="text-base font-medium text-zinc-400 line-through">
                  {formatVND(product.basePrice)}
                </span>
              )}
            </div>
          </div>

          {/* Color picker */}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-zinc-500">
              Màu sắc: <span className="text-zinc-950">{selectedColor}</span>
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {colors.map((c) => {
                const active = c.name === selectedColor;
                return (
                  <button
                    key={c.name}
                    type="button"
                    onClick={() => handleColorChange(c.name)}
                    className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                      active
                        ? "border-zinc-950 bg-zinc-950 text-white"
                        : "border-zinc-200 bg-white text-zinc-800 hover:border-zinc-400"
                    }`}
                  >
                    {c.hex && (
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-zinc-300"
                        style={{ backgroundColor: c.hex }}
                      />
                    )}
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Size picker */}
          <div>
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                Chọn kích thước (EU)
              </p>
              <button
                type="button"
                onClick={() => sizeGuide.current?.showModal()}
                className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:underline cursor-pointer"
              >
                <Ruler className="h-3.5 w-3.5" /> Hướng dẫn chọn size
              </button>
            </div>
            <div className="mt-2.5 grid grid-cols-4 gap-2 sm:grid-cols-5">
              {colorVariants.map((v) => {
                const outOfStock = v.stock <= 0;
                const active = v.id === selectedVariant?.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    disabled={outOfStock}
                    onClick={() => {
                      setSelectedVariantId(v.id);
                      setQuantity(1);
                    }}
                    className={`relative flex h-11 flex-col items-center justify-center rounded-xl border text-sm font-bold transition ${
                      outOfStock
                        ? "cursor-not-allowed border-zinc-200 bg-zinc-100 text-zinc-400 line-through"
                        : active
                          ? "border-zinc-950 bg-zinc-950 text-white cursor-pointer"
                          : "border-zinc-200 bg-white text-zinc-900 hover:border-zinc-900 cursor-pointer"
                    }`}
                  >
                    {v.size}
                  </button>
                );
              })}
            </div>

            {/* Per-variant stock indicator */}
            <div className="mt-3 flex items-center justify-between text-xs">
              {selectedVariant && selectedVariant.stock > 0 ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                  <Check className="h-4 w-4" />
                  Còn {selectedVariant.stock} đôi (SKU: {selectedVariant.sku})
                </span>
              ) : (
                <span className="font-semibold text-red-600">
                  {totalProductStock === 0
                    ? "Sản phẩm hiện đã hết hàng"
                    : "Size này đã hết hàng — vui lòng chọn size hoặc màu khác"}
                </span>
              )}
            </div>
          </div>

          {/* Quantity + CTA buttons */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-3">
              <div className="inline-flex h-12 items-center rounded-xl border border-zinc-300 bg-white">
                <button
                  type="button"
                  aria-label="Giảm số lượng"
                  disabled={quantity <= 1 || maxStock === 0}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="flex h-full w-11 items-center justify-center text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 cursor-pointer rounded-l-xl"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-10 text-center text-sm font-bold">{quantity}</span>
                <button
                  type="button"
                  aria-label="Tăng số lượng"
                  disabled={quantity >= maxStock || maxStock === 0}
                  onClick={() => setQuantity((q) => Math.min(maxStock, q + 1))}
                  className="flex h-full w-11 items-center justify-center text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 cursor-pointer rounded-r-xl"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <Button
                type="button"
                variant="primary"
                size="lg"
                className="flex-1"
                disabled={submittingCart || maxStock === 0}
                onClick={() => handleAdd(false)}
              >
                <ShoppingBag className="h-4 w-4" />
                {maxStock === 0 ? "Hết hàng" : "Thêm vào giỏ"}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-12 w-12"
                aria-label="Yêu thích"
                onClick={handleWishlist}
              >
                <Heart className={`h-5 w-5 ${isWished ? "fill-red-500 text-red-500" : ""}`} />
              </Button>
            </div>

            <Button
              type="button"
              variant="accent"
              size="lg"
              className="w-full"
              disabled={submittingCart || maxStock === 0}
              onClick={() => handleAdd(true)}
            >
              <Zap className="h-4 w-4" /> Mua ngay
            </Button>
          </div>

          {/* Policies box */}
          <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-2.5 text-xs text-zinc-600">
            <div className="flex items-center gap-2.5">
              <Truck className="h-4 w-4 text-orange-600 shrink-0" />
              <span>COD toàn quốc. Xem phí vận chuyển trong giỏ hàng.</span>
            </div>
            <div className="flex items-center gap-2.5">
              <RefreshCw className="h-4 w-4 text-orange-600 shrink-0" />
              <span>{returnPolicy}</span>
            </div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-orange-600 shrink-0" />
              <span>Kiểm tra hàng & đúng size trước khi thanh toán.</span>
            </div>
          </div>
        </div>
      </div>

      {/* Product Description */}
      <section className="rounded-3xl border border-zinc-200 bg-white p-6 sm:p-8">
        <h2 className="text-xl font-extrabold text-zinc-950">Mô tả sản phẩm</h2>
        <div className="mt-4 whitespace-pre-line text-sm leading-relaxed text-zinc-600">
          {product.description}
        </div>
      </section>

      {/* Reviews Section */}
      <section className="rounded-3xl border border-zinc-200 bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-extrabold text-zinc-950">Đánh giá từ khách hàng</h2>
            <p className="text-sm text-zinc-500">
              {reviews.length > 0
                ? `Điểm trung bình ${reviewAverage.toFixed(1)}/5 từ ${reviews.length} đánh giá đã xác minh`
                : "Chưa có đánh giá nào cho sản phẩm này."}
            </p>
          </div>
        </div>

        {/* Review Form */}
        <div className="mt-6 rounded-2xl border border-zinc-200 bg-zinc-50 p-5">
          {canReview ? (
            <form onSubmit={handleSubmitReview} className="space-y-4">
              <h3 className="text-sm font-bold text-zinc-900">Viết đánh giá của bạn (Đã mua hàng)</h3>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    className="p-1 cursor-pointer"
                    aria-label={`${star} sao`}
                  >
                    <Star
                      className={`h-6 w-6 ${
                        star <= rating ? "fill-amber-400 text-amber-400" : "text-zinc-300"
                      }`}
                    />
                  </button>
                ))}
              </div>
              <Input
                aria-label="Tiêu đề đánh giá"
                value={reviewTitle}
                onChange={(e) => setReviewTitle(e.target.value)}
                placeholder="Tiêu đề ngắn (không bắt buộc)"
              />
              <Textarea
                aria-label="Nội dung đánh giá"
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Chia sẻ trải nghiệm về chất liệu, độ êm và form size..."
                required
              />
              <Button type="submit" variant="primary" disabled={submittingReview}>
                {submittingReview ? "Đang gửi..." : "Gửi đánh giá"}
              </Button>
            </form>
          ) : (
            <p className="text-sm text-zinc-600">
              {user
                ? "Chỉ khách hàng đã mua và nhận thành công sản phẩm này mới có thể gửi đánh giá."
                : "Vui lòng đăng nhập và hoàn tất đơn hàng để gửi đánh giá cho sản phẩm này."}
            </p>
          )}
        </div>

        {/* Reviews List */}
        {reviews.length > 0 && (
          <div className="mt-6 divide-y divide-zinc-100">
            {reviews.map((rev) => (
              <div key={rev.id} className="py-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-zinc-900">{rev.user.name}</span>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                      Đã mua hàng
                    </span>
                  </div>
                  <span className="text-xs text-zinc-400">
                    {new Date(rev.createdAt).toLocaleDateString("vi-VN")}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      className={`h-4 w-4 ${
                        s <= rev.rating ? "fill-amber-400 text-amber-400" : "text-zinc-200"
                      }`}
                    />
                  ))}
                </div>
                {rev.title && <p className="mt-2 text-sm font-bold text-zinc-900">{rev.title}</p>}
                <p className="mt-1 text-sm text-zinc-600">{rev.comment}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Size Guide Modal */}
      <dialog ref={sizeGuide} aria-labelledby="size-guide-title"
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
        className="m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-auto rounded-3xl bg-white shadow-2xl backdrop:bg-black/50">
          <div className="p-6">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <h3 id="size-guide-title" className="text-lg font-extrabold text-zinc-950">Bảng quy đổi kích thước giày</h3>
              <button
                type="button"
                aria-label="Đóng bảng kích thước"
                onClick={() => sizeGuide.current?.close()}
                className="rounded-lg p-1.5 hover:bg-zinc-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 text-xs uppercase text-zinc-500">
                    <th className="py-2">Size EU</th>
                    <th className="py-2">Size US</th>
                    <th className="py-2">Chiều dài chân (cm)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {[
                    ["36", "5.5", "22.5 cm"],
                    ["37", "6.5", "23.5 cm"],
                    ["38", "7", "24.0 cm"],
                    ["39", "7.5", "24.5 cm"],
                    ["40", "8", "25.0 cm"],
                    ["41", "8.5", "26.0 cm"],
                    ["42", "9", "26.5 cm"],
                    ["43", "10", "27.5 cm"],
                    ["44", "10.5", "28.0 cm"],
                  ].map(([eu, us, cm]) => (
                    <tr key={eu}>
                      <td className="py-2 font-bold">{eu}</td>
                      <td className="py-2">{us}</td>
                      <td className="py-2">{cm}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-4 text-xs text-zinc-500">
              Mẹo: Nếu bàn chân bè ngang, bạn nên tăng thêm 0.5 – 1 size để mang thoải mái hơn.
            </p>
          </div>
      </dialog>
    </div>
  );
}
