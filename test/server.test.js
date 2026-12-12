import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { createApp } from "../src/server.js";
import { openStore, purgeDeletedSpaces } from "../src/store.js";
import { digest, token } from "../src/security.js";
import { releaseConfig } from "../src/release.js";
import { DeliveryError } from "../src/mail.js";
import sharp from "sharp";
import { strFromU8, unzipSync } from "fflate";

const addresses = ["family@example.org","another@example.org"];
const origin = "https://memora.example.org";

export async function setup(t, options = {}) {
  const outbox = new Map();
  const app = createApp({origin,secret:"test-secret",sendCode:(email,value)=>outbox.set(email,value),...options});
  app.server.listen(0,"127.0.0.1");
  await once(app.server,"listening");
  const url = "http://127.0.0.1:"+app.server.address().port;
  t.after(async ()=>{ await new Promise((done)=>app.server.close(done)); app.close(); });
  function client() {
    const cookies = new Map();
    return async (path, body, {source = options.origin || origin, method = body === undefined ? "GET" : "POST"} = {}) => {
      const headers = {};
      if (cookies.size) headers.Cookie = [...cookies.entries()].map((pair)=>pair.join("=")).join("; ");
      if (method==="POST") headers.Origin = source;
      const payload = body instanceof FormData ? body : body!==undefined ? new URLSearchParams(body) : undefined;
      const response = await fetch(url+path,{method,body:payload,headers,redirect:"manual"});
      for (const cookie of response.headers.getSetCookie()) {
        const [name,value] = cookie.split(";")[0].split("=");
        if (value) cookies.set(name,value); else cookies.delete(name);
      }
      return response;
    };
  }
  return {url, client, outbox};
}

const location = (res) => res.headers.get("location");
const responseCode = (res, status) => assert.equal(res.status,status);
function disclosureForm(markup) {
  return {
    visibility:"public",
    confirmation_until:markup.match(/name="confirmation_until" value="(\d+)"/)[1],
    confirmation_proof:markup.match(/name="confirmation_proof" value="([a-f0-9]+)"/)[1],
  };
}

test("login codes are single-use, incorrect codes fail, and cross-origin writes are refused", async (t)=>{
  const {client,outbox} = await setup(t);
  const request = client();
  const email = addresses[0];
  responseCode(await request("/login/send",{email},{source:"https://unrelated.example"}),403);
  assert.equal(outbox.size,0);
  responseCode(await request("/login/send",{email}),200);
  const value = outbox.get(email);
  responseCode(await request("/login/verify",{email,code:value==="123456"?"543219":"123456"}),400);
  const verified = await request("/login/verify",{email,code:value});
  responseCode(verified,303);
  assert.match(verified.headers.getSetCookie()[0],/^__Host-memora_session=.*HttpOnly; SameSite=Lax; Secure$/);
  responseCode(await request("/login/verify",{email,code:value}),400);
  responseCode(await request("/logout",{}),303);
  responseCode(await request("/spaces"),303);
});

test("an unconfirmed email can never authenticate and a new code can be requested",async t=>{
  let attempted, fail = true;
  const {client} = await setup(t,{sendCode(_address,value){
    attempted = value;
    if (fail) throw new DeliveryError("unconfirmed");
  }});
  const owner = client(), email = addresses[0];
  const result = await owner("/login/send",{email});
  assert.equal(result.status,503);
  assert.match(await result.text(),/暂时无法确认邮件是否发出/);
  assert.equal((await owner("/login/verify",{email,code:attempted})).status,400);
  fail = false;
  assert.equal((await owner("/login/send",{email})).status,200);
  assert.equal((await owner("/login/verify",{email,code:attempted})).status,303);
});

test("page bundles identify their exact bytes without leaving unversioned files stale", async(t)=>{
  const {client} = await setup(t);
  const request = client();
  const home = await (await request("/")).text();
  for (const extension of ["styles.css","app.js"]) {
    const path = home.match(new RegExp('(/'+extension.replace(".","\\.")+'\\?v=[a-f0-9]{16})"'))[1];
    const file = await request(path);
    assert.match(file.headers.get("cache-control"),/immutable/);
    const plain = await request("/"+extension);
    assert.equal(plain.headers.get("cache-control"),"no-cache");
    assert.equal(await file.text(),await plain.text());
  }
});

test("private content and photos are protected; guests can remember and lose access after revocation", async(t)=>{
  const {client,outbox} = await setup(t);
  const owner = client(), guest = client(), outsider = client();
  const login = async (request,email) => {
    const sent = await request("/login/send",{email});
    responseCode(sent,200);
    responseCode(await request("/login/verify",{email,code:outbox.get(email)}),303);
  };
  await login(owner,addresses[0]);
  await login(outsider,addresses[1]);
  const created = await owner("/spaces",{name:"周静宜",story:"有一天，阳光很好。 <script>alert(1)</script>"});
  responseCode(created,303);
  const edit = location(created).split("?")[0];
  const base = edit.replace(/\/edit$/,"");
  const path = base.replace("spaces","m");
  responseCode(await guest(path),404);
  responseCode(await outsider(edit),404);
  responseCode(await outsider(base+"/visibility",{visibility:"public"}),404);

  const file = new FormData();
  const original = await sharp({create:{width:16,height:16,channels:3,background:"#678"}})
    .withMetadata({orientation:3}).png().toBuffer();
  file.set("photo",new Blob([original],{type:"image/png"}),"photo.png");
  file.set("caption","窗边");
  responseCode(await owner(base+"/photos",file),303);
  const ownerPage = await (await owner(path)).text();
  assert.ok(ownerPage.includes("&lt;script&gt;"));
  const photo = ownerPage.match(/src="(\/m\/[^"]+\/photo\/[^"]+)"/)[1];
  responseCode(await outsider(photo),404);
  const media = await owner(photo);
  const info = await sharp(Buffer.from(await media.arrayBuffer())).metadata();
  assert.equal(info.format,"webp");
  assert.equal(info.exif,undefined);
  const photoId = photo.split("/").at(-1);
  const folio = await owner(path+"/album/"+photoId);
  assert.match(await folio.text(),new RegExp("#print-"+photoId));
  const missingFolio = path+"/album/"+token(12);
  const missing = await owner(missingFolio);
  responseCode(missing,404);
  assert.match(await missing.text(),/相册可能更新了/);
  const outside = await outsider(missingFolio);
  responseCode(outside,404);
  assert.doesNotMatch(await outside.text(),/相册可能更新了|周静宜/);

  const invitation = await owner(base+"/invites",{});
  responseCode(invitation,201);
  const inviteHtml = await invitation.text();
  const invite = inviteHtml.match(/value="https:\/\/memora\.example\.org(\/i\/[^"]+)"/)[1];
  const revoke = inviteHtml.match(/href="([^"]+\/revoke)"/)[1];
  const preview = await guest(invite);
  const previewBody = await preview.text();
  assert.doesNotMatch(previewBody,/周静宜|阳光很好|og:image|og:url|\/photo\//);
  assert.match(previewBody,/property="og:title" content="念归 · 亲友邀请"/);
  assert.match(preview.headers.get("x-robots-tag"),/noindex/);
  assert.equal(preview.headers.get("cache-control"),"no-store");
  assert.equal(preview.headers.get("referrer-policy"),"strict-origin");
  assert.deepEqual(preview.headers.getSetCookie(),[]);
  const previewHead = await guest(invite,undefined,{method:"HEAD"});
  responseCode(previewHead,200);
  assert.equal(await previewHead.text(),"");
  assert.deepEqual(previewHead.headers.getSetCookie(),[]);
  const noAccess = await guest(path);
  responseCode(noAccess,404);
  assert.match(await noAccess.text(),/回到聊天或邮件/);
  const truncated = await guest(invite.slice(0,-1));
  responseCode(truncated,404);
  assert.equal(truncated.headers.get("referrer-policy"),"no-referrer");
  const unavailable = await truncated.text();
  assert.match(unavailable,/这份邀请现在无法打开/);
  assert.ok(!unavailable.includes(invite));
  assert.doesNotMatch(unavailable,/周静宜|<form/);
  const redeem = await guest(invite,{});
  responseCode(redeem,303);
  assert.equal(redeem.headers.get("referrer-policy"),"no-referrer");
  assert.equal(location(redeem),path);
  const privatePage = await guest(path);
  assert.match(privatePage.headers.get("x-robots-tag"),/noindex/);
  assert.equal(privatePage.headers.get("cache-control"),"no-store");
  responseCode(await guest(photo),200);
  responseCode(await guest(path+"/light",{}),303);
  responseCode(await guest(path+"/light",{}),303);
  assert.match(await (await guest(path)).text(),/今天的灯已经亮了/);
  responseCode(await guest(path+"/memory",{author:"小满",memory:"春日还是会想你。"}),303);
  const ownView = await (await guest(path)).text();
  assert.match(ownView,/我的回忆/);
  assert.match(ownView,/待家人审核/);
  assert.match(ownView,/春日还是会想你。/);
  const withdraw = ownView.match(/href="([^"]+\/withdraw)"/)[1];
  const otherGuest = client();
  responseCode(await otherGuest(invite,{}),303);
  assert.ok(!(await (await otherGuest(path)).text()).includes("春日还是会想你。"));
  responseCode(await otherGuest(withdraw),404);
  responseCode(await otherGuest(withdraw,{}),404);
  assert.match(await (await guest(withdraw)).text(),/撤回这条回忆/);
  const moderation = edit+"?section=moderation";
  const admin = await (await owner(moderation)).text();
  const approve = admin.match(/action="([^"]+\/approve)"/)[1];
  responseCode(await guest(approve,{}),404);
  responseCode(await owner(approve,{}),303);
  assert.match(await (await guest(path)).text(),/春日还是会想你。/);
  assert.match(await (await otherGuest(path)).text(),/春日还是会想你。/);
  responseCode(await guest(path+"/memory",{author:"小满",memory:"很快会撤回的留言。"}),303);
  const extra = (await (await guest(path)).text()).match(/href="([^"]+\/withdraw)"/)[1];
  assert.notEqual(extra,withdraw);
  responseCode(await guest(extra,{}),303);
  assert.ok(!(await (await owner(moderation)).text()).includes("很快会撤回的留言。"));
  responseCode(await guest(path+"/memory",{author:"小满",memory:"已展示也可以撤回。"}),303);
  const publishedWithdrawal = (await (await guest(path)).text()).match(/href="([^"]+\/withdraw)"/)[1];
  const approvedPath = (await (await owner(moderation)).text()).match(/action="([^"]+\/approve)"/)[1];
  responseCode(await owner(approvedPath,{}),303);
  assert.match(await (await otherGuest(path)).text(),/已展示也可以撤回。/);
  responseCode(await guest(publishedWithdrawal,{}),303);
  assert.ok(!(await (await otherGuest(path)).text()).includes("已展示也可以撤回。"));
  responseCode(await owner(revoke,{confirm:"yes"}),303);
  responseCode(await guest(invite,{}),404);
  responseCode(await guest(path),404);
  responseCode(await guest(photo),404);
  responseCode(await guest(withdraw,{}),404);

  const confirmation = await owner(base+"/visibility",{visibility:"public"});
  responseCode(confirmation,200);
  const decision = await confirmation.text();
  assert.match(decision,/确认公开/);
  responseCode(await outsider(path),404);
  assert.ok(!(await (await outsider("/sitemap.xml")).text()).includes(path));
  responseCode(await owner(base+"/visibility",disclosureForm(decision)),303);
  const publicRead = await outsider(path);
  responseCode(publicRead,200);
  assert.match(publicRead.headers.get("x-robots-tag"),/^index/);
  assert.match(await (await outsider("/sitemap.xml")).text(),new RegExp(path));
  responseCode(await owner(base+"/visibility",{visibility:"private"}),303);
  responseCode(await outsider(path),404);
  const download = await owner(base+"/export");
  assert.match(download.headers.get("content-disposition"),/^attachment/);
  const archive = unzipSync(new Uint8Array(await download.arrayBuffer()));
  const exported = JSON.parse(strFromU8(archive["memorial.json"]));
  assert.equal(exported.photos.length,1);
  assert.equal(exported.memories[0].author,"小满");
  assert.equal(exported.space.owner,undefined);
  assert.ok(archive[exported.photos[0].file].length>0);
  assert.match(strFromU8(archive["readme.txt"]),/周静宜/);
  responseCode(await owner(base+"/delete",{confirm:"名字错了"}),400);
  responseCode(await owner(path),200);
  responseCode(await owner(base+"/delete",{confirm:"周静宜"}),303);
  responseCode(await owner(path),404);
  responseCode(await owner(photo),404);
});

test("deletion hides all entry points before deferred database cleanup", async t=>{
  const dir = await mkdtemp(join(tmpdir(),"memora-purge-"));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const dbPath = join(dir,"space.sqlite");
  const {client,outbox} = await setup(t,{dbPath});
  const owner = client(), guest = client(), recipient = client();
  for (const [browser,email] of [[owner,addresses[0]],[recipient,addresses[1]]]) {
    responseCode(await browser("/login/send",{email}),200);
    responseCode(await browser("/login/verify",{email,code:outbox.get(email)}),303);
  }
  const name = "待后台清理的空间";
  const base = location(await owner("/spaces",{name})).split("?")[0].replace(/\/edit$/,"");
  const id = base.split("/").at(-1), memorial = "/m/"+id;
  const invite = (await (await owner(base+"/invites",{})).text()).match(/value="https:\/\/memora\.example\.org(\/i\/[^"]+)"/)[1];
  responseCode(await guest(invite,{}),303);
  const db = openStore(dbPath);
  t.after(()=>db.close());
  const now = Date.now(), next = now+600000, transfer = token(12), collaboration = token(12), photo = token(12);
  db.run("INSERT INTO handovers VALUES(?,?,?,?,?,?)",transfer,id,...addresses,next,"handover-proof");
  db.run("INSERT INTO collaborations VALUES(?,?,?,?,?,?,?,0)",collaboration,id,...addresses,now,next,"collaborator-proof");
  db.run("INSERT INTO story_drafts VALUES(?,?,?,?,?,?,?,?)",addresses[0],id,token(12),1,"draft-name","","draft-story",next);
  db.run("INSERT INTO photos VALUES(?,?,?,?,?,1)",photo,id,"photo-caption",Buffer.from("photo-bytes"),now);
  db.run("UPDATE spaces SET visibility='public' WHERE id=?",id);
  responseCode(await guest(memorial+"/photo/"+photo),200);
  assert.match(await (await guest("/sitemap.xml")).text(),new RegExp(memorial));
  responseCode(await recipient("/handover/"+transfer),200);
  responseCode(await recipient("/collaborate/"+collaboration),200);
  responseCode(await owner(base+"/delete",{confirm:name}),303);
  assert.ok(db.get("SELECT deleted_at FROM spaces WHERE id=?",id).deleted_at);
  assert.equal(db.get("SELECT id FROM photos WHERE id=?",photo).id,photo);
  assert.equal(db.get("SELECT 1 FROM story_drafts WHERE scope=?",id),undefined);
  for (const [browser,url] of [[guest,memorial],[guest,memorial+"/photo/"+photo],[guest,invite],[owner,base+"/export"],[owner,base+"/edit"],[recipient,"/handover/"+transfer],[recipient,"/collaborate/"+collaboration]]) {
    responseCode(await browser(url),404);
  }
  responseCode(await guest(invite,{}),404);
  assert.doesNotMatch(await (await owner("/spaces")).text(),new RegExp(name));
  assert.doesNotMatch(await (await recipient("/spaces")).text(),/收到的协管邀请|核对交接/);
  assert.doesNotMatch(await (await guest("/sitemap.xml")).text(),new RegExp(memorial));
  assert.equal(purgeDeletedSpaces(db),1);
  assert.equal(db.get("SELECT 1 FROM spaces WHERE id=?",id),undefined);
  for (const table of ["photos","invites","grants","handovers","collaborations"]) assert.equal(db.get("SELECT count(*) n FROM "+table).n,0,table);
});

test("operators can restrict and release sharing; an independent backup preserves restrictions and private content", async(t)=>{
  const temp = await mkdtemp(join(tmpdir(),"memora-test-"));
  t.after(()=>rm(temp,{force:true,recursive:true}));
  const dbPath = join(temp,"live.sqlite");
  const backup = join(temp,"backup.sqlite");
  const {client,outbox} = await setup(t,{dbPath});
  const owner = client(), guest = client();
  const email = addresses[0];
  const run = (script,args, path = dbPath) => promisify(execFile)(process.execPath,[script,...args],{env:{...process.env,DATABASE_PATH:path}});
  await owner("/login/send",{email});
  await owner("/login/verify",{email,code:outbox.get(email)});
  const edit = location(await owner("/spaces",{name:"留在备份中的名字",story:"留在备份中的故事"})).split("?")[0];
  const base = edit.replace(/\/edit$/,"");
  const path = base.replace("spaces","m");
  const spaceId = path.split("/").at(-1);
  const decision = await (await owner(base+"/visibility",{visibility:"public"})).text();
  responseCode(await owner(base+"/visibility",disclosureForm(decision)),303);
  const publicPage = await guest(path);
  responseCode(publicPage,200);
  await guest(path+"/report",{reason:"这张照片不适合公开。"});
  const {stdout} = await run("ops/reports.js",["list"]);
  const [entry] = JSON.parse(stdout);
  assert.equal(entry.space,spaceId);
  assert.match(entry.reason,/不适合公开/);
  await run("ops/reports.js",["restrict",spaceId]);
  responseCode(await guest(path),404);
  responseCode(await owner(base+"/visibility",disclosureForm(decision)),403);
  responseCode(await owner(base+"/invites",{label:"家人"}),403);
  await run("ops/reports.js",["review",entry.id]);
  assert.deepEqual(JSON.parse((await run("ops/reports.js",["list"])).stdout),[]);
  await run("ops/backup.js",[backup]);
  await assert.rejects(run("ops/backup.js",[backup]));
  const restored = await setup(t,{dbPath:backup});
  const restoredOwner = restored.client(), restoredGuest = restored.client();
  await restoredOwner("/login/send",{email});
  await restoredOwner("/login/verify",{email,code:restored.outbox.get(email)});
  assert.match(await (await restoredOwner(path)).text(),/留在备份中的故事/);
  responseCode(await restoredGuest(path),404);
  responseCode(await restoredOwner(base+"/invites",{}),403);
  await run("ops/reports.js",["release",spaceId]);
  responseCode(await guest(path),404);
  responseCode(await owner(base+"/visibility",disclosureForm(decision)),409);
  responseCode(await guest(path),404);
  responseCode(await owner(base+"/invites",{}),201);
});

test("handover requires the chosen account and independently shared proof; existing access is revoked", async(t)=>{
  const {client,outbox} = await setup(t);
  const owner = client(), recipient = client(), guest = client(), outsider = client();
  for (const [request,email] of [[owner,addresses[0]],[recipient,addresses[1]],[outsider,"other@example.org"]]) {
    responseCode(await request("/login/send",{email}),200);
    responseCode(await request("/login/verify",{email,code:outbox.get(email)}),303);
  }
  const name = "只应对亲友可见";
  const edit = location(await owner("/spaces",{name,story:"要和照片一起保存的故事"})).split("?")[0];
  const base = edit.replace(/\/edit$/,"");
  const path = base.replace("spaces","m");
  const invitation = await (await owner(base+"/invites",{label:"老朋友"})).text();
  const invite = invitation.match(/value="https:\/\/memora\.example\.org(\/i\/[^"]+)"/)[1];
  responseCode(await guest(invite,{}),303);
  responseCode(await guest(path),200);
  responseCode(await owner(base+"/handover",{email:addresses[0]}),400);
  const start = async () => {
    const created = await owner(base+"/handover",{email:addresses[1]});
    responseCode(created,201);
    const code = (await created.text()).match(/id="handover-code" data-focus readonly value="([^"]+)"/)[1];
    const dashboard = await (await recipient("/spaces")).text();
    assert.ok(!dashboard.includes(name));
    const review = dashboard.match(/href="(\/handover\/[^"]+)"/)[1];
    return {code,review};
  };
  let {code,review} = await start();
  responseCode(await outsider(review+"/accept",{proof:code}),404);
  assert.ok(!(await (await recipient(review)).text()).includes(name));
  assert.ok(!(await (await recipient(review+"/verify",{proof:"XXXXXXXXXXXX"})).text()).includes(name));
  responseCode(await recipient(review+"/accept",{proof:""}),400);
  responseCode(await recipient(path),404);
  responseCode(await recipient(review+"/decline",{}),303);
  responseCode(await recipient(review+"/accept",{proof:code}),404);
  ({code,review} = await start());
  responseCode(await owner(base+"/handover/cancel",{}),303);
  responseCode(await recipient(review+"/accept",{proof:code}),404);
  ({code,review} = await start());
  responseCode(await owner(base+"/handover",{email:"other@example.org"}),409);
  const preview = await recipient(review+"/verify",{proof:code});
  assert.match(await preview.text(),/只应对亲友可见/);
  responseCode(await recipient(path),404);
  responseCode(await owner(edit),200);
  responseCode(await recipient(review+"/accept",{proof:code}),303);
  responseCode(await recipient(review+"/accept",{proof:code}),404);
  responseCode(await owner(edit),404);
  responseCode(await owner(base+"/edit",{name:"旧负责人不可修改"}),404);
  responseCode(await owner(base+"/export"),404);
  responseCode(await guest(path),404);
  responseCode(await guest(invite,{}),404);
  assert.match(await (await recipient(path)).text(),/要和照片一起保存的故事/);
  responseCode(await recipient(base+"/export"),200);
  responseCode(await recipient(base+"/invites",{}),201);
});

test("approved memories can be read beyond the first page without revealing pending submissions", async(t)=>{
  const temp = await mkdtemp(join(tmpdir(),"memora-pagination-"));
  t.after(()=>rm(temp,{force:true,recursive:true}));
  const dbPath = join(temp,"memora.sqlite");
  const {client} = await setup(t,{dbPath});
  const store = openStore(dbPath);
  const id = token(12);
  try {
    store.run("INSERT INTO spaces(id,owner,name,years,story,visibility,created) VALUES(?,?,?,?,?,'public',?)",id,addresses[0],"纪念空间","","",Date.now());
    store.transaction(()=>{
      for (let n=1;n<=14;n++) store.run("INSERT INTO memories(id,space,author,body,approved,created) VALUES(?,?,?,?,1,?)",token(12),id,"亲友","可阅读的第 "+n+" 条回忆。",n*1000);
      store.run("INSERT INTO memories(id,space,author,body,approved,created) VALUES(?,?,?,?,0,?)",token(12),id,"亲友","这句还没通过审核。",Date.now());
    });
  } finally { store.close(); }
  const reader = client();
  const path = "/m/"+id;
  const first = await (await reader(path)).text();
  assert.match(first,/第 1 \/ 2 页/);
  assert.match(first,/可阅读的第 14 条回忆/);
  assert.doesNotMatch(first,/可阅读的第 1 条回忆|还没通过审核/);
  const second = await (await reader(path+"?memories=2")).text();
  assert.match(second,/第 2 \/ 2 页/);
  assert.match(second,/可阅读的第 1 条回忆/);
  assert.doesNotMatch(second,/可阅读的第 14 条回忆|还没通过审核/);
});

test("saving a concurrent story edit never silently replaces the newer version", async(t)=>{
  const {client,outbox} = await setup(t);
  const owner = client(), email = addresses[0];
  responseCode(await owner("/login/send",{email}),200);
  responseCode(await owner("/login/verify",{email,code:outbox.get(email)}),303);
  const edit = location(await owner("/spaces",{name:"周静宜",story:"原始故事"})).split("?")[0];
  const readForm = async () => {
    const content = await (await owner(edit+"?section=details")).text();
    return content.match(/name="revision" value="(\d+)"/)[1];
  };
  const formVersion = await readForm();
  assert.equal((await owner(edit,{name:"周静宜",story:"甲设备先保存",revision:formVersion})).status,303);
  const invalid = await owner(edit,{name:"",story:"乙设备稍后保存",revision:formVersion});
  responseCode(invalid,400);
  assert.equal((await invalid.text()).match(/name="revision" value="(\d+)"/)[1],formVersion);
  const clash = await owner(edit,{name:"周静宜",story:"乙设备稍后保存",revision:formVersion});
  assert.equal(clash.status,409);
  const diff = await clash.text();
  assert.match(diff,/确认保存为新版本/);
  assert.match(diff,/<dd>甲设备先保存<\/dd>/);
  assert.match(diff,/>乙设备稍后保存<\/textarea>/);
  const memorial = edit.replace("spaces","m").replace(/\/edit$/,"");
  assert.doesNotMatch(await (await owner(memorial)).text(),/乙设备稍后保存/);
  const reviewedVersion = diff.match(/name="revision" value="(\d+)"/)[1];
  assert.notEqual(reviewedVersion,formVersion);
  responseCode(await owner(edit,{name:"周静宜",story:"比较后保留的版本",revision:reviewedVersion}),303);
  assert.match(await (await owner(memorial)).text(),/比较后保留的版本/);
});

test("a public confirmation cannot approve a changed version or undo a later privacy change", async(t)=>{
  const {client,outbox} = await setup(t);
  const owner = client(), visitor=client(), email=addresses[0];
  responseCode(await owner("/login/send",{email}),200);
  responseCode(await owner("/login/verify",{email,code:outbox.get(email)}),303);
  const edit = location(await owner("/spaces",{name:"周静宜",story:"原始故事"})).split("?")[0];
  const path = edit.replace("/spaces/","/m/").replace(/\/edit$/,"");
  const action = edit.replace(/\/edit$/,"/visibility");
  const preview = async () => disclosureForm(await (await owner(action,{visibility:"public"})).text());
  const old = await preview();
  const revision = (await (await owner(edit+"?section=details")).text()).match(/name="revision" value="(\d+)"/)[1];
  responseCode(await owner(edit,{name:"周静宜",story:"暂不公开的故事",revision}),303);
  const retry = await owner(action,old);
  responseCode(retry,409);
  responseCode(await visitor(path),404);
  assert.match(await retry.text(),/这次没有公开空间/);
  const current = await preview();
  responseCode(await owner(action,current),303);
  responseCode(await visitor(path),200);
  responseCode(await owner(action,{visibility:"private"}),303);
  responseCode(await owner(action,current),409);
  responseCode(await visitor(path),404);
});

test("album batches are atomic and ordered; only the owner can edit or remove an image", async(t)=>{
  const {client,outbox} = await setup(t);
  const owner = client(), outsider = client(), email = addresses[0];
  responseCode(await owner("/login/send",{email}),200);
  responseCode(await owner("/login/verify",{email,code:outbox.get(email)}),303);
  const edit = location(await owner("/spaces",{name:"家庭相册"})).split("?")[0];
  const base = edit.replace(/\/edit$/,"");
  const read = base.replace("/spaces/","/m/");
  const png = await sharp({create:{width:30,height:24,channels:3,background:"#bdc"}}).withMetadata().png().toBuffer();
  const goodFile = new Blob([png],{type:"image/png"});
  const bad = new FormData();
  bad.append("photo",goodFile,"one.png");
  bad.append("photo",new Blob(["not an image"],{type:"image/png"}),"two.png");
  const failure = await owner(base+"/photos",bad);
  responseCode(failure,400);
  assert.match(await failure.text(),/第 2 张.*本次没有保存任何照片。/);
  const heic = new FormData();
  heic.append("photo",goodFile,"one.png");
  heic.append("photo",new Blob(["unknown-container"],{type:"application/octet-stream"}),"camera.HEIC");
  const unsupported = await owner(base+"/photos",heic);
  responseCode(unsupported,400);
  assert.match(await unsupported.text(),/第 2 张.*HEIC 照片.*另存为 JPG 或 PNG.*本次没有保存任何照片/);
  assert.doesNotMatch(await (await owner(read)).text(),/\/photo\//);
  const batch = new FormData();
  batch.append("photo",goodFile,"one.png");
  batch.append("photo",goodFile,"two.png");
  batch.set("caption.0","搬来新家那天");
  batch.set("caption.1","又见到春天");
  const added = await owner(base+"/photos",batch);
  responseCode(added,303);
  assert.match(await (await owner(location(added))).text(),/已保存 2 张照片。/);
  const album = await (await owner(read)).text();
  const media = [...new Set([...album.matchAll(/src="(\/m\/[^"]+\/photo\/[^"]+)"/g)].map(m=>m[1]))];
  assert.equal(media.length,2);
  assert.ok(album.indexOf("搬来新家那天")<album.indexOf("又见到春天"));
  const firstId = media[0].split("/").at(-1);
  const caption = base+"/photos/"+firstId+"/caption";
  const remove = base+"/photos/"+firstId+"/delete";
  responseCode(await outsider(caption,{caption:"未授权编辑"}),404);
  responseCode(await outsider(remove),404);
  responseCode(await owner(caption,{caption:"搬来新家，1998 年春"}),303);
  assert.match(await (await owner(read)).text(),/搬来新家，1998 年春/);
  assert.match(await (await owner(remove)).text(),/这张照片是当前封面/);
  responseCode(await owner(remove,{}),404);
  responseCode(await owner(media[0]),200);
  responseCode(await owner(remove,{remove:"yes"}),303);
  responseCode(await owner(media[0]),404);
  assert.match(await (await owner(read)).text(),new RegExp('class="memorial-print".*'+media[1]));
});

test("invite sharing preserves the same secret and expiry without expanding access", async(t)=>{
  const temp = await mkdtemp(join(tmpdir(),"memora-invite-"));
  t.after(()=>rm(temp,{force:true,recursive:true}));
  const dbPath = join(temp,"memora.sqlite");
  const {client,outbox} = await setup(t,{dbPath});
  const db = openStore(dbPath);
  t.after(()=>db.close());
  const owner = client(), stranger=client(), first=client(), second=client(), email=addresses[0];
  responseCode(await owner("/login/send",{email}),200);
  responseCode(await owner("/login/verify",{email,code:outbox.get(email)}),303);
  const edit = location(await owner("/spaces",{name:"保密姓名"})).split("?")[0];
  const base = edit.replace(/\/edit$/,"");
  const path = base.replace("/spaces/","/m/");
  const spaceId = base.split("/").at(-1);
  const grab = (body) => body.match(/value="https:\/\/memora\.example\.org(\/i\/[^"]+)"/)[1];
  const start = Date.now();
  const one = await owner(base+"/invites",{days:"1",label:"小群"});
  const opened = await one.text();
  const invite = grab(opened);
  const show = opened.match(/action="([^"]+\/show)"/)[1];
  const revoke = opened.match(/href="([^"]+\/revoke)"/)[1];
  const saved = db.get("SELECT digest,expires FROM invites WHERE label='小群'");
  assert.ok(saved.expires>=start+86400000 && saved.expires<Date.now()+86401000);
  assert.notEqual(saved.digest,invite.split("/").at(-1));
  assert.ok(!(await (await owner(edit+"?section=sharing")).text()).includes(invite));
  responseCode(await stranger(show,{}),404);
  responseCode(await owner(show),404);
  const reopen = await owner(show,{});
  responseCode(reopen,200);
  assert.equal(grab(await reopen.text()),invite);
  assert.equal(db.get("SELECT expires FROM invites WHERE label='小群'").expires,saved.expires);
  responseCode(await first(invite,{}),303);
  responseCode(await first(path),200);
  const another = grab(await (await owner(base+"/invites",{days:"7",label:"另一条"})).text());
  responseCode(await second(another,{}),303);
  responseCode(await owner(revoke,{}),404);
  responseCode(await first(path),200);
  responseCode(await owner(revoke,{confirm:"yes"}),303);
  const revoked = await first(invite);
  responseCode(revoked,404);
  assert.match(await revoked.text(),/这份邀请现在无法打开/);
  assert.deepEqual(revoked.headers.getSetCookie(),[]);
  responseCode(await first(path),404);
  responseCode(await owner(show,{}),404);
  responseCode(await second(path),200);

  const legacyId = token(12), legacyToken=token(), legacyExpiry=Date.now()+60000;
  db.run("INSERT INTO invites(id,digest,space,expires,label) VALUES(?,?,?,?,?)",legacyId,digest(legacyToken),spaceId,legacyExpiry,"旧邀请");
  const old = client();
  responseCode(await old("/i/"+legacyToken,{}),303);
  const oldPath = base+"/invites/"+legacyId;
  responseCode(await owner(oldPath+"/show",{}),409);
  const swapped = await owner(oldPath+"/replace",{confirm:"yes"});
  responseCode(swapped,201);
  const fresh = grab(await swapped.text());
  assert.notEqual(fresh,"/i/"+legacyToken);
  assert.equal(db.get("SELECT expires FROM invites WHERE label='旧邀请'").expires,legacyExpiry);
  responseCode(await old(path),404);
  responseCode(await old("/i/"+legacyToken,{}),404);
  responseCode(await old(fresh,{}),303);
  responseCode(await old(path),200);
});

test("production startup requires a named release stage and pilot organizer list", ()=>{
  const origin = new URL("https://memora.example.org");
  assert.throws(()=>releaseConfig({NODE_ENV:"production"},origin),/RELEASE_STAGE/);
  assert.throws(()=>releaseConfig({NODE_ENV:"production",RELEASE_STAGE:"public"},origin),/DATABASE_PATH/);
  const common = {NODE_ENV:"production",DATABASE_PATH:"/pilot.sqlite",RELEASE_STAGE:"pilot"};
  assert.throws(()=>releaseConfig(common,origin),/approved organizer/);
  assert.throws(()=>releaseConfig({...common,PILOT_ORGANIZERS:"broken@"},origin),/invalid email/);
  assert.deepEqual(releaseConfig({...common,PILOT_ORGANIZERS:" Owner@example.org, other@example.org "},origin).pilotOrganizers,new Set(["owner@example.org","other@example.org"]));
  assert.throws(()=>releaseConfig({...common,RELEASE_STAGE:"public",PILOT_ORGANIZERS:"owner@example.org"},origin),/Remove PILOT_ORGANIZERS/);
});

test("closed trial organizer admission is separate from private guest access and cannot become public", async(t)=>{
  const dir = await mkdtemp(join(tmpdir(),"memora-pilot-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path = join(dir,"trial.sqlite");
  const email = addresses[0];
  const enrolled = new Set([email]);
  const {client,outbox} = await setup(t,{dbPath:path,stage:"pilot",pilotOrganizers:enrolled});
  const owner=client(), unrelated=client(), guest=client();
  responseCode(await unrelated("/login/send",{email:addresses[1]}),403);
  assert.equal(outbox.has(addresses[1]),false);
  responseCode(await owner("/login/send",{email}),200);
  responseCode(await owner("/login/verify",{email,code:outbox.get(email)}),303);
  const created = await owner("/spaces",{name:"仅用于试用的空间"});
  const edit = location(created).split("?")[0];
  const base = edit.replace(/\/edit$/,"");
  const memorial = base.replace("/spaces/","/m/");
  responseCode(await owner(base+"/visibility",{visibility:"public"}),403);
  assert.doesNotMatch(await (await owner(edit+"?section=sharing")).text(),/value="public"/);
  responseCode(await owner(base+"/handover",{email:addresses[1]}),400);
  const invite = await owner(base+"/invites",{days:"7"});
  const invitePath = (await invite.text()).match(/value="https:\/\/memora\.example\.org(\/i\/[^"]+)"/)[1];
  responseCode(await unrelated(memorial),404);
  responseCode(await guest(invitePath,{}),303);
  const visitorPage = await guest(memorial);
  responseCode(visitorPage,200);
  assert.match(visitorPage.headers.get("x-robots-tag"),/^noindex/);
  assert.match(await visitorPage.text(),/仅用于试用的空间/);
  responseCode(await unrelated("/sitemap.xml"),404);
  assert.match(await (await unrelated("/robots.txt")).text(),/^Disallow: \/$/m);
  assert.throws(()=>createApp({dbPath:path,stage:"public",origin,secret:"test-secret"}),/another release stage/);
  assert.throws(()=>createApp({dbPath:path,origin,secret:"test-secret"}),/another release stage/);
  enrolled.delete(email);
  responseCode(await owner(edit),404);
  responseCode(await guest(invitePath,{}),404);
  responseCode(await guest(memorial),404);
});

test("family collaborators can curate but never change sharing, ownership or data controls", async(t)=>{
  const {client,outbox} = await setup(t);
  const owner = client(), helper = client(), stranger = client(), visitor=client();
  const helperEmail = addresses[1];
  for (const [browser,email] of [[owner,addresses[0]],[helper,helperEmail],[stranger,"other@example.org"]]) {
    responseCode(await browser("/login/send",{email}),200);
    responseCode(await browser("/login/verify",{email,code:outbox.get(email)}),303);
  }
  const name = "只对家人可见";
  const edit = location(await owner("/spaces",{name})).split("?")[0];
  const base = edit.replace(/\/edit$/,""), memorial = base.replace("/spaces","/m");
  const invitation = await owner(base+"/team",{email:helperEmail});
  responseCode(invitation,201);
  const code = (await invitation.text()).match(/id="team-code" data-focus readonly value="([^"]+)"/)[1];
  const dashboard = await (await helper("/spaces")).text();
  assert.doesNotMatch(dashboard,new RegExp(name));
  const access = dashboard.match(/href="(\/collaborate\/[^"]+)"/)[1];
  responseCode(await stranger(access+"/accept",{proof:code}),404);
  responseCode(await helper(memorial),404);
  responseCode(await helper(access+"/verify",{proof:"XXXXXXXXXXXX"}),400);
  const preview = await helper(access+"/verify",{proof:code});
  assert.match(await preview.text(),new RegExp(name));
  responseCode(await helper(edit),404);
  responseCode(await helper(access+"/accept",{proof:code}),303);
  responseCode(await helper(access+"/accept",{proof:code}),404);
  responseCode(await helper(memorial),200);
  assert.match(await (await helper(edit)).text(),/协管 · 相册和回忆/);
  for (const action of ["sharing","details","team","handover","data"]) responseCode(await helper(edit+"?section="+action),404);
  responseCode(await helper(base+"/export"),404);
  for (const action of ["edit","delete","visibility","invites","team","handover"]) responseCode(await helper(base+"/"+action,{visibility:"public",confirm:name,email:"other@example.org"}),404);
  const data = new FormData();
  const png = await sharp({create:{width:12,height:12,channels:3,background:"#879"}}).png().toBuffer();
  data.append("photo",new Blob([png]),"photo.png");
  data.append("caption","由协管添加");
  responseCode(await helper(base+"/photos",data),303);
  assert.match(await (await owner(memorial)).text(),/由协管添加/);
  const guestInvite = (await (await owner(base+"/invites",{})).text()).match(/value="https:\/\/memora\.example\.org(\/i\/[^"]+)"/)[1];
  responseCode(await visitor(guestInvite,{}),303);
  responseCode(await visitor(memorial+"/memory",{author:"朋友",memory:"一段等待审核的回忆"}),303);
  const review = await (await helper(edit+"?section=moderation")).text();
  const approve = review.match(/action="([^"]+\/approve)"/)[1];
  responseCode(await helper(approve,{}),303);
  assert.match(await (await visitor(memorial)).text(),/一段等待审核的回忆/);
  const team = await (await owner(edit+"?section=team")).text();
  const revoke = team.match(/href="([^"]+\/remove)"/)[1];
  responseCode(await owner(revoke,{confirm:"yes"}),303);
  responseCode(await helper(edit),404);
  responseCode(await helper(approve,{}),404);
  responseCode(await helper(base+"/photos",data),404);
  responseCode(await helper(memorial),404);
  responseCode(await visitor(memorial),200);

  const joinOverlap = async (browser,recipient)=>{
    const created = await owner(base+"/team",{email:recipient});
    responseCode(created,201);
    const proof = (await created.text()).match(/id="team-code" data-focus readonly value="([^"]+)"/)[1];
    const control = (await (await browser("/spaces")).text()).match(/href="(\/collaborate\/[^"]+)"/)[1];
    responseCode(await browser(control+"/accept",{proof}),303);
  };
  await joinOverlap(helper,helperEmail);
  await joinOverlap(stranger,"other@example.org");
  const transfer = await owner(base+"/handover",{email:helperEmail});
  const transferCode = (await transfer.text()).match(/id="handover-code" data-focus readonly value="([^"]+)"/)[1];
  const reviewPath = (await (await helper("/spaces")).text()).match(/href="(\/handover\/[^"]+)"/)[1];
  responseCode(await helper(reviewPath+"/accept",{proof:transferCode}),303);
  responseCode(await helper(base+"/export"),200);
  responseCode(await stranger(edit),404);
  responseCode(await owner(edit),404);
  responseCode(await visitor(memorial),404);
});

test("private story drafts never publish themselves and preserve concurrent copies", async(t)=>{
  const {client,outbox} = await setup(t);
  const owner = client(), foreign = client(), email=addresses[0];
  for (const [browser,address] of [[owner,email],[foreign,addresses[1]]]) {
    responseCode(await browser("/login/send",{email:address}),200);
    responseCode(await browser("/login/verify",{email:address,code:outbox.get(address)}),303);
  }
  const blankName = "未命名时写下的私人内容";
  const savedNew = await owner("/spaces/new/draft",{name:"",story:blankName});
  responseCode(savedNew,303);
  assert.doesNotMatch(await (await owner("/spaces")).text(),new RegExp(blankName));
  assert.doesNotMatch(await (await foreign("/spaces/new?draft=open")).text(),new RegExp(blankName));
  assert.match(await (await owner("/spaces/new?draft=open")).text(),new RegExp(blankName));
  const sameDraft = (await (await owner("/spaces/new?draft=open")).text()).match(/name="draft_version" value="([A-Za-z\d_-]{16})"/)[1];
  const create = await owner("/spaces",{name:"空间名字",story:"最初的正文",draft_version:sameDraft});
  responseCode(create,303);
  assert.doesNotMatch(await (await owner("/spaces/new?draft=open")).text(),new RegExp(blankName));
  const edit = location(create).split("?")[0], base=edit.replace(/\/edit$/,""), publicView=base.replace("/spaces/","/m/");
  responseCode(await owner(base+"/draft",{name:"空间名字",story:"尚未发布的第一份草稿",revision:"1"}),303);
  const list = await (await owner(edit+"?section=details")).text();
  assert.doesNotMatch(list,/尚未发布的第一份草稿/);
  assert.match(list,/继续这份草稿/);
  assert.doesNotMatch(await (await owner(publicView)).text(),/尚未发布的第一份草稿/);
  const archive = unzipSync(new Uint8Array(await (await owner(base+"/export")).arrayBuffer()));
  assert.doesNotMatch(strFromU8(archive["readme.txt"]),/尚未发布的第一份草稿/);
  responseCode(await foreign(base+"/draft",{story:"伪造"}),404);
  const conflict = await owner(base+"/draft",{name:"空间名字",story:"另一台设备的新草稿",revision:"1"});
  responseCode(conflict,409);
  const response = await conflict.text();
  assert.match(response,/尚未发布的第一份草稿/);
  assert.match(response,/另一台设备的新草稿/);
  const savedToken = response.match(/name="draft_version" value="([A-Za-z\d_-]{16})"/)[1];
  responseCode(await owner(base+"/draft",{name:"空间名字",story:"另一台设备的新草稿",revision:"1",draft_version:savedToken}),303);
  responseCode(await owner(edit,{name:"空间名字",story:"另外保存的正文",revision:"1"}),303);
  const late = await (await owner(edit+"?section=details&draft=open")).text();
  assert.match(late,/<dd>另外保存的正文<\/dd>/);
  assert.match(late,/>另一台设备的新草稿<\/textarea>/);
  const tomb = await owner(base+"/draft/discard",{draft_version:savedToken});
  assert.match(location(tomb),/draftChanged/);
  const activeToken = late.match(/name="draft_version" value="([A-Za-z\d_-]{16})"/)[1];
  assert.match(location(await owner(base+"/draft/discard",{draft_version:activeToken})),/draftDiscarded/);
  assert.doesNotMatch(await (await owner(edit+"?section=details&draft=open")).text(),/另一台设备的新草稿/);
});
