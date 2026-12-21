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
const login = await admin("/api/auth/login", { method: "POST", json: credentials });
assert.equal(login.status, 200);
const settings = (await (await admin("/api/admin/settings")).json()).settings;
const category = (await (await admin("/api/admin/categories")).json()).categories[0];
const brand = (await (await admin("/api/admin/brands")).json()).brands[0];
const fixtureProducts = [];
const setShipping = async (fee, threshold) => {
  const response = await admin("/api/admin/settings", { method: "PUT", json: { settings: [
    { key: "shipping_fee", value: fee, group: "shipping" },
    { key: "free_shipping_threshold", value: threshold, group: "shipping" },
  ] } });
  assert.equal(response.status, 200);
};
const setActive = async (id, isActive) => {
  assert.equal((await admin(`/api/admin/products/${id}`, { method: "PATCH", json: { isActive } })).status, 200);
};
async function product(name) {
  const response = await admin("/api/admin/products", { method: "POST", json: {
    name, description: "Sản phẩm giả lập cho kiểm thử Phase 01", gender: "UNISEX", basePrice: 100000,
    categoryId: category.id, brandId: brand.id, images: [{ url: "/images/shoes/sneaker-01.jpg" }],
    variants: [{ sku: randomUUID(), size: "40", color: "Trắng", stock: 5 }],
  } });
  assert.equal(response.status, 201);
  const { product: value } = await response.json();
  fixtureProducts.push(value);
  return value;
}

const profile = mkdtempSync(path.join(tmpdir(), "t16-phase01-chrome-"));
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
  `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
  "--disable-background-networking", "--disable-component-update", "--disable-sync",
  "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "about:blank",
], { stdio: "ignore", windowsHide: true });
let socket;
let failures = 0;
try {
  let port;
  for (let attempt = 0; attempt < 60 && !port; attempt++) {
    try { port = Number(readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]); } catch {}
    if (!port) await pause(250);
  }
  assert.ok(port);
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(tabs.find((tab) => tab.type === "page").webSocketDebuggerUrl);
  const pending = new Map();
  let serial = 0;
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    const callback = pending.get(message.id);
    if (callback) callback(message);
  });
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  function call(method, params = {}) {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, 10000);
      pending.set(id, (message) => {
        clearTimeout(timer);
        pending.delete(id);
        if (message.error) reject(new Error(`${method} failed`));
        else resolve(message.result);
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error("Browser evaluation failed");
    return result.result.value;
  }
  async function wait(expression, message) {
    for (let attempt = 0; attempt < 80; attempt++) {
      if (await evaluate(expression).catch(() => false)) return;
      await pause(200);
    }
    throw new Error(message);
  }
  async function visit(route) {
    await call("Page.navigate", { url: origin + route });
    await wait(`document.readyState === "complete" && location.pathname === ${JSON.stringify(route)} && !!document.querySelector("h1")`, `Page did not render: ${route}`);
  }
  const click = async (label) => assert.ok(await evaluate(`(() => {
    const button = [...document.querySelectorAll("button")].find(b => b.textContent.includes(${JSON.stringify(label)}) && !b.disabled);
    if (!button) return false; button.click(); return true;
  })()`), `Button not ready: ${label}`);
  const screenshot = async (name) => {
    const { data } = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    writeFileSync(`docs/task1-task6/phase-01/evidence/${name}.png`, Buffer.from(data, "base64"));
  };
  const check = async (name, run) => {
    try {
      await run();
      console.log(`PASS ${name}`);
    } catch (error) {
      failures++;
      console.log(`FAIL ${name}: ${error.message}`);
    }
  };

  await call("Page.enable");
  await call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const nonce = randomUUID().slice(0, 7);
  const unavailable = await product(`Giày thử ngừng bán ${nonce}`);
  const available = await product(`Giày thử còn hàng ${nonce}`);
  await visit("/products");
  for (const variantId of [unavailable.variants[0].id, available.variants[0].id]) {
    assert.equal(await evaluate(`fetch("/api/cart", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ variantId: ${JSON.stringify(variantId)}, quantity: 1 }) }).then(r => r.status)`), 201);
  }
  await setActive(unavailable.id, false);
  await check("W01 mixed cart shows blocked item and explicit removal enables checkout", async () => {
    await visit("/cart");
    await wait(`document.body.innerText.includes("không còn bán. Hãy xóa khỏi giỏ.")`, "Unavailable item is not visible");
    assert.ok(await evaluate(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("Tiến hành thanh toán"))?.disabled`));
    await screenshot("W01-mixed-cart");
    assert.ok(await evaluate(`(() => {
      let row = [...document.querySelectorAll("p")].find(p => p.textContent.includes("không còn bán. Hãy xóa khỏi giỏ."))?.parentElement;
      while (row && !row.querySelector('button[aria-label="Xóa sản phẩm"]')) row = row.parentElement;
      if (!row) return false;
      row.querySelector('button[aria-label="Xóa sản phẩm"]').click(); return true;
    })()`));
    await wait(`[...document.querySelectorAll("button")].some(b => b.textContent.includes("Tiến hành thanh toán") && !b.disabled)`, "Checkout did not recover after removing item");
    assert.equal(await evaluate(`fetch("/api/cart").then(r => r.json()).then(c => c.items.length)`), 1);
  });

  let orderCode;
  await check("W02 browser re-confirms a changed shipping quote, then receipt matches", async () => {
    await setShipping("47000", "9000000");
    await visit("/shipping-policy");
    assert.ok(await evaluate(`document.body.innerText.includes("trước giảm giá") && !document.body.innerText.includes("1.500.000")`));
    await visit("/checkout");
    await wait(`document.body.innerText.includes("47.000") && !!document.querySelector('input[name=receiverName]')`, "Initial 47,000 VND quote missing");
    const fields = {
      receiverName: "Khách giả lập Phase 01", receiverPhone: "0912345678", receiverEmail: "fixture@qa.invalid",
      shippingAddress: "123 Duong Thu Nghiem", ward: "Phuong Demo", province: "Tinh Demo",
    };
    await evaluate(`(() => { for (const [name, value] of Object.entries(${JSON.stringify(fields)})) {
      const input = document.querySelector("input[name=" + name + "]");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    } })()`);
    await setShipping("53000", "9000000");
    await click("Xác nhận đặt hàng");
    await wait(`location.pathname === "/checkout" && document.body.innerText.includes("Vui lòng xác nhận lại tổng tiền") && document.body.innerText.includes("153.000")`, "Stale quote was not presented for reconfirmation");
    await screenshot("W02-quote-reconfirmation");
    await click("Xác nhận đặt hàng");
    await wait(`location.pathname === "/checkout/success" && document.body.innerText.includes("153.000") && document.body.innerText.includes("53.000")`, "Receipt did not match confirmed amount");
    orderCode = await evaluate(`new URLSearchParams(location.search).get("code")`);
    assert.ok(orderCode);
  });

  await check("W03 admin updates delivery separately and explicitly confirms COD in the browser", async () => {
    assert.ok(orderCode, "Guest order not available");
    const listed = await (await admin(`/api/admin/orders?q=${encodeURIComponent(orderCode)}`)).json();
    const order = listed.orders.find((row) => row.orderCode === orderCode);
    assert.ok(order);
    assert.equal(await evaluate(`fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(${JSON.stringify(credentials)}) }).then(r => r.status)`), 200);
    await visit(`/admin/orders/${order.id}`);
    for (const status of ["CONFIRMED", "PREPARING", "SHIPPING", "DELIVERED"]) {
      await wait(`!!document.querySelector('select option[value="${status}"]')`, "Delivery option not available");
      await evaluate(`(() => {
        const select = document.querySelector("select");
        select.value = ${JSON.stringify(status)};
        select.dispatchEvent(new Event("change", { bubbles: true }));
      })()`);
      await click("Lưu trạng thái đơn hàng");
      await wait(`document.querySelector("select option:first-child")?.value === ${JSON.stringify(status)}`, "Delivery state not saved");
    }
    const orderRoute = `/api/admin/orders/${order.id}`;
    assert.equal((await (await admin(orderRoute)).json()).order.paymentStatus, "UNPAID");
    await screenshot("W03-cod-before-collection");
    await click("Xác nhận đã thu");
    await wait(`![...document.querySelectorAll("button")].some(b => b.textContent.includes("Xác nhận đã thu"))`, "Collection state did not update");
    const paid = (await (await admin(orderRoute)).json()).order;
    assert.equal(paid.paymentStatus, "PAID");
    assert.equal(paid.payments[0].status, "PAID");
    await screenshot("W03-cod-after-collection");
  });

  await check("W04 admin form updates the fixture variant and preserves its identity", async () => {
    await visit(`/admin/products/${available.id}/edit`);
    await pause(400);
    assert.ok(await evaluate(`(() => {
      const input = [...document.querySelectorAll("label")].find(l => l.textContent.includes("Tồn kho *"))?.parentElement.querySelector("input");
      if (!input) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "7");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`));
    await evaluate(`[...document.querySelectorAll("label")].find(l => l.textContent.includes("Tồn kho *"))?.scrollIntoView({ block: "center" })`);
    await screenshot("W04-edit-variant");
    await click("Lưu thay đổi sản phẩm");
    await wait(`location.pathname === "/admin/products"`, "Product form did not save");
    const saved = (await (await admin(`/api/admin/products/${available.id}`)).json()).product;
    assert.equal(saved.variants[0].id, available.variants[0].id);
    assert.equal(saved.variants[0].sku, available.variants[0].sku);
    assert.equal(saved.variants[0].stock, 7);
  });
  console.log(`PHASE01 BROWSER passed=${4 - failures} failed=${failures}`);
  if (failures) process.exitCode = 1;
} finally {
  socket?.close();
  chrome.kill();
  await setShipping(settings.shipping_fee, settings.free_shipping_threshold);
  for (const saved of fixtureProducts) await setActive(saved.id, false);
}
