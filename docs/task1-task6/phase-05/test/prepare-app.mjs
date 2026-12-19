import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const app = path.join(root, "..", "sneakerstore-t16-runtime", "phase05-app");
const checkpoint = path.join(root, "..", "T16_PHASE04_CHECKPOINT");
const evidence = path.join(root, "docs/task1-task6/phase-05/evidence");
const sha = (data) => createHash("sha256").update(data).digest("hex");
const sums = readFileSync(path.join(checkpoint, "SHA256SUMS"));
const manifest = JSON.parse(readFileSync(path.join(checkpoint, "inventory.json"), "utf8"));
const appFiles = sums.toString("utf8").trim().split(/\r?\n/).map((line)=>line.split("  "))
  .filter(([,file])=>/^(backend|frontend)\//.test(file));
for (const [digest, file] of appFiles) assert.equal(sha(readFileSync(path.join(root,file))), digest, file);
assert.ok(!existsSync(app), "Use the existing prepared directory or remove only a failed Phase 05 build with authorization");
mkdirSync(app);
mkdirSync(evidence,{recursive:true});
const allow = /^(comspec|homedrive|homepath|localappdata|path|pathext|programdata|programfiles|systemdrive|systemroot|userprofile|windir|number_of_processors|processor_architecture|temp|tmp)$/i;
const installEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([key])=>allow.test(key))),
  PRISMA_SKIP_POSTINSTALL_GENERATE:"true", NEXT_TELEMETRY_DISABLED:"1", CHECKPOINT_DISABLE:"1",
  NEXT_PUBLIC_APP_URL:"http://127.0.0.1:13007", BACKEND_INTERNAL_URL:"http://127.0.0.1:14007",
};
const npm = "C:/Program Files/nodejs/node_modules/npm/bin/npm-cli.js";
function run(area, name, args, extra={}) {
  const start=Date.now();
  const label=area+"-"+name;
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[npm,...args],{cwd:path.join(app,area),env:{...installEnv,...extra},
      stdio:["ignore","pipe","pipe"],windowsHide:true});
    const out=[];
    child.stdout.on("data",part=>out.push(part)); child.stderr.on("data",part=>out.push(part));
    child.once("error",reject);
    child.once("close",code=>{
      const log="start="+new Date(start).toISOString()+" duration_ms="+(Date.now()-start)+" exit="+code+"\n"+
        Buffer.concat(out).toString("utf8");
      writeFileSync(path.join(evidence,label+".log"),log);
      console.log(label+" exit="+code+" wall_ms="+(Date.now()-start));
      if (code === 0) resolve(); else reject(new Error("Build step failed: "+label));
    });
  });
}
for (const area of ["backend","frontend"]) {
  cpSync(path.join(root,area),path.join(app,area),{recursive:true,filter(source){
    return !path.relative(path.join(root,area),source).split(path.sep).some((part)=>
      /^\.env(?:\.|$)/.test(part)||["node_modules",".next","dist","tsconfig.tsbuildinfo","uploads","coverage"].includes(part));
  }});
}
for (const [digest, file] of appFiles) assert.equal(sha(readFileSync(path.join(app,file))), digest, file);
await Promise.all(["backend","frontend"].map(async area=>{
  await run(area,"recovery-install",["ci","--offline","--no-audit","--no-fund","--loglevel=error"]);
  if(area==="backend") await run(area,"recovery-generate",["run","db:generate"]);
  await run(area,"recovery-build",["run","build"],{NODE_ENV:"production"});
}));
for (const source of ["public",".next/static"]) cpSync(path.join(app,"frontend",source),
  path.join(app,"frontend/.next/standalone",source),{recursive:true});
const build={head:manifest.head,checkpointSha256:sha(sums),backEndPort:14007,frontEndPort:13007,
  node:process.version,buildKind:"local-offline-lockfile",imageDigest:"unavailable",builtUtc:new Date().toISOString(),
  lockfiles:Object.fromEntries(["backend","frontend"].map(area=>[area,sha(readFileSync(path.join(app,area,"package-lock.json")))]))};
writeFileSync(path.join(app,"build.json"),JSON.stringify(build,null,2)+"\n");
writeFileSync(path.join(evidence,"local-build.json"),JSON.stringify(build,null,2)+"\n");
