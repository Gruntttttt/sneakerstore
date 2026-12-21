import Link from "next/link";
import { CheckCircle2, CircleHelp, Package, ArrowRight } from "lucide-react";
import { backendFetch } from "@/lib/api";
import type { OrderDTO } from "@/lib/types";
import { formatVND, ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function CheckoutSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const { code } = await searchParams;
  const res = code
    ? await backendFetch<{ order: OrderDTO | null }>(
        `/api/storefront/orders/by-code/${encodeURIComponent(code)}`
      )
    : null;
  const order = res && res.ok ? res.data.order : null;

  return (
    <div className="mx-auto max-w-2xl px-4 py-14">
      <div className="rounded-3xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
        {order ? (
          <CheckCircle2 className="mx-auto h-16 w-16 rounded-full bg-emerald-100 p-3 text-emerald-600" />
        ) : (
          <CircleHelp className="mx-auto h-16 w-16 rounded-full bg-amber-100 p-3 text-amber-700" />
        )}
        <h1 className="mt-5 text-2xl font-black text-zinc-950 sm:text-3xl">
          {order ? "Đặt hàng thành công!" : "Chưa thể xác nhận đơn hàng"}
        </h1>
        <p className="mt-2 text-sm text-zinc-600">
          {order
            ? "Cảm ơn bạn đã mua sắm tại SneakerStore. Chúng tôi sẽ sớm xác nhận và chuẩn bị đơn hàng của bạn."
            : "Hãy kiểm tra lịch sử đơn hàng hoặc liên hệ cửa hàng trước khi đặt lại."}
        </p>

        {order && (
          <div className="mt-8 rounded-2xl border border-zinc-200 bg-zinc-50 p-5 text-left space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-zinc-200 pb-3">
              <span className="text-zinc-500">Mã đơn hàng</span>
              <span className="font-mono font-bold text-zinc-950">{order.orderCode}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Người nhận</span>
              <span className="font-semibold text-zinc-900">
                {order.receiverName} ({order.receiverPhone})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Địa chỉ</span>
              <span className="font-semibold text-zinc-900 text-right max-w-xs">
                {order.shippingAddress}, {order.ward}, {order.province}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Thanh toán</span>
              <span className="font-semibold text-zinc-900">
                {PAYMENT_METHOD_LABELS[order.paymentMethod]}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Trạng thái</span>
              <span className="font-bold text-amber-700">{ORDER_STATUS_LABELS[order.status]}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Tạm tính</span>
              <span>{formatVND(order.subtotal)}</span>
            </div>
            {order.discountAmount > 0 && (
              <div className="flex justify-between">
                <span className="text-zinc-500">Giảm giá</span>
                <span>-{formatVND(order.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-zinc-500">Phí vận chuyển</span>
              <span>{order.shippingFee ? formatVND(order.shippingFee) : "Miễn phí"}</span>
            </div>
            <div className="flex justify-between border-t border-zinc-200 pt-3 text-base font-black">
              <span>Tổng thanh toán</span>
              <span className="text-orange-600">{formatVND(order.totalAmount)}</span>
            </div>
          </div>
        )}

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {order?.userId && (
            <Link
              href={`/account/orders/${order.id}`}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-zinc-950 px-6 text-sm font-semibold text-white hover:bg-zinc-800 transition"
            >
              <Package className="h-4 w-4" /> Xem chi tiết đơn hàng
            </Link>
          )}
          <Link
            href="/products"
            className="inline-flex h-11 items-center gap-2 rounded-full border border-zinc-300 bg-white px-6 text-sm font-semibold text-zinc-900 hover:bg-zinc-50 transition"
          >
            Tiếp tục mua sắm <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}
