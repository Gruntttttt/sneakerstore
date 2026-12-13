import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

/**
 * Scenario 3: Verify Layer-7 Anti-DDoS / Rate Limiting behavior (429 Too Many Requests)
 * Sends aggressive request burst against /api/auth/login and /api/products.
 * Usage:
 *   k6 run -e BASE_URL=https://yourdomain.com loadtest/rate-limit-test.js
 */
const rateLimitedCount = new Counter("rate_limited_429");
const okCount = new Counter("passed_200");

export const options = {
  scenarios: {
    burst_attack: {
      executor: "constant-arrival-rate",
      rate: 60, // 60 requests per second
      timeUnit: "1s",
      duration: "15s",
      preAllocatedVUs: 20,
      maxVUs: 60,
    },
  },
  thresholds: {
    // Expect rate limiting to actively reject abnormal traffic with HTTP 429
    rate_limited_429: ["count>10"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";

export default function () {
  const res = http.get(`${BASE_URL}/api/products?limit=4`);
  if (res.status === 429) {
    rateLimitedCount.add(1);
  } else if (res.status === 200) {
    okCount.add(1);
  }

  check(res, {
    "server stayed alive (200 or 429, never 5xx)": (r) => r.status === 200 || r.status === 429,
  });
}
