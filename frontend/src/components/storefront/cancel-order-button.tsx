"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/primitives";
import { toast } from "sonner";

export function CancelOrderButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleCancel = async () => {
    if (!confirm("Bạn có chắc muốn hủy đơn hàng này không?")) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/orders/${orderId}/cancel`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Không thể hủy đơn hàng");
        return;
      }
      toast.success("Đã hủy đơn hàng thành công");
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button type="button" variant="danger" size="sm" disabled={loading} onClick={handleCancel}>
      {loading ? "Đang hủy..." : "Hủy đơn hàng"}
    </Button>
  );
}
