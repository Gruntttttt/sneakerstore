import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { handleAdminApiError } from "@/lib/admin-api";
import { productFormSchema } from "@/lib/validators";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await context.params;
    const product = await prisma.product.findUnique({
      where: { id },
      include: {
        images: { orderBy: { sortOrder: "asc" } },
        variants: { orderBy: [{ color: "asc" }, { size: "asc" }] },
      },
    });
    if (!product) {
      return NextResponse.json({ error: "Không tìm thấy sản phẩm" }, { status: 404 });
    }
    return NextResponse.json({ product });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await context.params;
    const body = await request.json();

    // Quick toggle active status
    if (Object.keys(body).length === 1 && typeof body.isActive === "boolean") {
      const product = await prisma.product.update({
        where: { id },
        data: { isActive: body.isActive },
      });
      return NextResponse.json({ product });
    }

    const parsed = productFormSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.productImage.deleteMany({ where: { productId: id } });

      // Update existing variants or create new ones; deactivate removed ones to preserve order integrity
      const existingVariants = await tx.productVariant.findMany({ where: { productId: id } });
      const incomingIds = new Set(data.variants.map((v) => v.id).filter(Boolean));

      for (const oldVar of existingVariants) {
        if (!incomingIds.has(oldVar.id)) {
          await tx.productVariant.update({
            where: { id: oldVar.id },
            data: { isActive: false, stock: 0 },
          });
        }
      }

      for (const v of data.variants) {
        if (v.id) {
          await tx.productVariant.update({
            where: { id: v.id },
            data: {
              sku: v.sku.toUpperCase(),
              size: v.size,
              color: v.color,
              colorHex: v.colorHex || null,
              stock: v.stock,
              priceOverride: v.priceOverride && v.priceOverride > 0 ? v.priceOverride : null,
              isActive: v.isActive,
            },
          });
        } else {
          await tx.productVariant.upsert({
            where: { productId_size_color: { productId: id, size: v.size, color: v.color } },
            update: {
              sku: v.sku.toUpperCase(),
              colorHex: v.colorHex || null,
              stock: v.stock,
              priceOverride: v.priceOverride && v.priceOverride > 0 ? v.priceOverride : null,
              isActive: v.isActive,
            },
            create: {
              productId: id,
              sku: v.sku.toUpperCase(),
              size: v.size,
              color: v.color,
              colorHex: v.colorHex || null,
              stock: v.stock,
              priceOverride: v.priceOverride && v.priceOverride > 0 ? v.priceOverride : null,
              isActive: v.isActive,
            },
          });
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
    });

    return NextResponse.json({ product: updated });
  } catch (error) {
    return handleAdminApiError(error, "Không thể cập nhật sản phẩm");
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await context.params;
    // Soft delete preserves order history
    await prisma.product.update({
      where: { id },
      data: { isActive: false, deletedAt: new Date() },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleAdminApiError(error, "Không thể xóa mềm sản phẩm");
  }
}
