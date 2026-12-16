import type { NextFunction, Request, Response } from "express";

/**
 * Bounded admission control (concurrency limiter with a short FIFO queue).
 *
 * On a 1 vCPU host, letting every request start a Prisma query at once only moves the queue
 * into the connection pool, where requests wait up to pool_timeout and then fail with P2024.
 * Here excess requests wait in memory for a short, bounded time; when the queue is full or the
 * wait expires, they get a fast 503 + Retry-After instead of a slow 500.
 */
export interface Gate {
  run<T>(fn: () => Promise<T>): Promise<T>;
  stats(): GateStats;
}

export interface GateStats {
  name: string;
  inflight: number;
  queued: number;
  maxInflight: number;
  maxQueue: number;
  admitted: number;
  rejected: number;
  timedOut: number;
  maxWaitMs: number;
}

export class GateRejectedError extends Error {
  constructor(public readonly reason: "queue_full" | "timeout", public readonly gate: string) {
    super(`gate ${gate} rejected: ${reason}`);
    this.name = "GateRejectedError";
  }
}

const gates: Gate[] = [];

export function createGate(name: string, maxInflight: number, maxQueue: number, timeoutMs: number): Gate {
  let inflight = 0;
  let admitted = 0;
  let rejected = 0;
  let timedOut = 0;
  let maxWaitMs = 0;
  const queue: { resolve: () => void; reject: (e: Error) => void; timer: NodeJS.Timeout; since: number }[] = [];

  const release = () => {
    inflight -= 1;
    const next = queue.shift();
    if (next) {
      clearTimeout(next.timer);
      maxWaitMs = Math.max(maxWaitMs, Date.now() - next.since);
      inflight += 1;
      next.resolve();
    }
  };

  const acquire = (): Promise<void> => {
    if (inflight < maxInflight) {
      inflight += 1;
      return Promise.resolve();
    }
    if (queue.length >= maxQueue) {
      rejected += 1;
      return Promise.reject(new GateRejectedError("queue_full", name));
    }
    return new Promise<void>((resolve, reject) => {
      const entry = {
        resolve,
        reject,
        since: Date.now(),
        timer: setTimeout(() => {
          const i = queue.indexOf(entry);
          if (i >= 0) queue.splice(i, 1);
          timedOut += 1;
          reject(new GateRejectedError("timeout", name));
        }, timeoutMs),
      };
      queue.push(entry);
    });
  };

  const gate: Gate = {
    async run<T>(fn: () => Promise<T>) {
      await acquire();
      admitted += 1;
      try {
        return await fn();
      } finally {
        release();
      }
    },
    stats: () => ({
      name,
      inflight,
      queued: queue.length,
      maxInflight,
      maxQueue,
      admitted,
      rejected,
      timedOut,
      maxWaitMs,
    }),
  };
  gates.push(gate);
  return gate;
}

export function gateStats(): GateStats[] {
  return gates.map((g) => g.stats());
}

function envInt(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function sendBusy(res: Response, retryAfterSec = 2): void {
  if (res.headersSent) return;
  res.setHeader("Retry-After", String(retryAfterSec));
  res.setHeader("Cache-Control", "no-store");
  res.status(503).json({
    error: "Hệ thống đang bận, vui lòng thử lại sau giây lát.",
    code: "SERVER_BUSY",
  });
}

/** Express middleware: admits at most ADMISSION_MAX_INFLIGHT concurrent API requests. */
export function admissionMiddleware() {
  const gate = createGate(
    "api",
    envInt("ADMISSION_MAX_INFLIGHT", 16),
    envInt("ADMISSION_MAX_QUEUE", 64),
    envInt("ADMISSION_QUEUE_TIMEOUT_MS", 4000)
  );
  return (req: Request, res: Response, next: NextFunction): void => {
    gate
      .run(
        () =>
          new Promise<void>((resolve) => {
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              resolve();
            };
            res.once("finish", finish);
            res.once("close", finish);
            next();
          })
      )
      .catch((error: unknown) => {
        if (error instanceof GateRejectedError) {
          sendBusy(res);
          return;
        }
        next(error);
      });
  };
}

/** Gate for CPU/RAM-heavy image processing (sharp). */
export const imageGate = createGate(
  "image",
  envInt("UPLOAD_MAX_CONCURRENCY", 1),
  envInt("UPLOAD_MAX_QUEUE", 4),
  envInt("UPLOAD_QUEUE_TIMEOUT_MS", 30_000)
);
