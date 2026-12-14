import { Router } from "express";
import { OrderStatus, PaymentMethod, PaymentStatus } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { getCurrentUser, getGuestCartToken, hashToken, setGuestReceipt } from "../lib/auth.js";
import { checkoutSchema } from "../lib/validators.js";
import { checkRateLimit, getClientIp } from "../lib/rate-limit.js";
import { calculateCouponDiscount, generateOrderCode, getEffectivePrice } from "../lib/utils.js";

const router = Router();

function isPaymentMethodEnabled(method: PaymentMethod): boolean {
  if (method === "COD") return true;
  if (method === "VNPAY") return Boolean(process.env.VNPAY_TMN_CODE && process.env.VNPAY_HASH_SECRET);
  if (method === "MOMO") return Boolean(process.env.MOMO_PARTNER_CODE && process.env.MOMO_SECRET_KEY);
  return false;
}

router.get("/", async (req, res) => {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Vui lòng đăng nhập" });
      return;
    }

    const orders = await prisma.order.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: { items: true },
    });

    res.json({ orders });
  } catch (error) {
    console.error("GET /api/orders error:", error);
    res.status(500).json({ error: "Không thể tải danh sách đơn hàng" });
  }
});

router.post("/", async (req, res) => {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`checkout:${ip}`, 10, 60_000);
    if (!rl.allowed) {
      res.status(429).json({
        error: "Bạn gửi yêu cầu đặt hàng quá nhanh. Vui lòng thử lại sau.",
      });
      return;
    }

    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Thông tin đặt hàng không hợp lệ",
        issues: parsed.error.issues,
      });
      return;
    }

    const data = parsed.data;

    const user = await getCurrentUser(req);
    const guestToken = user ? null : getGuestCartToken(req);
    const owner = user ? `user:${user.id}` : guestToken ? `guest:${guestToken}` : null;
    const idempotencyKey = data.idempotencyKey && owner
      ? hashToken(JSON.stringify([owner, data.idempotencyKey]))
      : null;
    if (idempotencyKey) {
      const existingOrder = await prisma.order.findUnique({
        where: { idempotencyKey },
        include: { items: true },
      });
      if (existingOrder) {
        if (!user) setGuestReceipt(res, existingOrder.id);
        res.json({ order: existingOrder, deduplicated: true });
        return;
      }
    }

    if (!isPaymentMethodEnabled(data.paymentMethod)) {
      res.status(400).json({
        error: `Phương thức thanh toán ${data.paymentMethod} chưa được kích hoạt cấu hình cổng thanh toán. Vui lòng chọn Thanh toán khi nhận hàng (COD).`,
      });
      return;
    }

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
      res.status(400).json({ error: "Giỏ hàng của bạn đang trống." });
      return;
    }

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
      // Claim only the exact cart snapshot. A failed checkout rolls this back.
      const claimed = await tx.cartItem.deleteMany({
        where: {
          cartId: cart.id,
          OR: cart.items.map(({ id, quantity }) => ({ id, quantity })),
        },
      });
      if (claimed.count !== cart.items.length) throw new Error("STALE_CART");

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

        await tx.product.update({
          where: { id: product.id },
          data: { soldCount: { increment: item.quantity } },
        });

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

      const order = await tx.order.create({
        data: {
          orderCode,
          idempotencyKey,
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

      return order;
    });

    if (!user) setGuestReceipt(res, createdOrder.id);
    res.status(201).json({ order: createdOrder });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "STALE_CART") {
      res.status(409).json({ error: "Giỏ hàng đã thay đổi. Vui lòng tải lại." });
      return;
    }
    if (message.startsWith("INSUFFICIENT_STOCK:")) {
      res.status(409).json({
        error: `Sản phẩm không đủ tồn kho: ${message.replace("INSUFFICIENT_STOCK:", "")}`,
      });
      return;
    }
    if (message.startsWith("PRODUCT_UNAVAILABLE:")) {
      res.status(400).json({
        error: `Sản phẩm không còn kinh doanh: ${message.replace("PRODUCT_UNAVAILABLE:", "")}`,
      });
      return;
    }
    if (message.startsWith("INVALID_COUPON:")) {
      res.status(400).json({ error: message.replace("INVALID_COUPON:", "") });
      return;
    }
    console.error("POST /api/orders error:", error);
    res.status(500).json({ error: "Không thể tạo đơn hàng. Vui lòng thử lại." });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const user = await getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Vui lòng đăng nhập" });
      return;
    }

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        items: true,
        statusHistory: {
          orderBy: { createdAt: "asc" },
          include: { changedBy: { select: { name: true, role: true } } },
        },
        payments: true,
      },
    });

    if (!order) {
      res.status(404).json({ error: "Không tìm thấy đơn hàng" });
      return;
    }

    if (user.role !== "ADMIN" && order.userId !== user.id) {
      res.status(403).json({ error: "Bạn không có quyền xem đơn hàng này" });
      return;
    }

    res.json({ order });
  } catch (error) {
    console.error("GET /api/orders/:id error:", error);
    res.status(500).json({ error: "Lỗi tải đơn hàng" });
  }
});

router.post("/:id/cancel", async (req, res) => {
  try {
    const { id } = req.params;
    const user = await getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Vui lòng đăng nhập" });
      return;
    }

    const order = await prisma.order.findUnique({
      where: { id },
      include: { items: true },
    });

    if (!order) {
      res.status(404).json({ error: "Không tìm thấy đơn hàng" });
      return;
    }

    if (user.role !== "ADMIN" && order.userId !== user.id) {
      res.status(403).json({ error: "Bạn không có quyền hủy đơn hàng này" });
      return;
    }

    if (order.status !== OrderStatus.PENDING) {
      res.status(400).json({
        error: "Chỉ có thể hủy đơn hàng ở trạng thái Chờ xác nhận.",
      });
      return;
    }

    const cancelled = await prisma.$transaction(async (tx) => {
      const changed = await tx.order.updateMany({
        where: { id: order.id, status: OrderStatus.PENDING },
        data: { status: OrderStatus.CANCELLED },
      });
      if (changed.count !== 1) return false;

      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: OrderStatus.PENDING,
          toStatus: OrderStatus.CANCELLED,
          note: "Khách hàng tự hủy đơn",
          changedById: user.id,
        },
      });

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
      return true;
    });

    if (!cancelled) {
      res.status(409).json({ error: "Trạng thái đơn hàng đã thay đổi." });
      return;
    }
    res.json({ success: true });
  } catch (error) {
    console.error("POST /api/orders/:id/cancel error:", error);
    res.status(500).json({ error: "Không thể hủy đơn hàng" });
  }
});

export default router;
