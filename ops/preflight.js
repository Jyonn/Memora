import assert from "node:assert/strict";

const [raw,mode,...other] = process.argv.slice(2);
if (!raw || (mode && mode!=="--pilot") || other.length) throw new Error("Usage: npm run preflight -- https://your-verified-memora-host [--pilot]");
const target = new URL(raw);
if (target.protocol!=="https:" || target.origin!==raw) throw new Error("Use the exact canonical HTTPS origin, with no path.");

async function get(path) {
  const reply = await fetch(new URL(path,target),{redirect:"error",signal:AbortSignal.timeout(8000)});
  assert.match(reply.headers.get("strict-transport-security")||"",/^max-age=[1-9]\d*/,"HTTPS must advertise HSTS");
  return reply;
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
if (mode==="--pilot") {
  assert.match(home.headers.get("x-robots-tag")||"",/^noindex/);
  assert.match(html,/封闭试用 · 空间仅向受邀亲友开放/);
  assert.match(instructions,/^Disallow: \/$/m);
  const sitemap = await get("/sitemap.xml");
  assert.equal(sitemap.status,404);
  await sitemap.text();
} else {
  assert.match(home.headers.get("x-robots-tag")||"",/^index/);
  assert.match(instructions,/^Sitemap:/m);
}
const bundle = html.match(/href="(\/styles\.css\?v=[a-f0-9]{16})"/);
assert.ok(bundle,"Missing a versioned stylesheet");
const css = await get(bundle[1]);
assert.equal(css.status,200);
assert.match(css.headers.get("content-type")||"",/^text\/css/);
await css.arrayBuffer();

const login = await get("/login");
assert.equal(login.status,200);
assert.match(login.headers.get("cache-control")||"",/no-store/);
assert.doesNotMatch(await login.text(),/当前是本地预览|验证码显示在运行服务的终端/);

const privacy = await get("/privacy");
assert.equal(privacy.status,200);
const disclosure = await privacy.text();
assert.ok(/data-service-operator>[^<]+<\/dd>/.test(disclosure),"Missing the public service operator");
assert.ok(/data-support-contact href="mailto:[^"\s]+@[^"\s]+"/.test(disclosure),"Missing an operator contact");
const retention = disclosure.match(/data-backup-retention="([1-9]\d{0,2})"/);
assert.ok(retention && Number(retention[1])<=365,"Missing a disclosed backup retention ceiling");

const unknown = await get("/m/__not_a_space___");
assert.equal(unknown.status,404);
assert.match(unknown.headers.get("x-robots-tag")||"",/noindex/);
assert.match(unknown.headers.get("cache-control")||"",/no-store/);
await unknown.text();
console.log("Read-only HTTPS checks passed:",target.origin);
