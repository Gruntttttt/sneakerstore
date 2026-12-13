import type { Metadata } from "next";
import { backendFetch } from "@/lib/api";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Chính sách bảo mật" };

export default async function PrivacyPolicyPage() {
  const res = await backendFetch<{ settings: Record<string, string> }>(
    "/api/storefront/settings?keys=privacy_policy",
    { forwardCookies: false }
  );
  const value = res.ok ? res.data.settings.privacy_policy : undefined;

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
      <div className="rounded-3xl border border-zinc-200 bg-white p-8 sm:p-10 space-y-4">
        <h1 className="text-3xl font-black text-zinc-950">Chính sách bảo mật</h1>
        <p className="text-base leading-relaxed text-zinc-600 whitespace-pre-line">
          {value ||
            "SneakerStore cam kết bảo vệ dữ liệu cá nhân của khách hàng và không lưu thông tin thẻ ngân hàng."}
        </p>
      </div>
    </div>
  );
}
