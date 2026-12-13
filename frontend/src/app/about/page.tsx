import type { Metadata } from "next";
import { backendFetch } from "@/lib/api";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Về SneakerStore" };

export default async function AboutPage() {
  const res = await backendFetch<{ settings: Record<string, string> }>(
    "/api/storefront/settings?keys=about_story",
    { forwardCookies: false }
  );
  const aboutStory = res.ok ? res.data.settings.about_story : undefined;

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 space-y-6">
      <div className="rounded-3xl border border-zinc-200 bg-white p-8 sm:p-10 space-y-4">
        <p className="text-xs font-bold uppercase tracking-widest text-orange-600">
          Câu chuyện thương hiệu
        </p>
        <h1 className="text-3xl font-black text-zinc-950">Về SneakerStore</h1>
        <p className="text-base leading-relaxed text-zinc-600 whitespace-pre-line">
          {aboutStory ||
            "SneakerStore được xây dựng với mục tiêu mang lại trải nghiệm mua sắm giày sneaker và thể thao trực tuyến hiện đại, minh bạch tồn kho theo từng size/màu và giao hàng nhanh toàn quốc."}
        </p>
      </div>
    </div>
  );
}
