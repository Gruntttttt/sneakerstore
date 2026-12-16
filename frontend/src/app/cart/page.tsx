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

export default function CartPage() {
  const router = useRouter();
  const { cartItems, cartSubtotal, refreshCart, initialized } = useStore();
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);

  useEffect(() => {
    refreshCart();
  }, [refreshCart]);

  const freeShippingThreshold = 1500000;
  const shippingFee = cartSubtotal >= freeShippingThreshold || cartSubtotal === 0 ? 0 : 30000;
  const discount = appliedCoupon ? Math.min(appliedCoupon.discountAmount, cartSubtotal) : 0;
  const total = Math.max(0, cartSubtotal - discount + shippingFee);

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
        return;
      }
      await refreshCart();
      if (appliedCoupon) setAppliedCoupon(null);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleRemove = async (itemId: string) => {
    setUpdatingId(itemId);
    try {
      await fetch(`/api/cart/${itemId}`, { method: "DELETE" });
      await refreshCart();
      toast.success("Đã xóa sản phẩm khỏi giỏ hàng");
      if (appliedCoupon) setAppliedCoupon(null);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponInput.trim()) return;
    setValidatingCoupon(true);
    try {
      const res = await fetch("/api/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: couponInput.trim(), subtotal: cartSubtotal }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Mã giảm giá không hợp lệ");
        setAppliedCoupon(null);
        return;
      }
      setAppliedCoupon({ code: data.coupon.code, discountAmount: data.discountAmount });
      toast.success(`Áp dụng mã ${data.coupon.code} thành công (-${formatVND(data.discountAmount)})`);
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleProceedCheckout = () => {
    const url = appliedCoupon
      ? `/checkout?coupon=${encodeURIComponent(appliedCoupon.code)}`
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
              </div>

              <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end">
                <div className="inline-flex h-9 items-center rounded-xl border border-zinc-200 bg-zinc-50">
                  <button
                    type="button"
                    disabled={updatingId === item.id || item.quantity <= 1}
                    onClick={() => handleQtyChange(item.id, item.quantity - 1)}
                    className="flex h-full w-9 items-center justify-center text-zinc-700 hover:bg-zinc-200/60 disabled:opacity-40 cursor-pointer rounded-l-xl"
                    aria-label="Giảm số lượng"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-8 text-center text-xs font-bold">{item.quantity}</span>
                  <button
                    type="button"
                    disabled={updatingId === item.id || item.quantity >= item.stock}
                    onClick={() => handleQtyChange(item.id, item.quantity + 1)}
                    className="flex h-full w-9 items-center justify-center text-zinc-700 hover:bg-zinc-200/60 disabled:opacity-40 cursor-pointer rounded-r-xl"
                    aria-label="Tăng số lượng"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-base font-extrabold text-zinc-950">{formatVND(item.lineTotal)}</span>
                  <button
                    type="button"
                    disabled={updatingId === item.id}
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
                <Button type="submit" variant="secondary" disabled={validatingCoupon}>
                  Áp dụng
                </Button>
              </div>
              {appliedCoupon && (
                <p className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Đã áp dụng {appliedCoupon.code} (-{formatVND(discount)})
                </p>
              )}
            </form>

            <div className="space-y-2.5 border-t border-zinc-100 pt-4 text-sm">
              <div className="flex justify-between text-zinc-600">
                <span>Tạm tính</span>
                <span className="font-semibold text-zinc-900">{formatVND(cartSubtotal)}</span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Giảm giá ({appliedCoupon?.code})</span>
                  <span className="font-semibold">-{formatVND(discount)}</span>
                </div>
              )}
              <div className="flex justify-between text-zinc-600">
                <span>Phí vận chuyển</span>
                <span className="font-semibold text-zinc-900">
                  {shippingFee === 0 ? "Miễn phí" : formatVND(shippingFee)}
                </span>
              </div>
              <div className="flex justify-between border-t border-zinc-200 pt-3 text-base font-black text-zinc-950">
                <span>Tổng cộng</span>
                <span className="text-orange-600">{formatVND(total)}</span>
              </div>
            </div>

            <Button
              type="button"
              variant="primary"
              size="lg"
              className="w-full"
              onClick={handleProceedCheckout}
            >
              Tiến hành thanh toán <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </aside>
      </div>
    </div>
  );
}
