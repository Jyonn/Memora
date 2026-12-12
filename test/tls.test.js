import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { createServer as createHttpServer, request as forward } from "node:http";
import { createServer, request } from "node:https";
import { setTimeout as delay } from "node:timers/promises";
import sharp from "sharp";
import { fetchPublic } from "../ops/watch-public.js";
import { unzipSync } from "fflate";
import { createApp } from "../src/server.js";
import { buildPages } from "../ops/build-pages.js";

const exec = promisify(execFile);
const run = async server => {
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  return server.address().port;
};
const close = async server => {
  const ended = new Promise(done=>server.close(done));
  server.closeAllConnections?.();
  await ended;
};

async function availablePort() {
  const socket = createHttpServer();
  const port = await run(socket);
  await close(socket);
  return port;
}

async function launchNginx(t, {dir, port, upstream, key, crt, acmeOnly=false}) {
  const http = await availablePort();
  const acme = join(dir,".well-known","acme-challenge");
  await mkdir(acme,{recursive:true});
  await writeFile(join(acme,"fixture"),"memora-acme\n");
  await writeFile(join(acme,".hidden"),"not-a-challenge\n");
  const filename = acmeOnly ? "memora-acme.nginx.conf" : "memora.nginx.conf";
  const template = await readFile(new URL("../ops/tencent/"+filename,import.meta.url),"utf8");
  const site = template.replace("listen 80;",`listen 127.0.0.1:${http};`)
    .replace("listen 443 ssl;",`listen 127.0.0.1:${port} ssl;`)
    .replace("/etc/letsencrypt/live/MEMORA_DOMAIN/fullchain.pem",`"${crt}"`)
    .replace("/etc/letsencrypt/live/MEMORA_DOMAIN/privkey.pem",`"${key}"`)
    .replaceAll("MEMORA_DOMAIN","127.0.0.1")
    .replaceAll("127.0.0.1:4173",`127.0.0.1:${upstream}`)
    .replace("/var/lib/memora-acme",`"${dir}"`)
    .replaceAll("/var/log/nginx/memora-error.log",`"${join(dir,"site-error.log")}"`);
  for (const sub of ["body","proxy","fastcgi","uwsgi","scgi"]) await mkdir(join(dir,sub));
  await writeFile(join(dir,"nginx.conf"),`pid nginx.pid;
error_log stderr;
events {}
http {
  access_log parent-access.log combined;
  error_log parent-error.log info;
  client_body_temp_path body;
  proxy_temp_path proxy;
  fastcgi_temp_path fastcgi;
  uwsgi_temp_path uwsgi;
  scgi_temp_path scgi;
  ${site}
}
`);
  const binary = process.env.NGINX || "nginx";
  const options = ["-p",dir+"/","-c","nginx.conf","-e","stderr"];
  await exec(binary,[...options,"-t"]);
  const child = spawn(binary,[...options,"-g","daemon off;"],{stdio:["ignore","ignore","pipe"]});
  const stopped = once(child,"close");
  let errors = "";
  child.stderr.on("data",chunk=>{ errors=(errors+chunk).slice(-4000); });
  t.after(async()=>{ if (child.exitCode===null) child.kill(); await stopped; });
  const host = acmeOnly ? "api.memora.jyonn.space" : "127.0.0.1";
  const probe = (path, headers={host}) => new Promise((resolve,reject)=>{
    // Fetch rewrites Host to the loopback URL instead of exercising this virtual host.
    const req = forward({hostname:"127.0.0.1",port:http,path,headers,signal:AbortSignal.timeout(1000)},reply=>{
      const chunks=[];
      reply.on("data",chunk=>chunks.push(chunk));
      reply.on("error",reject);
      reply.on("end",()=>resolve(new Response(Buffer.concat(chunks),{status:reply.statusCode,headers:reply.headers})));
    });
    req.on("error",reject);
    req.end();
  });
  for (let attempt=0;attempt<50;attempt++) {
    if (child.exitCode!==null) break;
    const response = await probe("/.well-known/acme-challenge/fixture").catch(()=>null);
    if (response?.status===200) {
      assert.equal(await response.text(),"memora-acme\n");
      return {http,probe,readLogs:async()=>{
        const files=await Promise.all(["parent-access.log","parent-error.log","site-error.log"].map(file=>
          readFile(join(dir,file),"utf8").catch(error=>{if (error.code==="ENOENT") return "";throw error;})));
        return [...files,errors];
      }};
    }
    await delay(30);
  }
  throw new Error("Nginx did not serve its isolated ACME route: "+errors);
}

const nginxRequested = process.env.MEMORA_TEST_NGINX === "1";
test("the monitoring HTTPS probe rejects untrusted certs and does not follow redirects",{timeout:10000},async(t)=>{
  const dir=await mkdtemp(join(tmpdir(),"memora-watch-tls-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const key=join(dir,"key.pem"), crt=join(dir,"cert.pem");
  await exec(process.env.OPENSSL||"openssl",["req","-x509","-newkey","rsa:2048","-nodes","-sha256","-days","1",
    "-subj","/CN=localhost","-addext","subjectAltName=IP:127.0.0.1","-keyout",key,"-out",crt]);
  const seen=[];
  const server=createServer({key:await readFile(key),cert:await readFile(crt)},(req,res)=>{
    seen.push(req.url);
    res.writeHead(302,{Location:"/not-followed"});
    res.end();
  });
  const port=await run(server);
  t.after(()=>close(server));
  const address="https://127.0.0.1:"+port+"/redirect";
  await assert.rejects(fetchPublic(address,{}),{code:"DEPTH_ZERO_SELF_SIGNED_CERT"});
  assert.deepEqual(seen,[]);
  const {stdout}=await exec(process.execPath,["--input-type=module","-e",`
    import { fetchPublic } from ${JSON.stringify(new URL("../ops/watch-public.js",import.meta.url).href)};
    const reply=await fetchPublic(process.argv[1],{});
    console.log(JSON.stringify({status:reply.status,expiry:reply.expiry}));
  `,address],{env:{...process.env,NODE_EXTRA_CA_CERTS:crt},timeout:4000});
  const reply=JSON.parse(stdout);
  assert.equal(reply.status,302);
  assert.ok(reply.expiry>Date.now() && reply.expiry<Date.now()+2*86400000);
  assert.deepEqual(seen,["/redirect"]);
});
if (nginxRequested) test("Nginx first-certificate site exposes only the challenge files on the API host",{timeout:10000},async(t)=>{
  const dir = await mkdtemp(join(tmpdir(),"memora-acme-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const site = await launchNginx(t,{dir,acmeOnly:true});
  const code = "synthetic_acme_callback_code", state = "synthetic_acme_callback_state";
  for (const path of ["/","/healthz","/login","/.well-known/acme-challenge/","/.well-known/acme-challenge/missing","/.well-known/acme-challenge/.hidden",`/auth/frienden/callback?code=${code}&state=${state}`]) {
    const response = await site.probe(path);
    assert.equal(response.status,404,path);
    assert.equal(response.headers.has("location"),false);
    assert.equal(response.headers.has("set-cookie"),false);
    assert.equal(response.headers.get("cache-control"),"no-store");
    assert.doesNotMatch(await response.text(),new RegExp(code+"|"+state));
  }
  assert.equal((await site.probe("/.well-known/acme-challenge/fixture",{host:"another.example.org"})).status,404);
  assert.ok((await site.readLogs()).every(log=>!log.includes(code)&&!log.includes(state)),"Bootstrap logged callback query");
});
const stages = [["public",false],["pilot",false],...(nginxRequested?[["pilot",true]]:[])];
for (const [stage, nginx] of stages) test(`${nginx?"Nginx":"real HTTPS reverse proxy"} protects private links in ${stage} mode`, {timeout:20000}, async(t)=>{
  const dir = await mkdtemp(join(tmpdir(),"memora-tls-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const key = join(dir,"key.pem"), crt = join(dir,"cert.pem");
  await exec(process.env.OPENSSL || "openssl",[
    "req","-x509","-newkey","rsa:2048","-nodes","-sha256","-days","1",
    "-subj","/CN=localhost","-addext","subjectAltName=IP:127.0.0.1","-keyout",key,"-out",crt,
  ]);
  const pem = await readFile(crt);
  const tls = {cert:pem,key:await readFile(key)};
  const pagesFiles=new Map(), requestsToPages=[];
  const website=createServer(tls,(req,res)=>{
    requestsToPages.push({url:req.url,cookie:req.headers.cookie,referrer:req.headers.referer});
    const path=new URL(req.url,"https://127.0.0.1").pathname;
    const contents=pagesFiles.get(path);
    res.writeHead(contents?200:404,{"Content-Type":path==="/remember/"?"text/html; charset=utf-8":"text/javascript; charset=utf-8"});
    res.end(contents);
  });
  const pages="https://127.0.0.1:"+await run(website);
  t.after(()=>close(website));
  let appPort;
  const proxy = createServer(tls,(req,res)=>{
    const upstream = forward({
      hostname:"127.0.0.1",port:appPort,path:req.url,method:req.method,
      headers:{...req.headers,"x-real-ip":req.socket.remoteAddress,"x-forwarded-proto":"https"},
    }, reply => {
      res.writeHead(reply.statusCode,reply.headers);
      reply.pipe(res);
    });
    upstream.on("error",()=>{ if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(upstream);
  });
  const port = nginx ? await availablePort() : await run(proxy);
  if (!nginx) t.after(()=>close(proxy));
  const origin = "https://127.0.0.1:"+port;
  const siteDir=join(dir,"site");
  await buildPages(siteDir,{api:origin,enableStart:true});
  pagesFiles.set("/remember/",await readFile(join(siteDir,"remember/index.html")));
  pagesFiles.set("/pages-reading.js",await readFile(join(siteDir,"pages-reading.js")));
  let otp = "";
  const email = "family@example.org";
  const app = createApp({origin,webOrigin:pages,webInviteReading:true,secret:"local-https-fixture-secret",trustProxy:true,stage,support:"support@example.org",policy:{operator:"演练单位 & 家人",backupDays:30},
    ...(nginx?{frienden:{clientId:"memora",authorize:"https://frienden.example.org/oauth/authorize",api:"https://frienden-api.example.org",fetch:()=>assert.fail("An unbound callback must not contact Frienden")}}:{}),
    pilotOrganizers:new Set([email]),sendCode:(_email,code)=>{otp=code;}});
  appPort = await run(app.server);
  t.after(async()=>{await close(app.server);app.close();});
  const nginxSite=nginx?await launchNginx(t,{dir,port,upstream:appPort,key,crt}):null;
  function agent() {
    const jar = new Map();
    return (path,data,options={}) => new Promise((resolve,reject)=>{
      const body = Buffer.isBuffer(data) ? data : data && new URLSearchParams(data).toString();
      const headers = {Cookie:[...jar].map(p=>p.join("=")).join("; ")};
      if (body!==undefined) Object.assign(headers,{"Content-Type":"application/x-www-form-urlencoded","Content-Length":Buffer.byteLength(body),Origin:origin});
      Object.assign(headers,options.headers);
      const req = request(origin+path,{ca:pem,method:body===undefined?"GET":"POST",headers},res=>{
        for(const raw of res.headers["set-cookie"]||[]) {
          const [name,value] = raw.split(";")[0].split("=");
          if (value) jar.set(name,value); else jar.delete(name);
        }
        const chunks=[];
        res.on("data",chunk=>chunks.push(chunk));
        res.on("end",()=>{
          const bytes=Buffer.concat(chunks);
          resolve({status:res.statusCode,headers:res.headers,body:bytes.toString("utf8"),bytes});
        });
        res.on("error",reject);
      });
      req.setTimeout(5000,()=>req.destroy(new Error("HTTPS request timed out")));
      req.on("error",reject);
      req.end(body);
    });
  }
  const owner=agent(), guest=agent(), stranger=agent();
  if (nginxSite) {
    const redirect = await nginxSite.probe("/example");
    assert.equal(redirect.status,308);
    assert.equal(redirect.headers.get("location"),"https://127.0.0.1/example");
    assert.equal((await nginxSite.probe("/.well-known/acme-challenge/missing")).status,404);
    assert.equal((await nginxSite.probe("/.well-known/acme-challenge/.hidden")).status,404);
    const code="synthetic_callback_code_never_log", state="synthetic_callback_state_never_log";
    const callback="/auth/frienden/callback?code="+code+"&state="+state;
    const counted=[];
    const observe=req=>{if (req.url.startsWith("/auth/frienden/callback")) counted.push(true);};
    app.server.on("request",observe);
    const insecure=await fetch("http://127.0.0.1:"+nginxSite.http+callback,{redirect:"manual",signal:AbortSignal.timeout(2000)});
    assert.equal(insecure.status,400);
    assert.equal(insecure.headers.has("location"),false);
    assert.doesNotMatch(await insecure.text(),new RegExp(code+"|"+state));
    assert.equal(counted.length,0);
    const secure=await stranger(callback);
    app.server.off("request",observe);
    assert.equal(counted.length,1);
    assert.equal(secure.status,400);
    assert.equal(secure.headers["referrer-policy"],"no-referrer");
    assert.equal(secure.headers["cache-control"],"no-store");
    assert.equal(secure.headers["set-cookie"],undefined);
    assert.match(secure.body,/这次登录未能继续/);
    assert.doesNotMatch(secure.body,new RegExp(code+"|"+state));
    assert.ok((await nginxSite.readLogs()).every(log=>!log.includes(code)&&!log.includes(state)),"Callback query was written to a proxy log");
  }
  let proxyIp;
  app.server.prependOnceListener("request",req=>{ proxyIp=req.headers["x-real-ip"]; });
  assert.equal((await owner("/healthz",undefined,{headers:{"X-Real-IP":"192.0.2.9"}})).body.trim(),"ok");
  assert.equal(proxyIp,"127.0.0.1");
  if (stage==="pilot") {
    assert.equal((await stranger("/login/send",{email:"outside@example.org"})).status,403);
    assert.equal(otp,"");
  }
  assert.equal((await owner("/login/send",{email})).status,200);
  assert.match(otp,/^\d{6}$/);
  const signed = await owner("/login/verify",{email,code:otp});
  assert.equal(signed.status,303);
  assert.match(signed.headers["set-cookie"][0],/^__Host-memora_session=.*HttpOnly; SameSite=Lax; Secure$/);
  assert.match(signed.headers["strict-transport-security"],/^max-age=/);
  const created = await owner("/spaces",{name:"念归撤销验收"});
  const edit = created.headers.location.split("?")[0];
  const base = edit.replace(/\/edit$/,"");
  const path = base.replace("/spaces/","/m/");
  assert.equal((await stranger(path)).status,404);
  {
    const uploadTicket = (await owner(edit+"?section=photos")).body.match(/name="upload_ticket" value="([^"]+)"/)[1];
    const boundary = "memora-proxy-fixture";
    const type = "multipart/form-data; boundary="+boundary;
    const png = await sharp({create:{width:1200,height:800,channels:3,background:"#678"}}).png().toBuffer();
    const multipart = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="upload_ticket"\r\n\r\n${uploadTicket}\r\n--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="fixture.png"\r\nContent-Type: image/png\r\n\r\n`),
      png, Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    if (nginx) assert.equal((await owner(base+"/photos",Buffer.alloc(0),{headers:{"Content-Type":type,"Content-Length":26*1024*1024,Expect:"100-continue"}})).status,413);
    assert.equal((await owner(base+"/photos",multipart,{headers:{"Content-Type":type}})).status,303);
  }
  const sharing = await owner(edit+"?section=sharing");
  const ticket = sharing.body.match(/name="invite_ticket" value="([^"]+)"/)[1];
  const submitted = await owner(base+"/invites",{label:"试用",days:"7",invite_ticket:ticket});
  assert.equal(submitted.status,303);
  const invite = await owner(submitted.headers.location);
  assert.equal(invite.status,200);
  const invitation = invite.body.match(/value="https:\/\/127\.0\.0\.1:\d+(\/i\/[A-Za-z\d_-]+)"/)[1];
  const revoke = invite.body.match(/href="([^"]+\/revoke)"/)[1];
  assert.doesNotMatch((await guest(invitation)).body,/念归撤销验收/);
  const admitted = await guest(invitation,{});
  assert.match(admitted.headers["set-cookie"][0],/^__Host-memora_visitor=.*HttpOnly; SameSite=Lax; Secure$/);
  assert.equal(admitted.headers.location,path);
  const privatePage = await guest(path);
  assert.match(privatePage.body,/念归撤销验收/);
  assert.equal(privatePage.headers["cache-control"],"no-store");
  assert.match(privatePage.headers["x-robots-tag"],/noindex/);
  const disclosure = await owner("/privacy");
  assert.match(disclosure.body,/演练单位 &amp; 家人/);
  assert.match(disclosure.body,/mailto:support@example.org/);
  const deleteForm = await owner(base+"/delete");
  assert.match(deleteForm.body,/加密备份最多保留 <strong>30 天<\/strong>/);
  const media = privatePage.body.match(/src="(\/m\/[^"]+\/photo\/[^"]+)"/)[1];
  assert.match(media,/\?size=cover$/);
  if (media) {
    assert.equal((await stranger(media)).status,404);
    const image = await guest(media);
    assert.equal(image.status,200);
    assert.equal(image.headers["content-type"],"image/webp");
    assert.equal(image.headers["cache-control"],"no-store");
  }
  assert.equal((await stranger(path)).status,404);
  const zip = await owner(base+"/export");
  assert.equal(zip.status,200);
  assert.equal(zip.headers["cache-control"],"no-store");
  assert.equal(zip.headers["content-type"],"application/zip");
  assert.match(zip.headers["content-disposition"],/^attachment/);
  assert.match(Buffer.from(unzipSync(zip.bytes)["index.html"]).toString("utf8"),/念归离线纪念册/);
  assert.equal((await guest(base+"/export")).status,404);
  const sslEnv = {...process.env,NODE_EXTRA_CA_CERTS:crt,NODE_USE_ENV_PROXY:"0",NO_PROXY:"127.0.0.1",no_proxy:"127.0.0.1"};
  const check = spawn(process.execPath,["ops/preflight.js",origin,...(stage==="pilot"?["--pilot"]:[]),"--invite-stdin"],{env:sslEnv,stdio:["pipe","pipe","pipe"]});
  let report = "";
  check.stdout.on("data",part=>{report+=part;});
  check.stderr.on("data",part=>{report+=part;});
  check.stdin.end(origin+invitation+"\n");
  assert.equal((await once(check,"close"))[0],0,report);
  assert.match(report,/disposable invitation preview checked/);
  assert.ok(!report.includes(invitation));
  const pagesArgs=["ops/preflight.js",origin,...(stage==="pilot"?["--pilot"]:[]),"--invite-revocation-stdin","--pages-origin="+pages];
  const savedScript=pagesFiles.get("/pages-reading.js");
  pagesFiles.set("/pages-reading.js",Buffer.from("// different asset"));
  const stale=spawn(process.execPath,pagesArgs,{env:sslEnv,stdio:["pipe","pipe","pipe"]});
  const staleEnd=once(stale,"close");
  let staleOutput="";
  stale.stdout.on("data",chunk=>{staleOutput+=chunk;});
  stale.stderr.on("data",chunk=>{staleOutput+=chunk;});
  stale.stdin.end(origin+invitation+"\n");
  assert.equal((await staleEnd)[0],1);
  assert.match(staleOutput,/did not pass admission and revocation checks/);
  assert.doesNotMatch(staleOutput,/Synthetic visitor access verified/);
  assert.ok(!staleOutput.includes(invitation));
  pagesFiles.set("/pages-reading.js",savedScript);
  async function checkRevocation(revokeDuringCheck,{leakReport=false,link=invitation,remove=revoke}={}) {
    const child=spawn(process.execPath,pagesArgs,{env:sslEnv,stdio:["pipe","pipe","pipe"]});
    const done=once(child,"close");
    t.after(async()=>{if (child.exitCode===null) child.kill(); await done;});
    let output="";
    const ready=new Promise((resolve,reject)=>{
      child.stdout.on("data",part=>{
        output+=part;
        if (output.includes("Synthetic visitor access verified.")) resolve();
      });
      child.stderr.on("data",part=>{output+=part;});
      done.then(()=>reject(new Error("The probe exited before confirming visitor admission. "+output)),reject);
    });
    child.stdin.write(origin+link+"\n");
    await ready;
    const leakedTicket="1999999999999."+"A".repeat(16)+"."+"1".repeat(64);
    function simulateLeak(req,res) {
      if (req.method!=="GET"||!req.url.endsWith("/report")||req.headers.origin!==pages) return;
      const writeHead=res.writeHead.bind(res), end=res.end.bind(res);
      res.writeHead=(_status,...headers)=>writeHead(200,...headers);
      res.end=()=>end(JSON.stringify({ticket:leakedTicket}));
    }
    if (revokeDuringCheck) assert.equal((await owner(remove,{confirm:"yes"})).status,303);
    if (leakReport) app.server.prependListener("request",simulateLeak);
    child.stdin.end("revoked\n");
    const [code]=await done;
    app.server.off("request",simulateLeak);
    assert.ok(!output.includes(link) && !output.includes(media) && !output.includes(path));
    assert.ok(!output.includes(leakedTicket));
    assert.doesNotMatch(output,/__Host-memora_visitor|念归撤销验收/);
    return {code,output};
  }
  const noRevocation = await checkRevocation(false);
  assert.equal(noRevocation.code,1);
  assert.match(noRevocation.output,/did not pass admission and revocation checks/);
  const newTicket=(await owner(edit+"?section=sharing")).body.match(/name="invite_ticket" value="([^"]+)"/)[1];
  const second=await owner(base+"/invites",{label:"隔离反馈验收",days:"1",invite_ticket:newTicket});
  assert.equal(second.status,303);
  const secondPage=(await owner(second.headers.location)).body;
  const link=secondPage.match(/value="https:\/\/127\.0\.0\.1:\d+(\/i\/[A-Za-z\d_-]+)"/)[1];
  const secondId=new URL(second.headers.location,origin).searchParams.get("ready");
  assert.match(secondId,/^[A-Za-z\d_-]{16}$/);
  const remove=base+"/invites/"+secondId+"/revoke";
  assert.notEqual(remove,revoke);
  const leakedAccess = await checkRevocation(true,{leakReport:true,link,remove});
  assert.equal(leakedAccess.code,1,leakedAccess.output);
  assert.match(leakedAccess.output,/did not pass admission and revocation checks/);
  const revokedAccess = await checkRevocation(true);
  assert.equal(revokedAccess.code,0,revokedAccess.output);
  assert.match(revokedAccess.output,/revoked for the original visitor on both origins/);
  assert.ok(requestsToPages.length>=6);
  assert.ok(requestsToPages.every(({url,cookie,referrer})=>!cookie&&!referrer&&(/^\/remember\/$/.test(url)||/^\/pages-reading\.js\?v=[a-f0-9]{16}$/.test(url))));
  assert.equal((await guest(path)).status,404);
  if (media) assert.equal((await guest(media)).status,404);
  const rejected = spawn(process.execPath,["ops/preflight.js",origin,...(stage==="pilot"?["--pilot"]:[]),"--invite-stdin"],{env:sslEnv,stdio:["pipe","pipe","pipe"]});
  let failure = "";
  rejected.stdout.on("data",part=>{failure+=part;});
  rejected.stderr.on("data",part=>{failure+=part;});
  rejected.stdin.end(origin+invitation+"\n");
  assert.equal((await once(rejected,"close"))[0],1);
  assert.match(failure,/did not pass anonymous preview checks/);
  assert.ok(!failure.includes(invitation));
  if (stage==="public") {
    const pending = await owner(base+"/visibility",{visibility:"public"});
    const confirmation_until=pending.body.match(/name="confirmation_until" value="(\d+)"/)[1];
    const confirmation_proof=pending.body.match(/name="confirmation_proof" value="([a-f0-9]+)"/)[1];
    assert.equal((await owner(base+"/visibility",{visibility:"public",confirmation_until,confirmation_proof})).status,303);
    async function probe() {
      const child=spawn(process.execPath,["ops/preflight.js",origin,"--public-page-stdin"],{env:sslEnv,stdio:["pipe","pipe","pipe"]});
      let output="";
      child.stdout.on("data",part=>{output+=part;});
      child.stderr.on("data",part=>{output+=part;});
      child.stdin.end(origin+path+"\n");
      return {code:(await once(child,"close"))[0],output};
    }
    const publicCheck=await probe();
    assert.equal(publicCheck.code,0,publicCheck.output);
    assert.match(publicCheck.output,/disposable public share checked/);
    assert.ok(!publicCheck.output.includes(path));
    assert.equal((await owner(base+"/visibility",{visibility:"private"})).status,303);
    const privateCheck=await probe();
    assert.equal(privateCheck.code,1,privateCheck.output);
    assert.match(privateCheck.output,/did not pass anonymous share checks/);
    assert.ok(!privateCheck.output.includes(path));
  }
  const {stdout} = await exec(process.execPath,["ops/preflight.js",origin,...(stage==="pilot"?["--pilot"]:[])],{
    env:sslEnv,
  });
  assert.match(stdout,/Read-only HTTPS checks passed/);
  await assert.rejects(exec(process.execPath,["ops/preflight.js",origin,...(stage==="public"?["--pilot"]:[])],{
    env:sslEnv,
  }));
});
