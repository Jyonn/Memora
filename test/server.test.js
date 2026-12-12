import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../src/server.js";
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

  const invitation = await owner(base+"/invites",{});
  responseCode(invitation,201);
  const inviteHtml = await invitation.text();
  const invite = inviteHtml.match(/value="https:\/\/memora\.example\.org(\/i\/[^"]+)"/)[1];
  const revoke = inviteHtml.match(/action="([^"]+\/revoke)"/)[1];
  const preview = await guest(invite);
  assert.ok(!(await preview.text()).includes("周静宜"));
  assert.equal(preview.headers.get("referrer-policy"),"same-origin");
  responseCode(await guest(path),404);
  assert.equal(location(await guest(invite,{})),path);
  const privatePage = await guest(path);
  assert.match(privatePage.headers.get("x-robots-tag"),/noindex/);
  assert.equal(privatePage.headers.get("cache-control"),"no-store");
  responseCode(await guest(photo),200);
  responseCode(await guest(path+"/light",{}),303);
  responseCode(await guest(path+"/light",{}),303);
  assert.match(await (await guest(path)).text(),/今天的灯已经亮了/);
  responseCode(await guest(path+"/memory",{author:"小满",memory:"春日还是会想你。"}),303);
  assert.ok(!(await (await guest(path)).text()).includes("春日还是会想你。"));
  const admin = await (await owner(edit)).text();
  const approve = admin.match(/action="([^"]+\/approve)"/)[1];
  responseCode(await guest(approve,{}),404);
  responseCode(await owner(approve,{}),303);
  assert.match(await (await guest(path)).text(),/春日还是会想你。/);
  responseCode(await owner(revoke,{}),303);
  responseCode(await guest(invite,{}),404);
  responseCode(await guest(path),404);
  responseCode(await guest(photo),404);

  responseCode(await owner(base+"/visibility",{visibility:"public"}),303);
  const publicRead = await outsider(path);
  responseCode(publicRead,200);
  assert.match(publicRead.headers.get("x-robots-tag"),/^index/);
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
