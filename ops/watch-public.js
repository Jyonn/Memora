import { request } from "node:https";
import { pathToFileURL } from "node:url";
import { appHost } from "./build-pages.js";

const web = "https://memora.jyonn.space";
const outside = "https://other.example.org";
const unknown = "________________";
const warningWindow = 7 * 86400000;
const maxBytes = 256 * 1024;

export function fetchPublic(url, headers) {
  return new Promise((resolve,reject)=>{
    const req=request(url,{method:"GET",headers,agent:false,signal:AbortSignal.timeout(8000)},res=>{
      const expiry=Date.parse(res.socket.getPeerCertificate()?.valid_to||"");
      const chunks=[];
      let size=0;
      res.on("data",chunk=>{
        size+=chunk.length;
        if (size>maxBytes) req.destroy(new Error("Response too large"));
        else chunks.push(chunk);
      });
      res.on("error",reject);
      res.on("end",()=>resolve({status:res.statusCode,headers:new Headers(res.headers),expiry,body:Buffer.concat(chunks).toString("utf8")}));
    });
    req.on("error",reject);
    req.end();
  });
}

export async function watchPublic(mode,{probe=fetchPublic,now=Date.now(),report=console.log}={}) {
  if (mode!=="holding"&&mode!=="interactive") throw new Error("Use holding or interactive mode.");
  let ok=true;
  async function check(label,work) {
    let passed;
    try {passed=await work();} catch {passed=false;}
    if (!passed) ok=false;
    report((passed?"OK   ":"FAIL ")+label);
  }
  const get = (base,path,origin) => probe(base+path,origin?{Origin:origin}:{});
  const cert = reply => Number.isFinite(reply?.expiry)&&reply.expiry-now>=warningWindow;
  const html = reply => reply.status===200&&reply.headers.get("content-type")?.includes("text/html");
  const privateReply = reply => reply.headers.get("cache-control")==="no-store"&&!reply.headers.has("set-cookie");
  const exact = reply => reply.headers.get("access-control-allow-origin")===web&&reply.headers.get("access-control-allow-credentials")==="true";
  let home;
  await check("Website HTTPS and expected entry mode",async()=>{
    home=await get(web,"/");
    if (!html(home)||!home.body.includes('aria-label="念归 MEMORA 首页"')) return false;
    const holding=home.body.includes("念归正在准备开放");
    const entry=home.body.includes('href="/start/?next=create"');
    return mode==="holding"?holding&&!entry:entry&&!holding;
  });
  await check("Website certificate has at least seven days remaining",()=>cert(home));
  if (mode==="holding") {
    for (const path of ["/start/","/invite/","/remember/"]) {
      await check("Holding site does not serve "+path,async()=>{
        const reply=await get(web,path);
        return reply.status===404&&!reply.headers.has("set-cookie");
      });
    }
    return ok;
  }
  await check("Website serves the protected interactive entry",async()=>{
    const reply=await get(web,"/start/");
    return html(reply)&&reply.body.includes('data-pages-start data-api="'+appHost+'"')&&reply.body.includes("connect-src "+appHost+"; form-action 'none'")&&
      reply.body.includes('name="robots" content="noindex, nofollow"')&&!reply.headers.has("set-cookie");
  });
  for (const [path,marker] of [["/invite/","data-pages-invite"],["/remember/","data-pages-reading"]]) {
    await check("Website serves the private entry shell: "+path,async()=>{
      const reply=await get(web,path);
      return html(reply)&&reply.body.includes(marker+' data-api="'+appHost+'"')&&reply.body.includes('name="robots" content="noindex, nofollow"')&&
        reply.body.includes("connect-src "+appHost+"; form-action 'none'")&&!reply.headers.has("set-cookie");
    });
  }
  let health;
  await check("API HTTPS health, release marker and non-cacheable response",async()=>{
    health=await get(appHost,"/healthz");
    return health.status===200&&health.body==="ok\n"&&privateReply(health)&&/^[a-f\d]{40}$/.test(health.headers.get("memora-release")||"")&&
      /^max-age=[1-9]\d*/.test(health.headers.get("strict-transport-security")||"");
  });
  await check("API certificate has at least seven days remaining",()=>cert(health));
  await check("Anonymous session does not grant access",async()=>{
    const reply=await get(appHost,"/api/v1/session",web);
    const body=JSON.parse(reply.body);
    const fields=["authenticated","frienden","friendenOnly","challenge","canVerify","wait"];
    if ("friendenOnly" in body && !(body.friendenOnly===true&&body.frienden===true&&body.challenge===false&&body.canVerify===false&&body.wait===0)) return false;
    return reply.status===200&&exact(reply)&&privateReply(reply)&&body.authenticated===false&&Object.keys(body).every(key=>fields.includes(key));
  });
  await check("API rejects a different origin",async()=>{
    const reply=await get(appHost,"/api/v1/session",outside);
    return reply.status===403&&privateReply(reply)&&!reply.headers.has("access-control-allow-origin")&&!reply.headers.has("access-control-allow-credentials");
  });
  for (const [label,path,code] of [["family draft","spaces/new/draft",401],
    ["visitors' private photo","memorials/"+unknown+"/photos/"+unknown+"?size=full",404]]) {
    await check("Anonymous API request cannot read a "+label,async()=>{
      const reply=await get(appHost,"/api/v1/"+path,web);
      const body=JSON.parse(reply.body);
      return reply.status===code&&exact(reply)&&privateReply(reply)&&typeof body.error==="string"&&Object.keys(body).length===1;
    });
  }
  return ok;
}

if (import.meta.url===pathToFileURL(process.argv[1]||".").href) {
  const [mode,...extra]=process.argv.slice(2);
  if (extra.length||(mode!=="holding"&&mode!=="interactive")) {
    console.error("Usage: npm run watch:public -- holding|interactive");
    process.exitCode=2;
  } else process.exitCode=await watchPublic(mode)?0:1;
}
