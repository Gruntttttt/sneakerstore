import Link from "next/link";
import { ArrowLeft, Search } from "lucide-react";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-4 text-center">
      <p className="text-7xl font-black text-zinc-200">404</p>
      <h1 className="mt-4 text-2xl font-extrabold text-zinc-950">Không tìm thấy trang</h1>
      <p className="mt-2 text-sm text-zinc-500">
        Đường dẫn bạn truy cập không tồn tại hoặc sản phẩm đã ngừng kinh doanh.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link
          href="/"
          className="inline-flex h-11 items-center gap-2 rounded-full bg-zinc-950 px-6 text-sm font-semibold text-white hover:bg-zinc-800 transition"
        >
          <ArrowLeft className="h-4 w-4" /> Về trang chủ
        </Link>
        <Link
          href="/products"
          className="inline-flex h-11 items-center gap-2 rounded-full border border-zinc-300 bg-white px-6 text-sm font-semibold text-zinc-900 hover:bg-zinc-50 transition"
        >
          <Search className="h-4 w-4" /> Xem tất cả sản phẩm
        </Link>
      </div>
    </div>
  );
}
