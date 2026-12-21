import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, writeFileSync, readdirSync, mkdtempSync, appendFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { runBusiness, negativeBusinessSmoke } from "./recovery-business.mjs";

const root=fileURLToPath(new URL("../../../../",import.meta.url));
const runtime=path.join(root,"..","sneakerstore-t16-runtime");
const phase=path.join(root,"docs/task1-task6/phase-05");
const checkpoint=path.join(root,"..","T16_PHASE04_CHECKPOINT");
const app=path.join(runtime,"phase05-app");
const build=JSON.parse(readFileSync(path.join(app,"build.json"),"utf8"));
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
assert.equal(build.checkpointSha256,sha(readFileSync(path.join(checkpoint,"SHA256SUMS"))));
const id=randomUUID().slice(0,8);
const pSource="sneakerstore-t16-dr-source";
const pRecovery="sneakerstore-t16-recovery";
const srcDb="sneakerstore_phase04_source";
const targetDb="sneakerstore_recovery";
const src=pSource+"-"+id;
const dst=pRecovery+"-"+id;
const net=dst+"-net";
const base="http://127.0.0.1:13007";
const back="http://127.0.0.1:14007";
const dbPort=Number(process.env.T16_RECOVERY_DB_PORT??15437);
assert.ok([15437,15438,15439].includes(dbPort),"Expected a dedicated recovery loopback port");
const image="postgres:17.12-bookworm";
const stage=mkdtempSync(path.join(runtime,"phase05-dr-"));
const evidence=path.join(phase,"evidence",id);
const logFile=name=>path.join(evidence,name);
const input=path.join(stage,"input");
const media=path.join(stage,"media");
const issued=new Map();
const secret=()=>randomBytes(24).toString("base64url");
const buyerPassword=secret()+"Aa9!";
const adminPassword=secret()+"Aa9!";
const srcPass=secret(), dstPass=secret(), appPass=secret(), ownerPass=secret(), authSecret=secret();
const secrets=[buyerPassword,adminPassword,srcPass,dstPass,appPass,ownerPass,authSecret];
function safe(text) {
  for(const value of secrets) text=text.replaceAll(value,"[secret]");
  return text.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi,"[fixture DSN]")
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi,"[fixture email]");
}
function write(name,text){writeFileSync(logFile(name),safe(text));}
const timeline={};
function event(name, value=new Date().toISOString()){
  assert.ok(!timeline[name],name);
  timeline[name]=new Date(value).toISOString();
  appendFileSync(logFile("timeline.tsv"),name+"\t"+timeline[name]+"\n");
}
function docker(args,{input,allowError=false}={}){
  const result=spawnSync("docker.exe",["--context","desktop-linux",...args],
    {input,encoding:"utf8",timeout:45000,maxBuffer:5*1024*1024,windowsHide:true});
  if(!allowError) assert.equal(result.status,0,safe(result.stderr||"Docker "+args[0]+" failed"));
  return {code:result.status,out:result.stdout??"",err:result.stderr??""};
}
const run=(container,args,options={})=>docker(["exec","-i","-u","999:999",container,...args],options);
const sql=(container,user,db,source)=>run(container,["psql","-X","-qAt","-F","\t","-v","ON_ERROR_STOP=1","-U",user,"-d",db],{input:source}).out.trim();
const qLiteral=value=>"'"+value.replaceAll("'","''")+"'";
const fixturePath=(name)=>path.join(input,name);
for(const name of [input,media,evidence,path.join(stage,"source-credentials"),path.join(stage,"target-credentials")]) mkdirSync(name,{recursive:true});
function copyText(from,to) {
  mkdirSync(path.dirname(to),{recursive:true});
  writeFileSync(to,readFileSync(from,"utf8").replace(/\r\n/g,"\n"));
}
for(const name of ["backup.sh","backup-set-lib.sh","backup-status.sh","backup-verify.sh","backup-snapshot.sql","lib.sh"]) {
  copyText(path.join(root,"infra/zhost",name),fixturePath("zhost/"+name));
}
for(const name of ["baseline.sql","recovery-fixture.sql","recovery.sh"]) copyText(path.join(phase,"test",name),fixturePath(name));
copyText(path.join(root,"docs/task1-task6/phase-04/test/fixture.sql"),fixturePath("fixture04.sql"));
copyText(path.join(root,"infra/postgres/initdb/10-roles.sh"),fixturePath("10-roles.sh"));
const migrations=readdirSync(path.join(root,"backend/prisma/migrations"),{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>x.name).sort();
assert.equal(migrations.length,4);
writeFileSync(fixturePath("migration-names"),migrations.join("\n")+"\n");
for(const [i,name] of ["active","archived","avatar","banner","brand","category","order-snapshot","inactive","after-backup"].entries()) {
  const target=fixturePath("images/"+name+".jpg");
  mkdirSync(path.dirname(target),{recursive:true});
  cpSync(path.join(root,"frontend/public/images/shoes","sneaker-0"+(i+1)+".jpg"),target);
}
for(const [file,value] of [["source-credentials/bootstrap",srcPass],["target-credentials/bootstrap",dstPass],
  ["target-credentials/runtime",appPass],["target-credentials/owner",ownerPass]]) writeFileSync(path.join(stage,file),value+"\n",{flag:"wx"});

function volume(name,project) {
  const out=docker(["volume","create","--label","com.docker.compose.project="+project,
    "--label","t16.dr.run="+id,name]).out.trim();
  assert.equal(out,name);
  const entry=JSON.parse(docker(["volume","inspect",name]).out)[0];
  assert.equal(entry.Labels["t16.dr.run"],id);
  assert.equal(entry.Labels["com.docker.compose.project"],project);
  issued.set(name,entry);
  return name;
}
const bind=(source,dest,ro=true)=>["--mount","type=bind,src="+source+",dst="+dest+(ro?",readonly":"")];
const mount=(name,dest,ro=false)=>["--mount","type=volume,src="+name+",dst="+dest+(ro?",readonly":"")];
function container(name,project,args,expectedMounts,expectedNetwork,expectedPort) {
  const out=docker(["create","--pull=never","--name",name,"--label","com.docker.compose.project="+project,
    "--label","t16.dr.run="+id,"--security-opt","no-new-privileges","--memory","512m","--pids-limit","160",
    "--tmpfs","/tmp:rw,size=160m,mode=1777","--tmpfs","/var/run/postgresql:rw,size=8m,mode=1777",
    ...bind(input,"/input"),...args,image]).out.trim();
  assert.match(out,/^[a-f0-9]{64}$/);
  const inspect=JSON.parse(docker(["inspect",out]).out)[0];
  assert.equal(inspect.Config.Labels["t16.dr.run"],id);
  assert.equal(inspect.Config.Labels["com.docker.compose.project"],project);
  assert.equal(inspect.HostConfig.NetworkMode,expectedNetwork);
  assert.equal(inspect.HostConfig.Privileged,false);
  const shape=inspect.Mounts.filter(x=>x.Type!=="tmpfs").map(x=>[x.Destination,x.Type==="volume"?x.Name:"bind",x.RW]).sort();
  assert.deepEqual(shape,[["/input","bind",false],...expectedMounts].sort());
  const binding=inspect.HostConfig.PortBindings?.["5432/tcp"];
  assert.deepEqual(binding,expectedPort?[{HostIp:"127.0.0.1",HostPort:String(expectedPort)}]:undefined);
  issued.set(name,inspect.Id);
  write(name+".log",JSON.stringify({name,project,network:expectedNetwork,ports:binding??[],mounts:shape,
    noDockerSocket:!shape.some(([destination])=>destination.includes("docker.sock"))},null,2)+"\n");
  docker(["start",out]);
}
async function readyDb(container,user,db) {
  for(let i=0;i<70;i++){
    const ready=run(container,["psql","-X","-Atq","-U",user,"-d",db,"-c","select current_database()"],{allowError:true});
    if(ready.code===0 && ready.out.trim()===db){
      const pid=run(container,["cat","/proc/1/comm"],{allowError:true}).out.trim();
      if(pid==="postgres") return;
    }
    await pause(300);
  }
  throw new Error("DB readiness failed: "+container);
}
function stop(name) {
  if(typeof issued.get(name)!=="string") return;
  const label=docker(["inspect","--format",'{{index .Config.Labels "t16.dr.run"}}',issued.get(name)]).out.trim();
  assert.equal(label,id);
  docker(["stop","--time","3",issued.get(name)]);
}
async function reserve(port) {
  const server=createServer();
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,"127.0.0.1",resolve);});
  await new Promise(resolve=>server.close(resolve));
}
function appRun(label,entry,cwd,env) {
  const inherited=/^(comspec|homedrive|homepath|localappdata|path|pathext|programdata|programfiles|systemdrive|systemroot|userprofile|windir|temp|tmp)$/i;
  const child=spawn(process.execPath,[entry],{cwd,env:{...Object.fromEntries(Object.entries(process.env).filter(([k])=>inherited.test(k))),...env},
    stdio:["ignore","pipe","pipe"],windowsHide:true});
  const output=[];
  child.stdout.on("data",x=>output.push(x)); child.stderr.on("data",x=>output.push(x));
  const done=new Promise((resolve,reject)=>{
    child.once("error",reject);
    child.once("close",(code)=>{write(label+".log",Buffer.concat(output).toString("utf8")+"\nexit="+code+"\n");resolve(code);});
  });
  return {child,done};
}
async function readyWeb(url,proc,tries=40) {
  for(let i=0;i<tries&&proc.child.exitCode===null;i++){
    const response=await fetch(url,{signal:AbortSignal.timeout(800)}).catch(()=>null);
    if(response?.ok) return true;
    await pause(250);
  }
  return false;
}
const boot={};
const sourceUser="t16_p04", targetAdmin="t16_recovery_admin";
let sourceStopped=false;
try{
  assert.match(docker(["context","inspect","desktop-linux","--format","{{.Endpoints.docker.Host}}"]).out.trim(),
    /^npipe:.*dockerDesktopLinuxEngine$/i);
  for(const port of [13007,14007,14008,dbPort]) await reserve(port);
  write("resources.log",docker(["info","--format","linux={{.OSType}} cpus={{.NCPU}} mem_bytes={{.MemTotal}}"]).out);
  const sourceData=volume(src+"-pgdata",pSource), sourceUploads=volume(src+"-uploads",pSource);
  const vault=volume(src+"-keyvault",pSource), handoff=volume(src+"-simulated-offsite",pSource);
  container(src,pSource,["--network","none",...mount(sourceData,"/var/lib/postgresql/data"),
    ...mount(sourceUploads,"/source-uploads"),...mount(vault,"/vault"),...mount(handoff,"/handoff"),
    ...bind(path.join(stage,"source-credentials"),"/credentials"),"--env","POSTGRES_DB="+srcDb,
    "--env","POSTGRES_USER="+sourceUser,"--env","POSTGRES_PASSWORD_FILE=/credentials/bootstrap"],
  [["/var/lib/postgresql/data",sourceData,true],["/source-uploads",sourceUploads,true],["/vault",vault,true],
    ["/handoff",handoff,true],["/credentials","bind",false]],"none");
  await readyDb(src,sourceUser,srcDb);
  docker(["exec","-u","0",src,"install","-d","-m","0700","-o","999","-g","999",
    "/source-uploads/files","/vault/keys","/vault/public","/handoff/sets"]);
  const init= [
    "CREATE TABLE _prisma_migrations (id varchar(36) primary key, checksum varchar(64) not null, finished_at timestamptz, migration_name varchar(255) not null, logs text, rolled_back_at timestamptz, started_at timestamptz not null default now(), applied_steps_count integer not null default 0);",
    ...migrations.flatMap(name=>{
      const data=readFileSync(path.join(root,"backend/prisma/migrations",name,"migration.sql"));
      return [data.toString(), "INSERT INTO _prisma_migrations VALUES (gen_random_uuid()::text,"+qLiteral(sha(data))+
        ",now(),"+qLiteral(name)+",null,null,now(),1);"];
    }),
    readFileSync(fixturePath("fixture04.sql"),"utf8"),readFileSync(fixturePath("recovery-fixture.sql"),"utf8"),
  ].join("\n");
  sql(src,sourceUser,srcDb,init);
  const nodeRequire=createRequire(path.join(app,"backend","package.json"));
  const argon=nodeRequire("@node-rs/argon2");
  const [buyerHash,adminHash]=await Promise.all([argon.hash(buyerPassword),argon.hash(adminPassword)]);
  secrets.push(buyerHash,adminHash);
  sql(src,sourceUser,srcDb,"UPDATE users SET \"passwordHash\"="+qLiteral(buyerHash)+" WHERE id='buyer';"+
    "UPDATE users SET \"passwordHash\"="+qLiteral(adminHash)+" WHERE id='admin';");
  run(src,["bash","-c","for asset in /input/images/*.jpg; do case \"$asset\" in */after-backup.jpg) ;; *) cp \"$asset\" /source-uploads/files/;; esac; done"]);
  const created=run(src,["bash","-c",`gpg --homedir /vault/keys --batch --pinentry-mode loopback --passphrase '' --quick-generate-key 'T16 Phase05 fixture only' rsa2048 encr 1d >/tmp/key.log 2>&1 &&
gpg --homedir /vault/keys --batch --armor --export > /vault/public/recipient.asc &&
gpg --homedir /vault/keys --with-colons --list-keys 2>/dev/null | awk -F: '$1=="fpr"{print $10;exit}'`]).out.trim();
  assert.match(created,/^[0-9A-F]{40}$/);
  const commit=(marker)=>Number(sql(src,sourceUser,srcDb,
    "BEGIN; INSERT INTO store_settings (id,key,value,\"updatedAt\") VALUES ("+qLiteral(marker)+","+qLiteral(marker)+
    ",'synthetic',now()); COMMIT; SELECT floor(extract(epoch from clock_timestamp())*1000)::bigint;"));
  event("T0",commit("dr_before_snapshot"));
  const sourceBaseline=sql(src,sourceUser,srcDb,readFileSync(fixturePath("baseline.sql"),"utf8"));
  const sourceHashes=run(src,["bash","-c","cd /source-uploads/files && sha256sum -- *.jpg"]).out.trim();
  write("source-baseline.tsv",sourceBaseline+"\n");
  write("source-uploads.sha256",sourceHashes+"\n");
  const backupEnv=["env","SS_PROJECT=sneakerstore-t16-p04-test","SS_BACKUP_FIXTURE=1","SS_APP_DIR=/input",
    "SS_BACKUP_DIR=/tmp/phase05-sets","SS_LOCK_DIR=/tmp/phase05-lock","SS_BACKUP_FIXTURE_UPLOADS=/source-uploads/files",
    "SS_BACKUP_GPG_RECIPIENT_FILE=/vault/public/recipient.asc","SS_BACKUP_RECIPIENT_FINGERPRINT="+created,
    "SS_BACKUP_SOURCE_REVISION="+build.head,"SS_BACKUP_SOURCE_STATE=dirty","SS_BACKUP_MIN_FREE_MIB=32",
    "PGHOST=/var/run/postgresql","PGUSER="+sourceUser];
  const backup=run(src,[...backupEnv,"bash","/input/zhost/backup.sh"]);
  const finishedBackup=new Date().toISOString();
  write("source-backup.log",backup.err);
  const set=backup.out.trim();
  assert.match(set,/^\/tmp\/phase05-sets\/[0-9]{8}T[0-9]{15}Z-[A-Za-z0-9]{6}$/);
  const setId=path.posix.basename(set);
  const manifest=run(src,["cat",set+"/manifest.tsv"]).out;
  const entries=Object.fromEntries(manifest.trim().split("\n").map(line=>line.split("\t")));
  event("T1",entries.db_snapshot_utc);
  event("T2",finishedBackup);
  const anchor=backup.err.match(/manifest_sha256=([a-f0-9]{64})\b/)?.[1];
  assert.equal(anchor,sha(manifest));
  const targetSet="/handoff/sets/"+setId;
  const transfer=run(src,[...backupEnv,"SS_BACKUP_OFFSITE_DIR=/handoff/sets","SS_BACKUP_SIMULATED_OFFSITE=1",
    "bash","/input/zhost/backup.sh","--transfer",setId]);
  write("simulated-transfer.log",transfer.out+transfer.err);
  const offsiteCheck=run(src,["bash","/input/zhost/backup-verify.sh",targetSet,anchor]);
  event("T3");
  write("source-backup-verification.log",offsiteCheck.out+offsiteCheck.err);
  write("selected-manifest.tsv",manifest);
  const receipt={id:setId,manifestSha256:anchor,anchorFrom:"source backup process receipt",checkpointSha256:build.checkpointSha256,
    revision:build.head,destination:"simulated local Docker volume",source:src,recovery:dst};
  write("detached-receipt.json",JSON.stringify(receipt,null,2)+"\n");
  event("T4",commit("dr_after_snapshot"));
  run(src,["cp","/input/images/after-backup.jpg","/source-uploads/files/after-backup.jpg"]);
  run(src,["gpgconf","--homedir","/vault/keys","--kill","gpg-agent"],{allowError:true});
  event("T5");
  stop(src);
  sourceStopped=true;
  assert.equal(docker(["inspect","--format","{{.State.Running}}",src]).out.trim(),"false");
  event("T6");
  write("source-isolation.log","Source container stopped; database and uploads named volumes retained. Recovery reads only the handoff and separate key custody volume.\n");

  const recData=volume(dst+"-pgdata",pRecovery);
  docker(["network","create","--driver","bridge","--opt","com.docker.network.bridge.host_binding_ipv4=127.0.0.1",
    "--label","com.docker.compose.project="+pRecovery,"--label","t16.dr.run="+id,net]);
  const netInfo=JSON.parse(docker(["network","inspect",net]).out)[0];
  assert.equal(netInfo.Driver,"bridge");
  assert.equal(netInfo.Options["com.docker.network.bridge.host_binding_ipv4"],"127.0.0.1");
  assert.equal(netInfo.Labels["t16.dr.run"],id);
  container(dst,pRecovery,["--network",net,"--publish","127.0.0.1:"+dbPort+":5432",
    ...mount(recData,"/var/lib/postgresql/data"),...mount(vault,"/vault",true),...mount(handoff,"/handoff",true),
    ...bind(media,"/restore-output",false),...bind(path.join(stage,"target-credentials"),"/credentials"),
    ...bind(fixturePath("10-roles.sh"),"/docker-entrypoint-initdb.d/10-roles.sh"),
    "--env","POSTGRES_DB="+targetDb,"--env","POSTGRES_USER="+targetAdmin,"--env","POSTGRES_PASSWORD_FILE=/credentials/bootstrap",
    "--env","SS_APP_PASSWORD_FILE=/credentials/runtime","--env","SS_OWNER_PASSWORD_FILE=/credentials/owner"],
  [["/var/lib/postgresql/data",recData,true],["/vault",vault,false],["/handoff",handoff,false],
    ["/restore-output","bind",true],["/credentials","bind",false],["/docker-entrypoint-initdb.d/10-roles.sh","bind",false]],net,dbPort);
  await readyDb(dst,targetAdmin,targetDb);
  const gate=["env","T16_RECOVERY_SCOPE=sneakerstore-t16-recovery","bash","/input/recovery.sh"];
  const restore=run(dst,[...gate,"restore",targetSet,anchor,build.head],{allowError:true});
  write("restore.log",restore.out+restore.err);
  assert.equal(restore.code,0,"Restore failed. See restore.log");
  for(const name of ["T7","T8","T9"]) event(name,restore.out.match(new RegExp("^"+name+" (.+)$","m"))?.[1].trim());
  const restoredBaseline=sql(dst,targetAdmin,targetDb,readFileSync(fixturePath("baseline.sql"),"utf8"));
  write("restored-baseline.tsv",restoredBaseline+"\n");
  assert.equal(restoredBaseline,sourceBaseline,"Baseline DB differs");
  const mediaDir=path.join(media,"uploads");
  const recoveredHashes=readdirSync(mediaDir).sort().map(file=>sha(readFileSync(path.join(mediaDir,file)))+"  "+file).join("\n");
  assert.equal(recoveredHashes,sourceHashes,"Restored uploads differ");
  assert.ok(!readdirSync(mediaDir).includes("after-backup.jpg"));
  write("restored-uploads.sha256",recoveredHashes+"\n");
  const roleOutput=sql(dst,targetAdmin,targetDb,readFileSync(path.join(phase,"test","role-check.sql"),"utf8"));
  write("db-roles.tsv",roleOutput+"\n");
  assert.match(roleOutput,/permissions_verified\s+t/);
  assert.match(roleOutput,/stock_write_guard\s+t/);

  const localVersion="phase05-local-"+build.head.slice(0,12);
  const baseEnv={AUTH_SECRET:authSecret,COOKIE_SECURE:"false",HOST:"127.0.0.1",PORT:"14007",UPLOAD_DIR:mediaDir,APP_VERSION:localVersion,
    NEXT_PUBLIC_APP_URL:base,FRONTEND_URL:base,CORS_ORIGINS:base,BACKEND_INTERNAL_URL:back,NEXT_TELEMETRY_DISABLED:"1"};
  const dbUrl="postgresql://ss_app:"+appPass+"@127.0.0.1:"+dbPort+"/"+targetDb+"?schema=public";
  event("T10");
  boot.api=appRun("backend-runtime","dist/index.js",path.join(app,"backend"),{...baseEnv,DATABASE_URL:dbUrl,NODE_ENV:"development"});
  assert.ok(await readyWeb(back+"/api/health",boot.api),"Backend DB readiness failed");
  boot.web=appRun("frontend-runtime",".next/standalone/server.js",path.join(app,"frontend"),{...baseEnv,NODE_ENV:"production",HOSTNAME:"127.0.0.1",PORT:"13007"});
  assert.ok(await readyWeb(base+"/frontend-health",boot.web),"Frontend readiness failed");
  event("T11");
  const imageHashes=Object.fromEntries(recoveredHashes.split("\n").map(line=>line.split("  ").reverse()));
  const tests=await runBusiness({base,back,buyerPassword,adminPassword,evidence,mediaDir,imageHashes,localVersion});
  write("business.log",tests.join("\n")+"\n");
  event("T12");
  const result={...receipt,timeline,baselineEqual:true,uploadsEqual:true,businessCases:tests.length,
    rpoMs:Date.parse(timeline.T5)-Date.parse(timeline.T1),rtoMs:Date.parse(timeline.T12)-Date.parse(timeline.T5),
    transactionsRecovered:1,transactionsAfterSnapshot:1,fixture: "same physical host, two isolated clusters",
    app:{frontend:base,backend:back,postgresPort:dbPort,mode:"local recovery build"},
  };
  write("dr-metrics.json",JSON.stringify(result,null,2)+"\n");
  await runFailures({dst,targetAdmin,targetDb,targetSet,anchor,gate,dbUrl,baseEnv});
  writeFileSync(path.join(phase,"evidence","latest-run.txt"),id+"\n");
  console.log("PHASE05 LOCAL DR PASS run="+id+" backup="+setId+" RPO_ms="+result.rpoMs+" RTO_ms="+result.rtoMs);
} catch(error) {
  write("recovery-failed.log",String(error.stack??error)+"\n");
  throw error;
} finally {
  for(const proc of [boot.web,boot.api]) if(proc) { proc.child.kill(); await proc.done; }
  if(issued.has(dst)) stop(dst);
  if(!sourceStopped&&issued.has(src)) stop(src);
}

async function runFailures({dst,targetAdmin,targetDb,targetSet,anchor,gate,dbUrl,baseEnv}) {
  const { stageFailures } = await import("./recovery-failures.mjs");
  const log=await stageFailures({run,sql,dst,targetAdmin,targetDb,targetSet,anchor,gate,revision:build.head});
  const invalid=appRun("negative-backend-runtime","dist/index.js",path.join(app,"backend"),{
    ...baseEnv,DATABASE_URL:dbUrl.replace("/"+targetDb,"/sneakerstore_negative_missing_db"),NODE_ENV:"development",PORT:"14008",
  });
  try {
    assert.equal(await readyWeb("http://127.0.0.1:14008/api/health",invalid,8),false);
    log.push("PASS backend process with missing fixture DB never passed readiness; frontend publication gate would stop");
  } finally { invalid.child.kill(); await invalid.done; }
  assert.ok(await negativeBusinessSmoke(base),"Health-positive but business-negative gate must reject");
  log.push("PASS readiness was healthy but a deliberately mismatched business invariant rejected the acceptance gate");
  write("failures.log",log.join("\n")+"\n");
}
