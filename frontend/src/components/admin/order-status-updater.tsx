"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ALLOWED_ORDER_TRANSITIONS,
  formatVND,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from "@/lib/utils";
import { Button, Input } from "@/components/ui/primitives";
import { toast } from "sonner";
import type { OrderDTO, OrderStatus, PaymentStatus } from "@/lib/types";

export function OrderStatusUpdater({
  orderId,
  currentStatus,
  currentPaymentStatus,
  paymentMethod,
  totalAmount,
}: {
  orderId: string;
  currentStatus: OrderStatus;
  currentPaymentStatus: PaymentStatus;
  paymentMethod: OrderDTO["paymentMethod"];
  totalAmount: number;
}) {
  const router = useRouter();
  const isCod = paymentMethod === "COD";
  const allowedNext = (ALLOWED_ORDER_TRANSITIONS[currentStatus] || []).filter(
    (next) => !(isCod && currentPaymentStatus === "PAID" && next === "CANCELLED")
  );
  const [status, setStatus] = useState<OrderStatus>(currentStatus);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(currentPaymentStatus);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const handleUpdate = async (confirmCodPayment = false) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(confirmCodPayment
          ? { confirmCodPayment: true }
          : { status, paymentStatus: isCod ? undefined : paymentStatus, note }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Không thể cập nhật đơn hàng");
        return;
      }
      toast.success(confirmCodPayment ? "Đã xác nhận thu tiền COD" : "Đã cập nhật trạng thái đơn hàng");
      setNote("");
      router.refresh();
    } catch {
      toast.error("Không thể cập nhật đơn hàng. Vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(event) => { event.preventDefault(); void handleUpdate(); }} className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-4">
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
          {isCod ? (
            <p className="mt-2 text-sm font-semibold">{PAYMENT_STATUS_LABELS[currentPaymentStatus]}</p>
          ) : (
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
          )}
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
      {isCod && currentStatus === "DELIVERED" && currentPaymentStatus === "UNPAID" && (
        <Button type="button" variant="secondary" disabled={saving} onClick={() => void handleUpdate(true)} className="ml-2">
          Xác nhận đã thu {formatVND(totalAmount)} (COD)
        </Button>
      )}
    </form>
  );
}
