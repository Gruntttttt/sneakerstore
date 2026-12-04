import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { Gender, Prisma } from "@prisma/client";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() || "";
    const brand = searchParams.get("brand")?.trim() || "";
    const category = searchParams.get("category")?.trim() || "";
    const gender = searchParams.get("gender")?.trim().toUpperCase() || "";
    const size = searchParams.get("size")?.trim() || "";
    const color = searchParams.get("color")?.trim() || "";
    const inStock = searchParams.get("inStock") === "true";
    const minPrice = Number(searchParams.get("minPrice") || 0);
    const maxPrice = Number(searchParams.get("maxPrice") || 0);
    const sort = searchParams.get("sort") || "newest";
    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const limit = Math.min(48, Math.max(1, Number(searchParams.get("limit") || 12)));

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

    if (brand) {
      where.brand = { slug: brand };
    }

    if (category) {
      where.category = { slug: category };
    }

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

    return NextResponse.json({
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
    return NextResponse.json({ error: "Không thể tải danh sách sản phẩm" }, { status: 500 });
  }
}
