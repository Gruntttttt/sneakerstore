import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const runtime = path.join(root, "..", "sneakerstore-t16-runtime");
const project = "sneakerstore-t16-p04-test";
const stage = mkdtempSync(path.join(runtime, "phase04-linux-"));
const input = path.join(stage, "input");
const output = path.join(stage, "evidence");
const phase = path.join(root, "docs/task1-task6/phase-04");
const evidence = path.join(phase, "evidence");
for (const target of [output, evidence, ...["images","migrations","test","units","zhost"].map((sub) => path.join(input,sub))]) {
  mkdirSync(target,{ recursive: true });
}
function stageFile(source, target) {
  writeFileSync(path.join(input,target),readFileSync(source,"utf8").replace(/\r\n/g,"\n"));
}
for (const name of ["backup.sh","backup-status.sh","backup-verify.sh","backup-set-lib.sh","backup-snapshot.sql","lib.sh","restore.sh","verify.sh"]) {
  stageFile(path.join(root,"infra/zhost",name),"zhost/"+name);
}
for (const name of ["sneakerstore-backup.service","sneakerstore-backup.timer"]) stageFile(path.join(root,"infra/zhost/systemd",name),"units/"+name);
for (const name of ["fixture.sql","run-fixture.sh","alert-mock.sh"]) stageFile(path.join(phase,"test",name),"test/"+name);
const migrations = readdirSync(path.join(root,"backend/prisma/migrations"),{withFileTypes:true}).filter((item)=>item.isDirectory());
assert.equal(migrations.length,4);
for (const {name} of migrations) {
  mkdirSync(path.join(input,"migrations",name));
  stageFile(path.join(root,"backend/prisma/migrations",name,"migration.sql"),"migrations/"+name+"/migration.sql");
}
for (const [index,name] of ["active","archived","avatar","banner","brand","category","order-snapshot"].entries()) {
  cpSync(path.join(root,"frontend/public/images/shoes","sneaker-0"+(index+1)+".jpg"),path.join(input,"images",name+".jpg"));
}
const docker = (...args) => execFileSync("docker.exe",["--context","desktop-linux",...args],{encoding:"utf8",timeout:30000}).trim();
assert.match(docker("context","inspect","desktop-linux","--format","{{.Endpoints.docker.Host}}"),/^npipe:.*dockerDesktopLinuxEngine$/i);
const worktree=path.resolve(root).replaceAll("\\","/");
const revision=execFileSync("git.exe",["-c","safe.directory="+worktree,"-C",root,"rev-parse","HEAD"],{encoding:"utf8"}).trim();
assert.equal(revision,"a8f08eebde99908231e0777739083ca86a82e71c");
const name=project+"-"+path.basename(stage).split("-").at(-1).toLowerCase();
const id=docker("create","--pull=never","--name",name,"--label","com.docker.compose.project="+project,
  "--label","t16.fixture=phase04-backup","--network","none","--read-only","--user","999:999","--cap-drop","ALL",
  "--security-opt","no-new-privileges","--memory","512m","--pids-limit","128",
  "--tmpfs","/tmp:rw,size=384m,mode=1777","--tmpfs","/var/lib/postgresql/data:rw,size=1m",
  "--mount","type=bind,src="+input+",dst=/input,readonly",
  "--mount","type=bind,src="+output+",dst=/evidence","--env","T16_P04_CONTAINER="+project,
  "--env","SS_BACKUP_SOURCE_REVISION="+revision,"--entrypoint","/usr/bin/bash","postgres:17.12-bookworm","/input/test/run-fixture.sh");
assert.match(id,/^[0-9a-f]{64}$/);
try {
  const shape=JSON.parse(docker("inspect",id))[0];
  assert.equal(shape.Id,id);
  assert.equal(shape.Config.Labels["t16.fixture"],"phase04-backup");
  assert.equal(shape.Config.Labels["com.docker.compose.project"],project);
  assert.equal(shape.HostConfig.NetworkMode,"none");
  assert.equal(shape.HostConfig.Privileged,false);
  assert.equal(shape.HostConfig.ReadonlyRootfs,true);
  assert.deepEqual(shape.HostConfig.CapDrop,["ALL"]);
  assert.equal(shape.Config.User,"999:999");
  assert.deepEqual(shape.Mounts.filter((mount)=>mount.Type!=="tmpfs").map(({Destination,RW})=>({Destination,RW})).sort((a,b)=>a.Destination.localeCompare(b.Destination)),
    [{Destination:"/evidence",RW:true},{Destination:"/input",RW:false}]);
  assert.deepEqual(Object.keys(shape.HostConfig.Tmpfs).sort(),["/tmp","/var/lib/postgresql/data"]);
  const started=new Date().toISOString();
  const run=spawnSync("docker.exe",["--context","desktop-linux","start","-a",id],{encoding:"utf8",timeout:180000,maxBuffer:2*1024*1024});
  const body = (run.stdout ?? "") + (run.stderr ?? "");
  const header="VERIFIED desktop-linux; "+project+"; network none; rootfs read-only; uid 999; no Docker socket\n"+
    "start="+started+" end="+new Date().toISOString()+" exit="+run.status+"\n";
  writeFileSync(path.join(evidence,"runtime.log"),header+body);
  console.log(header+body.trim());
  for(const file of readdirSync(output,{withFileTypes:true})) {
    assert.ok(file.isFile() && /^[a-zA-Z0-9_-]+\.(log|tsv|txt|sha256)$/.test(file.name),"Unexpected evidence file");
    cpSync(path.join(output,file.name),path.join(evidence,file.name));
  }
  assert.equal(run.status,0,"Linux fixture suite failed");
  assert.match(body,/BACKUP_RUNTIME PASS/);
} finally {
  assert.equal(docker("inspect","--format",'{{index .Config.Labels "t16.fixture"}}',id),"phase04-backup");
  docker("rm","-fv",id);
}
