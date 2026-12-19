import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { fixtureClient } from "../../phase-00/test/website-smoke.mjs";

export { fixtureClient, pause };
export const origin = "http://127.0.0.1:13006";
export const contact = { receiverName: "T16 Fixture", receiverPhone: "0900000000",
  shippingAddress: "Dia chi thu nghiem T16", ward: "Phuong Fixture", province: "Tinh Fixture" };
export const runId = randomUUID().slice(0, 8);
export const productName = "T16 Phase03 " + runId;
export const person = (suffix) => ({
  name: "T16 Fixture " + suffix + " " + runId,
  email: "p03-" + runId + "-" + suffix.toLowerCase() + "@qa.invalid",
  password: "T16!Aa9-" + randomUUID(),
});

export async function request(client, route, method = "GET", data, expected = 200) {
  const response = await client(route, { method, json: data });
  assert.equal(response.status, expected, method + " " + route.split("?")[0]);
  return response.json();
}
export const signIn = (client, { email, password }) => request(client, "/api/auth/login", "POST", { email, password });
export const register = (client, payload) => request(client, "/api/auth/register", "POST", { ...payload, confirmPassword: payload.password }, 201);
export const adminCredentials = () => ({ email: process.env.QA_ADMIN_EMAIL, password: process.env.QA_ADMIN_PASSWORD });

export async function buy(client, variant, email, couponCode, receiver = contact) {
  await request(client, "/api/cart", "POST", { variantId: variant.id, quantity: 1 }, 201);
  const { quote } = await request(client, "/api/orders/quote", "POST", { couponCode });
  const payload = { ...receiver, receiverEmail: email, paymentMethod: "COD", couponCode, quoteId: quote.quoteId, idempotencyKey: randomUUID() };
  const { order } = await request(client, "/api/orders", "POST", payload, 201);
  assert.equal(order.totalAmount, quote.totalAmount);
  assert.equal(order.shippingFee, quote.shippingFee);
  assert.equal(order.paymentStatus, "UNPAID");
  assert.equal(order.items[0].sku, variant.sku);
  return { order, payload, quote };
}

export function suite(name) {
  let failed = 0;
  let passed = 0;
  return {
    async check(label, work) {
      const started = Date.now();
      try {
        await work();
        passed++;
        console.log("PASS " + label + " (" + (Date.now() - started) + " ms)");
      } catch (error) {
        failed++;
        console.log("FAIL " + label + ": " + error.message);
      }
    },
    done() {
      console.log(name + " passed=" + passed + " failed=" + failed);
      if (failed) process.exitCode = 1;
    },
  };
}
