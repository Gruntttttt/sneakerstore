import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { prisma } from "../lib/prisma.js";

describe.runIf(process.env.ALLOW_STORE_TEST_WRITES === "true")("Phase 02 checkout intents and coupons", () => {
  const app = createApp();
  const guest = request.agent(app);
  const outside = request.agent(app);
  const run = randomUUID();
  const mail = `phase02-${run}@qa.invalid`;
  const couponCode = `T16-${run.slice(0, 12).toUpperCase()}`;
  let variantId: string;
  let productId: string;
  let couponId: string;

  beforeAll(async () => {
    const brand = await prisma.brand.create({ data: { name: run, slug: run } });
    const category = await prisma.category.create({ data: { name: run, slug: run } });
    const product = await prisma.product.create({ data: {
      name: run, slug: run, brandId: brand.id, categoryId: category.id,
      description: "Phase 02 fixture only", basePrice: 500000,
      variants: { create: { sku: run, size: "40", color: "Trắng", stock: 6 } },
    }, include: { variants: true } });
    productId = product.id;
    variantId = product.variants[0].id;
    const coupon = await prisma.coupon.create({ data: {
      code: couponCode, type: "PERCENTAGE", value: 20, maxDiscount: 35000,
      minOrderValue: 400000, usageLimit: 1, startsAt: new Date(Date.now() - 60000),
      expiresAt: new Date(Date.now() + 3600000),
    } });
    couponId = coupon.id;
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { receiverEmail: mail } });
    await prisma.coupon.deleteMany({ where: { code: couponCode } });
    await prisma.product.deleteMany({ where: { slug: run } });
    await prisma.brand.deleteMany({ where: { slug: run } });
    await prisma.category.deleteMany({ where: { slug: run } });
  });

  const order = (quoteId: string, key = randomUUID(), coupon?: string) => ({
    receiverName: "Fixture Phase 02", receiverPhone: "0900000000", receiverEmail: mail,
    shippingAddress: "Fixture street", ward: "Ward 1", province: "Hanoi", paymentMethod: "COD",
    idempotencyKey: key, quoteId, couponCode: coupon,
  });
  async function quote(coupon?: string) {
    return (await guest.post("/api/orders/quote").send({ couponCode: coupon }).expect(200)).body.quote;
  }

  it("reconciles concurrent and lost responses to one owner-scoped order, payment, coupon use and stock debit", async () => {
    await guest.post("/api/cart").send({ variantId }).expect(201);
    const snapshot = await quote(couponCode.toLowerCase());
    expect(snapshot.discountAmount).toBe(35000);
    const payload = order(snapshot.quoteId, randomUUID(), couponCode);
    const results = await Promise.all([
      guest.post("/api/orders").send(payload), guest.post("/api/orders").send(payload),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 201]);
    const original = results.find((result) => result.status === 201)!.body.order;
    expect(results[0].body.order.id).toBe(results[1].body.order.id);
    expect(original.checkoutFingerprint).toBeUndefined();
    const replay = await guest.post("/api/orders").send(payload).expect(200);
    expect(replay.body).toMatchObject({ deduplicated: true, order: { id: original.id } });
    await guest.post("/api/orders").send({ ...payload, shippingAddress: "Different fixture street" }).expect(409)
      .expect((res) => expect(res.body.code).toBe("INTENT_CONFLICT"));
    await guest.post("/api/orders/intent").send({ idempotencyKey: payload.idempotencyKey }).expect(200)
      .expect((res) => expect(res.body).toEqual({ scope: snapshot.intentScope, orderCode: original.orderCode }));
    await outside.post("/api/cart").send({ variantId }).expect(201);
    await outside.post("/api/orders/intent").send({ idempotencyKey: payload.idempotencyKey }).expect(200)
      .expect((res) => expect(res.body.orderCode).toBeNull());
    await outside.get("/api/storefront/orders/by-code/" + original.orderCode).expect(404);
    expect(await prisma.order.count({ where: { receiverEmail: mail } })).toBe(1);
    expect(await prisma.payment.count({ where: { orderId: original.id } })).toBe(1);
    expect(await prisma.couponUsage.count({ where: { couponId } })).toBe(1);
    expect((await prisma.coupon.findUniqueOrThrow({ where: { id: couponId } })).usedCount).toBe(1);
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).stock).toBe(5);
  });

  it("validates live coupon eligibility and keeps the Phase 01 reconfirmation on price changes", async () => {
    await guest.post("/api/cart").send({ variantId }).expect(201);
    const loweredCode = couponCode.toLowerCase();
    await guest.post("/api/orders/quote").send({ couponCode: loweredCode }).expect(400);
    await prisma.coupon.update({ where: { id: couponId }, data: { usageLimit: 3, type: "FIXED", value: 600000 } });
    const withCoupon = await quote(loweredCode);
    expect(withCoupon.discountAmount).toBe(500000);
    const payload = order(withCoupon.quoteId, randomUUID(), couponCode);
    await prisma.coupon.update({ where: { id: couponId }, data: { isActive: false } });
    await guest.post("/api/orders").send(payload).expect(400)
      .expect((res) => expect(res.body.code).toBe("INVALID_COUPON"));
    await prisma.coupon.update({ where: { id: couponId }, data: { isActive: true, minOrderValue: 900000 } });
    await guest.post("/api/coupons/validate").send({ code: couponCode, subtotal: 500000 }).expect(400);
    await prisma.coupon.update({ where: { id: couponId }, data: { minOrderValue: 0, expiresAt: new Date(Date.now() - 1000) } });
    await guest.post("/api/orders/quote").send({ couponCode }).expect(400);
    await prisma.coupon.update({ where: { id: couponId }, data: { startsAt: new Date(Date.now() + 60000), expiresAt: new Date(Date.now() + 120000) } });
    await guest.post("/api/coupons/validate").send({ code: couponCode, subtotal: 500000 }).expect(400);

    const before = await quote();
    await prisma.productVariant.update({ where: { id: variantId }, data: { priceOverride: 510000 } });
    await guest.post("/api/orders").send(order(before.quoteId)).expect(409)
      .expect((res) => expect(res.body.code).toBe("QUOTE_CHANGED"));
    const after = await quote();
    expect(after.subtotal).toBe(510000);
    await guest.post("/api/orders").send(order(after.quoteId)).expect(201);
    expect(await prisma.order.count({ where: { receiverEmail: mail, items: { some: { productId } } } })).toBe(2);
    expect(await prisma.couponUsage.count({ where: { couponId } })).toBe(1);
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).stock).toBe(4);
  });
});
