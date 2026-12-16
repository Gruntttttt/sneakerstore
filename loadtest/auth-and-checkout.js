import http from "k6/http";
import { check, sleep } from "k6";

/**
 * Scenario 2: Authenticated user flow (Login -> Browse -> Add to Cart -> Coupon -> Order)
 * Note: Uses seeded demo customer account. Run against staging/demo DB, then restore if needed.
 * Usage:
 *   k6 run -e BASE_URL=https://yourdomain.com -e PLACE_ORDER=false loadtest/auth-and-checkout.js
 *   k6 run -e BASE_URL=https://yourdomain.com -e PLACE_ORDER=true  loadtest/auth-and-checkout.js
 */
export const options = {
  vus: 5,
  duration: "30s",
  thresholds: {
    http_req_failed: ["rate<0.10"],
    http_req_duration: ["p(95)<2000"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";
const EMAIL = __ENV.DEMO_EMAIL || "customer@sneakerstore.vn";
// No password in the source: pass the demo customer password with -e DEMO_PASSWORD=... (see README, section 3).
const PASSWORD = __ENV.DEMO_PASSWORD;
if (!PASSWORD) {
  throw new Error("Set DEMO_PASSWORD (k6 run -e DEMO_PASSWORD=...) to the demo customer password.");
}
const PLACE_ORDER = __ENV.PLACE_ORDER === "true";

export default function () {
  const jsonHeaders = { "Content-Type": "application/json" };

  // 1. Login
  const loginRes = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email: EMAIL, password: PASSWORD }),
    { headers: jsonHeaders }
  );
  check(loginRes, {
    "login 200 or rate-limited 429": (r) => r.status === 200 || r.status === 429,
  });

  if (loginRes.status !== 200) {
    sleep(2);
    return;
  }

  // 2. Fetch available products & pick an in-stock variant
  const productsRes = http.get(`${BASE_URL}/api/products?inStock=true&limit=6`);
  check(productsRes, { "products 200": (r) => r.status === 200 });

  let variantId = null;
  try {
    const products = productsRes.json("products") || [];
    for (const p of products) {
      const inStockVar = (p.variants || []).find((v) => v.stock > 0);
      if (inStockVar) {
        variantId = inStockVar.id;
        break;
      }
    }
  } catch {
    variantId = null;
  }

  if (variantId) {
    // 3. Add to cart
    const cartRes = http.post(
      `${BASE_URL}/api/cart`,
      JSON.stringify({ variantId, quantity: 1 }),
      { headers: jsonHeaders }
    );
    check(cartRes, { "add to cart 201 or 400": (r) => r.status === 201 || r.status === 400 });

    // 4. Validate coupon
    const couponRes = http.post(
      `${BASE_URL}/api/coupons/validate`,
      JSON.stringify({ code: "WELCOME10", subtotal: 2500000 }),
      { headers: jsonHeaders }
    );
    check(couponRes, { "coupon validated 200": (r) => r.status === 200 });

    // 5. Optional real checkout (guarded by PLACE_ORDER=true so default runs don't drain demo stock)
    if (PLACE_ORDER && cartRes.status === 201) {
      const orderRes = http.post(
        `${BASE_URL}/api/orders`,
        JSON.stringify({
          receiverName: "K6 Load Tester",
          receiverPhone: "0901234567",
          receiverEmail: EMAIL,
          shippingAddress: "128 Nguyen Hue",
          ward: "Ben Nghe",
          province: "TP.HCM",
          paymentMethod: "COD",
          idempotencyKey: `k6-${__VU}-${__ITER}-${Date.now()}`,
        }),
        { headers: jsonHeaders }
      );
      check(orderRes, {
        "order created 201 or stock conflict 409 or rate limit 429": (r) =>
          r.status === 201 || r.status === 409 || r.status === 429,
      });
    }
  }

  sleep(1.5);
}
