import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { createApp } from "../src/server.js";
import { verifyFriendenRegistration } from "../src/frienden.js";
import { buildPages } from "../ops/build-pages.js";
import { checkFriendenIngress } from "../ops/check-frienden.js";
import { openStore } from "../src/store.js";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("Frienden verification reads only dedicated email-scope registration metadata",async()=>{
  const origin = "https://memora.example.org", clientId = "memora";
  const callback = origin+"/auth/frienden/callback";
  let reply = {id:clientId,name:"念归 Memora",callback,scopes:["email"]};
  const config = {clientId,authorize:"https://frienden.example.org/oauth/authorize",api:"https://frienden-api.example.org",
    async fetch(url,options) {
      assert.equal(url.origin+url.pathname,"https://frienden-api.example.org/users/oauth/metadata");
      assert.equal(options.method,undefined);
      assert.equal(options.headers,undefined);
      assert.equal(options.redirect,"error");
      for (const [key,value] of Object.entries({client_id:clientId,redirect_uri:callback,scope:"email",code_challenge_method:"S256",response_type:"code"})) {
        assert.deepEqual(url.searchParams.getAll(key),[value]);
      }
      assert.match(url.searchParams.get("code_challenge"),/^[A-Za-z0-9_-]{43}$/);
      assert.match(url.searchParams.get("state"),/^[A-Za-z0-9_-]{32}$/);
      return reply instanceof Response ? reply : Response.json(reply);
    },
  };
  assert.deepEqual(await verifyFriendenRegistration(config,origin),{clientId,callback,scope:"email",consentTested:false});
  reply = {...reply,name:"Memora·念归"};
  assert.deepEqual(await verifyFriendenRegistration(config,origin),{clientId,callback,scope:"email",consentTested:false});
  reply = {...reply,name:"Different application"};
  await assert.rejects(verifyFriendenRegistration(config,origin),/dedicated Memora/);
  reply = {...reply,name:"Memora·念归",scopes:["profile","email"]};
  await assert.rejects(verifyFriendenRegistration(config,origin),/unexpected registration/);
  reply = {...reply,callback:origin+"/other",scopes:["email"]};
  await assert.rejects(verifyFriendenRegistration(config,origin),/unexpected registration/);
  reply = Response.json({error:"invalid_request"},{status:400});
  await assert.rejects(verifyFriendenRegistration(config,origin),/did not approve/);
  await assert.rejects(verifyFriendenRegistration(config,origin+"/"),/exact HTTPS origin/);
});

test("Frienden uses only verified email and binds explicitly without changing account ownership", async(t)=>{
  const origin = "https://memora.example.org";
  const webOrigin = "https://www.example.org";
  const temp=await mkdtemp(join(tmpdir(),"memora-frienden-account-"));
  const dbPath=join(temp,"memora.sqlite");
  const clientId = "memora-test";
  const authorizationCode = "test_authorization_code";
  const accessToken = "test-only-bearer-token";
  let expectedChallenge, identity, exchanged = 0, revoked = 0, fetchedIdentity = 0, code, purpose, verificationRequired = false, tokenScope = "email";
  const frienden = {
    clientId, authorize:"https://frienden.example.org/oauth/authorize",api:"https://frienden-api.example.org",
    async fetch(url,options) {
      assert.equal(url.origin,frienden.api);
      assert.equal(options.redirect,"error");
      if (url.pathname.endsWith("/token")) {
        const form = options.body;
        assert.equal(form.get("client_id"),clientId);
        assert.equal(form.get("code"),authorizationCode);
        assert.equal(form.get("redirect_uri"),origin+"/auth/frienden/callback");
        assert.equal(createHash("sha256").update(form.get("code_verifier")).digest("base64url"),expectedChallenge);
        if (verificationRequired) return Response.json({error:"verification_required"},{status:403});
        exchanged++;
        return Response.json({access_token:accessToken,token_type:"Bearer",scope:tokenScope});
      }
      assert.equal(options.headers.Authorization,"Bearer "+accessToken);
      if (url.pathname.endsWith("/revoke")) {
        revoked++;
        return new Response(null,{status:204});
      }
      assert.equal(url.pathname,"/users/oauth/userinfo");
      fetchedIdentity++;
      return Response.json({...identity,nickname:"don't retain this",phone:"don't read this"});
    },
  };
  const app = createApp({origin,webOrigin,dbPath,frienden,secret:"test-only",sendCode:(_email,value,label)=>{code=value;purpose=label;}});
  app.server.listen(0,"127.0.0.1");
  await once(app.server,"listening");
  const address = "http://127.0.0.1:"+app.server.address().port;
  t.after(async()=>{await new Promise(done=>app.server.close(done));app.close();await rm(temp,{recursive:true,force:true});});
  function browser() {
    const jar = new Map();
    return async (path,body,source)=>{
      const headers = {Cookie:[...jar].map(entry=>entry.join("=")).join("; ")};
      if (body) headers.Origin = origin;
      if (source) headers.Origin = source;
      const response = await fetch(address+path,{method:body?"POST":"GET",headers,body:body?new URLSearchParams(body):undefined,redirect:"manual"});
      for (const item of response.headers.getSetCookie()) {
        const [name,value] = item.split(";")[0].split("=");
        if (value) jar.set(name,value); else jar.delete(name);
      }
      return response;
    };
  }
  const login = async (browser,email)=>{
    assert.equal((await browser("/login/send",{email})).status,200);
    assert.equal((await browser("/login/verify",{email,code})).status,303);
  };
  const start = async (browser,body={})=>{
    const begin = await browser("/auth/frienden/start",body);
    assert.equal(begin.status,200);
    assert.equal(begin.headers.get("referrer-policy"),"no-referrer");
    assert.match(begin.headers.get("content-security-policy"),/form-action 'self'/);
    const href=(await begin.text()).match(/data-frienden-continue href="([^"]+)"/)[1];
    const to = new URL(href.replaceAll("&amp;","&"));
    assert.equal(to.origin,"https://frienden.example.org");
    assert.equal(to.searchParams.get("scope"),"email");
    assert.equal(to.searchParams.get("code_challenge_method"),"S256");
    expectedChallenge = to.searchParams.get("code_challenge");
    return "/auth/frienden/callback?code="+authorizationCode+"&state="+to.searchParams.get("state");
  };
  const existing = browser(), guest = browser(), unrelated = browser();
  await login(existing,"old@example.org");
  const created = await existing("/spaces",{name:"旧账号的纪念"});
  const edit = created.headers.get("location").split("?")[0];
  assert.match(await (await guest("/login")).text(),/使用友间登录/);
  let path = await start(guest);
  identity = {email:"old@example.org",email_verified:true,sub:"sermo:1:20"};
  assert.equal((await unrelated(path)).status,400);
  assert.equal((await guest(path+"x")).status,400);
  assert.equal(exchanged,0);
  assert.equal((await guest(path)).status,409);
  assert.equal((await guest(path)).status,400);
  assert.equal((await guest(edit)).status,404);
  path = await start(existing,{mode:"link"});
  identity.email = "wrong@example.org";
  assert.equal((await existing(path)).status,409);
  identity.email = "old@example.org";
  path = await start(existing,{mode:"link"});
  assert.equal((await existing(path)).headers.get("location"),"/spaces?done=linked");
  path = await start(guest);
  assert.equal((await guest(path)).headers.get("location"),"/spaces");
  assert.equal((await guest(edit)).status,200);
  path = await start(unrelated);
  identity = {email:"new@example.org",email_verified:false,sub:"sermo:1:32"};
  assert.equal((await unrelated(path)).status,400);
  path = await start(unrelated);
  assert.equal((await unrelated(path+"&error=access_denied")).status,400);
  path = await start(unrelated);
  verificationRequired = true;
  const incomplete = await unrelated(path);
  assert.equal(incomplete.status,403);
  assert.equal(incomplete.headers.get("referrer-policy"),"no-referrer");
  assert.match(await incomplete.text(),/念归只读取已验证邮箱，不读取手机号/);
  assert.equal((await unrelated(path)).status,400);
  verificationRequired = false;
  path = await start(unrelated);
  tokenScope = "email phone";
  const previousIdentityChecks = fetchedIdentity;
  assert.equal((await unrelated(path)).status,502);
  assert.equal(fetchedIdentity,previousIdentityChecks);
  tokenScope = "email";
  path = await start(unrelated,{next:"create"});
  identity.email_verified = true;
  const result = await unrelated(path);
  assert.equal(result.headers.get("location"),"/spaces/new");
  assert.ok(result.headers.getSetCookie().every(item=>!item.includes(accessToken)));
  assert.equal(revoked,exchanged);
  assert.equal((await unrelated(edit)).status,404);
  const fromWeb=browser();
  const status=await fromWeb("/api/v1/session",undefined,webOrigin);
  assert.equal(status.headers.get("cache-control"),"no-store");
  assert.deepEqual(await status.json(),{authenticated:false,frienden:true,challenge:false,canVerify:false,wait:0});
  const entry=await fromWeb("/auth/frienden/web?next=create&return=https://untrusted.example/");
  assert.equal(entry.status,200);
  assert.deepEqual(entry.headers.getSetCookie(),[]);
  const form=await entry.text();
  assert.match(form,/name="entry" value="web"/);
  assert.match(form,/name="next" value="create"/);
  assert.doesNotMatch(form,/untrusted\.example|client_id|code_challenge/);
  assert.equal((await fromWeb("/auth/frienden/start",{entry:"web"},webOrigin)).status,403);
  path=await start(fromWeb,{entry:"web",next:"create",return:"https://untrusted.example/"});
  const cancelled=await fromWeb(path+"&error=access_denied");
  assert.equal(cancelled.status,400);
  assert.ok((await cancelled.text()).includes('href="'+webOrigin+'/start/?next=create"'));
  path=await start(fromWeb,{entry:"web",next:"create"});
  identity={email:"pages@example.org",email_verified:true,sub:"sermo:1:45"};
  assert.equal((await fromWeb(path)).headers.get("location"),webOrigin+"/start/?next=create");
  assert.deepEqual(await (await fromWeb("/api/v1/session",undefined,webOrigin)).json(),{authenticated:true});
  const returning=browser();
  path=await start(returning,{entry:"web"});
  assert.equal((await returning(path)).headers.get("location"),webOrigin+"/spaces/");
  const unlink="/account/frienden/unlink", cookieHolder=browser();
  identity={email:"old@example.org",email_verified:true,sub:"sermo:1:20"};
  path=await start(cookieHolder);
  assert.equal((await cookieHolder(path)).status,303);
  assert.equal((await cookieHolder(edit)).status,200);
  assert.match(await (await existing("/spaces")).text(),/解除友间绑定/);
  const confirmation=await existing(unlink);
  assert.equal(confirmation.status,200);
  assert.equal(confirmation.headers.get("cache-control"),"no-store");
  assert.doesNotMatch(await confirmation.text(),/验证并解除绑定/);
  assert.equal((await existing(unlink+"/send",{},webOrigin)).status,403);
  assert.equal((await existing(unlink+"/send",{email:"wrong@example.org"})).status,303);
  let unlinkCode=code;
  assert.equal(purpose,"frienden-unlink");
  assert.equal((await existing(unlink+"/send",{})).status,429);
  assert.match(await (await existing(unlink)).text(),/验证并解除绑定/);
  assert.equal((await cookieHolder(unlink+"/confirm",{code:unlinkCode})).status,409);
  assert.equal((await existing(unlink+"/confirm",{code:unlinkCode==="000000"?"999999":"000000"})).status,400);
  const opened=openStore(dbPath);
  try {opened.run("UPDATE frienden_unlinks SET expires=?",Date.now()-1);}
  finally {opened.close();}
  assert.equal((await existing(unlink+"/confirm",{code:unlinkCode})).status,409);
  assert.equal((await existing(unlink+"/send",{})).status,303);
  unlinkCode=code;
  const pendingLink=await start(cookieHolder,{mode:"link"});
  const disconnected=await existing(unlink+"/confirm",{code:unlinkCode});
  assert.equal(disconnected.status,303);
  assert.equal(disconnected.headers.get("location"),"/account/security?done=unlinked");
  assert.match(await (await existing(disconnected.headers.get("location"))).text(),/友间绑定已解除/);
  assert.equal((await existing(edit)).status,200);
  assert.equal((await existing(unlink+"/confirm",{code:unlinkCode})).status,404);
  assert.equal((await cookieHolder(edit)).status,404);
  assert.equal((await cookieHolder(pendingLink)).status,400);
  const detached=browser();
  path=await start(detached);
  assert.equal((await detached(path)).status,409);
  await login(detached,"old@example.org");
  assert.equal((await detached(edit)).status,200);
});

test("Frienden-only entry can sign in but cannot issue, redeem, or unlink via email",async t=>{
  const origin="https://api.example.org", webOrigin="https://www.example.org";
  let deliveries=0;
  const app=createApp({origin,webOrigin,secret:"test-only",friendenOnly:true,sendCode:()=>deliveries++,
    support:"support@example.org",policy:{operator:"Synthetic operator",backupDays:0},
    frienden:{clientId:"memora",authorize:"https://frienden.example.org/oauth/authorize",api:"https://frienden-api.example.org",
      async fetch(url) {
        if (url.pathname.endsWith("/token")) return Response.json({access_token:"test-only-bearer-token",token_type:"Bearer",scope:"email"});
        if (url.pathname.endsWith("/revoke")) return new Response(null,{status:204});
        return Response.json({email:"example@example.org",email_verified:true,sub:"sermo:1:55"});
      }}});
  app.server.listen(0,"127.0.0.1");
  await once(app.server,"listening");
  t.after(async()=>{await new Promise(done=>app.server.close(done));app.close();});
  const jar=new Map();
  async function visit(path,form) {
    const response=await fetch("http://127.0.0.1:"+app.server.address().port+path,{
      method:form?"POST":"GET",redirect:"manual",body:form?new URLSearchParams(form):undefined,
      headers:{Origin:path.startsWith("/api/")?webOrigin:origin,Cookie:[...jar].map(pair=>pair.join("=")).join("; ")}});
    for (const cookie of response.headers.getSetCookie()) {
      const [key,value]=cookie.split(";")[0].split("=");
      jar.set(key,value);
    }
    return response;
  }
  const login=await (await visit("/login/code?next=create")).text();
  assert.match(login,/使用友间登录/);
  assert.doesNotMatch(login,/验证码|login\/send/);
  assert.equal((await (await visit("/api/v1/session")).json()).friendenOnly,true);
  assert.equal((await visit("/api/v1/frienden")).status,405);
  const direct=await visit("/api/v1/frienden",{next:"create",mode:"link",return:"https://untrusted.example/"});
  assert.equal(direct.status,200);
  const auth=new URL((await direct.json()).authorize);
  assert.equal(auth.origin+auth.pathname,"https://frienden.example.org/oauth/authorize");
  assert.equal(auth.searchParams.get("code_challenge_method"),"S256");
  assert.equal(auth.searchParams.get("redirect_uri"),origin+"/auth/frienden/callback");
  const denied=await visit("/auth/frienden/callback?error=access_denied&state="+auth.searchParams.get("state"));
  assert.match(await denied.text(),/未完成授权/);
  for (const path of ["/login/send","/login/verify"]) {
    const data={email:"example@example.org",code:"123456"};
    assert.equal((await visit(path,data)).headers.get("location"),"/login");
    assert.equal((await visit("/api/v1"+path,data)).status,403);
  }
  const start=await (await visit("/auth/frienden/start",{entry:"web",next:"create"})).text();
  const state=new URL(start.match(/data-frienden-continue href="([^"]+)"/)[1].replaceAll("&amp;","&")).searchParams.get("state");
  const reply=await visit("/auth/frienden/callback?code=test_authorization_code&state="+state);
  assert.equal(reply.headers.get("location"),webOrigin+"/start/?next=create");
  assert.deepEqual(await (await visit("/api/v1/frienden",{next:"create"})).json(),{authenticated:true});
  assert.equal((await (await visit("/api/v1/session")).json()).authenticated,true);
  assert.equal((await (await visit("/api/v1/spaces/new")).json()).noBackup,true);
  assert.match(await (await visit("/spaces/new")).text(),/永久丢失/);
  const privacy=await (await visit("/privacy")).text();
  assert.match(privacy,/data-backup-retention="0">念归不提供自动备份。服务器故障可能导致资料永久丢失/);
  assert.doesNotMatch(privacy,/加密备份最多保留/);
  const home=await (await visit("/spaces")).text();
  assert.match(home,/已绑定友间/);
  assert.doesNotMatch(home,/验证码|解除友间绑定/);
  for (const suffix of ["","/send","/confirm"]) assert.equal((await visit("/account/frienden/unlink"+suffix,suffix?{}:undefined)).status,404);
  assert.equal(deliveries,0);
});

test("the read-only OAuth launch check verifies the built entry, backend configuration and callback guard",async t=>{
  const api="https://memora.example.org", site="https://www.example.org";
  const tmp=await mkdtemp(join(tmpdir(),"memora-frienden-ingress-"));
  t.after(()=>rm(tmp,{recursive:true,force:true}));
  await buildPages(join(tmp,"site"),{api,enableStart:true});
  const markup=await readFile(join(tmp,"site","start","index.html"),"utf8");
  const app=createApp({origin:api,webOrigin:site,secret:"test-only",frienden:{clientId:"memora",authorize:"https://frienden.example.org/oauth/authorize",
    api:"https://frienden-api.example.org",fetch:()=>assert.fail("No OAuth credentials may be exchanged")},sendCode:()=>assert.fail("No email may be sent")});
  app.server.listen(0,"127.0.0.1");
  await once(app.server,"listening");
  t.after(async()=>{await new Promise(done=>app.server.close(done));app.close();});
  const address="http://127.0.0.1:"+app.server.address().port;
  const run=async fault=>{
    const output=[], calls=[];
    const ready=await checkFriendenIngress({api,site,async fetchPage(url,options) {
      const {origin,pathname,search}=new URL(url);
      assert.equal(options.method,undefined);
      assert.equal(options.redirect,"error");
      assert.equal(options.credentials,"omit");
      assert.equal(options.headers?.Cookie,undefined);
      calls.push(pathname);
      if (origin===site) return new Response(fault==="wrong API"?markup.replaceAll(api,"https://other.example.org"):markup,{headers:{"content-type":"text/html"}});
      assert.equal(origin,api);
      const reply=await fetch(address+pathname+search,options);
      if (fault==="callback cookie"&&pathname.endsWith("/callback")) {
        const headers=new Headers(reply.headers);
        headers.set("set-cookie","synthetic-never-log");
        return new Response(await reply.text(),{status:reply.status,headers});
      }
      return reply;
    }},line=>output.push(line));
    assert.deepEqual(calls,["/start/","/api/v1/session","/auth/frienden/web","/auth/frienden/callback"]);
    assert.doesNotMatch(output.join(" "),/synthetic-never-log/);
    return {ready,pending:output.filter(line=>line.startsWith("PENDING"))};
  };
  assert.deepEqual(await run(),{ready:true,pending:[]});
  assert.deepEqual(await run("wrong API"),{ready:false,pending:["PENDING Website offers Frienden via the expected API"]});
  assert.deepEqual(await run("callback cookie"),{ready:false,pending:["PENDING Callback rejects a request without an authorization attempt"]});
});
