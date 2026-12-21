"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { checkoutSchema } from "@/lib/validators";
import { useStore } from "@/store/use-store";
import { formatVND } from "@/lib/utils";
import { Button, Input, Textarea } from "@/components/ui/primitives";
import { Truck, ShieldCheck, Tag, Lock } from "lucide-react";
import { toast } from "sonner";
import type { z } from "zod";
import { CART_AVAILABILITY_LABELS, useCheckoutQuote } from "@/lib/use-checkout-quote";
import { readCheckoutIntent, recoverCheckoutIntent, saveCheckoutIntent } from "@/lib/checkout-intent";
import { requestJson, requestMessage } from "@/lib/client-request";

type CheckoutValues = z.input<typeof checkoutSchema>;

interface SavedAddress {
  id: string;
  receiverName: string;
  phone: string;
  street: string;
  ward: string;
  province: string;
  isDefault: boolean;
}

function CheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCoupon = searchParams.get("coupon") || "";

  const { user, cartItems, cartError, refreshCart, initialized } = useStore();
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [addressError, setAddressError] = useState("");
  const [couponCode, setCouponCode] = useState(initialCoupon);
  const [submitting, setSubmitting] = useState(false);
  const [recovering, setRecovering] = useState(true);
  const [recoveryAttempt, setRecoveryAttempt] = useState(0);
  const [orderMessage, setOrderMessage] = useState("");
  const [intentNeedsAttention, setIntentNeedsAttention] = useState(false);
  const { quote, error, loading, blocked, coupon, applyCoupon, refreshQuote } =
    useCheckoutQuote(cartItems, initialized && !cartError, initialCoupon);

  const submittingRef = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    async function recoverOrder() {
      await Promise.resolve();
      if (controller.signal.aborted) return;
      const intent = readCheckoutIntent();
      if (!intent) {
        setRecovering(false);
        return;
      }
      setRecovering(true);
      try {
        const result = await recoverCheckoutIntent(intent.key, controller.signal);
        if (controller.signal.aborted) return;
        if (result.scope !== intent.scope) saveCheckoutIntent(null);
        else if (result.orderCode) {
          saveCheckoutIntent(null);
          router.replace(`/checkout/success?code=${encodeURIComponent(result.orderCode)}`);
          return;
        }
        setOrderMessage("");
        setIntentNeedsAttention(false);
      } catch {
        if (!controller.signal.aborted) {
          setOrderMessage("Chưa kiểm tra được lần đặt hàng trước. Bạn có thể thử kiểm tra lại.");
          setIntentNeedsAttention(true);
        }
      } finally {
        if (!controller.signal.aborted) setRecovering(false);
      }
    }
    void recoverOrder();
    return () => controller.abort();
  }, [recoveryAttempt, router]);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<CheckoutValues>({
    resolver: zodResolver(checkoutSchema),
    defaultValues: {
      paymentMethod: "COD",
      receiverName: "",
      receiverPhone: "",
      receiverEmail: "",
      shippingAddress: "",
      ward: "",
      province: "",
      note: "",
    },
  });

  useEffect(() => {
    refreshCart();
  }, [refreshCart]);

  // Pre-fill user & saved addresses
  useEffect(() => {
    if (!user) return;
    setValue("receiverName", user.name);
    setValue("receiverEmail", user.email);
    if (user.phone) setValue("receiverPhone", user.phone);

    const controller = new AbortController();
    requestJson<{ addresses: SavedAddress[] }>("/api/account/addresses", { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setAddressError("");
        if (data?.addresses?.length) {
          setAddresses(data.addresses);
          const def = data.addresses.find((a: SavedAddress) => a.isDefault) || data.addresses[0];
          if (def) {
            setValue("receiverName", def.receiverName);
            setValue("receiverPhone", def.phone);
            setValue("shippingAddress", def.street);
            setValue("ward", def.ward);
            setValue("province", def.province);
          }
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) setAddressError(requestMessage(error));
      });
    return () => controller.abort();
  }, [user, setValue]);

  const onSubmit = async (values: CheckoutValues) => {
    if (submittingRef.current || recovering || !quote) return;
    const pending = readCheckoutIntent();
    if (pending?.scope === quote.intentScope && pending.quoteId !== quote.quoteId) {
      setIntentNeedsAttention(true);
      setOrderMessage("Báo giá đã đổi từ lần thử trước. Hãy kiểm tra đơn cũ trước khi bắt đầu lần đặt hàng mới.");
      return;
    }
    const key = pending?.scope === quote.intentScope ? pending.key
      : typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `ord-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    saveCheckoutIntent({ key, scope: quote.intentScope, quoteId: quote.quoteId });
    submittingRef.current = true;
    setSubmitting(true);
    setOrderMessage("");
    setIntentNeedsAttention(false);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...values,
          couponCode: quote.couponCode || undefined,
          quoteId: quote.quoteId,
          idempotencyKey: key,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOrderMessage(data.error || "Đặt hàng thất bại");
        setIntentNeedsAttention(res.status >= 500 || ["INTENT_CONFLICT", "STALE_CART"].includes(data.code));
        if (["QUOTE_CHANGED", "STALE_CART", "PRODUCT_UNAVAILABLE", "INSUFFICIENT_STOCK", "INVALID_COUPON"].includes(data.code)) {
          if (data.code !== "STALE_CART") saveCheckoutIntent(null);
          await refreshCart();
          refreshQuote();
        }
        return;
      }

      saveCheckoutIntent(null);
      await refreshCart();
      toast.success("Đặt hàng thành công!");
      router.push(`/checkout/success?code=${encodeURIComponent(data.order.orderCode)}`);
    } catch {
      setIntentNeedsAttention(true);
      setOrderMessage("Không nhận được phản hồi đặt hàng. Vui lòng kiểm tra lại trước khi thử lại.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  async function startNewIntent() {
    const intent = readCheckoutIntent();
    if (!intent || submittingRef.current) return;
    setRecovering(true);
    try {
      const result = await recoverCheckoutIntent(intent.key);
      if (result.orderCode && result.scope === intent.scope) {
        router.replace(`/checkout/success?code=${encodeURIComponent(result.orderCode)}`);
      }
      saveCheckoutIntent(null);
      setOrderMessage("");
      setIntentNeedsAttention(false);
    } catch {
      setOrderMessage("Chưa kiểm tra được đơn cũ. Hãy thử lại trước khi bắt đầu lần đặt hàng mới.");
    } finally {
      setRecovering(false);
    }
  }

  if (recovering) return <p role="status" className="px-4 py-16 text-center">Đang kiểm tra lần đặt hàng…</p>;

  if (cartError) return <div role="alert" className="mx-auto max-w-lg px-4 py-20 text-center">{cartError} <button className="underline" type="button" onClick={() => void refreshCart()}>Thử tải lại giỏ hàng</button></div>;

  if (initialized && cartItems.length === 0) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <h1 className="text-2xl font-extrabold text-zinc-950">Chưa có sản phẩm để thanh toán</h1>
        <p className="mt-2 text-sm text-zinc-500">Vui lòng thêm sản phẩm vào giỏ hàng trước khi thanh toán.</p>
        {orderMessage && <p role="alert" className="mt-3 text-amber-800">{orderMessage} <button type="button" className="underline" onClick={() => setRecoveryAttempt((n) => n + 1)}>Kiểm tra lại</button></p>}
        <Link
          href="/products"
          className="mt-6 inline-flex h-11 items-center rounded-full bg-zinc-950 px-6 text-sm font-semibold text-white"
        >
          Xem sản phẩm
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-black text-zinc-950 sm:text-3xl">Thanh toán đơn hàng</h1>
      {blocked && (
        <p role="alert" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Một số mặt hàng không thể đặt. <Link href="/cart" className="font-semibold underline">Quay về giỏ hàng để điều chỉnh</Link>
        </p>
      )}

      <form onSubmit={(event) => void handleSubmit(onSubmit)(event)} className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left: Shipping & Payment */}
        <div className="lg:col-span-7 space-y-6">
          {user && addressError && <p role="alert" className="text-sm text-amber-800">{addressError} Bạn vẫn có thể nhập địa chỉ bên dưới.</p>}
          {/* Saved addresses picker */}
          {addresses.length > 0 && (
            <div className="rounded-3xl border border-zinc-200 bg-white p-6">
              <h2 className="text-base font-bold text-zinc-950">Chọn địa chỉ đã lưu</h2>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {addresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => {
                      setValue("receiverName", addr.receiverName);
                      setValue("receiverPhone", addr.phone);
                      setValue("shippingAddress", addr.street);
                      setValue("ward", addr.ward);
                      setValue("province", addr.province);
                      toast.success("Đã điền địa chỉ nhận hàng");
                    }}
                    className="rounded-2xl border border-zinc-200 p-3.5 text-left text-xs hover:border-zinc-900 transition cursor-pointer"
                  >
                    <p className="font-bold text-zinc-900">{addr.receiverName} • {addr.phone}</p>
                    <p className="mt-1 text-zinc-500">
                      {addr.street}, {addr.ward}, {addr.province}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Shipping Info */}
          <div className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-4">
            <h2 className="text-lg font-extrabold text-zinc-950">Thông tin giao hàng</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="checkout-name" className="text-xs font-bold uppercase text-zinc-600">Họ tên người nhận *</label>
                <Input id="checkout-name" className="mt-1" placeholder="Nguyễn Văn A" {...register("receiverName")} />
                {errors.receiverName && <p className="mt-1 text-xs text-red-600">{errors.receiverName.message}</p>}
              </div>
              <div>
                <label htmlFor="checkout-phone" className="text-xs font-bold uppercase text-zinc-600">Số điện thoại *</label>
                <Input id="checkout-phone" className="mt-1" placeholder="0901234567" {...register("receiverPhone")} />
                {errors.receiverPhone && <p className="mt-1 text-xs text-red-600">{errors.receiverPhone.message}</p>}
              </div>
            </div>

            <div>
              <label htmlFor="checkout-email" className="text-xs font-bold uppercase text-zinc-600">Email nhận thông báo *</label>
              <Input id="checkout-email" type="email" className="mt-1" placeholder="ban@example.com" {...register("receiverEmail")} />
              {errors.receiverEmail && <p className="mt-1 text-xs text-red-600">{errors.receiverEmail.message}</p>}
            </div>

            <div>
              <label htmlFor="checkout-street" className="text-xs font-bold uppercase text-zinc-600">Địa chỉ cụ thể (Số nhà, tên đường) *</label>
              <Input id="checkout-street" className="mt-1" placeholder="128 Nguyễn Huệ" {...register("shippingAddress")} />
              {errors.shippingAddress && <p className="mt-1 text-xs text-red-600">{errors.shippingAddress.message}</p>}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="checkout-ward" className="text-xs font-bold uppercase text-zinc-600">Phường / Xã *</label>
                <Input id="checkout-ward" className="mt-1" placeholder="Phường Bến Nghé" {...register("ward")} />
                {errors.ward && <p className="mt-1 text-xs text-red-600">{errors.ward.message}</p>}
              </div>
              <div>
                <label htmlFor="checkout-province" className="text-xs font-bold uppercase text-zinc-600">Tỉnh / Thành phố *</label>
                <Input id="checkout-province" className="mt-1" placeholder="TP. Hồ Chí Minh" {...register("province")} />
                {errors.province && <p className="mt-1 text-xs text-red-600">{errors.province.message}</p>}
              </div>
            </div>

            <div>
              <label htmlFor="checkout-note" className="text-xs font-bold uppercase text-zinc-600">Ghi chú đơn hàng</label>
              <Textarea id="checkout-note" rows={2} className="mt-1" placeholder="Giao giờ hành chính, gọi trước khi giao..." {...register("note")} />
            </div>
          </div>

          {/* Payment Method */}
          <div className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-3">
            <h2 className="text-lg font-extrabold text-zinc-950">Phương thức thanh toán</h2>

            <label className="flex items-start gap-3 rounded-2xl border-2 border-zinc-950 bg-zinc-50 p-4 cursor-pointer">
              <input
                type="radio"
                value="COD"
                defaultChecked
                {...register("paymentMethod")}
                className="mt-1 accent-orange-600"
              />
              <div>
                <p className="text-sm font-bold text-zinc-950 flex items-center gap-2">
                  <Truck className="h-4 w-4 text-orange-600" /> Thanh toán khi nhận hàng (COD)
                </p>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Kiểm tra sản phẩm đúng mẫu, đúng size rồi mới thanh toán tiền mặt cho shipper.
                </p>
              </div>
            </label>

            <div className="rounded-2xl border border-zinc-200 bg-zinc-50/50 p-4 opacity-60">
              <p className="text-sm font-semibold text-zinc-700 flex items-center gap-2">
                <Lock className="h-4 w-4" /> VNPay / MoMo / Chuyển khoản trực tuyến (Sẵn sàng mở rộng)
              </p>
              <p className="mt-0.5 text-xs text-zinc-500">
                Cổng thanh toán trực tuyến sẽ tự động khả dụng khi quản trị viên cấu hình khóa tích hợp trong hệ thống.
              </p>
            </div>
          </div>
        </div>

        {/* Right: Order Summary */}
        <aside className="lg:col-span-5">
          <div className="sticky top-24 rounded-3xl border border-zinc-200 bg-white p-6 space-y-5">
            <h2 className="text-lg font-extrabold text-zinc-950">Đơn hàng ({cartItems.length} sản phẩm)</h2>

            <ul className="max-h-72 divide-y divide-zinc-100 overflow-y-auto pr-1">
              {cartItems.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-3">
                  <img
                    src={item.imageUrl}
                    alt={item.productName}
                    className="h-14 w-16 rounded-lg bg-zinc-100 object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-zinc-900">{item.productName}</p>
                    <p className="text-xs text-zinc-500">
                      Size {item.size} • {item.color} × {item.quantity}
                    </p>
                    {item.availability !== "AVAILABLE" && (
                      <p className="text-xs font-semibold text-amber-800">{CART_AVAILABILITY_LABELS[item.availability]}</p>
                    )}
                  </div>
                  <span className="text-sm font-bold text-zinc-900">{item.availability === "AVAILABLE" ? formatVND(item.lineTotal) : "Chưa tính"}</span>
                </li>
              ))}
            </ul>

            {/* Coupon */}
            <div className="flex gap-2 border-t border-zinc-100 pt-4">
              <Input
                aria-label="Mã giảm giá"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder="Nhập mã giảm giá (WELCOME10)"
              />
              <Button type="button" variant="secondary" disabled={blocked || loading || submitting} onClick={() => applyCoupon(couponCode)}>
                <Tag className="h-4 w-4" /> Áp dụng
              </Button>
            </div>
            {coupon && <button type="button" className="text-xs underline" disabled={submitting} onClick={() => { setCouponCode(""); applyCoupon(""); }}>Bỏ mã giảm giá</button>}
            {loading && <p role="status" className="text-sm text-zinc-500">Đang tính tổng tiền…</p>}
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error} <button type="button" className="underline" onClick={async () => { await refreshCart(); refreshQuote(); }}>Tải lại báo giá</button>
              </p>
            )}
            {orderMessage && (
              <div role="alert" className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                <p>{orderMessage}</p>
                {intentNeedsAttention && (
                  <div className="flex flex-wrap gap-3">
                    <button type="button" disabled={submitting} className="underline" onClick={() => setRecoveryAttempt((n) => n + 1)}>Kiểm tra lần đặt hàng</button>
                    <button type="button" disabled={submitting} className="underline" onClick={() => void startNewIntent()}>Bắt đầu lần đặt hàng mới</button>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2 border-t border-zinc-100 pt-4 text-sm">
              <div className="flex justify-between text-zinc-600">
                <span>Tạm tính</span>
                <span className="font-semibold text-zinc-900">{quote ? formatVND(quote.subtotal) : "—"}</span>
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
              <div className="flex justify-between border-t border-zinc-200 pt-3 text-lg font-black text-zinc-950">
                <span>Tổng thanh toán</span>
                <span className="text-orange-600">{quote ? formatVND(quote.totalAmount) : "—"}</span>
              </div>
            </div>

            <Button type="submit" variant="accent" size="lg" className="w-full" disabled={submitting || !quote}>
              {submitting ? "Đang xác nhận đơn hàng..." : "Xác nhận đặt hàng"}
            </Button>

            <p className="flex items-center justify-center gap-1.5 text-xs text-zinc-500">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Giá và tồn kho được kiểm tra an toàn bởi máy chủ khi đặt hàng.
            </p>
          </div>
        </aside>
      </form>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-7xl px-4 py-12 text-sm text-zinc-500">Đang tải trang thanh toán...</div>}>
      <CheckoutContent />
    </Suspense>
  );
}
