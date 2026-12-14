import request from "supertest";
import { afterEach, it, vi } from "vitest";
import { createApp } from "../app.js";

afterEach(() => vi.unstubAllEnvs());

it("isolates visitor limits behind the production proxy and ignores raw IP headers", async () => {
  vi.stubEnv("TRUST_SHOP_PROXY", "true");
  vi.stubEnv("API_RATE_LIMIT", "1");
  vi.stubEnv("RATE_LIMIT_ENABLED", "true");
  const app = createApp();
  const check = (ip: string) => request(app).get("/api/auth/me").set("X-Forwarded-For", ip);
  await check("192.0.2.41").expect(200);
  await check("192.0.2.41").set("CF-Connecting-IP", "192.0.2.42").expect(429);
  await check("192.0.2.42").expect(200);
  await request(app).get("/api/health/live").expect(200);
});
