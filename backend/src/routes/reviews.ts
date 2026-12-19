import { Router } from "express";
import { OrderStatus, ReviewStatus } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { getCurrentUser } from "../lib/auth.js";
import { reviewSchema } from "../lib/validators.js";
import { lockProductForReview, updateReviewRating } from "../lib/review-rating.js";

const router = Router();

router.post("/", async (req, res) => {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Vui lòng đăng nhập để đánh giá sản phẩm." });
      return;
    }

    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Nội dung đánh giá không hợp lệ",
      });
      return;
    }

    const { productId, rating, title, comment } = parsed.data;

    const deliveredOrder = await prisma.order.findFirst({
      where: {
        userId: user.id,
        status: OrderStatus.DELIVERED,
        items: { some: { productId } },
      },
      select: { id: true },
    });

    if (!deliveredOrder) {
      res.status(403).json({
        error:
          "Chỉ khách hàng đã mua và nhận thành công sản phẩm này mới có thể gửi đánh giá.",
      });
      return;
    }

    const review = await prisma.$transaction(async (tx) => {
      await lockProductForReview(tx, productId);
      const saved = await tx.review.upsert({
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
      await updateReviewRating(tx, productId);
      return saved;
    });

    res.status(201).json({ review });
  } catch (error) {
    console.error("POST /api/reviews error:", error);
    res.status(500).json({ error: "Không thể gửi đánh giá" });
  }
});

export default router;
