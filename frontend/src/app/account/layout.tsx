import Link from "next/link";
import { redirect } from "next/navigation";
import { User, MapPin, Package, Heart, LayoutDashboard, ShieldCheck } from "lucide-react";
import { getServerUser } from "@/lib/api";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const { user, backendUnavailable } = await getServerUser();
  if (backendUnavailable) {
    return <BackendUnavailable />;
  }
  if (!user) {
    redirect("/login?next=/account");
  }

  const navItems = [
    { href: "/account", label: "Tổng quan", icon: LayoutDashboard },
    { href: "/account/profile", label: "Thông tin & Mật khẩu", icon: User },
    { href: "/account/addresses", label: "Sổ địa chỉ", icon: MapPin },
    { href: "/account/orders", label: "Đơn hàng của tôi", icon: Package },
    { href: "/wishlist", label: "Sản phẩm yêu thích", icon: Heart },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <aside className="lg:col-span-3">
          <div className="rounded-3xl border border-zinc-200 bg-white p-5 space-y-5">
            <div className="border-b border-zinc-100 pb-4">
              <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">Tài khoản</p>
              <p className="mt-1 text-base font-extrabold text-zinc-950 truncate">{user.name}</p>
              <p className="text-xs text-zinc-500 truncate">{user.email}</p>
            </div>

            <nav className="flex flex-col gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 transition"
                  >
                    <Icon className="h-4 w-4 text-zinc-500" />
                    {item.label}
                  </Link>
                );
              })}

              {user.role === "ADMIN" && (
                <Link
                  href="/admin"
                  className="mt-2 flex items-center gap-2.5 rounded-xl bg-orange-50 px-3.5 py-2.5 text-sm font-bold text-orange-700 hover:bg-orange-100 transition"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Vào trang Quản trị Admin
                </Link>
              )}
            </nav>
          </div>
        </aside>

        <div className="lg:col-span-9">{children}</div>
      </div>
    </div>
  );
}
