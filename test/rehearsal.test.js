import { once } from "node:events";
import test from "node:test";
import assert from "node:assert/strict";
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
