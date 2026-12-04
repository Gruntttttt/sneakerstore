import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const validateCouponSchema = z.object({
  code: z.string().trim().min(1).toUpperCase(),
  subtotal: z.number().int().min(0),
});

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

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = validateCouponSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Vui lòng nhập mã giảm giá hợp lệ." }, { status: 400 });
    }

    const { code, subtotal } = parsed.data;
    const coupon = await prisma.coupon.findUnique({ where: { code } });
    const now = new Date();

    if (!coupon || !coupon.isActive) {
      return NextResponse.json({ error: "Mã giảm giá không tồn tại hoặc đã bị tắt." }, { status: 404 });
    }

    if (now < coupon.startsAt) {
      return NextResponse.json({ error: "Mã giảm giá chưa đến thời gian áp dụng." }, { status: 400 });
    }

    if (now > coupon.expiresAt) {
      return NextResponse.json({ error: "Mã giảm giá đã hết hạn sử dụng." }, { status: 400 });
    }

    if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
      return NextResponse.json({ error: "Mã giảm giá đã hết lượt sử dụng." }, { status: 400 });
    }

    if (subtotal < coupon.minOrderValue) {
      return NextResponse.json(
        {
          error: `Đơn hàng cần tối thiểu ${coupon.minOrderValue.toLocaleString("vi-VN")}₫ để áp dụng mã này.`,
        },
        { status: 400 }
      );
    }

    const discountAmount = calculateCouponDiscount(coupon, subtotal);
    return NextResponse.json({
      valid: true,
      coupon: {
        id: coupon.id,
        code: coupon.code,
        description: coupon.description,
        type: coupon.type,
        value: coupon.value,
      },
      discountAmount,
    });
  } catch (error) {
    console.error("POST /api/coupons/validate error:", error);
    return NextResponse.json({ error: "Không thể kiểm tra mã giảm giá." }, { status: 500 });
  }
}
