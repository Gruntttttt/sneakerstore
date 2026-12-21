import type { Prisma } from "@prisma/client";
import { hashToken } from "./auth.js";
import { calculateCouponDiscount, getEffectivePrice } from "./utils.js";
import { couponIssue } from "./coupon-rules.js";

export const shippingSettingDefaults = {
  shipping_fee: 30000,
  free_shipping_threshold: 1500000,
} as const;

export function isShippingSetting(key: string): key is keyof typeof shippingSettingDefaults {
  return key === "shipping_fee" || key === "free_shipping_threshold";
}

export function parseShippingAmount(value: string) {
  const amount = Number(value);
  return /^\d+$/.test(value.trim()) && amount <= 2147483647 ? amount : undefined;
}

export function cartAvailability(
  variant: { isActive: boolean; stock: number; product: { isActive: boolean; deletedAt: Date | null } },
  quantity: number
) {
  if (!variant.isActive || !variant.product.isActive || variant.product.deletedAt) return "UNAVAILABLE";
  if (variant.stock <= 0) return "OUT_OF_STOCK";
  return variant.stock < quantity ? "INSUFFICIENT_STOCK" : "AVAILABLE";
}

export class CheckoutError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

const cartInclude = {
  items: {
    orderBy: { id: "asc" },
    include: {
      variant: {
        include: {
          product: { include: { brand: { select: { name: true } }, images: { orderBy: { sortOrder: "asc" }, take: 1 } } },
        },
      },
    },
  },
} satisfies Prisma.CartInclude;

export async function calculateCheckout(
  db: Prisma.TransactionClient,
  owner: Prisma.CartWhereUniqueInput | null,
  suppliedCode?: string
) {
  const cart = owner && await db.cart.findUnique({ where: owner, include: cartInclude });
  if (!cart?.items.length) {
    throw new CheckoutError(400, "EMPTY_CART", "Giỏ hàng của bạn đang trống.");
  }

  const items = cart.items.map((item) => {
    const { variant, quantity, variantId } = item;
    const product = variant.product;
    const availability = cartAvailability(variant, quantity);
    if (availability === "UNAVAILABLE") {
      throw new CheckoutError(400, "PRODUCT_UNAVAILABLE", `${product.name} không còn bán. Hãy xóa mặt hàng này khỏi giỏ.`);
    }
    if (availability !== "AVAILABLE") {
      throw new CheckoutError(409, "INSUFFICIENT_STOCK", `${product.name} không đủ tồn kho. Hãy kiểm tra lại giỏ hàng.`);
    }
    const unitPrice = getEffectivePrice(product.basePrice, product.salePrice, variant.priceOverride);
    return {
      productId: product.id,
      variantId,
      productName: product.name,
      brandName: product.brand.name,
      productImage: product.images[0]?.url ?? null,
      sku: variant.sku,
      size: variant.size,
      color: variant.color,
      unitPrice,
      quantity,
      lineTotal: unitPrice * quantity,
    };
  });

  const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
  const settings = await db.storeSetting.findMany({ where: { key: { in: Object.keys(shippingSettingDefaults) } } });
  const shipping: Record<keyof typeof shippingSettingDefaults, number> = { ...shippingSettingDefaults };
  for (const { key, value } of settings) {
    if (isShippingSetting(key)) {
      const amount = parseShippingAmount(value);
      if (amount === undefined) {
        throw new CheckoutError(503, "INVALID_SHIPPING", "Phí vận chuyển chưa được cấu hình hợp lệ. Vui lòng liên hệ cửa hàng.");
      }
      shipping[key] = amount;
    }
  }
  const shippingFee = subtotal >= shipping.free_shipping_threshold ? 0 : shipping.shipping_fee;

  const code = suppliedCode?.trim().toUpperCase();
  const coupon = code ? await db.coupon.findUnique({ where: { code } }) : null;
  if (code) {
    const issue = couponIssue(coupon, subtotal);
    if (issue) throw new CheckoutError(400, "INVALID_COUPON", issue);
  }

  const discountAmount = coupon ? calculateCouponDiscount(coupon, subtotal) : 0;
  const totalAmount = subtotal - discountAmount + shippingFee;
  if (subtotal > 2147483647 || totalAmount > 2147483647) {
    throw new CheckoutError(400, "ORDER_AMOUNT_TOO_LARGE", "Tổng tiền vượt giới hạn. Hãy giảm số lượng trong giỏ.");
  }
  const couponCode = coupon?.code ?? null;
  const quoteId = hashToken(JSON.stringify([
    cart.id, items.map(({ variantId, sku, size, color, unitPrice, quantity }) => [variantId, sku, size, color, unitPrice, quantity]),
    subtotal, shippingFee, discountAmount, totalAmount, couponCode,
  ]));
  const lines = items.map(({ variantId, quantity, unitPrice }) => ({ variantId, quantity, unitPrice }));
  return { cart, items, coupon, quote: { quoteId, subtotal, shippingFee, discountAmount, totalAmount, couponCode, lines } };
}
