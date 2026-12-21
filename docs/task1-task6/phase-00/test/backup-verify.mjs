import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const runtime = path.join(root, "..", "sneakerstore-t16-runtime");
const project = "sneakerstore-t16-test";
const source = `${project}-postgres-1`;
const gateway = `${project}-gateway-1`;
const restore = `${project}-restore-1`;
const sourceDb = "sneakerstore_t16";
const targetDb = "sneakerstore_t16_verify";
const user = "t16_fixture";
const gpg = "C:/Program Files/Git/usr/bin/gpg.exe";
const started = new Date();
const records = [];
function log(line) {
  records.push(line);
  console.log(line);
}
function run(file, args, input) {
  const result = spawnSync(file, args, { cwd: root, input, timeout: 60000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  if (result.status !== 0) {
    const diagnostics = result.stderr?.toString().replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "[fixture email]").trim();
    throw new Error(`${path.basename(file)} ${args[0]} exited ${result.status ?? "unavailable"}; ${diagnostics || result.error?.code || "no diagnostic"}`);
  }
  return result.stdout;
}
const docker = (args, input) => run("docker.exe", ["--context", "desktop-linux", ...args], input);
const inspect = (name, fields) => docker(["inspect", "--format", fields, name]).toString().trim();
const checkProject = (name, service) => assert.equal(inspect(name, '{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}'), `${project}|${service}`);
const sql = (container, db, query) => docker(["exec", container, "psql", "-X", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", db, "-Atqc", query]).toString().trim();
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const countsQuery = "select (select count(*) from products),(select count(*) from product_variants),(select count(*) from users),(select count(*) from orders),(select count(*) from _prisma_migrations)";

try {
  checkProject(source, "postgres");
  checkProject(gateway, "gateway");
  checkProject(restore, "restore");
  assert.equal(inspect(restore, '{{.HostConfig.NetworkMode}}|{{if index .HostConfig.Tmpfs "/var/lib/postgresql/data"}}tmpfs{{end}}|{{.State.Health.Status}}'), "none|tmpfs|healthy");
  assert.equal(inspect(gateway, '{{range .Mounts}}{{if eq .Destination "/srv/uploads"}}{{.Name}}:{{.RW}}{{end}}{{end}}'), `${project}_uploads:false`);
  assert.equal(sql(source, sourceDb, "select current_database(), current_user"), `${sourceDb}|${user}`);
  assert.equal(sql(restore, targetDb, "select current_database(), current_user"), `${targetDb}|${user}`);
  assert.equal(sql(restore, targetDb, "select count(*) from information_schema.tables where table_schema='public'"), "0");
  log("Verified fixture source and a separate empty, network-none, tmpfs PostgreSQL restore target.");

  const directory = mkdtempSync(path.join(runtime, "backup-"));
  const gpgHome = path.join(directory, "gpg-home");
  mkdirSync(gpgHome);
  const fixture = readFileSync(path.join(root, "frontend/public/images/shoes/sneaker-01.jpg"));
  docker(["run", "--rm", "--pull", "never", "--network", "none", "-i", "--label", `com.docker.compose.project=${project}`,
    "--mount", `type=volume,src=${project}_uploads,dst=/fixture`, "--entrypoint", "sh", "postgres:17-alpine",
    "-ec", "test ! -e /fixture/phase00-fixture.jpg || cmp -s - /fixture/phase00-fixture.jpg; if test ! -e /fixture/phase00-fixture.jpg; then umask 022; cat > /fixture/phase00-fixture.jpg; fi"], fixture);
  const before = sql(source, sourceDb, countsQuery);
  const dumpStart = performance.now();
  const dump = docker(["exec", source, "pg_dump", "-Fc", "-Z", "6", "-U", user, "-d", sourceDb]);
  const uploads = docker(["exec", gateway, "tar", "-C", "/srv/uploads", "-czf", "-", "phase00-fixture.jpg"]);
  assert.match(docker(["exec", "-i", restore, "pg_restore", "-l"], dump).toString(), /TABLE DATA/);
  log(`Dump plus archive and TOC check: ${((performance.now()-dumpStart)/1000).toFixed(2)} s.`);

  const gpgPosixHome = gpgHome.replaceAll("\\", "/").replace(/^([a-z]):\//i, (_match, drive) => `/${drive.toLowerCase()}/`);
  const gpgArgs = ["--homedir", gpgPosixHome, "--batch", "--yes", "--pinentry-mode", "loopback"];
  const recipient = "phase00-fixture@qa.invalid";
  run(gpg, [...gpgArgs, "--passphrase", "", "--quick-gen-key", recipient, "default", "default", "1d"]);
  const archiveNames = ["db.dump.gpg", "uploads.tgz.gpg"];
  const manifest = [];
  const decrypted = [];
  for (const [index, data] of [dump, uploads].entries()) {
    const name = archiveNames[index];
    const ciphertext = run(gpg, [...gpgArgs, "--trust-model", "always", "--encrypt", "--recipient", recipient], data);
    const artifact = path.join(directory, name);
    writeFileSync(artifact, ciphertext, { flag: "wx" });
    manifest.push(`${hash(ciphertext)}  ${name}`);
  }
  writeFileSync(path.join(directory, "SHA256SUMS"), manifest.join("\n") + "\n", { flag: "wx" });
  for (const line of readFileSync(path.join(directory, "SHA256SUMS"), "utf8").trim().split("\n")) {
    const [digest, name] = line.split("  ");
    const artifact = readFileSync(path.join(directory, name));
    assert.equal(hash(artifact), digest);
    decrypted.push(run(gpg, [...gpgArgs, "--passphrase", "", "--decrypt"], artifact));
  }
  assert.equal(hash(decrypted[0]), hash(dump));
  assert.equal(hash(decrypted[1]), hash(uploads));
  log("Both GPG ciphertext checksums and both decrypted payload hashes match.");

  const restoreStart = performance.now();
  docker(["exec", "-i", restore, "pg_restore", "--exit-on-error", "--single-transaction", "-U", user, "-d", targetDb], decrypted[0]);
  const after = sql(restore, targetDb, countsQuery);
  assert.equal(after, before);
  const restoredFixture = docker(["exec", "-i", restore, "tar", "-xzOf", "-", "phase00-fixture.jpg"], decrypted[1]);
  assert.equal(hash(restoredFixture), hash(fixture));
  log(`Restore and comparison: ${((performance.now()-restoreStart)/1000).toFixed(2)} s; products|variants|users|orders|migrations=${after}; image SHA-256 equal.`);
  log("Portable local backup/restore PASS. No release restore or live mode was invoked.");
} catch (error) {
  log(`FAIL ${error.message}`);
  process.exitCode = 1;
} finally {
  writeFileSync(path.join(runtime, "logs", "backup-verify.txt"),
    `start=${started.toISOString()} end=${new Date().toISOString()} exit=${process.exitCode ?? 0}\n${records.join("\n")}\n`);
}
