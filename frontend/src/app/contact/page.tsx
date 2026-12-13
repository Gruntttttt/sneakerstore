import type { Metadata } from "next";
import { MapPin, Phone, Mail, Clock } from "lucide-react";
import { backendFetch } from "@/lib/api";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Liên hệ" };

export default async function ContactPage() {
  const res = await backendFetch<{ settings: Record<string, string> }>(
    "/api/storefront/settings?keys=store_email,store_phone,store_address",
    { forwardCookies: false }
  );
  const map = res.ok ? res.data.settings : {};

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
      <div className="rounded-3xl border border-zinc-200 bg-white p-8 sm:p-10 space-y-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-orange-600">
            Hỗ trợ khách hàng
          </p>
          <h1 className="mt-1 text-3xl font-black text-zinc-950">Liên hệ SneakerStore</h1>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-2xl bg-zinc-50 p-5 space-y-2">
            <MapPin className="h-5 w-5 text-orange-600" />
            <p className="font-bold text-sm text-zinc-950">Địa chỉ cửa hàng</p>
            <p className="text-sm text-zinc-600">
              {map.store_address || "128 Nguyễn Huệ, Quận 1, TP.HCM"}
            </p>
          </div>
          <div className="rounded-2xl bg-zinc-50 p-5 space-y-2">
            <Phone className="h-5 w-5 text-orange-600" />
            <p className="font-bold text-sm text-zinc-950">Hotline</p>
            <p className="text-sm text-zinc-600">{map.store_phone || "1900 6868"}</p>
          </div>
          <div className="rounded-2xl bg-zinc-50 p-5 space-y-2">
            <Mail className="h-5 w-5 text-orange-600" />
            <p className="font-bold text-sm text-zinc-950">Email hỗ trợ</p>
            <p className="text-sm text-zinc-600">{map.store_email || "support@sneakerstore.vn"}</p>
          </div>
          <div className="rounded-2xl bg-zinc-50 p-5 space-y-2">
            <Clock className="h-5 w-5 text-orange-600" />
            <p className="font-bold text-sm text-zinc-950">Giờ làm việc</p>
            <p className="text-sm text-zinc-600">Thứ 2 – Chủ Nhật: 08:00 – 21:00</p>
          </div>
        </div>
      </div>
    </div>
  );
}
