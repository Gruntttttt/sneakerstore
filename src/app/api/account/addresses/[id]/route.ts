import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { addressSchema } from "@/lib/validators";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Vui lòng đăng nhập" }, { status: 401 });
    }

    const existing = await prisma.address.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Không tìm thấy địa chỉ" }, { status: 404 });
    }

    const body = await request.json();

    // Shortcut to set default
    if (Object.keys(body).length === 1 && body.isDefault === true) {
      const updated = await prisma.$transaction(async (tx) => {
        await tx.address.updateMany({
          where: { userId: user.id },
          data: { isDefault: false },
        });
        return tx.address.update({
          where: { id },
          data: { isDefault: true },
        });
      });
      return NextResponse.json({ address: updated });
    }

    const parsed = addressSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" },
        { status: 400 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (parsed.data.isDefault) {
        await tx.address.updateMany({
          where: { userId: user.id },
          data: { isDefault: false },
        });
      }
      return tx.address.update({
        where: { id },
        data: {
          receiverName: parsed.data.receiverName,
          phone: parsed.data.phone,
          street: parsed.data.street,
          ward: parsed.data.ward,
          province: parsed.data.province,
          isDefault: parsed.data.isDefault ?? existing.isDefault,
        },
      });
    });

    return NextResponse.json({ address: updated });
  } catch (error) {
    console.error("PATCH /api/account/addresses/[id] error:", error);
    return NextResponse.json({ error: "Không thể cập nhật địa chỉ" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Vui lòng đăng nhập" }, { status: 401 });
    }

    const existing = await prisma.address.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Không tìm thấy địa chỉ" }, { status: 404 });
    }

    await prisma.address.delete({ where: { id } });

    if (existing.isDefault) {
      const nextDefault = await prisma.address.findFirst({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
      });
      if (nextDefault) {
        await prisma.address.update({
          where: { id: nextDefault.id },
          data: { isDefault: true },
        });
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/account/addresses/[id] error:", error);
    return NextResponse.json({ error: "Không thể xóa địa chỉ" }, { status: 500 });
  }
}
