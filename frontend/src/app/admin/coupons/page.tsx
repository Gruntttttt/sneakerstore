"use client";

import { useEffect, useState, useCallback } from "react";
import { Button, Input } from "@/components/ui/primitives";
import { formatVND } from "@/lib/utils";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

interface CouponItem {
  id: string;
  code: string;
  description: string | null;
  type: "PERCENTAGE" | "FIXED";
  value: number;
  maxDiscount: number | null;
  minOrderValue: number;
  usageLimit: number | null;
  usedCount: number;
  startsAt: string;
  expiresAt: string;
  isActive: boolean;
}

export default function AdminCouponsPage() {
  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<"PERCENTAGE" | "FIXED">("PERCENTAGE");
  const [value, setValue] = useState("10");
  const [maxDiscount, setMaxDiscount] = useState("200000");
  const [minOrderValue, setMinOrderValue] = useState("1000000");
  const [usageLimit, setUsageLimit] = useState("100");
  const [startsAt, setStartsAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [expiresAt, setExpiresAt] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 3);
    return d.toISOString().slice(0, 10);
  });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/coupons", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setCoupons(data.coupons ?? []);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/coupons", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setCoupons(data.coupons ?? []);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          description,
          type,
          value: Number(value),
          maxDiscount: maxDiscount ? Number(maxDiscount) : null,
          minOrderValue: Number(minOrderValue || 0),
          usageLimit: usageLimit ? Number(usageLimit) : null,
          startsAt,
          expiresAt,
          isActive: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Không thể tạo mã giảm giá");
        return;
      }
      toast.success(`Đã tạo mã ${data.coupon.code}`);
      setCode("");
      setDescription("");
      await load();
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (c: CouponItem) => {
    await fetch(`/api/admin/coupons/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !c.isActive }),
    });
    await load();
  };

  const remove = async (id: string) => {
    if (!confirm("Xóa mã giảm giá này?")) return;
    await fetch(`/api/admin/coupons/${id}`, { method: "DELETE" });
    toast.success("Đã xóa mã giảm giá");
    await load();
  };

  return (
    <div className="space-y-6 w-full">
      <h1 className="text-2xl font-black text-zinc-950">Quản lý mã giảm giá</h1>

      <form onSubmit={handleCreate} className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-4">
        <h2 className="text-base font-bold text-zinc-950">Tạo mã giảm giá mới</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input placeholder="Mã (VD: SUMMER15) *" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required />
          <select
            value={type}
            onChange={(e) => setType(e.target.value as "PERCENTAGE" | "FIXED")}
            className="h-10 rounded-xl border border-zinc-300 bg-white px-3 text-sm"
          >
            <option value="PERCENTAGE">Giảm theo phần trăm (%)</option>
            <option value="FIXED">Giảm số tiền cố định (VNĐ)</option>
          </select>
          <Input type="number" placeholder="Giá trị giảm *" value={value} onChange={(e) => setValue(e.target.value)} required />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Input type="number" placeholder="Giảm tối đa (VNĐ)" value={maxDiscount} onChange={(e) => setMaxDiscount(e.target.value)} />
          <Input type="number" placeholder="Đơn tối thiểu (VNĐ)" value={minOrderValue} onChange={(e) => setMinOrderValue(e.target.value)} />
          <Input type="number" placeholder="Giới hạn lượt dùng" value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} />
          <Input placeholder="Mô tả ngắn" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-bold text-zinc-500">Bắt đầu</label>
            <Input type="date" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
          </div>
          <div>
            <label className="text-xs font-bold text-zinc-500">Kết thúc</label>
            <Input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} required />
          </div>
        </div>
        <Button type="submit" variant="primary" disabled={saving}>
          {saving ? "Đang tạo..." : "Tạo mã giảm giá"}
        </Button>
      </form>

      <div className="overflow-x-auto rounded-3xl border border-zinc-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-xs font-bold uppercase text-zinc-500">
              <th className="px-4 py-3">Mã</th>
              <th className="px-4 py-3">Mức giảm</th>
              <th className="px-4 py-3">Đơn tối thiểu</th>
              <th className="px-4 py-3">Đã dùng</th>
              <th className="px-4 py-3">Hiệu lực</th>
              <th className="px-4 py-3">Trạng thái</th>
              <th className="px-4 py-3 text-right">Xóa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {coupons.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 font-mono font-bold text-zinc-950">{c.code}</td>
                <td className="px-4 py-3 font-semibold">
                  {c.type === "PERCENTAGE"
                    ? `${c.value}%${c.maxDiscount ? ` (max ${formatVND(c.maxDiscount)})` : ""}`
                    : formatVND(c.value)}
                </td>
                <td className="px-4 py-3">{formatVND(c.minOrderValue)}</td>
                <td className="px-4 py-3">
                  {c.usedCount} / {c.usageLimit ?? "∞"}
                </td>
                <td className="px-4 py-3 text-xs text-zinc-500">
                  {new Date(c.startsAt).toLocaleDateString("vi-VN")} → {new Date(c.expiresAt).toLocaleDateString("vi-VN")}
                </td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggle(c)}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold cursor-pointer ${
                      c.isActive ? "bg-emerald-100 text-emerald-700" : "bg-zinc-200 text-zinc-600"
                    }`}
                  >
                    {c.isActive ? "Đang bật" : "Đã tắt"}
                  </button>
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => remove(c.id)}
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
