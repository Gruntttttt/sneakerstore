"use client";

import { useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema } from "@/lib/validators";
import { useStore, type ClientUser } from "@/store/use-store";
import { requestJson, requestMessage } from "@/lib/client-request";
import { Button, Input } from "@/components/ui/primitives";
import { toast } from "sonner";
import type { z } from "zod";

type LoginValues = z.infer<typeof loginSchema>;

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = searchParams.get("next");
  const { refreshAll } = useStore();
  const [serverError, setServerError] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginValues) => {
    setServerError("");
    try {
      const data = await requestJson<{ user: ClientUser }>("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      await refreshAll();
      toast.success(`Chào mừng ${data.user.name} quay lại!`);
      if (nextUrl && /^\/(?!\/)/.test(nextUrl) && !/[\s\\]/.test(nextUrl)) router.push(nextUrl);
      else router.push(data.user.role === "ADMIN" ? "/admin" : "/account");
      router.refresh();
    } catch (error) {
      setServerError(requestMessage(error));
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <div className="rounded-3xl border border-zinc-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-black text-zinc-950">Đăng nhập</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Đăng nhập để theo dõi đơn hàng, đồng bộ giỏ hàng và nhận ưu đãi.
        </p>

        {serverError && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="login-email" className="text-xs font-bold uppercase tracking-wider text-zinc-600">Email</label>
            <Input id="login-email"
              type="email"
              placeholder="ban@example.com"
              className="mt-1.5"
              {...register("email")}
            />
            {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="login-password" className="text-xs font-bold uppercase tracking-wider text-zinc-600">Mật khẩu</label>
              <Link href="/forgot-password" className="text-xs font-semibold text-orange-600 hover:underline">
                Quên mật khẩu?
              </Link>
            </div>
            <Input id="login-password"
              type="password"
              placeholder="••••••••"
              className="mt-1.5"
              {...register("password")}
            />
            {errors.password && <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>}
          </div>

          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Đang đăng nhập..." : "Đăng nhập"}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-zinc-600">
          Chưa có tài khoản?{" "}
          <Link href="/register" className="font-bold text-orange-600 hover:underline">
            Đăng ký ngay
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-md px-4 py-14 text-sm text-zinc-500">Đang tải...</div>}>
      <LoginForm />
    </Suspense>
  );
}
