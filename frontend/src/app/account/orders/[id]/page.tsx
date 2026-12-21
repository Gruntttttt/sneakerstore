import Link from "next/link";
import { notFound } from "next/navigation";
import { backendFetch } from "@/lib/api";
import type { OrderDTO } from "@/lib/types";
import {
  formatVND,
  ORDER_STATUS_COLORS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
} from "@/lib/utils";
import { CancelOrderButton } from "@/components/storefront/cancel-order-button";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

export default async function AccountOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const res = await backendFetch<{ order: OrderDTO }>(`/api/orders/${encodeURIComponent(id)}`);

  if (!res.ok) {
    if (res.unavailable) return <BackendUnavailable />;
    notFound();
  }

  const { order } = res.data;

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-4">
          <div>
            <Link
              href="/account/orders"
              className="text-xs font-semibold text-zinc-500 hover:text-zinc-900"
            >
              ← Danh sách đơn hàng
            </Link>
            <h1 className="mt-1 font-mono text-2xl font-black text-zinc-950">{order.orderCode}</h1>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`rounded-full border px-3 py-1 text-xs font-bold ${ORDER_STATUS_COLORS[order.status]}`}
            >
              {ORDER_STATUS_LABELS[order.status]}
            </span>
            {order.status === "PENDING" && <CancelOrderButton orderId={order.id} />}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-sm">
          <div className="rounded-2xl bg-zinc-50 p-4 space-y-1">
            <p className="text-xs font-bold uppercase text-zinc-400">Thông tin nhận hàng</p>
            <p className="font-bold text-zinc-950">{order.receiverName}</p>
            <p className="text-zinc-600 [overflow-wrap:anywhere]">
              {order.receiverPhone} • {order.receiverEmail}
            </p>
            <p className="text-zinc-600">
              {order.shippingAddress}, {order.ward}, {order.province}
            </p>
            {order.note && <p className="text-xs text-zinc-500 italic">Ghi chú: {order.note}</p>}
          </div>

          <div className="rounded-2xl bg-zinc-50 p-4 space-y-1">
            <p className="text-xs font-bold uppercase text-zinc-400">Thanh toán</p>
            <p className="font-bold text-zinc-950">{PAYMENT_METHOD_LABELS[order.paymentMethod]}</p>
            <p className="text-zinc-600">
              Trạng thái: {PAYMENT_STATUS_LABELS[order.paymentStatus]}
            </p>
            {order.couponCode && (
              <p className="text-emerald-700 font-semibold">Mã giảm giá: {order.couponCode}</p>
            )}
          </div>
        </div>

        <div className="divide-y divide-zinc-100 border-t border-zinc-100">
          {order.items.map((item) => (
            <div key={item.id} className="flex items-center gap-4 py-4">
              <img
                src={item.productImage || "/images/shoes/sneaker-01.jpg"}
                alt={item.productName}
                className="h-16 w-20 rounded-xl bg-zinc-100 object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase text-zinc-400">{item.brandName}</p>
                <p className="font-bold text-zinc-950">{item.productName}</p>
                <p className="text-xs text-zinc-500">
                  Size {item.size} • {item.color} • SL: {item.quantity} × {formatVND(item.unitPrice)}
                </p>
              </div>
              <span className="font-extrabold text-zinc-950">{formatVND(item.lineTotal)}</span>
            </div>
          ))}
        </div>

        <div className="space-y-1.5 border-t border-zinc-200 pt-4 text-sm max-w-sm ml-auto">
          <div className="flex justify-between text-zinc-600">
            <span>Tạm tính</span>
            <span>{formatVND(order.subtotal)}</span>
          </div>
          {order.discountAmount > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>Giảm giá</span>
              <span>-{formatVND(order.discountAmount)}</span>
            </div>
          )}
          <div className="flex justify-between text-zinc-600">
            <span>Phí vận chuyển</span>
            <span>{order.shippingFee === 0 ? "Miễn phí" : formatVND(order.shippingFee)}</span>
          </div>
          <div className="flex justify-between border-t border-zinc-200 pt-2 text-base font-black">
            <span>Tổng cộng</span>
            <span className="text-orange-600">{formatVND(order.totalAmount)}</span>
          </div>
        </div>
      </div>

      <div className="rounded-3xl border border-zinc-200 bg-white p-6">
        <h2 className="text-base font-extrabold text-zinc-950">Lịch sử trạng thái đơn hàng</h2>
        <ol className="mt-4 space-y-3 border-l-2 border-zinc-200 pl-4">
          {(order.statusHistory ?? []).map((h) => (
            <li key={h.id} className="relative">
              <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-orange-600" />
              <p className="text-sm font-bold text-zinc-900">{ORDER_STATUS_LABELS[h.toStatus]}</p>
              {h.note && <p className="text-xs text-zinc-600">{h.note}</p>}
              <p className="text-[11px] text-zinc-400">
                {new Date(h.createdAt).toLocaleString("vi-VN")}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
