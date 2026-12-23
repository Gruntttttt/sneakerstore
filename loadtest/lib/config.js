const localFixtureOrigin = "http://127.0.0.1:18188";
const summaryTrendStats = ["avg", "med", "p(90)", "p(95)", "p(99)", "max"];

function integer(name, fallback, min, max) {
  const raw = __ENV[name];
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(name + " is outside its allowed range");
  }
  return value;
}

export function optionsFor(profile) {
  const vus = integer("TEST_VUS", 1, 1, 50);
  const seconds = integer("TEST_DURATION_S", 15, 5, 3600);
  const iterations = integer("ITERATIONS_PER_VU", 1, 1, 5);
  const auth = ["login", "cart", "checkout"].includes(profile);
  if (auth && vus > 5) throw new Error("Auth scenarios allow at most 5 VUs");

  let scenario = { executor: "constant-vus", vus, duration: seconds + "s" };
  if (auth) {
    scenario = { executor: "per-vu-iterations", vus, iterations, maxDuration: seconds + "s" };
  } else if (profile === "rate-limit") {
    const rate = integer("TEST_RPS", 1, 1, 60);
    scenario = {
      executor: "constant-arrival-rate", rate, timeUnit: "1s",
      preAllocatedVUs: vus, maxVUs: vus, duration: seconds + "s",
    };
  } else if (profile === "stress" || profile === "spike") {
    const stage = Math.max(1, Math.floor(seconds / 3)) + "s";
    const targets = profile === "stress" ? [Math.max(1, Math.floor(vus / 2)), vus, 0] : [1, vus, 1];
    scenario = {
      executor: "ramping-vus",
      startVUs: 1,
      stages: targets.map((target) => ({ duration: stage, target })),
    };
  }

  const business = Object.fromEntries(
    (auth
      ? {login: ["login"], cart: ["login", "cart", "cart_cleanup"],
        checkout: ["login", "cart", "checkout", "cart_cleanup", "order_cleanup"]}[profile]
          .concat(__ENV.TEST_COUPON_CODE && profile !== "login" ? ["coupon_validation"] : [])
          .concat(profile === "cart" && __ENV.TEST_CART_UPDATE === "true" ? ["cart_update"] : [])
      : profile === "rate-limit" ? [] : ["homepage", "listing", "search", "detail"])
      .map((name) => ["shop_business_success{transaction:" + name + "}", ["rate>=0.99"]])
  );
  const latencyNames = auth ? ["/api/auth/login", "/api/cart", "/api/orders"] :
    ["/", "/products", "/api/storefront/home", "/api/products", "/api/products search",
      "/api/products/suggestions", "/products/:slug", "/api/storefront/products/:slug"];
  const routeStats = Object.fromEntries(latencyNames.map((name) =>
    ["shop_route_latency{name:" + name + "}", ["p(99)>=0"]]));
  const applicableRouteStats = Object.fromEntries(Object.entries(routeStats).filter(([key]) =>
    (profile !== "rate-limit" || key === "shop_route_latency{name:/api/products}") &&
      (profile !== "login" || key === "shop_route_latency{name:/api/auth/login}") &&
      (profile !== "cart" || key !== "shop_route_latency{name:/api/orders}")));
  return {
    scenarios: { [profile]: { ...scenario, gracefulStop: "5s" } },
    summaryTrendStats,
    thresholds: profile === "rate-limit"
      ? { ...applicableRouteStats, ...(__ENV.EXPECT_429 === "true" ? { shop_http_429: ["rate>0"] } : {}),
          shop_http_5xx: ["rate==0"], shop_timeout: ["rate==0"], shop_connection_error: ["rate==0"] }
      : {
        ...business,
        ...applicableRouteStats,
        http_req_duration: ["p(95)<2000"],
        shop_http_5xx: [{ threshold: "rate<0.05", abortOnFail: true, delayAbortEval: "10s" }],
      },
    systemTags: ["status", "method", "name", "scenario", "expected_response", "error_code"],
  };
}

export function configFor(profile) {
  const base = (__ENV.BASE_URL || "").replace(/\/$/, "");
  const loopback = /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::[0-9]+)?$/.test(base);
  if (!loopback && (!/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?$/.test(base) ||
      __ENV.SAFETY_APPROVED_ORIGIN !== base)) {
    throw new Error("Use localhost or launch an approved HTTPS origin through the safety controller");
  }
  const runId = __ENV.RUN_ID || "";
  if (!/^[a-zA-Z0-9_-]{8,48}$/.test(runId)) throw new Error("RUN_ID must contain 8–48 safe characters");

  const config = { base, runId, slug: __ENV.PRODUCT_SLUG, product: __ENV.PRODUCT_ID, variant: __ENV.PRODUCT_VARIANT_ID };
  if (__ENV.TEST_CART_UPDATE === "true") {
    if (profile !== "cart" || base !== localFixtureOrigin) {
      throw new Error("TEST_CART_UPDATE is restricted to the Docker Local Staging cart profile");
    }
    config.cartUpdate = true;
  }
  if (!["login", "cart", "checkout"].includes(profile)) return config;

  const accounts = __ENV.TEST_ACCOUNTS_JSON
    ? JSON.parse(__ENV.TEST_ACCOUNTS_JSON)
    : [{ email: __ENV.TEST_EMAIL, password: __ENV.TEST_PASSWORD }];
  const vus = integer("TEST_VUS", 1, 1, 5);
  if (!Array.isArray(accounts) || accounts.length < vus ||
      accounts.some((account) => !account || typeof account.email !== "string" || !account.email.trim() ||
        typeof account.password !== "string" || !account.password) ||
      new Set(accounts.map((account) => account.email.trim().toLowerCase())).size !== accounts.length) {
    throw new Error("Supply distinct authorized accounts, one per VU");
  }
  config.accounts = accounts;
  config.vus = vus;
  config.iterations = integer("ITERATIONS_PER_VU", 1, 1, 5);

  if (profile === "cart" || profile === "checkout") {
    if (__ENV.ALLOW_WRITES !== "true" || __ENV.FIXTURE_ORIGIN !== base ||
        !config.slug || !config.variant) {
      throw new Error("Writes require ALLOW_WRITES=true, a matching FIXTURE_ORIGIN, PRODUCT_SLUG and PRODUCT_VARIANT_ID");
    }
  }
  config.stockReserve = integer("STOCK_RESERVE", 1, 1, 100000);
  if (profile === "checkout" && (__ENV.PLACE_ORDER !== "true" || !__ENV.TEST_RECEIVER_PHONE)) {
    throw new Error("Checkout requires PLACE_ORDER=true and a designated test receiver phone");
  }
  return config;
}
