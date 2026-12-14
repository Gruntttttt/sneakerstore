import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";

const root = new URL("../", import.meta.url);
const { values } = parseArgs({ options: {
  "skip-docker": { type: "boolean" },
  "env-only": { type: "boolean" },
} });

function run(command, args) {
  const result = spawnSync(command, args, { cwd: fileURLToPath(root), stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function runNpm(...args) {
  run(process.execPath, [process.env.npm_execpath, ...args]);
}

function load(path) {
  const file = new URL(path, root);
  return existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : null;
}

function create(path, settings) {
  const text = Object.entries(settings).map(([key, value]) => key + "=" + value).join("\n");
  writeFileSync(new URL(path, root), text + "\n", { flag: "wx", mode: 0o600 });
  console.log("Created " + path);
}

function check(condition, message) {
  if (!condition) throw new Error(message);
}

const local = load(".env");
const api = load("backend/.env");
const web = load("frontend/.env.local");
const url = "http://localhost:3000";
const secret = () => randomBytes(32).toString("hex");
const docker = !values["skip-docker"];
check(process.env.NODE_ENV !== "production" && api?.NODE_ENV !== "production" &&
  local?.NODE_ENV !== "production", "Local setup is disabled in production.");
for (const name of ["DATABASE_URL", "POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB", "AUTH_SECRET"]) {
  check(process.env[name] === undefined, "Unset " + name + " in this shell before local setup.");
}
check(!web || (web.NEXT_PUBLIC_APP_URL === url && web.BACKEND_INTERNAL_URL === "http://127.0.0.1:4000"),
  "Review frontend/.env.local. Expected localhost:3000 and API on 127.0.0.1:4000.");
let db;
if (api || !docker) {
  check(api?.DATABASE_URL, "Set DATABASE_URL in backend/.env for your local PostgreSQL.");
  try { db = new URL(api.DATABASE_URL); } catch { throw new Error("Invalid local DATABASE_URL."); }
  check(["postgresql:", "postgres:"].includes(db.protocol) &&
    ["localhost", "127.0.0.1", "[::1]"].includes(db.hostname) &&
    !db.searchParams.has("host") && db.pathname.length > 1,
    "Use a dedicated local PostgreSQL database for setup.");
}

if (docker) {
  check(local || !api, "Existing backend/.env detected. Restore the matching root .env or use --skip-docker with a running local DB.");
  const settings = local ?? {
    POSTGRES_USER: "postgres",
    POSTGRES_DB: "sneakerstore",
    POSTGRES_PASSWORD: secret(),
    AUTH_SECRET: secret(),
  };
  const { POSTGRES_USER: user, POSTGRES_DB: name, POSTGRES_PASSWORD: password, AUTH_SECRET: key } = settings;
  check([user, name].every(v => v && /^[a-zA-Z0-9_]+$/.test(v)) &&
    password && /^[a-zA-Z0-9_-]+$/.test(password) && key?.length >= 32,
    "Check POSTGRES_USER, POSTGRES_DB, POSTGRES_PASSWORD and AUTH_SECRET in the root .env.");
  if (db) {
    check((db.port || "5432") === "5432" && db.username === user &&
      db.password === password && db.pathname === "/" + name && api.AUTH_SECRET === key,
      "The two local environment files disagree. Restore matching values before setup.");
  }
  if (!local) create(".env", settings);
  if (!api) create("backend/.env", {
    NODE_ENV: "development",
    PORT: 4000,
    HOST: "127.0.0.1",
    DATABASE_URL: "postgresql://" + user + ":" + password + "@127.0.0.1:5432/" + name + "?schema=public",
    NEXT_PUBLIC_APP_URL: url,
    CORS_ORIGINS: url,
    COOKIE_SECURE: false,
    RATE_LIMIT_ENABLED: true,
    API_RATE_LIMIT: 240,
    SIMULATE_UNHEALTHY: false,
    AUTH_SECRET: key,
    UPLOAD_DIR: "./uploads",
  });
}
if (!web) create("frontend/.env.local", {
  NEXT_PUBLIC_APP_URL: url,
  BACKEND_INTERNAL_URL: "http://127.0.0.1:4000",
  BACKEND_FETCH_TIMEOUT_MS: 4500,
});
console.log("Local configuration checked. Existing files were preserved.");
if (values["env-only"]) process.exit(0);

if (!values["skip-docker"]) {
  run("docker", ["compose", "up", "-d", "--wait", "postgres"]);
}

runNpm("run", "install:all");
runNpm("run", "db:generate");
runNpm("run", "db:deploy");
runNpm("--prefix", "backend", "run", "db:seed", "--", "--if-empty");
