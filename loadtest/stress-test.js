import http from "k6/http";
import { check, sleep } from "k6";

/**
 * Scenario 4: VPS Capacity Stress Test (1 vCPU, 2 GB RAM, 20 GB SSD)
 * Run twice to compare BEFORE optimization (toggle-demo.sh perf-cache off & rate-limit off)
 * vs AFTER optimization (toggle-demo.sh perf-cache on).
 * Usage:
 *   k6 run -e BASE_URL=https://yourdomain.com loadtest/stress-test.js
 */
export const options = {
  stages: [
    { duration: "20s", target: 20 },
    { duration: "30s", target: 50 },
    { duration: "30s", target: 100 },
    { duration: "30s", target: 150 },
    { duration: "20s", target: 0 },
  ],
  thresholds: {
    http_req_duration: ["p(95)<3000"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";

export default function () {
  const res1 = http.get(`${BASE_URL}/api/products?limit=12`);
  check(res1, { "API alive (200 or 429)": (r) => r.status === 200 || r.status === 429 });

  const res2 = http.get(`${BASE_URL}/products`);
  check(res2, { "Web alive (200 or 429)": (r) => r.status === 200 || r.status === 429 });

  sleep(0.5);
}
