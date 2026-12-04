"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "@/components/ui/primitives";
import { toast } from "sonner";
import type { ReviewStatus } from "@prisma/client";

export function ReviewModerationActions({
  reviewId,
  currentStatus,
}: {
  reviewId: string;
  currentStatus: ReviewStatus;
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const update = async (status: ReviewStatus) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/reviews/${reviewId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, moderationNote: note }),
      });
      if (!res.ok) {
        toast.error("Cập nhật thất bại");
        return;
      }
      toast.success(`Đã chuyển đánh giá sang trạng thái ${status}`);
      setNote("");
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3">
      <Input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Ghi chú lý do kiểm duyệt..."
        className="max-w-xs h-9 text-xs"
      />
      {currentStatus !== "PUBLISHED" && (
        <Button type="button" size="sm" variant="primary" disabled={saving} onClick={() => update("PUBLISHED")}>
          Hiển thị
        </Button>
      )}
      {currentStatus !== "HIDDEN" && (
        <Button type="button" size="sm" variant="secondary" disabled={saving} onClick={() => update("HIDDEN")}>
          Ẩn đánh giá
        </Button>
      )}
      {currentStatus !== "FLAGGED" && (
        <Button type="button" size="sm" variant="danger" disabled={saving} onClick={() => update("FLAGGED")}>
          Gắn cờ vi phạm
        </Button>
      )}
    </div>
  );
}
