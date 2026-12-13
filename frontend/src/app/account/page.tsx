import Link from "next/link";
import { Package, MapPin, Heart, ArrowRight } from "lucide-react";
import { backendFetch } from "@/lib/api";
import type { AuthUser, OrderDTO } from "@/lib/types";
import { formatVND, ORDER_STATUS_COLORS, ORDER_STATUS_LABELS } from "@/lib/utils";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

interface OverviewPayload {
  user: AuthUser;
  orderCount: number;
  addressCount: number;
  wishlistCount: number;
  recentOrders: OrderDTO[];
}

export default async function AccountOverviewPage() {
  const res = await backendFetch<OverviewPayload>("/api/account/overview");
  if (!res.ok) {
    if (res.unavailable) return <BackendUnavailable />;
    return null;
  }

  const { user, orderCount, addressCount, wishlistCount, recentOrders } = res.data;

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-zinc-200 bg-white p-6">
        <h1 className="text-2xl font-black text-zinc-950">Xin chào, {user.name}</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Quản lý thông tin cá nhân, địa chỉ giao hàng và theo dõi trạng thái đơn hàng của bạn.
        </p>

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Link
            href="/account/orders"
            className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4 hover:border-zinc-900 transition"
          >
            <Package className="h-5 w-5 text-orange-600" />
            <p className="mt-3 text-2xl font-black text-zinc-950">{orderCount}</p>
            <p className="text-xs font-semibold text-zinc-500">Đơn hàng đã đặt</p>
          </Link>
          <Link
            href="/account/addresses"
            className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4 hover:border-zinc-900 transition"
          >
            <MapPin className="h-5 w-5 text-orange-600" />
            <p className="mt-3 text-2xl font-black text-zinc-950">{addressCount}</p>
            <p className="text-xs font-semibold text-zinc-500">Địa chỉ đã lưu</p>
          </Link>
          <Link
            href="/wishlist"
            className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4 hover:border-zinc-900 transition"
          >
            <Heart className="h-5 w-5 text-orange-600" />
            <p className="mt-3 text-2xl font-black text-zinc-950">{wishlistCount}</p>
            <p className="text-xs font-semibold text-zinc-500">Sản phẩm yêu thích</p>
          </Link>
        </div>
      </div>

      <div className="rounded-3xl border border-zinc-200 bg-white p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-zinc-950">Đơn hàng gần đây</h2>
          <Link
            href="/account/orders"
            className="inline-flex items-center gap-1 text-xs font-bold text-orange-600 hover:underline"
          >
            Xem tất cả <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <p className="mt-4 text-sm text-zinc-500">Bạn chưa có đơn hàng nào.</p>
        ) : (
          <div className="mt-4 divide-y divide-zinc-100">
            {recentOrders.map((order) => (
              <Link
                key={order.id}
                href={`/account/orders/${order.id}`}
                className="flex flex-wrap items-center justify-between gap-3 py-3.5 hover:bg-zinc-50 rounded-xl px-2 transition"
              >
                <div>
                  <p className="font-mono text-sm font-bold text-zinc-950">{order.orderCode}</p>
                  <p className="text-xs text-zinc-500">
                    {new Date(order.createdAt).toLocaleDateString("vi-VN")} • {order.items.length}{" "}
                    sản phẩm
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${ORDER_STATUS_COLORS[order.status]}`}
                  >
                    {ORDER_STATUS_LABELS[order.status]}
                  </span>
                  <span className="text-sm font-extrabold text-zinc-950">
                    {formatVND(order.totalAmount)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
