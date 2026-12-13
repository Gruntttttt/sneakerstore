import type { MetadataRoute } from "next";
import { backendFetch } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

  const staticRoutes = [
    "",
    "/products",
    "/about",
    "/contact",
    "/shipping-policy",
    "/return-policy",
    "/privacy-policy",
  ].map((route) => ({
    url: `${baseUrl}${route}`,
    lastModified: new Date(),
    changeFrequency: "weekly" as const,
    priority: route === "" ? 1 : 0.7,
  }));

  const res = await backendFetch<{
    products: { slug: string; updatedAt: string }[];
    categories: { slug: string; updatedAt: string }[];
  }>("/api/storefront/sitemap", { forwardCookies: false });

  if (!res.ok) {
    return staticRoutes;
  }

  const categoryRoutes = res.data.categories.map((c) => ({
    url: `${baseUrl}/categories/${c.slug}`,
    lastModified: new Date(c.updatedAt),
    changeFrequency: "weekly" as const,
    priority: 0.8,
  }));

  const productRoutes = res.data.products.map((p) => ({
    url: `${baseUrl}/products/${p.slug}`,
    lastModified: new Date(p.updatedAt),
    changeFrequency: "daily" as const,
    priority: 0.9,
  }));

  return [...staticRoutes, ...categoryRoutes, ...productRoutes];
}
