import { Router } from "express";
import type { Gender, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";

const router = Router();

router.get("/suggestions", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim();
    if (q.length < 1) {
      res.json({ suggestions: [] });
      return;
    }

    const products = await prisma.product.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { brand: { name: { contains: q, mode: "insensitive" } } },
        ],
      },
      take: 6,
      orderBy: { soldCount: "desc" },
      select: {
        id: true,
        name: true,
        slug: true,
        basePrice: true,
        salePrice: true,
        brand: { select: { name: true } },
        images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } },
      },
    });

    res.json({ suggestions: products });
  } catch (error) {
    console.error("GET /api/products/suggestions error:", error);
    res.json({ suggestions: [] });
  }
});

router.get("/", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim();
    const brand = String(req.query.brand || "").trim();
    const category = String(req.query.category || "").trim();
    const gender = String(req.query.gender || "").trim().toUpperCase();
    const size = String(req.query.size || "").trim();
    const color = String(req.query.color || "").trim();
    const inStock = req.query.inStock === "true";
    const minPrice = Number(req.query.minPrice || 0);
    const maxPrice = Number(req.query.maxPrice || 0);
    const sort = String(req.query.sort || "newest");
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(48, Math.max(1, Number(req.query.limit || 12)));

    const where: Prisma.ProductWhereInput = {
      isActive: true,
      deletedAt: null,
    };

    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { shortDesc: { contains: q, mode: "insensitive" } },
        { brand: { name: { contains: q, mode: "insensitive" } } },
        { category: { name: { contains: q, mode: "insensitive" } } },
      ];
    }

    if (brand) where.brand = { slug: brand };
    if (category) where.category = { slug: category };
    if (gender && ["MEN", "WOMEN", "UNISEX"].includes(gender)) {
      where.gender = gender as Gender;
    }

    const variantFilter: Prisma.ProductVariantWhereInput = { isActive: true };
    let hasVariantFilter = false;
    if (size) {
      variantFilter.size = size;
      hasVariantFilter = true;
    }
    if (color) {
      variantFilter.color = { contains: color, mode: "insensitive" };
      hasVariantFilter = true;
    }
    if (inStock) {
      variantFilter.stock = { gt: 0 };
      hasVariantFilter = true;
    }
    if (hasVariantFilter) {
      where.variants = { some: variantFilter };
    }

    if (minPrice > 0 || maxPrice > 0) {
      const priceRange: Prisma.IntFilter = {};
      if (minPrice > 0) priceRange.gte = minPrice;
      if (maxPrice > 0) priceRange.lte = maxPrice;
      where.AND = [
        {
          OR: [
            { salePrice: priceRange },
            { AND: [{ salePrice: null }, { basePrice: priceRange }] },
          ],
        },
      ];
    }

    let orderBy: Prisma.ProductOrderByWithRelationInput = { createdAt: "desc" };
    switch (sort) {
      case "price_asc":
        orderBy = { basePrice: "asc" };
        break;
      case "price_desc":
        orderBy = { basePrice: "desc" };
        break;
      case "best_selling":
        orderBy = { soldCount: "desc" };
        break;
      case "name_asc":
        orderBy = { name: "asc" };
        break;
      default:
        orderBy = { createdAt: "desc" };
    }

    const [total, products] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: {
          brand: { select: { id: true, name: true, slug: true } },
          category: { select: { id: true, name: true, slug: true } },
          images: { orderBy: { sortOrder: "asc" }, take: 2 },
          variants: {
            where: { isActive: true },
            select: { id: true, size: true, color: true, colorHex: true, stock: true },
          },
        },
      }),
    ]);

    res.json({
      products,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("GET /api/products error:", error);
    res.status(500).json({ error: "Không thể tải danh sách sản phẩm" });
  }
});

export default router;
