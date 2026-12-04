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
    const brand = await prisma.brand.update({
      where: { id },
      data: {
        name: typeof body.name === "string" ? body.name.trim() : undefined,
        description: typeof body.description === "string" ? body.description.trim() : undefined,
        isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
      },
    });
    return NextResponse.json({ brand });
  } catch (error) {
    return handleAdminApiError(error, "Không thể cập nhật thương hiệu");
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await context.params;
    const count = await prisma.product.count({ where: { brandId: id, deletedAt: null } });
    if (count > 0) {
      return NextResponse.json(
        { error: `Không thể xóa thương hiệu đang có ${count} sản phẩm.` },
        { status: 400 }
      );
    }
    await prisma.brand.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleAdminApiError(error, "Không thể xóa thương hiệu");
  }
}
