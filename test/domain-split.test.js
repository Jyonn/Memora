import test from "node:test";
import assert from "node:assert/strict";
import {checkSplit} from "../ops/check-domain-split.js";

function setup({wrongDns=false, wrongOrigin=false, unsafeSession=false}={}) {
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
  const fetchPage=(url,{headers={}}={})=>{
    calls.push(url);
    if (url===web+"/") return new Response('<a aria-label="念归 MEMORA 首页">',{headers:{"content-type":"text/html"}});
    if (url.endsWith("/healthz")) return new Response("ok\n",{headers:{"strict-transport-security":"max-age=31536000"}});
    if (headers.Origin===web) {
      const http={"access-control-allow-origin":web,"access-control-allow-credentials":"true","cache-control":"no-store"};
      if (unsafeSession) http["set-cookie"]="not-a-real-cookie";
      return Response.json({authenticated:false},{headers:http});
    }
    return Response.json({error:"forbidden"},{status:403,headers:wrongOrigin?{"access-control-allow-origin":headers.Origin}:{}});
  };
  return {run:()=>checkSplit({dns,fetchPage},line=>output.push(line)),calls,output};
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
