import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";

const project = "sneakerstore-t16-test";
const db = "sneakerstore_t16";
const user = "t16_fixture";
const root = fileURLToPath(new URL("../../../../", import.meta.url));
const runtime = path.join(root, "..", "sneakerstore-t16-runtime");
const mode = process.argv[2];
const secrets = JSON.parse(readFileSync(path.join(runtime, "runtime.json"), "utf8"));
const databaseUrl = `postgresql://${user}:${secrets.databasePassword}@127.0.0.1:15436/${db}?schema=public`;

for (const directory of [root, path.join(root, "backend"), path.join(root, "frontend")]) {
  const names = [".env", ".env.local", ".env.development", ".env.development.local", ".env.production", ".env.production.local", ".env.test", ".env.test.local"];
  if (names.some((name) => existsSync(path.join(directory, name)))) throw new Error("Unexpected dotenv file in test checkout");
}

const inherited = new Set(["comspec", "homedrive", "homepath", "localappdata", "number_of_processors", "os", "path", "pathext", "processor_architecture", "processor_identifier", "programdata", "programfiles", "systemdrive", "systemroot", "userprofile", "windir"]);
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => inherited.has(key.toLowerCase())));
Object.assign(env, {
  DATABASE_URL: databaseUrl,
  AUTH_SECRET: secrets.authSecret,
  COOKIE_SECURE: "false",
  HOST: "127.0.0.1",
  PORT: "14006",
  TEMP: path.join(runtime, "tmp"),
  TMP: path.join(runtime, "tmp"),
  UPLOAD_DIR: path.join(runtime, "uploads"),
  BACKEND_INTERNAL_URL: "http://127.0.0.1:14006",
  FRONTEND_URL: "http://127.0.0.1:13006",
  APP_URL: "http://127.0.0.1:13006",
  NEXT_PUBLIC_APP_URL: "http://127.0.0.1:13006",
  CORS_ORIGINS: "http://127.0.0.1:13006",
  NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:13006",
  QA_BASE_URL: "http://127.0.0.1:13006",
  QA_ADMIN_EMAIL: "admin@sneakerstore.vn",
  SEED_ADMIN_EMAIL: "admin@sneakerstore.vn",
  QA_ADMIN_PASSWORD: secrets.demoAdminPassword,
  QA_CUSTOMER_PASSWORD: secrets.demoCustomerPassword,
  SEED_ADMIN_PASSWORD: secrets.demoAdminPassword,
  SEED_CUSTOMER_PASSWORD: secrets.demoCustomerPassword,
  CHECKPOINT_DISABLE: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  NODE_ENV: "development",
  NO_COLOR: "1",
});

function sanitize(output) {
  let result = output.replace(/\[[0-9;]*m/g, "");
  for (const value of Object.values(secrets)) result = result.replaceAll(value, "[redacted]");
  return result
    .replace(/postgres(?:ql)?:\/\/[^\s'"`]+/gi, "[database URL redacted]")
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "[fixture email]");
}

function probe(command, args, extra = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", env: { ...env, ...extra }, timeout: 20000 });
  if (result.status !== 0) throw new Error(`Target probe failed for ${command} (exit ${result.status ?? "unavailable"})`);
  return result.stdout.trim();
}

function verifyDb() {
  const fields = probe("docker.exe", ["--context", "desktop-linux", "inspect", "--format",
    '{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}|{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostIp}}|{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostPort}}|{{range .Mounts}}{{.Name}}{{end}}|{{range $net, $conf := .NetworkSettings.Networks}}{{$net}}{{end}}',
    `${project}-postgres-1`]);
  if (fields !== `${project}|postgres|127.0.0.1|15436|${project}_pgdata|${project}_test`) throw new Error("Unexpected database container or bindings");
  const uploads = probe("docker.exe", ["--context", "desktop-linux", "inspect", "--format",
    '{{index .Config.Labels "com.docker.compose.project"}}|{{.HostConfig.NetworkMode}}|{{range .Mounts}}{{if eq .Destination "/srv/uploads"}}{{.Name}}:{{.RW}}{{end}}{{end}}',
    `${project}-gateway-1`]);
  if (uploads !== `${project}|none|${project}_uploads:false`) throw new Error("Unexpected test uploads mount");
  const psql = "C:/Program Files/PostgreSQL/17/bin/psql.exe";
  const target = probe(psql, ["-X", "-w", "-h", "127.0.0.1", "-p", "15436", "-U", user, "-d", db, "-Atqc",
    "select current_database(), current_user, current_setting('server_version_num')"], { PGPASSWORD: secrets.databasePassword });
  const [database, role, version] = target.split("|");
  if (database !== db || role !== user || Number(version) < 170000 || Number(version) >= 180000) throw new Error("Unexpected PostgreSQL endpoint");
  console.log(`VERIFIED ${project}; loopback 15436; DB=${database}; role=${role}; PostgreSQL=${version}; volumes and network match`);
}

function record(group, args, source, extra = {}, echo = true) {
  const cwd = path.join(root, source);
  const start = new Date();
  const clock = performance.now();
  const runner = spawn(process.execPath, args, { cwd, env: { ...env, ...extra }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const output = [];
  runner.stdout.on("data", (data) => output.push(data));
  runner.stderr.on("data", (data) => output.push(data));
  const done = new Promise((resolve, reject) => {
    runner.once("error", reject);
    runner.once("close", (code, signal) => {
      const body = sanitize(Buffer.concat(output).toString("utf8"));
      const header = `[${group}] ${source || "."} node ${args.join(" ")}\nstart=${start.toISOString()} end=${new Date().toISOString()} seconds=${((performance.now()-clock)/1000).toFixed(2)} exit=${code} signal=${signal ?? "none"}\n`;
      writeFileSync(path.join(runtime, "logs", `${group}.txt`), header + body);
      if (echo) console.log(header + body);
      resolve(code === 0);
    });
  });
  return { runner, done };
}

const npmCli = "C:/Program Files/nodejs/node_modules/npm/bin/npm-cli.js";
const npm = (id, source, ...args) => record(id, [npmCli, ...args], source).done;

async function assertPortFree(port) {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  await new Promise((resolve) => server.close(resolve));
}

async function waitFor(url, runner) {
  for (let attempt = 0; attempt < 45; attempt++) {
    if (runner.exitCode !== null) break;
    const response = await fetch(url, { signal: AbortSignal.timeout(1500) }).catch(() => null);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Local service readiness failed at ${url}`);
}

async function runWebsite(onlyBrowser = false) {
  verifyDb();
  await Promise.all([assertPortFree(14006), assertPortFree(13006)]);
  const backend = record("runtime-backend", ["dist/index.js"], "backend", {}, false);
  let frontend;
  try {
    await waitFor("http://127.0.0.1:14006/api/health", backend.runner);
    frontend = record("runtime-frontend", [".next/standalone/server.js"], "frontend", { HOSTNAME: "127.0.0.1", PORT: "13006", NODE_ENV: "production" }, false);
    await waitFor("http://127.0.0.1:13006/frontend-health", frontend.runner);
    if (onlyBrowser) {
      return await record("browser-checkout", ["docs/task1-task6/phase-00/test/browser-smoke.mjs", "--checkout"], "").done;
    }
    const results = [
      await record("website-smoke", ["docs/task1-task6/phase-00/test/website-smoke.mjs"], "").done,
      await record("http-qa", ["scripts/qa-e2e.mjs"], "").done,
    ];
    if (existsSync(path.join(root, "docs/task1-task6/phase-00/test/business-checks.mjs"))) {
      results.push(await record("business", ["docs/task1-task6/phase-00/test/business-checks.mjs"], "").done);
    }
    if (existsSync(path.join(root, "docs/task1-task6/phase-00/test/browser-smoke.mjs"))) {
      results.push(await record("browser", ["docs/task1-task6/phase-00/test/browser-smoke.mjs"], "").done);
    }
    return results.every(Boolean);
  } finally {
    frontend?.runner.kill();
    backend.runner.kill();
    await Promise.allSettled([backend.done, frontend?.done]);
  }
}

let result;
if (mode === "database") {
  verifyDb();
  result = await npm("prisma-generate", "backend", "run", "db:generate")
    && await record("prisma-validate", ["node_modules/prisma/build/index.js", "validate"], "backend").done
    && await npm("prisma-migrate", "backend", "run", "db:deploy")
    && await npm("prisma-seed", "backend", "run", "db:seed", "--", "--if-empty");
} else if (mode === "backend-quality") {
  const results = [];
  for (const script of ["typecheck", "lint", "build"]) results.push(await npm(`backend-${script}`, "backend", "run", script));
  result = results.every(Boolean);
} else if (mode === "frontend-quality") {
  const results = [];
  for (const script of ["typecheck", "lint"]) results.push(await npm(`frontend-${script}`, "frontend", "run", script));
  results.push(await record("frontend-build", [npmCli, "run", "build"], "frontend", { NODE_ENV: "production" }).done);
  result = results.every(Boolean);
} else if (mode === "frontend-build") {
  result = await record("frontend-build-retry", [npmCli, "run", "build"], "frontend", { NODE_ENV: "production" }).done;
} else if (mode === "vitest") {
  verifyDb();
  result = await record("vitest", [npmCli, "test"], "backend", { ALLOW_STORE_TEST_WRITES: "true" }).done;
} else if (mode === "website") {
  result = await runWebsite();
} else if (mode === "browser") {
  result = await runWebsite(true);
} else {
  throw new Error("Pass database, backend-quality, frontend-quality, frontend-build, vitest, website or browser");
}
if (!result) process.exitCode = 1;
