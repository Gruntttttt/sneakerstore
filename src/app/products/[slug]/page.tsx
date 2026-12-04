import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ChevronRight } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { ProductDetailClient } from "@/components/storefront/product-detail-client";
import { ProductCard } from "@/components/storefront/product-card";
import { OrderStatus, ReviewStatus } from "@prisma/client";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const product = await prisma.product.findUnique({
    where: { slug },
    include: { images: { orderBy: { sortOrder: "asc" }, take: 1 } },
  });

  if (!product || product.deletedAt) {
    return { title: "Sản phẩm không tồn tại" };
  }

  return {
    title: product.seoTitle || product.name,
    description: product.seoDescription || product.shortDesc || product.description.slice(0, 155),
    openGraph: {
      title: product.seoTitle || product.name,
      description: product.seoDescription || product.shortDesc || undefined,
      images: product.images[0]?.url ? [product.images[0].url] : undefined,
    },
  };
}

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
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
    getCurrentUser(),
    prisma.storeSetting.findUnique({ where: { key: "return_policy" } }),
  ]);

  if (!product || !product.isActive || product.deletedAt) {
    notFound();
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

  // Structured data JSON-LD for SEO
  const totalStock = product.variants.reduce((sum, v) => sum + v.stock, 0);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.shortDesc || product.description,
    brand: { "@type": "Brand", name: product.brand.name },
    image: product.images.map((i) => i.url),
    offers: {
      "@type": "Offer",
      priceCurrency: "VND",
      price: product.salePrice ?? product.basePrice,
      availability:
        totalStock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    },
    ...(product.ratingCount > 0 && {
      aggregateRating: {
        "@type": "AggregateRating",
        ratingValue: product.ratingAvg,
        reviewCount: product.ratingCount,
      },
    }),
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* Breadcrumbs */}
      <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-1.5 text-xs text-zinc-500">
        <Link href="/" className="hover:text-zinc-900">Trang chủ</Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <Link href={`/categories/${product.category.slug}`} className="hover:text-zinc-900">
          {product.category.name}
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="truncate font-semibold text-zinc-900">{product.name}</span>
      </nav>

      <ProductDetailClient
        product={product}
        reviews={product.reviews.map((r) => ({
          id: r.id,
          rating: r.rating,
          title: r.title,
          comment: r.comment,
          createdAt: r.createdAt.toISOString(),
          user: { name: r.user.name },
        }))}
        canReview={canReview}
        returnPolicy={
          returnPolicySetting?.value ||
          "Đổi size miễn phí trong 14 ngày nếu sản phẩm còn nguyên tem hộp."
        }
      />

      {/* Related Products */}
      {relatedProducts.length > 0 && (
        <section className="mt-16">
          <h2 className="text-2xl font-extrabold text-zinc-950">Sản phẩm liên quan</h2>
          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {relatedProducts.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
