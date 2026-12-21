import { Router, type Response } from "express";
import {
  BannerPosition,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  ReviewStatus,
  UserRole,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { couponSchema, productFormSchema } from "../lib/validators.js";
import { dashboardPeriods, dashboardSeries } from "../lib/dashboard.js";
import { lockProductForReview, updateReviewRating } from "../lib/review-rating.js";
import { couponDate } from "../lib/coupon-rules.js";
import { canTransitionOrderStatus, slugify } from "../lib/utils.js";
import { hashToken } from "../lib/auth.js";
import { isShippingSetting, parseShippingAmount } from "../lib/checkout.js";
import {
  requireAdminMiddleware,
  type AuthenticatedRequest,
} from "../middlewares/auth.js";

const router = Router();
router.use(requireAdminMiddleware);

// ==================== DASHBOARD ====================
router.get("/dashboard", async (_req, res) => {
  try {
    const periods = dashboardPeriods(new Date());
    const paidWhere = {
      status: PaymentStatus.PAID, paidAt: { not: null, lte: periods.through },
      order: { paymentStatus: PaymentStatus.PAID, status: { not: OrderStatus.CANCELLED } },
    } satisfies Prisma.PaymentWhereInput;
    const groupedOrders = prisma.order.groupBy({
      by: ["status", "paymentStatus"],
      orderBy: { status: "asc" },
      _count: { _all: true },
    } satisfies Prisma.OrderGroupByArgs);
    const [totalProducts, totalCustomers, orderGroups, revenue, receipts, placedOrders, topProducts, lowStockVariants]
      = await prisma.$transaction([
        prisma.product.count({ where: { deletedAt: null } }),
        prisma.user.count({ where: { role: UserRole.CUSTOMER } }),
        groupedOrders,
        prisma.payment.aggregate({ where: paidWhere, _sum: { amount: true } }),
        prisma.payment.findMany({
          where: { ...paidWhere, paidAt: { gte: periods.from, lte: periods.through } },
          select: { amount: true, paidAt: true },
        }),
        prisma.order.findMany({ where: { createdAt: { gte: periods.from, lte: periods.through } }, select: { createdAt: true } }),
        prisma.product.findMany({
          where: { deletedAt: null }, orderBy: { soldCount: "desc" }, take: 5,
          include: { brand: { select: { name: true } } },
        }),
        prisma.productVariant.findMany({
          where: { isActive: true, stock: { lte: 4 }, product: { deletedAt: null } },
          orderBy: { stock: "asc" }, take: 8, include: { product: { select: { id: true, name: true } } },
        }),
      ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    const ordersByStatus = Object.fromEntries(Object.values(OrderStatus).map((status) => [status, 0]));
    const ordersByPaymentStatus = Object.fromEntries(Object.values(PaymentStatus).map((status) => [status, 0]));
    let totalOrders = 0;
    for (const group of orderGroups) {
      ordersByStatus[group.status] += group._count._all;
      ordersByPaymentStatus[group.paymentStatus] += group._count._all;
      totalOrders += group._count._all;
    }
    res.json({
      totalRevenue: revenue._sum.amount ?? 0,
      totalOrders, pendingOrders: ordersByStatus.PENDING, totalProducts, totalCustomers,
      ordersByStatus, ordersByPaymentStatus, timeZone: "Asia/Ho_Chi_Minh",
      daily: dashboardSeries(periods.daily, placedOrders, receipts),
      weekly: dashboardSeries(periods.weekly, placedOrders, receipts),
      monthly: dashboardSeries(periods.monthly, placedOrders, receipts),
      topProducts,
      lowStockVariants,
    });
  } catch (error) {
    console.error("GET /api/admin/dashboard error:", error);
    res.status(500).json({ error: "Không thể tải thống kê quản trị" });
  }
});

// ==================== PRODUCTS ====================
router.get("/products", async (_req, res) => {
  try {
    const products = await prisma.product.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      include: {
        brand: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        images: { orderBy: { sortOrder: "asc" }, take: 1 },
        variants: { where: { isActive: true } },
      },
    });
    res.json({ products });
  } catch (error) {
    console.error("GET /api/admin/products error:", error);
    res.status(500).json({ error: "Không thể tải danh sách sản phẩm" });
  }
});

router.post("/products", async (req, res) => {
  try {
    const parsed = productFormSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Dữ liệu sản phẩm không hợp lệ",
        issues: parsed.error.issues,
      });
      return;
    }

    const data = parsed.data;
    const baseSlug = data.slug ? slugify(data.slug) : slugify(data.name);
    const existingSlug = await prisma.product.findUnique({ where: { slug: baseSlug } });
    const finalSlug = existingSlug ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;

    const product = await prisma.product.create({
      data: {
        name: data.name,
        slug: finalSlug,
        shortDesc: data.shortDesc || null,
        description: data.description,
        gender: data.gender,
        basePrice: data.basePrice,
        salePrice: data.salePrice && data.salePrice > 0 ? data.salePrice : null,
        brandId: data.brandId,
        categoryId: data.categoryId,
        isFeatured: data.isFeatured,
        isBestSeller: data.isBestSeller,
        isActive: data.isActive,
        seoTitle: data.seoTitle || `${data.name} | SneakerStore`,
        seoDescription: data.seoDescription || data.shortDesc || data.description.slice(0, 150),
        images: {
          create: data.images.map((img, idx) => ({
            url: img.url,
            alt: img.alt || data.name,
            sortOrder: idx,
            isPrimary: img.isPrimary ?? idx === 0,
          })),
        },
        variants: {
          create: data.variants.map((v) => ({
            sku: v.sku.toUpperCase(),
            size: v.size,
            color: v.color,
            colorHex: v.colorHex || null,
            stock: v.stock,
            priceOverride: v.priceOverride && v.priceOverride > 0 ? v.priceOverride : null,
            isActive: v.isActive,
          })),
        },
      },
      include: { images: true, variants: true },
    });

    res.status(201).json({ product });
  } catch (error) {
    console.error("POST /api/admin/products error:", error);
    res
      .status(500)
      .json({ error: "Không thể tạo sản phẩm mới (kiểm tra trùng SKU/size/màu)" });
  }
});

function inventoryVersion(variants: Prisma.ProductVariantGetPayload<object>[]) {
  return hashToken(JSON.stringify([...variants].sort((left, right) => left.id.localeCompare(right.id))));
}

class AdminUpdateError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const inventoryConflict = "Sản phẩm hoặc tồn kho đã thay đổi. Hãy tải lại trang trước khi lưu.";

router.get("/products/:id", async (req, res) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: {
        images: { orderBy: { sortOrder: "asc" } },
        variants: { orderBy: [{ color: "asc" }, { size: "asc" }] },
      },
    });
    if (!product) {
      res.status(404).json({ error: "Không tìm thấy sản phẩm" });
      return;
    }
    res.json({ product: { ...product, inventoryVersion: inventoryVersion(product.variants) } });
  } catch (error) {
    console.error("GET /api/admin/products/:id error:", error);
    res.status(500).json({ error: "Không thể tải sản phẩm" });
  }
});

router.patch("/products/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const body = req.body as Record<string, unknown>;

    if (Object.keys(body).length === 1 && typeof body.isActive === "boolean") {
      const product = await prisma.product.update({
        where: { id },
        data: { isActive: body.isActive },
      });
      res.json({ product });
      return;
    }

    const parsed = productFormSchema.safeParse(body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ",
      });
      return;
    }

    const data = parsed.data;
    const updated = await prisma.$transaction(async (tx) => {
      const existingVariants = await tx.productVariant.findMany({ where: { productId: id } });
      const submittedIds = data.variants.flatMap((variant) => variant.id ? [variant.id] : []);
      const incomingIds = new Set(submittedIds);
      const existingIds = new Set(existingVariants.map((variant) => variant.id));
      if (incomingIds.size !== submittedIds.length || submittedIds.some((variantId) => !existingIds.has(variantId))) {
        throw new AdminUpdateError(400, "Biến thể bị lặp hoặc không thuộc sản phẩm đang sửa.");
      }
      if (data.inventoryVersion !== inventoryVersion(existingVariants)) {
        throw new AdminUpdateError(409, inventoryConflict);
      }

      await tx.productImage.deleteMany({ where: { productId: id } });
      const removedIds = existingVariants.filter((variant) => variant.isActive && !incomingIds.has(variant.id)).map((variant) => variant.id);
      if (removedIds.length) {
        await tx.productVariant.updateMany({ where: { id: { in: removedIds }, productId: id }, data: { isActive: false } });
      }
      for (const v of data.variants) {
        const variant = {
          sku: v.sku.toUpperCase(),
          size: v.size,
          color: v.color,
          colorHex: v.colorHex || null,
          stock: v.stock,
          priceOverride: v.priceOverride && v.priceOverride > 0 ? v.priceOverride : null,
          isActive: v.isActive,
        };
        if (v.id) {
          await tx.productVariant.update({
            where: { id: v.id, productId: id },
            data: variant,
          });
        } else {
          await tx.productVariant.create({ data: { ...variant, productId: id } });
        }
      }

      return tx.product.update({
        where: { id },
        data: {
          name: data.name,
          shortDesc: data.shortDesc || null,
          description: data.description,
          gender: data.gender,
          basePrice: data.basePrice,
          salePrice: data.salePrice && data.salePrice > 0 ? data.salePrice : null,
          brandId: data.brandId,
          categoryId: data.categoryId,
          isFeatured: data.isFeatured,
          isBestSeller: data.isBestSeller,
          isActive: data.isActive,
          seoTitle: data.seoTitle || `${data.name} | SneakerStore`,
          seoDescription: data.seoDescription || data.shortDesc || data.description.slice(0, 150),
          images: {
            create: data.images.map((img, idx) => ({
              url: img.url,
              alt: img.alt || data.name,
              sortOrder: idx,
              isPrimary: img.isPrimary ?? idx === 0,
            })),
          },
        },
        include: { images: true, variants: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

    res.json({ product: { ...updated, inventoryVersion: inventoryVersion(updated.variants) } });
  } catch (error) {
    if (error instanceof AdminUpdateError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      res.status(409).json({ error: inventoryConflict });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      res.status(409).json({ error: "SKU hoặc tổ hợp kích thước và màu sắc đã tồn tại." });
      return;
    }
    console.error("PATCH /api/admin/products/:id error:", error);
    res.status(500).json({ error: "Không thể cập nhật sản phẩm" });
  }
});

router.delete("/products/:id", async (req, res) => {
  try {
    await prisma.product.update({
      where: { id: req.params.id },
      data: { isActive: false, deletedAt: new Date() },
    });
    res.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/admin/products/:id error:", error);
    res.status(500).json({ error: "Không thể xóa mềm sản phẩm" });
  }
});

// ==================== ORDERS ====================
const updateOrderSchema = z.object({
  status: z.nativeEnum(OrderStatus).optional(),
  paymentStatus: z.nativeEnum(PaymentStatus).optional(),
  confirmCodPayment: z.literal(true).optional(),
  note: z.string().trim().max(400).optional(),
});

router.get("/orders", async (req, res) => {
  try {
    const query = String(req.query.q || "").trim();
    const orders = await prisma.order.findMany({
      where: query
        ? {
            OR: [
              { orderCode: { contains: query, mode: "insensitive" } },
              { receiverName: { contains: query, mode: "insensitive" } },
              { receiverPhone: { contains: query, mode: "insensitive" } },
            ],
          }
        : undefined,
      orderBy: { createdAt: "desc" },
      include: { items: true },
    });
    res.json({ orders });
  } catch (error) {
    console.error("GET /api/admin/orders error:", error);
    res.status(500).json({ error: "Không thể tải danh sách đơn hàng" });
  }
});

router.get("/orders/:id", async (req, res) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: {
        items: true,
        payments: { select: { status: true, amount: true, paidAt: true, provider: true } },
        statusHistory: {
          orderBy: { createdAt: "asc" },
          include: { changedBy: { select: { name: true, role: true } } },
        },
      },
    });
    if (!order) {
      res.status(404).json({ error: "Không tìm thấy đơn hàng" });
      return;
    }
    res.json({ order });
  } catch (error) {
    console.error("GET /api/admin/orders/:id error:", error);
    res.status(500).json({ error: "Không thể tải chi tiết đơn hàng" });
  }
});

router.patch("/orders/:id", async (req: AuthenticatedRequest, res) => {
  try {
    const admin = req.user!;
    const { id } = req.params;
    const parsed = updateOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dữ liệu cập nhật đơn hàng không hợp lệ" });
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

    const { status, paymentStatus, confirmCodPayment, note } = parsed.data;
    if (status && !canTransitionOrderStatus(order.status, status)) {
      res.status(400).json({
        error: `Không thể chuyển trạng thái đơn hàng từ ${order.status} sang ${status}.`,
      });
      return;
    }

    const isCod = order.paymentMethod === PaymentMethod.COD;
    if (confirmCodPayment && (!isCod || order.status !== OrderStatus.DELIVERED || order.paymentStatus !== PaymentStatus.UNPAID || status || paymentStatus)) {
      res.status(400).json({ error: "Chỉ xác nhận thu COD riêng cho đơn đã giao và chưa thu tiền." });
      return;
    }
    if (isCod && paymentStatus && paymentStatus !== order.paymentStatus) {
      res.status(400).json({ error: "Hãy dùng thao tác xác nhận đã thu tiền COD khi đơn đã giao." });
      return;
    }
    if (isCod && status === OrderStatus.CANCELLED && order.paymentStatus === PaymentStatus.PAID) {
      res.status(400).json({ error: "Đơn COD đã thu tiền cần được đối soát trước khi hủy." });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const nextStatus = status ?? order.status;
      const nextPaymentStatus = confirmCodPayment ? PaymentStatus.PAID : paymentStatus ?? order.paymentStatus;

      const changed = await tx.order.updateMany({
        where: { id: order.id, status: order.status, paymentStatus: order.paymentStatus },
        data: { status: nextStatus, paymentStatus: nextPaymentStatus },
      });
      if (changed.count !== 1) return null;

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
        if (confirmCodPayment && await tx.payment.count({ where: { orderId: order.id } }) !== 1) {
          throw new AdminUpdateError(409, "Bản ghi thanh toán COD chưa nhất quán. Hãy kiểm tra đơn hàng.");
        }
        const payments = await tx.payment.updateMany({
          where: confirmCodPayment
            ? { orderId: order.id, provider: PaymentMethod.COD, status: PaymentStatus.UNPAID, paidAt: null, amount: order.totalAmount }
            : { orderId: order.id },
          data: {
            status: nextPaymentStatus,
            paidAt: nextPaymentStatus === PaymentStatus.PAID ? new Date() : undefined,
          },
        });
        if (confirmCodPayment && payments.count !== 1) {
          throw new AdminUpdateError(409, "Bản ghi thanh toán COD chưa nhất quán. Hãy kiểm tra đơn hàng.");
        }
      }

      return tx.order.findUniqueOrThrow({ where: { id: order.id } });
    });

    if (!updated) {
      res.status(409).json({ error: "Đơn hàng đã thay đổi. Vui lòng tải lại." });
      return;
    }
    res.json({ order: updated });
  } catch (error) {
    if (error instanceof AdminUpdateError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    console.error("PATCH /api/admin/orders/:id error:", error);
    res.status(500).json({ error: "Không thể cập nhật đơn hàng" });
  }
});

// ==================== CUSTOMERS ====================
const toggleLockSchema = z.object({ isLocked: z.boolean() });

router.get("/customers", async (req, res) => {
  try {
    const query = String(req.query.q || "").trim();
    const users = await prisma.user.findMany({
      where: query
        ? {
            OR: [
              { name: { contains: query, mode: "insensitive" } },
              { email: { contains: query, mode: "insensitive" } },
              { phone: { contains: query, mode: "insensitive" } },
            ],
          }
        : undefined,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        isLocked: true,
        createdAt: true,
        orders: { select: { totalAmount: true, status: true } },
      },
    });
    res.json({ users });
  } catch (error) {
    console.error("GET /api/admin/customers error:", error);
    res.status(500).json({ error: "Không thể tải danh sách khách hàng" });
  }
});

router.patch("/customers/:id", async (req: AuthenticatedRequest, res) => {
  try {
    const admin = req.user!;
    const { id } = req.params;
    if (id === admin.id) {
      res.status(400).json({ error: "Không thể tự khóa tài khoản của chính bạn." });
      return;
    }

    const parsed = toggleLockSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dữ liệu không hợp lệ" });
      return;
    }

    const user = await prisma.user.update({
      where: { id },
      data: { isLocked: parsed.data.isLocked },
      select: { id: true, name: true, email: true, isLocked: true, role: true },
    });

    if (parsed.data.isLocked) {
      await prisma.session.deleteMany({ where: { userId: id } });
    }

    res.json({ user });
  } catch (error) {
    console.error("PATCH /api/admin/customers/:id error:", error);
    res.status(500).json({ error: "Không thể cập nhật trạng thái tài khoản" });
  }
});

// ==================== CATEGORIES ====================
const categorySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().optional(),
  description: z.string().trim().max(400).optional().or(z.literal("")),
  sortOrder: z.coerce.number().int().default(0),
  isActive: z.boolean().default(true),
});

router.get("/categories", async (_req, res) => {
  try {
    const categories = await prisma.category.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { _count: { select: { products: true } } },
    });
    res.json({ categories });
  } catch (error) {
    console.error("GET /api/admin/categories error:", error);
    res.status(500).json({ error: "Không thể tải danh mục" });
  }
});

router.post("/categories", async (req, res) => {
  try {
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dữ liệu danh mục không hợp lệ" });
      return;
    }
    const slug = parsed.data.slug ? slugify(parsed.data.slug) : slugify(parsed.data.name);
    const category = await prisma.category.create({
      data: {
        name: parsed.data.name,
        slug,
        description: parsed.data.description || null,
        sortOrder: parsed.data.sortOrder,
        isActive: parsed.data.isActive,
      },
    });
    res.status(201).json({ category });
  } catch (error) {
    console.error("POST /api/admin/categories error:", error);
    res.status(500).json({ error: "Không thể tạo danh mục (có thể trùng đường dẫn)" });
  }
});

router.patch("/categories/:id", async (req, res) => {
  try {
    const parsed = categorySchema.pick({ name: true, description: true, isActive: true }).partial().extend({ sortOrder: z.number().int().optional() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Thông tin danh mục không hợp lệ." });
      return;
    }
    const body = parsed.data;
    const category = await prisma.category.update({
      where: { id: req.params.id },
      data: {
        name: typeof body.name === "string" ? body.name.trim() : undefined,
        description: typeof body.description === "string" ? body.description.trim() : undefined,
        isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
        sortOrder: typeof body.sortOrder === "number" ? body.sortOrder : undefined,
      },
    });
    res.json({ category });
  } catch (error) {
    console.error("PATCH /api/admin/categories/:id error:", error);
    res.status(500).json({ error: "Không thể cập nhật danh mục" });
  }
});

router.delete("/categories/:id", async (req, res) => {
  try {
    const count = await prisma.product.count({
      where: { categoryId: req.params.id },
    });
    if (count > 0) {
      res.status(400).json({
        error: `Không thể xóa danh mục đang có ${count} sản phẩm. Hãy ẩn danh mục thay vì xóa.`,
      });
      return;
    }
    await prisma.category.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      res.status(409).json({ error: "Danh mục đang được tham chiếu. Hãy ẩn danh mục thay vì xóa." });
      return;
    }
    console.error("DELETE /api/admin/categories/:id error:", error);
    res.status(500).json({ error: "Không thể xóa danh mục" });
  }
});

// ==================== BRANDS ====================
const brandSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().optional(),
  description: z.string().trim().max(400).optional().or(z.literal("")),
  isActive: z.boolean().default(true),
});

router.get("/brands", async (_req, res) => {
  try {
    const brands = await prisma.brand.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { products: true } } },
    });
    res.json({ brands });
  } catch (error) {
    console.error("GET /api/admin/brands error:", error);
    res.status(500).json({ error: "Không thể tải thương hiệu" });
  }
});

router.post("/brands", async (req, res) => {
  try {
    const parsed = brandSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dữ liệu thương hiệu không hợp lệ" });
      return;
    }
    const slug = parsed.data.slug ? slugify(parsed.data.slug) : slugify(parsed.data.name);
    const brand = await prisma.brand.create({
      data: {
        name: parsed.data.name,
        slug,
        description: parsed.data.description || null,
        isActive: parsed.data.isActive,
      },
    });
    res.status(201).json({ brand });
  } catch (error) {
    console.error("POST /api/admin/brands error:", error);
    res.status(500).json({ error: "Không thể tạo thương hiệu" });
  }
});

router.patch("/brands/:id", async (req, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const brand = await prisma.brand.update({
      where: { id: req.params.id },
      data: {
        name: typeof body.name === "string" ? body.name.trim() : undefined,
        description: typeof body.description === "string" ? body.description.trim() : undefined,
        isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
      },
    });
    res.json({ brand });
  } catch (error) {
    console.error("PATCH /api/admin/brands/:id error:", error);
    res.status(500).json({ error: "Không thể cập nhật thương hiệu" });
  }
});

router.delete("/brands/:id", async (req, res) => {
  try {
    const count = await prisma.product.count({
      where: { brandId: req.params.id, deletedAt: null },
    });
    if (count > 0) {
      res.status(400).json({
        error: `Không thể xóa thương hiệu đang có ${count} sản phẩm.`,
      });
      return;
    }
    await prisma.brand.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/admin/brands/:id error:", error);
    res.status(500).json({ error: "Không thể xóa thương hiệu" });
  }
});

// ==================== COUPONS ====================
router.get("/coupons", async (_req, res) => {
  try {
    const coupons = await prisma.coupon.findMany({ orderBy: { createdAt: "desc" } });
    res.json({ coupons });
  } catch (error) {
    console.error("GET /api/admin/coupons error:", error);
    res.status(500).json({ error: "Không thể tải mã giảm giá" });
  }
});

function adminCouponData(input: unknown) {
  const parsed = couponSchema.safeParse(input);
  if (!parsed.success) throw new AdminUpdateError(400, parsed.error.issues[0]?.message || "Dữ liệu mã giảm giá không hợp lệ.");
  const data = parsed.data;
  const startsAt = couponDate(data.startsAt);
  const expiresAt = couponDate(data.expiresAt, true);
  if (!startsAt || !expiresAt || startsAt >= expiresAt) {
    throw new AdminUpdateError(400, "Ngày kết thúc phải sau ngày bắt đầu và có định dạng hợp lệ.");
  }
  return { ...data, description: data.description || null, maxDiscount: data.maxDiscount || null,
    usageLimit: data.usageLimit ?? null, startsAt, expiresAt };
}

function couponAdminError(res: Response, error: unknown) {
  if (error instanceof AdminUpdateError) {
    res.status(error.status).json({ error: error.message });
  } else if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    res.status(409).json({ error: "Mã giảm giá này đã tồn tại." });
  } else {
    console.error("Admin coupon mutation error:", error);
    res.status(500).json({ error: "Không thể lưu thay đổi mã giảm giá." });
  }
}

router.post("/coupons", async (req, res) => {
  try {
    const coupon = await prisma.coupon.create({ data: adminCouponData(req.body) });
    res.status(201).json({ coupon });
  } catch (error) {
    couponAdminError(res, error);
  }
});

router.patch("/coupons/:id", async (req, res) => {
  try {
    const existing = await prisma.coupon.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AdminUpdateError(404, "Không tìm thấy mã giảm giá.");
    if (Object.keys(req.body ?? {}).length === 1 && typeof req.body.isActive === "boolean") {
      const coupon = await prisma.coupon.update({ where: { id: existing.id }, data: { isActive: req.body.isActive } });
      res.json({ coupon });
      return;
    }
    const data = adminCouponData({
      ...existing, description: existing.description ?? "",
      startsAt: existing.startsAt.toISOString(), expiresAt: existing.expiresAt.toISOString(), ...req.body,
    });
    if (data.code !== existing.code && existing.usedCount > 0) {
      throw new AdminUpdateError(409, "Mã đã được sử dụng. Hãy tắt mã cũ và tạo mã khác nếu cần đổi tên.");
    }
    const changed = await prisma.coupon.updateMany({ where: { id: existing.id, updatedAt: existing.updatedAt }, data });
    if (!changed.count) throw new AdminUpdateError(409, "Mã vừa thay đổi. Vui lòng tải lại.");
    res.json({ coupon: await prisma.coupon.findUnique({ where: { id: existing.id } }) });
  } catch (error) {
    couponAdminError(res, error);
  }
});

router.delete("/coupons/:id", async (req, res) => {
  try {
    const deleted = await prisma.coupon.deleteMany({
      where: { id: req.params.id, usedCount: 0, usages: { none: {} } },
    });
    if (!deleted.count) throw new AdminUpdateError(409, "Mã đã được sử dụng hoặc không còn tồn tại. Hãy tắt mã để giữ lịch sử.");
    res.json({ success: true });
  } catch (error) {
    couponAdminError(res, error);
  }
});
// ==================== REVIEWS ====================
const moderateSchema = z.object({
  status: z.nativeEnum(ReviewStatus),
  moderationNote: z.string().trim().max(400).optional().or(z.literal("")),
});

router.get("/reviews", async (_req, res) => {
  try {
    const reviews = await prisma.review.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        product: { select: { name: true, slug: true } },
        user: { select: { name: true, email: true } },
        moderatedBy: { select: { name: true } },
      },
    });
    res.json({ reviews });
  } catch (error) {
    console.error("GET /api/admin/reviews error:", error);
    res.status(500).json({ error: "Không thể tải danh sách đánh giá" });
  }
});

router.patch("/reviews/:id", async (req: AuthenticatedRequest, res) => {
  try {
    const admin = req.user!;
    const parsed = moderateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dữ liệu kiểm duyệt không hợp lệ" });
      return;
    }

    const review = await prisma.$transaction(async (tx) => {
      const where = { id: req.params.id };
      const current = await tx.review.findUnique({ where, select: { productId: true } });
      if (!current) return null;
      await lockProductForReview(tx, current.productId);
      const moderated = await tx.review.update({
        where,
        data: {
          status: parsed.data.status,
          moderationNote: parsed.data.moderationNote || null,
          moderatedById: admin.id,
          moderatedAt: new Date(),
        },
      });
      await updateReviewRating(tx, current.productId);
      return moderated;
    });
    if (!review) {
      res.status(404).json({ error: "Không tìm thấy đánh giá" });
      return;
    }
    res.json({ review });
  } catch (error) {
    console.error("PATCH /api/admin/reviews/:id error:", error);
    res.status(500).json({ error: "Không thể kiểm duyệt đánh giá" });
  }
});

// ==================== BANNERS ====================
const bannerSchema = z.object({
  title: z.string().trim().min(2).max(160),
  subtitle: z.string().trim().max(300).optional().or(z.literal("")),
  imageUrl: z.string().trim().min(1),
  linkUrl: z.string().trim().max(300).optional().or(z.literal("")),
  ctaText: z.string().trim().max(80).optional().or(z.literal("")),
  position: z.nativeEnum(BannerPosition).default(BannerPosition.HERO),
  sortOrder: z.coerce.number().int().default(0),
  isActive: z.boolean().default(true),
});

router.get("/banners", async (_req, res) => {
  try {
    const banners = await prisma.banner.findMany({
      orderBy: [{ position: "asc" }, { sortOrder: "asc" }],
    });
    res.json({ banners });
  } catch (error) {
    console.error("GET /api/admin/banners error:", error);
    res.status(500).json({ error: "Không thể tải banner" });
  }
});

router.post("/banners", async (req, res) => {
  try {
    const parsed = bannerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dữ liệu banner không hợp lệ" });
      return;
    }
    const banner = await prisma.banner.create({
      data: {
        title: parsed.data.title,
        subtitle: parsed.data.subtitle || null,
        imageUrl: parsed.data.imageUrl,
        linkUrl: parsed.data.linkUrl || null,
        ctaText: parsed.data.ctaText || null,
        position: parsed.data.position,
        sortOrder: parsed.data.sortOrder,
        isActive: parsed.data.isActive,
      },
    });
    res.status(201).json({ banner });
  } catch (error) {
    console.error("POST /api/admin/banners error:", error);
    res.status(500).json({ error: "Không thể tạo banner" });
  }
});

router.patch("/banners/:id", async (req, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const banner = await prisma.banner.update({
      where: { id: req.params.id },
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
    res.json({ banner });
  } catch (error) {
    console.error("PATCH /api/admin/banners/:id error:", error);
    res.status(500).json({ error: "Không thể cập nhật banner" });
  }
});

router.delete("/banners/:id", async (req, res) => {
  try {
    await prisma.banner.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/admin/banners/:id error:", error);
    res.status(500).json({ error: "Không thể xóa banner" });
  }
});

// ==================== SETTINGS ====================
const settingsSchema = z.object({
  settings: z.array(
    z.object({
      key: z.string().min(1),
      value: z.string(),
      group: z.string().default("general"),
    }).refine(({ key, value }) => !isShippingSetting(key) || parseShippingAmount(value) !== undefined, {
      message: "Phí vận chuyển và ngưỡng miễn phí phải là số nguyên VND không âm, tối đa 2.147.483.647.",
      path: ["value"],
    })
  ),
});

router.get("/settings", async (_req, res) => {
  try {
    const settings = await prisma.storeSetting.findMany({ orderBy: { key: "asc" } });
    const map = Object.fromEntries(settings.map((s) => [s.key, s.value]));
    res.json({ settings: map });
  } catch (error) {
    console.error("GET /api/admin/settings error:", error);
    res.status(500).json({ error: "Không thể tải cài đặt cửa hàng" });
  }
});

router.put("/settings", async (req, res) => {
  try {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Dữ liệu cài đặt không hợp lệ" });
      return;
    }

    await prisma.$transaction(
      parsed.data.settings.map((s) =>
        prisma.storeSetting.upsert({
          where: { key: s.key },
          update: { value: s.value, group: s.group },
          create: { key: s.key, value: s.value, group: s.group },
        })
      )
    );

    res.json({ success: true });
  } catch (error) {
    console.error("PUT /api/admin/settings error:", error);
    res.status(500).json({ error: "Không thể lưu cài đặt cửa hàng" });
  }
});

export default router;
