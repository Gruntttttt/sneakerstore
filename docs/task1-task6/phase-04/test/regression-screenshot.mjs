import { writeFileSync } from "node:fs";
import { chromium } from "../../phase-03/test/chromium.mjs";

const chrome = await chromium();
try {
  await chrome.visit("/products");
  await chrome.wait("!!document.querySelector('article a[href^=\"/products/\"]')", "Fixture catalog has no product cards");
  const shot = await chrome.call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  const file = "docs/task1-task6/phase-04/evidence/regression-catalog.png";
  writeFileSync(file, Buffer.from(shot.data, "base64"));
  console.log("PASS actual Chromium 1280x800 catalog screenshot: " + file + " at " + new Date().toISOString());
} finally { chrome.close(); }
