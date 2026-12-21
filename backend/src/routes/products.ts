import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { type CatalogPriceRow, withCatalogPrices } from "../lib/catalog-prices.js";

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
      orderBy: [{ soldCount: "desc" }, { id: "asc" }],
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

    res.json({ suggestions: await withCatalogPrices(products) });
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
    const minPrice = Math.max(0, Number(req.query.minPrice) || 0);
    const maxPrice = Math.max(0, Number(req.query.maxPrice) || 0);
    const page = Math.min(1000000, Math.max(1, Math.trunc(Number(req.query.page) || 1)));
    const limit = Math.min(48, Math.max(1, Math.trunc(Number(req.query.limit) || 12)));
    const sort = String(req.query.sort || "newest");
    const sortBy = new Map([
      ["price_asc", Prisma.sql`"catalogPrice" ASC`],
      ["price_desc", Prisma.sql`"catalogPrice" DESC`],
      ["best_selling", Prisma.sql`"soldCount" DESC`],
      ["name_asc", Prisma.sql`name ASC`],
    ]).get(sort) ?? Prisma.sql`"createdAt" DESC`;

    const conditions = [Prisma.sql`p."isActive" AND p."deletedAt" IS NULL`];
    if (q) {
      const pattern = `%${q}%`;
      conditions.push(Prisma.sql`(p.name ILIKE ${pattern} OR p."shortDesc" ILIKE ${pattern} OR b.name ILIKE ${pattern} OR c.name ILIKE ${pattern})`);
    }
    if (brand) conditions.push(Prisma.sql`b.slug = ${brand}`);
    if (category) conditions.push(Prisma.sql`c.slug = ${category}`);
    if (["MEN", "WOMEN", "UNISEX"].includes(gender)) conditions.push(Prisma.sql`p.gender::text = ${gender}`);
    if (size || color || inStock) {
      const variants = [Prisma.sql`v."productId" = p.id AND v."isActive"`];
      if (size) variants.push(Prisma.sql`v.size = ${size}`);
      if (color) variants.push(Prisma.sql`v.color ILIKE ${`%${color}%`}`);
      if (inStock) variants.push(Prisma.sql`v.stock > 0`);
      conditions.push(Prisma.sql`EXISTS (SELECT 1 FROM "product_variants" v WHERE ${Prisma.join(variants, " AND ")})`);
    }
    if (minPrice > 0) conditions.push(Prisma.sql`pr."catalogPrice" >= ${minPrice}`);
    if (maxPrice > 0) conditions.push(Prisma.sql`pr."catalogPrice" <= ${maxPrice}`);

    const { total, products } = await prisma.$transaction(async (tx) => {
      const [result] = await tx.$queryRaw<{ total: number; rows: CatalogPriceRow[] | null }[]>`
        WITH candidates AS MATERIALIZED (
          SELECT pr.*, p."createdAt", p."soldCount", p.name FROM "products" p
          JOIN "brands" b ON b.id = p."brandId"
          JOIN "categories" c ON c.id = p."categoryId"
          JOIN "catalog_product_prices" pr ON pr."productId" = p.id
          WHERE ${Prisma.join(conditions, " AND ")}
        ), ranked AS (
          SELECT "productId", "catalogPrice", "catalogPriceVaries",
                 row_number() OVER (ORDER BY ${sortBy}, "productId") AS rank
          FROM candidates ORDER BY rank OFFSET ${(page - 1) * limit} LIMIT ${limit}
        )
        SELECT count(*)::integer AS total, (SELECT json_agg(ranked ORDER BY rank) FROM ranked) AS rows
        FROM candidates
      `;
      const rows = result.rows ?? [];
      const products = await tx.product.findMany({
        where: { id: { in: rows.map((row) => row.productId) } },
        include: {
          brand: { select: { id: true, name: true, slug: true } },
          category: { select: { id: true, name: true, slug: true } },
          images: { orderBy: { sortOrder: "asc" }, take: 2 },
          variants: {
            where: { isActive: true },
            select: { id: true, size: true, color: true, colorHex: true, stock: true },
          },
        },
      });
      const byId = new Map(products.map((product) => [product.id, product]));
      return { total: result.total, products: rows.map(({ productId, catalogPrice, catalogPriceVaries }) => ({
        ...byId.get(productId)!, catalogPrice, catalogPriceVaries,
      })) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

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
