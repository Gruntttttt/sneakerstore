import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Chính sách giao hàng" };

export default async function ShippingPolicyPage() {
  const setting = await prisma.storeSetting.findUnique({ where: { key: "shipping_policy" } });
  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
      <div className="rounded-3xl border border-zinc-200 bg-white p-8 sm:p-10 space-y-4">
        <h1 className="text-3xl font-black text-zinc-950">Chính sách giao hàng</h1>
        <p className="text-base leading-relaxed text-zinc-600 whitespace-pre-line">
          {setting?.value || "Giao hàng toàn quốc từ 2–4 ngày làm việc. Miễn phí vận chuyển cho đơn từ 1.500.000₫."}
        </p>
      </div>
    </div>
  );
}
