import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { prisma } from "../lib/prisma.js";
import { createAdmin } from "../lib/create-admin.js";

describe.runIf(process.env.ALLOW_STORE_TEST_WRITES === "true")("Phase 01 commerce", () => {
  const run = randomUUID();
  const app = createApp();
  const admin = request.agent(app);
  const buyer = request.agent(app);
  const secondBuyer = request.agent(app);
  const productIds: string[] = [];
  const customerIds: string[] = [];
  const adminEmail = `phase01-admin-${run}@qa.invalid`;
  const buyerEmail = `phase01-customer-${run}@qa.invalid`;
  const password = `Qa9-${run}`;
  let previousSettings: { key: string; value: string; group: string }[] = [];
  let categoryId: string;
  let brandId: string;
  let couponCode: string;

  const orderPayload = () => ({
    receiverName: "Phase 01 Fixture", receiverPhone: "0900000000", receiverEmail: buyerEmail,
    shippingAddress: "Fixture street", ward: "Ward 1", province: "Hanoi", paymentMethod: "COD",
    idempotencyKey: randomUUID(),
  });
  const productData = (price = 100000, stock = 5) => ({
    name: `Phase 01 ${randomUUID()}`, description: "Phase 01 fixture product", gender: "UNISEX",
    brandId, categoryId, basePrice: price, images: [{ url: "/images/shoes/sneaker-01.jpg" }],
    variants: [{ sku: randomUUID(), size: "40", color: "Blue", stock }],
  });
  async function addProduct(price?: number, stock?: number) {
    const data = productData(price, stock);
    const { body: { product } } = await admin.post("/api/admin/products").send(data).expect(201);
    productIds.push(product.id);
    const variant = product.variants[0] as { id: string; stock: number; sku: string; size: string; color: string };
    return { id: product.id as string, variant, data };
  }
  async function setShipping(fee: string, threshold: string) {
    return admin.put("/api/admin/settings").send({ settings: [
      { key: "shipping_fee", value: fee, group: "shipping" },
      { key: "free_shipping_threshold", value: threshold, group: "shipping" },
    ] });
  }
  const getStock = (id: string) => prisma.productVariant.findUniqueOrThrow({ where: { id }, select: { stock: true } });
  const editSnapshot = async (id: string) => (await admin.get(`/api/admin/products/${id}`).expect(200)).body.product;

  beforeAll(async () => {
    const [category, brand] = await Promise.all([
      prisma.category.create({ data: { name: run, slug: run } }),
      prisma.brand.create({ data: { name: run, slug: run } }),
    ]);
    categoryId = category.id;
    brandId = brand.id;
    previousSettings = await prisma.storeSetting.findMany({ where: { key: { in: ["shipping_fee", "free_shipping_threshold"] } } });
    const coupon = await prisma.coupon.create({ data: {
      code: ("T16-" + run.slice(0, 12)).toUpperCase(), type: "FIXED", value: 25000,
      usageLimit: 2, startsAt: new Date(Date.now() - 60000), expiresAt: new Date(Date.now() + 600000),
    } });
    couponCode = coupon.code;
    await createAdmin({ name: "Phase 01 Admin", email: adminEmail, password, confirmPassword: password });
    await admin.post("/api/auth/login").send({ email: adminEmail, password }).expect(200);
    for (const [client, email] of [[buyer, buyerEmail], [secondBuyer, `phase01-second-${run}@qa.invalid`]] as const) {
      const { body: { user } } = await client.post("/api/auth/register")
        .send({ name: "Phase 01 Fixture", email, password, confirmPassword: password }).expect(201);
      customerIds.push(user.id);
    }
  });

  afterAll(async () => {
    if (previousSettings.length) await admin.put("/api/admin/settings").send({ settings: previousSettings }).expect(200);
    await prisma.order.deleteMany({ where: { userId: { in: customerIds } } });
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: customerIds } }, { email: adminEmail }] } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.category.deleteMany({ where: { id: categoryId ?? "no-fixture" } });
    await prisma.brand.deleteMany({ where: { id: brandId ?? "no-fixture" } });
    if (couponCode) await prisma.coupon.delete({ where: { code: couponCode } });
  });

  it("W01 shows hidden, sold-out, short-stock and valid lines and only purchases the reviewed remainder", async () => {
    const [hidden, soldOut, short, valid] = await Promise.all([addProduct(), addProduct(), addProduct(), addProduct()]);
    for (const product of [hidden, soldOut, short, valid]) {
      await buyer.post("/api/cart").send({ variantId: product.variant.id, quantity: product === short ? 2 : 1 }).expect(201);
    }
    await admin.patch(`/api/admin/products/${hidden.id}`).send({ isActive: false }).expect(200);
    await prisma.productVariant.update({ where: { id: soldOut.variant.id }, data: { stock: 0 } });
    await prisma.productVariant.update({ where: { id: short.variant.id }, data: { stock: 1 } });
    const { body: { items, subtotal } } = await buyer.get("/api/cart").expect(200);
    expect(Object.fromEntries(items.map((i: { variantId: string; availability: string }) => [i.variantId, i.availability]))).toEqual({
      [hidden.variant.id]: "UNAVAILABLE", [soldOut.variant.id]: "OUT_OF_STOCK",
      [short.variant.id]: "INSUFFICIENT_STOCK", [valid.variant.id]: "AVAILABLE",
    });
    expect(subtotal).toBe(100000);
    await buyer.post("/api/orders").send(orderPayload()).expect((res) => {
      expect(["PRODUCT_UNAVAILABLE", "INSUFFICIENT_STOCK"]).toContain(res.body.code);
    });
    expect((await getStock(valid.variant.id)).stock).toBe(5);
    const row = (id: string) => items.find((item: { variantId: string }) => item.variantId === id).id;
    await secondBuyer.delete(`/api/cart/${row(hidden.variant.id)}`).expect(404);
    await buyer.patch(`/api/cart/${row(hidden.variant.id)}`).send({ quantity: 1 }).expect(409);
    await buyer.delete(`/api/cart/${row(hidden.variant.id)}`).expect(200);
    await buyer.delete(`/api/cart/${row(soldOut.variant.id)}`).expect(200);
    await buyer.patch(`/api/cart/${row(short.variant.id)}`).send({ quantity: 1 }).expect(200);
    const { body: { quote } } = await buyer.post("/api/orders/quote").send({}).expect(200);
    const { body: { order } } = await buyer.post("/api/orders").send({ ...orderPayload(), quoteId: quote.quoteId }).expect(201);
    expect(order.items.map((i: { variantId: string }) => i.variantId)).toEqual(expect.arrayContaining([short.variant.id, valid.variant.id]));
    expect(order.items).toHaveLength(2);
    expect(order.totalAmount).toBe(quote.totalAmount);
    expect(await getStock(hidden.variant.id)).toEqual({ stock: 5 });
    expect(await getStock(soldOut.variant.id)).toEqual({ stock: 0 });
    expect(await getStock(short.variant.id)).toEqual({ stock: 0 });
    expect((await buyer.get("/api/cart").expect(200)).body).toEqual({ items: [], subtotal: 0, totalItems: 0 });
  });

  it("W02 validates shipping settings and uses subtotal before discount at and above the threshold", async () => {
    const product = await addProduct();
    for (const value of ["-1", "2.5", "Infinity", "", "2147483648"]) {
      expect((await setShipping(value, "100000")).status).toBe(400);
    }
    expect((await setShipping("47000", "-1")).status).toBe(400);
    await buyer.post("/api/cart").send({ variantId: product.variant.id }).expect(201);
    for (const [threshold, shippingFee] of [["100001", 47000], ["100000", 0], ["99999", 0]] as const) {
      expect((await setShipping("47000", threshold)).status).toBe(200);
      const { body: { quote } } = await buyer.post("/api/orders/quote").send({ couponCode }).expect(200);
      expect(quote).toMatchObject({ subtotal: 100000, shippingFee, discountAmount: 25000, totalAmount: 75000 + shippingFee });
    }
    expect((await prisma.coupon.findUniqueOrThrow({ where: { code: couponCode } })).usedCount).toBe(0);
    const line = (await buyer.get("/api/cart").expect(200)).body.items[0];
    await buyer.delete(`/api/cart/${line.id}`).expect(200);
  });

  it("W02 rejects stale fee and variant price, then keeps confirmed order and receipt totals identical", async () => {
    const product = await addProduct();
    const path = "/api/orders/quote";
    await buyer.post("/api/cart").send({ variantId: product.variant.id }).expect(201);
    const quote = async () => (await buyer.post(path).send({ couponCode }).expect(200)).body.quote;
    const original = await quote();
    expect((await setShipping("47000", "9000000")).status).toBe(200);
    const payload = { ...orderPayload(), couponCode };
    expect((await buyer.post("/api/orders").send({ ...payload, quoteId: original.quoteId }).expect(409)).body.code).toBe("QUOTE_CHANGED");
    const next = await quote();
    await prisma.productVariant.update({ where: { id: product.variant.id }, data: { priceOverride: 125000 } });
    expect((await buyer.post("/api/orders").send({ ...payload, quoteId: next.quoteId }).expect(409)).body.code).toBe("QUOTE_CHANGED");
    expect(await getStock(product.variant.id)).toEqual({ stock: 5 });
    expect((await prisma.coupon.findUniqueOrThrow({ where: { code: couponCode } })).usedCount).toBe(0);
    const confirmed = await quote();
    const totals = { subtotal: 125000, discountAmount: 25000, shippingFee: 47000, totalAmount: 147000 };
    expect(confirmed).toMatchObject(totals);
    const { body: { order } } = await buyer.post("/api/orders").send({ ...payload, quoteId: confirmed.quoteId, totalAmount: 1 }).expect(201);
    expect(order).toMatchObject(totals);
    expect((await buyer.get(`/api/storefront/orders/by-code/${order.orderCode}`).expect(200)).body.order).toMatchObject(totals);
    expect((await prisma.coupon.findUniqueOrThrow({ where: { code: couponCode } })).usedCount).toBe(1);
  });

  it("W03 only counts confirmed COD receipts and records explicit collection exactly once", async () => {
    const product = await addProduct();
    await buyer.post("/api/cart").send({ variantId: product.variant.id }).expect(201);
    const { body: { order } } = await buyer.post("/api/orders").send(orderPayload()).expect(201);
    const path = `/api/admin/orders/${order.id}`;
    await buyer.patch(path).send({ confirmCodPayment: true }).expect(403);
    await admin.patch(path).send({ confirmCodPayment: true }).expect(400);
    for (const status of ["CONFIRMED", "PREPARING", "SHIPPING", "DELIVERED"]) {
      await admin.patch(path).send({ status }).expect(200);
    }
    const dashboard = async () => (await admin.get("/api/admin/dashboard").expect(200)).body.totalRevenue;
    const before = await dashboard();
    const fromDatabase = await prisma.payment.aggregate({ _sum: { amount: true }, where: {
      status: "PAID", paidAt: { not: null }, order: { paymentStatus: "PAID", status: { not: "CANCELLED" } },
    } });
    expect(before).toBe(fromDatabase._sum.amount ?? 0);
    const delivered = (await admin.get(path).expect(200)).body.order;
    expect(delivered).toMatchObject({ status: "DELIVERED", paymentStatus: "UNPAID", payments: [{ status: "UNPAID", paidAt: null }] });
    await admin.patch(path).send({ paymentStatus: "PAID" }).expect(400);
    const results = await Promise.all([admin.patch(path).send({ confirmCodPayment: true }), admin.patch(path).send({ confirmCodPayment: true })]);
    expect(results.filter((response) => response.status === 200)).toHaveLength(1);
    await admin.patch(path).send({ paymentStatus: "REFUNDED" }).expect(400);
    const paid = (await admin.get(path).expect(200)).body.order;
    expect(paid).toMatchObject({ paymentStatus: "PAID", payments: [{ status: "PAID", amount: order.totalAmount, paidAt: expect.any(String) }] });
    expect(await dashboard()).toBe(before + order.totalAmount);
  });

  it("W03 rolls back a COD confirmation when the payment amount does not reconcile", async () => {
    const product = await addProduct();
    await buyer.post("/api/cart").send({ variantId: product.variant.id }).expect(201);
    const { body: { order } } = await buyer.post("/api/orders").send(orderPayload()).expect(201);
    const path = `/api/admin/orders/${order.id}`;
    for (const status of ["CONFIRMED", "PREPARING", "SHIPPING", "DELIVERED"]) {
      await admin.patch(path).send({ status }).expect(200);
    }
    await prisma.payment.updateMany({ where: { orderId: order.id }, data: { amount: 1 } });
    await admin.patch(path).send({ confirmCodPayment: true }).expect(409);
    expect((await admin.get(path).expect(200)).body.order).toMatchObject({ paymentStatus: "UNPAID", payments: [{ status: "UNPAID", paidAt: null }] });

    await prisma.payment.updateMany({ where: { orderId: order.id }, data: { amount: order.totalAmount } });
    await prisma.payment.create({ data: { orderId: order.id, provider: "COD", amount: order.totalAmount, status: "UNPAID" } });
    await admin.patch(path).send({ confirmCodPayment: true }).expect(409);
    const duplicate = (await admin.get(path).expect(200)).body.order;
    expect(duplicate.paymentStatus).toBe("UNPAID");
    expect(duplicate.payments).toHaveLength(2);
    expect(duplicate.payments.every((payment: { status: string; paidAt: string | null }) => payment.status === "UNPAID" && !payment.paidAt)).toBe(true);
  });

  it("W04 rejects foreign variants, duplicate identity and negative stock without partial writes", async () => {
    const first = await addProduct();
    const second = await addProduct();
    const path = `/api/admin/products/${first.id}`;
    const original = await editSnapshot(first.id);
    const payload = { ...first.data, name: "Must not be written", images: [{ url: "/not-written.jpg" }], inventoryVersion: original.inventoryVersion };
    await admin.patch(path).send({ ...payload, variants: [second.variant] }).expect(400);
    await admin.patch(path).send({ ...payload, variants: [{ ...first.variant, sku: second.variant.sku }] }).expect(409);
    await admin.patch(path).send({ ...payload, variants: [{ ...first.variant, stock: -1 }] }).expect(400);
    await expect(prisma.productVariant.update({ where: { id: first.variant.id }, data: { stock: -1 } })).rejects.toThrow();
    expect(await editSnapshot(first.id)).toEqual(original);
    expect(await getStock(second.variant.id)).toEqual({ stock: 5 });
  });

  it("W04 rejects stale inventory after checkout and cancellation, and permits a fresh edit", async () => {
    const product = await addProduct();
    const path = `/api/admin/products/${product.id}`;
    const before = await editSnapshot(product.id);
    await buyer.post("/api/cart").send({ variantId: product.variant.id }).expect(201);
    const { body: { order } } = await buyer.post("/api/orders").send(orderPayload()).expect(201);
    await admin.patch(path).send({ ...product.data, variants: before.variants, inventoryVersion: before.inventoryVersion }).expect(409);
    expect(await getStock(product.variant.id)).toEqual({ stock: 4 });
    const during = await editSnapshot(product.id);
    const cancelPath = `/api/orders/${order.id}/cancel`;
    const results = await Promise.all([buyer.post(cancelPath), admin.patch(`/api/admin/orders/${order.id}`).send({ status: "CANCELLED" })]);
    expect(results.filter((response) => response.status === 200)).toHaveLength(1);
    expect(await getStock(product.variant.id)).toEqual({ stock: 5 });
    await admin.patch(path).send({ ...product.data, variants: during.variants, inventoryVersion: during.inventoryVersion }).expect(409);
    const fresh = await editSnapshot(product.id);
    await admin.patch(path).send({ ...product.data, variants: [{ ...fresh.variants[0], stock: 8 }], inventoryVersion: fresh.inventoryVersion }).expect(200);
    expect(await getStock(product.variant.id)).toEqual({ stock: 8 });
    expect(await prisma.orderItem.count({ where: { orderId: order.id, variantId: product.variant.id } })).toBe(1);
  });

  it("W04 cannot sell the last unit to two buyers", async () => {
    const product = await addProduct(100000, 1);
    for (const client of [buyer, secondBuyer]) {
      await client.post("/api/cart").send({ variantId: product.variant.id }).expect(201);
    }
    const results = await Promise.all([buyer, secondBuyer].map((client) => client.post("/api/orders").send(orderPayload())));
    expect(results.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await getStock(product.variant.id)).toEqual({ stock: 0 });
    expect(await prisma.orderItem.count({ where: { variantId: product.variant.id } })).toBe(1);
  });
});
