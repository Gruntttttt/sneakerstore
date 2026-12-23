import http from "k6/http";
import exec from "k6/execution";
import { configFor, optionsFor } from "./lib/config.js";
import { body, request, transactions } from "./lib/metrics.js";

const profile = __ENV.AUTH_PROFILE || "login";
if (!["login", "cart", "checkout"].includes(profile)) throw new Error("Unknown AUTH_PROFILE");

export const options = optionsFor(profile);

export function setup() {
  // Validate before any iteration runs, without serializing credentials into setup data.
  const config = configFor(profile);
  if (profile === "cart" || profile === "checkout") {
    const variant = findFixture(config);
    const planned = profile === "checkout" ? config.vus * config.iterations : config.cartUpdate ? 2 : 1;
    if (!variant || variant.stock < config.stockReserve + planned) {
      throw new Error("Approved fixture has insufficient stock for the write budget");
    }
  }
}

function findFixture(config) {
  const detail = request("GET", config, "/api/storefront/products/" + encodeURIComponent(config.slug),
    "/api/storefront/products/:slug");
  const product = body(detail)?.product;
  const matchesProduct = detail.status === 200 && product?.slug === config.slug &&
    (!config.product || product.id === config.product);
  return matchesProduct ? product.variants?.find((variant) => variant.id === config.variant) : undefined;
}

function login(config, account) {
  http.cookieJar().clear(config.base);
  const response = request("POST", config, "/api/auth/login", "/api/auth/login", account);
  if (response.status !== 200) return false;
  const identity = request("GET", config, "/api/auth/me", "/api/auth/me");
  return identity.status === 200 &&
    body(identity)?.user?.email?.toLowerCase() === account.email.toLowerCase();
}

function readCart(config) {
  const response = request("GET", config, "/api/cart", "/api/cart");
  const items = body(response)?.items;
  return response.status === 200 && Array.isArray(items) ? items : null;
}

function cleanupOrder(config, order) {
  const path = "/api/orders/" + encodeURIComponent(order.id) + "/cancel";
  const response = request("POST", config, path, "/api/orders/:id/cancel");
  return response.status === 200 && body(response)?.success === true;
}

export default function () {
  const config = configFor(profile);
  const account = config.accounts[exec.vu.idInTest - 1];
  if (!account) throw new Error("No dedicated account for this VU");
  const loggedIn = login(config, account);
  transactions.add(loggedIn, { transaction: "login" });
  if (!loggedIn || profile === "login") return;

  const tag = "k6-" + config.runId + "-" + exec.vu.idInTest + "-" + exec.scenario.iterationInTest;
  const variant = findFixture(config);
  if (!variant || variant.stock <= config.stockReserve || readCart(config)?.length !== 0) {
    transactions.add(false, { transaction: "cart" });
    return;
  }

  let orderAttempted = false;
  let order;
  try {
    const cart = request("POST", config, "/api/cart", "/api/cart", { variantId: config.variant, quantity: 1 });
    const item = body(cart)?.items?.find((entry) => entry.variantId === config.variant && entry.quantity === 1);
    const added = cart.status === 201 && Boolean(item?.id);
    transactions.add(added, { transaction: "cart" });
    if (!added) return;

    if (config.cartUpdate) {
      const quantity = 2;
      const path = "/api/cart/" + encodeURIComponent(item.id);
      const updated = variant.stock >= config.stockReserve + quantity &&
        request("PATCH", config, path, "/api/cart/:itemId", { quantity });
      const matched = updated && updated.status === 200 && body(updated)?.success === true &&
        readCart(config)?.some((entry) =>
          entry.id === item.id && entry.variantId === config.variant && entry.quantity === quantity);
      transactions.add(Boolean(matched), { transaction: "cart_update" });
      if (!matched) return;
    }
    if (__ENV.TEST_COUPON_CODE) {
      const subtotal = body(cart)?.subtotal;
      const coupon = Number.isFinite(subtotal) && request("POST", config, "/api/coupons/validate",
        "/api/coupons/validate", { code: __ENV.TEST_COUPON_CODE, subtotal });
      transactions.add(Boolean(coupon && coupon.status === 200 && body(coupon)?.valid === true),
        { transaction: "coupon_validation" });
    }
    if (profile !== "checkout") return;

    orderAttempted = true;
    const response = request("POST", config, "/api/orders", "/api/orders", {
      receiverName: "SneakerStore test",
      receiverPhone: __ENV.TEST_RECEIVER_PHONE,
      receiverEmail: account.email,
      shippingAddress: "Test fixture",
      ward: "Test fixture",
      province: "Test fixture",
      paymentMethod: "COD",
      note: tag,
      idempotencyKey: tag,
    });
    order = body(response)?.order;
    transactions.add(response.status === 201 && Boolean(order?.id) && order.note === tag,
      { transaction: "checkout" });
  } finally {
    if (orderAttempted && !order?.id) {
      const orders = request("GET", config, "/api/orders", "/api/orders");
      order = body(orders)?.orders?.find((entry) => entry.note === tag);
    }
    if (orderAttempted) {
      const managed = Boolean(order?.id && order.note === tag);
      if (managed) console.info(JSON.stringify({ runId: config.runId, orderId: order.id, tag }));
      transactions.add(managed && cleanupOrder(config, order), { transaction: "order_cleanup" });
    }

    // The authenticated cart was verified empty before this iteration took ownership.
    const currentCart = readCart(config);
    for (const item of (currentCart || []).filter((entry) => entry.variantId === config.variant)) {
      request("DELETE", config, "/api/cart/" + encodeURIComponent(item.id), "/api/cart/:itemId");
    }
    transactions.add(currentCart !== null && readCart(config)?.length === 0, { transaction: "cart_cleanup" });
  }
}

export { handleSummary } from "./lib/summary.js";
