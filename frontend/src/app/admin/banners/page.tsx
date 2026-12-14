"use client";

import { useEffect, useState, useCallback } from "react";
import { Button, Input } from "@/components/ui/primitives";
import { Trash2, Upload } from "lucide-react";
import { toast } from "sonner";

interface BannerItem {
  id: string;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  linkUrl: string | null;
  ctaText: string | null;
  position: "HERO" | "PROMO" | "COLLECTION";
  sortOrder: number;
  isActive: boolean;
}

export default function AdminBannersPage() {
  const [banners, setBanners] = useState<BannerItem[]>([]);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [imageUrl, setImageUrl] = useState("/images/banners/hero-1.jpg");
  const [linkUrl, setLinkUrl] = useState("/products");
  const [ctaText, setCtaText] = useState("Khám phá ngay");
  const [position, setPosition] = useState<"HERO" | "PROMO" | "COLLECTION">("HERO");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/banners", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setBanners(data.banners ?? []);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/banners", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setBanners(data.banners ?? []);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/upload", { method: "POST", body: fd });
    const data = await res.json();
    if (res.ok) {
      setImageUrl(data.url);
      toast.success("Đã tải ảnh banner");
    } else {
      toast.error(data.error || "Upload thất bại");
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/banners", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, subtitle, imageUrl, linkUrl, ctaText, position }),
      });
      if (!res.ok) {
        toast.error("Tạo banner thất bại");
        return;
      }
      toast.success("Đã thêm banner mới");
      setTitle("");
      setSubtitle("");
      await load();
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (b: BannerItem) => {
    await fetch(`/api/admin/banners/${b.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !b.isActive }),
    });
    await load();
  };

  const remove = async (id: string) => {
    if (!confirm("Xóa banner này?")) return;
    await fetch(`/api/admin/banners/${id}`, { method: "DELETE" });
    toast.success("Đã xóa banner");
    await load();
  };

  return (
    <div className="space-y-6 w-full">
      <h1 className="text-2xl font-black text-zinc-950">Quản lý Banner & Bộ sưu tập</h1>

      <form onSubmit={handleCreate} className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-4">
        <h2 className="text-base font-bold text-zinc-950">Thêm Banner mới</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input placeholder="Tiêu đề banner *" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <select
            value={position}
            onChange={(e) => setPosition(e.target.value as "HERO" | "PROMO" | "COLLECTION")}
            className="h-10 rounded-xl border border-zinc-300 bg-white px-3 text-sm"
          >
            <option value="HERO">Hero Banner trang chủ</option>
            <option value="PROMO">Banner khuyến mãi</option>
            <option value="COLLECTION">Bộ sưu tập nổi bật</option>
          </select>
        </div>
        <Input placeholder="Mô tả phụ" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} />
        <div className="flex gap-2">
          <Input placeholder="URL hình ảnh *" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} required />
          <label className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-zinc-100 px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-200 cursor-pointer">
            <Upload className="h-4 w-4" /> Upload
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleUpload} className="hidden" />
          </label>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input placeholder="Đường dẫn (VD: /products)" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} />
          <Input placeholder="Chữ trên nút (VD: Mua ngay)" value={ctaText} onChange={(e) => setCtaText(e.target.value)} />
        </div>
        <Button type="submit" variant="primary" disabled={saving}>
          {saving ? "Đang thêm..." : "Thêm Banner"}
        </Button>
      </form>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {banners.map((b) => (
          <div key={b.id} className="overflow-hidden rounded-3xl border border-zinc-200 bg-white">
            <img src={b.imageUrl} alt={b.title} className="h-40 w-full object-cover bg-zinc-100" />
            <div className="p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-bold text-zinc-700">
                  {b.position}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggle(b)}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold cursor-pointer ${
                      b.isActive ? "bg-emerald-100 text-emerald-700" : "bg-zinc-200 text-zinc-600"
                    }`}
                  >
                    {b.isActive ? "Hiển thị" : "Ẩn"}
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(b.id)}
                    className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <p className="font-bold text-zinc-950">{b.title}</p>
              {b.subtitle && <p className="text-xs text-zinc-500">{b.subtitle}</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
