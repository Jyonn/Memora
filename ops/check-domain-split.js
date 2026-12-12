import { Resolver } from "node:dns/promises";
import { pathToFileURL } from "node:url";
import { appHost } from "./build-pages.js";

const webHost = "memora.jyonn.space", zone = "jyonn.space", repository = "jyonn.github.io";
const cloud = "175.178.125.57", apiHost = new URL(appHost).hostname, origin = "https://"+webHost;

export async function checkSplit({dns,fetchPage}, report=console.log) {
  let failures=0;
  async function check(label,run) {
    try { if (await run()) {report("OK      "+label); return true;} }
    catch { /* Connection and parsing failures are deployment blockers, not secret diagnostics. */ }
    failures++;
    report("PENDING "+label);
    return false;
  }
  let authority;
  const authorityReady=await check("DNSPod authoritative servers for jyonn.space",async()=>{
    authority=await dns.authority(zone);
    return Array.isArray(authority)&&authority.length>=2&&authority.every(name=>/^(?:[a-z0-9-]+\.)+dnspod\.net$/i.test(name));
  });
  if (authorityReady) {
    for (const server of authority) {
      await check(webHost+" CNAME on "+server,async()=>{
        const records=await dns.records(server,webHost,"CNAME");
        return records.length===1&&records[0].toLowerCase().replace(/\.$/,"")===repository;
      });
      await check(apiHost+" A on "+server,async()=>{
        const records=await dns.records(server,apiHost,"A");
        return records.length===1&&records[0]===cloud;
      });
    }
  }
  await check("Pages HTTPS serves the public Memora homepage",async()=>{
    const reply=await fetchPage(origin+"/");
    return reply.status===200&&reply.headers.get("content-type")?.includes("text/html")&&
      (await reply.text()).includes('aria-label="念归 MEMORA 首页"');
  });
  await check("Tencent API HTTPS health and HSTS",async()=>{
    const reply=await fetchPage(appHost+"/healthz");
    return reply.status===200&&/^max-age=[1-9]\d*/.test(reply.headers.get("strict-transport-security")||"")&&(await reply.text())==="ok\n";
  });
  await check("API accepts the exact Pages origin without disclosing a session",async()=>{
    const reply=await fetchPage(appHost+"/api/v1/session",{headers:{Origin:origin}});
    return reply.status===200&&reply.headers.get("access-control-allow-origin")===origin&&reply.headers.get("access-control-allow-credentials")==="true"&&
      reply.headers.get("cache-control")==="no-store"&&!reply.headers.has("set-cookie")&&(await reply.json()).authenticated===false;
  });
  await check("API rejects a different origin",async()=>{
    const reply=await fetchPage(appHost+"/api/v1/session",{headers:{Origin:"https://other.example.org"}});
    return reply.status===403&&!reply.headers.has("access-control-allow-origin");
  });
  report("Read-only. Verify real email, identity and recovery separately before enabling the official entry.");
  return failures===0;
}

if (import.meta.url===pathToFileURL(process.argv[1]||".").href) {
  if (process.argv.length!==2) throw new Error("Usage: npm run check:domain-split");
  const find=new Resolver({timeout:2000,tries:2});
  const dns={
    authority:domain=>find.resolveNs(domain),
    async records(server,name,type) {
      const [address]=await find.resolve4(server);
      const direct=new Resolver({timeout:2000,tries:2});
      direct.setServers([address]);
      return direct.resolve(name,type);
    },
  };
  process.exitCode=await checkSplit({dns,fetchPage:(url,options)=>fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(6500)})})?0:1;
}
