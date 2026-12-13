"use client";

import { useState } from "react";
import { Button, Input, Textarea } from "@/components/ui/primitives";
import { toast } from "sonner";

const FIELDS = [
  { key: "store_name", label: "Tên cửa hàng", group: "general", multiline: false },
  { key: "store_tagline", label: "Khẩu hiệu (Tagline)", group: "general", multiline: false },
  { key: "store_email", label: "Email liên hệ", group: "contact", multiline: false },
  { key: "store_phone", label: "Hotline", group: "contact", multiline: false },
  { key: "store_address", label: "Địa chỉ cửa hàng", group: "contact", multiline: false },
  { key: "shipping_fee", label: "Phí vận chuyển mặc định (VNĐ)", group: "shipping", multiline: false },
  { key: "free_shipping_threshold", label: "Ngưỡng miễn phí vận chuyển (VNĐ)", group: "shipping", multiline: false },
  { key: "about_story", label: "Giới thiệu thương hiệu (/about)", group: "content", multiline: true },
  { key: "shipping_policy", label: "Chính sách giao hàng (/shipping-policy)", group: "policy", multiline: true },
  { key: "return_policy", label: "Chính sách đổi trả (/return-policy)", group: "policy", multiline: true },
  { key: "privacy_policy", label: "Chính sách bảo mật (/privacy-policy)", group: "policy", multiline: true },
];

export function StoreSettingsForm({ initialValues }: { initialValues: Record<string, string> }) {
  const [values, setValues] = useState<Record<string, string>>(initialValues);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const settings = FIELDS.map((f) => ({
        key: f.key,
        value: values[f.key] ?? "",
        group: f.group,
      }));
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings }),
      });
      if (!res.ok) {
        toast.error("Lưu cài đặt thất bại");
        return;
      }
      toast.success("Đã lưu cài đặt cửa hàng");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-5">
      {FIELDS.map((f) => (
        <div key={f.key}>
          <label className="text-xs font-bold uppercase text-zinc-500">{f.label}</label>
          {f.multiline ? (
            <Textarea
              rows={3}
              className="mt-1"
              value={values[f.key] ?? ""}
              onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
            />
          ) : (
            <Input
              className="mt-1"
              value={values[f.key] ?? ""}
              onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
            />
          )}
        </div>
      ))}
      <Button type="submit" variant="primary" size="lg" disabled={saving}>
        {saving ? "Đang lưu..." : "Lưu tất cả cài đặt"}
      </Button>
    </form>
  );
}
