import { Resolver } from "node:dns/promises";
import { pathToFileURL } from "node:url";
import { appHost } from "./build-pages.js";

const webHost = "memora.jyonn.space", zone = "jyonn.space", repository = "jyonn.github.io";
const cloud = "175.178.125.57", apiHost = new URL(appHost).hostname, origin = "https://"+webHost;
const unrelated = "https://other.example.org", placeholder = "________________";
const unknown = "memorials/"+placeholder, unknownSpace = "spaces/"+placeholder;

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
    const reply=await fetchPage(appHost+"/api/v1/session",{headers:{Origin:unrelated}});
    return reply.status===403&&!reply.headers.has("access-control-allow-origin");
  });
  if (opening) {
    await check("API privacy notice identifies the operator, support contact, and retention ceiling",async()=>{
      const reply=await fetchPage(appHost+"/privacy");
      if (reply.status!==200) return false;
      const markup=await reply.text();
      const retention=markup.match(/data-backup-retention="([1-9]\d{0,2})"/);
      const noBackup=markup.includes('data-backup-retention="0">念归不提供自动备份。服务器故障可能导致资料永久丢失');
      return /data-service-operator>[^<]+<\/dd>/.test(markup)&&/data-support-contact href="mailto:[^"\s]+@[^"\s]+"/.test(markup)&&(noBackup||Boolean(retention&&Number(retention[1])<=365));
    });
    const api=(path,options)=>fetchPage(appHost+"/api/v1/"+path,options);
    const privateReply=reply=>reply.headers.get("cache-control")==="no-store"&&!reply.headers.has("set-cookie");
    const exact=reply=>reply.headers.get("access-control-allow-origin")===origin&&reply.headers.get("access-control-allow-credentials")==="true";
    const rejected=reply=>reply.status===403&&!reply.headers.has("access-control-allow-origin")&&!reply.headers.has("access-control-allow-credentials")&&privateReply(reply);
    const familyReads=["spaces/mine","spaces/new","spaces/new/draft",...[
      "/story","/story/draft","/invites",
    ].map(suffix=>unknownSpace+suffix)];
    const visitorReads=["","/access","/album","/memories","/my-memories","/photos/"+placeholder+"?size=full","/report","/report/photo/"+placeholder].map(suffix=>unknown+suffix);
    for (const [path,code] of [...familyReads.map(path=>[path,401]),...visitorReads.map(path=>[path,404])]) {
      await check("Anonymous Pages request is denied: "+path,async()=>{
        const reply=await api(path,{headers:{Origin:origin}});
        if (reply.status!==code||!exact(reply)||!privateReply(reply)) return false;
        const body=await reply.json();
        return typeof body.error==="string"&&Object.keys(body).length===1;
      });
    }
    const familyOperations=["login/send","login/verify","logout","spaces","spaces/creation-check","spaces/new/draft/save",...[
      "/story/save","/story/draft/save","/invites/create",...["show","renew","revoke"].map(action=>"/invites/"+placeholder+"/"+action),
    ].map(suffix=>unknownSpace+suffix)];
    const visitorOperations=["invites/visit",...[
      "/light","/memory","/my-memories/"+placeholder+"/withdraw","/report/send","/report/photo/"+placeholder+"/send",
    ].map(suffix=>unknown+suffix)];
    for (const path of [...familyOperations,...visitorOperations]) {
      await check("Only the website may preflight a write: "+path,async()=>{
        const headers={Origin:origin,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"content-type"};
        const good=await api(path,{method:"OPTIONS",headers});
        const denied=await api(path,{method:"OPTIONS",headers:{...headers,Origin:unrelated}});
        return good.status===204&&exact(good)&&privateReply(good)&&good.headers.get("access-control-allow-methods")==="POST"&&rejected(denied);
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
