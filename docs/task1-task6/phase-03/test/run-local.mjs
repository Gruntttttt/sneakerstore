import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import path from "node:path";
import { pause } from "./support.mjs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const runtime = path.join(root, "..", "sneakerstore-t16-runtime");
const mode = process.argv[2];
const fresh = ["fresh", "fresh-build", "fresh-smoke"].includes(mode);
const project = "sneakerstore-t16-test";
const original = "sneakerstore_t16";
const db = fresh ? "sneakerstore_t16_p03_fresh" : original;
const appRoot = fresh ? path.join(runtime, "phase03-repro") : root;
const role = "t16_fixture";
const fixture = JSON.parse(readFileSync(path.join(runtime, "runtime.json"), "utf8"));
const phase = "docs/task1-task6/phase-03";
const evidence = path.join(root, phase, "evidence");
const prior = path.join(runtime, "phase03-regression");
for (const name of ["phase-01", "phase-02"]) mkdirSync(path.join(prior, "docs/task1-task6", name, "evidence"), { recursive: true });
mkdirSync(evidence, { recursive: true });
const allow = new Set(["comspec", "homedrive", "homepath", "localappdata", "path", "pathext", "programdata", "programfiles",
  "systemdrive", "systemroot", "userprofile", "windir", "number_of_processors", "processor_architecture"]);
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => allow.has(key.toLowerCase())));
const origin = "http://127.0.0.1:13006";
const backend = "http://127.0.0.1:14006";
Object.assign(env, {
  DATABASE_URL: "postgresql://" + role + ":" + fixture.databasePassword + "@127.0.0.1:15436/" + db + "?schema=public",
  AUTH_SECRET: fixture.authSecret, HOST: "127.0.0.1", PORT: "14006", COOKIE_SECURE: "false",
  TEMP: path.join(runtime, "tmp"), TMP: path.join(runtime, "tmp"),
  UPLOAD_DIR: path.join(fresh ? appRoot : runtime, "uploads"),
  BACKEND_INTERNAL_URL: backend, CORS_ORIGINS: origin, QA_BASE_URL: origin,
  NEXT_PUBLIC_APP_URL: origin, FRONTEND_URL: origin, APP_URL: origin,
  QA_ADMIN_EMAIL: "admin@sneakerstore.vn", SEED_ADMIN_EMAIL: "admin@sneakerstore.vn",
  QA_ADMIN_PASSWORD: fixture.demoAdminPassword, SEED_ADMIN_PASSWORD: fixture.demoAdminPassword,
  QA_CUSTOMER_PASSWORD: fixture.demoCustomerPassword, SEED_CUSTOMER_PASSWORD: fixture.demoCustomerPassword,
  NEXT_TELEMETRY_DISABLED: "1", CHECKPOINT_DISABLE: "1", NODE_ENV: "development",
});
const envFiles = [".env", ".env.local", ".env.development", ".env.development.local", ".env.production", ".env.production.local", ".env.test", ".env.test.local"];
assert.ok(["", "backend", "frontend"].every((dir) => envFiles.every((file) => !existsSync(path.join(appRoot, dir, file)))));

function probe(bin, args, extra = {}) {
  try {
    return execFileSync(bin, args, { encoding: "utf8", env: { ...env, ...extra }, timeout: 20000, stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch { throw new Error("Fixture verification failed: " + bin); }
}
const docker = (...args) => probe("docker.exe", ["--context", "desktop-linux", ...args]);
assert.match(docker("context", "inspect", "desktop-linux", "--format", "{{.Endpoints.docker.Host}}"), /^npipe:.*dockerDesktopLinuxEngine$/i);
assert.equal(docker("inspect", "--format",
  '{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}|{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostIp}}|{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostPort}}|{{range .Mounts}}{{.Name}}{{end}}|{{range $net, $cfg := .NetworkSettings.Networks}}{{$net}}{{end}}',
  project + "-postgres-1"), project + "|postgres|127.0.0.1|15436|" + project + "_pgdata|" + project + "_test");
assert.equal(docker("inspect", "--format", '{{index .Config.Labels "com.docker.compose.project"}}|{{.HostConfig.NetworkMode}}|{{range .Mounts}}{{if eq .Destination "/srv/uploads"}}{{.Name}}:{{.RW}}{{end}}{{end}}',
  project + "-gateway-1"), project + "|none|" + project + "_uploads:false");
const sql = (name, command) => probe("C:/Program Files/PostgreSQL/17/bin/psql.exe",
  ["-X", "-w", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", "15436", "-U", role, "-d", name, "-Atqc", command],
  { PGPASSWORD: fixture.databasePassword });
const identity = "select current_database(), current_user, current_setting('server_version'), exists(select 1 from pg_constraint where conname='product_variants_stock_nonnegative')";
assert.equal(sql(original, identity), original + "|t16_fixture|17.12|t");
if (mode === "fresh") {
  assert.equal(sql(original, "select count(*) from pg_database where datname='sneakerstore_t16_p03_fresh'"), "0", "Fresh database already exists");
  sql(original, "CREATE DATABASE sneakerstore_t16_p03_fresh TEMPLATE template0");
}
if (fresh) assert.equal(sql(db, identity), db + "|t16_fixture|17.12|" + (mode === "fresh" ? "f" : "t"));
const verified = "VERIFIED desktop-linux; " + project + "; DB " + db + "; " + role + "; PostgreSQL 17.12; 127.0.0.1:15436; fixture volumes";
console.log(verified);

function redact(message) {
  for (const value of Object.values(fixture)) if (typeof value === "string" && value) message = message.replaceAll(value, "[redacted]");
  return message.replace(/\u001b\[[0-9;]*m/g, "").replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "[database URL]")
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "[fixture email]").replace(/\bSNK\d{6}-[A-Z0-9]+\b/g, "[fixture order]");
}
function run(label, args, dir, extra = {}, ipc = false) {
  const started = Date.now();
  const stdio = ipc ? ["ignore", "pipe", "pipe", "ipc"] : ["ignore", "pipe", "pipe"];
  const child = spawn(process.execPath, args, { cwd: path.resolve(appRoot, dir), env: { ...env, ...extra }, windowsHide: true, stdio });
  const output = [];
  child.stdout.on("data", (data) => output.push(data));
  child.stderr.on("data", (data) => output.push(data));
  const done = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (exit) => {
      const text = verified + "\nstart=" + new Date(started).toISOString() + " end=" + new Date().toISOString() +
        " seconds=" + ((Date.now()-started)/1000).toFixed(2) + " exit=" + exit + "\n" + redact(Buffer.concat(output).toString("utf8"));
      writeFileSync(path.join(evidence, label + ".log"), text);
      if (!label.startsWith("runtime-")) console.log(text);
      resolve(exit);
    });
  });
  return { child, done };
}
const npmCli = "C:/Program Files/nodejs/node_modules/npm/bin/npm-cli.js";
const npm = (label, args, area, extra) => run(label, [npmCli, ...args], area, extra).done;
const buildEnv = (area, command) => area === "frontend" && command === "build" ? { NODE_ENV: "production" } : {};
if (mode === "quality") {
  for (const area of ["backend", "frontend"]) for (const command of ["typecheck", "lint", "build"]) {
    if (await npm(area + "-" + command, ["run", command], area, buildEnv(area, command))) process.exitCode = 1;
  }
} else if (mode === "vitest") {
  process.exitCode = await npm("vitest", ["test"], "backend", { ALLOW_STORE_TEST_WRITES: "true" });
} else if (mode === "fresh" || mode === "fresh-build") {
  const provisioning = [
    ["generate", "backend", ["run", "db:generate"]],
    ["validate", "backend", ["exec", "--offline", "--", "prisma", "validate"]],
    ["migrate", "backend", ["run", "db:deploy"]],
    ["seed", "backend", ["run", "db:seed", "--", "--if-empty"]],
  ];
  const emptyCheck = path.join(evidence, "fresh-empty.log");
  if (mode === "fresh") {
    const before = sql(db, "select count(*) from pg_tables where schemaname='public'");
    assert.equal(before, "0");
    writeFileSync(emptyCheck, verified + "\nTables in public before migration: " + before + "\n");
    for (const [label, area, args] of provisioning) assert.equal(await npm("fresh-" + label, args, area), 0, label);
  } else {
    assert.ok(provisioning.every(([label]) => readFileSync(path.join(evidence, "fresh-" + label + ".log"), "utf8").includes(" exit=0")));
  }
  for (const [label, area, args] of [
    ["backend-build", "backend", ["run", "build"]],
    ["frontend-build", "frontend", ["run", "build"]],
  ]) assert.equal(await npm("fresh-" + label, args, area, buildEnv(area, "build")), 0, label);
  const migrations = sql(db, 'select migration_name from "_prisma_migrations" where finished_at is not null and rolled_back_at is null order by started_at');
  const prices = Number(sql(db, "select count(*) from catalog_product_prices"));
  assert.ok(prices > 0);
  assert.equal(sql(db, "select count(*) from information_schema.columns where table_name='orders' and column_name='checkoutFingerprint'"), "1");
  sql(db, "DO $$ BEGIN UPDATE product_variants SET stock=-1 WHERE id=(SELECT id FROM product_variants LIMIT 1); RAISE EXCEPTION 'Negative stock unexpectedly accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%product_variants_stock_nonnegative%' THEN RAISE; END IF; END $$");
  const summary = verified + "\nApplied in order:\n" + migrations +
    "\nCatalog view rows after seed: " + prices + "\nFingerprint column present; stock=-1 rejected by CHECK.\n";
  writeFileSync(path.join(evidence, "fresh-schema.log"), summary);
  console.log(summary);
} else {
  for (const port of [13006, 14006]) {
    const server = createServer();
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
    await new Promise((resolve) => server.close(resolve));
  }
  for (const source of ["public", ".next/static"]) {
    cpSync(path.join(appRoot, "frontend", source), path.join(appRoot, "frontend/.next/standalone", source), { recursive: true });
  }
  const suites = [
    ["smoke", "docs/task1-task6/phase-00/test/website-smoke.mjs"],
    ["http-qa", "scripts/qa-e2e.mjs"],
    ["browser-baseline", "docs/task1-task6/phase-00/test/browser-smoke.mjs", root, ["--checkout"]],
    ["browser-phase-01", "docs/task1-task6/phase-01/test/browser-acceptance.mjs", prior],
    ["browser-phase-02", "docs/task1-task6/phase-02/test/browser-acceptance.mjs", prior],
    ["http-phase-03", phase + "/test/http-acceptance.mjs"],
    ["browser-phase-03", phase + "/test/browser-acceptance.mjs"],
    ["home-phase-03", phase + "/test/home-acceptance.mjs"],
    ...(mode === "responsive-diagnostic" ? [[mode, phase + "/test/responsive-diagnostic.mjs"]] : []),
  ];
  async function ready(url, process) {
    for (let attempt = 0; attempt < 40 && process.exitCode === null; attempt++) {
      if ((await fetch(url, { signal: AbortSignal.timeout(1000) }).catch(() => null))?.ok) return;
      await pause(500);
    }
    throw new Error("Readiness failed: " + url);
  }
  for (const [label, script, dir = root, args = []] of suites) {
    if (mode && label !== (fresh ? "smoke" : mode)) continue;
    const tag = fresh ? "fresh-" + label : label;
    const partitioned = label === "browser-phase-03";
    let batch = 1;
    const startApi = () => run("runtime-backend-" + tag + (partitioned ? "-" + batch : ""), ["dist/index.js"], "backend");
    let api = startApi();
    let web;
    let upstream;
    try {
      await ready(backend + "/api/health", api.child);
      const local = { NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: "13006" };
      if (label === "home-phase-03") {
        let homeMode = "normal";
        upstream = createHttpServer(async (request, response) => {
          const route = new URL(request.url, backend);
          if (request.method !== "GET" || route.origin !== backend) {
            response.writeHead(405).end();
            return;
          }
          if (route.pathname === "/__fixture_mode") {
            homeMode = route.searchParams.get("mode");
            response.writeHead(204).end();
          } else if (route.pathname === "/api/storefront/home" && homeMode !== "normal") {
            if (homeMode === "offline") { response.destroy(); return; }
            if (homeMode === "error") { response.writeHead(503).end(); return; }
            await pause(1600);
            response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({
              heroBanners: [], promo: null, collectionBanners: [], bestSellers: [], newArrivals: [], brands: [], aboutStory: null,
            }));
          } else {
            try {
              const result = await fetch(route, { signal: AbortSignal.timeout(3000) });
              response.writeHead(result.status, { "Content-Type": result.headers.get("content-type") ?? "application/json" })
                .end(Buffer.from(await result.arrayBuffer()));
            } catch { response.writeHead(503).end(); }
          }
        });
        await new Promise((resolve, reject) => { upstream.once("error", reject); upstream.listen(0, "127.0.0.1", resolve); });
        local.BACKEND_INTERNAL_URL = "http://127.0.0.1:" + upstream.address().port;
        local.T16_HOME_FIXTURE_PROXY = local.BACKEND_INTERNAL_URL;
      }
      web = run("runtime-frontend-" + tag, [".next/standalone/server.js"], "frontend", local);
      await ready(origin + "/frontend-health", web.child);
      const test = run(tag, [path.join(root, script), ...args], dir, { T16_HOME_FIXTURE_PROXY: local.T16_HOME_FIXTURE_PROXY }, partitioned);
      let transition = Promise.resolve();
      if (partitioned) test.child.on("message", (message) => {
        if (message !== "next-fixture-suite") return;
        transition = transition.then(async () => {
          api.child.kill();
          await api.done;
          batch++;
          api = startApi();
          await ready(backend + "/api/health", api.child);
          if (test.child.connected) test.child.send("fixture-ready");
        }).catch(() => {
          if (test.child.connected) test.child.send("fixture-failed");
        });
      });
      if (await test.done) process.exitCode = 1;
      await transition;
    } finally {
      web?.child.kill();
      api.child.kill();
      await Promise.allSettled([web?.done, api.done]);
      if (upstream) await new Promise((resolve) => upstream.close(resolve));
    }
  }
  if (fresh && !process.exitCode) {
    const orders = Number(sql(db, 'select count(*) from orders where "checkoutFingerprint" is not null'));
    assert.ok(orders > 0, "Fresh COD checkout failed to persist its fingerprint");
    writeFileSync(path.join(evidence, "fresh-fingerprint.log"), verified + "\nCOD orders with fingerprint: " + orders + "\n");
  }
}
