import { writeFileSync } from "node:fs";
import { chromium } from "./chromium.mjs";
import { adminCredentials, fixtureClient, request, signIn, pause } from "./support.mjs";

const admin = fixtureClient();
const signInDetails = adminCredentials();
await signIn(admin, signInDetails);
const { orders } = await request(admin, "/api/admin/orders?limit=5");
const chrome = await chromium();
const measurements = [];
try {
  await chrome.visit("/login");
  await chrome.evaluate(async (body) => fetch("/api/auth/login", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }).then((response) => response.status), signInDetails);
  for (const width of [360, 390, 768]) {
    await chrome.resize(width, 850);
    for (const route of ["/", "/account/orders/" + orders[0].id, "/login", "/products"]) {
      await chrome.visit(route);
      await pause(250);
      measurements.push(await chrome.evaluate((route) => {
        const width = document.documentElement.clientWidth;
        const scrollWidth = document.documentElement.scrollWidth;
        const overflow = [...document.body.querySelectorAll("*")].flatMap((node) => {
          const rect = node.getBoundingClientRect();
          if (!rect.width || rect.right <= width + 0.5) return [];
          return [{ tag: node.tagName, right: Math.round(rect.right), class: node.getAttribute("class") ?? "" }];
        }).sort((a,b) => b.right - a.right).slice(0,8);
        return { width, scrollWidth, page: route, overflow };
      }, route.replace(orders[0].id, "[id]")));
    }
  }
} finally { chrome.close(); }
writeFileSync("docs/task1-task6/phase-03/evidence/responsive-diagnostic.json", JSON.stringify(measurements, null, 2));
