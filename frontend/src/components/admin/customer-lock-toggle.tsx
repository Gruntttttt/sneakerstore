"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/primitives";
import { toast } from "sonner";

export function CustomerLockToggle({ userId, isLocked }: { userId: string; isLocked: boolean }) {
  const router = useRouter();
  const handleToggle = async () => {
    const res = await fetch(`/api/admin/customers/${userId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isLocked: !isLocked }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Thao tác thất bại");
      return;
    }
    toast.success(isLocked ? "Đã mở khóa tài khoản" : "Đã khóa tài khoản");
    router.refresh();
  };

  return (
    <Button type="button" variant={isLocked ? "secondary" : "outline"} size="sm" onClick={handleToggle}>
      {isLocked ? "Mở khóa" : "Khóa tài khoản"}
    </Button>
  );
}
