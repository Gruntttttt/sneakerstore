import type { OrderStatus } from "@prisma/client";

export function formatVND(amount: number): string {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function calcDiscountPercent(basePrice: number, salePrice?: number | null): number {
  if (!salePrice || salePrice >= basePrice || basePrice <= 0) return 0;
  return Math.round(((basePrice - salePrice) / basePrice) * 100);
}

export function getEffectivePrice(
  basePrice: number,
  salePrice?: number | null,
  priceOverride?: number | null
): number {
  if (typeof priceOverride === "number" && priceOverride > 0) return priceOverride;
  if (typeof salePrice === "number" && salePrice > 0 && salePrice < basePrice) return salePrice;
  return basePrice;
}

export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PREPARING", "CANCELLED"],
  PREPARING: ["SHIPPING", "CANCELLED"],
  SHIPPING: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  if (from === to) return true;
  return ALLOWED_ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

export function generateOrderCode(): string {
  const now = new Date();
  const y = now.getFullYear().toString().slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
  return `SNK${y}${m}${d}-${rand}`;
}

export function calculateCouponDiscount(
  coupon: {
    type: "PERCENTAGE" | "FIXED";
    value: number;
    maxDiscount: number | null;
  },
  subtotal: number
): number {
  if (coupon.type === "PERCENTAGE") {
    const raw = Math.floor((subtotal * coupon.value) / 100);
    const capped = coupon.maxDiscount ? Math.min(raw, coupon.maxDiscount) : raw;
    return Math.min(capped, subtotal);
  }
  return Math.min(coupon.value, subtotal);
}
