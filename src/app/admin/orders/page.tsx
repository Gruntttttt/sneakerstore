import Link from "next/link";
import { prisma } from "@/lib/prisma";
import {
  formatVND,
  ORDER_STATUS_COLORS,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from "@/lib/utils";
import { Search } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const query = q?.trim() || "";

  const orders = await prisma.order.findMany({
    where: query
      ? {
          OR: [
            { orderCode: { contains: query, mode: "insensitive" } },
            { receiverName: { contains: query, mode: "insensitive" } },
            { receiverPhone: { contains: query, mode: "insensitive" } },
          ],
        }
      : undefined,
    orderBy: { createdAt: "desc" },
    include: { items: true },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-zinc-950">Quản lý đơn hàng</h1>
          <p className="text-sm text-zinc-500">{orders.length} đơn hàng</p>
        </div>

        <form action="/admin/orders" className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Tìm mã đơn, tên, SĐT..."
            className="h-10 w-full rounded-xl border border-zinc-300 bg-white pl-9 pr-3 text-sm"
          />
        </form>
      </div>

      <div className="overflow-x-auto rounded-3xl border border-zinc-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-xs font-bold uppercase text-zinc-500">
              <th className="px-4 py-3.5">Mã đơn</th>
              <th className="px-4 py-3.5">Khách hàng</th>
              <th className="px-4 py-3.5">Tổng tiền</th>
              <th className="px-4 py-3.5">Trạng thái đơn</th>
              <th className="px-4 py-3.5">Thanh toán</th>
              <th className="px-4 py-3.5">Ngày đặt</th>
              <th className="px-4 py-3.5 text-right">Chi tiết</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {orders.map((o) => (
              <tr key={o.id} className="hover:bg-zinc-50/60">
                <td className="px-4 py-3 font-mono font-bold text-zinc-950">{o.orderCode}</td>
                <td className="px-4 py-3">
                  <p className="font-semibold text-zinc-900">{o.receiverName}</p>
                  <p className="text-xs text-zinc-500">{o.receiverPhone}</p>
                </td>
                <td className="px-4 py-3 font-bold text-zinc-950">{formatVND(o.totalAmount)}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${ORDER_STATUS_COLORS[o.status]}`}>
                    {ORDER_STATUS_LABELS[o.status]}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs font-semibold text-zinc-700">
                  {o.paymentMethod} • {PAYMENT_STATUS_LABELS[o.paymentStatus]}
                </td>
                <td className="px-4 py-3 text-xs text-zinc-500">
                  {new Date(o.createdAt).toLocaleString("vi-VN")}
                </td>
                <td className="px-4 py-3 text-right">
                  <Link
                    href={`/admin/orders/${o.id}`}
                    className="inline-flex rounded-lg bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-600 transition"
                  >
                    Xử lý
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
