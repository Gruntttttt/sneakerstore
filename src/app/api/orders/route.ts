import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getGuestCartToken } from "@/lib/auth";
import { checkoutSchema } from "@/lib/validators";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { generateOrderCode, getEffectivePrice } from "@/lib/utils";
import { calculateCouponDiscount } from "@/app/api/coupons/validate/route";
import { OrderStatus, PaymentMethod, PaymentStatus } from "@prisma/client";

function isPaymentMethodEnabled(method: PaymentMethod): boolean {
  if (method === "COD") return true;
  if (method === "VNPAY") return Boolean(process.env.VNPAY_TMN_CODE && process.env.VNPAY_HASH_SECRET);
  if (method === "MOMO") return Boolean(process.env.MOMO_PARTNER_CODE && process.env.MOMO_SECRET_KEY);
  return false;
}

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Vui lòng đăng nhập" }, { status: 401 });
    }

    const orders = await prisma.order.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: {
        items: true,
      },
    });

    return NextResponse.json({ orders });
  } catch (error) {
    console.error("GET /api/orders error:", error);
    return NextResponse.json({ error: "Không thể tải danh sách đơn hàng" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit(`checkout:${ip}`, 10, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Bạn gửi yêu cầu đặt hàng quá nhanh. Vui lòng thử lại sau." },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = checkoutSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Thông tin đặt hàng không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const data = parsed.data;

    // Prevent duplicate order submission via idempotency key
    if (data.idempotencyKey) {
      const existingOrder = await prisma.order.findUnique({
        where: { idempotencyKey: data.idempotencyKey },
        include: { items: true },
      });
      if (existingOrder) {
        return NextResponse.json({ order: existingOrder, deduplicated: true });
      }
    }

    if (!isPaymentMethodEnabled(data.paymentMethod)) {
      return NextResponse.json(
        {
          error: `Phương thức thanh toán ${data.paymentMethod} chưa được kích hoạt cấu hình cổng thanh toán. Vui lòng chọn Thanh toán khi nhận hàng (COD).`,
        },
        { status: 400 }
      );
    }

    const user = await getCurrentUser();
    let cart = null;
    if (user) {
      cart = await prisma.cart.findUnique({
        where: { userId: user.id },
        include: {
          items: {
            include: {
              variant: {
                include: {
                  product: {
                    include: {
                      brand: { select: { name: true } },
                      images: { orderBy: { sortOrder: "asc" }, take: 1 },
                    },
                  },
                },
              },
            },
          },
        },
      });
    } else {
      const guestToken = await getGuestCartToken();
      if (guestToken) {
        cart = await prisma.cart.findUnique({
          where: { guestToken },
          include: {
            items: {
              include: {
                variant: {
                  include: {
                    product: {
                      include: {
                        brand: { select: { name: true } },
                        images: { orderBy: { sortOrder: "asc" }, take: 1 },
                      },
                    },
                  },
                },
              },
            },
          },
        });
      }
    }

    if (!cart || cart.items.length === 0) {
      return NextResponse.json({ error: "Giỏ hàng của bạn đang trống." }, { status: 400 });
    }

    // Load shipping settings
    const shippingSettings = await prisma.storeSetting.findMany({
      where: { key: { in: ["shipping_fee", "free_shipping_threshold"] } },
    });
    const baseShippingFee = Number(
      shippingSettings.find((s) => s.key === "shipping_fee")?.value ?? 30000
    );
    const freeThreshold = Number(
      shippingSettings.find((s) => s.key === "free_shipping_threshold")?.value ?? 1500000
    );

    const createdOrder = await prisma.$transaction(async (tx) => {
      // 1. Validate & atomically decrement stock for each variant to handle race conditions
      const orderItemsData: Array<{
        productId: string;
        variantId: string;
        productName: string;
        brandName: string;
        productImage: string | null;
        sku: string;
        size: string;
        color: string;
        unitPrice: number;
        quantity: number;
        lineTotal: number;
      }> = [];

      let subtotal = 0;

      for (const item of cart.items) {
        const product = item.variant.product;
        if (!item.variant.isActive || !product.isActive || product.deletedAt) {
          throw new Error(`PRODUCT_UNAVAILABLE:${product.name}`);
        }

        // Atomic conditional stock decrement prevents overselling under concurrency
        const updated = await tx.productVariant.updateMany({
          where: {
            id: item.variantId,
            stock: { gte: item.quantity },
          },
          data: {
            stock: { decrement: item.quantity },
          },
        });

        if (updated.count === 0) {
          throw new Error(
            `INSUFFICIENT_STOCK:${product.name} (Size ${item.variant.size} - ${item.variant.color})`
          );
        }

        // Increment soldCount on product
        await tx.product.update({
          where: { id: product.id },
          data: { soldCount: { increment: item.quantity } },
        });

        // Always recalculate price on backend, never trust browser
        const unitPrice = getEffectivePrice(
          product.basePrice,
          product.salePrice,
          item.variant.priceOverride
        );
        const lineTotal = unitPrice * item.quantity;
        subtotal += lineTotal;

        orderItemsData.push({
          productId: product.id,
          variantId: item.variantId,
          productName: product.name,
          brandName: product.brand.name,
          productImage: product.images[0]?.url ?? null,
          sku: item.variant.sku,
          size: item.variant.size,
          color: item.variant.color,
          unitPrice,
          quantity: item.quantity,
          lineTotal,
        });
      }

      // 2. Validate & apply coupon atomically if provided
      let discountAmount = 0;
      let appliedCouponId: string | null = null;
      let appliedCouponCode: string | null = null;

      if (data.couponCode) {
        const normalizedCode = data.couponCode.trim().toUpperCase();
        const coupon = await tx.coupon.findUnique({ where: { code: normalizedCode } });
        const now = new Date();

        if (!coupon || !coupon.isActive || now < coupon.startsAt || now > coupon.expiresAt) {
          throw new Error("INVALID_COUPON:Mã giảm giá không hợp lệ hoặc đã hết hạn.");
        }
        if (subtotal < coupon.minOrderValue) {
          throw new Error(
            `INVALID_COUPON:Đơn hàng tối thiểu ${coupon.minOrderValue.toLocaleString("vi-VN")}₫ để dùng mã ${normalizedCode}.`
          );
        }

        if (coupon.usageLimit !== null) {
          const couponUpdated = await tx.coupon.updateMany({
            where: { id: coupon.id, usedCount: { lt: coupon.usageLimit } },
            data: { usedCount: { increment: 1 } },
          });
          if (couponUpdated.count === 0) {
            throw new Error("INVALID_COUPON:Mã giảm giá đã hết lượt sử dụng.");
          }
        } else {
          await tx.coupon.update({
            where: { id: coupon.id },
            data: { usedCount: { increment: 1 } },
          });
        }

        discountAmount = calculateCouponDiscount(coupon, subtotal);
        appliedCouponId = coupon.id;
        appliedCouponCode = coupon.code;
      }

      const shippingFee = subtotal >= freeThreshold ? 0 : baseShippingFee;
      const totalAmount = Math.max(0, subtotal - discountAmount + shippingFee);
      const orderCode = generateOrderCode();

      // 3. Create Order + Items + History + Payment
      const order = await tx.order.create({
        data: {
          orderCode,
          idempotencyKey: data.idempotencyKey || null,
          userId: user?.id ?? null,
          receiverName: data.receiverName,
          receiverPhone: data.receiverPhone,
          receiverEmail: data.receiverEmail,
          shippingAddress: data.shippingAddress,
          ward: data.ward,
          province: data.province,
          note: data.note || null,
          subtotal,
          discountAmount,
          shippingFee,
          totalAmount,
          couponCode: appliedCouponCode,
          status: OrderStatus.PENDING,
          paymentMethod: data.paymentMethod,
          paymentStatus: PaymentStatus.UNPAID,
          items: { create: orderItemsData },
          statusHistory: {
            create: {
              fromStatus: null,
              toStatus: OrderStatus.PENDING,
              note: "Đơn hàng mới được tạo",
              changedById: user?.id ?? null,
            },
          },
          payments: {
            create: {
              provider: data.paymentMethod,
              amount: totalAmount,
              status: PaymentStatus.UNPAID,
            },
          },
        },
        include: { items: true },
      });

      if (appliedCouponId) {
        await tx.couponUsage.create({
          data: {
            couponId: appliedCouponId,
            userId: user?.id ?? null,
            orderId: order.id,
            discountAmount,
          },
        });
      }

      // 4. Clear cart items
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

      return order;
    });

    return NextResponse.json({ order: createdOrder }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.startsWith("INSUFFICIENT_STOCK:")) {
      return NextResponse.json(
        { error: `Sản phẩm không đủ tồn kho: ${message.replace("INSUFFICIENT_STOCK:", "")}` },
        { status: 409 }
      );
    }
    if (message.startsWith("PRODUCT_UNAVAILABLE:")) {
      return NextResponse.json(
        { error: `Sản phẩm không còn kinh doanh: ${message.replace("PRODUCT_UNAVAILABLE:", "")}` },
        { status: 400 }
      );
    }
    if (message.startsWith("INVALID_COUPON:")) {
      return NextResponse.json(
        { error: message.replace("INVALID_COUPON:", "") },
        { status: 400 }
      );
    }
    console.error("POST /api/orders error:", error);
    return NextResponse.json({ error: "Không thể tạo đơn hàng. Vui lòng thử lại." }, { status: 500 });
  }
}
