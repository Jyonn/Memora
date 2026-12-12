import test from "node:test";
import assert from "node:assert/strict";
import {checkSplit} from "../ops/check-domain-split.js";

const commit="1".repeat(40);

function setup({wrongDns=false, wrongOrigin=false, unsafeSession=false, opening=false, missingPolicy=false, leakedPhoto=false, leakedMemory=false, leakedPersonal=false, leakedReport=false, missingWrite=false, wrongWriteOrigin=false, wrongReportOrigin=false, installed=commit, cachedHealth=false, extraField="", missingRoute="", unsafePreflight=""}={}) {
  const calls=[], output=[];
  const web="https://memora.jyonn.space";
  const authority=["f1g1ns1.dnspod.net","f1g1ns2.dnspod.net"];
  const dns={
    authority:async name=>{assert.equal(name,"jyonn.space");return authority;},
    records:async(server,name,type)=>{
      assert.ok(authority.includes(server));
      if (name==="memora.jyonn.space") {assert.equal(type,"CNAME");return wrongDns&&server===authority[1]?[]:["jyonn.github.io."];}
      assert.equal(type,"A");assert.equal(name,"api.memora.jyonn.space");return ["175.178.125.57"];
    },
  };
  const fetchPage=(url,{headers={},method}={})=>{
    calls.push({url,method});
    if (url===web+"/") return new Response('<a aria-label="念归 MEMORA 首页">',{headers:{"content-type":"text/html"}});
    if (url.endsWith("/healthz")) return new Response("ok\n",{headers:{"strict-transport-security":"max-age=31536000",
      "cache-control":cachedHealth?"public, max-age=60":"no-store",...(installed?{"memora-release":installed}:{})}});
    if (url.endsWith("/privacy")) return new Response(missingPolicy?"":'<dd data-service-operator>验收用</dd><a data-support-contact href="mailto:example@example.org"></a><p data-backup-retention="30">');
    if (opening && method==="OPTIONS") {
      assert.equal(headers["Access-Control-Request-Method"],"POST");
      const allow=headers.Origin===web||(wrongWriteOrigin&&url.endsWith("/invites/visit"))||(wrongReportOrigin&&url.endsWith("/report/photo/________________/send"));
      if (!allow) return new Response(null,{status:403,headers:{"cache-control":"no-store"}});
      const status=(missingWrite&&url.endsWith("/login/send"))||(missingRoute&&url.endsWith(missingRoute))?404:204;
      return new Response(null,{status,headers:{"cache-control":unsafePreflight&&url.endsWith(unsafePreflight)?"public":"no-store","access-control-allow-origin":headers.Origin,"access-control-allow-credentials":"true","access-control-allow-methods":"POST"}});
    }
    if (headers.Origin===web) {
      const http={"access-control-allow-origin":web,"access-control-allow-credentials":"true","cache-control":"no-store"};
      if (opening&&url.includes("/api/v1/spaces/")) return Response.json({error:"login required",...(extraField&&url.endsWith(extraField)?{draft:"a synthetic leaked draft"}:{})},{status:401,headers:http});
      if (opening&&url.includes("/api/v1/memorials/")) {
        const leaked=leakedPhoto&&url.includes("/photos/")||leakedMemory&&url.endsWith("/memories")||
          leakedPersonal&&url.endsWith("/my-memories")||leakedReport&&url.endsWith("/report");
        return Response.json({error:"not found"},{status:leaked?200:404,headers:http});
      }
      if (unsafeSession) http["set-cookie"]="not-a-real-cookie";
      return Response.json({authenticated:false},{headers:http});
    }
    return Response.json({error:"forbidden"},{status:403,headers:wrongOrigin?{"access-control-allow-origin":headers.Origin}:{}});
  };
  return {run:(release=opening?commit:undefined)=>checkSplit({dns,fetchPage,opening,release},line=>output.push(line)),calls,output};
}

test("both authoritative views, HTTPS and origin policy are checked independently",async()=>{
  const fixture=setup();
  assert.equal(await fixture.run(),true);
  assert.equal(fixture.calls.length,4);
  assert.equal(fixture.output.filter(line=>line.startsWith("OK")).length,9);
  for (const option of ["wrongDns","unsafeSession","wrongOrigin"]) {
    const failure=setup({[option]:true});
    assert.equal(await failure.run(),false);
    assert.equal(failure.output.filter(line=>line.startsWith("PENDING")).length,1);
    assert.doesNotMatch(failure.output.join(" "),/not-a-real-cookie/);
  }
});

test("an interactive launch checks data disclosure and CORS preflights without performing writes",async()=>{
  const ready=setup({opening:true});
  assert.equal(await ready.run(),true);
  const preflights=ready.calls.filter(x=>x.method==="OPTIONS").map(x=>new URL(x.url).pathname);
  assert.equal(preflights.length,36);
  for (const path of ["spaces/creation-check","spaces/new/draft/save","spaces/________________/story/draft/save","spaces/________________/invites/________________/revoke"]) {
    assert.equal(preflights.filter(item=>item==="/api/v1/"+path).length,2,path);
  }
  assert.ok(ready.calls.every(x=>x.method===undefined||x.method==="OPTIONS"));
  for (const option of ["missingPolicy","leakedPhoto","leakedMemory","leakedPersonal","leakedReport","missingWrite","wrongWriteOrigin","wrongReportOrigin"]) {
    const check=setup({opening:true,[option]:true});
    assert.equal(await check.run(),false,option);
    assert.equal(check.output.filter(line=>line.startsWith("PENDING")).length,1,option);
    assert.doesNotMatch(check.output.join("\n"),/example@example\.org/);
  }
  for (const options of [{extraField:"/story/draft"},{missingRoute:"/spaces/creation-check"},{unsafePreflight:"/story/draft/save"}]) {
    const check=setup({opening:true,...options});
    assert.equal(await check.run(),false);
    assert.equal(check.output.filter(line=>line.startsWith("PENDING")).length,1);
    assert.doesNotMatch(check.output.join("\n"),/synthetic leaked draft/);
  }
});

test("interactive publication fails closed when the live API is stale, unversioned, or cached",async()=>{
  for (const options of [{installed:"2".repeat(40)},{installed:null},{cachedHealth:true}]) {
    const fixture=setup({opening:true,...options});
    assert.equal(await fixture.run(),false);
    assert.deepEqual(fixture.output.filter(line=>line.startsWith("PENDING")),["PENDING Tencent API is running the expected release"]);
    assert.equal(fixture.calls.filter(call=>call.url.endsWith("/healthz")).length,1);
    assert.doesNotMatch(fixture.output.join("\n"),/[a-f\d]{40}/);
  }
  const invalid=setup({opening:true});
  await assert.rejects(invalid.run("not-a-commit"),/full release commit/);
  assert.deepEqual(invalid.calls,[]);
});
