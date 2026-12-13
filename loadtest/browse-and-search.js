import http from "k6/http";
import { check, sleep } from "k6";

/**
 * Scenario 1: Browse products, filter & search under progressive load
 * Usage:
 *   k6 run -e BASE_URL=https://yourdomain.com loadtest/browse-and-search.js
 *   k6 run -e BASE_URL=http://localhost:3000 loadtest/browse-and-search.js
 */
export const options = {
  stages: [
    { duration: "20s", target: 10 },
    { duration: "40s", target: 30 },
    { duration: "30s", target: 50 },
    { duration: "15s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.05"],
    http_req_duration: ["p(95)<1500"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";
const SEARCH_TERMS = ["nike", "adidas", "running", "samba", "new balance"];

export default function () {
  // 1. Homepage SSR
  const home = http.get(`${BASE_URL}/`);
  check(home, { "homepage 200": (r) => r.status === 200 });

  // 2. Product listing API
  const list = http.get(`${BASE_URL}/api/products?page=1&limit=12&sort=newest`);
  check(list, {
    "products API 200": (r) => r.status === 200,
    "products array returned": (r) => {
      try {
        return Array.isArray(r.json("products"));
      } catch {
        return false;
      }
    },
  });

  // 3. Search suggestions API
  const q = SEARCH_TERMS[Math.floor(Math.random() * SEARCH_TERMS.length)];
  const search = http.get(`${BASE_URL}/api/products/suggestions?q=${encodeURIComponent(q)}`);
  check(search, { "suggestions 200": (r) => r.status === 200 });

  // 4. Open first product detail page if available
  try {
    const products = list.json("products");
    if (Array.isArray(products) && products.length > 0) {
      const slug = products[0].slug;
      const detail = http.get(`${BASE_URL}/products/${slug}`);
      check(detail, { "product detail 200": (r) => r.status === 200 });
    }
  } catch {
    // ignore parse failure on rate-limited responses
  }

  sleep(1);
}
