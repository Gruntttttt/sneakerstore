import Link from "next/link";
import { redirect } from "next/navigation";
import {
  LayoutDashboard,
  Package,
  FolderTree,
  Award,
  ShoppingCart,
  Users,
  TicketPercent,
  MessageSquare,
  Image as ImageIcon,
  Settings,
  Store,
} from "lucide-react";
import { getServerUser } from "@/lib/api";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

const ADMIN_LINKS = [
  { href: "/admin", label: "Tổng quan", icon: LayoutDashboard },
  { href: "/admin/products", label: "Sản phẩm & Kho", icon: Package },
  { href: "/admin/orders", label: "Đơn hàng", icon: ShoppingCart },
  { href: "/admin/customers", label: "Khách hàng", icon: Users },
  { href: "/admin/categories", label: "Danh mục", icon: FolderTree },
  { href: "/admin/brands", label: "Thương hiệu", icon: Award },
  { href: "/admin/coupons", label: "Mã giảm giá", icon: TicketPercent },
  { href: "/admin/reviews", label: "Đánh giá", icon: MessageSquare },
  { href: "/admin/banners", label: "Banner & Bộ sưu tập", icon: ImageIcon },
  { href: "/admin/settings", label: "Cài đặt cửa hàng", icon: Settings },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, backendUnavailable } = await getServerUser();
  if (backendUnavailable) {
    return <BackendUnavailable />;
  }
  if (!user) {
    redirect("/login?next=/admin");
  }
  if (user.role !== "ADMIN") {
    redirect("/");
  }

  return (
    <div className="min-h-screen bg-zinc-100 flex flex-col lg:flex-row">
      <aside className="w-full lg:w-64 shrink-0 bg-zinc-950 text-zinc-200 flex flex-col">
        <div className="flex items-center justify-between px-5 py-5 border-b border-zinc-800">
          <Link href="/admin" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-600 text-xs font-black text-white">
              SS
            </span>
            <div>
              <p className="text-sm font-extrabold text-white">SneakerStore</p>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-orange-400">
                Admin Console
              </p>
            </div>
          </Link>
        </div>

        <nav className="flex-1 overflow-x-auto lg:overflow-y-auto px-3 py-4 flex lg:flex-col gap-1">
          {ADMIN_LINKS.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white transition"
              >
                <Icon className="h-4 w-4 text-zinc-400" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-zinc-800 p-4 space-y-2">
          <div className="text-xs text-zinc-400 px-2">
            <p className="font-semibold text-white truncate">{user.name}</p>
            <p className="truncate">{user.email}</p>
          </div>
          <Link
            href="/"
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-800 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-700 transition"
          >
            <Store className="h-3.5 w-3.5" /> Xem website khách hàng
          </Link>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
        <div className="mx-auto w-full max-w-[1600px]">{children}</div>
      </main>
    </div>
  );
}
