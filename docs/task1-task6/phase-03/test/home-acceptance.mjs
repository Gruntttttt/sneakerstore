import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { chromium } from "./chromium.mjs";
import { origin, suite } from "./support.mjs";

const proxy = process.env.T16_HOME_FIXTURE_PROXY;
assert.match(proxy ?? "", /^http:\/\/127\.0\.0\.1:\d+$/);
const { check, done } = suite("PHASE03 HOME");
const manifest = "home-screenshots.jsonl";
writeFileSync("docs/task1-task6/phase-03/evidence/" + manifest, "");
const chrome = await chromium(manifest);
async function mode(value) {
  assert.equal((await fetch(proxy + "/__fixture_mode?mode=" + value)).status, 204);
}

try {
  await check("K01 streamed loading state, then explicit empty groups", async () => {
    await mode("empty");
    await chrome.call("Page.navigate", { url: origin });
    await chrome.text("Đang tải trang chủ");
    await chrome.screenshot("23-home-loading", "Upstream fixture trì hoãn phản hồi để thấy loading");
    await chrome.text("Chưa có sản phẩm bán chạy.");
    await chrome.text("Chưa có sản phẩm mới.");
  });
  await check("K01 upstream 503 and connection loss, then recovery through retry", async () => {
    for (const failure of ["error", "offline"]) {
      await mode(failure);
      await chrome.visit("/");
      await chrome.text("Thử kết nối lại");
      assert.equal(await chrome.js("document.body.innerText.includes('Chưa có sản phẩm bán chạy.')"), false);
    }
    await chrome.screenshot("24-home-unavailable", "Lỗi upstream hiển thị riêng và cho thử kết nối lại");
    await mode("normal");
    await chrome.click("Thử kết nối lại");
    await chrome.text("Sản phẩm bán chạy");
  });
} finally { chrome.close(); }
done();
