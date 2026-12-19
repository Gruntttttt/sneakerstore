import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const original = path.join(root, "docs/task1-task6/phase-03/test/run-local.mjs");
const runner = path.join(root, "docs/task1-task6/phase-04/test", ".regression-" + randomUUID() + ".mjs");
let text = readFileSync(original, "utf8");
assert.ok(text.includes('const evidence = path.join(root, phase, "evidence");'));
assert.ok(text.includes('import { pause } from "./support.mjs";'));
text = text.replace('const evidence = path.join(root, phase, "evidence");',
  'const evidence = path.join(root, "docs/task1-task6/phase-04/evidence");')
  .replace('import { pause } from "./support.mjs";', 'import { setTimeout as pause } from "node:timers/promises";')
  .replace('const suites = [', 'const suites = [\n    ["regression-screenshot", "docs/task1-task6/phase-04/test/regression-screenshot.mjs"],');
writeFileSync(runner, text, { flag: "wx" });
try {
  for (const suite of ["vitest", "http-qa", "smoke", "browser-baseline", "regression-screenshot"]) {
    const run = spawnSync(process.execPath, [runner, suite], { cwd: root, stdio: "inherit", windowsHide: true, timeout: 90000 });
    if (run.status !== 0) process.exitCode = 1;
  }
} finally {
  unlinkSync(runner);
}
