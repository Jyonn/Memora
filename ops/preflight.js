import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const [raw,...flags] = process.argv.slice(2);
if (!raw || flags.some(flag=>!["--pilot","--invite-stdin","--public-page-stdin"].includes(flag)) || new Set(flags).size!==flags.length) throw new Error("Usage: npm run preflight -- https://your-verified-memora-host [--pilot] [--invite-stdin | --public-page-stdin]");
const target = new URL(raw);
if (target.protocol!=="https:" || target.origin!==raw) throw new Error("Use the exact canonical HTTPS origin, with no path.");
const pilot = flags.includes("--pilot");
const inviteProbe = flags.includes("--invite-stdin");
const publicProbe = flags.includes("--public-page-stdin");
if ((inviteProbe && publicProbe) || (pilot && publicProbe)) throw new Error("Choose one compatible, disposable preview probe.");
let suppliedPath;
if (inviteProbe || publicProbe) {
  let input = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length>2048) throw new Error("Standard input is longer than a disposable preview URL.");
  }
  const supplied = input.trim();
  const prefix = target.origin+(inviteProbe?"/i/":"/m/");
  const id = inviteProbe ? /^[A-Za-z\d_-]{32}$/ : /^[A-Za-z\d_-]{16}$/;
  if (!supplied.startsWith(prefix) || !id.test(supplied.slice(prefix.length))) {
    throw new Error("Pass one disposable link for the specified origin on standard input, with no query or fragment.");
  }
  suppliedPath = supplied.slice(target.origin.length);
}

async function get(path) {
  const reply = await fetch(new URL(path,target),{redirect:"error",signal:AbortSignal.timeout(8000)});
  assert.match(reply.headers.get("strict-transport-security")||"",/^max-age=[1-9]\d*/,"HTTPS must advertise HSTS");
  return reply;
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
assert.ok(retention && Number(retention[1])<=365,"Missing a disclosed backup retention ceiling");

for (const path of ["/m/__not_a_space___","/i/________________________________","/spaces/__not_a_space___/preview"]) {
  const unknown = await get(path);
  assert.equal(unknown.status,404);
  notIndexed(unknown);
  notCached(unknown);
  noCookie(unknown);
  await unknown.text();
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
    throw new Error("The disposable invitation did not pass anonymous preview checks. No invitation address or response content was logged.");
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
console.log("Read-only HTTPS checks passed:",target.origin,inviteProbe?"(disposable invitation preview checked)":
  publicProbe?"(disposable public share checked)":"(no share link checked)");
