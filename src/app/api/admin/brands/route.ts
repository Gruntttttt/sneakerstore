import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { handleAdminApiError } from "@/lib/admin-api";
import { slugify } from "@/lib/utils";
import { z } from "zod";

const brandSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().optional(),
  description: z.string().trim().max(400).optional().or(z.literal("")),
  isActive: z.boolean().default(true),
});

export async function GET() {
  try {
    await requireAdmin();
    const brands = await prisma.brand.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { products: true } } },
    });
    return NextResponse.json({ brands });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireAdmin();
    const body = await request.json();
    const parsed = brandSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu thương hiệu không hợp lệ" }, { status: 400 });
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
    return NextResponse.json({ brand }, { status: 201 });
  } catch (error) {
    return handleAdminApiError(error, "Không thể tạo thương hiệu");
  }
}
