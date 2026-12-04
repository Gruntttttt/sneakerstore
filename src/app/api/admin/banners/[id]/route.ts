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
    const banner = await prisma.banner.update({
      where: { id },
      data: {
        title: typeof body.title === "string" ? body.title.trim() : undefined,
        subtitle: typeof body.subtitle === "string" ? body.subtitle.trim() : undefined,
        imageUrl: typeof body.imageUrl === "string" ? body.imageUrl.trim() : undefined,
        linkUrl: typeof body.linkUrl === "string" ? body.linkUrl.trim() : undefined,
        ctaText: typeof body.ctaText === "string" ? body.ctaText.trim() : undefined,
        isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
        sortOrder: typeof body.sortOrder === "number" ? body.sortOrder : undefined,
      },
    });
    return NextResponse.json({ banner });
  } catch (error) {
    return handleAdminApiError(error, "Không thể cập nhật banner");
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await context.params;
    await prisma.banner.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleAdminApiError(error, "Không thể xóa banner");
  }
}
