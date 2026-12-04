import Link from "next/link";
import {
  Package,
  Users,
  ShoppingCart,
  TrendingUp,
  Clock,
  AlertTriangle,
  ArrowRight,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { formatVND } from "@/lib/utils";
import { RevenueChart } from "@/components/admin/revenue-chart";
import { OrderStatus, PaymentStatus, UserRole } from "@prisma/client";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const [
    totalProducts,
    totalCustomers,
    totalOrders,
    pendingOrders,
    validOrders,
    topProducts,
    lowStockVariants,
  ] = await Promise.all([
    prisma.product.count({ where: { deletedAt: null } }),
    prisma.user.count({ where: { role: UserRole.CUSTOMER } }),
    prisma.order.count(),
    prisma.order.count({ where: { status: OrderStatus.PENDING } }),
    prisma.order.findMany({
      where: {
        OR: [{ paymentStatus: PaymentStatus.PAID }, { status: OrderStatus.DELIVERED }],
        status: { not: OrderStatus.CANCELLED },
      },
      select: { totalAmount: true, createdAt: true },
    }),
    prisma.product.findMany({
      where: { deletedAt: null },
      orderBy: { soldCount: "desc" },
      take: 5,
      include: { brand: { select: { name: true } } },
    }),
    prisma.productVariant.findMany({
      where: { isActive: true, stock: { lte: 4 }, product: { deletedAt: null } },
      orderBy: { stock: "asc" },
      take: 8,
      include: { product: { select: { id: true, name: true } } },
    }),
  ]);

  const totalRevenue = validOrders.reduce((sum, o) => sum + o.totalAmount, 0);

  // Build daily (7d), weekly (4w), monthly (6m) chart series from real validOrders
  const now = new Date();
  const daily = Array.from({ length: 7 }).map((_, idx) => {
    const d = new Date(now);
    d.setDate(now.getDate() - (6 - idx));
    const key = d.toISOString().slice(0, 10);
    const matching = validOrders.filter((o) => o.createdAt.toISOString().slice(0, 10) === key);
    return {
      label: `${d.getDate()}/${d.getMonth() + 1}`,
      revenue: matching.reduce((s, o) => s + o.totalAmount, 0),
      orders: matching.length,
    };
  });

  const weekly = Array.from({ length: 4 }).map((_, idx) => {
    const end = new Date(now);
    end.setDate(now.getDate() - (3 - idx) * 7);
    const start = new Date(end);
    start.setDate(end.getDate() - 7);
    const matching = validOrders.filter((o) => o.createdAt > start && o.createdAt <= end);
    return {
      label: `Tuần ${idx + 1}`,
      revenue: matching.reduce((s, o) => s + o.totalAmount, 0),
      orders: matching.length,
    };
  });

  const monthly = Array.from({ length: 6 }).map((_, idx) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (5 - idx), 1);
    const y = d.getFullYear();
    const m = d.getMonth();
    const matching = validOrders.filter(
      (o) => o.createdAt.getFullYear() === y && o.createdAt.getMonth() === m
    );
    return {
      label: `T${m + 1}/${String(y).slice(-2)}`,
      revenue: matching.reduce((s, o) => s + o.totalAmount, 0),
      orders: matching.length,
    };
  });

  const kpis = [
    { label: "Doanh thu hợp lệ", value: formatVND(totalRevenue), icon: TrendingUp, accent: "text-orange-600 bg-orange-50" },
    { label: "Tổng đơn hàng", value: String(totalOrders), icon: ShoppingCart, accent: "text-blue-600 bg-blue-50" },
    { label: "Đơn chờ xử lý", value: String(pendingOrders), icon: Clock, accent: "text-amber-600 bg-amber-50" },
    { label: "Tổng sản phẩm", value: String(totalProducts), icon: Package, accent: "text-emerald-600 bg-emerald-50" },
    { label: "Khách hàng", value: String(totalCustomers), icon: Users, accent: "text-purple-600 bg-purple-50" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-zinc-950">Tổng quan quản trị</h1>
          <p className="text-sm text-zinc-500">Số liệu thời gian thực từ cơ sở dữ liệu PostgreSQL.</p>
        </div>
        <Link
          href="/admin/products/new"
          className="inline-flex h-10 items-center rounded-xl bg-zinc-950 px-4 text-sm font-semibold text-white hover:bg-orange-600 transition"
        >
          + Thêm sản phẩm mới
        </Link>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="rounded-2xl border border-zinc-200 bg-white p-5">
              <div className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${kpi.accent}`}>
                <Icon className="h-5 w-5" />
              </div>
              <p className="mt-3 text-xs font-semibold text-zinc-500">{kpi.label}</p>
              <p className="mt-1 text-xl font-black text-zinc-950">{kpi.value}</p>
            </div>
          );
        })}
      </div>

      {/* Revenue Chart */}
      <RevenueChart daily={daily} weekly={weekly} monthly={monthly} />

      {/* Bottom 2 columns: Best Sellers + Low Stock */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-3xl border border-zinc-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold text-zinc-950">Sản phẩm bán chạy</h2>
            <Link href="/admin/products" className="text-xs font-bold text-orange-600 hover:underline inline-flex items-center gap-1">
              Quản lý <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-4 divide-y divide-zinc-100">
            {topProducts.map((p) => (
              <div key={p.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <p className="font-bold text-zinc-900">{p.name}</p>
                  <p className="text-xs text-zinc-500">{p.brand.name}</p>
                </div>
                <div className="text-right">
                  <p className="font-bold text-zinc-950">{p.soldCount} đã bán</p>
                  <p className="text-xs text-zinc-500">{formatVND(p.salePrice ?? p.basePrice)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-3xl border border-zinc-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold text-zinc-950 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" /> Biến thể sắp hết hàng (≤ 4)
            </h2>
            <Link href="/admin/products" className="text-xs font-bold text-orange-600 hover:underline">
              Nhập kho
            </Link>
          </div>
          <div className="mt-4 divide-y divide-zinc-100">
            {lowStockVariants.map((v) => (
              <Link
                key={v.id}
                href={`/admin/products/${v.product.id}/edit`}
                className="flex items-center justify-between py-2.5 text-sm hover:bg-zinc-50 rounded-lg px-2 transition"
              >
                <div>
                  <p className="font-semibold text-zinc-900">{v.product.name}</p>
                  <p className="text-xs text-zinc-500">
                    Size {v.size} • {v.color} • SKU: {v.sku}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    v.stock === 0 ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"
                  }`}
                >
                  Còn {v.stock}
                </span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
