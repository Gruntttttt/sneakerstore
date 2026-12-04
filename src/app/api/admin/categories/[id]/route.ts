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
    const category = await prisma.category.update({
      where: { id },
      data: {
        name: typeof body.name === "string" ? body.name.trim() : undefined,
        description: typeof body.description === "string" ? body.description.trim() : undefined,
        isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
        sortOrder: typeof body.sortOrder === "number" ? body.sortOrder : undefined,
      },
    });
    return NextResponse.json({ category });
  } catch (error) {
    return handleAdminApiError(error, "Không thể cập nhật danh mục");
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await context.params;
    const count = await prisma.product.count({ where: { categoryId: id, deletedAt: null } });
    if (count > 0) {
      return NextResponse.json(
        { error: `Không thể xóa danh mục đang có ${count} sản phẩm. Hãy ẩn danh mục thay vì xóa.` },
        { status: 400 }
      );
    }
    await prisma.category.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleAdminApiError(error, "Không thể xóa danh mục");
  }
}
