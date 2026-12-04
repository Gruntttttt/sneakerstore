import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { handleAdminApiError } from "@/lib/admin-api";
import { productFormSchema } from "@/lib/validators";
import { slugify } from "@/lib/utils";

export async function GET() {
  try {
    await requireAdmin();
    const products = await prisma.product.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      include: {
        brand: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        images: { orderBy: { sortOrder: "asc" }, take: 1 },
        variants: true,
      },
    });
    return NextResponse.json({ products });
  } catch (error) {
    return handleAdminApiError(error, "Không thể tải danh sách sản phẩm");
  }
}

export async function POST(request: Request) {
  try {
    await requireAdmin();
    const body = await request.json();
    const parsed = productFormSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu sản phẩm không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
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

    return NextResponse.json({ product }, { status: 201 });
  } catch (error) {
    return handleAdminApiError(error, "Không thể tạo sản phẩm mới (kiểm tra trùng SKU/size/màu)");
  }
}
