"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Trash2, Minus, Plus, ShoppingBag, Tag, ArrowRight, CheckCircle2 } from "lucide-react";
import { useStore } from "@/store/use-store";
import { formatVND } from "@/lib/utils";
import { Button, Input } from "@/components/ui/primitives";
import { toast } from "sonner";
import { ResponsiveImage } from "@/components/ui/responsive-image";
import { CART_AVAILABILITY_LABELS, useCheckoutQuote } from "@/lib/use-checkout-quote";

export default function CartPage() {
  const router = useRouter();
  const { cartItems, cartSubtotal, cartError, refreshCart, initialized } = useStore();
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const [couponInput, setCouponInput] = useState("");
  const { quote, error, loading, blocked, coupon, applyCoupon, refreshQuote } = useCheckoutQuote(cartItems, initialized && !cartError);

  useEffect(() => {
    refreshCart();
  }, [refreshCart]);

  const handleQtyChange = async (itemId: string, nextQty: number) => {
    setUpdatingId(itemId);
    try {
      const res = await fetch(`/api/cart/${itemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quantity: nextQty }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Không thể cập nhật số lượng");
        await refreshCart();
        return;
      }
      await refreshCart();
    } catch {
      toast.error("Không thể cập nhật số lượng. Vui lòng thử lại.");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleRemove = async (itemId: string) => {
    setUpdatingId(itemId);
    try {
      const res = await fetch(`/api/cart/${itemId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Cart removal failed");
      await refreshCart();
      toast.success("Đã xóa sản phẩm khỏi giỏ hàng");
    } catch {
      toast.error("Không thể xóa sản phẩm. Vui lòng thử lại.");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleApplyCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    applyCoupon(couponInput);
  };

  const handleProceedCheckout = () => {
    if (!quote || updatingId) return;
    const url = quote.couponCode
      ? `/checkout?coupon=${encodeURIComponent(quote.couponCode)}`
      : "/checkout";
    router.push(url);
  };

  if (!initialized) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-16 text-center text-sm text-zinc-500">
        Đang tải giỏ hàng...
      </div>
    );
  }

  if (cartError) {
    return <div role="alert" className="mx-auto max-w-lg px-4 py-20 text-center">{cartError} <button className="underline" type="button" onClick={() => void refreshCart()}>Thử tải lại giỏ hàng</button></div>;
  }

  if (cartItems.length === 0) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center justify-center px-4 py-20 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-zinc-100 text-zinc-400">
          <ShoppingBag className="h-8 w-8" />
        </div>
        <h1 className="mt-5 text-2xl font-extrabold text-zinc-950">Giỏ hàng của bạn đang trống</h1>
        <p className="mt-2 text-sm text-zinc-500">
          Hãy khám phá những mẫu sneaker và giày thể thao mới nhất để thêm vào giỏ nhé!
        </p>
        <Link
          href="/products"
          className="mt-7 inline-flex h-11 items-center gap-2 rounded-full bg-zinc-950 px-7 text-sm font-semibold text-white hover:bg-orange-600 transition"
        >
          Tiếp tục mua sắm <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-black text-zinc-950 sm:text-3xl">Giỏ hàng của bạn</h1>
      <p className="mt-1 text-sm text-zinc-500">{cartItems.length} dòng sản phẩm trong giỏ</p>
      {blocked && (
        <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Kiểm tra các mặt hàng được đánh dấu. Hãy giảm số lượng hoặc xóa chúng trước khi thanh toán.
        </p>
      )}

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Cart items list */}
        <div className="lg:col-span-8 space-y-4">
          {cartItems.map((item) => (
            <div
              key={item.id}
              className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-4 sm:flex-row sm:items-center"
            >
              <Link
                href={`/products/${item.productSlug}`}
                className="h-24 w-28 shrink-0 overflow-hidden rounded-xl bg-zinc-100"
              >
                <ResponsiveImage src={item.imageUrl} alt={item.productName} sizes="112px" className="h-full w-full object-cover" />
              </Link>

              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">{item.brandName}</p>
                <Link
                  href={`/products/${item.productSlug}`}
                  className="text-base font-bold text-zinc-950 hover:text-orange-600 transition"
                >
                  {item.productName}
                </Link>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-zinc-500">
                  <span>Size: <strong className="text-zinc-800">{item.size}</strong></span>
                  <span>Màu: <strong className="text-zinc-800">{item.color}</strong></span>
                  <span>Kho còn: {item.stock}</span>
                </div>
                <p className="mt-2 text-sm font-bold text-zinc-900">{formatVND(item.unitPrice)}</p>
                {item.availability !== "AVAILABLE" && (
                  <p className="mt-1 text-xs font-semibold text-amber-800">{CART_AVAILABILITY_LABELS[item.availability]}</p>
                )}
              </div>

              <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end">
                <div className="inline-flex h-9 items-center rounded-xl border border-zinc-200 bg-zinc-50">
                  <button
                    type="button"
                    disabled={Boolean(updatingId) || item.quantity <= 1 || item.availability === "UNAVAILABLE" || item.availability === "OUT_OF_STOCK"}
                    onClick={() => handleQtyChange(item.id, Math.min(item.quantity - 1, item.stock))}
                    className="flex h-full w-9 items-center justify-center text-zinc-700 hover:bg-zinc-200/60 disabled:opacity-40 cursor-pointer rounded-l-xl"
                    aria-label="Giảm số lượng"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-8 text-center text-xs font-bold">{item.quantity}</span>
                  <button
                    type="button"
                    disabled={Boolean(updatingId) || item.availability !== "AVAILABLE" || item.quantity >= item.stock}
                    onClick={() => handleQtyChange(item.id, item.quantity + 1)}
                    className="flex h-full w-9 items-center justify-center text-zinc-700 hover:bg-zinc-200/60 disabled:opacity-40 cursor-pointer rounded-r-xl"
                    aria-label="Tăng số lượng"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-base font-extrabold text-zinc-950">{item.availability === "AVAILABLE" ? formatVND(item.lineTotal) : "Chưa tính"}</span>
                  <button
                    type="button"
                    disabled={Boolean(updatingId)}
                    onClick={() => handleRemove(item.id)}
                    aria-label="Xóa sản phẩm"
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600 transition cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}

          <div className="pt-2">
            <Link href="/products" className="text-sm font-semibold text-zinc-600 hover:text-zinc-950">
              ← Tiếp tục mua sắm
            </Link>
          </div>
        </div>

        {/* Summary */}
        <aside className="lg:col-span-4">
          <div className="sticky top-24 rounded-3xl border border-zinc-200 bg-white p-6 space-y-5">
            <h2 className="text-lg font-extrabold text-zinc-950">Tóm tắt đơn hàng</h2>

            {/* Coupon */}
            <form onSubmit={handleApplyCoupon} className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1">
                <Tag className="h-3.5 w-3.5" /> Mã giảm giá
              </label>
              <div className="flex gap-2">
                <Input
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="VD: WELCOME10"
                />
                <Button type="submit" variant="secondary" disabled={blocked || loading}>
                  Áp dụng
                </Button>
              </div>
              {quote?.couponCode && (
                <p className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Đã áp dụng {quote.couponCode}
                </p>
              )}
              {coupon && <button type="button" className="text-xs underline" onClick={() => { setCouponInput(""); applyCoupon(""); }}>Bỏ mã giảm giá</button>}
            </form>
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error} <button type="button" className="underline" onClick={async () => { await refreshCart(); refreshQuote(); }}>Tải lại báo giá</button>
              </p>
            )}
            {loading && <p role="status" className="text-sm text-zinc-500">Đang tính tổng tiền…</p>}

            <div className="space-y-2.5 border-t border-zinc-100 pt-4 text-sm">
              <div className="flex justify-between text-zinc-600">
                <span>Tạm tính</span>
                <span className="font-semibold text-zinc-900">{formatVND(quote?.subtotal ?? cartSubtotal)}</span>
              </div>
              {quote && quote.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Giảm giá ({quote.couponCode})</span>
                  <span className="font-semibold">-{formatVND(quote.discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-zinc-600">
                <span>Phí vận chuyển</span>
                <span className="font-semibold text-zinc-900">
                  {quote ? quote.shippingFee === 0 ? "Miễn phí" : formatVND(quote.shippingFee) : "—"}
                </span>
              </div>
              <div className="flex justify-between border-t border-zinc-200 pt-3 text-base font-black text-zinc-950">
                <span>Tổng cộng</span>
                <span className="text-orange-600">{quote ? formatVND(quote.totalAmount) : "—"}</span>
              </div>
            </div>

            <Button
              type="button"
              variant="primary"
              size="lg"
              className="w-full"
              onClick={handleProceedCheckout}
              disabled={!quote || Boolean(updatingId)}
            >
              Tiến hành thanh toán <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </aside>
      </div>
    </div>
  );
}
