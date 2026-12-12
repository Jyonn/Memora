import { friendenEndpoints, verifyFriendenRegistration } from "../src/frienden.js";
import { pathToFileURL } from "node:url";

export async function checkFriendenIngress({api,site,fetchPage=fetch}, report=console.log) {
  for (const value of [api,site]) {
    const url=new URL(value);
    if (url.protocol!=="https:"||url.origin!==value) throw new Error("Use exact HTTPS origins for the website and API.");
  }
  if (api===site) throw new Error("Use separate website and API origins.");
  const read=(url,headers)=>fetchPage(url,{headers,credentials:"omit",redirect:"error",signal:AbortSignal.timeout(6500)});
  const privateReply=(response,type)=>!response.headers.has("set-cookie")&&response.headers.get("cache-control")==="no-store"&&
    (response.headers.get("content-type")||"").startsWith(type)&&/\bnoindex\b/.test(response.headers.get("x-robots-tag")||"")&&
    /^max-age=[1-9]\d*/.test(response.headers.get("strict-transport-security")||"");
  let ready=true;
  async function check(label,test) {
    let passed=false;
    try {passed=await test();} catch { /* Do not print response bodies or transport details. */ }
    if (!passed) ready=false;
    report((passed?"OK      ":"PENDING ")+label);
  }
  await check("Website offers Frienden via the expected API",async()=>{
    const response=await read(site+"/start/");
    if (response.status!==200||!(response.headers.get("content-type")||"").startsWith("text/html")) return false;
    const markup=await response.text();
    return markup.includes('data-pages-start data-api="'+api+'"')&&markup.includes('href="'+api+'/auth/frienden/web"');
  });
  await check("API advertises Frienden without creating a session",async()=>{
    const response=await read(api+"/api/v1/session",{Origin:site});
    if (response.status!==200||!privateReply(response,"application/json")||response.headers.get("access-control-allow-origin")!==site||
        response.headers.get("access-control-allow-credentials")!=="true") return false;
    const session=await response.json();
    return session.authenticated===false&&session.frienden===true&&session.challenge===false;
  });
  await check("API confirmation returns to the exact website entry",async()=>{
    const response=await read(api+"/auth/frienden/web?next=create");
    if (response.status!==200||!privateReply(response,"text/html")||response.headers.get("referrer-policy")!=="strict-origin") return false;
    const markup=await response.text();
    return markup.includes('<form action="/auth/frienden/start" method="post"')&&markup.includes('name="entry" value="web"')&&
      markup.includes('name="next" value="create"')&&markup.includes('href="'+site+'/start/?next=create"');
  });
  await check("Callback rejects a request without an authorization attempt",async()=>{
    const response=await read(api+"/auth/frienden/callback");
    return response.status===400&&privateReply(response,"text/html")&&response.headers.get("referrer-policy")==="no-referrer"&&
      (await response.text()).includes("这次登录未能继续");
  });
  report("Read-only. Real user consent and account binding were not tested.");
  return ready;
}

if (import.meta.url===pathToFileURL(process.argv[1]||".").href) {
  const [origin,clientId,website,...extra] = process.argv.slice(2);
  if (!origin||!clientId||extra.length||(website&&!website.startsWith("--website="))) {
    throw new Error("Usage: npm run check:frienden -- https://api.example.org CLIENT_ID [--website=https://www.example.org]");
  }
  try {
    console.log(JSON.stringify(await verifyFriendenRegistration({...friendenEndpoints,clientId},origin)));
    if (website&&!await checkFriendenIngress({api:origin,site:website.slice("--website=".length)})) process.exitCode=1;
  } catch (error) {
    console.error("Frienden check failed:",error.message);
    process.exitCode = 1;
  }
}
