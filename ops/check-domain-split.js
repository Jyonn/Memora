import { Resolver } from "node:dns/promises";
import { pathToFileURL } from "node:url";
import { appHost } from "./build-pages.js";

const webHost = "memora.jyonn.space", zone = "jyonn.space", repository = "jyonn.github.io";
const cloud = "175.178.125.57", apiHost = new URL(appHost).hostname, origin = "https://"+webHost;
const unknown = "memorials/________________";

export async function checkSplit({dns,fetchPage,opening=false,release}, report=console.log) {
  if ((opening&&!release)||(release&&!/^[a-f\d]{40}$/.test(release))) throw new Error("Opening checks require a full release commit hash.");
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
  let health;
  await check("Tencent API HTTPS health and HSTS",async()=>{
    const reply=health=await fetchPage(appHost+"/healthz");
    return reply.status===200&&/^max-age=[1-9]\d*/.test(reply.headers.get("strict-transport-security")||"")&&(await reply.text())==="ok\n";
  });
  if (release) await check("Tencent API is running the expected release",async()=>{
    return health?.status===200&&health.headers.get("cache-control")==="no-store"&&health.headers.get("memora-release")===release;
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
  if (opening) {
    await check("API privacy notice identifies the operator, support contact, and retention ceiling",async()=>{
      const reply=await fetchPage(appHost+"/privacy");
      if (reply.status!==200) return false;
      const markup=await reply.text();
      const retention=markup.match(/data-backup-retention="([1-9]\d{0,2})"/);
      return /data-service-operator>[^<]+<\/dd>/.test(markup)&&/data-support-contact href="mailto:[^"\s]+@[^"\s]+"/.test(markup)&&Boolean(retention&&Number(retention[1])<=365);
    });
    const api=(path,options)=>fetchPage(appHost+"/api/v1/"+path,options);
    const exact=reply=>reply.headers.get("access-control-allow-origin")===origin&&reply.headers.get("access-control-allow-credentials")==="true";
    for (const [path,code] of [["spaces/mine",401],["spaces/new",401],...[
      "/access","/memories","/my-memories","/photos/________________?size=full","/report","/report/photo/________________",
    ].map(suffix=>[unknown+suffix,404])]) {
      await check("Anonymous Pages request is denied: "+path,async()=>{
        const reply=await api(path,{headers:{Origin:origin}});
        return reply.status===code&&exact(reply)&&reply.headers.get("cache-control")==="no-store"&&!reply.headers.has("set-cookie")&&
          typeof (await reply.json()).error==="string";
      });
    }
    for (const path of ["login/send","login/verify","spaces","invites/visit",...[
      "/light","/memory","/my-memories/________________/withdraw","/report/send","/report/photo/________________/send",
    ].map(suffix=>unknown+suffix)]) {
      await check("Only the website may preflight a write: "+path,async()=>{
        const headers={Origin:origin,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"content-type"};
        const good=await api(path,{method:"OPTIONS",headers});
        const denied=await api(path,{method:"OPTIONS",headers:{...headers,Origin:"https://other.example.org"}});
        return good.status===204&&exact(good)&&good.headers.get("access-control-allow-methods")==="POST"&&!good.headers.has("set-cookie")&&
          denied.status===403&&!denied.headers.has("access-control-allow-origin")&&!denied.headers.has("set-cookie");
      });
    }
  }
  report("Read-only. Verify real email, identity and recovery separately before enabling the official entry.");
  return failures===0;
}

if (import.meta.url===pathToFileURL(process.argv[1]||".").href) {
  const [mode,release,...extra]=process.argv.slice(2);
  if (extra.length||(mode&&(mode!=="--opening"||!/^[a-f\d]{40}$/.test(release||"")))) {
    console.error("Usage: npm run check:domain-split -- [--opening <full-commit>]");
    process.exit(2);
  }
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
  process.exitCode=await checkSplit({dns,opening:mode==="--opening",release,fetchPage:(url,options)=>fetch(url,{...options,credentials:"omit",redirect:"error",signal:AbortSignal.timeout(6500)})})?0:1;
}
