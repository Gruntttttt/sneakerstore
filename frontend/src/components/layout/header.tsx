"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import {
  Search,
  Heart,
  ShoppingBag,
  User,
  Menu,
  X,
  ShieldCheck,
  LogOut,
  ChevronRight,
} from "lucide-react";
import { useStore } from "@/store/use-store";
import { formatVND } from "@/lib/utils";
import { toast } from "sonner";
import { ResponsiveImage } from "@/components/ui/responsive-image";

interface SearchSuggestion {
  id: string;
  name: string;
  slug: string;
  basePrice: number;
  salePrice: number | null;
  brand: { name: string };
  images: { url: string }[];
}

const NAV_LINKS = [
  { href: "/products", label: "Tất cả giày" },
  { href: "/products?gender=MEN", label: "Giày Nam" },
  { href: "/products?gender=WOMEN", label: "Giày Nữ" },
  { href: "/categories/giay-chay-bo", label: "Chạy bộ" },
  { href: "/categories/sneaker-lifestyle", label: "Sneaker" },
];

export function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, cartCount, wishlistIds, refreshAll } = useStore();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const mobileClose = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    mobileClose.current?.focus();
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMobileOpen(false);
      mobileToggle.current?.focus();
    };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [mobileOpen]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/products/suggestions?q=${encodeURIComponent(trimmed)}`);
        if (res.ok) {
          const data = await res.json();
          setSuggestions(data.suggestions ?? []);
        }
      } catch {
        // ignore
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [query]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setShowSuggestions(false);
    setMobileOpen(false);
    router.push(`/search?q=${encodeURIComponent(query.trim())}`);
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    await refreshAll();
    toast.success("Đã đăng xuất thành công");
    router.push("/");
    router.refresh();
  };

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-200/80 bg-white/90 backdrop-blur-md">
      {/* Top announcement bar */}
      <div className="bg-zinc-950 text-zinc-100 text-xs">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-2 sm:px-6">
          <p className="truncate">
            <span className="font-semibold text-orange-400">DEMO</span> • Miễn phí vận chuyển cho đơn từ{" "}
            <span className="font-semibold text-orange-400">1.500.000₫</span> • Nhập mã{" "}
            <span className="font-mono font-semibold text-white">WELCOME10</span> giảm 10%
          </p>
          <div className="hidden items-center gap-4 sm:flex text-zinc-300">
            <Link href="/shipping-policy" className="hover:text-white transition">
              Giao hàng
            </Link>
            <Link href="/return-policy" className="hover:text-white transition">
              Đổi trả 14 ngày
            </Link>
            <Link href="/contact" className="hover:text-white transition">
              Hỗ trợ
            </Link>
          </div>
        </div>
      </div>

      {/* Main Header */}
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
        {/* Left: Mobile menu + Brand Logo */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          <button
            type="button"
            aria-label="Mở menu điều hướng"
            aria-expanded={mobileOpen}
            aria-controls={mobileOpen ? "mobile-navigation" : undefined}
            ref={mobileToggle}
            onClick={() => setMobileOpen(true)}
            className="inline-flex h-10 w-8 items-center justify-center rounded-xl text-zinc-800 hover:bg-zinc-100 sm:w-10 lg:hidden cursor-pointer"
          >
            <Menu className="h-5 w-5" />
          </button>

          <Link href="/" className="flex items-center gap-2 group">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-950 text-white font-black text-sm tracking-tighter group-hover:bg-orange-600 transition-colors sm:h-9 sm:w-9">
              SS
            </span>
            <span className="text-base font-extrabold tracking-tight text-zinc-950 sm:text-lg">
              Sneaker<span className="text-orange-600">Store</span>
            </span>
          </Link>
        </div>

        {/* Center: Desktop Nav */}
        <nav aria-label="Điều hướng chính" className="hidden items-center gap-1 lg:flex">
          {NAV_LINKS.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition ${
                  active
                    ? "bg-zinc-100 text-zinc-950"
                    : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Right: Search + Icons */}
        <div className="flex min-w-0 items-center gap-1 sm:gap-2 xl:gap-3">
          {/* Desktop Search with live suggestions */}
          <div ref={searchRef} className="relative hidden w-40 min-w-0 md:block xl:w-64">
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={query}
                onFocus={() => setShowSuggestions(true)}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuery(val);
                  if (val.trim().length < 2) setSuggestions([]);
                  setShowSuggestions(true);
                }}
                placeholder="Tìm giày, thương hiệu..."
                aria-label="Tìm kiếm sản phẩm"
                className="h-10 w-full rounded-full border border-zinc-200 bg-zinc-50 pl-9 pr-4 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:bg-white focus:outline-none transition"
              />
            </form>

            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl">
                <div className="px-3.5 py-2 text-xs font-semibold uppercase tracking-wider text-zinc-400 bg-zinc-50">
                  Gợi ý sản phẩm
                </div>
                <ul className="divide-y divide-zinc-100">
                  {suggestions.map((item) => (
                    <li key={item.id}>
                      <Link
                        href={`/products/${item.slug}`}
                        onClick={() => setShowSuggestions(false)}
                        className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-zinc-50 transition"
                      >
                        <ResponsiveImage
                          src={item.images[0]?.url || "/images/shoes/sneaker-01.jpg"}
                          alt={item.name}
                          sizes="44px"
                          className="h-11 w-11 rounded-lg bg-zinc-100 object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-zinc-900">{item.name}</p>
                          <p className="text-xs text-zinc-500">{item.brand.name}</p>
                        </div>
                        <span className="text-xs font-bold text-orange-600">
                          {formatVND(item.salePrice ?? item.basePrice)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={handleSearchSubmit}
                  className="flex w-full items-center justify-center gap-1 border-t border-zinc-100 py-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  Xem tất cả kết quả cho &ldquo;{query}&rdquo;
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Wishlist */}
          <Link
            href="/wishlist"
            aria-label="Danh sách yêu thích"
            className="relative inline-flex h-10 w-8 shrink-0 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 transition sm:w-10"
          >
            <Heart className="h-5 w-5" />
            {wishlistIds.length > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-zinc-900 px-1 text-[10px] font-bold text-white">
                {wishlistIds.length}
              </span>
            )}
          </Link>

          {/* Cart */}
          <Link
            href="/cart"
            aria-label="Giỏ hàng"
            className="relative inline-flex h-10 w-8 shrink-0 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 transition sm:w-10"
          >
            <ShoppingBag className="h-5 w-5" />
            {cartCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-orange-600 px-1 text-[11px] font-bold text-white">
                {cartCount}
              </span>
            )}
          </Link>

          {/* Account / Admin */}
          {user ? (
            <div className="flex items-center gap-1.5">
              {user.role === "ADMIN" && (
                <Link
                  href="/admin"
                  className="hidden xl:inline-flex items-center gap-1.5 rounded-full bg-orange-50 border border-orange-200 px-3 py-1.5 text-xs font-bold text-orange-700 hover:bg-orange-100 transition"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Admin
                </Link>
              )}
              <Link
                href="/account"
                aria-label="Tài khoản"
                className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-zinc-200 bg-zinc-50 px-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 transition sm:px-3"
              >
                <User className="h-4 w-4" />
                <span className="hidden xl:inline max-w-24 truncate">{user.name}</span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                title="Đăng xuất"
                aria-label="Đăng xuất"
                className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-red-600 transition cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              aria-label="Đăng nhập"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-zinc-950 px-2.5 text-xs font-semibold text-white hover:bg-zinc-800 transition sm:px-4"
            >
              <User className="h-4 w-4" />
              <span className="hidden min-[400px]:inline">Đăng nhập</span>
            </Link>
          )}
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div id="mobile-navigation" className="relative z-10 flex w-80 max-w-[85vw] flex-col overflow-y-auto bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-4">
              <span className="text-lg font-extrabold text-zinc-950">
                Sneaker<span className="text-orange-600">Store</span>
              </span>
              <button
                type="button"
                aria-label="Đóng menu"
                ref={mobileClose}
                onClick={() => { setMobileOpen(false); mobileToggle.current?.focus(); }}
                className="rounded-lg p-2 text-zinc-600 hover:bg-zinc-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSearchSubmit} className="mt-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm giày, thương hiệu..."
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-9 pr-3 text-sm"
                />
              </div>
            </form>

            <nav className="mt-5 flex flex-col gap-1">
              {NAV_LINKS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl px-3 py-2.5 text-sm font-semibold text-zinc-800 hover:bg-zinc-100"
                >
                  {item.label}
                </Link>
              ))}
              <Link
                href="/about"
                onClick={() => setMobileOpen(false)}
                className="rounded-xl px-3 py-2.5 text-sm font-semibold text-zinc-600 hover:bg-zinc-100"
              >
                Về SneakerStore
              </Link>
              <Link
                href="/contact"
                onClick={() => setMobileOpen(false)}
                className="rounded-xl px-3 py-2.5 text-sm font-semibold text-zinc-600 hover:bg-zinc-100"
              >
                Liên hệ
              </Link>
            </nav>

            <div className="mt-auto border-t border-zinc-100 pt-4 space-y-2">
              {user ? (
                <>
                  {user.role === "ADMIN" && (
                    <Link
                      href="/admin"
                      onClick={() => setMobileOpen(false)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 py-2.5 text-sm font-semibold text-white"
                    >
                      <ShieldCheck className="h-4 w-4" /> Trang Quản Trị Admin
                    </Link>
                  )}
                  <Link
                    href="/account"
                    onClick={() => setMobileOpen(false)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 py-2.5 text-sm font-semibold text-zinc-800"
                  >
                    Tài khoản ({user.name})
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      handleLogout();
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-100 py-2.5 text-sm font-semibold text-red-600 cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" /> Đăng xuất
                  </button>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href="/login"
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center justify-center rounded-xl bg-zinc-950 py-2.5 text-sm font-semibold text-white"
                  >
                    Đăng nhập
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center justify-center rounded-xl border border-zinc-300 py-2.5 text-sm font-semibold text-zinc-900"
                  >
                    Đăng ký
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
