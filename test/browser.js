import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright-core";
import axe from "axe-core";
import { createApp } from "../src/server.js";

async function open(t) {
  const probe = createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const port = probe.address().port;
  await new Promise((finish)=>probe.close(finish));
  const origin = "http://127.0.0.1:"+port;
  const outbox = new Map();
  const app = createApp({origin,secret:"test-secret",sendCode:(email,code)=>outbox.set(email,code)});
  app.server.listen(port,"127.0.0.1");
  await once(app.server,"listening");
  t.after(async()=>{ await new Promise((finish)=>app.server.close(finish)); app.close(); });
  const useWebkit = process.env.BROWSER_ENGINE==="webkit";
  const browser = useWebkit
    ? await webkit.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true,timeout:10000})
    : await chromium.launch({channel:process.env.BROWSER_CHANNEL||"chrome",headless:true,timeout:10000});
  t.after(()=>browser.close());
  return {browser,origin,outbox};
}

async function checkLayout(page) {
  const issues = await page.evaluate(()=>{
    const failures = [];
    if (document.documentElement.scrollWidth>innerWidth+1) failures.push("Horizontal overflow");
    if (document.querySelectorAll("h1").length!==1) failures.push("Expected a single h1");
    if (document.documentElement.lang!=="zh-CN") failures.push("Missing language");
    for (const input of document.querySelectorAll("input:not([type=hidden]), textarea")) {
      if (!input.labels?.length) failures.push("Missing field label: "+input.name);
    }
    for (const img of document.images) if (img.getAttribute("alt")===null) failures.push("Missing alt text");
    return failures;
  });
  assert.deepEqual(issues,[]);
}

async function checkAccessibility(page) {
  await page.evaluate(axe.source);
  const {violations} = await page.evaluate(() => window.axe.run({runOnly:["wcag2a","wcag2aa","wcag21a","wcag21aa"]}));
  assert.deepEqual(violations.map(({id,nodes})=>({id,targets:nodes.map(node=>node.target)})),[]);
}

test("responsive document and complete family-to-visitor workflow", {timeout:65000}, async(t)=>{
  const {browser,origin,outbox} = await open(t);
  const family = await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:"reduce"});
  const friend = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
  const narrow = await browser.newPage({viewport:{width:320,height:700},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
  const browserErrors = [];
  for (const page of [family,friend,narrow]) {
    page.setDefaultTimeout(8000);
    page.on("pageerror",error=>browserErrors.push(error.message));
    page.on("response",response=>{ if(response.status()>=500) browserErrors.push(response.status()+" "+response.url()); });
  }
  const screenshots = resolve(process.env.SCREENSHOT_DIR||"test-results");
  await mkdir(screenshots,{recursive:true});
  await family.goto(origin);
  await friend.goto(origin);
  await narrow.goto(origin);
  await checkLayout(family);
  await checkLayout(friend);
  await checkLayout(narrow);
  await checkAccessibility(friend);
  assert.ok(await family.locator(".main-print img").evaluate(img=>img.complete && img.naturalWidth>0));
  if (process.env.BROWSER_ENGINE!=="webkit") assert.match(await friend.locator(".main-print img").evaluate(img=>img.currentSrc),/archive-canal-small/);
  await family.screenshot({path:resolve(screenshots,"home-desktop.png"),fullPage:true});
  await friend.screenshot({path:resolve(screenshots,"home-mobile.png"),fullPage:true});
  await family.keyboard.press("Tab");
  assert.equal(await family.locator(":focus").textContent(),"跳到主要内容");
  await family.keyboard.press("Enter");
  assert.equal(await family.locator(":focus").getAttribute("id"),"main");
  await family.goto(origin+"/example");
  await checkLayout(family);
  await checkAccessibility(family);
  await family.screenshot({path:resolve(screenshots,"memorial-desktop.png"),fullPage:true});
  await family.goto(origin);
  await family.getByRole("link",{ name:"创建纪念空间", exact:true }).click();
  await checkLayout(family);
  await checkAccessibility(family);
  await family.screenshot({path:resolve(screenshots,"login-desktop.png"),fullPage:true});
  const email = "family@example.org";
  await family.getByLabel("邮箱地址").fill(email);
  await family.getByRole("button",{name:"发送登录验证码"}).click();
  await family.getByLabel("六位验证码").waitFor();
  await family.getByLabel("六位验证码").fill(outbox.get(email));
  await family.getByRole("button",{name:"登入念归"}).click();
  await family.getByLabel("纪念的人").fill("周静宜");
  await family.getByLabel("生卒年份").fill("1948 – 2023");
  await family.getByLabel("想留下的故事").fill("外婆的窗边总放着一只玻璃瓶。");
  await family.getByRole("button",{name:"保存私密空间"}).click();
  await checkLayout(family);
  await checkAccessibility(family);
  const management = family.url().split("?")[0];
  const memorial = await family.getByRole("link",{name:"查看纪念空间"}).getAttribute("href");
  await family.getByRole("radio",{name:/^公开/}).check();
  await family.getByRole("button",{name:"保存访问设置"}).click();
  await family.getByRole("heading",{name:"公开纪念空间？"}).waitFor();
  await family.getByRole("link",{name:"先不公开"}).click();
  assert.equal((await friend.goto(origin+memorial)).status(),404);
  await family.getByLabel("选择照片").setInputFiles("public/assets/windowsill-small.webp");
  await family.getByLabel("照片说明").fill("窗边的枝叶");
  await family.getByRole("button",{name:"上传照片"}).click();
  await family.getByRole("button",{name:"生成邀请链接"}).click();
  const invitation = await family.getByLabel("复制这条邀请链接").inputValue();
  await friend.goto(invitation);
  await checkLayout(friend);
  await checkAccessibility(friend);
  await friend.screenshot({path:resolve(screenshots,"invitation-mobile.png"),fullPage:true});
  await friend.getByRole("button",{name:"打开纪念空间"}).click();
  await friend.getByRole("heading",{name:"周静宜"}).waitFor();
  await checkLayout(friend);
  await checkAccessibility(friend);
  await narrow.goto(invitation);
  await narrow.getByRole("button",{name:"打开纪念空间"}).click();
  await checkLayout(narrow);
  await friend.screenshot({path:resolve(screenshots,"memorial-mobile.png"),fullPage:true});
  await friend.getByRole("link",{name:"窗边的枝叶",exact:true}).click();
  await checkLayout(friend);
  await friend.getByRole("link",{name:"返回相册",exact:true}).click();
  await friend.getByRole("button",{name:"点亮这盏灯"}).click();
  await friend.getByText("今天的灯已经亮了").waitFor();
  await friend.getByRole("link",{name:"写一段回忆",exact:true}).click();
  assert.match(friend.url(),/#write$/);
  await friend.getByLabel("你记得的事").fill("我还记得她温好的茶。");
  await friend.getByRole("button",{name:"提交给家人"}).click();
  await friend.getByRole("status").filter({hasText:"回忆已交给家人"}).waitFor();
  await friend.getByText("待家人审核",{exact:true}).waitFor();
  assert.equal(await narrow.getByText("我还记得她温好的茶。",{exact:true}).count(),0);
  await friend.getByLabel("你记得的事").fill("这段我想先留在心里。");
  await friend.getByRole("button",{name:"提交给家人"}).click();
  await friend.locator("#my-memories li").filter({hasText:"这段我想先留在心里。"}).getByRole("link",{name:"撤回这条回忆"}).click();
  await friend.getByRole("button",{name:"确认撤回"}).click();
  await friend.getByRole("status").filter({hasText:"你的这条回忆已撤回"}).waitFor();
  assert.equal(await friend.getByText("这段我想先留在心里。",{exact:true}).count(),0);
  await family.goto(management);
  await family.getByRole("button",{name:"通过并展示"}).click();
  await friend.reload();
  await friend.locator("#remember > .entry-list").getByText("我还记得她温好的茶。").waitFor();
  await family.getByRole("button",{name:"撤销这条邀请"}).click();
  assert.equal((await friend.goto(origin+memorial)).status(),404);
  await family.getByText("发起交接",{exact:true}).click();
  const successor = "successor@example.org";
  await family.getByLabel("接手人的邮箱").fill(successor);
  await family.getByRole("button",{name:"创建交接请求"}).click();
  const transferCode = await family.getByLabel("本次交接码").inputValue();
  await friend.goto(origin+"/login");
  await friend.getByLabel("邮箱地址").fill(successor);
  await friend.getByRole("button",{name:"发送登录验证码"}).click();
  await friend.getByLabel("六位验证码").waitFor();
  await friend.getByLabel("六位验证码").fill(outbox.get(successor));
  await friend.getByRole("button",{name:"登入念归"}).click();
  await friend.getByRole("link",{name:"核对交接"}).click();
  await friend.getByLabel("交接码").fill(transferCode);
  await friend.getByRole("button",{name:"核对交接码"}).click();
  await friend.getByRole("heading",{name:"接手「周静宜」？"}).waitFor();
  await checkLayout(friend);
  await checkAccessibility(friend);
  await friend.screenshot({path:resolve(screenshots,"handover-mobile.png"),fullPage:true});
  await friend.getByRole("button",{name:"确认接手"}).click();
  await friend.getByRole("status").filter({hasText:"空间已交接给你"}).waitFor();
  assert.equal((await family.goto(management)).status(),404);
  assert.equal((await friend.goto(origin+memorial)).status(),200);
  await friend.locator("#remember > .entry-list").getByText("我还记得她温好的茶。").waitFor();
  assert.deepEqual(browserErrors,[]);
});
