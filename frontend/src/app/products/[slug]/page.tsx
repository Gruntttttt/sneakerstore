import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ChevronRight } from "lucide-react";
import { backendFetch } from "@/lib/api";
import type { Gender, ProductCardDTO } from "@/lib/types";
import { ProductDetailClient } from "@/components/storefront/product-detail-client";
import { ProductCard } from "@/components/storefront/product-card";
import { BackendUnavailable } from "@/components/layout/backend-unavailable";

export const dynamic = "force-dynamic";

interface ProductDetailPayload {
  product: {
    id: string;
    name: string;
    slug: string;
    shortDesc: string | null;
    description: string;
    gender: Gender;
    basePrice: number;
    salePrice: number | null;
    soldCount: number;
    ratingAvg: number;
    ratingCount: number;
    seoTitle: string | null;
    seoDescription: string | null;
    brand: { name: string; slug: string };
    category: { name: string; slug: string };
    images: { id: string; url: string; alt: string | null }[];
    variants: {
      id: string;
      sku: string;
      size: string;
      color: string;
      colorHex: string | null;
      stock: number;
      priceOverride: number | null;
    }[];
    reviews: {
      id: string;
      rating: number;
      title: string | null;
      comment: string;
      createdAt: string;
      user: { name: string };
    }[];
  };
  relatedProducts: ProductCardDTO[];
  canReview: boolean;
  returnPolicy: string;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const res = await backendFetch<ProductDetailPayload>(
    `/api/storefront/products/${encodeURIComponent(slug)}`,
    { forwardCookies: false }
  );

  if (!res.ok) {
    return { title: "Sản phẩm" };
  }

  const { product } = res.data;
  return {
    title: product.seoTitle || product.name,
    description:
      product.seoDescription || product.shortDesc || product.description.slice(0, 155),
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
  const res = await backendFetch<ProductDetailPayload>(
    `/api/storefront/products/${encodeURIComponent(slug)}`
  );

  if (!res.ok) {
    if (res.unavailable) return <BackendUnavailable />;
    notFound();
  }

  const { product, relatedProducts, canReview, returnPolicy } = res.data;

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

      <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-1.5 text-xs text-zinc-500">
        <Link href="/" className="hover:text-zinc-900">
          Trang chủ
        </Link>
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
          createdAt: r.createdAt,
          user: { name: r.user.name },
        }))}
        canReview={canReview}
        returnPolicy={returnPolicy}
      />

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
