import { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { getEffectivePrice } from "./utils.js";

export interface CatalogPriceRow {
  productId: string;
  catalogPrice: number;
  catalogPriceVaries: boolean;
}

export async function withCatalogPrices<T extends { id: string; basePrice: number; salePrice: number | null }>(products: T[]) {
  if (!products.length) return [];
  const prices = await prisma.$queryRaw<CatalogPriceRow[]>`
    SELECT * FROM "catalog_product_prices" WHERE "productId" IN (${Prisma.join(products.map((product) => product.id))})
  `;
  const byProduct = new Map(prices.map(({ productId, ...price }) => [productId, price]));
  return products.map((product) => ({
    ...product,
    ...(byProduct.get(product.id) ?? { catalogPrice: getEffectivePrice(product.basePrice, product.salePrice), catalogPriceVaries: false }),
  }));
}
