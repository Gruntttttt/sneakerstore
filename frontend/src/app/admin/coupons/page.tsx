"use client";

import { useState } from "react";
import { Button, Input } from "@/components/ui/primitives";
import { formatVND } from "@/lib/utils";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useClientList } from "@/lib/use-client-list";
import { requestJson, requestMessage } from "@/lib/client-request";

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

const couponDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" });

export default function AdminCouponsPage() {
  const route = "/api/admin/coupons";
  const { items: coupons, loading, error, reload } = useClientList<CouponItem>(route, "coupons");
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<"PERCENTAGE" | "FIXED">("PERCENTAGE");
  const [value, setValue] = useState("10");
  const [maxDiscount, setMaxDiscount] = useState("200000");
  const [minOrderValue, setMinOrderValue] = useState("1000000");
  const [usageLimit, setUsageLimit] = useState("100");
  const [startsAt, setStartsAt] = useState(() => couponDay.format(new Date()));
  const [expiresAt, setExpiresAt] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 3);
    return couponDay.format(d);
  });
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<CouponItem | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  function beginEdit(item: CouponItem) {
    setEditing(item);
    setCode(item.code);
    setDescription(item.description ?? "");
    setType(item.type);
    setValue(String(item.value));
    setMaxDiscount(item.maxDiscount === null ? "" : String(item.maxDiscount));
    setMinOrderValue(String(item.minOrderValue));
    setUsageLimit(item.usageLimit === null ? "" : String(item.usageLimit));
    setStartsAt(couponDay.format(new Date(item.startsAt)));
    setExpiresAt(couponDay.format(new Date(item.expiresAt)));
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || busy) return;
    setSaving(true);
    try {
      const data = await requestJson<{ coupon: CouponItem }>(editing ? `${route}/${editing.id}` : route, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          description,
          type,
          value: Number(value),
          maxDiscount: type === "PERCENTAGE" && maxDiscount ? Number(maxDiscount) : null,
          minOrderValue: Number(minOrderValue || 0),
          usageLimit: usageLimit ? Number(usageLimit) : null,
          startsAt: editing && couponDay.format(new Date(editing.startsAt)) === startsAt ? editing.startsAt : startsAt,
          expiresAt: editing && couponDay.format(new Date(editing.expiresAt)) === expiresAt ? editing.expiresAt : expiresAt,
        }),
      });
      toast.success(`${editing ? "Đã cập nhật" : "Đã tạo"} mã ${data.coupon.code}`);
      setEditing(null);
      setCode("");
      setDescription("");
      reload();
    } catch (error) {
      toast.error(requestMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (c: CouponItem) => {
    await mutate(c.id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !c.isActive }),
    }, "Đã đổi trạng thái mã giảm giá");
  };

  const remove = async (id: string) => {
    if (!confirm("Xóa mã giảm giá này?")) return;
    await mutate(id, { method: "DELETE" }, "Đã xóa mã giảm giá");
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
      <h1 className="text-2xl font-black text-zinc-950">Quản lý mã giảm giá</h1>

      <form onSubmit={handleCreate} className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-4">
        <h2 className="text-base font-bold text-zinc-950">{editing ? "Sửa mã giảm giá" : "Tạo mã giảm giá mới"}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input placeholder="Mã (VD: SUMMER15) *" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} disabled={Boolean(editing?.usedCount)} required />
          <select
            value={type}
            onChange={(e) => setType(e.target.value as "PERCENTAGE" | "FIXED")}
            className="h-10 rounded-xl border border-zinc-300 bg-white px-3 text-sm"
          >
            <option value="PERCENTAGE">Giảm theo phần trăm (%)</option>
            <option value="FIXED">Giảm số tiền cố định (VNĐ)</option>
          </select>
          <Input type="number" min={1} max={type === "PERCENTAGE" ? 100 : 2147483647} placeholder="Giá trị giảm *" value={value} onChange={(e) => setValue(e.target.value)} required />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Input type="number" min={0} placeholder="Giảm tối đa (VNĐ)" value={maxDiscount} disabled={type !== "PERCENTAGE"} onChange={(e) => setMaxDiscount(e.target.value)} />
          <Input type="number" min={0} placeholder="Đơn tối thiểu (VNĐ)" value={minOrderValue} onChange={(e) => setMinOrderValue(e.target.value)} />
          <Input type="number" min={1} placeholder="Giới hạn lượt dùng" value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} />
          <Input placeholder="Mô tả ngắn" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-bold text-zinc-500">Bắt đầu</label>
            <Input type="date" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
          </div>
          <div>
            <label className="text-xs font-bold text-zinc-500">Kết thúc</label>
            <Input type="date" min={startsAt} value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} required />
          </div>
        </div>
        <Button type="submit" variant="primary" disabled={saving || Boolean(busy)}>
          {saving ? "Đang lưu..." : editing ? "Lưu mã giảm giá" : "Tạo mã giảm giá"}
        </Button>
        {editing && <Button type="button" variant="secondary" disabled={saving} onClick={() => { setEditing(null); setCode(""); setDescription(""); }}>Hủy sửa</Button>}
      </form>

      {loading && <p role="status">Đang tải mã giảm giá…</p>}
      {error && <p role="alert" className="text-red-700">{error} <button className="underline" onClick={reload}>Thử lại</button></p>}
      {!loading && !error && coupons.length === 0 && <p>Chưa có mã giảm giá nào.</p>}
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
                  {new Date(c.startsAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} → {new Date(c.expiresAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
                </td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggle(c)}
                    disabled={Boolean(busy) || saving}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold cursor-pointer ${
                      c.isActive ? "bg-emerald-100 text-emerald-700" : "bg-zinc-200 text-zinc-600"
                    }`}
                  >
                    {c.isActive ? "Đang bật" : "Đã tắt"}
                  </button>
                </td>
                <td className="px-4 py-3 text-right">
                  <button type="button" className="mr-3 underline" disabled={Boolean(busy) || saving} onClick={() => beginEdit(c)}>Sửa</button>
                  <button
                    type="button"
                    onClick={() => remove(c.id)}
                    disabled={Boolean(busy) || saving}
                    aria-label="Xóa mã giảm giá"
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
