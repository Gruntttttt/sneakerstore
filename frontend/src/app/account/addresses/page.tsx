"use client";

import { useState } from "react";
import { MapPin, Trash2, CheckCircle2, Plus } from "lucide-react";
import { Button, Input } from "@/components/ui/primitives";
import { toast } from "sonner";
import { useClientList } from "@/lib/use-client-list";
import { requestJson, requestMessage } from "@/lib/client-request";

interface AddressItem {
  id: string;
  receiverName: string;
  phone: string;
  street: string;
  ward: string;
  province: string;
  isDefault: boolean;
}

export default function AccountAddressesPage() {
  const { items: addresses, loading, error, reload } = useClientList<AddressItem>("/api/account/addresses", "addresses");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [receiverName, setReceiverName] = useState("");
  const [phone, setPhone] = useState("");
  const [street, setStreet] = useState("");
  const [ward, setWard] = useState("");
  const [province, setProvince] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);

  const [busy, setBusy] = useState(false);

  function openForm(address?: AddressItem) {
    setEditingId(address?.id ?? null);
    setReceiverName(address?.receiverName ?? "");
    setPhone(address?.phone ?? "");
    setStreet(address?.street ?? "");
    setWard(address?.ward ?? "");
    setProvince(address?.province ?? "");
    setIsDefault(address?.isDefault ?? false);
    setShowForm(true);
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || busy) return;
    setSaving(true);
    try {
      await requestJson(editingId ? `/api/account/addresses/${editingId}` : "/api/account/addresses", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ receiverName, phone, street, ward, province, isDefault }),
      });
      toast.success(editingId ? "Đã cập nhật địa chỉ" : "Đã thêm địa chỉ giao hàng mới");
      setShowForm(false);
      reload();
    } catch (error) {
      toast.error(requestMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (id: string) => {
    await changeAddress(id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isDefault: true }),
    }, "Đã đặt làm địa chỉ mặc định");
  };

  const handleDelete = async (id: string) => {
    await changeAddress(id, { method: "DELETE" }, "Đã xóa địa chỉ");
  };

  async function changeAddress(id: string, options: RequestInit, message: string) {
    if (busy || saving) return;
    setBusy(true);
    try {
      await requestJson(`/api/account/addresses/${id}`, options);
      toast.success(message);
      reload();
    } catch (error) {
      toast.error(requestMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-zinc-950">Sổ địa chỉ giao hàng</h1>
          <p className="text-sm text-zinc-500">Quản lý địa chỉ nhận hàng cho các đơn đặt nhanh hơn.</p>
        </div>
        <Button type="button" variant="primary" size="sm" disabled={saving || busy}
          onClick={() => showForm ? setShowForm(false) : openForm()}>
          <Plus className="h-4 w-4" /> {showForm ? "Đóng biểu mẫu" : "Thêm địa chỉ mới"}
        </Button>
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="rounded-2xl border border-zinc-200 bg-zinc-50 p-5 space-y-4">
          <h2 className="font-bold">{editingId ? "Sửa địa chỉ" : "Địa chỉ mới"}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input aria-label="Họ tên người nhận" placeholder="Họ tên người nhận *" value={receiverName} onChange={(e) => setReceiverName(e.target.value)} required />
            <Input aria-label="Số điện thoại" placeholder="Số điện thoại *" value={phone} onChange={(e) => setPhone(e.target.value)} required />
          </div>
          <Input aria-label="Số nhà, tên đường" placeholder="Số nhà, tên đường *" value={street} onChange={(e) => setStreet(e.target.value)} required />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input aria-label="Phường hoặc xã" placeholder="Phường / Xã *" value={ward} onChange={(e) => setWard(e.target.value)} required />
            <Input aria-label="Tỉnh hoặc thành phố" placeholder="Tỉnh / Thành phố *" value={province} onChange={(e) => setProvince(e.target.value)} required />
          </div>
          <label className="flex items-center gap-2 text-sm text-zinc-700 cursor-pointer">
            <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} className="accent-orange-600" />
            Đặt làm địa chỉ giao hàng mặc định
          </label>
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "Đang lưu..." : "Lưu địa chỉ"}
          </Button>
        </form>
      )}

      {error ? (
        <p role="alert" className="text-red-700">{error} <button className="underline" onClick={reload}>Thử lại</button></p>
      ) : loading ? (
        <p className="text-sm text-zinc-500">Đang tải địa chỉ...</p>
      ) : addresses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 py-10 text-center text-sm text-zinc-500">
          Bạn chưa lưu địa chỉ nào.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {addresses.map((addr) => (
            <div
              key={addr.id}
              className={`rounded-2xl border p-4 space-y-2 ${
                addr.isDefault ? "border-zinc-950 bg-zinc-50/70" : "border-zinc-200 bg-white"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-orange-600 shrink-0" />
                  <span className="font-bold text-sm text-zinc-950">{addr.receiverName}</span>
                </div>
                {addr.isDefault && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-zinc-950 px-2.5 py-0.5 text-[11px] font-bold text-white">
                    <CheckCircle2 className="h-3 w-3" /> Mặc định
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-600">{addr.phone}</p>
              <p className="text-xs text-zinc-600">
                {addr.street}, {addr.ward}, {addr.province}
              </p>
              <div className="flex items-center gap-3 pt-2">
                <button type="button" onClick={() => openForm(addr)} disabled={busy || saving}
                  className="text-xs font-semibold text-zinc-700 hover:underline">
                  Sửa
                </button>
                {!addr.isDefault && (
                  <button
                    type="button"
                    onClick={() => handleSetDefault(addr.id)}
                    disabled={busy || saving}
                    className="text-xs font-semibold text-orange-600 hover:underline cursor-pointer"
                  >
                    Đặt mặc định
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(addr.id)}
                  disabled={busy || saving}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-500 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Xóa
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
