import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createAdmin } from "../lib/create-admin.js";
import { dashboardPeriods, dashboardSeries } from "../lib/dashboard.js";
import { prisma } from "../lib/prisma.js";

it("groups order creation and payment dates independently at the Vietnam midnight boundary", () => {
  const periods = dashboardPeriods(new Date("2026-12-18T18:10:00Z"));
  const orders = [{ createdAt: new Date("2026-12-18T16:59:59Z") }, { createdAt: new Date("2026-12-18T17:00:00Z") }];
  const payments = [{ paidAt: new Date("2026-12-18T17:00:00Z"), amount: 125000 }];
  expect(dashboardSeries(periods.daily, orders, payments).slice(-2)).toEqual([
    { label: "18/12", orders: 1, revenue: 0 }, { label: "19/12", orders: 1, revenue: 125000 },
  ]);
  expect(periods.weekly.slice(-2)[0].end).toBe(periods.weekly.at(-1)?.start);
});

describe.runIf(process.env.ALLOW_STORE_TEST_WRITES === "true")("Phase 02 catalog and admin", () => {
  const app = createApp();
  const guest = request.agent(app);
  const admin = request.agent(app);
  const run = randomUUID();
  const email = `phase02-admin-${run}@qa.invalid`;
  const pass = `Qa9-${run}`;
  const code = `PH02-${run.slice(0, 12).toUpperCase()}`;
  const products: { id: string; slug: string; expected: number; varies: boolean }[] = [];
  let mixedVariant: string;
  let emptyCategory: string | undefined;

  beforeAll(async () => {
    const [brand, category] = await Promise.all([
      prisma.brand.create({ data: { name: run, slug: run } }),
      prisma.category.create({ data: { name: run, slug: run } }),
    ]);
    for (const [index, data] of [
      { expected: 100000, base: 100000, sale: null, variants: [{ stock: 2 }] },
      { expected: 100000, base: 170000, sale: 100000, variants: [{ stock: 2 }] },
      { expected: 175000, base: 200000, sale: 190000, variants: [
        { stock: 2, priceOverride: 175000 }, { stock: 5, priceOverride: 250000 },
        { stock: 0, priceOverride: 50000 }, { stock: 3, priceOverride: 40000, isActive: false },
      ] },
      { expected: 180000, base: 180000, sale: 260000, variants: [{ stock: 0 }] },
      { expected: 230000, base: 230000, sale: null, variants: [{ stock: 1, priceOverride: 0 }] },
      { expected: 300000, base: 300000, sale: null, variants: [{ stock: 1 }] },
    ].entries()) {
      const product = await prisma.product.create({ data: {
        name: `${run} ${index}`, slug: `${run}-${index}`, description: "Phase 02 catalog fixture",
        brandId: brand.id, categoryId: category.id, basePrice: data.base, salePrice: data.sale,
        variants: { create: data.variants.map((variant, id) => ({ ...variant, color: "Trắng", size: String(40 + id), sku: `${run}-${index}-${id}` })) },
      }, include: { variants: true } });
      products.push({ id: product.id, slug: product.slug, expected: data.expected, varies: index === 2 });
      if (index === 2) mixedVariant = product.variants.find((variant) => variant.size === "41")!.id;
    }
    await createAdmin({ name: "Admin Fixture", email, password: pass, confirmPassword: pass });
    await admin.post("/api/auth/login").send({ email, password: pass }).expect(200);
  });

  afterAll(async () => {
    await prisma.coupon.deleteMany({ where: { code } });
    if (emptyCategory) await prisma.category.deleteMany({ where: { id: emptyCategory } });
    await prisma.product.deleteMany({ where: { id: { in: products.map(({ id }) => id) } } });
    await prisma.brand.deleteMany({ where: { slug: run } });
    await prisma.category.deleteMany({ where: { slug: run } });
    await prisma.user.deleteMany({ where: { email } });
  });

  it("uses catalog prices for search, category, both price orders and stable pagination across ties", async () => {
    for (const [sort, direction] of [["price_asc", 1], ["price_desc", -1]] as const) {
      const expected = [...products].sort((a, b) => direction * (a.expected - b.expected) || (a.id < b.id ? -1 : 1));
      const rows = [];
      for (const page of [1, 2, 3]) {
        const result = await guest.get("/api/products").query({ q: run, category: run, limit: 2, sort, page }).expect(200);
        expect(result.body.pagination).toMatchObject({ total: 6, totalPages: 3 });
        rows.push(...result.body.products);
      }
      expect(rows.map((product) => [product.id, product.catalogPrice, product.catalogPriceVaries]))
        .toEqual(expected.map((product) => [product.id, product.expected, product.varies]));
    }
    const filtered = await guest.get("/api/products").query({ q: run, category: run, minPrice: 175000, maxPrice: 180000 }).expect(200);
    expect(filtered.body.products.map((row: { catalogPrice: number }) => row.catalogPrice).sort()).toEqual([175000, 180000]);
    const inStock = await guest.get("/api/products").query({ q: run, inStock: true, minPrice: 175000, maxPrice: 180000 }).expect(200);
    expect(inStock.body.products.map((row: { id: string }) => row.id)).toEqual([products[2].id]);
    const suggestions = await guest.get("/api/products/suggestions").query({ q: products[2].slug.replace(/-2$/, " 2") }).expect(200);
    expect(suggestions.body.suggestions[0]).toMatchObject({ catalogPrice: 175000, catalogPriceVaries: true });
    await guest.post("/api/cart").send({ variantId: mixedVariant }).expect(201);
    const { body: { quote } } = await guest.post("/api/orders/quote").send({}).expect(200);
    expect(quote.subtotal).toBe(250000);
  });

  it("validates editable admin coupons and protects used coupon history", async () => {
    const payload = { code, type: "PERCENTAGE", value: 15, startsAt: "2026-12-18", expiresAt: "2026-12-18" };
    await admin.post("/api/admin/coupons").send({ ...payload, value: 101 }).expect(400);
    await admin.post("/api/admin/coupons").send({ ...payload, startsAt: "2026-02-30" }).expect(400);
    const { body: { coupon } } = await admin.post("/api/admin/coupons").send(payload).expect(201);
    expect(coupon).toMatchObject({ startsAt: "2026-12-17T17:00:00.000Z", expiresAt: "2026-12-18T16:59:59.999Z" });
    await admin.patch(`/api/admin/coupons/${coupon.id}`).send({ value: 22, usageLimit: 2 }).expect(200)
      .expect((res) => expect(res.body.coupon).toMatchObject({ value: 22, usageLimit: 2 }));
    await prisma.coupon.update({ where: { id: coupon.id }, data: { usedCount: 1 } });
    await admin.delete(`/api/admin/coupons/${coupon.id}`).expect(409);
    await admin.patch(`/api/admin/coupons/${coupon.id}`).send({ isActive: false }).expect(200);
  });

  it("supports flat category edits and keeps dashboard counts internally consistent", async () => {
    const { body: { category } } = await admin.post("/api/admin/categories").send({ name: `Category ${run}` }).expect(201);
    emptyCategory = category.id;
    await admin.patch(`/api/admin/categories/${category.id}`).send({ name: " " }).expect(400);
    await admin.patch(`/api/admin/categories/${category.id}`).send({ name: "Fixture đổi tên", sortOrder: 9 }).expect(200)
      .expect((res) => expect(res.body.category).toMatchObject({ name: "Fixture đổi tên", sortOrder: 9, slug: category.slug }));
    await admin.delete(`/api/admin/categories/${category.id}`).expect(200);
    const dashboard = (await admin.get("/api/admin/dashboard").expect(200)).body;
    const sum = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0);
    expect(sum(dashboard.ordersByStatus)).toBe(dashboard.totalOrders);
    expect(sum(dashboard.ordersByPaymentStatus)).toBe(dashboard.totalOrders);
    expect(dashboard.timeZone).toBe("Asia/Ho_Chi_Minh");
  });
});
