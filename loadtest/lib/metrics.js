import http from "k6/http";
import { sleep } from "k6";
import { Rate, Trend } from "k6/metrics";

const httpErrors = new Rate("shop_http_error");
const rateLimits = new Rate("shop_http_429");
const clientErrors = new Rate("shop_http_4xx_other");
const serverErrors = new Rate("shop_http_5xx");
const timeouts = new Rate("shop_timeout");
const connections = new Rate("shop_connection_error");
const routeLatency = new Trend("shop_route_latency", true);
export const transactions = new Rate("shop_business_success");

export function request(method, config, path, route, payload) {
  const rate = Number(__ENV.REQUEST_PACE_RPS || 0);
  if (rate > 0) sleep(Number(__ENV.TEST_VUS || 1) / rate);
  const response = http.request(method, config.base + path, payload === undefined ? null : JSON.stringify(payload), {
    redirects: 0,
    timeout: "8s",
    headers: { "Content-Type": "application/json" },
    tags: { name: route },
  });
  const tags = { name: route };
  routeLatency.add(response.timings.duration, tags);
  const status = response.status;
  const timeout = status === 0 && [1050, 1211].includes(response.error_code);
  httpErrors.add(status >= 400, tags);
  rateLimits.add(status === 429, tags);
  clientErrors.add(status >= 400 && status < 500 && status !== 429, tags);
  serverErrors.add(status >= 500, tags);
  timeouts.add(timeout, tags);
  connections.add(status === 0 && !timeout, tags);
  return response;
}

export function body(response) {
  try {
    return response.json();
  } catch {
    return null;
  }
}
