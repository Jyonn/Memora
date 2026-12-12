import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPages } from "../ops/build-pages.js";
import { watchPublic } from "../ops/watch-public.js";

const web = "https://memora.jyonn.space", api = "https://api.memora.jyonn.space";
const day=86400000, now=Date.UTC(2026,5,24);
function result(body,status=200,headers={},expiry=now+20*day) {
  return {body,status,headers:new Headers(headers),expiry};
}

async function setup(t,mode) {
  const temp=await mkdtemp(join(tmpdir(),"memora-watch-")), dir=join(temp,"site");
  t.after(()=>rm(temp,{force:true,recursive:true}));
  await buildPages(dir,{enableStart:mode==="interactive"});
  const calls=[], lines=[];
  const permitted={"cache-control":"no-store","access-control-allow-origin":web,"access-control-allow-credentials":"true"};
  async function probe(url,headers) {
    calls.push({url,headers});
    if (url.startsWith(web+"/")) {
      const path=new URL(url).pathname;
      const file=path.slice(1)+"index.html";
      if (path!=="/"&&mode==="holding") return result("not found",404);
      return result(await readFile(join(dir,file),"utf8"),200,{"content-type":"text/html"});
    }
    if (url===api+"/healthz") return result("ok\n",200,{"cache-control":"no-store","memora-release":"a".repeat(40),"strict-transport-security":"max-age=31536000"});
    if (url===api+"/api/v1/session"&&headers.Origin===web) return result('{"authenticated":false,"challenge":false}',200,permitted);
    if (url===api+"/api/v1/session") return result('{"error":"denied"}',403,{"cache-control":"no-store"});
    if (url===api+"/api/v1/spaces/new/draft") return result('{"error":"denied"}',401,permitted);
    if (url.startsWith(api+"/api/v1/memorials/")) return result('{"error":"denied"}',404,permitted);
    throw new Error("Unexpected request");
  }
  return {calls,lines,run:async(change=reply=>reply)=>watchPublic(mode,{now,report:line=>lines.push(line),
    probe:async(url,headers)=>change(await probe(url,headers),url,headers)})};
}

test("holding watch only contacts the website and fails if private entry routes are present",async t=>{
  const fixture=await setup(t,"holding");
  assert.equal(await fixture.run(),true);
  assert.deepEqual(fixture.calls.map(call=>call.url),["/","/start/","/invite/","/remember/"].map(path=>web+path));
  assert.equal(await fixture.run((reply,url)=>url.endsWith("/invite/")?{...reply,status:200}:reply),false);
});

test("interactive watch uses the built Pages entry and has no session credentials",async t=>{
  const fixture=await setup(t,"interactive");
  assert.equal(await fixture.run(),true,fixture.lines.join("\n"));
  assert.equal(fixture.calls.length,9);
  assert.ok(fixture.calls.every(({headers})=>Object.keys(headers).every(name=>name==="Origin")));
});

test("watch fails on expiring certificates, redirects, cached health and unexpected private data without logging it",async t=>{
  const fixture=await setup(t,"interactive");
  for (const [path,change] of [["/",reply=>({...reply,expiry:now+6*day})],
    ["/start/",reply=>({...reply,status:302})],
    ["/remember/",reply=>({...reply,status:404})],
    ["/healthz",reply=>{reply.headers.set("cache-control","public");return reply;}],
    ["/healthz",reply=>({...reply,expiry:now+6*day})],
    ["/api/v1/spaces/new/draft",reply=>({...reply,body:'{"error":"not authorized","story":"synthetic private story"}'})],
    ["/api/v1/session",reply=>{reply.headers.set("set-cookie","synthetic private cookie");return reply;}]]) {
    assert.equal(await fixture.run((reply,url)=>new URL(url).pathname===path?change(reply):reply),false,path);
  }
  assert.doesNotMatch(fixture.lines.join("\n"),/synthetic private/);
});
