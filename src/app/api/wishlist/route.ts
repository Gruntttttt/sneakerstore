import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { z } from "zod";

const toggleWishlistSchema = z.object({
  productId: z.string().min(1),
});

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ items: [], productIds: [] });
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

    return NextResponse.json({
      items: wishlists.map((w) => w.product),
      productIds: wishlists.map((w) => w.productId),
    });
  } catch (error) {
    console.error("GET /api/wishlist error:", error);
    return NextResponse.json({ error: "Không thể tải danh sách yêu thích" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Vui lòng đăng nhập để lưu sản phẩm yêu thích." }, { status: 401 });
    }

    const body = await request.json();
    const parsed = toggleWishlistSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
    }

    const { productId } = parsed.data;
    const existing = await prisma.wishlist.findUnique({
      where: { userId_productId: { userId: user.id, productId } },
    });

    if (existing) {
      await prisma.wishlist.delete({ where: { id: existing.id } });
      return NextResponse.json({ wished: false });
    }

    await prisma.wishlist.create({
      data: { userId: user.id, productId },
    });
    return NextResponse.json({ wished: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/wishlist error:", error);
    return NextResponse.json({ error: "Không thể cập nhật yêu thích" }, { status: 500 });
  }
}
