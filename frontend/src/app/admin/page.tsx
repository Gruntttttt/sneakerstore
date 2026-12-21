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
import { backendFetch } from "@/lib/api";
import { formatVND, ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS } from "@/lib/utils";
import type { OrderStatus, PaymentStatus } from "@/lib/types";
import { RevenueChart } from "@/components/admin/revenue-chart";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

interface DashboardPayload {
  totalRevenue: number;
  totalOrders: number;
  ordersByStatus: Record<OrderStatus, number>;
  ordersByPaymentStatus: Record<PaymentStatus, number>;
  pendingOrders: number;
  totalProducts: number;
  totalCustomers: number;
  daily: { label: string; revenue: number; orders: number }[];
  weekly: { label: string; revenue: number; orders: number }[];
  monthly: { label: string; revenue: number; orders: number }[];
  topProducts: {
    id: string;
    name: string;
    soldCount: number;
    basePrice: number;
    salePrice: number | null;
    brand: { name: string };
  }[];
  lowStockVariants: {
    id: string;
    sku: string;
    size: string;
    color: string;
    stock: number;
    product: { id: string; name: string };
  }[];
}

export default async function AdminDashboardPage() {
  const res = await backendFetch<DashboardPayload>("/api/admin/dashboard");
  if (!res.ok) {
    return <BackendUnavailable />;
  }

  const {
    totalRevenue,
    totalOrders,
    ordersByStatus,
    ordersByPaymentStatus,
    pendingOrders,
    totalProducts,
    totalCustomers,
    daily,
    weekly,
    monthly,
    topProducts,
    lowStockVariants,
  } = res.data;

  const kpis = [
    {
      label: "Doanh thu thực thu",
      value: formatVND(totalRevenue),
      icon: TrendingUp,
      accent: "text-orange-600 bg-orange-50",
    },
    {
      label: "Tổng đơn hàng",
      value: String(totalOrders),
      icon: ShoppingCart,
      accent: "text-blue-600 bg-blue-50",
    },
    {
      label: "Đơn chờ xử lý",
      value: String(pendingOrders),
      icon: Clock,
      accent: "text-amber-600 bg-amber-50",
    },
    {
      label: "Tổng sản phẩm",
      value: String(totalProducts),
      icon: Package,
      accent: "text-emerald-600 bg-emerald-50",
    },
    {
      label: "Khách hàng",
      value: String(totalCustomers),
      icon: Users,
      accent: "text-purple-600 bg-purple-50",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-zinc-950">Tổng quan quản trị</h1>
          <p className="text-sm text-zinc-500">
            Số liệu thời gian thực từ Backend API & PostgreSQL.
          </p>
        </div>
        <Link
          href="/admin/products/new"
          className="inline-flex h-10 items-center rounded-xl bg-zinc-950 px-4 text-sm font-semibold text-white hover:bg-orange-600 transition"
        >
          + Thêm sản phẩm mới
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="rounded-2xl border border-zinc-200 bg-white p-5">
              <div
                className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${kpi.accent}`}
              >
                <Icon className="h-5 w-5" />
              </div>
              <p className="mt-3 text-xs font-semibold text-zinc-500">{kpi.label}</p>
              <p className="mt-1 text-xl font-black text-zinc-950">{kpi.value}</p>
            </div>
          );
        })}
      </div>

      <RevenueChart daily={daily} weekly={weekly} monthly={monthly} />
      <section className="rounded-3xl border border-zinc-200 bg-white p-6">
        <h2 className="text-base font-extrabold text-zinc-950">Đơn hàng theo trạng thái</h2>
        <p className="my-2 text-xs text-zinc-500">Tổng toàn thời gian. Mỗi nhóm đếm cùng tập đơn hàng theo một tiêu chí riêng.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <dl>{(Object.keys(ordersByStatus) as OrderStatus[]).map((status) => (
            <div key={status} className="flex justify-between border-b border-zinc-100 py-2 text-sm">
              <dt>{ORDER_STATUS_LABELS[status]}</dt><dd>{ordersByStatus[status]}</dd>
            </div>
          ))}</dl>
          <dl>{(Object.keys(ordersByPaymentStatus) as PaymentStatus[]).map((status) => (
            <div key={status} className="flex justify-between border-b border-zinc-100 py-2 text-sm">
              <dt>{PAYMENT_STATUS_LABELS[status]}</dt><dd>{ordersByPaymentStatus[status]}</dd>
            </div>
          ))}</dl>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-3xl border border-zinc-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold text-zinc-950">Sản phẩm bán chạy</h2>
            <Link
              href="/admin/products"
              className="text-xs font-bold text-orange-600 hover:underline inline-flex items-center gap-1"
            >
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
                  <p className="text-xs text-zinc-500">
                    {formatVND(p.salePrice ?? p.basePrice)}
                  </p>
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
