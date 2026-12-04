import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { handleAdminApiError } from "@/lib/admin-api";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await context.params;
    const body = await request.json();
    const coupon = await prisma.coupon.update({
      where: { id },
      data: {
        isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
        description: typeof body.description === "string" ? body.description : undefined,
        usageLimit: body.usageLimit !== undefined ? Number(body.usageLimit) || null : undefined,
      },
    });
    return NextResponse.json({ coupon });
  } catch (error) {
    return handleAdminApiError(error, "Không thể cập nhật mã giảm giá");
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await context.params;
    await prisma.coupon.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleAdminApiError(error, "Không thể xóa mã giảm giá");
  }
}
