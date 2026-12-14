"use client";

import { useState, useSyncExternalStore, Suspense } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { Button, Input } from "@/components/ui/primitives";
import { toast } from "sonner";

function subscribeHash(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const fragment = useSyncExternalStore(subscribeHash, () => window.location.hash, () => "");
  const token = new URLSearchParams(fragment.slice(1)).get("token") || searchParams.get("token") || "";

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password, confirmPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Không thể đặt lại mật khẩu");
        return;
      }
      toast.success("Đặt lại mật khẩu thành công! Vui lòng đăng nhập.");
      router.replace("/login");
    } catch {
      setError("Không thể kết nối máy chủ. Vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <div className="rounded-3xl border border-zinc-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-black text-zinc-950">Đặt lại mật khẩu</h1>
        <p className="mt-1 text-sm text-zinc-500">Tạo mật khẩu mới cho tài khoản SneakerStore của bạn.</p>

        {!token && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Thiếu mã xác thực (token). Vui lòng mở lại liên kết từ email của bạn.
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-zinc-600">Mật khẩu mới</label>
            <Input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Tối thiểu 8 ký tự, gồm chữ hoa, thường, số"
              className="mt-1.5"
            />
          </div>
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-zinc-600">Xác nhận mật khẩu mới</label>
            <Input
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới"
              className="mt-1.5"
            />
          </div>
          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={loading || !token}>
            {loading ? "Đang xử lý..." : "Cập nhật mật khẩu"}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-zinc-600">
          <Link href="/login" className="font-semibold text-zinc-800 hover:underline">
            ← Quay lại đăng nhập
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-md px-4 py-14 text-sm text-zinc-500">Đang tải...</div>}>
      <ResetPasswordForm />
    </Suspense>
  );
}
