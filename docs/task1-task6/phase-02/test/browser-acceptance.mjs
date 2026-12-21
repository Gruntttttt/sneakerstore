import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fixtureClient } from "../../phase-00/test/website-smoke.mjs";

const origin = "http://127.0.0.1:13006";
const admin = fixtureClient();
const credentials = { email: process.env.QA_ADMIN_EMAIL, password: process.env.QA_ADMIN_PASSWORD };
assert.equal((await admin("/api/auth/login", { method: "POST", json: credentials })).status, 200);
const [brand, category] = await Promise.all([
  admin("/api/admin/brands").then((r) => r.json()).then((r) => r.brands[0]),
  admin("/api/admin/categories").then((r) => r.json()).then((r) => r.categories[0]),
]);
const runId = randomUUID().slice(0, 8);
const profile = mkdtempSync(path.join(tmpdir(), "t16-phase02-chrome-"));
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
  `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
  "--disable-component-update", "--disable-sync", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "about:blank",
], { stdio: "ignore", windowsHide: true });

let ws;
let failures = 0;
let count = 0;
let a;
let b;
let receipt;
let uploaded;
let couponId;
let productDeleted = false;
try {
  let port;
  for (let attempt = 0; attempt < 60 && !port; attempt++) {
    try { port = Number(readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]); } catch {}
    if (!port) await pause(200);
  }
  assert.ok(port, "No local DevTools port");
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(tabs.find((tab) => tab.type === "page").webSocketDebuggerUrl);
  let serial = 0;
  let intercept;
  const pending = new Map();
  ws.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    const callback = pending.get(message.id);
    if (callback) callback(message);
    if (message.method === "Fetch.requestPaused") {
      const { requestId } = message.params;
      if (intercept?.(message.params)) {
        void call("Fetch.failRequest", { requestId, errorReason: "Failed" }).catch(() => {});
      } else {
        void call("Fetch.continueRequest", { requestId }).catch(() => {});
      }
    }
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  function call(method, params = {}) {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(method + " timed out")); }, 10000);
      pending.set(id, (reply) => {
        clearTimeout(timer); pending.delete(id);
        if (reply.error) reject(new Error(method + " failed")); else resolve(reply.result);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const reply = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (reply.exceptionDetails) throw new Error("Chrome evaluation failed");
    return reply.result.value;
  }
  async function wait(expression, label) {
    for (let attempt = 0; attempt < 70; attempt++) {
      if (await evaluate(expression).catch(() => false)) return;
      await pause(200);
    }
    throw new Error(label);
  }
  async function visit(route) {
    await call("Page.navigate", { url: origin + route });
    await wait(`document.readyState === "complete" && location.pathname === ${JSON.stringify(route.split("?")[0])} && !!document.querySelector("h1")`, `Page did not render: ${route}`);
  }
  async function click(label) {
    const expression = `[...document.querySelectorAll("button")].find(b => b.textContent.includes(${JSON.stringify(label)}) && !b.disabled)`;
    await wait(`!!(${expression})`, "Button not enabled: " + label);
    await evaluate(`(${expression}).click()`);
  }
  async function screenshot(name) {
    const { data } = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    writeFileSync(`docs/task1-task6/phase-02/evidence/${name}.png`, Buffer.from(data, "base64"));
  }
  async function check(name, work) {
    count++;
    try { await work(); console.log("PASS " + name); }
    catch (error) { failures++; console.log("FAIL " + name + ": " + error.message); }
    finally { intercept = undefined; await call("Fetch.disable").catch(() => {}); }
  }
  async function createProduct(label, basePrice, priceOverride, second = false) {
    const response = await admin("/api/admin/products", { method: "POST", json: {
      name: `Phase02 ${runId} ${label}`, description: "Sản phẩm giả lập dành cho kiểm thử",
      gender: "UNISEX", basePrice, brandId: brand.id, categoryId: category.id,
      images: [{ url: "/images/shoes/sneaker-01.jpg" }],
      variants: [
        { sku: randomUUID(), size: "40", color: "Đen", stock: 5, priceOverride },
        ...(second ? [{ sku: randomUUID(), size: "41", color: "Đen", stock: 5, priceOverride: 210000 }] : []),
      ],
    } });
    assert.equal(response.status, 201);
    return (await response.json()).product;
  }
  async function setImage(id, url) {
    const current = (await (await admin(`/api/admin/products/${id}`)).json()).product;
    assert.equal((await admin(`/api/admin/products/${id}`, { method: "PATCH", json: {
      ...current, images: [{ url }], seoTitle: current.seoTitle ?? undefined, seoDescription: current.seoDescription ?? undefined,
      shortDesc: current.shortDesc ?? undefined,
    } })).status, 200);
  }

  await call("Page.enable");
  await call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  a = await createProduct("Biến thể", 310000, 100000, true);
  b = await createProduct("Giá gốc", 150000, null);

  await check("W07 catalog visual price, range marker, ascending filter and selected variant amount", async () => {
    await visit(`/products?q=Phase02%20${runId}&sort=price_asc&minPrice=100000&maxPrice=150000`);
    await wait(`document.querySelectorAll("article").length === 2`, "Catalog fixture not rendered");
    const articles = await evaluate(`[...document.querySelectorAll("article")].map(a => a.innerText)`);
    assert.ok(articles[0].includes("Từ 100.000") && articles[1].includes("150.000"));
    await screenshot("W07-catalog");
    await visit(`/products/${a.slug}`);
    await click("41");
    await wait(`document.body.innerText.includes("210.000")`, "Selected variant amount absent");
  });

  await check("W08 upload, image visibility and historical snapshot", async () => {
    await visit("/login");
    assert.equal(await evaluate(`fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(${JSON.stringify(credentials)}) }).then(r => r.status)`), 200);
    uploaded = await evaluate(`(async () => {
      const photo = await (await fetch("/images/shoes/sneaker-01.jpg")).blob();
      const form = new FormData(); form.append("file", photo, "test.jpg");
      const res = await fetch("/api/upload", {method:"POST", body:form});
      return res.ok ? (await res.json()).url : null;
    })()`);
    assert.match(uploaded, /^\/uploads\//);
    await setImage(a.id, uploaded);
    await visit(`/products/${a.slug}`);
    await wait(`[...document.images].some(img => img.getAttribute("src") === ${JSON.stringify(uploaded)} && img.naturalWidth > 0)`, "Fixture upload not displayed");
    await call("Network.clearBrowserCookies");
  });

  await check("W05 dropped a committed response and recovered the same guest order after refreshing", async () => {
    await visit(`/products/${a.slug}`);
    assert.equal(await evaluate(`fetch("/api/cart", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ variantId: ${JSON.stringify(a.variants[0].id)} }) }).then(r => r.status)`), 201);
    await visit("/checkout");
    await wait(`document.body.innerText.includes("Tổng thanh toán") && !!document.querySelector("input[name=receiverName]")`, "Checkout fixture not ready");
    const fields = { receiverName: "Người thử Phase 02", receiverPhone: "0912345678", receiverEmail: "phase02-browser@qa.invalid",
      shippingAddress: "123 Duong Thu Nghiem", ward: "Phuong Demo", province: "Tinh Demo" };
    await evaluate(`(() => { for (const [name, value] of Object.entries(${JSON.stringify(fields)})) {
      const input = document.querySelector("input[name=" + name + "]");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    } })()`);
    let dropped = false;
    intercept = (event) => {
      if (!dropped && event.request.method === "POST" && event.responseStatusCode === 201) { dropped = true; return true; }
      return false;
    };
    await call("Fetch.enable", { patterns: [{ urlPattern: origin + "/api/orders", requestStage: "Response" }] });
    await click("Xác nhận đặt hàng");
    await wait(`document.body.innerText.includes("Không nhận được phản hồi đặt hàng")`, "Lost-response message not shown");
    assert.equal(dropped, true);
    await screenshot("W05-lost-response");
    await call("Fetch.disable");
    await call("Page.reload");
    await wait(`location.pathname === "/checkout/success" && document.body.innerText.includes("Đặt hàng thành công")`, "Refresh did not recover the order");
    receipt = await evaluate(`new URLSearchParams(location.search).get("code")`);
    assert.ok(receipt);
    await screenshot("W05-refresh-receipt");
  });

  await check("W08 missing media fallback, soft delete and retained order image", async () => {
    assert.ok(receipt && uploaded);
    const missing = `/uploads/missing-phase02-${runId}.jpg`;
    await setImage(a.id, missing);
    await visit(`/products/${a.slug}`);
    await wait(`document.body.innerText.includes("Ảnh chưa có")`, "Missing media fallback absent");
    await screenshot("W08-missing-image");
    assert.equal((await admin(`/api/admin/products/${a.id}`, { method: "DELETE" })).status, 200);
    productDeleted = true;
    assert.equal((await fetch(`${origin}/api/storefront/products/${a.slug}`)).status, 404);
    const stored = await evaluate(`fetch("/api/storefront/orders/by-code/" + ${JSON.stringify(receipt)}).then(r => r.json())`);
    assert.equal(stored.order.items[0].productImage, uploaded);
    assert.equal((await fetch(origin + uploaded)).status, 200);
  });

  await check("W08 mobile login distinguishes HTTP failure and retains input", async () => {
    await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await visit("/login");
    await evaluate(`(() => { for (const [name, value] of Object.entries({email:"ui-fixture@qa.invalid", password:"FixtureOnly7!"})) {
      const input = document.querySelector("input[name=" + name + "]");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    } })()`);
    intercept = (event) => event.request.method === "POST";
    await call("Fetch.enable", { patterns: [{ urlPattern: origin + "/api/auth/login", requestStage: "Request" }] });
    await click("Đăng nhập");
    await wait(`document.body.innerText.includes("Không thể kết nối máy chủ")`, "Network error not visible");
    assert.equal(await evaluate(`document.querySelector("input[name=email]").value`), "ui-fixture@qa.invalid");
    await screenshot("W08-mobile-login-error");
  });

  await check("W08 admin coupon list retries errors, edit works and failed delete does not show success", async () => {
    await call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    assert.equal(await evaluate(`fetch("/api/auth/login", { method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify(${JSON.stringify(credentials)}) }).then(r=>r.status)`), 200);
    const couponCode = `PH02-${runId.toUpperCase()}`;
    const created = await admin("/api/admin/coupons", { method: "POST", json: {
      code: couponCode, type: "PERCENTAGE", value: 17,
      startsAt: new Date(Date.now() - 3600000).toISOString(), expiresAt: new Date(Date.now() + 86400000).toISOString(),
    } });
    assert.equal(created.status, 201);
    couponId = (await created.json()).coupon.id;
    intercept = () => true;
    await call("Fetch.enable", { patterns: [{ urlPattern: origin + "/api/admin/coupons", requestStage: "Request" }] });
    await visit("/admin/coupons");
    await wait(`!!document.querySelector('[role="alert"]') && document.body.innerText.includes("Thử lại")`, "Admin list error hidden");
    await call("Fetch.disable");
    await click("Thử lại");
    await wait(`document.body.innerText.includes(${JSON.stringify(couponCode)})`, "Retry did not load coupon");
    const row = `[...document.querySelectorAll("tr")].find(r=>r.innerText.includes(${JSON.stringify(couponCode)}))`;
    await evaluate(`(${row}).querySelector("button.underline").click()`);
    await click("Lưu mã giảm giá");
    await wait(`document.body.innerText.includes("Đã cập nhật mã")`, "Editing confirmation missing");
    await wait(`!!(${row})`, "Edited coupon did not reload");
    intercept = (event) => event.request.method === "DELETE";
    await call("Fetch.enable", { patterns: [{ urlPattern: origin + "/api/admin/coupons/" + couponId, requestStage: "Request" }] });
    const deletion = wsDialog(ws, call);
    await evaluate(`setTimeout(() => (${row}).querySelector('[aria-label="Xóa mã giảm giá"]').click(), 0); true`);
    await deletion;
    await wait(`document.body.innerText.includes("Không thể kết nối máy chủ")`, "Delete error did not show");
    assert.ok(await evaluate(`!!(${row}) && !document.body.innerText.includes("Đã xóa mã giảm giá")`));
    await screenshot("W08-admin-failed-delete");
    await visit("/admin");
    await wait(`document.body.innerText.includes("Đơn hàng theo trạng thái")`, "Dashboard states absent");
    await click("Số đơn");
    await wait(`document.body.innerText.includes("Biểu đồ đơn hàng")`, "Order series missing");
    await screenshot("W08-dashboard-orders");
  });
  console.log(`PHASE02 BROWSER passed=${count - failures} failed=${failures}`);
  if (failures) process.exitCode = 1;
} finally {
  ws?.close();
  chrome.kill();
  if (couponId) await admin(`/api/admin/coupons/${couponId}`, { method: "DELETE" });
  if (a && !productDeleted) await admin(`/api/admin/products/${a.id}`, { method: "PATCH", json: { isActive: false } });
  if (b) await admin(`/api/admin/products/${b.id}`, { method: "PATCH", json: { isActive: false } });
}

function wsDialog(ws, call) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { ws.removeEventListener("message", listen); reject(new Error("Confirm dialog did not open")); }, 5000);
    function listen({ data }) {
      if (JSON.parse(data).method !== "Page.javascriptDialogOpening") return;
      clearTimeout(timer);
      ws.removeEventListener("message", listen);
      call("Page.handleJavaScriptDialog", { accept: true }).then(resolve, reject);
    }
    ws.addEventListener("message", listen);
  });
}
