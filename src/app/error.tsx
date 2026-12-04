"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("App error:", error);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-4 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-600">
        <AlertTriangle className="h-7 w-7" />
      </div>
      <h1 className="mt-4 text-2xl font-extrabold text-zinc-950">Đã xảy ra lỗi hệ thống</h1>
      <p className="mt-2 text-sm text-zinc-500">
        Rất tiếc, hệ thống gặp sự cố tạm thời khi tải dữ liệu. Vui lòng thử lại.
      </p>
      <div className="mt-6 flex gap-3">
        <button
          type="button"
          onClick={reset}
          className="inline-flex h-11 items-center gap-2 rounded-full bg-zinc-950 px-6 text-sm font-semibold text-white hover:bg-zinc-800 cursor-pointer"
        >
          <RotateCcw className="h-4 w-4" /> Thử lại
        </button>
        <Link
          href="/"
          className="inline-flex h-11 items-center rounded-full border border-zinc-300 bg-white px-6 text-sm font-semibold text-zinc-900 hover:bg-zinc-50"
        >
          Về trang chủ
        </Link>
      </div>
    </div>
  );
}
