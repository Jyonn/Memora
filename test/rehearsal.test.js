import { once } from "node:events";
import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/server.js";
import { createRehearsal, rehearsalEmails } from "../ops/rehearse.js";

test("private rehearsal uses a fresh in-memory fixture and never sends real mail",async t=>{
  const outbox = new Map();
  const app = createRehearsal({port:4187,sendCode:(email,code)=>outbox.set(email,code)});
  app.server.listen(0,"127.0.0.1");
  await once(app.server,"listening");
  t.after(()=>{app.server.close(); app.server.closeAllConnections(); app.close();});
  const address = "http://127.0.0.1:"+app.server.address().port;
  const visit = (path, data, cookie) => fetch(address+path,{
    method:data?"POST":"GET",body:data&&new URLSearchParams(data),redirect:"manual",
    headers:{origin:app.origin,...(cookie?{cookie}:{})},
  });
  const home = await visit("/");
  assert.match(home.headers.get("x-robots-tag"),/noindex/);
  assert.match(await home.text(),/私有验收 · 请勿使用真实资料 · 数据不会保留/);
  assert.equal((await visit("/sitemap.xml")).status,404);
  assert.equal((await visit("/login/send",{email:"other@example.org"})).status,403);
  assert.equal(outbox.size,0);
  const [email] = rehearsalEmails;
  const login = await visit("/login/send",{email});
  assert.equal(login.status,200);
  assert.match(await login.text(),/验证码已生成，不会寄出邮件/);
  const granted = await visit("/login/verify",{email,code:outbox.get(email)});
  assert.equal(granted.status,303);
  const cookie = granted.headers.getSetCookie()[0].split(";")[0];
  const created = await visit("/spaces",{name:"独立验收空间"},cookie);
  assert.equal(created.status,303);
  const base = created.headers.get("location").split("?")[0].replace(/\/edit$/,"");
  assert.equal((await visit(base+"/visibility",{visibility:"public"},cookie)).status,403);
  const second = createRehearsal({port:4187,sendCode:()=>assert.fail("Unexpected delivery")});
  second.server.listen(0,"127.0.0.1");
  await once(second.server,"listening");
  t.after(()=>{second.server.close(); second.server.closeAllConnections(); second.close();});
  const inaccessible = await fetch("http://127.0.0.1:"+second.server.address().port+base.replace("/spaces/","/m/"),{headers:{cookie}});
  assert.equal(inaccessible.status,404);
});

test("browser codes are opt-in, tied to the requesting browser, and not enabled by production config",async t=>{
  for (const override of [{development:false},{rehearsal:false},{stage:"public"},{origin:"https://memora.example.org"},{dbPath:"data/forbidden-rehearsal.sqlite"},{trustProxy:true}]) {
    assert.throws(()=>createApp({secret:"synthetic-secret",origin:"http://127.0.0.1:4187",development:true,rehearsal:true,stage:"pilot",rehearsalCode:()=>"123456",...override}),/isolated in-memory loopback/);
  }
  const outbox = new Map();
  const app = createRehearsal({port:4187,browserCodes:true,sendCode:(address,value)=>outbox.set(address,value)});
  app.server.listen(0,"127.0.0.1");
  await once(app.server,"listening");
  t.after(()=>{app.server.close();app.server.closeAllConnections();app.close();});
  const url = "http://127.0.0.1:"+app.server.address().port;
  const request = (path,data,cookie)=>fetch(url+path,{redirect:"manual",method:data?"POST":"GET",body:data&&new URLSearchParams(data),headers:{origin:app.origin,...(cookie?{cookie}:{})}});
  const email = rehearsalEmails[0];
  const signin = await request("/login/send",{email,continue_in_browser:"yes"});
  assert.equal(signin.status,303);
  const location = signin.headers.get("location");
  const pending = signin.headers.getSetCookie()[0].split(";")[0];
  assert.equal((await request(location)).status,303);
  const browser = await request(location,undefined,pending);
  assert.equal(browser.headers.get("cache-control"),"no-store");
  assert.match(await browser.text(),new RegExp("<code>"+outbox.get(email)+"</code>"));
  assert.equal((await request("/login/verify",{email,code:outbox.get(email)},pending)).status,303);
  assert.equal((await request(location,undefined,pending)).status,303);
});
