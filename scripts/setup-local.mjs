import { spawnSync } from "node:child_process";
import { constants, copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = new URL("../", import.meta.url);
const { values } = parseArgs({ options: { "skip-docker": { type: "boolean" } } });

function run(command, args) {
  const result = spawnSync(command, args, { cwd: fileURLToPath(root), stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function runNpm(...args) {
  run(process.execPath, [process.env.npm_execpath, ...args]);
}

for (const [example, destination] of [
  ["backend/.env.example", "backend/.env"],
  ["frontend/.env.example", "frontend/.env.local"],
]) {
  try {
    copyFileSync(new URL(example, root), new URL(destination, root), constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
}

if (!values["skip-docker"]) {
  run("docker", ["compose", "up", "-d", "--wait", "postgres"]);
}

runNpm("run", "install:all");
runNpm("run", "db:generate");
runNpm("run", "db:deploy");
runNpm("--prefix", "backend", "run", "db:seed", "--", "--if-empty");
