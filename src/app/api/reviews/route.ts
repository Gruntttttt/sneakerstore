import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { reviewSchema } from "@/lib/validators";
import { OrderStatus, ReviewStatus } from "@prisma/client";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Vui lòng đăng nhập để đánh giá sản phẩm." }, { status: 401 });
    }

    const body = await request.json();
    const parsed = reviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Nội dung đánh giá không hợp lệ" },
        { status: 400 }
      );
    }

    const { productId, rating, title, comment } = parsed.data;

    // Policy: only users who purchased AND received (DELIVERED) this product may review
    const deliveredOrder = await prisma.order.findFirst({
      where: {
        userId: user.id,
        status: OrderStatus.DELIVERED,
        items: { some: { productId } },
      },
      select: { id: true },
    });

    if (!deliveredOrder) {
      return NextResponse.json(
        {
          error:
            "Chỉ khách hàng đã mua và nhận thành công sản phẩm này mới có thể gửi đánh giá.",
        },
        { status: 403 }
      );
    }

    const review = await prisma.review.upsert({
      where: {
        productId_userId: { productId, userId: user.id },
      },
      update: {
        rating,
        title: title || null,
        comment,
        status: ReviewStatus.PUBLISHED,
      },
      create: {
        productId,
        userId: user.id,
        orderId: deliveredOrder.id,
        rating,
        title: title || null,
        comment,
        status: ReviewStatus.PUBLISHED,
      },
      include: {
        user: { select: { name: true } },
      },
    });

    // Recalculate product rating summary
    const agg = await prisma.review.aggregate({
      where: { productId, status: ReviewStatus.PUBLISHED },
      _avg: { rating: true },
      _count: { rating: true },
    });

    await prisma.product.update({
      where: { id: productId },
      data: {
        ratingAvg: Number((agg._avg.rating ?? 0).toFixed(2)),
        ratingCount: agg._count.rating,
      },
    });

    return NextResponse.json({ review }, { status: 201 });
  } catch (error) {
    console.error("POST /api/reviews error:", error);
    return NextResponse.json({ error: "Không thể gửi đánh giá" }, { status: 500 });
  }
}
