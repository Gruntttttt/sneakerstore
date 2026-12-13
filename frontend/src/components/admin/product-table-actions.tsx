"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { Pencil, Eye, EyeOff, Trash2 } from "lucide-react";
import { toast } from "sonner";

export function ProductTableActions({
  id,
  isActive,
}: {
  id: string;
  isActive: boolean;
}) {
  const router = useRouter();

  const toggleActive = async () => {
    const res = await fetch(`/api/admin/products/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !isActive }),
    });
    if (res.ok) {
      toast.success(isActive ? "Đã ẩn sản phẩm" : "Đã bật hiển thị sản phẩm");
      router.refresh();
    } else {
      toast.error("Cập nhật thất bại");
    }
  };

  const softDelete = async () => {
    if (!confirm("Xóa mềm sản phẩm này? Lịch sử đơn hàng cũ vẫn sẽ được giữ nguyên.")) return;
    const res = await fetch(`/api/admin/products/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Đã xóa mềm sản phẩm");
      router.refresh();
    } else {
      toast.error("Không thể xóa sản phẩm");
    }
  };

  return (
    <div className="flex items-center justify-end gap-1.5">
      <Link
        href={`/admin/products/${id}/edit`}
        className="rounded-lg border border-zinc-200 p-1.5 text-zinc-700 hover:bg-zinc-100"
        title="Sửa sản phẩm"
      >
        <Pencil className="h-4 w-4" />
      </Link>
      <button
        type="button"
        onClick={toggleActive}
        className="rounded-lg border border-zinc-200 p-1.5 text-zinc-700 hover:bg-zinc-100 cursor-pointer"
        title={isActive ? "Ẩn sản phẩm" : "Hiện sản phẩm"}
      >
        {isActive ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4 text-emerald-600" />}
      </button>
      <button
        type="button"
        onClick={softDelete}
        className="rounded-lg border border-zinc-200 p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
        title="Xóa mềm"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}
