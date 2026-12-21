"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/primitives";
import { toast } from "sonner";
import { requestJson, requestMessage } from "@/lib/client-request";

export function CustomerLockToggle({ userId, isLocked }: { userId: string; isLocked: boolean }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const handleToggle = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await requestJson(`/api/admin/customers/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isLocked: !isLocked }),
      });
      toast.success(isLocked ? "Đã mở khóa tài khoản" : "Đã khóa tài khoản");
      router.refresh();
    } catch (error) {
      toast.error(requestMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Button type="button" variant={isLocked ? "secondary" : "outline"} size="sm" disabled={saving} onClick={handleToggle}>
      {isLocked ? "Mở khóa" : "Khóa tài khoản"}
    </Button>
  );
}
