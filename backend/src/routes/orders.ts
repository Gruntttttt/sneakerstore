import { Router, type Request, type Response } from "express";
import { OrderStatus, PaymentMethod, PaymentStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { getCurrentUser, getGuestCartToken, hashToken, setGuestReceipt } from "../lib/auth.js";
import { checkoutIntentSchema, checkoutQuoteSchema, checkoutSchema } from "../lib/validators.js";
import { checkRateLimit, getClientIp } from "../lib/rate-limit.js";
import { generateOrderCode } from "../lib/utils.js";
import { calculateCheckout, CheckoutError } from "../lib/checkout.js";

const router = Router();

async function checkoutOwner(req: Request) {
  const user = await getCurrentUser(req);
  const guestToken = user ? null : getGuestCartToken(req);
  const identity = user ? `user:${user.id}` : guestToken ? `guest:${guestToken}` : null;
  const cart = user ? { userId: user.id } : guestToken ? { guestToken } : null;
  return { user, identity, cart, scope: identity ? hashToken(`checkout-scope:${identity}`) : null };
}

function findCheckoutIntent(idempotencyKey: string) {
  return prisma.order.findUnique({
    where: { idempotencyKey },
    omit: { checkoutFingerprint: false },
    include: { items: true },
  });
}

async function replayCheckout(res: Response, key: string | null, fingerprint: string, guest: boolean) {
  if (!key) return false;
  const existing = await findCheckoutIntent(key);
  if (!existing) return false;
  const { checkoutFingerprint, ...order } = existing;
  if (checkoutFingerprint && checkoutFingerprint !== fingerprint) {
    res.status(409).json({ code: "INTENT_CONFLICT", error: "Lần đặt hàng này đã được dùng với nội dung khác. Hãy kiểm tra đơn trước khi đặt lại." });
  } else {
    if (guest) setGuestReceipt(res, order.id);
    res.json({ order, deduplicated: true });
  }
  return true;
}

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

router.post("/quote", async (req, res) => {
  const parsed = checkoutQuoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Dữ liệu báo giá không hợp lệ." });
    return;
  }
  try {
    const owner = await checkoutOwner(req);
    const { quote } = await prisma.$transaction(
      (tx) => calculateCheckout(tx, owner.cart, parsed.data.couponCode),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
    );
    res.set("Cache-Control", "private, no-store").json({ quote: { ...quote, intentScope: owner.scope } });
  } catch (error) {
    if (error instanceof CheckoutError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    console.error("POST /api/orders/quote error:", error);
    res.status(500).json({ error: "Không thể tính tổng tiền. Vui lòng thử lại." });
  }
});

router.post("/intent", async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const parsed = checkoutIntentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Mã lần đặt hàng không hợp lệ." });
    return;
  }
  try {
    const owner = await checkoutOwner(req);
    const order = owner.identity ? await prisma.order.findUnique({
      where: { idempotencyKey: hashToken(JSON.stringify([owner.identity, parsed.data.idempotencyKey])) },
      select: { id: true, orderCode: true },
    }) : null;
    if (order && !owner.user) setGuestReceipt(res, order.id);
    res.json({ scope: owner.scope, orderCode: order?.orderCode ?? null });
  } catch (error) {
    console.error("POST /api/orders/intent error:", error);
    res.status(503).json({ error: "Chưa kiểm tra được lần đặt hàng. Vui lòng thử lại." });
  }
});

router.post("/", async (req, res) => {
  let idempotencyKey: string | null = null;
  let fingerprint = "";
  let guest = false;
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

    const owner = await checkoutOwner(req);
    const { user } = owner;
    guest = !user;
    idempotencyKey = data.idempotencyKey && owner.identity
      ? hashToken(JSON.stringify([owner.identity, data.idempotencyKey]))
      : null;
    if (idempotencyKey) {
      fingerprint = hashToken(JSON.stringify([
        data.receiverName, data.receiverPhone, data.receiverEmail.toLowerCase(),
        data.shippingAddress, data.ward, data.province, data.note || "",
        data.paymentMethod, data.couponCode?.toUpperCase() || "", data.quoteId ?? null,
      ]));
      if (await replayCheckout(res, idempotencyKey, fingerprint, guest)) return;
    }

    if (!isPaymentMethodEnabled(data.paymentMethod)) {
      res.status(400).json({
        error: `Phương thức thanh toán ${data.paymentMethod} chưa được kích hoạt cấu hình cổng thanh toán. Vui lòng chọn Thanh toán khi nhận hàng (COD).`,
      });
      return;
    }

    const createdOrder = await prisma.$transaction(async (tx) => {
      const { cart, items, coupon, quote } = await calculateCheckout(tx, owner.cart, data.couponCode);
      if (data.quoteId && data.quoteId !== quote.quoteId) {
        throw new CheckoutError(409, "QUOTE_CHANGED", "Giá, phí vận chuyển hoặc giỏ hàng đã thay đổi. Vui lòng xác nhận lại tổng tiền.");
      }

      // Claim the priced cart snapshot. PostgreSQL rolls back conflicting writes.
      const claimed = await tx.cartItem.deleteMany({
        where: { cartId: cart.id, OR: cart.items.map(({ id, quantity }) => ({ id, quantity })) },
      });
      if (claimed.count !== cart.items.length) {
        throw new CheckoutError(409, "STALE_CART", "Giỏ hàng đã thay đổi. Vui lòng kiểm tra lại.");
      }

      for (const item of items) {
        const updated = await tx.productVariant.updateMany({
          where: { id: item.variantId, isActive: true, stock: { gte: item.quantity } },
          data: { stock: { decrement: item.quantity } },
        });
        if (updated.count === 0) {
          throw new CheckoutError(409, "INSUFFICIENT_STOCK", "Sản phẩm không đủ tồn kho. Hãy kiểm tra lại giỏ hàng.");
        }
        await tx.product.update({
          where: { id: item.productId },
          data: { soldCount: { increment: item.quantity } },
        });
      }

      if (coupon) {
        const updated = await tx.coupon.updateMany({
          where: { id: coupon.id, usedCount: coupon.usageLimit === null ? undefined : { lt: coupon.usageLimit } },
          data: { usedCount: { increment: 1 } },
        });
        if (updated.count === 0) {
          throw new CheckoutError(400, "INVALID_COUPON", "Mã giảm giá đã hết lượt sử dụng.");
        }
      }

      const { subtotal, discountAmount, shippingFee, totalAmount, couponCode } = quote;
      const orderCode = generateOrderCode();

      const order = await tx.order.create({
        data: {
          orderCode,
          idempotencyKey,
          checkoutFingerprint: fingerprint || null,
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
          couponCode,
          status: OrderStatus.PENDING,
          paymentMethod: data.paymentMethod,
          paymentStatus: PaymentStatus.UNPAID,
          items: { create: items },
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

      if (coupon) {
        await tx.couponUsage.create({
          data: {
            couponId: coupon.id,
            userId: user?.id ?? null,
            orderId: order.id,
            discountAmount,
          },
        });
      }

      return order;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

    if (!user) setGuestReceipt(res, createdOrder.id);
    res.status(201).json({ order: createdOrder });
  } catch (error) {
    if (idempotencyKey) {
      try {
        // The competing transaction may have committed while this one was rolled back.
        if (await replayCheckout(res, idempotencyKey, fingerprint, guest)) return;
      } catch (lookupError) {
        console.error("POST /api/orders intent lookup error:", lookupError);
        res.status(503).json({ error: "Chưa xác minh được kết quả đặt hàng. Hãy thử lại cùng lần đặt hàng." });
        return;
      }
    }
    if (error instanceof CheckoutError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      res.status(409).json({ code: "STALE_CART", error: "Giỏ hàng hoặc tồn kho vừa thay đổi. Vui lòng kiểm tra lại." });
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
    if (order.paymentMethod === PaymentMethod.COD && order.paymentStatus === PaymentStatus.PAID) {
      res.status(400).json({ error: "Đơn COD đã thu tiền cần được đối soát trước khi hủy." });
      return;
    }

    const cancelled = await prisma.$transaction(async (tx) => {
      const changed = await tx.order.updateMany({
        where: { id: order.id, status: OrderStatus.PENDING, paymentStatus: order.paymentStatus },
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
