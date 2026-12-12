import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const [origin,release,...rest]=process.argv.slice(2);
if (rest.length||!/^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/.test(origin||"")||!(/^[a-f\d]{40}$/.test(release||""))) {
  throw new Error("Usage: node test/cloud-rehearsal.js http://127.0.0.1:PORT FULL_COMMIT");
}
const health=await fetch(origin+"/healthz",{redirect:"error",signal:AbortSignal.timeout(5000)});
assert.equal(health.headers.get("memora-release"),release,"Connect to the expected staged release.");
assert.equal(await health.text(),"ok\n");
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||"chrome",args:["--no-proxy-server"]});
let step="open the isolated rehearsal";
try {
  const mobile={viewport:{width:390,height:844},isMobile:true,hasTouch:true};
  const owner=await browser.newPage(mobile), visitor=await browser.newPage(mobile), second=await browser.newPage(mobile), anonymous=await browser.newPage(mobile);
  for (const page of [owner,visitor,second,anonymous]) page.setDefaultTimeout(10000);
  await owner.goto(origin+"/login?next=create");
  await owner.getByText(/不要使用真实邮箱/).waitFor();
  step="sign in and create a private memorial with a name only";
  await owner.getByLabel("邮箱地址").fill("family@example.org");
  await owner.getByRole("button",{name:"发送登录验证码"}).click();
  const code=(await owner.locator(".synthetic-code code").textContent()).trim();
  assert.match(code,/^\d{6}$/);
  await owner.getByLabel("六位验证码").fill(code);
  await owner.getByRole("button",{name:"登入念归"}).click();
  const name="云端合成纪念", memory="这是隔离验收中的一段合成回忆。";
  await owner.getByLabel("纪念的人").fill(name);
  assert.equal(await owner.getByLabel("想留下的故事").isVisible(),false);
  await owner.getByRole("button",{name:"保存私密空间"}).click();
  await owner.getByRole("region",{name:"没有有效的亲友邀请"}).waitFor();
  const admin=owner.url().split("?")[0];
  const memorial=new URL(await owner.getByRole("link",{name:"查看纪念空间"}).getAttribute("href"),origin).href;
  assert.equal((await anonymous.goto(memorial)).status(),404);
  step="upload the first cover";
  const buffer=await readFile(new URL("../public/assets/zhou-portrait.webp",import.meta.url));
  await owner.getByRole("link",{name:"添加封面照片"}).click();
  await owner.getByLabel("选择照片").setInputFiles({name:"synthetic.webp",mimeType:"image/webp",buffer});
  await owner.getByRole("button",{name:"上传照片",exact:true}).click();
  await owner.locator(".managed-photos img").waitFor();
  await owner.goto(admin);
  assert.ok(await owner.locator(".workspace-print img").evaluate(async image=>{await image.decode();return image.naturalWidth>0;}));
  step="share the private invitation with two independent browsers";
  await owner.getByRole("link",{name:"邀请亲友",exact:true}).click();
  await owner.getByLabel("邀请备注").fill("云端合成邀请");
  assert.equal(await owner.getByLabel("邀请有效期").inputValue(),"7");
  await owner.getByRole("button",{name:"生成邀请链接"}).click();
  const invite=await owner.getByLabel("复制这条邀请链接").inputValue();
  assert.equal(new URL(invite).origin,origin);
  for (const person of [visitor,second]) {
    await person.goto(invite);
    assert.equal(await person.getByText(name,{exact:true}).count(),0);
    await person.getByRole("button",{name:"打开纪念空间"}).click();
    await person.getByRole("heading",{name,exact:true}).waitFor();
  }
  const cover=await visitor.locator(".memorial-print img").evaluate(async img=>{
    await img.decode();
    return {url:img.currentSrc,width:img.naturalWidth,fit:getComputedStyle(img).objectFit};
  });
  assert.ok(cover.width>0);
  assert.equal(cover.fit,"contain");
  assert.equal((await anonymous.request.get(cover.url)).status(),404);
  step="light a lamp without signing in";
  await visitor.getByRole("button",{name:"点亮这盏灯"}).click();
  await visitor.getByRole("heading",{name:"今天的灯已经亮了"}).waitFor();
  step="check that a pending memory is not visible to another visitor";
  await visitor.getByLabel("你记得的事").fill(memory);
  await visitor.getByRole("button",{name:"提交给家人"}).click();
  await visitor.getByRole("status").filter({hasText:"回忆已交给家人"}).waitFor();
  await second.reload();
  assert.equal(await second.getByText(memory,{exact:true}).count(),0);
  step="approve the memory and check visibility";
  await owner.goto(admin+"?section=moderation");
  await owner.getByRole("link",{name:"核对后展示"}).click();
  await owner.getByRole("button",{name:"确认通过并展示"}).click();
  await owner.getByRole("status").filter({hasText:"这条留言现在会展示在空间里"}).waitFor();
  await second.reload();
  await second.getByText(memory,{exact:true}).waitFor();
  step="revoke the original link and both visitor grants";
  await owner.goto(admin+"?section=sharing");
  await owner.getByRole("link",{name:"撤销这条邀请"}).click();
  await owner.getByRole("button",{name:"确认撤销"}).click();
  await owner.getByRole("status").filter({hasText:"邀请已撤销"}).waitFor();
  assert.equal((await visitor.request.get(cover.url)).status(),404);
  assert.equal((await visitor.reload()).status(),404);
  assert.equal((await second.goto(invite)).status(),404);
  console.log("Cloud rehearsal passed: login, name-only creation, cover, invite, light, memory approval and revocation.");
} catch {
  // Browser errors may include a private invitation URL or a synthetic login challenge.
  console.error("Cloud rehearsal failed at step: "+step);
  process.exitCode=1;
} finally {await browser.close();}
