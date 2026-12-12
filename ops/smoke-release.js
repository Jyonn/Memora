import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { packageRelease } from "./package-release.js";

const run = promisify(execFile);
const host = "127.0.0.1";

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

async function smoke(revision) {
  const dir = await mkdtemp(join(tmpdir(),"memora-release-smoke-"));
  let child, ended;
  try {
    const app = join(dir,"app"), bundle = join(dir,"release.tar");
    const release = await packageRelease({output:bundle,revision});
    await mkdir(app,{mode:0o700});
    await run("tar",["-xf",bundle,"-C",app],{timeout:10000});
    const install = await run("npm",["ci","--omit=dev","--no-audit","--no-fund"],{cwd:app,timeout:120000});
    if (install.stdout.trim()) console.log(install.stdout.trim());
    await assert.rejects(stat(join(app,"node_modules","playwright-core")),{code:"ENOENT"});

    const port = await choosePort(process.env.MEMORA_SMOKE_PORT);
    const origin = "https://memora.example.invalid";
    const db = join(dir,"smoke.sqlite");
    const env = {NODE_ENV:"production",RELEASE_STAGE:"pilot",HOST:host,PORT:String(port),APP_ORIGIN:origin,
      DATABASE_PATH:db,APP_SECRET:randomBytes(32).toString("hex"),MAIL_API_KEY:"synthetic-not-a-provider-key",
      MAIL_FROM:"sender@example.invalid",SUPPORT_EMAIL:"support@example.invalid",PILOT_ORGANIZERS:"organizer@example.invalid",
      SERVICE_OPERATOR:"Memora release inspection",BACKUP_MAX_RETENTION_DAYS:"30"};
    const offline = await run(process.execPath,["ops/check-config.js"],{cwd:app,env,timeout:5000});
    assert.equal(JSON.parse(offline.stdout).database,"new");
    await assert.rejects(stat(db),{code:"ENOENT"});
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
    assert.equal((await stat(db)).mode&0o777,0o600);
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
    return {...release,productionDependencies:true,networkDeliveryTested:false,publicEndpointTested:false};
  } finally {
    if (child) {child.kill(); await ended;}
    await rm(dir,{recursive:true,force:true});
  }
}

try {
  if (process.argv.length>3) throw new Error("Usage: npm run test:release -- [FULL_COMMIT]");
  console.log(JSON.stringify(await smoke(process.argv[2]||"HEAD")));
} catch (error) {
  console.error("Release smoke test failed:",error.message);
  process.exitCode = 1;
}
