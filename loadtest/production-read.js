import http from "k6/http";
import exec from "k6/execution";
import { Counter } from "k6/metrics";

const target = __ENV.SAFETY_APPROVED_ORIGIN;
const allowed = ["http://127.0.0.1:18189", "https://sneakerstore.duonghieuduc.id.vn"];
const rate = Number(__ENV.TEST_RPS);
const seconds = Number(__ENV.TEST_DURATION_S);
const vus = Number(__ENV.TEST_VUS);
const cap = Number(__ENV.PROD_REQUEST_CAP);

if (!allowed.includes(target) || target !== __ENV.BASE_URL ||
    ![rate, seconds, vus, cap].every(Number.isSafeInteger) ||
    rate < 1 || rate > 5 || seconds < 5 || seconds > 60 ||
    vus < 1 || vus > 5 || cap !== rate * seconds || !__ENV.SUMMARY_PATH) {
  throw new Error("The production workload requires a matching Safety Controller approval");
}

const statuses = Object.fromEntries(["2xx", "3xx", "4xx", "5xx", "network", "other"]
  .map((key) => [key, new Counter("production_" + key)]));
const cache = Object.fromEntries(["HIT", "MISS", "BYPASS", "EXPIRED", "STALE", "UPDATING", "REVALIDATED", "other"]
  .map((key) => [key, new Counter("production_cache_" + key.toLowerCase())]));
const cfCache = Object.fromEntries(["HIT", "MISS", "BYPASS", "DYNAMIC", "other"]
  .map((key) => [key, new Counter("production_edge_cache_" + key.toLowerCase())]));
const received429 = new Counter("production_429");

export const options = {
  discardResponseBodies: true,
  maxRedirects: 0,
  scenarios: {
    production_read: {
      executor: "constant-arrival-rate",
      rate, timeUnit: "1s", duration: seconds + "s",
      preAllocatedVUs: vus, maxVUs: vus, gracefulStop: "2s",
    },
  },
  summaryTrendStats: ["avg", "p(50)", "p(95)", "p(99)"],
  systemTags: ["status", "method", "name", "scenario", "expected_response", "error_code"],
  thresholds: {
    http_req_failed: [{ threshold: "rate==0", abortOnFail: true }],
    dropped_iterations: ["count==0"],
  },
};

export default function () {
  // k6 can start a final iteration at the duration boundary. Keep the
  // request cap without failing a stage that already completed its budget.
  if (exec.scenario.iterationInTest >= cap) return;
  const response = http.get(target + "/api/products?limit=12", {
    redirects: 0, timeout: "2s", tags: { name: "/api/products" },
  });
  const statusClass = response.status ? Math.floor(response.status / 100) + "xx" : "network";
  (statuses[statusClass] || statuses.other).add(1);
  received429.add(response.status === 429 ? 1 : 0);
  (cache[response.headers["X-Cache"]] || cache.other).add(1);
  (cfCache[response.headers["Cf-Cache-Status"]] || cfCache.other).add(1);
  if (response.headers["Cf-Mitigated"] === "challenge" || response.status === 403) {
    exec.test.abort("Target denied access or reported a challenge");
  }
  if (response.status !== 200) exec.test.abort("Unexpected HTTP outcome: " + response.status);
  if (!String(response.headers["Content-Type"]).toLowerCase().includes("application/json")) {
    exec.test.abort("Unexpected response content type");
  }
}

export function handleSummary(data) {
  const entry = (name) => data.metrics[name]?.values || {};
  const duration = entry("http_req_duration");
  const counts = (prefix, keys) => Object.fromEntries(keys.map(
    (key) => [key, entry(prefix + key.toLowerCase()).count || 0],
  ));
  const summary = {
    http_requests: entry("http_reqs").count || 0,
    http_requests_per_second: entry("http_reqs").rate || 0,
    http_duration_ms: { avg: duration.avg, p50: duration["p(50)"], p95: duration["p(95)"], p99: duration["p(99)"] },
    http_status: counts("production_", Object.keys(statuses)),
    http_429: entry("production_429").count || 0,
    error_rate: entry("http_req_failed").rate || 0,
    dropped_iterations: entry("dropped_iterations").count || 0,
    cache_outcomes: counts("production_cache_", Object.keys(cache)),
    edge_cache_outcomes: counts("production_edge_cache_", Object.keys(cfCache)),
    execution_duration_ms: data.state.testRunDurationMs,
  };
  return { [__ENV.SUMMARY_PATH]: JSON.stringify(summary, null, 2) + "\n" };
}
