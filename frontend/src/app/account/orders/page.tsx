import Link from "next/link";
import { Package } from "lucide-react";
import { backendFetch } from "@/lib/api";
import type { OrderDTO } from "@/lib/types";
import {
  formatVND,
  ORDER_STATUS_COLORS,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from "@/lib/utils";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

export default async function AccountOrdersPage() {
  const res = await backendFetch<{ orders: OrderDTO[] }>("/api/orders");
  if (!res.ok) {
    if (res.unavailable) return <BackendUnavailable />;
    return null;
  }

  const { orders } = res.data;

  return (
    <div className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-6">
      <div>
        <h1 className="text-xl font-black text-zinc-950">Lịch sử đơn hàng</h1>
        <p className="text-sm text-zinc-500">
          Theo dõi chi tiết trạng thái giao hàng và thanh toán của bạn.
        </p>
      </div>

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 py-12 text-center">
          <Package className="mx-auto h-10 w-10 text-zinc-300" />
          <p className="mt-3 text-sm font-semibold text-zinc-600">Bạn chưa có đơn hàng nào.</p>
          <Link
            href="/products"
            className="mt-4 inline-flex h-10 items-center rounded-full bg-zinc-950 px-5 text-xs font-semibold text-white"
          >
            Mua sắm ngay
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <Link
              key={order.id}
              href={`/account/orders/${order.id}`}
              className="block rounded-2xl border border-zinc-200 p-4 hover:border-zinc-900 transition"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
                <div>
                  <span className="font-mono text-sm font-bold text-zinc-950">
                    {order.orderCode}
                  </span>
                  <span className="ml-3 text-xs text-zinc-400">
                    {new Date(order.createdAt).toLocaleString("vi-VN")}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${ORDER_STATUS_COLORS[order.status]}`}
                  >
                    {ORDER_STATUS_LABELS[order.status]}
                  </span>
                  <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-semibold text-zinc-700">
                    {PAYMENT_STATUS_LABELS[order.paymentStatus]}
                  </span>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-zinc-600">
                  <span>{order.items.length} sản phẩm:</span>
                  <span className="font-semibold text-zinc-900 line-clamp-1">
                    {order.items.map((i) => `${i.productName} (Sz ${i.size})`).join(", ")}
                  </span>
                </div>
                <span className="text-base font-black text-orange-600">
                  {formatVND(order.totalAmount)}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
