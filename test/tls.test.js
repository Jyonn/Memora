import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { request as forward } from "node:http";
import { createServer, request } from "node:https";
import { createApp } from "../src/server.js";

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

for (const stage of ["public","pilot"]) test("real HTTPS reverse proxy protects private links in "+stage+" mode", {timeout:20000}, async(t)=>{
  const dir = await mkdtemp(join(tmpdir(),"memora-tls-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const key = join(dir,"key.pem"), crt = join(dir,"cert.pem");
  await exec(process.env.OPENSSL || "openssl",[
    "req","-x509","-newkey","rsa:2048","-nodes","-sha256","-days","1",
    "-subj","/CN=localhost","-addext","subjectAltName=IP:127.0.0.1","-keyout",key,"-out",crt,
  ]);
  const pem = await readFile(crt);
  let appPort;
  const proxy = createServer({cert:pem,key:await readFile(key)},(req,res)=>{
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
  const port = await run(proxy);
  t.after(()=>close(proxy));
  const origin = "https://127.0.0.1:"+port;
  let otp = "";
  const email = "family@example.org";
  const app = createApp({origin,secret:"local-https-fixture-secret",trustProxy:true,stage,
    pilotOrganizers:new Set([email]),sendCode:(_email,code)=>{otp=code;}});
  appPort = await run(app.server);
  t.after(async()=>{await close(app.server);app.close();});
  function agent() {
    const jar = new Map();
    return (path,data) => new Promise((resolve,reject)=>{
      const body = data && new URLSearchParams(data).toString();
      const headers = {Cookie:[...jar].map(p=>p.join("=")).join("; ")};
      if (body!==undefined) Object.assign(headers,{"Content-Type":"application/x-www-form-urlencoded","Content-Length":Buffer.byteLength(body),Origin:origin});
      const req = request(origin+path,{ca:pem,method:body===undefined?"GET":"POST",headers},res=>{
        for(const raw of res.headers["set-cookie"]||[]) {
          const [name,value] = raw.split(";")[0].split("=");
          if (value) jar.set(name,value); else jar.delete(name);
        }
        const chunks=[];
        res.on("data",chunk=>chunks.push(chunk));
        res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString("utf8")}));
        res.on("error",reject);
      });
      req.setTimeout(5000,()=>req.destroy(new Error("HTTPS request timed out")));
      req.on("error",reject);
      req.end(body);
    });
  }
  const owner=agent(), guest=agent(), stranger=agent();
  assert.equal((await owner("/healthz")).body.trim(),"ok");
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
  const created = await owner("/spaces",{name:"仅亲友可见"});
  const edit = created.headers.location.split("?")[0];
  const path = edit.replace("/spaces/","/m/").replace(/\/edit$/,"");
  assert.equal((await stranger(path)).status,404);
  const invite = await owner(edit.replace(/\/edit$/,"/invites"),{label:"试用"});
  assert.equal(invite.status,201);
  const invitation = invite.body.match(/value="https:\/\/127\.0\.0\.1:\d+(\/i\/[A-Za-z\d_-]+)"/)[1];
  const revoke = invite.body.match(/href="([^"]+\/revoke)"/)[1];
  assert.doesNotMatch((await guest(invitation)).body,/仅亲友可见/);
  const admitted = await guest(invitation,{});
  assert.match(admitted.headers["set-cookie"][0],/^__Host-memora_visitor=.*HttpOnly; SameSite=Lax; Secure$/);
  assert.equal(admitted.headers.location,path);
  const privatePage = await guest(path);
  assert.match(privatePage.body,/仅亲友可见/);
  assert.equal(privatePage.headers["cache-control"],"no-store");
  assert.match(privatePage.headers["x-robots-tag"],/noindex/);
  assert.equal((await stranger(path)).status,404);
  assert.equal((await owner(revoke,{confirm:"yes"})).status,303);
  assert.equal((await guest(path)).status,404);
  const {stdout} = await exec(process.execPath,["ops/preflight.js",origin,...(stage==="pilot"?["--pilot"]:[])],{
    env:{...process.env,NODE_EXTRA_CA_CERTS:crt,NODE_USE_ENV_PROXY:"0",NO_PROXY:"127.0.0.1",no_proxy:"127.0.0.1"},
  });
  assert.match(stdout,/Read-only HTTPS checks passed/);
  await assert.rejects(exec(process.execPath,["ops/preflight.js",origin,...(stage==="public"?["--pilot"]:[])],{
    env:{...process.env,NODE_EXTRA_CA_CERTS:crt,NODE_USE_ENV_PROXY:"0",NO_PROXY:"127.0.0.1",no_proxy:"127.0.0.1"},
  }));
});
