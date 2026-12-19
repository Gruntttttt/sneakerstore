import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { prisma } from "../lib/prisma.js";

describe.runIf(process.env.ALLOW_STORE_TEST_WRITES === "true")("Phase 03 account and rating consistency", () => {
  const app = createApp();

  async function register(label: string) {
    const client = request.agent(app);
    const email = `phase03-${label}-${randomUUID()}@qa.invalid`;
    const password = `T16!a9-${randomUUID()}`;
    const result = await client.post("/api/auth/register").send({ email, password, confirmPassword: password, name: "T16 Test" }).expect(201);
    return { client, id: result.body.user.id as string, email };
  }

  it("serializes changes to the only default address and reassigns it atomically on deletion", async () => {
    const { client, id } = await register("default");
    const input = { receiverName: "T16 Test", street: "Dia chi Fixture", ward: "Phuong Test", province: "Tinh Test",
      phone: "0900000000", isDefault: true };
    try {
      const responses = await Promise.all([
        client.post("/api/account/addresses").send(input).expect(201),
        client.post("/api/account/addresses").send({ ...input, street: "Dia chi Fixture 2" }).expect(201),
      ]);
      const count = () => prisma.address.count({ where: { userId: id, isDefault: true } });
      expect(await count()).toBe(1);
      await Promise.all(responses.map((response) =>
        client.patch(`/api/account/addresses/${response.body.address.id}`).send({ isDefault: true }).expect(200)));
      expect(await count()).toBe(1);
      const current = await prisma.address.findFirstOrThrow({ where: { userId: id, isDefault: true } });
      await client.delete(`/api/account/addresses/${current.id}`).expect(200);
      expect(await count()).toBe(1);
    } finally {
      await prisma.user.delete({ where: { id } });
    }
  });

  it("keeps catalog rating in sync when two eligible buyers submit reviews together", async () => {
    const first = await register("review-a");
    const second = await register("review-b");
    const buyers = [first, second];
    const slug = `review-${randomUUID()}`;
    const category = await prisma.category.create({ data: { name: slug, slug } });
    const brand = await prisma.brand.create({ data: { name: slug, slug } });
    const product = await prisma.product.create({ data: {
      name: slug, slug, description: "Review fixture", basePrice: 160000, categoryId: category.id, brandId: brand.id,
    } });
    try {
      for (const buyer of buyers) {
        await prisma.order.create({ data: {
          orderCode: randomUUID(), userId: buyer.id, status: "DELIVERED",
          receiverName: "T16 Test", receiverPhone: "0900000000", receiverEmail: buyer.email,
          shippingAddress: "Dia chi Fixture", ward: "Phuong Test", province: "Tinh Test",
          subtotal: 160000, totalAmount: 160000,
          items: { create: { productId: product.id, productName: slug, brandName: slug, sku: slug, size: "42",
            color: "Fixture", unitPrice: 160000, lineTotal: 160000, quantity: 1 } },
        } });
      }
      await Promise.all(buyers.map(({ client }, index) => client.post("/api/reviews")
        .send({ productId: product.id, rating: index === 0 ? 2 : 5, comment: "Synthetic review content" }).expect(201)));
      const result = await prisma.product.findUniqueOrThrow({ where: { id: product.id } });
      expect({ ratingAvg: result.ratingAvg, ratingCount: result.ratingCount }).toEqual({ ratingAvg: 3.5, ratingCount: 2 });
    } finally {
      const userIds = buyers.map((buyer) => buyer.id);
      await prisma.review.deleteMany({ where: { productId: product.id } });
      await prisma.order.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.product.delete({ where: { id: product.id } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.category.delete({ where: { id: category.id } });
      await prisma.brand.delete({ where: { id: brand.id } });
    }
  });
});
