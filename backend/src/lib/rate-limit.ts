import type { Request, Response, NextFunction } from "express";

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateLimitBucket>();

// Periodically prune expired buckets to keep memory footprint tiny on 2 GB RAM VPS
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
}, 60_000);
cleanupTimer.unref();

export function isRateLimitEnabled(): boolean {
  return process.env.RATE_LIMIT_ENABLED !== "false";
}

export function checkRateLimit(
  key: string,
  limit = 10,
  windowMs = 60_000
): { allowed: boolean; remaining: number; resetAt: number } {
  if (!isRateLimitEnabled()) {
    return { allowed: true, remaining: limit, resetAt: Date.now() + windowMs };
  }

  const now = Date.now();
  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= now) {
    const resetAt = now + windowMs;
    buckets.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: Math.max(0, limit - 1), resetAt };
  }

  if (existing.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: existing.resetAt };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    resetAt: existing.resetAt,
  };
}

export function getClientIp(req: Request): string {
  // Respect Cloudflare real client IP first, then Nginx X-Forwarded-For / X-Real-IP
  const cfIp = req.header("cf-connecting-ip");
  if (cfIp) return cfIp.trim();
  const forwarded = req.header("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  const realIp = req.header("x-real-ip");
  if (realIp) return realIp.trim();
  return req.ip || "127.0.0.1";
}

export function createRateLimiter(options: {
  prefix: string;
  limit: number;
  windowMs: number;
  message?: string;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIp(req);
    const result = checkRateLimit(`${options.prefix}:${ip}`, options.limit, options.windowMs);

    res.setHeader("X-RateLimit-Limit", String(options.limit));
    res.setHeader("X-RateLimit-Remaining", String(result.remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(result.resetAt / 1000)));

    if (!result.allowed) {
      const retryAfterSec = Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        error: options.message || "Quá nhiều yêu cầu từ địa chỉ IP của bạn. Vui lòng thử lại sau.",
      });
      return;
    }

    next();
  };
}
