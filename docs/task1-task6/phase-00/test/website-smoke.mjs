import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

const base = new URL("http://127.0.0.1:13006");
const api = new URL("http://127.0.0.1:14006");
const cases = [];

async function check(name, callback) {
  try {
    await callback();
    cases.push(true);
    console.log(`PASS ${name}`);
  } catch (error) {
    cases.push(false);
    console.log(`FAIL ${name}: ${error.message}`);
  }
}

export function fixtureClient() {
  const cookies = new Map();
  return async (route, { method = "GET", json, direct = false } = {}) => {
    const origin = direct ? api : base;
    const url = new URL(route, origin);
    if (url.origin !== origin.origin) throw new Error("Smoke request is not local");
    const headers = { cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join("; ") };
    if (json) headers["content-type"] = "application/json";
    const res = await fetch(url, { method, headers, body: json ? JSON.stringify(json) : undefined, redirect: "manual", signal: AbortSignal.timeout(20000) });
    for (const value of res.headers.getSetCookie()) {
      const pair = value.split(";")[0];
      const index = pair.indexOf("=");
      if (index !== -1) cookies.set(pair.slice(0, index), pair.slice(index + 1));
    }
    return res;
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const customer = fixtureClient();
  const visitor = fixtureClient();
  let product;
  const password = `T16!a9-${randomUUID()}`;
  const email = `shopper-${randomUUID()}@qa.invalid`;
  let order;

  await check("backend liveness and database readiness", async () => {
    assert.equal((await visitor("/api/health/live", { direct: true })).status, 200);
    assert.equal((await visitor("/api/health", { direct: true })).status, 200);
  });
  await check("homepage, catalog, product detail and image", async () => {
    assert.equal((await visitor("/")).status, 200);
    assert.equal((await visitor("/products")).status, 200);
    const catalog = await (await visitor("/api/products?inStock=true&limit=12")).json();
    product = catalog.products.find((p) => p.images[0]?.url.startsWith("/") && p.variants.some((v) => v.stock > 0));
    assert.ok(product, "Expected stocked seed product with a local image");
    assert.equal((await visitor(`/products/${product.slug}`)).status, 200);
    const image = await visitor(product.images[0].url);
    assert.equal(image.status, 200);
    assert.match(image.headers.get("content-type"), /^image\//);
  });
  await check("register, sign out and sign in with synthetic account", async () => {
    assert.equal((await customer("/api/auth/register", { method: "POST", json: { name: "T16 fixture shopper", email, password, confirmPassword: password } })).status, 201);
    assert.equal((await customer("/api/auth/logout", { method: "POST" })).status, 200);
    assert.equal((await customer("/api/auth/login", { method: "POST", json: { email, password } })).status, 200);
    const profile = await (await customer("/api/auth/me")).json();
    assert.equal(profile.user?.role, "CUSTOMER");
  });
  await check("add stocked variant and read back cart", async () => {
    assert.ok(product, "Catalog fixture unavailable");
    const variantId = product.variants.find((v) => v.stock > 0).id;
    assert.equal((await customer("/api/cart", { method: "POST", json: { variantId, quantity: 1 } })).status, 201);
    const cart = await (await customer("/api/cart")).json();
    assert.ok(cart.items?.some((line) => line.variantId === variantId && line.quantity === 1));
    assert.equal((await customer("/checkout")).status, 200);
  });
  await check("COD checkout and owner receipt", async () => {
    const response = await customer("/api/orders", { method: "POST", json: {
      receiverName: "T16 fixture shopper", receiverPhone: "0912345678", receiverEmail: email,
      shippingAddress: "123 Duong Thu Nghiem", ward: "Phuong Demo", province: "Tinh Demo",
      paymentMethod: "COD", idempotencyKey: randomUUID(),
    } });
    assert.equal(response.status, 201);
    ({ order } = await response.json());
    assert.equal(order.paymentStatus, "UNPAID");
    const receipt = await customer(`/checkout/success?code=${encodeURIComponent(order.orderCode)}`);
    assert.equal(receipt.status, 200);
    assert.ok((await receipt.text()).includes(order.orderCode));
    assert.equal((await visitor(`/api/storefront/orders/by-code/${encodeURIComponent(order.orderCode)}`)).status, 404);
  });
  await check("admin role allowed, anonymous and customer denied", async () => {
    const admin = fixtureClient();
    assert.equal((await visitor("/api/admin/dashboard")).status, 401);
    assert.equal((await customer("/api/admin/dashboard")).status, 403);
    assert.equal((await admin("/api/auth/login", { method: "POST", json: { email: process.env.QA_ADMIN_EMAIL, password: process.env.QA_ADMIN_PASSWORD } })).status, 200);
    assert.equal((await admin("/admin")).status, 200);
    assert.equal((await admin("/api/admin/dashboard")).status, 200);
  });
  if (order) await check("cancel the synthetic order", async () => {
    assert.equal((await customer(`/api/orders/${order.id}/cancel`, { method: "POST" })).status, 200);
  });
  const passed = cases.filter(Boolean).length;
  console.log(`SMOKE total=${cases.length} passed=${passed} failed=${cases.length - passed}`);
  if (passed !== cases.length) process.exitCode = 1;
}
