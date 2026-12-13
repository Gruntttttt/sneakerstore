import { Star } from "lucide-react";
import { backendFetch } from "@/lib/api";
import type { ReviewStatus } from "@/lib/types";
import { ReviewModerationActions } from "@/components/admin/review-moderation-actions";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

interface AdminReviewItem {
  id: string;
  rating: number;
  title: string | null;
  comment: string;
  status: ReviewStatus;
  moderationNote: string | null;
  createdAt: string;
  product: { name: string; slug: string };
  user: { name: string; email: string };
  moderatedBy: { name: string } | null;
}

export default async function AdminReviewsPage() {
  const res = await backendFetch<{ reviews: AdminReviewItem[] }>("/api/admin/reviews");
  if (!res.ok) return <BackendUnavailable />;

  const { reviews } = res.data;

  return (
    <div className="space-y-6 w-full">
      <div>
        <h1 className="text-2xl font-black text-zinc-950">Kiểm duyệt đánh giá sản phẩm</h1>
        <p className="text-sm text-zinc-500">
          Ẩn hoặc gắn cờ đánh giá vi phạm nhưng vẫn lưu giữ lịch sử kiểm duyệt đầy đủ.
        </p>
      </div>

      <div className="space-y-4">
        {reviews.length === 0 ? (
          <div className="rounded-3xl border border-zinc-200 bg-white p-10 text-center text-sm text-zinc-500">
            Chưa có đánh giá nào.
          </div>
        ) : (
          reviews.map((r) => (
            <div key={r.id} className="rounded-3xl border border-zinc-200 bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-bold text-zinc-950">{r.product.name}</p>
                  <p className="text-xs text-zinc-500">
                    Bởi {r.user.name} ({r.user.email}) •{" "}
                    {new Date(r.createdAt).toLocaleString("vi-VN")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-700">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" /> {r.rating}/5
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      r.status === "PUBLISHED"
                        ? "bg-emerald-100 text-emerald-700"
                        : r.status === "HIDDEN"
                          ? "bg-zinc-200 text-zinc-700"
                          : "bg-red-100 text-red-700"
                    }`}
                  >
                    {r.status}
                  </span>
                </div>
              </div>

              {r.title && <p className="text-sm font-bold text-zinc-900">{r.title}</p>}
              <p className="text-sm text-zinc-600">{r.comment}</p>

              {r.moderationNote && (
                <p className="rounded-xl bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
                  Ghi chú kiểm duyệt ({r.moderatedBy?.name || "Admin"}): {r.moderationNote}
                </p>
              )}

              <ReviewModerationActions reviewId={r.id} currentStatus={r.status} />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
