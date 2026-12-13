import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { appHost, buildPages } from "../ops/build-pages.js";

test("the default Pages build is a complete holding site with no personal data entry links",async t=>{
  const parent=await mkdtemp(join(tmpdir(),"memora-pages-")), output=join(parent,"site");
  t.after(()=>rm(parent,{recursive:true,force:true}));
  await buildPages(output);
  const entries=(await readdir(output,{recursive:true,withFileTypes:true})).filter(e=>e.isFile());
  const files=entries.map(e=>join(e.parentPath,e.name).slice(output.length+1));
  assert.deepEqual(files.filter(name=>name.endsWith(".html")).sort(),[
    "404.html","example/album/canal/index.html","example/album/index.html","example/album/table/index.html",
    "example/album/window/index.html","example/index.html","index.html","privacy/index.html",
  ]);
  assert.ok(files.every(name=>/^(?:assets\/[a-z-]+\.(?:svg|webp)|example\/(?:album\/(?:canal\/|table\/|window\/)?)?index\.html|privacy\/index\.html|index\.html|404\.html|\.nojekyll|robots\.txt|styles\.css|app\.js)$/.test(name)));
  for (const file of files.filter(name=>name.endsWith(".html"))) {
    const markup=await readFile(join(output,file),"utf8");
    assert.doesNotMatch(markup,/<form\b|data-history-recheck|href="\/(?:login|start|spaces|story|sharing|invite|remember|device-cleared)\b|(?:href|src)="\/(?:m|i)\//);
    assert.ok(!markup.includes(appHost));
    for (const [,route] of markup.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
      const target=join(output,route,route.endsWith("/")?"index.html":"");
      assert.ok((await stat(target)).isFile(),route);
    }
  }
  const home=await readFile(join(output,"index.html"),"utf8");
  assert.match(home,/给想念/);
  assert.match(home,/念归正在准备开放/);
  assert.match(home,/暂不接收真实姓名、照片或回忆/);
  assert.doesNotMatch(home,/收到亲友邀请|创建纪念空间|data-pages-start/);
  assert.ok(home.includes('href="/example/#story"'));
  assert.ok(home.includes('href="/privacy/"'));
  assert.match(await readFile(join(output,"privacy/index.html"),"utf8"),/没有收集家人资料的表单/);
  const example=await readFile(join(output,"example/index.html"),"utf8");
  assert.match(example,/虚构纪念示例/);
  assert.match(example,/edition-example/);
  assert.match(example,/zhou-portrait-small\.webp/);
  assert.match(example,/name="robots" content="noindex, nofollow"/);
  await assert.rejects(buildPages(output),{code:"EEXIST"});
  await assert.rejects(buildPages(output,{holding:true,enableStart:true}),/cannot serve interactive routes/);
});

test("interactive Pages entry is opt-in and trusts only the selected app origin",async t=>{
  const parent=await mkdtemp(join(tmpdir(),"memora-pages-start-")), output=join(parent,"site");
  t.after(()=>rm(parent,{recursive:true,force:true}));
  await buildPages(output,{enableStart:true});
  const home=await readFile(join(output,"index.html"),"utf8");
  assert.match(home,/href="\/start\/\?next=create"/);
  assert.doesNotMatch(home,/念归正在准备开放/);
  assert.match(home,/href="\/spaces\/"/);
  assert.match(home,/看看虚构示例/);
  assert.match(home,/href="\/example\/yearbook\/"/);
  const book=await readFile(join(output,"example/yearbook/index.html"),"utf8");
  assert.match(book,/虚构年册示例/);
  assert.match(book,/data-yearbook/);
  assert.doesNotMatch(book,/\/spaces\/[^/]+\/yearbook/);
  assert.ok((await stat(join(output,"assets/winter-lake.webp"))).isFile());
  assert.match(home,/从原消息打开邀请链接，无需注册。/);
  assert.doesNotMatch(home,/\/invite\/#|<form\b/);
  const start=await readFile(join(output,"start/index.html"),"utf8");
  assert.ok(start.includes("connect-src "+appHost+"; form-action 'none'"));
  assert.ok(home.includes('data-entry-api="'+appHost+'"'));
  assert.match(home,/data-enter="create"/);
  assert.match(home,/data-enter="spaces"/);
  assert.doesNotMatch(start,/one-time-code|data-step="email"|data-start-fallback/);
  assert.match(start,/hidden data-start-frienden/);
  assert.ok(start.includes('href="'+appHost+'/auth/frienden/web"'));
  assert.doesNotMatch(start,/code_challenge|client_id=/);
  assert.doesNotMatch(start,/SESSION_COOKIE|MAIL_API_KEY|creation_ticket|value="[^"]+@/);
  const dashboard=await readFile(join(output,"spaces/index.html"),"utf8");
  assert.match(dashboard,/name="robots" content="noindex, nofollow"/);
  assert.match(dashboard,/data-pages-directory/);
  assert.doesNotMatch(dashboard,/空间的真实内容|data-space-title/);
  const story=await readFile(join(output,"story/index.html"),"utf8");
  assert.match(story,/data-pages-story/);
  assert.match(story,/name="robots" content="noindex, nofollow"/);
  assert.match(story,/form method="post" class="stack" hidden/);
  assert.doesNotMatch(story,/story_scope|revision=|draft_version/);
  const sharing=await readFile(join(output,"sharing/index.html"),"utf8");
  assert.match(sharing,/data-pages-sharing/);
  assert.match(sharing,/target="_blank" rel="noopener noreferrer" data-sharing-preview/);
  assert.doesNotMatch(sharing,/\/i\/[A-Za-z\d_-]{32}|invite_ticket/);
  const invitation=await readFile(join(output,"invite/index.html"),"utf8");
  assert.match(invitation,/data-pages-invite/);
  assert.match(invitation,/invitation-cover/);
  assert.doesNotMatch(invitation,/zhou-portrait|<img\b/);
  assert.match(invitation,/<meta name="referrer" content="no-referrer">/);
  assert.match(invitation,/name="robots" content="noindex, nofollow"/);
  assert.doesNotMatch(invitation,/\/i\/[A-Za-z\d_-]{32}|href="\/m\//);
  const reading=await readFile(join(output,"remember/index.html"),"utf8");
  assert.match(reading,/<div data-reading-content hidden><\/div>/);
  assert.match(reading,/hidden data-reading-portrait/);
  assert.doesNotMatch(reading,/zhou-portrait\.webp/);
  assert.match(reading,/name="robots" content="noindex, nofollow"/);
  assert.ok(reading.includes("img-src 'self' blob:; connect-src "+appHost));
  assert.ok(!invitation.includes("blob:"));
  assert.match(await readFile(join(output,"robots.txt"),"utf8"),/Disallow: \/remember\//);
  const relay=await readFile(join(output,"device-cleared/index.html"),"utf8");
  assert.ok(relay.includes('data-clear-api="'+appHost+'"'));
  assert.match(relay,/name="robots" content="noindex, nofollow"/);
  assert.match(relay,/src="\/pages-device\.js\?v=[a-f\d]{16}"/);
  assert.doesNotMatch(relay,/data-reading-content|\/remember\/#|<form\b/);
});
