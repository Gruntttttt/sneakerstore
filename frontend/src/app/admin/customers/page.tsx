import { Search } from "lucide-react";
import { backendFetch } from "@/lib/api";
import type { OrderStatus, UserRole } from "@/lib/types";
import { formatVND } from "@/lib/utils";
import { CustomerLockToggle } from "@/components/admin/customer-lock-toggle";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

interface AdminCustomerItem {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  isLocked: boolean;
  createdAt: string;
  orders: { totalAmount: number; status: OrderStatus }[];
}

export default async function AdminCustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const query = q?.trim() || "";
  const url = query
    ? `/api/admin/customers?q=${encodeURIComponent(query)}`
    : "/api/admin/customers";

  const res = await backendFetch<{ users: AdminCustomerItem[] }>(url);
  if (!res.ok) return <BackendUnavailable />;

  const { users } = res.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-zinc-950">Quản lý khách hàng</h1>
          <p className="text-sm text-zinc-500">{users.length} tài khoản trong hệ thống</p>
        </div>

        <form action="/admin/customers" className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Tìm tên, email, SĐT..."
            className="h-10 w-full rounded-xl border border-zinc-300 bg-white pl-9 pr-3 text-sm"
          />
        </form>
      </div>

      <div className="overflow-x-auto rounded-3xl border border-zinc-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-xs font-bold uppercase text-zinc-500">
              <th className="px-4 py-3.5">Khách hàng</th>
              <th className="px-4 py-3.5">Vai trò</th>
              <th className="px-4 py-3.5">Đơn hàng</th>
              <th className="px-4 py-3.5">Tổng chi tiêu</th>
              <th className="px-4 py-3.5">Trạng thái</th>
              <th className="px-4 py-3.5 text-right">Hành động</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {users.map((u) => {
              const spent = u.orders
                .filter((o) => o.status !== "CANCELLED")
                .reduce((s, o) => s + o.totalAmount, 0);
              return (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <p className="font-bold text-zinc-950">{u.name}</p>
                    <p className="text-xs text-zinc-500">
                      {u.email} {u.phone ? `• ${u.phone}` : ""}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        u.role === "ADMIN"
                          ? "bg-orange-100 text-orange-700"
                          : "bg-zinc-100 text-zinc-700"
                      }`}
                    >
                      {u.role}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-semibold">{u.orders.length}</td>
                  <td className="px-4 py-3 font-bold text-zinc-950">{formatVND(spent)}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        u.isLocked ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"
                      }`}
                    >
                      {u.isLocked ? "Đã khóa" : "Hoạt động"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {u.role !== "ADMIN" && (
                      <CustomerLockToggle userId={u.id} isLocked={u.isLocked} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
