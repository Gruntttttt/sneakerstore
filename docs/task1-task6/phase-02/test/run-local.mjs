import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const runtime = path.join(root, "..", "sneakerstore-t16-runtime");
const phase = "docs/task1-task6/phase-02";
const project = "sneakerstore-t16-test";
const db = "sneakerstore_t16";
const role = "t16_fixture";
const fixture = JSON.parse(readFileSync(path.join(runtime, "runtime.json"), "utf8"));
const vars = new Set(["comspec", "homedrive", "homepath", "localappdata", "number_of_processors", "os", "path", "pathext",
  "processor_architecture", "processor_identifier", "programdata", "programfiles", "systemdrive", "systemroot", "userprofile", "windir"]);
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => vars.has(key.toLowerCase())));
Object.assign(env, {
  DATABASE_URL: `postgresql://${role}:${fixture.databasePassword}@127.0.0.1:15436/${db}?schema=public`,
  AUTH_SECRET: fixture.authSecret, COOKIE_SECURE: "false", HOST: "127.0.0.1", PORT: "14006",
  TEMP: path.join(runtime, "tmp"), TMP: path.join(runtime, "tmp"), UPLOAD_DIR: path.join(runtime, "uploads"),
  BACKEND_INTERNAL_URL: "http://127.0.0.1:14006", NEXT_PUBLIC_APP_URL: "http://127.0.0.1:13006",
  CORS_ORIGINS: "http://127.0.0.1:13006", QA_BASE_URL: "http://127.0.0.1:13006",
  QA_ADMIN_EMAIL: "admin@sneakerstore.vn", QA_ADMIN_PASSWORD: fixture.demoAdminPassword,
  QA_CUSTOMER_PASSWORD: fixture.demoCustomerPassword, NEXT_TELEMETRY_DISABLED: "1",
});
const envFiles = [".env", ".env.local", ".env.development", ".env.development.local", ".env.production", ".env.production.local", ".env.test", ".env.test.local"];
assert.ok(["", "backend", "frontend"].every((dir) => envFiles.every((file) => !existsSync(path.join(root, dir, file)))), "Unexpected dotenv file");

const evidence = path.join(root, phase, "evidence");
mkdirSync(evidence, { recursive: true });
const phase01Run = path.join(runtime, "phase-02-phase01-rerun");
mkdirSync(path.join(phase01Run, "docs/task1-task6/phase-01/evidence"), { recursive: true });
function probe(bin, args, additions = {}) {
  const result = spawnSync(bin, args, { env: { ...env, ...additions }, encoding: "utf8", timeout: 20000 });
  assert.equal(result.status, 0, `Fixture probe failed (${bin})`);
  return result.stdout.trim();
}
const docker = (...args) => probe("docker.exe", ["--context", "desktop-linux", ...args]);
assert.match(docker("context", "inspect", "desktop-linux", "--format", "{{.Endpoints.docker.Host}}"), /^npipe:.*dockerDesktopLinuxEngine$/i);
assert.equal(docker("inspect", "--format",
  '{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}|{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostIp}}|{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostPort}}|{{range .Mounts}}{{.Name}}{{end}}|{{range $net, $cfg := .NetworkSettings.Networks}}{{$net}}{{end}}',
  `${project}-postgres-1`), `${project}|postgres|127.0.0.1|15436|${project}_pgdata|${project}_test`);
assert.equal(docker("inspect", "--format", '{{index .Config.Labels "com.docker.compose.project"}}|{{.HostConfig.NetworkMode}}|{{range .Mounts}}{{if eq .Destination "/srv/uploads"}}{{.Name}}:{{.RW}}{{end}}{{end}}',
  `${project}-gateway-1`), `${project}|none|${project}_uploads:false`);
const sql = "select current_database(), current_user, current_setting('server_version_num'), exists(select 1 from pg_constraint where conname='product_variants_stock_nonnegative')";
const target = probe("C:/Program Files/PostgreSQL/17/bin/psql.exe",
  ["-X", "-w", "-h", "127.0.0.1", "-p", "15436", "-U", role, "-d", db, "-Atqc", sql], { PGPASSWORD: fixture.databasePassword });
assert.match(target, /^sneakerstore_t16\|t16_fixture\|17\d{4}\|t$/);
const verification = `VERIFIED desktop-linux; ${project}; DB ${db}; role ${role}; 127.0.0.1:15436; fixture volumes only; stock CHECK present`;
console.log(verification);

function redact(output) {
  for (const value of Object.values(fixture)) output = output.replaceAll(value, "[redacted]");
  return output.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "[redacted DB URL]")
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "[fixture email]")
    .replace(/\bSNK\d{6}-[A-Z0-9]+\b/g, "[fixture order]");
}

function execute(label, args, directory = "", extras = {}) {
  const started = new Date();
  const child = spawn(process.execPath, args, {
    cwd: path.resolve(root, directory), env: { ...env, ...extras }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  });
  const output = [];
  child.stdout.on("data", (chunk) => output.push(chunk));
  child.stderr.on("data", (chunk) => output.push(chunk));
  const result = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => {
      const finished = new Date();
      const details = `node ${args.join(" ")}\nstart=${started.toISOString()} end=${finished.toISOString()} seconds=${((finished - started) / 1000).toFixed(2)} exit=${code}\n`;
      const text = details + redact(Buffer.concat(output).toString("utf8"));
      writeFileSync(path.join(evidence, `${label}.log`), verification + "\n" + text);
      if (!label.startsWith("runtime-")) console.log(text);
      resolve(code);
    });
  });
  return { child, result };
}

async function wait(url, child) {
  for (let attempt = 0; attempt < 40 && child.exitCode === null; attempt++) {
    if ((await fetch(url, { signal: AbortSignal.timeout(1000) }).catch(() => null))?.ok) return;
    await pause(500);
  }
  throw new Error(`Local readiness failed at ${url}`);
}

for (const port of [13006, 14006]) {
  const server = createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
  await new Promise((resolve) => server.close(resolve));
}
for (const source of ["public", ".next/static"]) {
  cpSync(path.join(root, "frontend", source), path.join(root, "frontend/.next/standalone", source), { recursive: true });
}
const tests = [
  ["smoke", ["docs/task1-task6/phase-00/test/website-smoke.mjs"]],
  ["http-qa", ["scripts/qa-e2e.mjs"]],
  ["browser-baseline", ["docs/task1-task6/phase-00/test/browser-smoke.mjs", "--checkout"]],
  ["browser-phase-01", [path.join(root, "docs/task1-task6/phase-01/test/browser-acceptance.mjs")], phase01Run],
  ["browser-phase-02", [`${phase}/test/browser-acceptance.mjs`]],
];
for (const [label, args, directory] of tests) {
  if (process.argv[2] && process.argv[2] !== label) continue;
  // Suites use separate local application processes, each with the normal rate limit.
  const backend = execute(`runtime-backend-${label}`, ["dist/index.js"], "backend", { NODE_ENV: "development" });
  let frontend;
  try {
    await wait("http://127.0.0.1:14006/api/health", backend.child);
    frontend = execute(`runtime-frontend-${label}`, [".next/standalone/server.js"], "frontend",
      { NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: "13006" });
    await wait("http://127.0.0.1:13006/frontend-health", frontend.child);
    if ((await execute(label, args, directory).result) !== 0) process.exitCode = 1;
  } finally {
    frontend?.child.kill();
    backend.child.kill();
    await Promise.allSettled([frontend?.result, backend.result]);
  }
}
