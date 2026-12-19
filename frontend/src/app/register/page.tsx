"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { registerSchema } from "@/lib/validators";
import { useStore } from "@/store/use-store";
import { Button, Input } from "@/components/ui/primitives";
import { toast } from "sonner";
import type { z } from "zod";

type RegisterValues = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const router = useRouter();
  const { refreshAll } = useStore();
  const [serverError, setServerError] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = async (values: RegisterValues) => {
    setServerError("");
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    const data = await res.json();
    if (!res.ok) {
      setServerError(data.error || "Đăng ký thất bại");
      return;
    }

    await refreshAll();
    toast.success("Tạo tài khoản thành công!");
    router.push("/account");
    router.refresh();
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <div className="rounded-3xl border border-zinc-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-black text-zinc-950">Tạo tài khoản</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Trở thành thành viên SneakerStore để mua sắm nhanh hơn.
        </p>

        {serverError && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="register-name" className="text-xs font-bold uppercase tracking-wider text-zinc-600">Họ và tên *</label>
            <Input id="register-name" placeholder="Nguyễn Văn A" className="mt-1.5" {...register("name")} />
            {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name.message}</p>}
          </div>

          <div>
            <label htmlFor="register-email" className="text-xs font-bold uppercase tracking-wider text-zinc-600">Email *</label>
            <Input id="register-email" type="email" placeholder="ban@example.com" className="mt-1.5" {...register("email")} />
            {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
          </div>

          <div>
            <label htmlFor="register-phone" className="text-xs font-bold uppercase tracking-wider text-zinc-600">
              Số điện thoại (không bắt buộc)
            </label>
            <Input id="register-phone" placeholder="0901234567" className="mt-1.5" {...register("phone")} />
            {errors.phone && <p className="mt-1 text-xs text-red-600">{errors.phone.message}</p>}
          </div>

          <div>
            <label htmlFor="register-password" className="text-xs font-bold uppercase tracking-wider text-zinc-600">Mật khẩu *</label>
            <Input id="register-password" type="password" placeholder="Tối thiểu 8 ký tự, gồm chữ hoa, thường, số" className="mt-1.5" {...register("password")} />
            {errors.password && <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>}
          </div>

          <div>
            <label htmlFor="register-confirm" className="text-xs font-bold uppercase tracking-wider text-zinc-600">Xác nhận mật khẩu *</label>
            <Input id="register-confirm" type="password" placeholder="Nhập lại mật khẩu" className="mt-1.5" {...register("confirmPassword")} />
            {errors.confirmPassword && (
              <p className="mt-1 text-xs text-red-600">{errors.confirmPassword.message}</p>
            )}
          </div>

          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Đang tạo tài khoản..." : "Đăng ký tài khoản"}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-zinc-600">
          Đã có tài khoản?{" "}
          <Link href="/login" className="font-bold text-orange-600 hover:underline">
            Đăng nhập
          </Link>
        </p>
      </div>
    </div>
  );
}
