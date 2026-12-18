import { Rate } from "k6/metrics";
import { configFor, optionsFor } from "../../loadtest/lib/config.js";
import { body, request } from "../../loadtest/lib/metrics.js";
import { handleSummary as summary } from "../../loadtest/lib/summary.js";

const layer = __ENV.PERF_RATE_LAYER;
const confirmed = new Rate("local_rate_layer_confirmed");
const unrelated = new Rate("local_rate_unrelated_status");
export const options = optionsFor("rate-limit");
options.thresholds.local_rate_layer_confirmed = ["rate>0"];
options.thresholds.local_rate_unrelated_status = ["rate==0"];
options.thresholds.dropped_iterations = ["count==0"];

export function setup() {
  const config = configFor("rate-limit");
  if (config.base !== "http://127.0.0.1:18188" || !["nginx", "express"].includes(layer)) {
    throw new Error("This verification is only for the dedicated loopback staging gateway");
  }
  return config;
}

export default function (config) {
  const path = layer === "express" ? "/api/auth/me" : "/api/products?limit=4";
  const result = request("GET", config, path, layer === "express" ? "/api/auth/me" : "/api/products");
  const hasLimitHeader = Object.keys(result.headers).some((name) => name.toLowerCase() === "x-ratelimit-limit");
  const accepted = layer === "express"
    ? result.status === 429 && hasLimitHeader
    : result.status === 429 && body(result)?.code === "RATE_LIMITED";
  confirmed.add(accepted);
  unrelated.add(result.status !== 200 && result.status !== 429 && !(layer === "express" && result.status === 401));
}

export function handleSummary(data) {
  const output = summary(data);
  output[__ENV.SUMMARY_PATH.replace("summary.json", "rate-layer.json")] = JSON.stringify({
    layer, confirmed: data.metrics.local_rate_layer_confirmed?.values,
    unrelated: data.metrics.local_rate_unrelated_status?.values,
  }, null, 2) + "\n";
  return output;
}
