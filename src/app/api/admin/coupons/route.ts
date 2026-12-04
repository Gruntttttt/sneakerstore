import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { handleAdminApiError } from "@/lib/admin-api";
import { couponSchema } from "@/lib/validators";

export async function GET() {
  try {
    await requireAdmin();
    const coupons = await prisma.coupon.findMany({
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ coupons });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireAdmin();
    const body = await request.json();
    const parsed = couponSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu mã giảm giá không hợp lệ" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const coupon = await prisma.coupon.create({
      data: {
        code: d.code,
        description: d.description || null,
        type: d.type,
        value: d.value,
        maxDiscount: d.maxDiscount && d.maxDiscount > 0 ? d.maxDiscount : null,
        minOrderValue: d.minOrderValue,
        usageLimit: d.usageLimit && d.usageLimit > 0 ? d.usageLimit : null,
        startsAt: new Date(d.startsAt),
        expiresAt: new Date(d.expiresAt),
        isActive: d.isActive,
      },
    });
    return NextResponse.json({ coupon }, { status: 201 });
  } catch (error) {
    return handleAdminApiError(error, "Không thể tạo mã giảm giá (mã có thể đã tồn tại)");
  }
}
