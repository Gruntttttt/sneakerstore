import { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import { cleanupRun, fixtureSpec, seedFixture } from "./performance.mjs";

const url = new URL(process.env.DATABASE_URL);
if (url.hostname !== "postgres" || url.pathname !== "/sneakerstore_perf" || url.username !== "perf") {
  throw new Error("Dedicated local database required");
}
const prisma = new PrismaClient();
const db = { transaction: (fn) => prisma.$transaction((client) => fn({
  query: async (sql, parameters) => /^\s*SELECT/i.test(sql)
    ? { rows: await client.$queryRawUnsafe(sql, ...parameters) }
    : { affectedRows: await client.$executeRawUnsafe(sql, ...parameters) },
})) };
const spec = fixtureSpec("local-perf-v1", 2, 25);
const [mode, runId] = process.argv.slice(2);
try {
  if (mode === "seed") {
    const password = process.env.PERF_FIXTURE_PASSWORD;
    if (!/^[a-f0-9]{48}$/.test(password || "")) throw new Error("Local fixture password required");
    const hashes = await Promise.all(spec.accounts.map(() => hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 })));
    await seedFixture(db, spec, hashes);
  } else if (mode === "cleanup") {
    console.log(await cleanupRun(db, spec, runId));
  } else {
    throw new Error("Expected seed or cleanup");
  }
} finally {
  await prisma.$disconnect();
}
