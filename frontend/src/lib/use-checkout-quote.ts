"use client";

import { useEffect, useState } from "react";
import type { CartItemDTO } from "@/store/use-store";

interface CheckoutQuote {
  quoteId: string;
  intentScope: string;
  subtotal: number;
  shippingFee: number;
  discountAmount: number;
  totalAmount: number;
  couponCode: string | null;
  lines: Pick<CartItemDTO, "variantId" | "quantity" | "unitPrice">[];
}

export const CART_AVAILABILITY_LABELS = {
  UNAVAILABLE: "Sản phẩm hoặc biến thể này không còn bán. Hãy xóa khỏi giỏ.",
  OUT_OF_STOCK: "Biến thể này đã hết hàng. Hãy xóa khỏi giỏ.",
  INSUFFICIENT_STOCK: "Không đủ số lượng trong kho. Hãy giảm số lượng hoặc xóa khỏi giỏ.",
};

export function useCheckoutQuote(items: CartItemDTO[], initialized: boolean, initialCoupon = "") {
  const [coupon, setCoupon] = useState(initialCoupon);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; quote?: CheckoutQuote; error?: string }>();
  const blocked = items.some((item) => item.availability !== "AVAILABLE");
  const enabled = initialized && items.length > 0 && !blocked;
  const key = JSON.stringify([coupon, attempt, items.map(({ id, quantity, unitPrice }) => [id, quantity, unitPrice])]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function fetchQuote() {
      try {
        const res = await fetch("/api/orders/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ couponCode: coupon }),
          signal: controller.signal,
        });
        const data = await res.json();
        if (!controller.signal.aborted) {
          setResult(res.ok
            ? { key, quote: data.quote }
            : { key, error: data.error || "Không thể tính tổng tiền." });
        }
      } catch {
        if (!controller.signal.aborted) {
          setResult({ key, error: "Không thể tải báo giá. Vui lòng thử lại." });
        }
      }
    }
    void fetchQuote();
    return () => controller.abort();
  }, [coupon, enabled, key]);

  const current = enabled && result?.key === key ? result : undefined;
  const quote = current?.quote;
  const matchesCart = !quote || (items.length === quote.lines.length && items.every((item) =>
    quote.lines.some((line) => line.variantId === item.variantId && line.quantity === item.quantity && line.unitPrice === item.unitPrice)
  ));
  return {
    quote: matchesCart ? quote : undefined,
    error: matchesCart ? current?.error : "Giỏ hàng đã thay đổi. Hãy tải lại báo giá.",
    loading: enabled && !current,
    blocked,
    coupon,
    applyCoupon: (code: string) => {
      setCoupon(code.trim());
      setAttempt((value) => value + 1);
    },
    refreshQuote: () => setAttempt((value) => value + 1),
  };
}
