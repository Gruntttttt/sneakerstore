import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { origin, pause } from "./support.mjs";

export async function chromium(screenshotManifest = "screenshots.jsonl") {
  const profile = mkdtempSync(path.join(tmpdir(), "t16-phase03-chrome-"));
  const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
    "--headless=new", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
    "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
    "--disable-component-update", "--disable-sync", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "about:blank",
  ], { stdio: "ignore", windowsHide: true });
  let channel;
  try {
    let port;
    for (let attempt = 0; attempt < 60 && !port; attempt++) {
      try { port = Number(readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]); } catch {}
      if (!port) await pause(200);
    }
    assert.ok(port, "Chrome startup");
    const local = "http://127.0.0.1:" + port;
    const tab = (await (await fetch(local + "/json/list")).json()).find((page) => page.type === "page");
    channel = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      channel.addEventListener("open", resolve, { once: true });
      channel.addEventListener("error", reject, { once: true });
    });
  } catch (error) { chrome.kill(); throw error; }

  let serial = 0;
  let filter;
  let viewport;
  const pending = new Map();
  channel.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.(message);
    if (message.method === "Page.javascriptDialogOpening") {
      void call("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
    }
    if (message.method === "Fetch.requestPaused") {
      const event = message.params;
      const requestId = event.requestId;
      const action = filter?.(event) ? "Fetch.failRequest" : "Fetch.continueRequest";
      void call(action, action === "Fetch.failRequest" ? { requestId, errorReason: "Failed" } : { requestId }).catch(() => {});
    }
  });
  function call(method, params = {}) {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { pending.delete(id); reject(new Error(method + " timed out")); }, 10000);
      pending.set(id, (message) => {
        pending.delete(id);
        clearTimeout(timeout);
        if (message.error) reject(new Error(method + ": " + message.error.message));
        else resolve(message.result);
      });
      channel.send(JSON.stringify({ id, method, params }));
    });
  }
  async function js(expression) {
    const response = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) throw new Error("Chrome evaluation failed: " +
      (response.exceptionDetails.exception?.description?.split("\n")[0] ?? response.exceptionDetails.text));
    return response.result.value;
  }
  async function wait(expression, label) {
    for (let attempt = 0; attempt < 60; attempt++) {
      if (await js(expression).catch(() => false)) return;
      await pause(145);
    }
    throw new Error(label);
  }
  const q = JSON.stringify;
  const text = (value) => wait("document.body.innerText.includes(" + q(value) + ")", "Text missing: " + value);
  const evaluate = (fn, ...args) => js("(" + fn + ")(..." + q(args) + ")");
  async function visit(route) {
    const navigate = await call("Page.navigate", { url: origin + route });
    assert.ok(!navigate.errorText, "Navigation failed");
    await wait("location.pathname === " + q(new URL(route, origin).pathname) + " && document.readyState === 'complete'", "Browser navigation failed: " + route.split("?")[0]);
  }
  async function resize(width, height) {
    viewport = width + "x" + height;
    await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width <= 768 });
  }
  async function click(label, { exact = false, selector = "button", all = false } = {}) {
    const find = "[...document.querySelectorAll(" + q(selector) + ")].find(e=>!e.disabled && e.getClientRects().length && (" +
      (exact ? "e.textContent.trim()===" + q(label) : "e.textContent.includes(" + q(label) + ")") +
      (all ? " || e.getAttribute('aria-label')===" + q(label) : "") + "))";
    await wait("!!(" + find + ")", "Control missing: " + label);
    if (selector === "button") {
      await wait("Object.keys((" + find + ") ?? {}).some(k=>k.startsWith('__reactProps$'))", "Control not hydrated: " + label);
    }
    await js("(" + find + ").click()");
  }
  async function input(selector, value, isLabel = false, index = 0) {
    function control(locator, label, nth) {
      const field = label
        ? [...document.querySelectorAll("label")].filter((item) => item.textContent.trim() === locator)[nth]
        : document.querySelectorAll(locator)[nth];
      return label ? field?.control ?? field?.parentElement.querySelector("input, textarea, select") : field;
    }
    const field = "(" + control + ")(..." + q([selector, isLabel, index]) + ")";
    await wait("Object.keys((" + field + ") ?? {}).some(k=>k.startsWith('__reactProps$'))", "Input not hydrated: " + selector);
    await js("(() => { const node = " + field + "; " +
      "Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, " + q(value) + ");" +
      "node.dispatchEvent(new Event('input', { bubbles: true })); node.dispatchEvent(new Event('change', { bubbles: true })); })()");
  }
  async function fail(pattern, predicate = () => true, stage = "Request") {
    filter = predicate;
    await call("Fetch.enable", { patterns: [{ urlPattern: origin + pattern, requestStage: stage }] });
  }
  async function recover() {
    filter = null;
    await call("Fetch.disable");
  }
  async function screenshot(name, description) {
    await evaluate(async () => { await document.fonts.ready; });
    const result = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    const folder = "docs/task1-task6/phase-03/evidence";
    writeFileSync(path.join(folder, name + ".png"), Buffer.from(result.data, "base64"));
    appendFileSync(path.join(folder, screenshotManifest), JSON.stringify({
      file: name + ".png", description, at: new Date().toISOString(), viewport, fixture: "sneakerstore_t16 | synthetic",
    }) + "\n");
  }
  await call("Page.enable");
  await call("Network.enable");
  await resize(1280, 800);
  return { call, js, evaluate, wait, text, visit, resize, click, input, fail, recover, screenshot,
    close() { channel.close(); chrome.kill(); } };
}
