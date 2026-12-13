import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { getCurrentUser } from "../lib/auth.js";

const router = Router();

const toggleWishlistSchema = z.object({
  productId: z.string().min(1),
});

router.get("/", async (req, res) => {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      res.json({ items: [], productIds: [] });
      return;
    }

    const wishlists = await prisma.wishlist.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: {
        product: {
          include: {
            brand: { select: { name: true, slug: true } },
            images: { orderBy: { sortOrder: "asc" }, take: 1 },
            variants: { where: { isActive: true }, select: { stock: true } },
          },
        },
      },
    });

    res.json({
      items: wishlists.map((w) => w.product),
      productIds: wishlists.map((w) => w.productId),
    });
  } catch (error) {
    console.error("GET /api/wishlist error:", error);
    res.status(500).json({ error: "Không thể tải danh sách yêu thích" });
  }
});

router.post("/", async (req, res) => {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Vui lòng đăng nhập để lưu sản phẩm yêu thích." });
      return;
    }

    const parsed = toggleWishlistSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dữ liệu không hợp lệ" });
      return;
    }

    const { productId } = parsed.data;
    const existing = await prisma.wishlist.findUnique({
      where: { userId_productId: { userId: user.id, productId } },
    });

    if (existing) {
      await prisma.wishlist.delete({ where: { id: existing.id } });
      res.json({ wished: false });
      return;
    }

    await prisma.wishlist.create({
      data: { userId: user.id, productId },
    });

    res.status(201).json({ wished: true });
  } catch (error) {
    console.error("POST /api/wishlist error:", error);
    res.status(500).json({ error: "Không thể cập nhật yêu thích" });
  }
});

export default router;
