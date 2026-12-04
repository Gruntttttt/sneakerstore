import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { handleAdminApiError } from "@/lib/admin-api";
import { ReviewStatus } from "@prisma/client";
import { z } from "zod";

const moderateSchema = z.object({
  status: z.nativeEnum(ReviewStatus),
  moderationNote: z.string().trim().max(400).optional().or(z.literal("")),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdmin();
    const { id } = await context.params;
    const body = await request.json();
    const parsed = moderateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu kiểm duyệt không hợp lệ" }, { status: 400 });
    }

    const review = await prisma.review.update({
      where: { id },
      data: {
        status: parsed.data.status,
        moderationNote: parsed.data.moderationNote || null,
        moderatedById: admin.id,
        moderatedAt: new Date(),
      },
    });

    // Recalculate product rating based on PUBLISHED reviews
    const agg = await prisma.review.aggregate({
      where: { productId: review.productId, status: ReviewStatus.PUBLISHED },
      _avg: { rating: true },
      _count: { rating: true },
    });

    await prisma.product.update({
      where: { id: review.productId },
      data: {
        ratingAvg: Number((agg._avg.rating ?? 0).toFixed(2)),
        ratingCount: agg._count.rating,
      },
    });

    return NextResponse.json({ review });
  } catch (error) {
    return handleAdminApiError(error, "Không thể kiểm duyệt đánh giá");
  }
}
