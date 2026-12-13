"use client";

import Link from "next/link";
import { ServerOff, RefreshCw } from "lucide-react";

export function BackendUnavailable({
  title = "Dịch vụ Backend API đang tạm ngưng",
  description = "Giao diện Frontend vẫn đang hoạt động độc lập, nhưng không thể kết nối tới máy chủ Backend API hoặc Cơ sở dữ liệu. Vui lòng thử tải lại sau ít giây.",
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center">
      <div className="rounded-3xl border border-amber-200 bg-amber-50/70 p-8 sm:p-10 space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
          <ServerOff className="h-7 w-7" />
        </div>
        <h2 className="text-xl font-black text-zinc-950 sm:text-2xl">{title}</h2>
        <p className="text-sm leading-relaxed text-zinc-600">{description}</p>
        <div className="pt-2 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-zinc-950 px-5 text-sm font-semibold text-white hover:bg-orange-600 transition cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" /> Thử kết nối lại
          </button>
          <Link
            href="/about"
            className="inline-flex h-10 items-center rounded-full border border-zinc-300 bg-white px-5 text-sm font-semibold text-zinc-900 hover:bg-zinc-50 transition"
          >
            Trang thông tin cửa hàng
          </Link>
        </div>
      </div>
    </div>
  );
}
