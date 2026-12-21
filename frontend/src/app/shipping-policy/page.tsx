import type { Metadata } from "next";
import { backendFetch } from "@/lib/api";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Chính sách giao hàng" };

const defaultPolicy = "Giao hàng toàn quốc từ 2–4 ngày làm việc. Hỗ trợ kiểm tra hàng trước khi thanh toán COD.";
const legacyDefaultPolicy = "Giao hàng toàn quốc từ 2–4 ngày làm việc. Miễn phí vận chuyển cho đơn hàng từ 1.500.000₫. Hỗ trợ kiểm tra hàng trước khi thanh toán COD.";

export default async function ShippingPolicyPage() {
  const res = await backendFetch<{ settings: Record<string, string> }>(
    "/api/storefront/settings?keys=shipping_policy",
    { forwardCookies: false }
  );
  const value = res.ok ? res.data.settings.shipping_policy : undefined;

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
      <div className="rounded-3xl border border-zinc-200 bg-white p-8 sm:p-10 space-y-4">
        <h1 className="text-3xl font-black text-zinc-950">Chính sách giao hàng</h1>
        <p className="text-base leading-relaxed text-zinc-600 whitespace-pre-line">
          {value && value !== legacyDefaultPolicy ? value : defaultPolicy}
        </p>
        <p className="text-base leading-relaxed text-zinc-600">
          Phí vận chuyển và ưu đãi miễn phí được tính theo giá trị giỏ hàng trước giảm giá. Hãy xem báo giá trong giỏ hàng hoặc khi thanh toán.
        </p>
      </div>
    </div>
  );
}
