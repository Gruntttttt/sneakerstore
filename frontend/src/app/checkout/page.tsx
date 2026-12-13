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

  const { user, cartItems, cartSubtotal, refreshCart, initialized } = useStore();
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [couponCode, setCouponCode] = useState(initialCoupon);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [couponApplied, setCouponApplied] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Unique idempotency key per checkout page mount to prevent duplicate orders
  const idempotencyKeyRef = useRef<string>("");
  useEffect(() => {
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `ord-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
  }, []);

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

    fetch("/api/account/addresses")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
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
      .catch(() => {});
  }, [user, setValue]);

  // Auto-validate coupon from query param
  useEffect(() => {
    if (!initialCoupon || cartSubtotal <= 0) return;
    fetch("/api/coupons/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: initialCoupon, subtotal: cartSubtotal }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.valid) {
          setDiscountAmount(data.discountAmount);
          setCouponApplied(data.coupon.code);
        }
      })
      .catch(() => {});
  }, [initialCoupon, cartSubtotal]);

  const applyCoupon = async () => {
    if (!couponCode.trim()) return;
    const res = await fetch("/api/coupons/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: couponCode.trim(), subtotal: cartSubtotal }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Mã giảm giá không hợp lệ");
      setDiscountAmount(0);
      setCouponApplied("");
      return;
    }
    setDiscountAmount(data.discountAmount);
    setCouponApplied(data.coupon.code);
    toast.success(`Đã áp dụng mã ${data.coupon.code}`);
  };

  const shippingFee = cartSubtotal >= 1500000 || cartSubtotal === 0 ? 0 : 30000;
  const totalAmount = Math.max(0, cartSubtotal - discountAmount + shippingFee);

  const onSubmit = async (values: CheckoutValues) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...values,
          couponCode: couponApplied || undefined,
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Đặt hàng thất bại");
        return;
      }

      await refreshCart();
      toast.success("Đặt hàng thành công!");
      router.push(`/checkout/success?code=${encodeURIComponent(data.order.orderCode)}`);
    } finally {
      setSubmitting(false);
    }
  };

  if (initialized && cartItems.length === 0) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <h1 className="text-2xl font-extrabold text-zinc-950">Chưa có sản phẩm để thanh toán</h1>
        <p className="mt-2 text-sm text-zinc-500">Vui lòng thêm sản phẩm vào giỏ hàng trước khi thanh toán.</p>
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

      <form onSubmit={handleSubmit(onSubmit)} className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left: Shipping & Payment */}
        <div className="lg:col-span-7 space-y-6">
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
                <label className="text-xs font-bold uppercase text-zinc-600">Họ tên người nhận *</label>
                <Input className="mt-1" placeholder="Nguyễn Văn A" {...register("receiverName")} />
                {errors.receiverName && <p className="mt-1 text-xs text-red-600">{errors.receiverName.message}</p>}
              </div>
              <div>
                <label className="text-xs font-bold uppercase text-zinc-600">Số điện thoại *</label>
                <Input className="mt-1" placeholder="0901234567" {...register("receiverPhone")} />
                {errors.receiverPhone && <p className="mt-1 text-xs text-red-600">{errors.receiverPhone.message}</p>}
              </div>
            </div>

            <div>
              <label className="text-xs font-bold uppercase text-zinc-600">Email nhận thông báo *</label>
              <Input type="email" className="mt-1" placeholder="ban@example.com" {...register("receiverEmail")} />
              {errors.receiverEmail && <p className="mt-1 text-xs text-red-600">{errors.receiverEmail.message}</p>}
            </div>

            <div>
              <label className="text-xs font-bold uppercase text-zinc-600">Địa chỉ cụ thể (Số nhà, tên đường) *</label>
              <Input className="mt-1" placeholder="128 Nguyễn Huệ" {...register("shippingAddress")} />
              {errors.shippingAddress && <p className="mt-1 text-xs text-red-600">{errors.shippingAddress.message}</p>}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="text-xs font-bold uppercase text-zinc-600">Phường / Xã *</label>
                <Input className="mt-1" placeholder="Phường Bến Nghé" {...register("ward")} />
                {errors.ward && <p className="mt-1 text-xs text-red-600">{errors.ward.message}</p>}
              </div>
              <div>
                <label className="text-xs font-bold uppercase text-zinc-600">Tỉnh / Thành phố *</label>
                <Input className="mt-1" placeholder="TP. Hồ Chí Minh" {...register("province")} />
                {errors.province && <p className="mt-1 text-xs text-red-600">{errors.province.message}</p>}
              </div>
            </div>

            <div>
              <label className="text-xs font-bold uppercase text-zinc-600">Ghi chú đơn hàng</label>
              <Textarea rows={2} className="mt-1" placeholder="Giao giờ hành chính, gọi trước khi giao..." {...register("note")} />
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
                  </div>
                  <span className="text-sm font-bold text-zinc-900">{formatVND(item.lineTotal)}</span>
                </li>
              ))}
            </ul>

            {/* Coupon */}
            <div className="flex gap-2 border-t border-zinc-100 pt-4">
              <Input
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder="Nhập mã giảm giá (WELCOME10)"
              />
              <Button type="button" variant="secondary" onClick={applyCoupon}>
                <Tag className="h-4 w-4" /> Áp dụng
              </Button>
            </div>

            <div className="space-y-2 border-t border-zinc-100 pt-4 text-sm">
              <div className="flex justify-between text-zinc-600">
                <span>Tạm tính</span>
                <span className="font-semibold text-zinc-900">{formatVND(cartSubtotal)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Giảm giá ({couponApplied})</span>
                  <span className="font-semibold">-{formatVND(discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-zinc-600">
                <span>Phí vận chuyển</span>
                <span className="font-semibold text-zinc-900">
                  {shippingFee === 0 ? "Miễn phí" : formatVND(shippingFee)}
                </span>
              </div>
              <div className="flex justify-between border-t border-zinc-200 pt-3 text-lg font-black text-zinc-950">
                <span>Tổng thanh toán</span>
                <span className="text-orange-600">{formatVND(totalAmount)}</span>
              </div>
            </div>

            <Button type="submit" variant="accent" size="lg" className="w-full" disabled={submitting}>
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
