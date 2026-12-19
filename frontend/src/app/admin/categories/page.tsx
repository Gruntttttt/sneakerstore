"use client";

import { useState } from "react";
import { Button, Input } from "@/components/ui/primitives";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useClientList } from "@/lib/use-client-list";
import { requestJson, requestMessage } from "@/lib/client-request";

interface CategoryItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  _count?: { products: number };
}

export default function AdminCategoriesPage() {
  const route = "/api/admin/categories";
  const { items, error, loading, reload } = useClientList<CategoryItem>(route, "categories");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState("0");
  const [busy, setBusy] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || busy) return;
    setSaving(true);
    try {
      await requestJson(editing ? `${route}/${editing}` : route, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, description, sortOrder: Number(sortOrder) }),
      });
      toast.success(editing ? "Đã cập nhật danh mục" : "Đã thêm danh mục mới");
      setEditing(null);
      setName("");
      setDescription("");
      setSortOrder("0");
      reload();
    } catch (error) {
      toast.error(requestMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (item: CategoryItem) => {
    await mutate(item.id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !item.isActive }),
    }, "Đã đổi trạng thái danh mục");
  };

  const remove = async (id: string) => {
    if (!confirm("Xóa danh mục này?")) return;
    await mutate(id, { method: "DELETE" }, "Đã xóa danh mục");
  };

  async function mutate(id: string, options: RequestInit, message: string) {
    if (busy || saving) return;
    setBusy(id);
    try {
      await requestJson(`${route}/${id}`, options);
      toast.success(message);
      reload();
    } catch (error) {
      toast.error(requestMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6 w-full">
      <h1 className="text-2xl font-black text-zinc-950">Quản lý danh mục</h1>

      <form onSubmit={handleCreate} className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-4">
        <h2 className="text-base font-bold text-zinc-950">{editing ? "Sửa danh mục" : "Thêm danh mục mới"}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input placeholder="Tên danh mục *" value={name} onChange={(e) => setName(e.target.value)} required />
          <Input placeholder="Mô tả ngắn" value={description} onChange={(e) => setDescription(e.target.value)} />
          <label className="space-y-1 text-sm">Thứ tự <Input type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} required /></label>
        </div>
        <Button type="submit" variant="primary" disabled={saving || Boolean(busy)}>
          {saving ? "Đang lưu..." : editing ? "Lưu danh mục" : "Thêm danh mục"}
        </Button>
        {editing && <Button type="button" variant="secondary" disabled={saving} onClick={() => { setEditing(null); setName(""); setDescription(""); setSortOrder("0"); }}>Hủy sửa</Button>}
      </form>

      {loading && <p role="status">Đang tải danh mục…</p>}
      {error && <p role="alert" className="text-red-700">{error} <button className="underline" onClick={reload}>Thử lại</button></p>}
      {!loading && !error && items.length === 0 && <p>Chưa có danh mục nào.</p>}
      <div className="overflow-x-auto rounded-3xl border border-zinc-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-xs font-bold uppercase text-zinc-500">
              <th className="px-4 py-3">Danh mục</th>
              <th className="px-4 py-3">Slug</th>
              <th className="px-4 py-3">Sản phẩm</th>
              <th className="px-4 py-3">Trạng thái</th>
              <th className="px-4 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {items.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 font-bold text-zinc-950">{c.name}</td>
                <td className="px-4 py-3 font-mono text-xs text-zinc-500">{c.slug}</td>
                <td className="px-4 py-3">{c._count?.products ?? 0}</td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleActive(c)}
                    disabled={Boolean(busy) || saving}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold cursor-pointer ${
                      c.isActive ? "bg-emerald-100 text-emerald-700" : "bg-zinc-200 text-zinc-600"
                    }`}
                  >
                    {c.isActive ? "Đang bật" : "Đang ẩn"}
                  </button>
                </td>
                <td className="px-4 py-3 text-right">
                  <button type="button" className="mr-3 underline" disabled={Boolean(busy) || saving}
                    onClick={() => { setEditing(c.id); setName(c.name); setDescription(c.description ?? ""); setSortOrder(String(c.sortOrder)); }}>
                    Sửa
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(c.id)}
                    disabled={Boolean(busy) || saving}
                    aria-label="Xóa danh mục"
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
