import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { handleAdminApiError } from "@/lib/admin-api";
import { z } from "zod";

const toggleLockSchema = z.object({
  isLocked: z.boolean(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdmin();
    const { id } = await context.params;
    if (id === admin.id) {
      return NextResponse.json({ error: "Không thể tự khóa tài khoản của chính bạn." }, { status: 400 });
    }

    const body = await request.json();
    const parsed = toggleLockSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
    }

    const user = await prisma.user.update({
      where: { id },
      data: { isLocked: parsed.data.isLocked },
      select: { id: true, name: true, email: true, isLocked: true, role: true },
    });

    if (parsed.data.isLocked) {
      await prisma.session.deleteMany({ where: { userId: id } });
    }

    return NextResponse.json({ user });
  } catch (error) {
    return handleAdminApiError(error, "Không thể cập nhật trạng thái tài khoản");
  }
}
