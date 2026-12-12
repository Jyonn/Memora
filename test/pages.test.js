import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { appHost, buildPages } from "../ops/build-pages.js";

test("Pages builds only public files and routes dynamic operations to the separate app origin",async t=>{
  const parent=await mkdtemp(join(tmpdir(),"memora-pages-")), output=join(parent,"site");
  t.after(()=>rm(parent,{recursive:true,force:true}));
  await buildPages(output);
  const entries=(await readdir(output,{recursive:true,withFileTypes:true})).filter(e=>e.isFile());
  const files=entries.map(e=>join(e.parentPath,e.name).slice(output.length+1));
  assert.deepEqual(files.filter(name=>name.endsWith(".html")).sort(),[
    "404.html","example/album/canal/index.html","example/album/index.html","example/album/table/index.html",
    "example/album/window/index.html","example/index.html","index.html",
  ]);
  assert.ok(files.every(name=>/^(?:assets\/[a-z-]+\.(?:svg|webp)|example\/(?:album\/(?:canal\/|table\/|window\/)?)?index\.html|index\.html|404\.html|\.nojekyll|robots\.txt|styles\.css|app\.js)$/.test(name)));
  for (const file of files.filter(name=>name.endsWith(".html"))) {
    const markup=await readFile(join(output,file),"utf8");
    assert.doesNotMatch(markup,/<form\b|data-history-recheck|href="\/(?:login|spaces|privacy)|(?:href|src)="\/(?:m|i)\//);
    for (const [,route] of markup.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
      const target=join(output,route,route.endsWith("/")?"index.html":"");
      assert.ok((await stat(target)).isFile(),route);
    }
  }
  const home=await readFile(join(output,"index.html"),"utf8");
  assert.match(home,/给想念/);
  assert.ok(home.includes('href="'+appHost+'/login?next=create"'));
  assert.ok(home.includes('href="/example/#story"'));
  assert.ok(home.includes('href="'+appHost+'/privacy"'));
  const example=await readFile(join(output,"example/index.html"),"utf8");
  assert.match(example,/虚构纪念示例/);
  assert.match(example,/name="robots" content="noindex, nofollow"/);
  await assert.rejects(buildPages(output),{code:"EEXIST"});
});

test("interactive Pages entry is opt-in and trusts only the selected app origin",async t=>{
  const parent=await mkdtemp(join(tmpdir(),"memora-pages-start-")), output=join(parent,"site");
  t.after(()=>rm(parent,{recursive:true,force:true}));
  await buildPages(output,{enableStart:true});
  const home=await readFile(join(output,"index.html"),"utf8");
  assert.match(home,/href="\/start\/\?next=create"/);
  assert.match(home,/href="\/spaces\/"/);
  const start=await readFile(join(output,"start/index.html"),"utf8");
  assert.ok(start.includes("connect-src "+appHost+"; form-action 'none'"));
  assert.ok(start.includes('href="'+appHost+'/login"'));
  assert.match(start,/autocomplete="one-time-code"/);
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
  assert.doesNotMatch(sharing,/\/i\/[A-Za-z\d_-]{32}|invite_ticket/);
  const invitation=await readFile(join(output,"invite/index.html"),"utf8");
  assert.match(invitation,/data-pages-invite/);
  assert.match(invitation,/<meta name="referrer" content="no-referrer">/);
  assert.match(invitation,/name="robots" content="noindex, nofollow"/);
  assert.doesNotMatch(invitation,/\/i\/[A-Za-z\d_-]{32}|href="\/m\//);
  const reading=await readFile(join(output,"remember/index.html"),"utf8");
  assert.match(reading,/<div data-reading-content hidden><\/div>/);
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
