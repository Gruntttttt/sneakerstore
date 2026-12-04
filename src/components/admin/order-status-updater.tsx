"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ALLOWED_ORDER_TRANSITIONS,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from "@/lib/utils";
import { Button, Input } from "@/components/ui/primitives";
import { toast } from "sonner";
import type { OrderStatus, PaymentStatus } from "@prisma/client";

export function OrderStatusUpdater({
  orderId,
  currentStatus,
  currentPaymentStatus,
}: {
  orderId: string;
  currentStatus: OrderStatus;
  currentPaymentStatus: PaymentStatus;
}) {
  const router = useRouter();
  const allowedNext = ALLOWED_ORDER_TRANSITIONS[currentStatus] || [];
  const [status, setStatus] = useState<OrderStatus>(currentStatus);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(currentPaymentStatus);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, paymentStatus, note }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Không thể cập nhật đơn hàng");
        return;
      }
      toast.success("Đã cập nhật trạng thái đơn hàng");
      setNote("");
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleUpdate} className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-4">
      <h2 className="text-base font-extrabold text-zinc-950">Cập nhật xử lý đơn hàng</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="text-xs font-bold uppercase text-zinc-500">Trạng thái giao hàng</label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as OrderStatus)}
            className="mt-1 h-10 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm"
          >
            <option value={currentStatus}>{ORDER_STATUS_LABELS[currentStatus]} (Hiện tại)</option>
            {allowedNext.map((s) => (
              <option key={s} value={s}>
                → {ORDER_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-xs font-bold uppercase text-zinc-500">Trạng thái thanh toán</label>
          <select
            value={paymentStatus}
            onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
            className="mt-1 h-10 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm"
          >
            {(["UNPAID", "PAID", "FAILED", "REFUNDED"] as PaymentStatus[]).map((ps) => (
              <option key={ps} value={ps}>
                {PAYMENT_STATUS_LABELS[ps]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="text-xs font-bold uppercase text-zinc-500">Ghi chú lịch sử (tùy chọn)</label>
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="VD: Đã bàn giao cho đơn vị vận chuyển GHTK..."
          className="mt-1"
        />
      </div>

      <Button type="submit" variant="primary" disabled={saving}>
        {saving ? "Đang cập nhật..." : "Lưu trạng thái đơn hàng"}
      </Button>
    </form>
  );
}
