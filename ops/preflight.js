import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const [raw,...args] = process.argv.slice(2);
const pagesOptions = args.filter(flag=>flag.startsWith("--pages-origin="));
const flags = args.filter(flag=>!flag.startsWith("--pages-origin="));
if (!raw || flags.some(flag=>!["--pilot","--invite-stdin","--public-page-stdin","--invite-revocation-stdin"].includes(flag)) || new Set(flags).size!==flags.length) {
  throw new Error("Usage: npm run preflight -- https://your-verified-memora-host [--pilot] [--invite-stdin | --public-page-stdin | --invite-revocation-stdin [--pages-origin=https://memora.jyonn.space]]");
}
let target;
try { target = new URL(raw); }
catch { throw new Error("Use the exact canonical HTTPS origin, with no path."); }
if (target.protocol!=="https:" || target.origin!==raw) throw new Error("Use the exact canonical HTTPS origin, with no path.");
const pilot = flags.includes("--pilot");
const revokeProbe = flags.includes("--invite-revocation-stdin");
const inviteProbe = flags.includes("--invite-stdin") || revokeProbe;
const publicProbe = flags.includes("--public-page-stdin");
if ((inviteProbe && publicProbe) || (pilot && publicProbe) || (revokeProbe && flags.includes("--invite-stdin"))) {
  throw new Error("Choose one compatible, disposable share check.");
}
let pages;
if (pagesOptions.length) {
  const value=pagesOptions[0].slice("--pages-origin=".length);
  if (!revokeProbe || pagesOptions.length!==1) throw new Error("Use one --pages-origin with --invite-revocation-stdin.");
  try { pages=new URL(value); } catch { throw new Error("Use a canonical HTTPS Pages origin."); }
  const official=target.origin==="https://api.memora.jyonn.space"&&pages.origin==="https://memora.jyonn.space";
  const local=target.hostname==="127.0.0.1"&&pages.hostname==="127.0.0.1";
  if (value!==pages.origin || pages.protocol!=="https:" || pages.origin===target.origin || !(official||local)) {
    throw new Error("Use the dedicated Memora Pages/API pair or two isolated HTTPS loopback origins.");
  }
}
// Stream two bounded lines without echoing credentials or waiting for the terminal to send EOF.
async function* inputLines() {
  process.stdin.setEncoding("utf8");
  let buffer = "";
  for await (const chunk of process.stdin) {
    buffer += chunk;
    if (buffer.length>4096) throw new Error("Input is longer than the disposable check accepts.");
    let newline;
    while ((newline=buffer.indexOf("\n"))!==-1) {
      yield buffer.slice(0,newline).trim();
      buffer = buffer.slice(newline+1);
    }
  }
  if (buffer.trim()) yield buffer.trim();
}
let input;
let suppliedPath;
if (inviteProbe || publicProbe) {
  input = inputLines();
  const supplied = (await input.next()).value || "";
  if (!revokeProbe) await input.return();
  const prefix = target.origin+(inviteProbe?"/i/":"/m/");
  const id = inviteProbe ? /^[A-Za-z\d_-]{32}$/ : /^[A-Za-z\d_-]{16}$/;
  if (!supplied.startsWith(prefix) || !id.test(supplied.slice(prefix.length))) {
    throw new Error("Pass one disposable link for the specified origin on standard input, with no query or fragment.");
  }
  suppliedPath = supplied.slice(target.origin.length);
}

async function get(path, options = {}) {
  const url = new URL(path,target);
  assert.equal(url.origin,target.origin,"Checks must stay on the requested origin.");
  const reply = await fetch(url,{redirect:options.method==="POST"?"manual":"error",...options,signal:AbortSignal.timeout(8000)});
  assert.match(reply.headers.get("strict-transport-security")||"",/^max-age=[1-9]\d*/,"HTTPS must advertise HSTS");
  return reply;
}

async function deny(path, cookie) {
  const result=await get(path,cookie?{headers:{cookie}}:{});
  assert.equal(result.status,404);
  notCached(result);
  notIndexed(result);
  noCookie(result);
  const page=await result.text();
  assert.doesNotMatch(page,/data-memory-form|data-light-form|memorial-share-address|念归撤销验收/);
}

function notCached(reply) {
  assert.match(reply.headers.get("cache-control")||"",/(?:^|,\s*)no-store(?:\s*,|$)/i);
}

function notIndexed(reply) {
  assert.match(reply.headers.get("x-robots-tag")||"",/^noindex/);
}

function noCookie(reply) {
  assert.ok(!reply.headers.has("set-cookie"),"An anonymous read must not set a cookie.");
}

async function checkReadingShell() {
  const shell=await fetch(pages.origin+"/remember/",{credentials:"omit",redirect:"error",signal:AbortSignal.timeout(8000)});
  assert.equal(shell.status,200);
  assert.match(shell.headers.get("content-type")||"",/^text\/html/);
  const markup=await shell.text();
  assert.ok(markup.includes('<meta name="robots" content="noindex, nofollow">'));
  assert.ok(markup.includes('<meta name="referrer" content="no-referrer">'));
  assert.ok(markup.includes("img-src 'self' blob:; connect-src "+target.origin+";"));
  assert.ok(markup.includes('<div data-reading-content hidden></div>'));
  const asset=markup.match(/<script src="(\/pages-reading\.js\?v=([a-f0-9]{16}))" defer>/);
  assert.ok(asset);
  const script=await fetch(pages.origin+asset[1],{credentials:"omit",redirect:"error",signal:AbortSignal.timeout(8000)});
  assert.equal(script.status,200);
  assert.match(script.headers.get("content-type")||"",/^(?:text|application)\/javascript\b/);
  assert.equal(createHash("sha256").update(Buffer.from(await script.arrayBuffer())).digest("hex").slice(0,16),asset[2]);
}

async function getReading(path,{cookie,origin=pages.origin,expected}={}) {
  const result=await get(path,{headers:{Origin:origin,...(cookie?{Cookie:cookie}:{})}});
  assert.equal(result.status,expected);
  notCached(result);
  notIndexed(result);
  noCookie(result);
  assert.equal(result.headers.get("access-control-allow-origin"),expected===403?null:pages.origin);
  if (expected!==403) {
    assert.equal(result.headers.get("access-control-allow-credentials"),"true");
    assert.equal(result.headers.get("referrer-policy"),"no-referrer");
    assert.match(result.headers.get("vary")||"",/(?:^|,\s*)Origin(?:\s*,|$)/i);
  }
  return result;
}

try {
  const health = await get("/healthz");
  assert.equal(health.status,200);
  assert.equal((await health.text()).trim(),"ok");

  const home = await get("/");
  assert.equal(home.status,200);
  assert.match(home.headers.get("content-security-policy")||"",/frame-ancestors 'none'/);
  const html = await home.text();
  assert.match(html,/<html lang="zh-CN"/);
  assert.match(html,/<title>[^<]*念归<\/title>/u);
  const robots = await get("/robots.txt");
  assert.equal(robots.status,200);
  const instructions = await robots.text();
  if (pilot) {
    notIndexed(home);
    assert.match(html,/封闭试用 · 空间仅向受邀亲友开放/);
    assert.equal(instructions.trim().replaceAll("\r\n","\n"),"User-agent: *\nDisallow: /");
    const sitemap = await get("/sitemap.xml");
    assert.equal(sitemap.status,404);
    await sitemap.text();
  } else {
    assert.match(home.headers.get("x-robots-tag")||"",/^index/);
    assert.ok(instructions.split(/\r?\n/).includes("Sitemap: "+target.origin+"/sitemap.xml"),"Sitemap must use the configured origin");
    const sitemap = await get("/sitemap.xml");
    assert.equal(sitemap.status,200);
    assert.match(sitemap.headers.get("content-type")||"",/^application\/xml/);
    assert.match(await sitemap.text(),/<(?:urlset|sitemapindex)\s+xmlns=/);
  }
  for (const [ref,type] of [[/href="(\/styles\.css\?v=([a-f0-9]{16}))"/,/^text\/css/],[/src="(\/app\.js\?v=([a-f0-9]{16}))"/,/^text\/javascript/]]) {
    const bundle = html.match(ref);
    assert.ok(bundle,"Missing versioned assets");
    const response = await get(bundle[1]);
    assert.equal(response.status,200);
    assert.match(response.headers.get("content-type")||"",type);
    assert.match(response.headers.get("cache-control")||"",/immutable/);
    const actual = createHash("sha256").update(Buffer.from(await response.arrayBuffer())).digest("hex");
    assert.equal(actual.slice(0,16),bundle[2],"Cached asset differs from the version embedded in the page");
  }

  const login = await get("/login");
  assert.equal(login.status,200);
  notCached(login);
  notIndexed(login);
  noCookie(login);
  assert.doesNotMatch(await login.text(),/当前是本地预览|验证码显示在运行服务的终端/);

  const privacy = await get("/privacy");
  assert.equal(privacy.status,200);
  const disclosure = await privacy.text();
  assert.ok(/data-service-operator>[^<]+<\/dd>/.test(disclosure),"Missing the public service operator");
  assert.ok(/data-support-contact href="mailto:[^"\s]+@[^"\s]+"/.test(disclosure),"Missing an operator contact");
  const retention = disclosure.match(/data-backup-retention="([1-9]\d{0,2})"/);
  const noBackup=disclosure.includes('data-backup-retention="0">念归不提供自动备份。服务器故障可能导致资料永久丢失');
  assert.ok(noBackup || (retention && Number(retention[1])<=365),"Missing backup policy disclosure");

  for (const path of ["/m/__not_a_space___","/i/________________________________","/spaces/__not_a_space___/preview"]) {
    const unknown = await get(path);
    assert.equal(unknown.status,404);
    notIndexed(unknown);
    notCached(unknown);
    noCookie(unknown);
    await unknown.text();
  }
} catch (error) {
  if (revokeProbe) {
    process.stdin.destroy();
    throw new Error("The site did not pass the base HTTPS checks. No supplied invitation or response content was logged.");
  }
  throw error;
}
if (inviteProbe) {
  try {
    const response = await get(suppliedPath);
    assert.equal(response.status,200);
    notIndexed(response);
    notCached(response);
    noCookie(response);
    assert.equal(response.headers.get("referrer-policy"),"strict-origin");
    const page = await response.text();
    assert.ok(page.includes('<meta property="og:title" content="念归 · 亲友邀请">'));
    assert.ok(page.includes('<meta property="og:description" content="一份来自亲友的纪念空间邀请。打开原邀请即可访问，无需注册。">'));
    assert.ok(!/<meta\b[^>]*(?:og:(?:image|url)|twitter:)|(?:href|src)="\/m\//i.test(page));
    assert.ok(page.includes('<form action="'+suppliedPath+'" method="post"'));
  } catch {
    if (revokeProbe) process.stdin.destroy();
    throw new Error("The disposable invitation did not pass anonymous preview checks. No invitation address or response content was logged.");
  }
}
if (revokeProbe) {
  let timer;
  let phase="invitation admission";
  try {
    if (pages) await checkReadingShell();
    const admitted=await get(suppliedPath,{method:"POST",headers:{origin:target.origin},body:new URLSearchParams({check_browser:"yes"})});
    assert.equal(admitted.status,303);
    notCached(admitted);
    notIndexed(admitted);
    assert.equal(admitted.headers.get("referrer-policy"),"no-referrer");
    const receipt=admitted.headers.get("location");
    assert.equal(receipt,suppliedPath+"/continue");
    const cookies=admitted.headers.getSetCookie();
    assert.equal(cookies.length,1);
    const match=cookies[0].match(/^(__Host-memora_visitor=[A-Za-z\d_-]{32}); Path=\/; Max-Age=\d+; HttpOnly; SameSite=Lax; Secure$/);
    assert.ok(match);
    await admitted.text();
    const cookie=match[1];
    const retry=await get(receipt);
    assert.equal(retry.status,200);
    noCookie(retry);
    notCached(retry);
    notIndexed(retry);
    const retryPage=await retry.text();
    assert.ok(retryPage.includes("在此浏览器重试"));
    assert.ok(!/(?:href|src)="\/m\/|<h1>念归撤销验收<\/h1>/.test(retryPage));
    const continued=await get(receipt,{headers:{cookie},redirect:"manual"});
    assert.equal(continued.status,303);
    notCached(continued);
    notIndexed(continued);
    assert.equal(continued.headers.get("referrer-policy"),"no-referrer");
    const path=continued.headers.get("location") || "";
    assert.match(path,/^\/m\/[A-Za-z\d_-]{16}$/);
    await continued.text();
    await deny(path);
    const read=await get(path,{headers:{cookie}});
    assert.equal(read.status,200);
    notCached(read);
    notIndexed(read);
    noCookie(read);
    const page=await read.text();
    assert.ok(page.includes("<h1>念归撤销验收</h1>"),"Use the dedicated synthetic test space.");
    const media=[...page.matchAll(/src="(\/m\/[A-Za-z\d_-]{16}\/photo\/[A-Za-z\d_-]{16}(?:\?size=(?:preview|cover))?)"/g)]
      .map(match=>match[1]).find(candidate=>candidate.startsWith(path+"/photo/"));
    assert.ok(media,"The synthetic fixture needs a photo.");
    const photo=media.split("?")[0];
    const album=path+"/album/"+photo.split("/").at(-1);
    const views = [photo,photo+"?size=preview",album];
    if (media.endsWith("?size=cover")) views.push(media);
    for (const destination of views) {
      await deny(destination);
      const viewed=await get(destination,{headers:{cookie}});
      assert.equal(viewed.status,200);
      notCached(viewed);
      notIndexed(viewed);
      noCookie(viewed);
      assert.match(viewed.headers.get("content-type")||"",destination===album?/^text\/html/:/^image\/webp/);
      await viewed.arrayBuffer();
    }
    const readingPath="/api/v1/memorials/"+path.split("/").at(-1);
    const imageId=photo.split("/").at(-1);
    const readingMedia=readingPath+"/photos/"+imageId;
    const sized=media.endsWith("?size=cover")?[readingMedia+"?size=cover"]:[];
    const records=readingPath+"/my-memories", report=readingPath+"/report", photoReport=report+"/photo/"+imageId;
    const destinations=[readingPath,readingMedia,...sized,records,report,photoReport];
    if (pages) {
      phase="website handoff";
      const opted=await get(receipt+"?reader=web",{headers:{cookie}});
      assert.equal(opted.status,200);
      notCached(opted);
      notIndexed(opted);
      noCookie(opted);
      assert.equal(opted.headers.get("referrer-policy"),"no-referrer");
      const markup=await opted.text();
      assert.ok(markup.includes('data-confirmed-reading href="'+pages.origin+"/remember/#"+path.split("/").at(-1)+'"'));
      assert.ok(!markup.includes(suppliedPath) && !markup.includes("念归撤销验收"));
      const anonymous=await get(receipt+"?reader=web");
      assert.equal(anonymous.status,200);
      assert.ok(!(await anonymous.text()).includes("data-confirmed-reading"));
      for (const route of destinations) {
        const denied=await getReading(route,{expected:404});
        assert.doesNotMatch(await denied.text(),/念归撤销验收/);
      }
      phase="authorized reading";
      const rejected=await getReading(readingPath,{cookie,origin:"null",expected:403});
      await rejected.text();
      const summary=await getReading(readingPath,{cookie,expected:200});
      const data=await summary.json();
      assert.equal(data.visibility,"private");
      assert.equal(data.name,"念归撤销验收");
      assert.ok(data.photos.some(item=>readingMedia.endsWith("/"+item.id)));
      for (const route of [readingMedia,...sized]) {
        const picture=await getReading(route,{cookie,expected:200});
        assert.match(picture.headers.get("content-type")||"",/^image\/webp$/);
        assert.ok((await picture.arrayBuffer()).byteLength>0);
      }
      phase="personal memories and feedback forms";
      const onlyMine=await getReading(records,{cookie,expected:200});
      assert.deepEqual(await onlyMine.json(),{items:[],page:1,pages:1,total:0});
      for (const route of [report,photoReport]) {
        const ready=await getReading(route,{cookie,expected:200});
        const payload=await ready.json();
        assert.deepEqual(Object.keys(payload),["ticket"]);
        assert.match(payload.ticket,/^\d{13}\.[A-Za-z\d_-]{16}\.[a-f\d]{64}$/);
      }
    }
    console.log("Synthetic visitor access verified. Revoke the invitation now, then enter revoked.");
    phase="revocation";
    const expired=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("The operator did not confirm in time.")),10*60*1000);});
    const reply=await Promise.race([input.next(),expired]);
    assert.equal(reply.value,"revoked");
    for (const destination of [suppliedPath,receipt,path,...views]) await deny(destination,cookie);
    if (pages) {
      await deny(receipt+"?reader=web",cookie);
      for (const route of destinations) {
        const denied=await getReading(route,{cookie,expected:404});
        const payload=await denied.json();
        assert.deepEqual(Object.keys(payload),["error"]);
        assert.equal(typeof payload.error,"string");
        assert.doesNotMatch(payload.error,/念归撤销验收/);
      }
    }
  } catch {
    throw new Error("The disposable invitation did not pass admission and revocation checks ("+phase+"). No invitation, page address, cookie, or content was logged.");
  } finally {
    clearTimeout(timer);
    process.stdin.destroy();
  }
}
if (publicProbe) {
  try {
    const address = target.origin+suppliedPath;
    for (const suffix of ["","?memories=1&done=memory"]) {
      const response = await get(suppliedPath+suffix);
      assert.equal(response.status,200);
      assert.match(response.headers.get("x-robots-tag")||"",/^index/);
      notCached(response);
      noCookie(response);
      const head=(await response.text()).split("</head>",1)[0];
      assert.ok(head.includes('<link rel="canonical" href="'+address+'">'));
      assert.ok(head.includes('<meta property="og:url" content="'+address+'">'));
      assert.match(head,/<meta property="og:title" content="[^"]+ · 念归">/);
      assert.ok(head.includes('<meta property="og:description" content="一处公开的纪念空间。来读一段故事，留一盏灯，或写下你的回忆。">'));
      assert.ok(!/<meta\b[^>]*(?:og:image|twitter:)|\/i\/|\?memories=|done=memory/i.test(head));
    }
  } catch {
    throw new Error("The disposable public page did not pass anonymous share checks. No page address or content was logged.");
  }
}
console.log(revokeProbe?"HTTPS share access checks passed:":"Read-only HTTPS checks passed:",target.origin,revokeProbe?
  (pages?"(disposable invitation revoked for the original visitor on both origins)":"(disposable invitation revoked for the original visitor)"):
  inviteProbe?"(disposable invitation preview checked)":
  publicProbe?"(disposable public share checked)":"(no share link checked)");
