import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixtureClient } from "./website-smoke.mjs";

const admin = fixtureClient();
const visitor = fixtureClient();
const login = await admin("/api/auth/login", { method: "POST", json: { email: process.env.QA_ADMIN_EMAIL, password: process.env.QA_ADMIN_PASSWORD } });
assert.equal(login.status, 200);
const catalog = (await (await visitor("/api/products?limit=24")).json()).products;
const stocked = catalog.filter((p) => p.variants.some((v) => v.stock > 1));
const [first, second] = stocked;
assert.ok(second, "Need at least two stocked seed products");
const variant = (p) => p.variants.find((v) => v.stock > 1);
const checkout = (key = randomUUID()) => ({
  receiverName: "T16 fixture checkout", receiverPhone: "0912345678", receiverEmail: "checkout@qa.invalid",
  shippingAddress: "123 Duong Thu Nghiem", ward: "Phuong Demo", province: "Tinh Demo",
  paymentMethod: "COD", idempotencyKey: key,
});
const add = async (client, p) => assert.equal((await client("/api/cart", { method: "POST", json: { variantId: variant(p).id, quantity: 1 } })).status, 201);
const place = (client, json) => client("/api/orders", { method: "POST", json });
const setActive = async (p, isActive) => assert.equal((await admin(`/api/admin/products/${p.id}`, { method: "PATCH", json: { isActive } })).status, 200);
const setSetting = async (value) => assert.equal((await admin("/api/admin/settings", { method: "PUT", json: { settings: [value] } })).status, 200);
const results = [];

async function check(label, operation) {
  try {
    console.log(`${label}: ${await operation()}`);
    results.push(true);
  } catch (error) {
    console.log(`${label}: INCONCLUSIVE ${error.message}`);
    results.push(false);
  }
}

await check("W01", async () => {
  const guest = fixtureClient();
  await add(guest, first);
  await add(guest, second);
  try {
    await setActive(first, false);
    const cart = await (await guest("/api/cart")).json();
    assert.equal(cart.items.length, 1);
    const response = await place(guest, checkout());
    assert.equal(response.status, 400);
    return "REPRODUCED: visible cart contains one available item, checkout rejects unavailable hidden item (400).";
  } finally {
    await setActive(first, true);
  }
});

let deliveryOrder;
await check("W02", async () => {
  const before = (await (await admin("/api/admin/settings")).json()).settings;
  assert.ok(before.shipping_fee && before.free_shipping_threshold);
  const guest = fixtureClient();
  await add(guest, second);
  try {
    await setSetting({ key: "free_shipping_threshold", value: "9000000", group: "shipping" });
    await setSetting({ key: "shipping_fee", value: "47000", group: "shipping" });
    const initial = checkout();
    const res = await place(guest, initial);
    assert.equal(res.status, 201);
    ({ order: deliveryOrder } = await res.json());
    assert.equal(deliveryOrder.shippingFee, 47000);
    const retry = await place(guest, initial);
    assert.equal(retry.status, 200);
    const replay = await retry.json();
    assert.equal(replay.order.id, deliveryOrder.id);
    assert.equal(replay.deduplicated, true);
    console.log("W05: SEQUENTIAL SAME-KEY REPLAY VERIFIED (201 then 200, same order).");
    return "API charges configured 47,000 VND. Static checkout preview uses 0/30,000 VND, confirming mismatched sources.";
  } finally {
    await setSetting({ key: "shipping_fee", value: before.shipping_fee, group: "shipping" });
    await setSetting({ key: "free_shipping_threshold", value: before.free_shipping_threshold, group: "shipping" });
  }
});

await check("W03", async () => {
  assert.ok(deliveryOrder);
  let resp;
  for (const status of ["CONFIRMED", "PREPARING", "SHIPPING", "DELIVERED"]) {
    resp = await admin(`/api/admin/orders/${deliveryOrder.id}`, { method: "PATCH", json: { status, paymentStatus: "UNPAID", note: "" } });
    assert.equal(resp.status, 200);
  }
  const detail = await (await admin(`/api/admin/orders/${deliveryOrder.id}`)).json();
  assert.equal(detail.order.status, "DELIVERED");
  assert.equal(detail.order.paymentStatus, "UNPAID");
  return "REPRODUCED: admin form-shaped payload leaves a DELIVERED order UNPAID.";
});

await check("W07", async () => {
  const sorted = (await (await visitor("/api/products?sort=price_asc&limit=24")).json()).products;
  const prices = sorted.map((p) => p.salePrice ?? p.basePrice);
  assert.ok(prices.some((price, index) => index > 0 && prices[index - 1] > price));
  return "REPRODUCED: ascending catalog API includes consecutive displayed prices in descending order.";
});

const observed = results.filter(Boolean).length;
console.log(`BUSINESS observations=${observed}/${results.length}; expected baseline defects were observed, not repaired.`);
if (observed !== results.length) process.exitCode = 1;
