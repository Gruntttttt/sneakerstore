import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { isRateLimitEnabled } from "../lib/rate-limit.js";

const router = Router();
const startedAt = Date.now();

/**
 * Liveness probe: proves Express API process is running regardless of DB state.
 * Useful when demonstrating database isolation (`docker compose stop postgres`).
 */
router.get("/live", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "sneakerstore-backend",
    uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
    version: process.env.APP_VERSION || "dev",
    rateLimitEnabled: isRateLimitEnabled(),
    timestamp: new Date().toISOString(),
  });
});

/**
 * Readiness / full health check: verifies PostgreSQL connectivity via SELECT 1.
 * Used by Docker HEALTHCHECK, Nginx monitoring, and CI/CD deploy + rollback verification.
 */
router.get("/", async (_req, res) => {
  const checkStart = Date.now();

  if (process.env.SIMULATE_UNHEALTHY === "true") {
    res.status(503).json({
      status: "unhealthy",
      service: "sneakerstore-backend",
      database: "simulated_failure",
      version: process.env.APP_VERSION || "dev",
      timestamp: new Date().toISOString(),
    });
    return;
  }

  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({
      status: "ok",
      service: "sneakerstore-backend",
      database: "up",
      latencyMs: Date.now() - checkStart,
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
      version: process.env.APP_VERSION || "dev",
      rateLimitEnabled: isRateLimitEnabled(),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[HealthCheck] Database connectivity failed:", error);
    res.status(503).json({
      status: "degraded",
      service: "sneakerstore-backend",
      database: "down",
      latencyMs: Date.now() - checkStart,
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
      version: process.env.APP_VERSION || "dev",
      timestamp: new Date().toISOString(),
    });
  }
});

export default router;
