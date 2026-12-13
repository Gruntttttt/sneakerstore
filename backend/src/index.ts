import "./lib/env.js";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";

const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || "0.0.0.0";

const app = createApp();
const server = app.listen(PORT, HOST, () => {
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      service: "sneakerstore-backend",
      event: "listening",
      url: `http://${HOST}:${PORT}`,
      env: process.env.NODE_ENV || "development",
    })
  );
});

async function shutdown(signal: string) {
  console.log(
    JSON.stringify({ ts: new Date().toISOString(), service: "backend", event: "shutdown", signal })
  );
  server.close(async () => {
    await prisma.$disconnect().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
