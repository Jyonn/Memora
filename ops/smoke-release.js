import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { strFromU8, unzipSync } from "fflate";
import { packageRelease } from "./package-release.js";
import { databaseVersion } from "../src/store.js";

const run = promisify(execFile);
const host = "127.0.0.1";
const priorSchema = "244236e4b264718d71962fc678e6c50398cf848f";

async function seedUpgrade(dir,database) {
  const old = join(dir,"previous");
  const archive = join(dir,"previous.tar");
  await mkdir(old,{mode:0o700});
  await run("git",["archive","--format=tar","--output="+archive,priorSchema,"src/store.js"],{timeout:10000});
  await run("tar",["-xf",archive,"-C",old],{timeout:10000});
  const {stdout} = await run(process.execPath,["test/fixtures/seed-upgrade.js",join(old,"src","store.js"),database],{timeout:5000});
  return JSON.parse(stdout);
}

async function assertUpgrade(get, database, fixture, origin) {
  const path = "/m/"+fixture.space;
  const owner = {Cookie:"__Host-memora_session="+fixture.session};
  const visitor = {Cookie:"__Host-memora_visitor="+fixture.visitor};
  const check = async(route,headers,status)=>{
    const response = await get(route,{headers});
    assert.equal(response.status,status);
    return response.text();
  };
  assert.match(await check("/spaces",owner,200),/迁移纪念页/);
  assert.doesNotMatch(await check(path,{},404),/旧库保存的故事/);
  const known = await check(path,visitor,200);
  assert.match(known,/旧库保存的故事/);
  assert.doesNotMatch(known,/这段旧回忆仍待家人审核/);
  assert.match(await check(path+"/my-memories",visitor,200),/这段旧回忆仍待家人审核/);
  assert.doesNotMatch(await check(path,owner,200),/这段旧回忆仍待家人审核/);
  const queue = "/spaces/"+fixture.space+"/edit?section=moderation";
  const pending = await check(queue,owner,200);
  assert.match(pending,/这段旧回忆仍待家人审核/);
  const approval = pending.match(/href="([^"]+\/memories\/[^"]+\/approve)"/)?.[1];
  assert.ok(approval);
  const post = (route, fields) => get(route,{method:"POST",headers:{...owner,Origin:origin},body:new URLSearchParams(fields)});
  function confirmationFields(markup) {
    const fields = {confirm:"yes"};
    for (const name of ["confirmation_until","confirmation_proof"]) {
      fields[name] = markup.match(new RegExp('name="'+name+'" value="([^"]+)"'))?.[1];
      assert.ok(fields[name]);
    }
    return fields;
  }
  const review = await check(approval,owner,200);
  assert.match(review,/有权访问这个空间的亲友和家属管理者/);
  assert.doesNotMatch(await check(path,visitor,200),/这段旧回忆仍待家人审核/);
  assert.equal((await post(approval,confirmationFields(review))).status,303);
  assert.match(await check(path,visitor,200),/这段旧回忆仍待家人审核/);
  const hide = approval.replace(/\/approve$/,"/hide")+"?queue=published";
  assert.equal((await post(hide,confirmationFields(await check(hide,owner,200)))).status,303);
  assert.doesNotMatch(await check(path,owner,200),/这段旧回忆仍待家人审核/);
  assert.match(await check(path+"/my-memories",visitor,200),/已暂停展示/);
  assert.match(await check(queue+"&queue=hidden",owner,200),/这段旧回忆仍待家人审核/);
  await check("/i/"+fixture.invite,{},200);
  await check("/i/"+fixture.revoked,{},404);
  await check(path,{Cookie:"__Host-memora_visitor="+fixture.revokedVisitor},404);
  await check(path+"/my-memories",{Cookie:"__Host-memora_visitor="+fixture.revokedVisitor},404);
  const photo = await get(path+"/photo/oldFixturePhoto1?size=preview",{headers:visitor});
  assert.equal(photo.status,200);
  assert.equal(photo.headers.get("content-type"),"image/webp");
  assert.equal(Buffer.from(await photo.arrayBuffer()).subarray(0,4).toString(),"RIFF");
  await check(path+"/photo/oldFixturePhoto1?size=preview",{},404);
  const exportPath = "/spaces/"+fixture.space+"/export";
  await check(exportPath,visitor,404);
  const archive = await get(exportPath,{headers:owner});
  assert.equal(archive.status,200);
  assert.equal(archive.headers.get("cache-control"),"no-store");
  const files = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  assert.match(strFromU8(files["index.html"]),/念归离线纪念册/);
  assert.match(strFromU8(files["index.html"]),/这段旧回忆仍待家人审核/);
  assert.ok(files["photos/oldFixturePhoto1.webp"]);
  const base = "/spaces/"+fixture.space;
  const album = await check(base+"/edit?section=photos",owner,200);
  const textProof = album.match(/name="text_proof" value="([a-f0-9]{64})"/)?.[1];
  assert.ok(textProof);
  const description = "旧照片完成迁移后补上的画面描述。";
  const update = await get(base+"/photos/oldFixturePhoto1/caption",{method:"POST",headers:{...owner,Origin:origin},
    body:new URLSearchParams({text_proof:textProof,caption:"迁移照片说明",description})});
  assert.equal(update.status,303);
  assert.match(await check(path+"/album/oldFixturePhoto1",visitor,200),new RegExp('alt="'+description+'"'));
  await check(path+"/album/oldFixturePhoto1",{},404);
  const sharing = await check(base+"/edit?section=sharing",owner,200);
  const ticket = sharing.match(/name="invite_ticket" value="([^"]+)"/)?.[1];
  assert.ok(ticket);
  const submit = async()=>{
    const reply = await get(base+"/invites",{method:"POST",headers:{...owner,Origin:origin},
      body:new URLSearchParams({invite_ticket:ticket,label:"迁移后的邀请",days:"7"})});
    assert.equal(reply.status,303);
    return reply.headers.get("location");
  };
  const result = await submit();
  assert.equal(await submit(),result);
  assert.match(await check(result,owner,200),/迁移后的邀请/);
  await check(result,{},404);
  const db = new DatabaseSync(database,{readOnly:true});
  try {
    assert.equal(db.prepare("PRAGMA user_version").get().user_version,databaseVersion);
    assert.equal(db.prepare("SELECT description FROM photos WHERE id='oldFixturePhoto1'").get().description,description);
    assert.equal(db.prepare("SELECT count(*) n FROM invites WHERE label=?").get("迁移后的邀请").n,1);
    assert.equal(db.prepare("SELECT id FROM installation WHERE slot=1").get().id,fixture.installation);
    assert.equal(db.prepare("SELECT count(*) n FROM active_spaces").get().n,1);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  } finally { db.close(); }
}

async function choosePort(raw) {
  if (raw) {
    if (!/^\d{4,5}$/.test(raw) || Number(raw)<1024 || Number(raw)>65535) throw new Error("Invalid MEMORA_SMOKE_PORT.");
    return Number(raw);
  }
  const socket = createServer().listen(0,host);
  await once(socket,"listening");
  const {port} = socket.address();
  await new Promise((resolve,reject)=>socket.close(error=>error?reject(error):resolve()));
  return port;
}

async function smoke(revision,upgrade) {
  const dir = await mkdtemp(join(tmpdir(),"memora-release-smoke-"));
  let child, ended;
  try {
    const app = join(dir,"app"), bundle = join(dir,"release.tar");
    const release = await packageRelease({output:bundle,revision});
    await mkdir(app,{mode:0o700});
    await run("tar",["-xf",bundle,"-C",app],{timeout:10000});
    await writeFile(join(app,".memora-release"),release.commit+" "+release.sha256+"\n",{flag:"wx",mode:0o644});
    const install = await run("npm",["ci","--omit=dev","--no-audit","--no-fund"],{cwd:app,timeout:120000});
    if (install.stdout.trim()) console.log(install.stdout.trim());
    await assert.rejects(stat(join(app,"node_modules","playwright-core")),{code:"ENOENT"});

    const port = await choosePort(process.env.MEMORA_SMOKE_PORT);
    const origin = "https://memora.example.invalid";
    const db = join(dir,"smoke.sqlite");
    const fixture = upgrade ? await seedUpgrade(dir,db) : undefined;
    const env = {NODE_ENV:"production",RELEASE_STAGE:"pilot",HOST:host,PORT:String(port),APP_ORIGIN:origin,
      DATABASE_PATH:db,APP_SECRET:randomBytes(32).toString("hex"),MAIL_API_KEY:"synthetic-not-a-provider-key",
      MAIL_FROM:"sender@example.invalid",SUPPORT_EMAIL:"support@example.invalid",PILOT_ORGANIZERS:"organizer@example.invalid",
      SERVICE_OPERATOR:"Memora release inspection",BACKUP_MAX_RETENTION_DAYS:"30"};
    const offline = await run(process.execPath,["ops/check-config.js"],{cwd:app,env,timeout:5000});
    assert.equal(JSON.parse(offline.stdout).database,upgrade?"matching":"new");
    if (!upgrade) await assert.rejects(stat(db),{code:"ENOENT"});
    child = spawn(process.execPath,["src/server.js","--production-only"],{cwd:app,env,stdio:["ignore","pipe","pipe"]});
    ended = new Promise(resolve=>{child.once("close",resolve);child.once("error",resolve);});
    let output = "";
    child.stderr.on("data",chunk=>{output=(output+chunk).slice(-2000);});
    const address = "http://"+host+":"+port;
    const get = (path,options = {})=>fetch(address+path,{...options,redirect:"manual",signal:AbortSignal.timeout(3000)});
    let ready = false;
    for (let i=0;i<30;i++) {
      if (child.exitCode!==null || child.signalCode) break;
      const reply = await get("/healthz").catch(()=>null);
      if (reply?.ok && (await reply.text()).trim()==="ok") { ready=true; break; }
      await sleep(100);
    }
    if (!ready) throw new Error("The isolated release did not start: "+output);
    const health=await get("/healthz");
    assert.equal(health.headers.get("memora-release"),release.commit);
    assert.equal(health.headers.get("cache-control"),"no-store");
    assert.equal(await health.text(),"ok\n");
    assert.equal((await stat(db)).mode&0o777,0o600);
    const cleanup = await run(process.execPath,["ops/check-deletions.js"],{cwd:app,env,timeout:5000});
    assert.deepEqual(JSON.parse(cleanup.stdout),{healthy:true,pending:0,oldestMinutes:null,journalMinutes:null});
    const home = await get("/");
    assert.equal(home.status,200);
    assert.match(home.headers.get("x-robots-tag")||"",/noindex/);
    const markup = await home.text();
    assert.match(markup,/封闭试用 · 空间仅向受邀亲友开放/);
    const asset = markup.match(/href="(\/styles\.css\?v=[a-f0-9]{16})"/);
    assert.ok(asset);
    const css = await get(asset[1]);
    assert.equal(css.status,200);
    assert.match(css.headers.get("cache-control")||"",/immutable/);
    await css.arrayBuffer();
    const example = await get("/example");
    assert.equal(example.status,200);
    assert.match(await example.text(),/人物与故事为虚构示例/);
    const sitemap = await get("/sitemap.xml");
    assert.equal(sitemap.status,404);
    await sitemap.text();
    const login = await get("/login");
    assert.equal(login.status,200);
    assert.doesNotMatch(await login.text(),/当前是本地预览|使用友间登录/);
    const denied = await get("/login/send",{method:"POST",headers:{Origin:origin},body:new URLSearchParams({email:"unenrolled@example.invalid"})});
    assert.equal(denied.status,403);
    assert.match(await denied.text(),/尚未加入试用/);
    if (fixture) await assertUpgrade(get,db,fixture,origin);
    return {...release,productionDependencies:true,previousSchema:upgrade?priorSchema:null,networkDeliveryTested:false,publicEndpointTested:false};
  } finally {
    if (child) {child.kill(); await ended;}
    await rm(dir,{recursive:true,force:true});
  }
}

try {
  const [revision,mode,...extra] = process.argv.slice(2);
  if (extra.length || (mode && mode!=="--upgrade")) throw new Error("Usage: npm run test:release -- [FULL_COMMIT] [--upgrade]");
  console.log(JSON.stringify(await smoke(revision||"HEAD",mode==="--upgrade")));
} catch (error) {
  console.error("Release smoke test failed:",error.message);
  process.exitCode = 1;
}
