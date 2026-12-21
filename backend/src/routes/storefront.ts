import { Router } from "express";
import { BannerPosition, OrderStatus, ReviewStatus } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { withCatalogPrices } from "../lib/catalog-prices.js";
import { getCurrentUser, hasGuestReceipt } from "../lib/auth.js";

const router = Router();

const PUBLIC_SETTING_KEYS = new Set([
  "about_story",
  "store_email",
  "store_phone",
  "store_address",
  "privacy_policy",
  "return_policy",
  "shipping_policy",
  "shipping_fee",
  "free_shipping_threshold",
]);

router.get("/home", async (_req, res) => {
  try {
    const [
      heroBanners,
      promoBanners,
      collectionBanners,
      bestSellers,
      newArrivals,
      brands,
      aboutSetting,
    ] = await Promise.all([
      prisma.banner.findMany({
        where: { position: BannerPosition.HERO, isActive: true },
        orderBy: { sortOrder: "asc" },
      }),
      prisma.banner.findMany({
        where: { position: BannerPosition.PROMO, isActive: true },
        orderBy: { sortOrder: "asc" },
        take: 1,
      }),
      prisma.banner.findMany({
        where: { position: BannerPosition.COLLECTION, isActive: true },
        orderBy: { sortOrder: "asc" },
        take: 3,
      }),
      prisma.product.findMany({
        where: { isActive: true, deletedAt: null, isBestSeller: true },
        orderBy: { soldCount: "desc" },
        take: 8,
        include: {
          brand: { select: { name: true, slug: true } },
          images: { orderBy: { sortOrder: "asc" }, take: 1 },
          variants: { where: { isActive: true }, select: { stock: true } },
        },
      }),
      prisma.product.findMany({
        where: { isActive: true, deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 8,
        include: {
          brand: { select: { name: true, slug: true } },
          images: { orderBy: { sortOrder: "asc" }, take: 1 },
          variants: { where: { isActive: true }, select: { stock: true } },
        },
      }),
      prisma.brand.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
      }),
      prisma.storeSetting.findUnique({ where: { key: "about_story" } }),
    ]);

    res.json({
      heroBanners,
      promo: promoBanners[0] ?? null,
      collectionBanners,
      bestSellers: await withCatalogPrices(bestSellers),
      newArrivals: await withCatalogPrices(newArrivals),
      brands,
      aboutStory: aboutSetting?.value ?? null,
    });
  } catch (error) {
    console.error("GET /api/storefront/home error:", error);
    res.status(500).json({ error: "Không thể tải dữ liệu trang chủ" });
  }
});

router.get("/filters", async (_req, res) => {
  try {
    const [brands, categories, variantMeta] = await Promise.all([
      prisma.brand.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, slug: true },
      }),
      prisma.category.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        select: { id: true, name: true, slug: true },
      }),
      prisma.productVariant.findMany({
        where: { isActive: true },
        select: { size: true, color: true },
      }),
    ]);

    const sizes = Array.from(new Set(variantMeta.map((v) => v.size))).sort(
      (a, b) => Number(a) - Number(b)
    );
    const colors = Array.from(new Set(variantMeta.map((v) => v.color))).sort();

    res.json({ brands, categories, sizes, colors });
  } catch (error) {
    console.error("GET /api/storefront/filters error:", error);
    res.status(500).json({ error: "Không thể tải bộ lọc sản phẩm" });
  }
});

router.get("/categories/:slug", async (req, res) => {
  try {
    const { slug } = req.params;
    const [category, brands, categories, variantMeta] = await Promise.all([
      prisma.category.findUnique({ where: { slug } }),
      prisma.brand.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, slug: true },
      }),
      prisma.category.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        select: { id: true, name: true, slug: true },
      }),
      prisma.productVariant.findMany({
        where: { isActive: true },
        select: { size: true, color: true },
      }),
    ]);

    if (!category || !category.isActive) {
      res.status(404).json({ error: "Danh mục không tồn tại" });
      return;
    }

    const sizes = Array.from(new Set(variantMeta.map((v) => v.size))).sort(
      (a, b) => Number(a) - Number(b)
    );
    const colors = Array.from(new Set(variantMeta.map((v) => v.color))).sort();

    res.json({ category, brands, categories, sizes, colors });
  } catch (error) {
    console.error("GET /api/storefront/categories/:slug error:", error);
    res.status(500).json({ error: "Không thể tải danh mục" });
  }
});

router.get("/products/:slug", async (req, res) => {
  try {
    const { slug } = req.params;
    const [product, user, returnPolicySetting] = await Promise.all([
      prisma.product.findUnique({
        where: { slug },
        include: {
          brand: { select: { name: true, slug: true } },
          category: { select: { name: true, slug: true } },
          images: { orderBy: { sortOrder: "asc" } },
          variants: {
            where: { isActive: true },
            orderBy: [{ color: "asc" }, { size: "asc" }],
          },
          reviews: {
            where: { status: ReviewStatus.PUBLISHED },
            orderBy: { createdAt: "desc" },
            include: { user: { select: { name: true } } },
          },
        },
      }),
      getCurrentUser(req),
      prisma.storeSetting.findUnique({ where: { key: "return_policy" } }),
    ]);

    if (!product || !product.isActive || product.deletedAt) {
      res.status(404).json({ error: "Sản phẩm không tồn tại" });
      return;
    }

    let canReview = false;
    if (user) {
      const delivered = await prisma.order.findFirst({
        where: {
          userId: user.id,
          status: OrderStatus.DELIVERED,
          items: { some: { productId: product.id } },
        },
        select: { id: true },
      });
      canReview = Boolean(delivered);
    }

    const relatedProducts = await prisma.product.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        id: { not: product.id },
        OR: [{ categoryId: product.categoryId }, { brandId: product.brandId }],
      },
      take: 4,
      orderBy: { soldCount: "desc" },
      include: {
        brand: { select: { name: true, slug: true } },
        images: { orderBy: { sortOrder: "asc" }, take: 1 },
        variants: { where: { isActive: true }, select: { stock: true } },
      },
    });

    res.json({
      product,
      relatedProducts: await withCatalogPrices(relatedProducts),
      canReview,
      returnPolicy:
        returnPolicySetting?.value ||
        "Đổi size miễn phí trong 14 ngày nếu sản phẩm còn nguyên tem hộp.",
    });
  } catch (error) {
    console.error("GET /api/storefront/products/:slug error:", error);
    res.status(500).json({ error: "Không thể tải chi tiết sản phẩm" });
  }
});

router.get("/settings", async (req, res) => {
  try {
    const rawKeys = String(req.query.keys || "")
      .split(",")
      .map((k) => k.trim())
      .filter((k) => PUBLIC_SETTING_KEYS.has(k));

    const keysToFetch = rawKeys.length > 0 ? rawKeys : Array.from(PUBLIC_SETTING_KEYS);
    const rows = await prisma.storeSetting.findMany({
      where: { key: { in: keysToFetch } },
    });
    const settings = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    res.json({ settings });
  } catch (error) {
    console.error("GET /api/storefront/settings error:", error);
    res.status(500).json({ error: "Không thể tải cài đặt cửa hàng" });
  }
});

router.get("/sitemap", async (_req, res) => {
  try {
    const [products, categories] = await Promise.all([
      prisma.product.findMany({
        where: { isActive: true, deletedAt: null },
        select: { slug: true, updatedAt: true },
      }),
      prisma.category.findMany({
        where: { isActive: true },
        select: { slug: true, updatedAt: true },
      }),
    ]);
    res.json({ products, categories });
  } catch (error) {
    console.error("GET /api/storefront/sitemap error:", error);
    res.status(500).json({ error: "Không thể tải dữ liệu sitemap" });
  }
});

router.get("/orders/by-code/:code", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "private, no-store");
    const order = await prisma.order.findUnique({
      where: { orderCode: req.params.code },
      select: {
        id: true,
        orderCode: true,
        userId: true,
        receiverName: true,
        receiverPhone: true,
        shippingAddress: true,
        ward: true,
        province: true,
        paymentMethod: true,
        status: true,
        subtotal: true,
        shippingFee: true,
        discountAmount: true,
        totalAmount: true,
        items: true,
      },
    });
    const user = await getCurrentUser(req);
    if (!order || (order.userId ? order.userId !== user?.id : !hasGuestReceipt(req, order.id))) {
      res.status(404).json({ order: null });
      return;
    }
    res.json({ order });
  } catch (error) {
    console.error("GET /api/storefront/orders/by-code/:code error:", error);
    res.status(500).json({ error: "Không thể tra cứu đơn hàng" });
  }
});

export default router;
