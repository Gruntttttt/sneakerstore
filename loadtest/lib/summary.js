const metricNames = {
  requests: "http_reqs",
  native_http_failed: "http_req_failed",
  http_errors: "shop_http_error",
  http_429: "shop_http_429",
  http_4xx_other: "shop_http_4xx_other",
  http_5xx: "shop_http_5xx",
  timeouts: "shop_timeout",
  connection_errors: "shop_connection_error",
  business_success: "shop_business_success",
  dropped_iterations: "dropped_iterations",
};

export function handleSummary(data) {
  const metrics = {};
  for (const [label, name] of Object.entries(metricNames)) {
    metrics[label] = data.metrics[name]?.values ?? null;
  }
  const latency = data.metrics.http_req_duration?.values;
  const transactionMetrics = Object.fromEntries(Object.entries(data.metrics).filter(([name]) =>
    name.startsWith("shop_business_success{transaction:")).map(([name, metric]) => [name, metric.values]));
  const routeMetrics = Object.fromEntries(Object.entries(data.metrics).filter(([name]) =>
    name.startsWith("shop_route_latency{name:")).map(([name, metric]) => [name, metric.values]));
  const report = {
    run_id: __ENV.RUN_ID,
    http_duration_ms: { avg: latency?.avg ?? null, p50: latency?.med ?? null, p90: latency?.["p(90)"] ?? null, p95: latency?.["p(95)"] ?? null, p99: latency?.["p(99)"] ?? null },
    metrics,
    transaction_metrics: transactionMetrics,
    route_metrics_ms: routeMetrics,
    elapsed_ms: data.state?.testRunDurationMs ?? null,
  };
  const output = JSON.stringify(report, null, 2) + "\n";
  return __ENV.SUMMARY_PATH
    ? { stdout: output, [__ENV.SUMMARY_PATH]: output }
    : { stdout: output };
}
