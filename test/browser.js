import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, webkit } from "playwright-core";
import axe from "axe-core";
import sharp from "sharp";
import { unzipSync } from "fflate";
import { createApp } from "../src/server.js";
import { openStore } from "../src/store.js";

async function open(t) {
  let port = Number(process.env.BROWSER_TEST_PORT||0);
  if (!port) {
    const probe = createServer().listen(0,"127.0.0.1");
    await once(probe,"listening");
    port = probe.address().port;
    await new Promise((finish)=>probe.close(finish));
  }
  const origin = "http://127.0.0.1:"+port;
  const outbox = new Map();
  const tempDir = await mkdtemp(resolve(tmpdir(),"memora-browser-"));
  const dbPath = resolve(tempDir,"app.sqlite");
  const app = createApp({dbPath,origin,secret:"test-secret",support:"support@example.org",policy:{operator:"演练运营者",backupDays:30},sendCode:(email,code)=>outbox.set(email,code)});
  app.server.listen(port,"127.0.0.1");
  await once(app.server,"listening");
  t.after(async()=>{
    const finished = new Promise((finish)=>app.server.close(finish));
    app.server.closeAllConnections();
    await finished;
    app.close();
    await rm(tempDir,{recursive:true,force:true});
  });
  const useWebkit = process.env.BROWSER_ENGINE==="webkit";
  const browser = useWebkit
    ? await webkit.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true,timeout:10000})
    : await chromium.launch({channel:process.env.BROWSER_CHANNEL||"chrome",headless:true,timeout:10000});
  t.after(()=>browser.close());
  function dropNextPostReply(path) {
    return new Promise(resolve=>{
      function intercept(req,res) {
        if (req.method!=="POST" || req.url!==path) return;
        app.server.off("request",intercept);
        // Send headers but truncate the body after the application commits.
        res.setHeader("Connection","close");
        res.setHeader("Content-Length","4096");
        const end = res.end.bind(res);
        res.end = () => {
          resolve(res.statusCode);
          return end("{");
        };
      }
      app.server.prependListener("request",intercept);
    });
  }
  function readNextPost(path) {
    return new Promise(resolve=>{
      function intercept(req) {
        if (req.method!=="POST" || req.url!==path) return;
        app.server.off("request",intercept);
        const chunks = [];
        req.on("data",chunk=>chunks.push(chunk));
        req.once("end",()=>resolve(new Response(Buffer.concat(chunks),{headers:{"Content-Type":req.headers["content-type"]}}).formData()));
      }
      app.server.prependListener("request",intercept);
    });
  }
  function expireInvite(space,label) {
    const state = openStore(dbPath);
    try { assert.equal(state.run("UPDATE invites SET expires=? WHERE space=? AND label=?",Date.now()-1000,space,label).changes,1); }
    finally { state.close(); }
  }
  return {browser,origin,outbox,dropNextPostReply,readNextPost,expireInvite};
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

async function checkLargeText(page, label) {
  const previous = await page.evaluate(()=>{
    const root = document.documentElement;
    const previous = root.style.fontSize;
    root.style.fontSize = "200%";
    return previous;
  });
  try {
    const {size,overflow} = await page.evaluate(()=>{
      const size = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const overflow = document.documentElement.scrollWidth<=innerWidth+1 ? [] : ["Root overflow",
        ...[...document.querySelectorAll("header *, main *, footer *")].filter(element=>element.getBoundingClientRect().right>innerWidth+1).slice(0,12)
          .map(element=>element.tagName.toLowerCase()+(element.getAttribute("class")?"."+element.getAttribute("class"):""))];
      return {size,overflow};
    });
    assert.ok(size>=32,label+" must actually be tested with enlarged text");
    assert.deepEqual(overflow,[],label+" must reflow at 200% text size");
  } finally { await page.evaluate(previous=>{ document.documentElement.style.fontSize=previous; },previous); }
}

const slowMobile = process.env.MEMORA_SLOW_MOBILE==="1";
const testHeic = process.env.MEMORA_TEST_HEIC==="1";

test("responsive document and complete family-to-visitor workflow", {timeout:slowMobile?120000:65000}, async(t)=>{
  const {browser,origin,outbox,dropNextPostReply,readNextPost,expireInvite} = await open(t);
  const familyContext = await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:"reduce"});
  const family = await familyContext.newPage();
  const friendContext = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
  const friend = await friendContext.newPage();
  const narrow = await browser.newPage({viewport:{width:320,height:700},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
  const browserErrors = [];
  for (const page of [family,friend,narrow]) {
    page.setDefaultTimeout(8000);
    page.setDefaultNavigationTimeout(12000);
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
  await checkLargeText(narrow,"Home");
  assert.ok(await family.locator(".main-print img").evaluate(img=>img.complete && img.naturalWidth>0));
  if (process.env.BROWSER_ENGINE!=="webkit") assert.match(await friend.locator(".main-print img").evaluate(img=>img.currentSrc),/archive-canal-small/);
  await family.screenshot({path:resolve(screenshots,"home-desktop.png"),fullPage:true});
  await friend.screenshot({path:resolve(screenshots,"home-mobile.png"),fullPage:true});
  await narrow.goto(origin+"/privacy");
  await narrow.getByRole("heading",{name:"运营与联系"}).waitFor();
  assert.equal(await narrow.getByRole("link",{name:"support@example.org"}).getAttribute("href"),"mailto:support@example.org");
  await checkLayout(narrow);
  await checkAccessibility(narrow);
  await checkLargeText(narrow,"Privacy");
  await family.bringToFront();
  await family.keyboard.press(process.env.BROWSER_ENGINE==="webkit"&&process.platform==="darwin" ? "Alt+Tab" : "Tab");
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
  assert.equal(new URL(family.url()).pathname,"/login/code");
  await family.getByRole("button",{name:/秒后可重发/}).waitFor();
  assert.equal(await family.getByRole("button",{name:/秒后可重发/}).isEnabled(),false);
  await family.reload();
  await family.getByLabel("六位验证码").waitFor();
  await family.getByLabel("六位验证码").fill(outbox.get(email));
  await family.getByRole("button",{name:"登入念归"}).click();
  await family.getByLabel("想留下的故事").fill("还没想好名字，先留下一段。");
  await family.getByRole("button",{name:"保存私人草稿"}).click();
  await family.getByRole("status").filter({hasText:"私人草稿已保存"}).waitFor();
  await family.goto(origin+"/spaces/new");
  await family.getByRole("link",{name:"继续这份草稿"}).click();
  assert.equal(await family.getByLabel("想留下的故事").inputValue(),"还没想好名字，先留下一段。");
  await family.getByLabel("纪念的人").fill("周静宜");
  await family.getByLabel("生卒年份").fill("1948 – 2023");
  await family.getByLabel("想留下的故事").fill("外婆的窗边总放着一只玻璃瓶。");
  const droppedCreation = dropNextPostReply("/spaces/create");
  await family.getByRole("button",{name:"保存私密空间"}).click();
  await family.getByRole("alert").filter({hasText:"暂时无法确认是否保存成功"}).waitFor();
  assert.equal(await droppedCreation,200);
  assert.equal(await family.getByLabel("想留下的故事").inputValue(),"外婆的窗边总放着一只玻璃瓶。");
  await family.setViewportSize({width:390,height:844});
  await checkLayout(family);
  await checkAccessibility(family);
  await family.screenshot({path:resolve(screenshots,"creation-retry-mobile.png"),fullPage:true});
  const [creationReview] = await Promise.all([family.context().waitForEvent("page"),family.getByRole("link",{name:"在新标签页核对"}).click()]);
  const createdLink = creationReview.getByRole("link",{name:"周静宜",exact:true});
  await createdLink.waitFor();
  const createdPath = await createdLink.getAttribute("href");
  await creationReview.close();
  await family.getByLabel("想留下的故事").fill("这段新写的文字还没保存。");
  await family.getByRole("button",{name:"保存私密空间"}).click();
  await family.getByRole("alert").filter({hasText:"这次改动没有保存"}).waitFor();
  assert.equal(await family.getByLabel("想留下的故事").inputValue(),"这段新写的文字还没保存。");
  await family.getByLabel("想留下的故事").fill("外婆的窗边总放着一只玻璃瓶。");
  await family.getByRole("button",{name:"保存私密空间"}).click();
  await family.getByRole("link",{name:"查看纪念空间",exact:true}).waitFor();
  await family.setViewportSize({width:1440,height:1000});
  await checkLayout(family);
  await checkAccessibility(family);
  const management = family.url().split("?")[0];
  const memorial = await family.getByRole("link",{name:"查看纪念空间"}).getAttribute("href");
  assert.equal(memorial,createdPath);
  await family.screenshot({path:resolve(screenshots,"management-desktop.png"),fullPage:true});
  await family.setViewportSize({width:320,height:760});
  await checkLargeText(family,"Family workspace");
  await checkLayout(family);
  await checkAccessibility(family);
  await family.screenshot({path:resolve(screenshots,"management-mobile.png"),fullPage:true});
  assert.equal(await family.locator(".top nav").evaluate(nav=>nav.getBoundingClientRect().height<54),true);
  await family.setViewportSize({width:1440,height:1000});
  const sections = family.getByRole("navigation",{name:"空间管理",exact:true});
  await sections.getByRole("link",{name:"名字与故事",exact:true}).click();
  await family.getByLabel("想留下的故事").fill("这段先保留为只有我能看到的版本。");
  await family.getByRole("button",{name:"保存私人草稿"}).click();
  await family.getByRole("status").filter({hasText:"私人草稿已保存"}).waitFor();
  await checkAccessibility(family);
  await family.screenshot({path:resolve(screenshots,"private-draft-desktop.png"),fullPage:true});
  await family.goto(management+"?section=details");
  assert.equal(await family.getByLabel("想留下的故事").inputValue(),"外婆的窗边总放着一只玻璃瓶。");
  await family.getByRole("link",{name:"继续这份草稿"}).click();
  await family.getByRole("button",{name:"删除草稿"}).click();
  await family.getByRole("status").filter({hasText:"私人草稿已删除"}).waitFor();
  const secondTab = await family.context().newPage();
  secondTab.setDefaultTimeout(8000);
  secondTab.setDefaultNavigationTimeout(12000);
  await secondTab.goto(management+"?section=details");
  await family.getByLabel("想留下的故事").fill("窗边有一只旧玻璃瓶。");
  await family.getByRole("button",{name:"保存修改"}).click();
  await secondTab.getByLabel("想留下的故事").fill("外婆的窗边总放着一只玻璃瓶。");
  await secondTab.getByRole("button",{name:"保存修改"}).click();
  await secondTab.getByRole("alert").filter({hasText:"你的输入仍在下面"}).waitFor();
  assert.equal(await secondTab.getByLabel("想留下的故事").inputValue(),"外婆的窗边总放着一只玻璃瓶。");
  assert.match(await secondTab.locator(".saved-copy").innerText(),/窗边有一只旧玻璃瓶/);
  await secondTab.getByRole("button",{name:"确认保存为新版本"}).click();
  await secondTab.getByRole("status").filter({hasText:"修改已保存"}).waitFor();
  await secondTab.close();
  await family.getByRole("link",{name:"邀请亲友",exact:true}).click();
  await family.getByRole("heading",{name:"访问与邀请",exact:true}).waitFor();
  await family.getByRole("link",{name:"先预览访客视角"}).click();
  await family.getByRole("complementary",{name:"访客预览"}).waitFor();
  assert.equal(await family.locator("[data-memory-form]").count(),0);
  assert.equal(await family.getByRole("button",{name:"点亮这盏灯"}).count(),0);
  await family.getByRole("link",{name:"返回访问与邀请"}).click();
  await family.getByRole("radio",{name:/^公开/}).check();
  await family.getByRole("button",{name:"保存访问设置"}).click();
  await family.getByRole("heading",{name:"公开纪念空间？"}).waitFor();
  const [scopePreview] = await Promise.all([family.context().waitForEvent("page"),family.getByRole("link",{name:"在新标签页预览访客视角"}).click()]);
  await scopePreview.getByRole("complementary",{name:"访客预览"}).waitFor();
  await scopePreview.close();
  await family.getByRole("link",{name:"先不公开"}).click();
  assert.equal((await friend.goto(origin+memorial)).status(),404);
  await sections.getByRole("link",{name:"相册",exact:true}).click();
  await family.setViewportSize({width:390,height:844});
  const table = testHeic
    ? {name:"table.HEIC",mimeType:"image/heic",buffer:await readFile("test/fixtures/synthetic-family-table.heic")}
    : {name:"table.webp",mimeType:"image/webp",buffer:await readFile("public/assets/archive-table.webp")};
  const picker = family.getByLabel("选择照片");
  await picker.focus();
  const chooser = family.waitForEvent("filechooser");
  await family.keyboard.press("Space");
  const windowFile = {name:"window.webp",mimeType:"image/webp",buffer:await readFile("public/assets/windowsill-small.webp")};
  await (await chooser).setFiles(windowFile);
  await family.getByLabel("第 1 张说明 · 选填").fill("窗边的枝叶");
  const localPreview = family.locator(".selection-print img").first();
  await family.waitForFunction(()=>document.querySelector(".selection-print img")?.naturalWidth>0);
  assert.match(await localPreview.getAttribute("src"),/^blob:/);
  await picker.setInputFiles(Array.from({length:6},(_,i)=>({...windowFile,name:"extra-"+i+".webp"})));
  await family.getByRole("alert").filter({hasText:"这次没有加入，原来的照片和说明未改动"}).waitFor();
  assert.equal(await family.locator("[data-selection-list] li").count(),1);
  await picker.setInputFiles([{name:"camera.HEIC",mimeType:"image/heic",buffer:Buffer.from("unsupported fixture")},table]);
  assert.equal(await family.getByLabel("第 1 张说明 · 选填").inputValue(),"窗边的枝叶");
  await family.getByRole("status").filter({hasText:"已选 3 / 6 张"}).waitFor();
  await family.getByLabel("第 3 张说明 · 选填").fill("家里的饭桌");
  const uploadEndpoint = memorial.replace("/m/","/spaces/")+"/photos/upload";
  const unexpected = [];
  const countUpload = request=>{ if (request.method()==="POST" && request.url()===origin+uploadEndpoint) unexpected.push(request); };
  family.on("request",countUpload);
  await family.getByRole("button",{name:"上传照片"}).click();
  await family.getByRole("alert").filter({hasText:"本批尚未上传"}).waitFor();
  assert.equal(unexpected.length,0);
  family.off("request",countUpload);
  assert.equal(await family.locator(".managed-photos > li").count(),0);
  await checkLayout(family);
  await checkAccessibility(family);
  await family.screenshot({path:resolve(screenshots,"album-retry-mobile.png"),fullPage:true});
  await family.setViewportSize({width:320,height:700});
  await checkLargeText(family,"Queued photo previews");
  await family.setViewportSize({width:390,height:844});
  await family.getByRole("button",{name:"移除第 2 张照片：camera.HEIC"}).click();
  assert.equal(await family.getByLabel("第 1 张说明 · 选填").inputValue(),"窗边的枝叶");
  assert.equal(await family.getByLabel("第 2 张说明 · 选填").inputValue(),"家里的饭桌");
  assert.equal(await family.getByLabel("第 3 张说明 · 选填").count(),0);
  const dropped = dropNextPostReply(uploadEndpoint);
  const firstBody = testHeic ? readNextPost(uploadEndpoint) : null;
  await family.getByRole("button",{name:"上传照片"}).click();
  const uncertainty = family.getByRole("alert").filter({hasText:"暂时无法确认这批照片是否已保存"});
  await uncertainty.waitFor();
  assert.equal(await dropped,201);
  let jpeg;
  if (firstBody) {
    const form = await firstBody;
    const files = form.getAll("photo");
    assert.deepEqual(files.map(file=>[file.name,file.type]),[["window.webp","image/webp"],["table.jpg","image/jpeg"]]);
    jpeg = Buffer.from(await files[1].arrayBuffer());
    const info = await sharp(jpeg).metadata();
    assert.equal(info.format,"jpeg");
    assert.equal(Math.max(info.width,info.height),96);
    assert.equal(info.exif,undefined);
    assert.equal(info.xmp,undefined);
    assert.equal(form.get("caption.1"),"家里的饭桌");
    t.diagnostic("HEIC was decoded in the browser; the upload contained only a JPEG, without EXIF or XMP.");
  }
  assert.equal(await uncertainty.evaluate(message=>message===document.activeElement),true);
  assert.equal(await family.getByLabel("第 2 张说明 · 选填").inputValue(),"家里的饭桌");
  assert.equal(await family.getByLabel("第 2 张说明 · 选填").isEditable(),false);
  assert.equal(await family.getByLabel("选择照片").isVisible(),false);
  assert.equal(await family.getByText("相册是空的。",{exact:false}).isVisible(),false);
  const [review] = await Promise.all([family.context().waitForEvent("page"),family.getByRole("link",{name:"在新标签页核对相册"}).click()]);
  await review.locator(".managed-photos > li").filter({hasText:"家里的饭桌"}).waitFor();
  assert.equal(await review.locator(".managed-photos > li").count(),2);
  await review.close();
  await checkLayout(family);
  await checkAccessibility(family);
  await family.screenshot({path:resolve(screenshots,"album-receipt-retry-mobile.png"),fullPage:true});
  const retryBody = testHeic ? readNextPost(uploadEndpoint) : null;
  await family.getByRole("button",{name:"重试同一批照片"}).click();
  await family.getByRole("status").filter({hasText:"不会重复添加"}).waitFor();
  if (retryBody) assert.deepEqual(Buffer.from(await (await retryBody).getAll("photo")[1].arrayBuffer()),jpeg);
  assert.equal(await family.locator(".managed-photos > li").count(),2);
  const secondPhoto = family.locator(".managed-photos > li").filter({hasText:"家里的饭桌"});
  await secondPhoto.getByRole("button",{name:"上移：家里的饭桌"}).click();
  await family.getByRole("status").filter({hasText:"照片顺序已保存"}).waitFor();
  assert.match(await family.locator(".managed-photos > li").first().textContent(),/家里的饭桌/);
  assert.match(await family.locator(".managed-photos > li").last().textContent(),/封面/);
  await checkLayout(family);
  await checkAccessibility(family);
  await secondPhoto.getByRole("button",{name:"下移：家里的饭桌"}).click();
  await family.getByRole("status").filter({hasText:"照片顺序已保存"}).waitFor();
  await family.setViewportSize({width:1440,height:1000});
  await secondPhoto.getByText("编辑说明",{exact:true}).click();
  await secondPhoto.getByLabel("这张照片的说明").fill("晚饭的时候");
  await secondPhoto.getByRole("button",{name:"保存说明"}).click();
  await family.getByRole("status").filter({hasText:"照片说明已保存"}).waitFor();
  await family.locator(".managed-photos > li").filter({hasText:"晚饭的时候"}).getByRole("link",{name:"移除照片"}).click();
  await family.getByRole("heading",{name:"移除这张照片？"}).waitFor();
  await family.getByRole("link",{name:"保留照片"}).click();
  await family.screenshot({path:resolve(screenshots,"album-management-desktop.png"),fullPage:true});
  await family.setViewportSize({width:390,height:844});
  await checkLayout(family);
  await checkAccessibility(family);
  await family.screenshot({path:resolve(screenshots,"album-management-mobile.png"),fullPage:true});
  await family.setViewportSize({width:1440,height:1000});
  await sections.getByRole("link",{name:"访问与邀请",exact:true}).click();
  await family.setViewportSize({width:390,height:844});
  await family.getByRole("link",{name:"先预览访客视角"}).click();
  const visitorPreview = family.url();
  await checkLayout(family);
  await checkAccessibility(family);
  await family.screenshot({path:resolve(screenshots,"visitor-preview-mobile.png"),fullPage:true});
  await family.getByRole("link",{name:"窗边的枝叶",exact:true}).click();
  await family.getByText("第 1 张 / 共 2 张").waitFor();
  assert.match(family.url(),/\/preview\/album\//);
  await family.getByRole("link",{name:"下一张",exact:true}).click();
  await family.getByText("第 2 张 / 共 2 张").waitFor();
  await family.getByRole("link",{name:"返回相册",exact:true}).click();
  assert.ok(family.url().startsWith(visitorPreview+"#print-"));
  await family.getByRole("link",{name:"返回访问与邀请"}).click();
  await family.setViewportSize({width:1440,height:1000});
  await family.getByLabel("邀请备注 · 仅你可见").fill("亲友群");
  await family.getByLabel("邀请有效期").selectOption("7");
  await family.getByRole("button",{name:"生成邀请链接"}).click();
  const originalInvitation = await family.getByLabel("复制这条邀请链接").inputValue();
  expireInvite(memorial.split("/").at(-1),"亲友群");
  assert.equal((await narrow.goto(originalInvitation)).status(),404);
  await family.goto(management+"?section=sharing");
  await family.getByText("最近到期的邀请",{exact:true}).click();
  await family.getByRole("link",{name:"续发邀请",exact:true}).click();
  await family.getByRole("heading",{name:"续发这条邀请？"}).waitFor();
  await family.setViewportSize({width:320,height:760});
  await checkLargeText(family,"Expired invitation renewal");
  await checkAccessibility(family);
  await family.getByRole("button",{name:"生成新邀请"}).click();
  const invitation = await family.getByLabel("复制这条邀请链接").inputValue();
  assert.notEqual(invitation,originalInvitation);
  assert.equal((await narrow.goto(originalInvitation)).status(),404);
  await family.setViewportSize({width:1440,height:1000});
  await sections.getByRole("link",{name:"空间概览",exact:true}).click();
  await family.getByRole("link",{name:"邀请亲友",exact:true}).click();
  await family.getByRole("button",{name:"再次分享",exact:true}).click();
  assert.equal(await family.getByLabel("复制这条邀请链接").inputValue(),invitation);
  await checkAccessibility(family);
  await family.screenshot({path:resolve(screenshots,"sharing-desktop.png"),fullPage:true});
  const slowStart = Date.now();
  let network;
  if (slowMobile) {
    assert.notEqual(process.env.BROWSER_ENGINE,"webkit","The throttled profile needs Chromium DevTools.");
    network = await friend.context().newCDPSession(friend);
    await network.send("Network.enable");
    await network.send("Network.setCacheDisabled",{cacheDisabled:true});
    await network.send("Network.emulateNetworkConditions",{
      offline:false,latency:380,downloadThroughput:64000,uploadThroughput:24000,connectionType:"cellular3g",
    });
    friend.setDefaultTimeout(22000);
    friend.setDefaultNavigationTimeout(25000);
  }
  const entry = await friend.goto(invitation);
  assert.equal(await entry.headerValue("referrer-policy"),"strict-origin");
  assert.equal(await friend.getByText("周静宜",{exact:true}).count(),0);
  await checkLayout(friend);
  await checkAccessibility(friend);
  await friend.screenshot({path:resolve(screenshots,"invitation-mobile.png"),fullPage:true});
  const submitInvite = friend.waitForRequest(request=>request.url()===invitation && request.method()==="POST");
  await friend.getByRole("button",{name:"打开纪念空间"}).click();
  const inviteHeaders = await (await submitInvite).allHeaders();
  assert.equal(inviteHeaders.origin,origin);
  assert.equal(inviteHeaders.referer,origin+"/");
  await friend.getByRole("heading",{name:"周静宜"}).waitFor();
  await checkLayout(friend);
  await checkAccessibility(friend);
  await narrow.goto(origin+memorial);
  await narrow.getByRole("heading",{name:"现在无法打开纪念空间。"}).waitFor();
  await checkLayout(narrow);
  await narrow.goto(invitation);
  await checkLayout(narrow);
  await checkLargeText(narrow,"Invitation");
  await narrow.getByRole("button",{name:"打开纪念空间"}).click();
  await checkLayout(narrow);
  await checkLargeText(narrow,"Private memorial");
  if (!slowMobile) {
    const chapter = narrow.getByRole("navigation",{name:"纪念空间章节"});
    await chapter.locator('a[aria-current="location"]').getByText("故事").waitFor();
    await narrow.locator("#album").evaluate(section=>section.scrollIntoView());
    await chapter.locator('a[aria-current="location"]').getByText("相册").waitFor();
    assert.equal(new URL(narrow.url()).hash,"");
    await narrow.locator("#remember").evaluate(section=>section.scrollIntoView());
    await chapter.locator('a[aria-current="location"]').getByText("点灯与留言").waitFor();
    await narrow.evaluate(()=>{document.documentElement.style.fontSize = "200%";});
    await chapter.getByRole("link",{name:"相册",exact:true}).click();
    await narrow.waitForFunction(()=>{
      const bar = document.querySelector(".folio-index").getBoundingClientRect();
      const title = document.querySelector("#album h2").getBoundingClientRect();
      return title.top>bar.bottom && title.top<innerHeight;
    });
    await narrow.evaluate(()=>{document.documentElement.style.fontSize = "";});
  }
  await friend.screenshot({path:resolve(screenshots,"memorial-mobile.png"),fullPage:true});
  const firstPhoto = friend.getByRole("link",{name:"窗边的枝叶",exact:true});
  const preview = firstPhoto.locator("img");
  assert.match(await preview.getAttribute("src"),/\?size=preview$/);
  if (network) {
    await preview.scrollIntoViewIfNeeded();
    await friend.waitForFunction(()=>[...document.querySelectorAll('.photo-grid img')].some(img=>img.complete&&img.naturalWidth>0));
  }
  await firstPhoto.click();
  assert.doesNotMatch(await friend.locator(".contact-window img").getAttribute("src"),/\?size=preview/);
  const firstPrint = new URL(friend.url()).pathname.split("/").at(-1);
  await friend.getByText("第 1 张 / 共 2 张",{exact:true}).waitFor();
  assert.equal(await friend.getByRole("link",{name:"上一张",exact:true}).count(),0);
  await checkLayout(friend);
  await checkAccessibility(friend);
  if (slowMobile) await friend.getByRole("link",{name:"下一张",exact:true}).click();
  else {
    await friend.locator('[data-album-turns][data-keyboard-ready="true"]').waitFor();
    await friend.bringToFront();
    await friend.keyboard.press("ArrowRight");
  }
  await friend.getByText("第 2 张 / 共 2 张",{exact:true}).waitFor();
  assert.equal(await friend.getByRole("link",{name:"下一张",exact:true}).count(),0);
  await friend.screenshot({path:resolve(screenshots,"album-reading-mobile.png"),fullPage:true});
  await friend.getByRole("link",{name:"上一张",exact:true}).click();
  if (!slowMobile) {
    const swipe = friend.locator('[data-album-swipe][data-swipe-ready]');
    await swipe.waitFor();
    await friend.getByText("在照片上左右滑动，或用上方按钮翻页。").waitFor();
    await friend.setViewportSize({width:320,height:700});
    await checkLargeText(friend,"Mobile album reader");
    await friend.setViewportSize({width:390,height:844});
    const rejected = friend.url();
    await swipe.evaluate(element=>{
      const send = (type,x,y,pointerId=1,target=element)=>target.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:"touch",pointerId,clientX:x,clientY:y}));
      send("pointerdown",240,390);
      send("pointerup",202,390);
      send("pointerdown",230,390);
      send("pointermove",228,450);
      send("pointerup",120,400);
      send("pointerdown",245,390);
      send("pointerdown",210,440,2);
      send("pointerup",120,391);
      send("pointerup",280,440,2);
      send("pointerdown",innerWidth-12,390);
      send("pointerup",230,390);
    });
    await checkLayout(friend);
    assert.equal(friend.url(),rejected);
    if (process.env.BROWSER_ENGINE!=="webkit") {
      await swipe.scrollIntoViewIfNeeded();
      const input = await friend.context().newCDPSession(friend);
      const rect = await swipe.boundingBox();
      const point = {x:Math.round(rect.x+rect.width*.74),y:Math.round(rect.y+rect.height*.45)};
      await input.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[point]});
      for (const dx of [25,65,115]) await input.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{...point,x:point.x-dx}]});
      await input.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      await input.detach();
    } else {
      await swipe.evaluate(element=>{
        for (const [type,x] of [["pointerdown",245],["pointermove",178],["pointerup",108]]) {
          element.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:"touch",pointerId:3,clientX:x,clientY:360}));
        }
      });
    }
    await friend.getByText("第 2 张 / 共 2 张",{exact:true}).waitFor();
    await friend.getByRole("link",{name:"上一张",exact:true}).click();
  }
  await friend.getByRole("link",{name:"返回相册",exact:true}).click();
  assert.equal(new URL(friend.url()).hash,"#print-"+firstPrint);
  await friend.locator(".folio-index a[aria-current='location']").getByText("相册").waitFor();
  await friend.getByRole("button",{name:"点亮这盏灯"}).click();
  await friend.getByText("今天的灯已经亮了").waitFor();
  await friend.getByRole("link",{name:"写一段回忆",exact:true}).click();
  assert.match(friend.url(),/#write$/);
  await friend.getByLabel("你记得的事").fill("我还记得她温好的茶。");
  const localDraft = friend.getByRole("checkbox",{name:"暂存在此标签页"});
  const storageKeys = page=>page.evaluate(()=>Object.keys(sessionStorage).filter(key=>key.startsWith("memora:tab-memory:")));
  assert.equal(await localDraft.isChecked(),false);
  assert.deepEqual(await storageKeys(friend),[]);
  await localDraft.check();
  await friend.getByRole("status").filter({hasText:"已暂存在此标签页"}).waitFor();
  await localDraft.uncheck();
  assert.deepEqual(await storageKeys(friend),[]);
  assert.equal(await friend.getByLabel("你记得的事").inputValue(),"我还记得她温好的茶。");
  await localDraft.check();
  const independentTab = await friend.context().newPage();
  await independentTab.goto(origin+memorial+"#write");
  assert.equal(await independentTab.getByLabel("你记得的事").inputValue(),"");
  assert.equal(await independentTab.getByRole("checkbox",{name:"暂存在此标签页"}).isChecked(),false);
  await independentTab.close();
  assert.equal(await narrow.getByLabel("你记得的事").inputValue(),"");
  await friend.reload();
  await friend.getByRole("status").filter({hasText:"已找回此标签页暂存的文字"}).waitFor();
  assert.equal(await friend.getByLabel("你记得的事").inputValue(),"我还记得她温好的茶。");
  await checkAccessibility(friend);
  await friend.waitForLoadState("domcontentloaded");
  const droppedMemory = dropNextPostReply(memorial+"/memory");
  await friend.getByRole("button",{name:"提交给家人"}).click();
  await friend.getByRole("alert").filter({hasText:"没有确认这段回忆"}).waitFor();
  assert.equal(await droppedMemory,200);
  assert.equal(await friend.getByLabel("你记得的事").inputValue(),"我还记得她温好的茶。");
  await friend.reload();
  await friend.getByRole("status").filter({hasText:"已找回此标签页暂存的文字"}).waitFor();
  await friend.getByLabel("你记得的事").fill("我想改成这句话。");
  await friend.getByRole("button",{name:"提交给家人"}).click();
  await friend.getByRole("alert").filter({hasText:"这次修改没有保存"}).waitFor();
  assert.equal(await friend.getByLabel("你记得的事").inputValue(),"我想改成这句话。");
  await friend.getByLabel("你记得的事").fill("我还记得她温好的茶。");
  await friend.getByRole("button",{name:"提交给家人"}).click();
  await friend.getByRole("status").filter({hasText:"不会重复保存"}).waitFor();
  assert.deepEqual(await storageKeys(friend),[]);
  if (network) {
    t.diagnostic("390px visitor flow with 380ms latency / 512 kbit/s down / 192 kbit/s up: "+(Date.now()-slowStart)+" ms (includes test assertions and screenshots)");
    await network.send("Network.emulateNetworkConditions",{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await network.detach();
  }
  assert.equal(await friend.locator("#my-memories li").filter({hasText:"我还记得她温好的茶。"}).count(),1);
  await friend.getByText("待家人审核",{exact:true}).waitFor();
  assert.equal(await narrow.getByText("我还记得她温好的茶。",{exact:true}).count(),0);
  await friend.getByLabel("你记得的事").fill("这段我想先留在心里。");
  await friend.getByRole("button",{name:"提交给家人"}).click();
  await friend.locator("#my-memories li").filter({hasText:"这段我想先留在心里。"}).getByRole("link",{name:"撤回这条回忆"}).click();
  await friend.getByRole("button",{name:"确认撤回"}).click();
  await friend.getByRole("status").filter({hasText:"你的这条回忆已撤回"}).waitFor();
  assert.equal(await friend.getByText("这段我想先留在心里。",{exact:true}).count(),0);
  await family.goto(management);
  await sections.getByRole("link",{name:/回忆审核/}).click();
  await family.getByRole("button",{name:"通过并展示"}).click();
  await friend.reload();
  await friend.locator("#remember > .entry-list").getByText("我还记得她温好的茶。").waitFor();
  await family.setViewportSize({width:320,height:760});
  await family.getByRole("link",{name:"已展示的回忆 · 1",exact:true}).click();
  await family.getByRole("navigation",{name:"回忆审核列表"}).locator('a[aria-current="page"]').getByText("已展示的回忆 · 1").waitFor();
  await checkLargeText(family,"Moderation queues");
  await checkAccessibility(family);
  await family.screenshot({path:resolve(screenshots,"moderation-published-mobile.png"),fullPage:true});
  await family.getByRole("link",{name:"移除留言",exact:true}).click();
  await family.getByRole("heading",{name:"移除这段回忆？"}).waitFor();
  await checkAccessibility(family);
  await family.getByRole("link",{name:"保留这段回忆"}).click();
  await family.getByRole("heading",{name:"回忆审核",exact:true}).waitFor();
  assert.equal(new URL(family.url()).searchParams.get("queue"),"published");
  await family.setViewportSize({width:1440,height:1000});
  await friend.getByLabel("你记得的事").fill("这段只交给家人，仍待审核。");
  await friend.getByRole("button",{name:"提交给家人"}).click();
  await friend.locator("#my-memories").getByText("这段只交给家人，仍待审核。").waitFor();
  await friend.getByText("反馈此空间的问题",{exact:true}).click();
  await friend.getByLabel("说明问题").fill("这张照片可能需要重新核对授权。");
  const droppedReport = dropNextPostReply(memorial+"/report");
  await friend.getByRole("button",{name:"提交反馈"}).click();
  await friend.getByRole("alert").filter({hasText:"暂时无法确认反馈是否已保存"}).waitFor();
  assert.equal(await droppedReport,200);
  assert.equal(await friend.getByLabel("说明问题").inputValue(),"这张照片可能需要重新核对授权。");
  await friend.getByRole("button",{name:"提交反馈"}).click();
  await friend.getByRole("status").filter({hasText:"反馈已提交给念归"}).waitFor();
  assert.equal(await friend.getByLabel("说明问题").inputValue(),"");
  assert.equal(await friend.locator("#my-memories").getByText("这张照片可能需要重新核对授权。",{exact:true}).count(),0);
  await localDraft.check();
  await friend.getByLabel("你记得的事").fill("不会送出的本地文字。");
  await sections.getByRole("link",{name:"访问与邀请",exact:true}).click();
  await family.setViewportSize({width:390,height:844});
  await family.getByRole("link",{name:"核对并停止访客访问"}).click();
  await family.getByRole("heading",{name:"停止访客访问？"}).waitFor();
  await checkLayout(family);
  await checkAccessibility(family);
  await family.getByRole("link",{name:"先不停止"}).click();
  await family.getByRole("heading",{name:"访问与邀请",exact:true}).waitFor();
  await family.getByRole("link",{name:"撤销这条邀请"}).click();
  await family.getByRole("heading",{name:"撤销这条邀请？"}).waitFor();
  const historyTab = await friendContext.newPage();
  await historyTab.goto(origin+memorial);
  await historyTab.getByRole("heading",{name:"周静宜",exact:true}).waitFor();
  await historyTab.goto(origin+"/privacy");
  await family.getByRole("button",{name:"确认撤销"}).click();
  await family.getByRole("status").filter({hasText:"邀请已撤销"}).waitFor();
  await historyTab.goBack();
  await historyTab.getByRole("heading",{name:"现在无法打开纪念空间。"}).waitFor();
  await historyTab.close();
  const rechecked = friend.waitForResponse(response=>response.request().isNavigationRequest() && new URL(response.url()).pathname===memorial);
  await friend.evaluate(()=>{
    window.dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true}));
    if (!document.querySelector("#main").hidden || document.title!=="念归") throw new Error("Previous memorial remained visible");
    window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));
  });
  assert.equal((await rechecked).status(),404);
  await friend.getByRole("heading",{name:"现在无法打开纪念空间。"}).waitFor();
  assert.equal(await localDraft.count(),0);
  assert.equal(await friend.getByText("不会送出的本地文字。").count(),0);
  await friend.evaluate(()=>{
    for (const key of Object.keys(sessionStorage).filter(key=>key.startsWith("memora:tab-memory:"))) {
      const draft = JSON.parse(sessionStorage.getItem(key));
      sessionStorage.setItem(key,JSON.stringify({...draft,expires:Date.now()-1000}));
    }
  });
  assert.equal((await friend.goto(invitation)).status(),404);
  await friend.getByRole("heading",{name:"这份邀请现在无法打开。"}).waitFor();
  assert.deepEqual(await storageKeys(friend),[]);
  await checkLayout(friend);
  await checkAccessibility(friend);
  await friend.screenshot({path:resolve(screenshots,"invitation-unavailable-mobile.png"),fullPage:true});
  await family.getByRole("button",{name:"生成邀请链接"}).click();
  const newInvitation = await family.getByLabel("复制这条邀请链接").inputValue();
  await narrow.goto(newInvitation);
  await narrow.getByRole("button",{name:"打开纪念空间"}).click();
  await narrow.getByRole("heading",{name:"周静宜",exact:true}).waitFor();
  await family.getByRole("link",{name:"核对并停止访客访问"}).click();
  await family.screenshot({path:resolve(screenshots,"close-visitor-access-mobile.png"),fullPage:true});
  await family.getByRole("button",{name:"确认停止访客访问"}).click();
  await family.getByRole("status").filter({hasText:"已停止访客访问"}).waitFor();
  assert.equal((await narrow.goto(origin+memorial)).status(),404);
  await family.setViewportSize({width:1440,height:1000});
  await sections.getByRole("link",{name:"家人协管",exact:true}).click();
  const caretaker = "caretaker@example.org";
  await family.getByLabel("家人的邮箱").fill(caretaker);
  await family.getByRole("button",{name:"创建协管邀请"}).click();
  const join = await family.getByLabel("本次协管加入码").inputValue();
  await family.screenshot({path:resolve(screenshots,"team-desktop.png"),fullPage:true});
  const collaborator = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
  collaborator.setDefaultTimeout(8000);
  collaborator.setDefaultNavigationTimeout(12000);
  await collaborator.goto(origin+"/login");
  await collaborator.getByLabel("邮箱地址").fill(caretaker);
  await collaborator.getByRole("button",{name:"发送登录验证码"}).click();
  await collaborator.getByLabel("六位验证码").waitFor();
  await collaborator.getByLabel("六位验证码").fill(outbox.get(caretaker));
  await collaborator.getByRole("button",{name:"登入念归"}).click();
  await collaborator.getByRole("link",{name:"核对协管邀请"}).click();
  await collaborator.getByLabel("协管加入码").fill(join);
  await collaborator.getByRole("button",{name:"核对加入码"}).click();
  await collaborator.getByRole("heading",{name:"协管「周静宜」？"}).waitFor();
  await checkAccessibility(collaborator);
  await collaborator.getByRole("button",{name:"确认协管"}).click();
  await collaborator.getByText("协管 · 相册和回忆",{exact:true}).waitFor();
  await checkLayout(collaborator);
  await checkAccessibility(collaborator);
  await collaborator.screenshot({path:resolve(screenshots,"collaborator-mobile.png"),fullPage:true});
  await family.goto(management+"?section=team");
  await family.getByRole("link",{name:"撤销协管",exact:true}).click();
  await family.getByRole("button",{name:"确认撤销协管"}).click();
  assert.equal((await collaborator.goto(management)).status(),404);
  await sections.getByRole("link",{name:"家庭交接",exact:true}).click();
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
  await friend.getByText("当前范围：私密",{exact:true}).waitFor();
  await friend.getByText(/原负责人的私人草稿不会移交/).waitFor();
  await checkLayout(friend);
  await checkAccessibility(friend);
  await friend.screenshot({path:resolve(screenshots,"handover-mobile.png"),fullPage:true});
  await friend.getByRole("button",{name:"确认接手"}).click();
  await friend.getByRole("status").filter({hasText:"空间已交接给你"}).waitFor();
  await friend.goto(origin+"/spaces");
  await friend.getByRole("link",{name:"账号安全",exact:true}).click();
  await friend.getByRole("heading",{name:"账号安全",exact:true}).waitFor();
  await checkLayout(friend);
  await checkAccessibility(friend);
  await friend.getByRole("link",{name:"回到我的空间"}).click();
  assert.equal((await family.goto(management)).status(),404);
  assert.equal((await friend.goto(origin+memorial)).status(),200);
  await friend.locator("#remember > .entry-list").getByText("我还记得她温好的茶。").waitFor();
  await friend.goto(management+"?section=data");
  const received = friend.waitForEvent("download");
  await friend.getByRole("link",{name:"下载空间备份"}).click();
  const file = await received;
  assert.match(file.suggestedFilename(),/^memora-[A-Za-z\d_-]{16}\.zip$/);
  const zip = unzipSync(new Uint8Array(await readFile(await file.path())));
  const extracted = await mkdtemp(resolve(tmpdir(),"memora-keepsake-"));
  t.after(()=>rm(extracted,{recursive:true,force:true}));
  await mkdir(resolve(extracted,"photos"),{mode:0o700});
  for (const [path,bytes] of Object.entries(zip)) {
    assert.match(path,/^(?:index\.html|memorial\.json|readme\.txt|photos\/[A-Za-z\d_-]{16}\.webp)$/);
    await writeFile(resolve(extracted,path),bytes,{mode:0o600});
  }
  const offline = await browser.newContext({offline:true,javaScriptEnabled:true,viewport:{width:390,height:844}});
  const reader = await offline.newPage();
  const unexpectedRequests = [];
  reader.on("request",request=>{if (/^https?:/.test(request.url())) unexpectedRequests.push(request.url());});
  await reader.goto(pathToFileURL(resolve(extracted,"index.html")).href);
  await reader.getByRole("heading",{name:"周静宜",exact:true}).waitFor();
  await reader.getByRole("navigation",{name:"纪念册目录"}).getByRole("link",{name:"02 相册"}).click();
  const prints = reader.locator("#album img");
  assert.equal(await prints.count(),2);
  assert.ok(await prints.evaluateAll(images=>images.every(image=>image.complete&&image.naturalWidth>0)));
  await reader.getByText("我还记得她温好的茶。",{exact:true}).waitFor();
  await reader.locator(".pending").getByText("这段只交给家人，仍待审核。",{exact:true}).waitFor();
  await checkLayout(reader);
  await checkAccessibility(reader);
  await reader.setViewportSize({width:320,height:700});
  await checkLargeText(reader,"Offline memorial archive");
  await reader.setViewportSize({width:390,height:844});
  await reader.screenshot({path:resolve(screenshots,"offline-archive-mobile.png"),fullPage:true});
  await reader.setViewportSize({width:1280,height:900});
  await reader.screenshot({path:resolve(screenshots,"offline-archive-desktop.png"),fullPage:true});
  await reader.emulateMedia({media:"print"});
  assert.equal(await reader.getByRole("navigation",{name:"纪念册目录"}).isVisible(),false);
  assert.equal(await reader.locator("#album img").first().isVisible(),true);
  assert.deepEqual(unexpectedRequests,[]);
  await offline.close();
  await friend.getByRole("link",{name:"删除这个空间",exact:true}).click();
  await friend.getByRole("heading",{name:"删除「周静宜」？",exact:true}).waitFor();
  await friend.setViewportSize({width:320,height:700});
  await checkLargeText(friend,"Deletion confirmation");
  await friend.getByText(/没有恢复期/).waitFor();
  await friend.getByText("2 张照片",{exact:true}).waitFor();
  await friend.getByText("1 段待审核回忆",{exact:true}).waitFor();
  await friend.getByRole("link",{name:"先不删除"}).click();
  await friend.getByRole("heading",{name:"导出与删除",exact:true}).waitFor();
  await friend.getByRole("link",{name:"删除这个空间",exact:true}).click();
  await checkAccessibility(friend);
  await friend.getByLabel("输入纪念空间名称以确认").fill("周静宜");
  await friend.getByRole("button",{name:"删除空间（不可撤回）"}).click();
  await friend.getByRole("status").filter({hasText:"页面和邀请已立即失效"}).waitFor();
  assert.equal((await friend.goto(origin+memorial)).status(),404);
  assert.deepEqual(browserErrors,[]);
});
