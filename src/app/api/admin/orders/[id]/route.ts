import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { handleAdminApiError } from "@/lib/admin-api";
import { canTransitionOrderStatus } from "@/lib/utils";
import { OrderStatus, PaymentStatus } from "@prisma/client";
import { z } from "zod";

const updateOrderSchema = z.object({
  status: z.nativeEnum(OrderStatus).optional(),
  paymentStatus: z.nativeEnum(PaymentStatus).optional(),
  note: z.string().trim().max(400).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdmin();
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu cập nhật đơn hàng không hợp lệ" }, { status: 400 });
    }

    const order = await prisma.order.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!order) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }

    const { status, paymentStatus, note } = parsed.data;

    if (status && !canTransitionOrderStatus(order.status, status)) {
      return NextResponse.json(
        {
          error: `Không thể chuyển trạng thái đơn hàng từ ${order.status} sang ${status}.`,
        },
        { status: 400 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const nextStatus = status ?? order.status;
      let nextPaymentStatus = paymentStatus ?? order.paymentStatus;

      // Auto-mark COD as PAID when delivered if still UNPAID
      if (
        nextStatus === OrderStatus.DELIVERED &&
        order.paymentMethod === "COD" &&
        !paymentStatus &&
        order.paymentStatus === PaymentStatus.UNPAID
      ) {
        nextPaymentStatus = PaymentStatus.PAID;
      }

      const result = await tx.order.update({
        where: { id: order.id },
        data: {
          status: nextStatus,
          paymentStatus: nextPaymentStatus,
        },
      });

      if (status && status !== order.status) {
        await tx.orderStatusHistory.create({
          data: {
            orderId: order.id,
            fromStatus: order.status,
            toStatus: status,
            note: note || `Admin cập nhật trạng thái sang ${status}`,
            changedById: admin.id,
          },
        });

        // If transitioning to CANCELLED, restore stock
        if (status === OrderStatus.CANCELLED) {
          for (const item of order.items) {
            if (item.variantId) {
              await tx.productVariant.updateMany({
                where: { id: item.variantId },
                data: { stock: { increment: item.quantity } },
              });
            }
            if (item.productId) {
              await tx.product.updateMany({
                where: { id: item.productId, soldCount: { gte: item.quantity } },
                data: { soldCount: { decrement: item.quantity } },
              });
            }
          }
        }
      }

      if (nextPaymentStatus !== order.paymentStatus) {
        await tx.payment.updateMany({
          where: { orderId: order.id },
          data: {
            status: nextPaymentStatus,
            paidAt: nextPaymentStatus === PaymentStatus.PAID ? new Date() : undefined,
          },
        });
      }

      return result;
    });

    return NextResponse.json({ order: updated });
  } catch (error) {
    return handleAdminApiError(error, "Không thể cập nhật đơn hàng");
  }
}
