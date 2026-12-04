import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getGuestCartToken, getOrCreateGuestCartToken } from "@/lib/auth";
import { getEffectivePrice } from "@/lib/utils";
import { z } from "zod";

const addCartItemSchema = z.object({
  variantId: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
});

async function fetchFormattedCart(cartId: string | null) {
  if (!cartId) {
    return { items: [], subtotal: 0, totalItems: 0 };
  }

  const cart = await prisma.cart.findUnique({
    where: { id: cartId },
    include: {
      items: {
        orderBy: { createdAt: "desc" },
        include: {
          variant: {
            include: {
              product: {
                include: {
                  brand: { select: { name: true, slug: true } },
                  images: { orderBy: { sortOrder: "asc" }, take: 1 },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!cart) {
    return { items: [], subtotal: 0, totalItems: 0 };
  }

  const items = cart.items
    .filter((i) => i.variant.isActive && i.variant.product.isActive && !i.variant.product.deletedAt)
    .map((item) => {
      const unitPrice = getEffectivePrice(
        item.variant.product.basePrice,
        item.variant.product.salePrice,
        item.variant.priceOverride
      );
      return {
        id: item.id,
        variantId: item.variantId,
        productId: item.variant.product.id,
        productSlug: item.variant.product.slug,
        productName: item.variant.product.name,
        brandName: item.variant.product.brand.name,
        imageUrl: item.variant.product.images[0]?.url || "/images/shoes/sneaker-01.jpg",
        size: item.variant.size,
        color: item.variant.color,
        colorHex: item.variant.colorHex,
        sku: item.variant.sku,
        stock: item.variant.stock,
        unitPrice,
        basePrice: item.variant.product.basePrice,
        quantity: item.quantity,
        lineTotal: unitPrice * item.quantity,
      };
    });

  const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
  const totalItems = items.reduce((sum, i) => sum + i.quantity, 0);

  return { items, subtotal, totalItems };
}

export async function GET() {
  try {
    const user = await getCurrentUser();
    let cart = null;
    if (user) {
      cart = await prisma.cart.findUnique({ where: { userId: user.id } });
    } else {
      const guestToken = await getGuestCartToken();
      if (guestToken) {
        cart = await prisma.cart.findUnique({ where: { guestToken } });
      }
    }

    const formatted = await fetchFormattedCart(cart?.id ?? null);
    return NextResponse.json(formatted);
  } catch (error) {
    console.error("GET /api/cart error:", error);
    return NextResponse.json({ error: "Không thể tải giỏ hàng" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = addCartItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu thêm vào giỏ không hợp lệ" }, { status: 400 });
    }

    const { variantId, quantity } = parsed.data;
    const variant = await prisma.productVariant.findUnique({
      where: { id: variantId },
      include: { product: true },
    });

    if (!variant || !variant.isActive || !variant.product.isActive || variant.product.deletedAt) {
      return NextResponse.json({ error: "Sản phẩm hoặc biến thể không còn tồn tại" }, { status: 404 });
    }

    if (variant.stock <= 0) {
      return NextResponse.json({ error: "Biến thể này hiện đã hết hàng" }, { status: 400 });
    }

    const user = await getCurrentUser();
    let cart;
    if (user) {
      cart = await prisma.cart.upsert({
        where: { userId: user.id },
        update: {},
        create: { userId: user.id },
      });
    } else {
      const guestToken = await getOrCreateGuestCartToken();
      cart = await prisma.cart.upsert({
        where: { guestToken },
        update: {},
        create: { guestToken },
      });
    }

    const existing = await prisma.cartItem.findUnique({
      where: { cartId_variantId: { cartId: cart.id, variantId } },
    });

    const newQuantity = (existing?.quantity ?? 0) + quantity;
    if (newQuantity > variant.stock) {
      return NextResponse.json(
        { error: `Chỉ còn ${variant.stock} đôi trong kho cho size ${variant.size} - màu ${variant.color}.` },
        { status: 400 }
      );
    }

    await prisma.cartItem.upsert({
      where: { cartId_variantId: { cartId: cart.id, variantId } },
      update: { quantity: newQuantity },
      create: { cartId: cart.id, variantId, quantity },
    });

    const formatted = await fetchFormattedCart(cart.id);
    return NextResponse.json(formatted, { status: 201 });
  } catch (error) {
    console.error("POST /api/cart error:", error);
    return NextResponse.json({ error: "Không thể thêm sản phẩm vào giỏ hàng" }, { status: 500 });
  }
}
