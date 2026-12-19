import Link from "next/link";
import { MapPin, Phone, Mail, ShieldCheck, Truck, RefreshCw } from "lucide-react";

export function Footer() {
  return (
    <footer className="mt-20 border-t border-zinc-200 bg-zinc-950 text-zinc-300">
      {/* Value props strip */}
      <div className="border-b border-zinc-800">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-8 sm:grid-cols-3 sm:px-6">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-orange-500">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-white">Giao hàng toàn quốc</p>
              <p className="text-xs text-zinc-400">Xem phí vận chuyển trong giỏ hàng</p>
            </div>
          </div>
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-orange-500">
              <RefreshCw className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-white">Đổi size trong 14 ngày</p>
              <p className="text-xs text-zinc-400">Hỗ trợ đổi trả nhanh chóng, minh bạch</p>
            </div>
          </div>
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-orange-500">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-white">Thanh toán an toàn</p>
              <p className="text-xs text-zinc-400">Hỗ trợ COD, kiểm tra hàng trước khi trả</p>
            </div>
          </div>
        </div>
      </div>

      {/* Main footer grid */}
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 py-12 sm:grid-cols-2 lg:grid-cols-4 sm:px-6">
        <div className="space-y-4">
          <Link href="/" className="inline-flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-600 text-white font-black text-xs">
              SS
            </span>
            <span className="text-lg font-extrabold text-white">
              Sneaker<span className="text-orange-500">Store</span>
            </span>
          </Link>
          <p className="text-sm leading-relaxed text-zinc-400">
            Nền tảng thương mại điện tử chuyên giày sneaker, giày chạy bộ và giày thời trang nam nữ với trải nghiệm mua sắm hiện đại.
          </p>
          <p className="rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-xs text-zinc-400">
            Lưu ý: Dữ liệu sản phẩm hiện tại là bộ dữ liệu demo phục vụ trải nghiệm hệ thống.
          </p>
        </div>

        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-white">Mua sắm</h3>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li><Link href="/products" className="hover:text-white transition">Tất cả sản phẩm</Link></li>
            <li><Link href="/products?gender=MEN" className="hover:text-white transition">Giày Nam</Link></li>
            <li><Link href="/products?gender=WOMEN" className="hover:text-white transition">Giày Nữ</Link></li>
            <li><Link href="/categories/giay-chay-bo" className="hover:text-white transition">Giày Chạy Bộ</Link></li>
            <li><Link href="/categories/sneaker-lifestyle" className="hover:text-white transition">Sneaker Lifestyle</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-white">Chính sách & Hỗ trợ</h3>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li><Link href="/about" className="hover:text-white transition">Về SneakerStore</Link></li>
            <li><Link href="/shipping-policy" className="hover:text-white transition">Chính sách giao hàng</Link></li>
            <li><Link href="/return-policy" className="hover:text-white transition">Chính sách đổi trả</Link></li>
            <li><Link href="/privacy-policy" className="hover:text-white transition">Chính sách bảo mật</Link></li>
            <li><Link href="/contact" className="hover:text-white transition">Liên hệ cửa hàng</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-white">Thông tin cửa hàng</h3>
          <ul className="mt-4 space-y-3 text-sm text-zinc-400">
            <li className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-orange-500" />
              <span>128 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh</span>
            </li>
            <li className="flex items-center gap-2.5">
              <Phone className="h-4 w-4 shrink-0 text-orange-500" />
              <span>1900 6868 (8:00 – 21:00)</span>
            </li>
            <li className="flex items-center gap-2.5">
              <Mail className="h-4 w-4 shrink-0 text-orange-500" />
              <span>support@sneakerstore.vn</span>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-zinc-800 py-5 text-center text-xs text-zinc-500">
        © {new Date().getFullYear()} SneakerStore. All rights reserved. Built with Next.js, PostgreSQL & Prisma.
      </div>
    </footer>
  );
}
