import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getGuestCartToken } from "@/lib/auth";
import { z } from "zod";

const updateQtySchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

async function getOwnedCartId(): Promise<string | null> {
  const user = await getCurrentUser();
  if (user) {
    const cart = await prisma.cart.findUnique({ where: { userId: user.id } });
    return cart?.id ?? null;
  }
  const guestToken = await getGuestCartToken();
  if (!guestToken) return null;
  const cart = await prisma.cart.findUnique({ where: { guestToken } });
  return cart?.id ?? null;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ itemId: string }> }
) {
  try {
    const { itemId } = await context.params;
    const cartId = await getOwnedCartId();
    if (!cartId) {
      return NextResponse.json({ error: "Không tìm thấy giỏ hàng" }, { status: 404 });
    }

    const body = await request.json();
    const parsed = updateQtySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Số lượng không hợp lệ" }, { status: 400 });
    }

    const item = await prisma.cartItem.findFirst({
      where: { id: itemId, cartId },
      include: { variant: true },
    });
    if (!item) {
      return NextResponse.json({ error: "Sản phẩm không có trong giỏ hàng" }, { status: 404 });
    }

    if (parsed.data.quantity === 0) {
      await prisma.cartItem.delete({ where: { id: item.id } });
      return NextResponse.json({ deleted: true });
    }

    if (parsed.data.quantity > item.variant.stock) {
      return NextResponse.json(
        { error: `Tồn kho hiện tại chỉ còn ${item.variant.stock} sản phẩm.` },
        { status: 400 }
      );
    }

    await prisma.cartItem.update({
      where: { id: item.id },
      data: { quantity: parsed.data.quantity },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("PATCH /api/cart/[itemId] error:", error);
    return NextResponse.json({ error: "Không thể cập nhật số lượng" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ itemId: string }> }
) {
  try {
    const { itemId } = await context.params;
    const cartId = await getOwnedCartId();
    if (!cartId) {
      return NextResponse.json({ error: "Không tìm thấy giỏ hàng" }, { status: 404 });
    }

    await prisma.cartItem.deleteMany({
      where: { id: itemId, cartId },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/cart/[itemId] error:", error);
    return NextResponse.json({ error: "Không thể xóa sản phẩm khỏi giỏ" }, { status: 500 });
  }
}
