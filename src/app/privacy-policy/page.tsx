import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Chính sách bảo mật" };

export default async function PrivacyPolicyPage() {
  const setting = await prisma.storeSetting.findUnique({ where: { key: "privacy_policy" } });
  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
      <div className="rounded-3xl border border-zinc-200 bg-white p-8 sm:p-10 space-y-4">
        <h1 className="text-3xl font-black text-zinc-950">Chính sách bảo mật</h1>
        <p className="text-base leading-relaxed text-zinc-600 whitespace-pre-line">
          {setting?.value || "SneakerStore cam kết bảo vệ dữ liệu cá nhân của khách hàng và không lưu thông tin thẻ ngân hàng."}
        </p>
      </div>
    </div>
  );
}
