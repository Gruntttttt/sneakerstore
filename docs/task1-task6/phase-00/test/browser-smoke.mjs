import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";

const origin = "http://127.0.0.1:13006";
const profile = mkdtempSync(path.join(tmpdir(), "t16-chrome-"));
const binary = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const chrome = spawn(binary, [
  "--headless=new", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
  `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
  "--disable-background-networking", "--disable-component-update", "--disable-sync",
  "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "about:blank",
], { stdio: "ignore", windowsHide: true });
let ws;
try {
  let port;
  for (let attempt = 0; attempt < 60 && !port; attempt++) {
    try { port = Number(readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]); } catch {}
    if (!port) await pause(250);
  }
  assert.ok(port, "Headless browser did not expose a local DevTools port");
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(tabs.find((tab) => tab.type === "page").webSocketDebuggerUrl);
  const pending = new Map();
  let serial = 0;
  ws.addEventListener("message", ({ data }) => {
    const payload = JSON.parse(data);
    const response = pending.get(payload.id);
    if (response) {
      pending.delete(payload.id);
      if (payload.error) response.reject(new Error(payload.error.message));
      else response.resolve(payload.result);
    }
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  const call = (method, params = {}) => {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, 10000);
      pending.set(id, {
        resolve: (value) => { clearTimeout(timeout); resolve(value); },
        reject: (error) => { clearTimeout(timeout); reject(error); },
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  };
  const evalPage = async (expression) => {
    const { result, exceptionDetails } = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error("Browser page evaluation failed");
    return result.value;
  };
  const wait = async (expression, label) => {
    for (let attempt = 0; attempt < 60; attempt++) {
      if (await evalPage(expression).catch(() => false)) return;
      await pause(250);
    }
    throw new Error(label);
  };
  const visit = async (pathname) => {
    await call("Page.navigate", { url: origin + pathname });
    await wait(`document.readyState === 'complete' && location.pathname === ${JSON.stringify(pathname)} && !!document.querySelector('h1')`, `Page did not render at ${pathname}`);
  };
  await call("Page.enable");
  const response = await fetch(`${origin}/api/products?limit=4`);
  const { products } = await response.json();
  const slug = products[0].slug;
  let passed = 0;
  let checkoutPassed = 0;
  for (const { width, height, mobile } of [{ width: 1280, height: 800, mobile: false }, { width: 390, height: 844, mobile: true }]) {
    await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    for (const route of ["/", "/products", `/products/${slug}`, "/cart", "/login"]) {
      await visit(route);
      if (route.startsWith("/products/")) {
        assert.ok(await evalPage("[...document.images].some(image => image.complete && image.naturalWidth > 0)"));
      }
      console.log(`PASS Chromium ${width}x${height} ${route}`);
      passed++;
    }
    if (process.argv.includes("--checkout")) {
      await call("Network.clearBrowserCookies");
      await visit(`/products/${slug}`);
      await pause(700);
      assert.ok(await evalPage(`(() => {
        const button = [...document.querySelectorAll("button")].find(b => b.textContent.includes("Thêm vào giỏ") && !b.disabled);
        if (!button) return false;
        button.click();
        return true;
      })()`));
      await wait(`fetch("/api/cart").then(r => r.json()).then(c => c.items?.length === 1)`, "Browser cart never received the product");
      await visit("/checkout");
      await wait("!!document.querySelector('input[name=receiverName]')", "Checkout fields are missing");
      const fields = {
        receiverName: "Fixture Chrome", receiverPhone: "0912345678", receiverEmail: "browser@qa.invalid",
        shippingAddress: "123 Duong Thu Nghiem", ward: "Phuong Demo", province: "Tinh Demo",
      };
      await evalPage(`(() => {
        for (const [field, value] of Object.entries(${JSON.stringify(fields)})) {
          const input = document.querySelector("input[name=" + field + "]");
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
          input.dispatchEvent(new Event("input", {bubbles: true}));
          input.dispatchEvent(new Event("change", {bubbles: true}));
        }
      })()`);
      assert.ok(await evalPage(`(() => {
        const button = document.querySelector('button[type=submit]');
        if (!button || button.disabled) return false;
        button.click();
        return true;
      })()`));
      await wait(`location.pathname === "/checkout/success" && document.body.innerText.includes(new URLSearchParams(location.search).get("code") || "__missing__")`, "COD receipt did not render after submitting the form");
      console.log(`PASS Chromium ${width}x${height} guest adds product, submits COD checkout and sees owner receipt`);
      checkoutPassed++;
    }
  }
  console.log(`BROWSER renders=${passed} checkoutFlows=${checkoutPassed} failed=0`);
} finally {
  ws?.close();
  chrome.kill();
}
