import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { createAdmin } from "../lib/create-admin.js";
import { prisma } from "../lib/prisma.js";

const run = randomUUID();
const credentials = (role: string) => ({
  name: "QA " + role,
  email: `${role}-${run}@qa.invalid`,
  password: "Qa9-" + randomUUID(),
});
const customer = credentials("customer");
const owner = credentials("owner");

// This suite writes temporary fixtures. Enable only for an isolated test database.
describe.runIf(process.env.ALLOW_STORE_TEST_WRITES === "true")("Store release", () => {
  const app = createApp();
  const admin = request.agent(app);
  const buyer = request.agent(app);
  let customerId: string;
  let uploadDir: string;

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), "sneaker-qa-"));
    vi.stubEnv("UPLOAD_DIR", uploadDir);
    vi.stubEnv("COOKIE_SECURE", "false");
    await createAdmin({ ...owner, confirmPassword: owner.password });
    await admin.post("/api/auth/login").send(owner).expect(200);
    const registered = await buyer.post("/api/auth/register")
      .send({ ...customer, confirmPassword: customer.password }).expect(201);
    customerId = registered.body.user.id;
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    if (uploadDir) await rm(uploadDir, { recursive: true, force: true });
    if (customerId) await prisma.order.deleteMany({ where: { userId: customerId } });
    await prisma.user.deleteMany({ where: { email: { in: [customer.email, owner.email] } } });
    await prisma.product.deleteMany({ where: { name: run } });
    await prisma.brand.deleteMany({ where: { name: run } });
    await prisma.category.deleteMany({ where: { name: run } });
  });

  it("keeps existing users unchanged and enforces admin permissions", async () => {
    const original = await prisma.user.findUniqueOrThrow({ where: { email: customer.email } });
    await expect(createAdmin({ ...customer, password: owner.password, confirmPassword: owner.password }))
      .rejects.toMatchObject({ code: "P2002" });
    expect(await prisma.user.findUnique({ where: { email: customer.email } })).toEqual(original);
    await request(app).post("/api/upload").expect(401);
    await buyer.post("/api/upload").expect(403);
    await buyer.get("/api/admin/dashboard").expect(403);
  });

  it("rejects unsupported and broken uploads without writing a file", async () => {
    const before = await readdir(uploadDir);
    for (const [name, bytes] of [
      ["vector.svg", Buffer.from("<svg/>")],
      ["invalid.jpg", Buffer.from([255, 216, 255, 1])],
      ["large.png", Buffer.alloc(5 * 1024 * 1024 + 1)],
    ] as const) {
      await admin.post("/api/upload").attach("file", bytes, name).expect(400);
    }
    expect(await readdir(uploadDir)).toEqual(before);
  });

  it("publishes a new product and restores stock exactly once on simultaneous cancellation", { timeout: 30000 }, async () => {
    const { body: { category } } = await admin.post("/api/admin/categories").send({ name: run }).expect(201);
    const { body: { brand } } = await admin.post("/api/admin/brands").send({ name: run }).expect(201);
    const images = [];
    for (const format of ["png", "jpeg", "webp"] as const) {
      const bytes = await sharp({ create: { width: 3, height: 3, channels: 3, background: "blue" } })
        .toFormat(format).toBuffer();
      const { body } = await admin.post("/api/upload").attach("file", bytes, "shoe." + format).expect(201);
      expect(body.url).toMatch(/^\/uploads\//);
      await request(createApp()).get(body.url).expect(200);
      images.push({ url: body.url });
    }
    const { body: { product } } = await admin.post("/api/admin/products").send({
      name: run, description: "QA shoe variant", gender: "UNISEX", basePrice: 300000,
      categoryId: category.id, brandId: brand.id, images,
      variants: [{ sku: run, color: "Blue", size: "40", stock: 5 }],
    }).expect(201);
    const found = await buyer.get("/api/products").query({ q: run }).expect(200);
    expect(found.body.products[0].id).toBe(product.id);
    const variantId = product.variants[0].id;
    const stock = async () => (await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).stock;
    await buyer.post("/api/cart").send({ variantId, quantity: 6 }).expect(400);
    await buyer.post("/api/cart").send({ variantId, quantity: 2 }).expect(201);
    const payload = {
      receiverName: customer.name, receiverPhone: "0900000000", receiverEmail: customer.email,
      shippingAddress: "QA Store", ward: "Ward 1", province: "Hanoi", paymentMethod: "COD",
      idempotencyKey: randomUUID(),
    };
    const sendOrder = () => buyer.post("/api/orders").send(payload);
    const attempts = await Promise.all([sendOrder(), sendOrder()]);
    expect(attempts.filter(r => r.status === 201)).toHaveLength(1);
    const { order } = (await sendOrder().expect(200)).body;
    const receipt = "/api/storefront/orders/by-code/" + order.orderCode;
    await buyer.get(receipt).expect(200);
    await request(app).get(receipt).expect(404);
    await admin.get(receipt).expect(404);
    expect(order.subtotal).toBe(600000);
    expect(await stock()).toBe(3);
    await admin.post("/api/orders").send(payload).expect(400);
    expect(await prisma.order.count({ where: { userId: customerId } })).toBe(1);
    const cancel = () => buyer.post(`/api/orders/${order.id}/cancel`);
    const change = (status: string) => admin.patch("/api/admin/orders/" + order.id).send({ status });
    const results = await Promise.all([cancel(), change("CANCELLED")]);
    expect(results.some(r => r.status === 200)).toBe(true);
    await cancel().expect(400);
    expect(await stock()).toBe(5);
    expect(await prisma.orderStatusHistory.count({ where: { orderId: order.id, toStatus: "CANCELLED" } })).toBe(1);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).soldCount).toBe(0);
    await buyer.post("/api/cart").send({ variantId, quantity: 2 }).expect(201);
    const second = await buyer.post("/api/orders").send({ ...payload, idempotencyKey: randomUUID() }).expect(201);
    const path = "/api/admin/orders/" + second.body.order.id;
    await admin.patch(path).send({ status: "CONFIRMED" }).expect(200);
    await buyer.post("/api/orders/" + second.body.order.id + "/cancel").expect(400);
    await admin.patch(path).send({ status: "CANCELLED" }).expect(200);
    expect(await stock()).toBe(5);
    const guest = request.agent(app);
    await guest.post("/api/cart").send({ variantId, quantity: 1 }).expect(201);
    const placed = await guest.post("/api/orders").send({ ...payload, idempotencyKey: randomUUID() }).expect(201);
    const guestReceipt = "/api/storefront/orders/by-code/" + placed.body.order.orderCode;
    await guest.get(guestReceipt).expect(200);
    await request(app).get(guestReceipt).expect(404);
    await prisma.order.delete({ where: { id: placed.body.order.id } });
  });

  it("ends sessions when locking a customer and allows login only after unlocking", async () => {
    const path = "/api/admin/customers/" + customerId;
    await admin.patch(path).send({ isLocked: true }).expect(200);
    await buyer.get("/api/orders").expect(401);
    await buyer.post("/api/auth/login").send(customer).expect(403);
    await admin.patch(path).send({ isLocked: false }).expect(200);
    await buyer.post("/api/auth/login").send(customer).expect(200);
    await buyer.post("/api/auth/logout").expect(200);
    await buyer.get("/api/orders").expect(401);
  });
});
