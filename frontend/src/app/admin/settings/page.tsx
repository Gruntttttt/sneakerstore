import { backendFetch } from "@/lib/api";
import { StoreSettingsForm } from "@/components/admin/store-settings-form";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  const res = await backendFetch<{ settings: Record<string, string> }>("/api/admin/settings");
  if (!res.ok) return <BackendUnavailable />;

  return (
    <div className="space-y-6 w-full">
      <div>
        <h1 className="text-2xl font-black text-zinc-950">
          Cài đặt cửa hàng & Nội dung chính sách
        </h1>
        <p className="text-sm text-zinc-500">
          Các thông tin này hiển thị trực tiếp trên Trang chủ, Liên hệ và các trang Chính sách.
        </p>
      </div>
      <StoreSettingsForm initialValues={res.data.settings} />
    </div>
  );
}
