import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import request from "supertest";
import { describe, it, expect } from "vitest";
import {
  calcDiscountPercent,
  calculateCouponDiscount,
  canTransitionOrderStatus,
  formatVND,
  getEffectivePrice,
  slugify,
} from "../lib/utils.js";
import { checkRateLimit } from "../lib/rate-limit.js";
import { registerSchema, checkoutSchema } from "../lib/validators.js";
import { hashPassword, verifyPassword } from "../lib/auth.js";
import { prisma } from "../lib/prisma.js";
import { createApp } from "../app.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

describe("Core E-commerce Utilities", () => {
  it("formats VND and computes discount percentages accurately", () => {
    expect(formatVND(2890000)).toContain("2.890.000");
    expect(calcDiscountPercent(3490000, 2890000)).toBe(17);
    expect(calcDiscountPercent(3000000, null)).toBe(0);
    expect(getEffectivePrice(3000000, 2500000, null)).toBe(2500000);
    expect(getEffectivePrice(3000000, 2500000, 2700000)).toBe(2700000);
    expect(slugify("Giày Chạy Bộ Đen")).toBe("giay-chay-bo-den");
  });

  it("enforces strict order state transitions", () => {
    expect(canTransitionOrderStatus("PENDING", "CONFIRMED")).toBe(true);
    expect(canTransitionOrderStatus("PENDING", "CANCELLED")).toBe(true);
    expect(canTransitionOrderStatus("PENDING", "DELIVERED")).toBe(false);
    expect(canTransitionOrderStatus("SHIPPING", "CANCELLED")).toBe(false);
    expect(canTransitionOrderStatus("DELIVERED", "CANCELLED")).toBe(false);
    expect(canTransitionOrderStatus("CANCELLED", "CONFIRMED")).toBe(false);
  });

  it("calculates percentage and fixed coupon discounts with caps", () => {
    expect(
      calculateCouponDiscount({ type: "PERCENTAGE", value: 10, maxDiscount: 250000 }, 5000000)
    ).toBe(250000);
    expect(
      calculateCouponDiscount({ type: "PERCENTAGE", value: 10, maxDiscount: 250000 }, 1500000)
    ).toBe(150000);
    expect(
      calculateCouponDiscount({ type: "FIXED", value: 200000, maxDiscount: 200000 }, 150000)
    ).toBe(150000);
  });
});

describe("Security: Argon2id, Validation & Rate Limiting", () => {
  it("hashes and verifies passwords with Argon2id (never plaintext)", async () => {
    const raw = "SecurePass123!";
    const hashed = await hashPassword(raw);
    expect(hashed).not.toBe(raw);
    expect(hashed.startsWith("$argon2")).toBe(true);
    expect(await verifyPassword(hashed, raw)).toBe(true);
    expect(await verifyPassword(hashed, "WrongPass123!")).toBe(false);
  });

  it("rejects weak passwords and invalid checkout fields", () => {
    const weak = registerSchema.safeParse({
      name: "Test User",
      email: "test@example.com",
      password: "weak",
      confirmPassword: "weak",
    });
    expect(weak.success).toBe(false);

    const badCheckout = checkoutSchema.safeParse({
      receiverName: "A",
      receiverPhone: "123",
      receiverEmail: "not-an-email",
      shippingAddress: "",
      ward: "",
      province: "",
    });
    expect(badCheckout.success).toBe(false);
  });

  it("blocks requests exceeding rate limit window", () => {
    const key = `test-rl-${Date.now()}`;
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(false);
  });
});

describe("Database & HTTP API Integration (Express + PostgreSQL + Prisma)", () => {
  const app = createApp();

  it("has seeded at least 20 shoe products with per-variant stock", async () => {
    const productCount = await prisma.product.count({ where: { deletedAt: null } });
    const variantCount = await prisma.productVariant.count();
    const outOfStockProducts = await prisma.product.findMany({
      where: { variants: { every: { stock: 0 } } },
    });

    expect(productCount).toBeGreaterThanOrEqual(20);
    expect(variantCount).toBeGreaterThan(50);
    expect(outOfStockProducts.length).toBeGreaterThanOrEqual(2);
  });

  it("responds healthy on /api/health/live and /api/health with DB verification", async () => {
    const live = await request(app).get("/api/health/live");
    expect(live.status).toBe(200);
    expect(live.body.status).toBe("ok");

    const ready = await request(app).get("/api/health");
    expect(ready.status).toBe(200);
    expect(ready.body.status).toBe("ok");
    expect(ready.body.database).toBe("up");
  });

  it("serves products catalog and protects admin endpoints from unauthenticated callers", async () => {
    const catalog = await request(app).get("/api/products?limit=4");
    expect(catalog.status).toBe(200);
    expect(Array.isArray(catalog.body.products)).toBe(true);
    expect(catalog.body.products.length).toBeGreaterThan(0);

    const adminDenied = await request(app).get("/api/admin/dashboard");
    expect(adminDenied.status).toBe(401);
  });
});
