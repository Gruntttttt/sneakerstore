import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import compression from "compression";

import { createRateLimiter, getClientIp } from "./lib/rate-limit.js";
import { errorHandler } from "./middlewares/error-handler.js";

import healthRoutes from "./routes/health.js";
import authRoutes from "./routes/auth.js";
import storefrontRoutes from "./routes/storefront.js";
import productsRoutes from "./routes/products.js";
import cartRoutes from "./routes/cart.js";
import wishlistRoutes from "./routes/wishlist.js";
import couponsRoutes from "./routes/coupons.js";
import ordersRoutes from "./routes/orders.js";
import reviewsRoutes from "./routes/reviews.js";
import accountRoutes from "./routes/account.js";
import uploadRoutes, { getUploadDir } from "./routes/upload.js";
import adminRoutes from "./routes/admin.js";

export function createApp() {
  const app = express();

  // Only the production network has Nginx and Next.js normalizing the visitor IP.
  if (process.env.TRUST_SHOP_PROXY === "true") {
    app.set("trust proxy", "loopback, uniquelocal");
  }

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );
  app.use(compression());

  const allowedOrigins = (
    process.env.CORS_ORIGINS ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "http://localhost:3000"
  )
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow server-to-server SSR calls (no Origin header) and whitelisted browser origins
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser());

  // Lightweight structured access log for VPS observability
  if (process.env.NODE_ENV !== "test") {
    app.use((req, res, next) => {
      const start = Date.now();
      res.on("finish", () => {
        const ms = Date.now() - start;
        console.log(
          JSON.stringify({
            ts: new Date().toISOString(),
            service: "backend",
            ip: getClientIp(req),
            method: req.method,
            path: req.path,
            status: res.statusCode,
            ms,
          })
        );
      });
      next();
    });
  }

  // Static uploaded images (in production Nginx serves /uploads directly from shared volume)
  app.use(
    "/uploads",
    express.static(getUploadDir(), {
      maxAge: "7d",
      immutable: false,
    })
  );

  // Health endpoints mounted BEFORE global rate limiter so monitors & deploy scripts never hit 429
  app.use("/api/health", healthRoutes);

  // Global API rate limit (defense-in-depth behind Nginx limit_req & Cloudflare WAF)
  const apiRateLimit = Number(process.env.API_RATE_LIMIT || 240);
  app.use(
    "/api",
    createRateLimiter({
      prefix: "global-api",
      limit: apiRateLimit,
      windowMs: 60_000,
      message: "Hệ thống ghi nhận quá nhiều yêu cầu từ IP của bạn. Vui lòng chậm lại.",
    })
  );

  app.use("/api/auth", authRoutes);
  app.use("/api/storefront", storefrontRoutes);
  app.use("/api/products", productsRoutes);
  app.use("/api/cart", cartRoutes);
  app.use("/api/wishlist", wishlistRoutes);
  app.use("/api/coupons", couponsRoutes);
  app.use("/api/orders", ordersRoutes);
  app.use("/api/reviews", reviewsRoutes);
  app.use("/api/account", accountRoutes);
  app.use("/api/upload", uploadRoutes);
  app.use("/api/admin", adminRoutes);

  app.use((_req, res) => {
    res.status(404).json({ error: "API endpoint không tồn tại" });
  });

  app.use(errorHandler);

  return app;
}
