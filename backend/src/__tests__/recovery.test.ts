import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../lib/prisma.js";
import { hashToken } from "../lib/auth.js";
import { createApp } from "../app.js";

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("does not report email sent without a configured sender", async () => {
  vi.stubEnv("SMTP_FROM", "");
  await request(createApp()).post("/api/auth/forgot-password")
    .send({ email: "test@qa.invalid" }).expect(503);
  expect(sendMail).not.toHaveBeenCalled();
});

describe.runIf(process.env.ALLOW_STORE_TEST_WRITES === "true")("Password recovery", () => {
  it("expires, revokes and consumes a reset token only once", async () => {
    const email = randomUUID() + "@qa.invalid";
    const password = "Qa1-" + randomUUID();
    vi.stubEnv("SMTP_HOST", "mail.qa.invalid");
    vi.stubEnv("SMTP_USER", "test");
    vi.stubEnv("SMTP_PASS", randomUUID());
    vi.stubEnv("SMTP_FROM", "shop@qa.invalid");
    vi.stubEnv("SMTP_PORT", "587");
    vi.stubEnv("COOKIE_SECURE", "false");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://sneakerstore.duonghieuduc.id.vn");
    const client = request.agent(createApp());
    const forgot = () => client.post("/api/auth/forgot-password").send({ email });
    const fresh = "Qa2-" + randomUUID();
    const reset = (token: string) => client.post("/api/auth/reset-password")
      .send({ token, password: fresh, confirmPassword: fresh });
    const lastToken = () => {
      const url = new URL(sendMail.mock.lastCall![0].text.split("\n\n")[1]);
      expect(url.origin + url.pathname).toBe("https://sneakerstore.duonghieuduc.id.vn/reset-password");
      expect(url.search).toBe("");
      return new URLSearchParams(url.hash.slice(1)).get("token")!;
    };
    try {
      await client.post("/api/auth/register").send({
        email, name: "QA Mail", password, confirmPassword: password,
      }).expect(201);
      await forgot().expect(200);
      const expired = lastToken();
      await prisma.passwordResetToken.update({
        where: { tokenHash: hashToken(expired) }, data: { expiresAt: new Date(0) },
      });
      await reset(expired).expect(400);
      sendMail.mockRejectedValueOnce(new Error("SMTP unavailable"));
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      await forgot().expect(200);
      expect(log).toHaveBeenCalledWith("Password reset email delivery failed");
      await reset(lastToken()).expect(400);
      await forgot().expect(200);
      const token = lastToken();
      const responses = await Promise.all([reset(token), reset(token)]);
      expect(responses.map(r => r.status).sort()).toEqual([200, 400]);
      await reset(token).expect(400);
      await client.get("/api/orders").expect(401);
      await client.post("/api/auth/login").send({ email, password: fresh }).expect(200);
    } finally {
      await prisma.user.deleteMany({ where: { email } });
    }
  });
});
