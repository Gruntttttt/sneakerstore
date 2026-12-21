import { ReviewStatus, type Prisma } from "@prisma/client";

export async function lockProductForReview(tx: Prisma.TransactionClient, productId: string) {
  await tx.$queryRaw`SELECT id FROM "products" WHERE id = ${productId} FOR UPDATE`;
}

export async function updateReviewRating(tx: Prisma.TransactionClient, productId: string) {
  const ratings = await tx.review.aggregate({
    where: { productId, status: ReviewStatus.PUBLISHED },
    _avg: { rating: true },
    _count: { rating: true },
  });
  await tx.product.update({
    where: { id: productId },
    data: {
      ratingAvg: Number((ratings._avg.rating ?? 0).toFixed(2)),
      ratingCount: ratings._count.rating,
    },
  });
}
