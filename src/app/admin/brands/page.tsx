"use client";

import { useEffect, useState, useCallback } from "react";
import { Button, Input } from "@/components/ui/primitives";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

interface BrandItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isActive: boolean;
  _count?: { products: number };
}

export default function AdminBrandsPage() {
  const [items, setItems] = useState<BrandItem[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/brands", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setItems(data.brands ?? []);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/brands", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setItems(data.brands ?? []);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/brands", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, description }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Tạo thương hiệu thất bại");
        return;
      }
      toast.success("Đã thêm thương hiệu");
      setName("");
      setDescription("");
      await load();
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (item: BrandItem) => {
    await fetch(`/api/admin/brands/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !item.isActive }),
    });
    await load();
  };

  const remove = async (id: string) => {
    if (!confirm("Xóa thương hiệu này?")) return;
    const res = await fetch(`/api/admin/brands/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Không thể xóa");
      return;
    }
    toast.success("Đã xóa thương hiệu");
    await load();
  };

  return (
    <div className="space-y-6 w-full">
      <h1 className="text-2xl font-black text-zinc-950">Quản lý thương hiệu</h1>

      <form onSubmit={handleCreate} className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-4">
        <h2 className="text-base font-bold text-zinc-950">Thêm thương hiệu mới</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input placeholder="Tên thương hiệu *" value={name} onChange={(e) => setName(e.target.value)} required />
          <Input placeholder="Mô tả" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <Button type="submit" variant="primary" disabled={saving}>
          {saving ? "Đang thêm..." : "Thêm thương hiệu"}
        </Button>
      </form>

      <div className="overflow-hidden rounded-3xl border border-zinc-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-xs font-bold uppercase text-zinc-500">
              <th className="px-4 py-3">Thương hiệu</th>
              <th className="px-4 py-3">Slug</th>
              <th className="px-4 py-3">Sản phẩm</th>
              <th className="px-4 py-3">Trạng thái</th>
              <th className="px-4 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {items.map((b) => (
              <tr key={b.id}>
                <td className="px-4 py-3 font-bold text-zinc-950">{b.name}</td>
                <td className="px-4 py-3 font-mono text-xs text-zinc-500">{b.slug}</td>
                <td className="px-4 py-3">{b._count?.products ?? 0}</td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleActive(b)}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold cursor-pointer ${
                      b.isActive ? "bg-emerald-100 text-emerald-700" : "bg-zinc-200 text-zinc-600"
                    }`}
                  >
                    {b.isActive ? "Đang bật" : "Đang ẩn"}
                  </button>
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => remove(b.id)}
                    className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
