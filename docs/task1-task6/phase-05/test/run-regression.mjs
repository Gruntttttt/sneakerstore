import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root=fileURLToPath(new URL("../../../../",import.meta.url));
const phase=path.join(root,"docs/task1-task6/phase-05");
const original=path.join(root,"docs/task1-task6/phase-03/test/run-local.mjs");
const temporary=path.join(phase,"test",".regression-"+randomUUID()+".mjs");
const originalText=readFileSync(original,"utf8");
assert.ok(originalText.includes('const evidence = path.join(root, phase, "evidence");'));
const text=originalText.replace('const evidence = path.join(root, phase, "evidence");',
  'const evidence = path.join(root, "docs/task1-task6/phase-05/evidence/regression");')
  .replace('import { pause } from "./support.mjs";','import { setTimeout as pause } from "node:timers/promises";');
mkdirSync(path.join(phase,"evidence/regression"),{recursive:true});
writeFileSync(temporary,text,{flag:"wx"});
try {
  for(const suite of ["vitest","http-qa","smoke","browser-baseline"]) {
    const result=spawnSync(process.execPath,[temporary,suite],{cwd:root,stdio:"inherit",windowsHide:true,timeout:90000});
    if(result.status!==0) process.exitCode=1;
  }
} finally { unlinkSync(temporary); }
