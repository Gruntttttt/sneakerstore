import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { handleAdminApiError } from "@/lib/admin-api";
import { BannerPosition } from "@prisma/client";
import { z } from "zod";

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

export async function GET() {
  try {
    await requireAdmin();
    const banners = await prisma.banner.findMany({
      orderBy: [{ position: "asc" }, { sortOrder: "asc" }],
    });
    return NextResponse.json({ banners });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireAdmin();
    const body = await request.json();
    const parsed = bannerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu banner không hợp lệ" }, { status: 400 });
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
    return NextResponse.json({ banner }, { status: 201 });
  } catch (error) {
    return handleAdminApiError(error, "Không thể tạo banner");
  }
}
