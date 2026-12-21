import { Router, type Request } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import {
  getCurrentUser,
  getGuestCartToken,
  getOrCreateGuestCartToken,
} from "../lib/auth.js";
import { getEffectivePrice } from "../lib/utils.js";
import { cartAvailability } from "../lib/checkout.js";

const router = Router();

const addCartItemSchema = z.object({
  variantId: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
});

const updateQtySchema = z.object({
  quantity: z.number().int().min(0).max(50),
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
        availability: cartAvailability(item.variant, item.quantity),
      };
    });

  const subtotal = items.reduce((sum, i) => sum + (i.availability === "AVAILABLE" ? i.lineTotal : 0), 0);
  const totalItems = items.reduce((sum, i) => sum + i.quantity, 0);

  return { items, subtotal, totalItems };
}

async function getOwnedCartId(req: Request): Promise<string | null> {
  const user = await getCurrentUser(req);
  if (user) {
    const cart = await prisma.cart.findUnique({ where: { userId: user.id } });
    return cart?.id ?? null;
  }
  const guestToken = getGuestCartToken(req);
  if (!guestToken) return null;
  const cart = await prisma.cart.findUnique({ where: { guestToken } });
  return cart?.id ?? null;
}

router.get("/", async (req, res) => {
  try {
    const cartId = await getOwnedCartId(req);
    const formatted = await fetchFormattedCart(cartId);
    res.json(formatted);
  } catch (error) {
    console.error("GET /api/cart error:", error);
    res.status(500).json({ error: "Không thể tải giỏ hàng" });
  }
});

router.post("/", async (req, res) => {
  try {
    const parsed = addCartItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dữ liệu thêm vào giỏ không hợp lệ" });
      return;
    }

    const { variantId, quantity } = parsed.data;
    const variant = await prisma.productVariant.findUnique({
      where: { id: variantId },
      include: { product: true },
    });

    if (!variant || !variant.isActive || !variant.product.isActive || variant.product.deletedAt) {
      res.status(404).json({ error: "Sản phẩm hoặc biến thể không còn tồn tại" });
      return;
    }

    if (variant.stock <= 0) {
      res.status(400).json({ error: "Biến thể này hiện đã hết hàng" });
      return;
    }

    const user = await getCurrentUser(req);
    let cart;
    if (user) {
      cart = await prisma.cart.upsert({
        where: { userId: user.id },
        update: {},
        create: { userId: user.id },
      });
    } else {
      const guestToken = getOrCreateGuestCartToken(req, res);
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
      res.status(400).json({
        error: `Chỉ còn ${variant.stock} đôi trong kho cho size ${variant.size} - màu ${variant.color}.`,
      });
      return;
    }

    await prisma.cartItem.upsert({
      where: { cartId_variantId: { cartId: cart.id, variantId } },
      update: { quantity: newQuantity },
      create: { cartId: cart.id, variantId, quantity },
    });

    const formatted = await fetchFormattedCart(cart.id);
    res.status(201).json(formatted);
  } catch (error) {
    console.error("POST /api/cart error:", error);
    res.status(500).json({ error: "Không thể thêm sản phẩm vào giỏ hàng" });
  }
});

router.patch("/:itemId", async (req, res) => {
  try {
    const { itemId } = req.params;
    const cartId = await getOwnedCartId(req);
    if (!cartId) {
      res.status(404).json({ error: "Không tìm thấy giỏ hàng" });
      return;
    }

    const parsed = updateQtySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Số lượng không hợp lệ" });
      return;
    }

    const item = await prisma.cartItem.findFirst({
      where: { id: itemId, cartId },
      include: { variant: { include: { product: true } } },
    });
    if (!item) {
      res.status(404).json({ error: "Sản phẩm không có trong giỏ hàng" });
      return;
    }

    if (parsed.data.quantity === 0) {
      await prisma.cartItem.delete({ where: { id: item.id } });
      res.json({ deleted: true });
      return;
    }

    if (cartAvailability(item.variant, parsed.data.quantity) === "UNAVAILABLE") {
      res.status(409).json({ error: "Sản phẩm không còn bán. Hãy xóa mặt hàng này khỏi giỏ." });
      return;
    }
    if (parsed.data.quantity > item.variant.stock) {
      res.status(400).json({
        error: `Tồn kho hiện tại chỉ còn ${item.variant.stock} sản phẩm.`,
      });
      return;
    }

    await prisma.cartItem.update({
      where: { id: item.id },
      data: { quantity: parsed.data.quantity },
    });

    res.json({ success: true });
  } catch (error) {
    console.error("PATCH /api/cart/:itemId error:", error);
    res.status(500).json({ error: "Không thể cập nhật số lượng" });
  }
});

router.delete("/:itemId", async (req, res) => {
  try {
    const { itemId } = req.params;
    const cartId = await getOwnedCartId(req);
    if (!cartId) {
      res.status(404).json({ error: "Không tìm thấy giỏ hàng" });
      return;
    }

    await prisma.cartItem.deleteMany({
      where: { id: itemId, cartId },
    });

    res.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/cart/:itemId error:", error);
    res.status(500).json({ error: "Không thể xóa sản phẩm khỏi giỏ" });
  }
});

export default router;
