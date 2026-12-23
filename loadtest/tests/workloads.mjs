import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const executions = { vu: { idInTest: 1 }, scenario: { iterationInTest: 0 } };
const accounts = [{ email: "vu-a@example.invalid", password: "fixture-a" },
  { email: "vu-b@example.invalid", password: "fixture-b" }];
const carts = new Map(accounts.map((entry) => [entry.email, []]));
const orders = new Map();
const calls = [];
const rates = [];
const output = [];
let session;
let finishedCheckouts = 0;
let nextResult;

const http = {
  cookieJar: () => ({ clear: () => { session = undefined; } }),
  request(method, url, payload) {
    const route = new URL(url).pathname;
    const data = payload === null ? null : JSON.parse(payload);
    calls.push([method, route, session, data]);
    const reply = (status, body, error_code) => ({ status, error_code, timings: { duration: 1 }, json: () => body });
    if (nextResult) {
      const response = nextResult;
      nextResult = null;
      return reply(response.status, null, response.error_code);
    }
    if (route === "/api/auth/login") {
      session = accounts.find((account) => account.email === data.email && account.password === data.password)?.email;
      return reply(session ? 200 : 401, {});
    }
    if (route === "/api/auth/me") return reply(200, { user: { email: session } });
    if (route.startsWith("/api/storefront/products/")) {
      return reply(200, { product: { id: "product", slug: "sample", variants: [{ id: "variation", stock: 3 }] } });
    }
    if (route === "/api/cart" && method === "GET") return reply(200, { items: [...carts.get(session)] });
    if (route === "/api/cart" && method === "POST") {
      const item = { id: "cart-" + session, ...data };
      carts.get(session).push(item);
      return reply(201, { items: [item] });
    }
    if (route.startsWith("/api/cart/") && method === "PATCH") {
      const id = decodeURIComponent(route.slice("/api/cart/".length));
      const item = carts.get(session)?.find((entry) => entry.id === id);
      assert(item, "only the current customer's own fixture item may be updated");
      item.quantity = data.quantity;
      return reply(200, { success: true });
    }
    if (route.startsWith("/api/cart/") && method === "DELETE") {
      assert.equal(decodeURIComponent(route.slice("/api/cart/".length)), "cart-" + session);
      carts.set(session, []);
      return reply(200, { success: true });
    }
    if (route === "/api/orders" && method === "POST") {
      const order = { id: "order-" + session, note: data.note, owner: session };
      assert.equal(data.idempotencyKey, order.note);
      orders.set(order.id, order);
      carts.set(session, []);
      return reply(201, { order });
    }
    if (route.endsWith("/cancel")) {
      const order = orders.get(decodeURIComponent(route.split("/")[3]));
      assert.equal(order.owner, session);
      finishedCheckouts++;
      return reply(200, { success: true });
    }
    if (route === "/api/products") return reply(200, { products: [{ slug: "sample" }] });
    if (route === "/api/products/suggestions") return reply(200, { suggestions: [] });
    if (["/", "/products", "/products/sample", "/api/storefront/home"].includes(route)) return reply(200, {});
    throw new Error("Unexpected modeled route: " + route);
  },
};

async function load(script, settings) {
  const publicCases = await fs.readFile(path.join(root, "production-cases.json"), "utf8");
  const context = vm.createContext({
    __ENV: { BASE_URL: "http://127.0.0.1:8080", RUN_ID: "unit-run-id", ...settings },
    open: (file) => { assert.equal(file, "./production-cases.json"); return publicCases; },
    console: { info: (entry) => output.push(JSON.parse(entry)) },
  });
  const modules = new Map();
  async function module(id) {
    if (modules.has(id)) return modules.get(id);
    const exports = {
      "k6/http": { default: http },
      "k6/execution": { default: executions },
      "k6/metrics": { Trend: class { add() {} }, Rate: class { constructor(name) { this.name = name; } add(value, tags) { rates.push([this.name, value, tags]); } }, Counter: class { add() {} } },
      k6: { sleep: () => {} },
    }[id];
    const value = exports
      ? new vm.SyntheticModule(Object.keys(exports), function () {
        for (const [key, item] of Object.entries(exports)) this.setExport(key, item);
      }, { context, identifier: id })
      : new vm.SourceTextModule(await fs.readFile(id, "utf8"), { context, identifier: id });
    modules.set(id, value);
    return value;
  }
  const entry = await module(path.join(root, script));
  await entry.link((name, ref) => module(name.startsWith(".") ? path.resolve(path.dirname(ref.identifier), name) : name));
  await entry.evaluate();
  return entry.namespace;
}

const settings = {
  TEST_ACCOUNTS_JSON: JSON.stringify(accounts),
  TEST_VUS: "2",
  FIXTURE_ORIGIN: "http://127.0.0.1:8080",
  PRODUCT_SLUG: "sample", PRODUCT_ID: "product", PRODUCT_VARIANT_ID: "variation",
};
const login = await load("auth-and-checkout.js", settings);
login.setup();
login.default();
assert(!calls.some(([method, route]) => method === "POST" && /^\/api\/(orders|cart)/.test(route)));

const badCart = await load("auth-and-checkout.js", { ...settings, AUTH_PROFILE: "cart" });
assert.throws(() => badCart.setup(), /ALLOW_WRITES/);
const checkoutDisabled = await load("auth-and-checkout.js", { ...settings, AUTH_PROFILE: "checkout", ALLOW_WRITES: "true" });
assert.throws(() => checkoutDisabled.setup(), /PLACE_ORDER/);
const duplicate = await load("auth-and-checkout.js", { ...settings, TEST_ACCOUNTS_JSON: JSON.stringify([accounts[0], accounts[0]]) });
assert.throws(() => duplicate.setup(), /distinct/);
const external = await load("browse-and-search.js", { BASE_URL: "https://example.invalid" });
assert.throws(() => external.setup(), /safety controller/);

const cart = await load("auth-and-checkout.js", { ...settings, AUTH_PROFILE: "cart", ALLOW_WRITES: "true" });
cart.setup();
cart.default();
executions.vu.idInTest = 2;
cart.default();
assert.deepEqual(Array.from(carts.values()), [[], []]);
const addCalls = calls.filter(([method, route]) => method === "POST" && route === "/api/cart");
assert.deepEqual(addCalls.map((call) => call[2]), accounts.map((account) => account.email));
assert(!calls.some(([method]) => method === "PATCH"));

const updateSettings = {
  ...settings, AUTH_PROFILE: "cart", ALLOW_WRITES: "true", TEST_CART_UPDATE: "true",
};
const updateWrongOrigin = await load("auth-and-checkout.js", updateSettings);
assert.throws(() => updateWrongOrigin.setup(), /Docker Local Staging/);
const updateCart = await load("auth-and-checkout.js", {
  ...updateSettings, BASE_URL: "http://127.0.0.1:18188", FIXTURE_ORIGIN: "http://127.0.0.1:18188",
});
assert.deepEqual(Array.from(updateCart.options.thresholds["shop_business_success{transaction:cart_update}"]), ["rate>=0.99"]);
updateCart.setup();
const firstUpdateRate = rates.length;
executions.vu.idInTest = 1;
updateCart.default();
executions.vu.idInTest = 2;
updateCart.default();
const patchCalls = calls.filter(([method]) => method === "PATCH");
assert.deepEqual(patchCalls.map((call) => [call[2], call[3].quantity]), accounts.map((account) => [account.email, 2]));
assert.deepEqual(rates.slice(firstUpdateRate)
  .filter(([, , tags]) => tags?.transaction === "cart_update").map(([, value]) => value), [true, true]);
assert.deepEqual(Array.from(carts.values()), [[], []]);


const checkout = await load("auth-and-checkout.js", {
  ...settings, AUTH_PROFILE: "checkout", ALLOW_WRITES: "true", PLACE_ORDER: "true", TEST_RECEIVER_PHONE: "0900000000",
});
checkout.setup();
checkout.default();
assert.equal(finishedCheckouts, 1);
assert.equal(output[0].orderId, "order-" + accounts[1].email);

for (const name of ["browse-and-search", "load-test", "stress-test", "spike-test", "soak-test", "rate-limit-test"]) {
  const workload = await load(name + ".js", settings);
  assert(workload.options.summaryTrendStats.includes("p(99)"));
  workload.default(workload.setup());
  const summary = JSON.parse(workload.handleSummary({
    metrics: { http_req_duration: { values: { avg: 4, "p(95)": 8, "p(99)": 12 } }, http_reqs: { values: { rate: 16 } } },
  }).stdout);
  assert.equal(summary.http_duration_ms.p99, 12);
  assert.equal(summary.metrics.requests.rate, 16);
}

const rateProbe = await load("rate-limit-test.js", {});
for (const [status, error_code, type] of [[429, 0, "shop_http_429"], [404, 0, "shop_http_4xx_other"],
  [503, 0, "shop_http_5xx"], [0, 1050, "shop_timeout"], [0, 1212, "shop_connection_error"]]) {
  nextResult = { status, error_code };
  rateProbe.default(rateProbe.setup());
  assert(rates.slice(-6).some(([name, value]) => name === type && value));
}
const demoTarget = "http://127.0.0.1:18189";
const demo = await load("production-read.js", {
  BASE_URL: demoTarget, SAFETY_APPROVED_ORIGIN: demoTarget, TEST_RPS: "1",
  TEST_DURATION_S: "15", TEST_VUS: "1", PROD_REQUEST_CAP: "15", SUMMARY_PATH: "/tmp/demo-summary.json",
});
const demoRequests = [];
let demoStatus = 200;
let demoErrorCode;
let demoHeaders = { "Content-Type": "application/json" };
http.get = (url) => {
  demoRequests.push(url);
  return { status: demoStatus, headers: demoHeaders, error_code: demoErrorCode };
};
executions.test = { abort: (reason) => { throw new Error(reason); } };
executions.scenario.iterationInTest = 14;
demo.default();
executions.scenario.iterationInTest = 15;
demo.default();
assert.deepEqual(demoRequests, [demoTarget + "/api/products?limit=12"]);
executions.scenario.iterationInTest = 0;
for (const [status, reason] of [
  [403, /denied access or reported a challenge/],
  [429, /Unexpected HTTP outcome: 429/],
  [503, /Unexpected HTTP outcome: 503/],
  [0, /Unexpected HTTP outcome: 0/],
]) {
  const before = demoRequests.length;
  demoStatus = status;
  assert.throws(() => demo.default(), reason);
  assert.equal(demoRequests.length, before + 1);
}
demoErrorCode = 1050;
assert.throws(() => demo.default(), /Unexpected HTTP outcome: 0/);
demoStatus = 200;
demoHeaders = { "Cf-Mitigated": "challenge", "Content-Type": "application/json" };
assert.throws(() => demo.default(), /denied access or reported a challenge/);
const productionSummary = JSON.parse(demo.handleSummary({ state: { testRunDurationMs: 15000 }, metrics: {
  http_req_duration: { values: { avg: 4, "p(50)": 3, "p(90)": 7, "p(95)": 8, "p(99)": 11, max: 12 } },
  production_timeout: { values: { count: 1 } },
  production_network: { values: { count: 1 } },
} })["/tmp/demo-summary.json"]);
assert.deepEqual(productionSummary.http_duration_ms, { avg: 4, p50: 3, p90: 7, p95: 8, p99: 11, max: 12 });
assert.equal(productionSummary.http_timeout, 1);
assert.equal(productionSummary.http_status.network, 1);

console.log("Workload, account isolation, write gates, cleanup, metric classification and p99 summary fixtures passed");

const productCases = JSON.parse(await fs.readFile(path.join(root, "production-cases.json"), "utf8"));
for (const [route, expected] of Object.entries(productCases)) {
  const workload = await load("production-read.js", {
    BASE_URL: demoTarget, SAFETY_APPROVED_ORIGIN: demoTarget, TEST_RPS: "1",
    TEST_DURATION_S: "5", TEST_VUS: "1", PROD_REQUEST_CAP: "5", PROD_READ_PATH: route,
    SUMMARY_PATH: "/tmp/product-summary.json",
  });
  const valid = {
    "product-detail": { product: { id: expected.product_id, slug: expected.slug,
      name: "Product", basePrice: 100, variants: [{ size: "42", stock: 1 }] } },
    "search-name": { products: [{ id: expected.product_id }] },
    "search-brand": { products: [{ brand: { slug: expected.brand } }] },
    "search-empty": { products: [], pagination: { total: 0 } },
  }[expected.name];
  executions.scenario.iterationInTest = 0;
  http.get = (url) => {
    assert.equal(url, demoTarget + route);
    return { status: 200, headers: { "Content-Type": "application/json" }, json: () => valid };
  };
  workload.default();
  http.get = () => ({ status: 200, headers: { "Content-Type": "application/json" }, json: () => ({ products: [{}] }) });
  assert.throws(() => workload.default(), /approved evidence/);
}
