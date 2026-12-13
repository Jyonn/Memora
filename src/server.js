import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { pipeline } from "node:stream/promises";
import generateQR from "qrcode-generator";
import { ArchiveChanged, archiveStream } from "./archive.js";
import { reportDelivery } from "./report-delivery.js";
import { example, examplePhotos, exampleMemories, exampleYearbook } from "./example.js";
import { readYearbook } from "./yearbook.js";
import { openStore, cleanDeletedSpaces } from "./store.js";
import { authorizationUrl, friendenCallback, friendenIdentity, FriendenVerificationRequired } from "./frienden.js";
import { DeliveryError, makeMailer } from "./mail.js";
import { checkPhotoTicket, photoLimits, photoProof, photoQueue, photoTicket, preparePhotos } from "./photos.js";
import { privateDatabaseFile, runtimeConfig } from "./runtime.js";
import { currentDraft, saveDraft, discardDraft } from "./story-drafts.js";
import { token, digest, code, codeHash, equals, cookieToken, cookie, cookies, readBody, field, emailField, InputError } from "./security.js";
import * as view from "./views.js";

const dayMs = 24 * 60 * 60 * 1000;
const loginFlowSeconds = 30*60;
const expiredInviteRetention = 30*dayMs;
const purgeInterval = 60 * 1000;
const contentPolicy = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
const publicDir = new URL("../public/", import.meta.url);
const assets = {
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/assets/mark.svg": ["assets/mark.svg", "image/svg+xml"],
  "/assets/winter-lake.webp": ["assets/winter-lake.webp", "image/webp"],
  "/assets/windowsill.webp": ["assets/windowsill.webp", "image/webp"],
  "/assets/windowsill-small.webp": ["assets/windowsill-small.webp", "image/webp"],
  "/assets/archive-canal.webp": ["assets/archive-canal.webp", "image/webp"],
  "/assets/archive-canal-small.webp": ["assets/archive-canal-small.webp", "image/webp"],
  "/assets/zhou-portrait.webp": ["assets/zhou-portrait.webp", "image/webp"],
  "/assets/zhou-portrait-small.webp": ["assets/zhou-portrait-small.webp", "image/webp"],
  "/assets/archive-table.webp": ["assets/archive-table.webp", "image/webp"],
  "/assets/evening-lamp.webp": ["assets/evening-lamp.webp", "image/webp"],
};
const feedback = {
  saved:"修改已保存。", made:"私密空间已创建。",
  revoked:"邀请已撤销，使用过这条邀请的访客也无法再用它进入。",
  visitorsClosed:"已停止访客访问。空间现在是私密的，原有邀请均已失效。",
  access:"访问设置已更新。", deleted:"纪念空间已删除，页面和邀请已立即失效。", photo:"照片已添加。",
  photoReceived:"本批上传已确认，不会重复添加。下方是相册的当前内容。",
  cover:"封面已更新。", removed:"照片已移除。", accepted:"这条留言现在会展示在空间里。",
  caption:"照片说明和画面描述已保存。", photoChanged:"这张照片已被移除，相册已更新。",
  photoMoved:"照片顺序已保存。", photoOrderChanged:"相册顺序已变化。请核对目前顺序后再移动。",
  moderated:"留言已移除。", memory:"回忆已交给家人。审核通过后，亲友就能在这里看到。",
  memoryHidden:"这段回忆已暂停展示。亲友在纪念页上不再看到正文，原作者仍可以撤回。",
  memoryChanged:"这条留言已经处理或撤回，列表已更新。",
  memoryReceived:"这次提交已处理，不会重复保存。你可以在「我的回忆」查看仍保留的内容。",
  withdrawn:"你的这条回忆已撤回。", light:"今天的灯已经亮了。",
  report:"反馈已提交给念归，不会展示在纪念空间。",
  handover:"交接请求已发出。对方确认之前，仍由你管理。",
  cancelled:"交接请求已取消。", declined:"已婉拒交接。原负责人仍管理该空间。",
  taken:"空间已交接给你，原有邀请已失效。需要时可以创建新邀请。",
  linked:"友间登录已绑定。下次可以直接使用友间登录。",
  unlinked:"友间绑定已解除。当前浏览器保持登录，其他浏览器已退出。",
  sessionsEnded:"其他浏览器已退出，当前浏览器仍保持登录。",
  collaboratorAdded:"协管已加入，可以整理相册和审核回忆。",
  collaboratorDeclined:"已婉拒协管邀请。",
  collaboratorRemoved:"协管邀请或权限已撤销。",
  collaboratorLeft:"你已退出这个空间的协管。",
  draftSaved:"私人草稿已保存，纪念空间的正文没有改变。",
  draftDiscarded:"私人草稿已删除。",
  draftChanged:"草稿已更新或不存在，请先查看当前版本。",
};
const choose = (form) => ({
  name:field(form,"name",{max:40,min:1,label:"纪念的人"}),
  years:field(form,"years",{max:30,label:"年份"}),
  story:field(form,"story",{max:5000,label:"故事"}),
});
const bounded = (form, key, max) => String(form.get(key) || "").slice(0,max);
const inviteDays = new Set(["1","7","30"]);
const disclosureProof = (secret,s,session,expires,counts) =>
  creationProof(secret,["publication-review-v3",s.id,s.owner,s.revision,s.scope_revision,session,expires,counts.photos,counts.published,counts.pending,counts.hidden]);
const visitorClosureProof = (secret,s,session,expires,invites) => creationProof(secret,["visitor-closure-v2",s.id,s.scope_revision,session,expires,invites.map(({id,expires})=>[id,expires])]);
const handoverApproval = (secret,request,session,expires) => createHmac("sha256",secret).update(JSON.stringify(["handover-approval-v1",request.id,request.space,request.revision,request.scope_revision,session,expires])).digest("hex");
const collaborationApproval = (secret,request,session,expires) =>
  creationProof(secret,["collaboration-approval-v1",request.id,request.space,request.proof,request.revision,session,expires]);
const deletionApproval = (secret,s,session,expires,counts) => createHmac("sha256",secret).update(JSON.stringify(["delete-space-v1",s.id,s.name,s.revision,s.scope_revision,session,expires,counts])).digest("hex");
const moderationMode = state => state===1?"published":state===-1?"hidden":"pending";
const memoryVisibilityStates = {approve:0,hide:1,restore:-1};
function moderationHref(base,mode,page) {
  return base+"/edit?section=moderation"+(mode!=="pending"?"&queue="+mode:"")+(page>1?"&page="+page:"");
}
function moderationPosition(params) {
  const page = params.get("page") || "", queue = params.get("queue");
  return {mode:queue==="published"||queue==="hidden"?queue:"pending",page:/^[1-9]\d{0,2}$/.test(page)?Number(page):1};
}
const creationProof = (secret,fields) => createHmac("sha256",secret).update(JSON.stringify(fields)).digest("hex");
const photoTextProof = (secret,space,session,photo) =>
  creationProof(secret,["photo-text-v1",space,session,photo.id,photo.caption,photo.description]);
const removalProof = (secret,s,session,kind,expires,item) =>
  creationProof(secret,["remove-item-v1",kind,s.id,s.owner,session,expires,item]);
const storyAudienceProof = (secret,space,session,scope) => creationProof(secret,["story-audience-v1",space,session,scope]);
const inviteCreationProof = (secret,s,session,expires,nonce) =>
  creationProof(secret,["invite-ticket-v1",s.id,s.scope_revision,session,expires,nonce]);
const lightProof = (secret,id,expires,nonce) => creationProof(secret,["light-ticket-v1",id,expires,nonce]);
const workspaceSections = new Set(["overview","details","sharing","photos","moderation","team","handover","data"]);
const collaboratorSections = new Set(["overview","photos","moderation"]);
function sectionFor(action) {
  if (action==="edit" || action.startsWith("draft")) return "details";
  if (action==="visibility" || action==="visitors/close" || action.startsWith("invites")) return "sharing";
  if (action.startsWith("memories/")) return "moderation";
  if (action.startsWith("photos")) return "photos";
  if (action.startsWith("handover")) return "handover";
  if (action.startsWith("team")) return "team";
  return "data";
}

export function createApp({dbPath = ":memory:", origin, webOrigin, webInviteReading = false, secret, sendCode, notifyReport, frienden, friendenOnly=false, development = false, rehearsal = false, rehearsalCode, support = "", policy, trustProxy = false, stage, pilotOrganizers, releaseCommit}) {
  if (friendenOnly && !frienden) throw new Error("Frienden-only login requires a client.");
  if (!secret && !development) throw new Error("APP_SECRET is required.");
  const pilot = stage==="pilot";
  if (rehearsalCode && (!development || !rehearsal || !pilot || dbPath!==":memory:" || !/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(origin) || frienden || trustProxy)) {
    throw new Error("Browser rehearsal codes require an isolated in-memory loopback rehearsal.");
  }
  if (pilot && !(pilotOrganizers instanceof Set && pilotOrganizers.size)) throw new Error("Pilot requires email enrollment.");
  const db = openStore(dbPath);
  const deliveries = notifyReport && !friendenOnly ? reportDelivery(db,notifyReport) : null;
  try {
    db.transaction(()=>{
      const persistedStage = db.get("SELECT stage FROM installation WHERE slot=1").stage;
      if (persistedStage && persistedStage!==stage) throw new Error("This database is bound to another release stage. Use a separate database.");
      if (stage && !persistedStage) {
        if (db.get("SELECT 1 FROM spaces LIMIT 1") || db.get("SELECT 1 FROM accounts LIMIT 1")) {
          throw new Error("Initialize release stage using an empty database, not existing local content.");
        }
        db.run("UPDATE installation SET stage=? WHERE slot=1",stage);
      }
    });
  } catch (err) { db.close(); throw err; }
  const enrolled = address => !pilot || pilotOrganizers.has(address);
  if (!secret) secret = db.get("SELECT id FROM installation WHERE slot=1").id;
  const inviteKey = secret;
  const inviteToken = (id,space) => createHmac("sha256",inviteKey).update("memora:invite:v1:"+space+":"+id).digest().subarray(0,24).toString("base64url");
  const replayable = invite => equals(invite.digest,digest(inviteToken(invite.id,invite.space)));
  const familyCode = (kind,request) => createHmac("sha256",secret)
    .update(JSON.stringify(["family-code-v1",kind,request.id,request.space,request.sender,request.recipient,request.expires]))
    .digest().subarray(0,9).toString("base64url");
  function recoverFamilyCode(kind,request) {
    if (!request || !/^[a-f0-9]{64}$/.test(request.proof)) return "";
    const candidate = familyCode(kind,request);
    return equals(request.proof,digest(candidate)) ? candidate : "";
  }
  const bundles = Object.fromEntries(["/styles.css","/app.js"].map(path=>{
    const bytes = readFileSync(new URL(assets[path][0],publicDir));
    return [path,{bytes,version:digest(bytes).slice(0,16)}];
  }));
  const secure = origin.startsWith("https:");
  const sessionName = secure ? "__Host-memora_session" : "memora_session";
  const visitorName = secure ? "__Host-memora_visitor" : "memora_visitor";
  const lightName = secure ? "__Host-memora_light" : "memora_light";
  const oauthName = secure ? "__Host-memora_frienden" : "memora_frienden";
  const loginFlowName = secure ? "__Host-memora_login" : "memora_login";
  const callbackUrl = origin+friendenCallback;
  let nextCleanup = 0;
  let conversions = 0;
  let activeExports = 0;
  function limit(kind, key, max, period, now) {
    const bucket = digest(kind + ":" + key);
    const row = db.get("SELECT hits,expires FROM limits WHERE bucket=?",bucket);
    if (row && row.expires > now && row.hits >= max) throw new InputError("操作有点频繁，请稍后再试。",429);
    db.run("INSERT INTO limits VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN expires<=? THEN 1 ELSE hits+1 END, expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END",bucket,now+period,now,now);
  }

  const apiRoutes = {"/api/v1/session":["GET","/api/session"],"/api/v1/login/send":["POST","/login/send"],
    "/api/v1/frienden":["POST","/api/frienden"],
    "/api/v1/invites/visit":["POST","/api/invites/visit"],
    "/api/v1/login/verify":["POST","/login/verify"],"/api/v1/logout":["POST","/logout"],
    "/api/v1/spaces/new":["GET","/spaces/new"],"/api/v1/spaces":["POST","/spaces/create"],"/api/v1/spaces/mine":["GET","/spaces"],
    "/api/v1/spaces/new/draft":["GET","/api/new-draft"],"/api/v1/spaces/new/draft/save":["POST","/api/new-draft"],
    "/api/v1/spaces/creation-check":["POST","/api/creation-check"]};
  const server = createServer({requestTimeout:35000,headersTimeout:12000,maxHeaderSize:12000}, async (req,res)=>{
    const now = Date.now();
    const url = new URL(origin + (req.url?.startsWith("/") ? req.url : "/"));
    const api = url.pathname.startsWith("/api/v1/");
    const reading = url.pathname.match(/^\/api\/v1\/memorials\/([A-Za-z\d_-]{16})(?:\/photos\/([A-Za-z\d_-]{16})|\/(light|memory|memories|album|access|my-memories)|\/(my-memories)\/([A-Za-z\d_-]{16})\/withdraw)?$/);
    const reporting = url.pathname.match(/^\/api\/v1\/memorials\/([A-Za-z\d_-]{16})\/report(?:\/photo\/([A-Za-z\d_-]{16}))?(\/send)?$/);
    const editing = url.pathname.match(/^\/api\/v1\/spaces\/([A-Za-z\d_-]{16})\/story(\/save|\/draft(?:\/save)?)?$/);
    const sharing = url.pathname.match(/^\/api\/v1\/spaces\/([A-Za-z\d_-]{16})\/invites(?:\/(create)|\/([A-Za-z\d_-]{16})\/(show|revoke|renew))?$/);
    const route = reporting?[reporting[3]?"POST":"GET","/api/memorial-report"]:sharing?[sharing[2]||sharing[4]?"POST":"GET","/api/space-invites"]:editing?[editing[2]?.endsWith("/save")?"POST":"GET","/api/space-story"]:
      reading?[["light","memory"].includes(reading[3])||reading[5]?"POST":"GET","/api/memorial-reading"]:Object.hasOwn(apiRoutes,url.pathname)?apiRoutes[url.pathname]:null;
    const path = route?.[1] || url.pathname;
    const method = req.method;
    const current = cookies(req.headers.cookie);
    const session = cookieToken(current[sessionName]);
    const visitor = cookieToken(current[visitorName]);
    const browser = visitor ? digest(visitor) : "";
    const lightBrowser = cookieToken(current[lightName]) || visitor;
    const peer = req.socket.remoteAddress || "";
    const client = trustProxy ? String(req.headers["x-real-ip"] || peer) : peer;
    let email = "";
    let form = new URLSearchParams();
    let renderError;

    res.setHeader("Cache-Control","no-store");
    res.setHeader("Content-Security-Policy",contentPolicy);
    const invitationPath = path === "/i" || path.startsWith("/i/");
    res.setHeader("Referrer-Policy",invitationPath ? "no-referrer" : "same-origin");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Permissions-Policy","camera=(), microphone=(), geolocation=()");
    res.setHeader("X-Robots-Tag","noindex, nofollow");
    if (secure) res.setHeader("Strict-Transport-Security","max-age=31536000");

    function html(title, content, status = 200, {index = false, home = false, reading = false, invited = false, localPhoto = false, deviceCleared = false, resume, publicShare} = {}) {
      const allowed = index && !development && !pilot && status===200 && method!=="POST";
      const managed = method==="POST" && path.match(/^\/spaces\/([A-Za-z\d_-]{16})\/(.+)$/);
      const recheck = method==="GET" && status===200 && (email || /^\/m\//.test(path) || path==="/login/code") ? "reload" :
        resume || (managed && email && status<400 ? "/spaces/"+managed[1]+"/edit?section="+sectionFor(managed[2]) : "");
      if (localPhoto) res.setHeader("Content-Security-Policy",contentPolicy.replace("img-src 'self';","img-src 'self' blob:;"));
      if (deviceCleared && webOrigin) res.setHeader("Content-Security-Policy",contentPolicy+"; frame-src "+webOrigin);
      res.setHeader("X-Robots-Tag",allowed ? "index, follow" : "noindex, nofollow");
      res.writeHead(status,{"Content-Type":"text/html; charset=utf-8"});
      res.end(view.layout(title + " · 念归",content,{email,entryApi:friendenOnly?origin:null,index:allowed,home,support,reading,invited,bundles,pilot,rehearsal,recheck,sharedDevice:path!=="/shared-device"&&Boolean(email||visitor||lightBrowser),
        publicShare:allowed?publicShare:undefined}));
    }
    function go(location) { res.writeHead(303,{Location:location}); res.end(); }
    function apiReply(code,payload) {
      res.writeHead(code,{"Content-Type":"application/json; charset=utf-8"});
      return res.end(JSON.stringify(payload));
    }
    function browserLogin() {
      const flow = cookieToken(current[loginFlowName]);
      const row = flow && db.get("SELECT f.email,f.destination,c.issued,c.attempts FROM login_flows f LEFT JOIN codes c ON c.email=f.email AND c.expires>? WHERE f.digest=? AND f.expires>?",Date.now(),digest(flow),Date.now());
      return row && enrolled(row.email)?row:null;
    }
    function issue(name, value, duration) { res.appendHeader("Set-Cookie",cookie(name,value,duration,secure)); }
    function signIn(address) {
      const raw = token();
      db.run("INSERT OR IGNORE INTO accounts VALUES(?)",address);
      if (session) db.run("DELETE FROM sessions WHERE digest=?",digest(session));
      db.run("INSERT INTO sessions VALUES(?,?,?)",digest(raw),address,Date.now()+30*dayMs);
      issue(sessionName,raw,30*86400);
    }
    function identify() {
      if (browser) return browser;
      const raw = token();
      issue(visitorName,raw,35*86400);
      return digest(raw);
    }
    function notFound() { return html("找不到页面",view.problem("这个页面暂时无法打开","链接可能已失效。如果这是亲友的私密纪念空间，请向对方索取新的邀请。"),404); }
    function spaceById(id) { return db.get("SELECT * FROM active_spaces WHERE id=?",id); }
    function roleFor(s) {
      if (!email || !s || !enrolled(s.owner) || !enrolled(email)) return null;
      if (s.owner===email) return "owner";
      return db.get("SELECT 1 FROM collaborations c WHERE c.space=? AND c.sender=? AND c.recipient=? AND c.accepted>0 AND NOT EXISTS(SELECT 1 FROM restrictions r WHERE r.space=c.space)",s.id,s.owner,email) ? "collaborator" : null;
    }
    function accessible(s, time = now) {
      return s && ((!pilot && s.visibility==="public") || (enrolled(s.owner) &&
        (roleFor(s) || (browser && db.get("SELECT 1 FROM grants g JOIN invites i ON i.id=g.invite WHERE g.visitor=? AND i.space=? AND i.expires>?",browser,s.id,time)))));
    }
    function recheckRemembrance(id,time) {
      if (email && !db.get("SELECT 1 FROM sessions WHERE digest=? AND email=? AND expires>?",digest(session),email,time)) return null;
      const latest=spaceById(id);
      return accessible(latest,time)?latest:null;
    }
    function lightStatus(id,time) {
      if (lightBrowser) return {lit:Boolean(db.get("SELECT 1 FROM lights WHERE space=? AND visitor=? AND day=?",id,digest(lightBrowser),chinaDay(time))),ticket:""};
      const expires=time+dayMs, nonce=token(12);
      return {lit:false,ticket:[expires,nonce,lightProof(secret,id,expires,nonce)].join(".")};
    }
    function lightMemorial(id,data,{privateOnly=false}={}) {
      const recorded=db.transaction(()=>{
        const time=Date.now(), space=recheckRemembrance(id,time);
        if (!space || (privateOnly&&!pilot&&space.visibility!=="private")) return null;
        let raw=lightBrowser;
        if (!raw) {
          const parts=data.get("light_ticket")?.match(/^(\d{13})\.([A-Za-z\d_-]{16})\.([a-f0-9]{64})$/);
          const expires=Number(parts?.[1]);
          if (!parts || expires<=time || !equals(parts[3],lightProof(secret,id,expires,parts[2]))) {
            throw new InputError("这次点灯已无法确认。请重新打开纪念页后再试。",409);
          }
          // A retry ticket recovers the light receipt, not an invitation identity.
          raw=createHmac("sha256",secret).update(JSON.stringify(["light-browser-v1",id,parts[2]])).digest().subarray(0,24).toString("base64url");
        }
        const day=chinaDay(time), key=digest(raw);
        if (!db.get("SELECT 1 FROM lights WHERE space=? AND visitor=? AND day=?",id,key,day)) {
          limit("light-ip",client,100,3600000,time);
          db.run("INSERT INTO lights VALUES(?,?,?)",id,key,day);
        }
        return raw;
      });
      if (recorded&&!lightBrowser) issue(lightName,recorded,2*86400);
      return Boolean(recorded);
    }
    function memoryAudience(s) {
      const owner = s.owner===email;
      const scope = db.get("SELECT 1 FROM restrictions WHERE space=?",s.id)?"restricted":pilot?"private":s.visibility;
      return {owner,scope,proof:creationProof(secret,["memory-audience-v1",s.id,s.owner,owner,scope])};
    }
    function storyScope(s) {
      return db.get("SELECT 1 FROM restrictions WHERE space=?",s.id)?"restricted":s.visibility;
    }
    function storyState(s) {
      const scope=storyScope(s);
      return {name:s.name,years:s.years,story:s.story,revision:s.revision,audience:view.storyAudience(scope),
        proof:storyAudienceProof(secret,s.id,session,scope),hasDraft:Boolean(currentDraft(db,email,s.id))};
    }
    function webDraft(scope,method,data,revision) {
      const project=({name,years,story,revision,version,expires})=>({name,years,story,revision,version,expires});
      const lookup=()=>currentDraft(db,email,scope);
      if (method==="GET") {
        const saved=lookup();
        return {status:200,payload:{draft:saved?project(saved):null}};
      }
      data.delete("reviewed_draft");
      data.set("revision",String(revision));
      const result=saveDraft(db,email,scope,data);
      if (result.saved) {
        const {version,expires}=lookup();
        return {status:200,payload:{version,expires}};
      }
      return {status:result.status,payload:{error:result.error,...(result.current?{current:project(result.current)}:{}),...(result.missing?{missing:true}:{})}};
    }
    function updateStory(s,data,{discardSavedDraft=false}={}) {
      const entered=choose(data), value={...entered,story:entered.story.replace(/\r\n?/g,"\n")};
      const raw=data.get("revision")||"", revision=/^\d{1,12}$/.test(raw)?Number(raw):0;
      const scope=storyScope(s), audienceProof=storyAudienceProof(secret,s.id,session,scope);
      const contentChanged=revision!==s.revision, audienceChanged=!equals(data.get("story_scope")||"",audienceProof);
      const same=revision>0&&revision<=s.revision&&value.name===s.name&&value.years===s.years&&value.story===s.story.replace(/\r\n?/g,"\n");
      if (!same&&(contentChanged||audienceChanged)) return {contentChanged,audienceChanged,scope,audienceProof,value,
        error:(audienceChanged?"请先重新核对正文的可见范围。":"")+(contentChanged?"这段时间里，另一处操作保存了新版本。":"")+"你的输入仍在下面，尚未覆盖任何内容。"};
      if (!same) db.run("UPDATE spaces SET name=?,years=?,story=?,revision=revision+1 WHERE id=? AND owner=?",value.name,value.years,value.story,s.id,email);
      if (discardSavedDraft&&!audienceChanged&&!contentChanged) discardDraft(db,email,s.id,data.get("draft_version"));
      return null;
    }
    function memoryComposer(s) {
      const audience=memoryAudience(s);
      return {submission:token(),proof:audience.proof,audience:view.memoryAudience(audience),submit:view.memorySubmit(audience.owner,false),limits:view.memoryLimits,
        draftKey:readingDraftKey(s.id)};
    }
    function readingDraftKey(id) {
      const binding=email?"session:"+session:browser?"visitor:"+browser:"";
      return binding?creationProof(secret,["website-tab-memory-v1",id,binding]):"";
    }
    function saveMemory(id,s,data,time) {
      const submission=data.get("submission");
      if (submission!==null&&!/^[A-Za-z\d_-]{32}$/.test(submission)) throw new InputError("这次提交标识无效，请重新打开纪念空间。");
      const key=submission&&digest(submission);
      const body=field(data,"memory",{min:1,max:view.memoryLimits.body,label:"你记得的事",paragraph:true}).replace(/\r\n/g,"\n");
      const oldBody=data.get("memory").trim();
      const author=field(data,"author",{max:view.memoryLimits.author,label:"署名"})||"一位亲友";
      const proof=key&&createHmac("sha256",secret).update(JSON.stringify([id,key,author,body])).digest("hex");
      const prior=key&&db.get("SELECT content_proof FROM memory_submissions WHERE space=? AND digest=? AND expires>?",id,key,time);
      if (prior) {
        const legacy=body!==oldBody&&creationProof(secret,[id,key,author,oldBody]);
        if (equals(prior.content_proof,proof)||(legacy&&equals(prior.content_proof,legacy))) return {result:"memoryReceived"};
        throw new InputError("先前版本已交给家人，这次修改没有保存。可先复制当前文字，再到「我的回忆」查看或撤回先前版本。",409);
      }
      const audience=memoryAudience(s);
      if (!equals(data.get("memory_scope")||"",audience.proof)) return {audience,body,submission};
      limit("memory-ip",client,30,3600000,time);
      const visitorKey=identify();
      limit("memory-viewer",visitorKey+id,8,3600000,time);
      if (db.get("SELECT count(*) n FROM memories WHERE space=?",id).n>=500) throw new InputError("留言已满，暂时不能添加新的回忆。");
      db.transaction(()=>{
        if (key) {
          db.run("DELETE FROM memory_submissions WHERE space=? AND digest=? AND expires<=?",id,key,time);
          db.run("INSERT INTO memory_submissions VALUES(?,?,?,?)",id,key,proof,time+dayMs);
        }
        db.run("INSERT INTO memories(id,space,author,body,approved,created,receipt) VALUES(?,?,?,?,?,?,?)",token(12),id,author,body,s.owner===email?1:0,time,receiptFor(id,visitorKey));
        if (s.owner===email) db.run("UPDATE spaces SET scope_revision=scope_revision+1 WHERE id=?",id);
      });
      if (visitor) issue(visitorName,visitor,35*86400);
      return {result:s.owner===email?"accepted":"memory"};
    }
    const memoryReviewMessage="请重新核对这段回忆的可见范围。文字没有提交。";
    const memoryReview = audience => ({error:memoryReviewMessage,audience:view.memoryAudience(audience),proof:audience.proof,submit:view.memorySubmit(audience.owner,true)});
    function listPhotos(id) { return db.all(`SELECT p.id,p.caption,p.description,p.cover,t.photo IS NOT NULL AS preview,c.photo IS NOT NULL AS coverImage
      FROM photos p LEFT JOIN photo_previews t ON t.photo=p.id LEFT JOIN photo_covers c ON c.photo=p.id
      WHERE p.space=? ORDER BY coalesce(p.position,p.created),p.created,p.id`,id); }
    function status() { return Object.hasOwn(feedback,url.searchParams.get("done")) ? feedback[url.searchParams.get("done")] : ""; }
    function validInvite(raw,time) {
      if (!/^[A-Za-z\d_-]{32}$/.test(raw||"")) return null;
      const invite=db.get("SELECT i.id,i.space,s.owner FROM invites i JOIN active_spaces s ON s.id=i.space WHERE i.digest=? AND i.expires>? AND NOT EXISTS (SELECT 1 FROM restrictions r WHERE r.space=s.id)",digest(raw),time);
      return invite && enrolled(invite.owner)?invite:null;
    }
    function inviteResult(invite) {
      return {id:invite.id,address:origin+"/i/"+inviteToken(invite.id,invite.space),label:invite.label,expires:invite.expires};
    }
    function inviteTicketFor(s) {
      const expires=Date.now()+dayMs, nonce=token(12);
      return [expires,nonce,inviteCreationProof(secret,s,session,expires,nonce)].join(".");
    }
    function newInvite(id,label,expires) {
      const inviteId=token(12), raw=inviteToken(inviteId,id);
      db.run("INSERT INTO invites(id,digest,space,expires,label) VALUES(?,?,?,?,?)",inviteId,digest(raw),id,expires,label);
      return {id:inviteId,address:origin+"/i/"+raw,label,expires};
    }
    function createInvitation(s,data,keepTicket) {
      const id=s.id, raw=data.get("invite_ticket")||"", time=Date.now();
      const parts=raw.match(/^(\d{13})\.([A-Za-z\d_-]{16})\.([a-f0-9]{64})$/), expires=Number(parts?.[1]);
      if (!parts||expires<=time||!equals(parts[3],inviteCreationProof(secret,s,session,expires,parts[2]))) {
        throw new InputError("这份表单已失效，未生成新邀请。请先核对有效邀请，再决定是否生成。",409);
      }
      keepTicket?.(raw);
      const label=field(data,"label",{max:40,label:"邀请备注"}), days=data.get("days")||"";
      if (!inviteDays.has(days)) throw new InputError("请选择有效期。");
      const key=digest(raw), proof=creationProof(secret,["invite-content-v1",key,label,days]);
      const prior=db.get("SELECT r.content_proof,i.* FROM invite_creations r LEFT JOIN invites i ON i.id=r.invite WHERE r.digest=?",key);
      if (prior) {
        if (!prior.id||prior.expires<=time||!replayable(prior)) throw new InputError("这次邀请已处理，但链接已不可用。未生成新邀请。",409);
        if (!equals(prior.content_proof,proof)) throw new InputError("原来的邀请已生成，这次改动未保存。请核对有效邀请。",409);
        return inviteResult(prior);
      }
      if (db.get("SELECT count(*) n FROM invites WHERE space=? AND expires>?",id,time).n>=20) throw new InputError("最多保留 20 条有效邀请，请先撤销不需要的链接。");
      const invite=newInvite(id,label,time+Number(days)*dayMs);
      db.run("INSERT INTO invite_creations VALUES(?,?,?,?)",key,proof,invite.id,expires);
      return invite;
    }
    function activeInvites(id,time=Date.now()) {
      return db.all("SELECT id,space,digest,label,expires FROM invites WHERE space=? AND expires>? ORDER BY expires,id",id,time)
        .map(invite=>({id:invite.id,label:invite.label,expires:invite.expires,reusable:replayable(invite)}));
    }
    function recentlyExpiredInvites(id,time=Date.now()) {
      return db.all("SELECT id,label,expires FROM invites WHERE space=? AND expires<=? AND expires>? ORDER BY expires DESC,id LIMIT 20",id,time,time-expiredInviteRetention);
    }
    function expiredInvite(id,inviteId,time) {
      return db.get("SELECT id,label,expires FROM invites WHERE id=? AND space=? AND expires<=? AND expires>?",inviteId,id,time,time-expiredInviteRetention);
    }
    function replaceExpiredInvite(id,invite,days,time) {
      if (!inviteDays.has(days)) throw new InputError("请选择新邀请的有效期。");
      if (db.get("SELECT count(*) AS n FROM invites WHERE space=? AND expires>?",id,time).n>=20) throw new InputError("已有 20 条有效邀请。请先撤销不需要的链接，再续发。");
      db.run("DELETE FROM invites WHERE id=? AND space=?",invite.id,id);
      return newInvite(id,invite.label,time+Number(days)*dayMs);
    }
    function renewInvitation(s,inviteId,data,time) {
      if (data.get("confirm")!=="yes") throw new InputError("请先确认续发这条邀请。");
      const days=data.get("days")||"";
      if (!inviteDays.has(days)) throw new InputError("请选择新邀请的有效期。");
      const ticket=data.get("invite_ticket")?.match(/^(\d{13})\.([A-Za-z\d_-]{16})\.([a-f0-9]{64})$/), expires=Number(ticket?.[1]);
      if (!ticket||expires<=time||!equals(ticket[3],inviteCreationProof(secret,s,session,expires,ticket[2]))) {
        throw new InputError("邀请列表已过期或可见范围已改变。请刷新列表，重新核对后再续发。",409);
      }
      const key=creationProof(secret,["invite-renewal-v1",s.id,s.scope_revision,session,inviteId]);
      const proof=creationProof(secret,["invite-renewal-content-v1",key,days]);
      const prior=db.get("SELECT r.content_proof,i.* FROM invite_creations r LEFT JOIN invites i ON i.id=r.invite WHERE r.digest=? AND r.expires>?",key,time);
      if (prior) {
        if (!prior.id||prior.expires<=time||!replayable(prior)) throw new InputError("这次续发已处理，但新链接已不可用。未生成更多邀请。",409);
        if (!equals(prior.content_proof,proof)) throw new InputError("新邀请已生成，这次没有更改期限。请核对有效邀请。",409);
        return inviteResult(prior);
      }
      const invite=expiredInvite(s.id,inviteId,time);
      if (!invite) throw new InputError("这条邀请不能续发。请刷新列表，核对是否已在别处续发。",409);
      const fresh=replaceExpiredInvite(s.id,invite,days,time);
      db.run("INSERT INTO invite_creations VALUES(?,?,?,?)",key,proof,fresh.id,time+dayMs);
      return fresh;
    }
    function management(s, extra = {}, code = 200) {
      const section = extra.section || (workspaceSections.has(url.searchParams.get("section")) ? url.searchParams.get("section") : "overview");
      const role = roleFor(s);
      if (!role || (role==="collaborator" && !collaboratorSections.has(section))) return notFound();
      const totals = {
        invites:role==="owner"?db.get("SELECT count(*) n FROM invites WHERE space=? AND expires>?",s.id,now).n:0,
        photos:db.get("SELECT count(*) n FROM photos WHERE space=?",s.id).n,
        pending:db.get("SELECT count(*) n FROM memories WHERE space=? AND approved=0",s.id).n,
      };
      const added = url.searchParams.get("added");
      const done = url.searchParams.get("done");
      const result = done==="photo" && /^[2-6]$/.test(added||"") ? "已保存 "+added+" 张照片。" :
        done==="made" && (s.visibility==="public"||role!=="owner") ? "" : status();
      const stored = role==="owner" && (section==="details" || section==="overview") ? currentDraft(db,email,s.id) : null;
      const loaded = section==="details" && stored && url.searchParams.get("draft")==="open" ? stored : null;
      let moderation;
      if (section==="moderation") {
        const {mode,page} = moderationPosition(url.searchParams);
        const approved = db.get("SELECT count(*) n FROM memories WHERE space=? AND approved=1",s.id).n;
        const hidden = db.get("SELECT count(*) n FROM memories WHERE space=? AND approved=-1",s.id).n;
        const state = mode==="published"?1:mode==="hidden"?-1:0;
        const pages = Math.max(1,Math.ceil((state===1?approved:state===-1?hidden:totals.pending)/12));
        const current = Math.min(page,pages);
        const order = state===0?"created,id":"created DESC,id DESC";
        moderation = {mode,current,pages,approved,hidden,pending:totals.pending,
          items:db.all("SELECT id,author,body,created FROM memories WHERE space=? AND approved=? ORDER BY "+order+" LIMIT 12 OFFSET ?",s.id,state,(current-1)*12)};
      }
      const restricted = Boolean(db.get("SELECT 1 FROM restrictions WHERE space=?",s.id));
      const photos=section==="photos"?listPhotos(s.id):[];
      const handover = section==="handover"?db.get("SELECT * FROM handovers WHERE space=? AND sender=? AND expires>?",s.id,s.owner,now):null;
      const team = section==="team"?db.all("SELECT * FROM collaborations WHERE space=? AND sender=? AND (accepted>0 OR expires>?) ORDER BY accepted DESC,created,id",s.id,s.owner,now):[];
      let inviteTicket, fresh;
      if (section==="sharing" && !restricted) {
        inviteTicket=inviteTicketFor(s);
        const ready = method==="GET" ? url.searchParams.get("ready") || "" : "";
        if (/^[A-Za-z\d_-]{16}$/.test(ready)) {
          const invite = db.get("SELECT * FROM invites WHERE id=? AND space=? AND expires>?",ready,s.id,now);
          if (invite && replayable(invite)) fresh = inviteResult(invite);
          else extra = {...extra,error:"这条邀请已不可用。请核对下方的有效邀请。"};
        }
      }
      return html("管理「"+s.name+"」",view.manage(s,{
        section,totals,pilot,role,stored,loaded,policy,inviteTicket,fresh,friendenOnly,
        storyScope:section==="details"?storyAudienceProof(secret,s.id,session,restricted?"restricted":s.visibility):"",
        publicAddress:section==="sharing" && !pilot && !restricted && s.visibility==="public" ? origin+"/m/"+s.id : "",
        invites:section==="sharing"?db.all("SELECT id,space,label,expires,digest FROM invites WHERE space=? AND expires>? ORDER BY expires DESC,id",s.id,now)
          .map(i=>({id:i.id,label:i.label,expires:i.expires,reusable:replayable(i)})):[],
        expiredInvites:section==="sharing"?recentlyExpiredInvites(s.id,now):[],
        photos:photos.map(photo=>({...photo,textProof:photoTextProof(secret,s.id,session,photo)})),
        orderProof:photos.length>1?photoOrderProof(s.id,photos):"",
        uploadTicket:section==="photos"?photoTicket(secret,s.id,digest(session),now,restricted?"restricted":s.visibility):null,
        cover:section==="overview"?db.get(`SELECT p.id,p.caption,p.description,c.photo IS NOT NULL AS coverImage
          FROM photos p LEFT JOIN photo_covers c ON c.photo=p.id WHERE p.space=? AND p.cover=1`,s.id):null,
        moderation,
        restricted,
        handover:handover && {id:handover.id,recipient:handover.recipient,expires:handover.expires,
          recoverable:enrolled(handover.recipient) && Boolean(recoverFamilyCode("handover",handover))},
        team:team.map(member=>({id:member.id,recipient:member.recipient,expires:member.expires,accepted:member.accepted,
          recoverable:!restricted && !member.accepted && enrolled(member.recipient) && Boolean(recoverFamilyCode("team",member))})),
        status:result,...extra,
      }),code,{localPhoto:section==="photos",resume:method==="POST"?"/spaces/"+s.id+"/edit?section="+section:undefined});
    }
    function photoOrderProof(id,photos) {
      return creationProof(secret,["photo-order-v1",id,session,photos.map(photo=>photo.id)]);
    }
    function reportProof(id,expires,nonce,photo,binding) {
      if (binding) return creationProof(secret,["reading-report-v1",id,photo||"",binding,expires,nonce]);
      return creationProof(secret,photo ? ["photo-report-ticket-v1",id,photo,expires,nonce] : ["report-ticket-v1",id,expires,nonce]);
    }
    function reportFormTicket(id,expires,photo,binding) {
      const nonce = token(12);
      return [expires,nonce,reportProof(id,expires,nonce,photo,binding)].join(".");
    }
    function saveReport(id,photo,data,time,{required=false,binding}={}) {
      const reason = field(data,"reason",{min:1,max:1000,label:"问题说明"});
      const raw = data.get("report_ticket");
      let key, proof, expires;
      if (raw!==null || required || photo) {
        const parts = raw?.match(/^(\d{13})\.([A-Za-z\d_-]{16})\.([a-f0-9]{64})$/);
        expires = Number(parts?.[1]);
        if (!parts || !equals(parts[3],reportProof(id,expires,parts[2],photo,binding))) {
          throw new InputError("这份反馈表单已失效。请先复制文字，再重新打开反馈。",409);
        }
        if (expires<=time) {
          if (binding) return "expired";
          throw new InputError("这份反馈表单已失效。请先复制文字，再重新打开反馈。",409);
        }
        key = digest(raw);
        proof = creationProof(secret,["report-content-v1",key,reason]);
      }
      return db.transaction(()=>{
        if (key) {
          const prior = db.get("SELECT content_proof FROM report_submissions WHERE digest=?",key);
          if (prior) {
            if (!equals(prior.content_proof,proof)) throw new InputError("先前的反馈已提交，这次修改没有保存。若需要补充，请另发一条反馈。",409);
            return "replayed";
          }
        }
        if (photo && !db.get("SELECT 1 FROM photos WHERE id=? AND space=?",photo,id)) return "missing";
        limit("report-ip",client,10,3600000,time);
        const report = token(12);
        db.run("INSERT INTO reports VALUES(?,?,?,?)",report,id,reason,time);
        if (photo) db.run("INSERT INTO report_photos VALUES(?,?)",report,photo);
        if (deliveries) db.run("INSERT INTO report_delivery(report,next_at) VALUES(?,?)",report,time);
        if (key) db.run("INSERT INTO report_submissions VALUES(?,?,?,?)",key,proof,expires,report);
        return "saved";
      });
    }
    function displayedMemories(id,requested) {
      const perPage = 12;
      const total = db.get("SELECT count(*) AS n FROM memories WHERE space=? AND approved=1",id).n;
      const pages = Math.max(1,Math.ceil(total/perPage));
      const page = /^\d{1,3}$/.test(requested) ? Math.max(1,Math.min(Number(requested),pages)) : 1;
      const items = db.all("SELECT author,body,created FROM memories WHERE space=? AND approved=1 ORDER BY created DESC,id DESC LIMIT ? OFFSET ?",id,perPage,(page-1)*perPage);
      return {items,page,pages,total};
    }
    function personalMemories(id,requested) {
      const perPage=12, receipt=browser && receiptFor(id,browser);
      const total=receipt ? db.get("SELECT count(*) AS n FROM memories WHERE space=? AND receipt=?",id,receipt).n : 0;
      const pages=Math.max(1,Math.ceil(total/perPage));
      const page=/^[1-9]\d{0,2}$/.test(requested) ? Math.min(Number(requested),pages) : 1;
      const items=total ? db.all("SELECT id,author,body,approved,created,moderation_revision FROM memories WHERE space=? AND receipt=? ORDER BY created DESC,id DESC LIMIT ? OFFSET ?",id,receipt,perPage,(page-1)*perPage) : [];
      return {items,page,pages,total};
    }
    function withdrawalProof(id,item) {
      return creationProof(secret,["reading-withdrawal-v1",id,browser,item.id,item.approved,item.moderation_revision]);
    }
    function remembrance(s, extra = {}, code = 200) {
      const preview = extra.preview;
      const publicShare = !preview && !pilot && s.visibility==="public" && method!=="POST" && code===200 ?
        {address:origin+"/m/"+s.id,title:s.name+" · 念归"} : undefined;
      const reportExpires = Date.now()+dayMs;
      const reportTicket = preview?"":reportFormTicket(s.id,reportExpires);
      const light=preview?null:lightStatus(s.id,now);
      const {items,pages,page:memoryPage}=displayedMemories(s.id,url.searchParams.get("memories")||"");
      return html(s.name,view.memorial(pilot?{...s,visibility:"private"}:s,{
        owner:!preview && s.owner===email,manager:!preview && Boolean(roleFor(s)),photos:listPhotos(s.id),
        memories:items,
        memoryPage,pages, submission:preview?"":token(), memoryScope:preview?null:memoryAudience(s),
        reportTicket,publicShare,
        localDraft:!preview && (browser || email) ? createHmac("sha256",secret).update(JSON.stringify(["tab-memory-v1",s.id,browser,email?session:""])).digest("hex") : "",
        lit:light?.lit,lightTicket:light?.ticket,
        lightNotice:!preview && url.searchParams.get("done")==="light",
        status:preview || url.searchParams.get("done")==="light"?"":status(),...extra,
      }),code,{index:Boolean(publicShare),publicShare,reading:true,resume:method==="POST"?"/m/"+s.id:undefined});
    }
    async function getForm() {
      const type = req.headers["content-type"] || "";
      if (!type.startsWith("application/x-www-form-urlencoded")) throw new InputError("表单格式不正确。",415);
      form = new URLSearchParams((await readBody(req,90000)).toString("utf8"));
      return form;
    }
    try {
      if (api) {
        res.setHeader("Vary","Origin");
        if (!route) return apiReply(404,{error:"接口不存在。"});
        const source=req.headers.origin;
        if (!source || (source!==origin && source!==webOrigin)) return apiReply(403,{error:"无法确认页面来源。"});
        res.setHeader("Access-Control-Allow-Origin",source);
        res.setHeader("Access-Control-Allow-Credentials","true");
        if (method==="OPTIONS") {
          const headers=String(req.headers["access-control-request-headers"]||"").toLowerCase().split(",").map(value=>value.trim()).filter(Boolean);
          if (req.headers["access-control-request-method"]!==route[0] || headers.some(value=>value!=="content-type")) return apiReply(403,{error:"请求不受支持。"});
          res.writeHead(204,{"Access-Control-Allow-Methods":route[0],"Access-Control-Allow-Headers":"Content-Type","Vary":"Origin, Access-Control-Request-Method, Access-Control-Request-Headers"});
          return res.end();
        }
        if (method!==route[0]) return apiReply(405,{error:"操作不受支持。"});
      }
      if (method !== "HEAD" && method !== "GET" && method !== "POST") {
        res.setHeader("Allow","GET, HEAD, POST");
        throw new InputError("不支持此操作。",405);
      }
      if (!api && method === "POST" && req.headers.origin !== origin) throw new InputError("页面来源无法确认。请重新打开页面后再试。",403);
      if (now >= nextCleanup) {
        nextCleanup = now + 60 * 60 * 1000;
        for (const table of ["codes","login_flows","sessions","limits","handovers","frienden_attempts","frienden_unlinks"]) db.run("DELETE FROM "+table+" WHERE expires<=?",now);
        db.run("DELETE FROM grants WHERE invite IN (SELECT id FROM invites WHERE expires<=?)",now);
        db.run("DELETE FROM invites WHERE expires<=?",now-expiredInviteRetention);
        db.run("DELETE FROM collaborations WHERE accepted=0 AND expires<=?",now);
        db.run("DELETE FROM story_drafts WHERE expires<=?",now);
        for (const table of ["memory_submissions","photo_uploads","space_creations","invite_creations","report_submissions"]) db.run("DELETE FROM "+table+" WHERE expires<=?",now);
        db.run("DELETE FROM lights WHERE day<?",chinaDay(now-2*dayMs));
      }
      if (session) email = db.get("SELECT email FROM sessions WHERE digest=? AND expires>?",digest(session),now)?.email || "";
      if (email && !enrolled(email)) email = "";
      if (sharing) {
        res.setHeader("Referrer-Policy","no-referrer");
        const [,id,create,inviteId,operation]=sharing;
        const denied=()=>apiReply(404,{error:"现在无法管理这个空间的邀请。"});
        const allowed=s=>roleFor(s)==="owner"&&!db.get("SELECT 1 FROM restrictions WHERE space=?",id);
        if (!email) return apiReply(401,{error:"请先登录念归。"});
        const initial=spaceById(id);
        if (!allowed(initial)) return denied();
        const lists=(space,time=Date.now())=>({invites:activeInvites(id,time),expired:recentlyExpiredInvites(id,time),public:!pilot&&space.visibility==="public"});
        if (method==="GET") return apiReply(200,{name:initial.name,...lists(initial),ticket:inviteTicketFor(initial)});
        const data=await getForm();
        const result=db.transaction(()=>{
          const s=spaceById(id);
          const time=Date.now();
          if (!allowed(s)||!db.get("SELECT 1 FROM sessions WHERE digest=? AND email=? AND expires>?",digest(session),email,time)) return null;
          if (create) return {invite:createInvitation(s,data),ticket:inviteTicketFor(s),...lists(s)};
          if (operation==="renew") return {invite:renewInvitation(s,inviteId,data,time),...lists(s,time)};
          const invite=db.get("SELECT * FROM invites WHERE id=? AND space=? AND expires>?",inviteId,id,time);
          if (operation==="show") return invite&&replayable(invite)?{invite:inviteResult(invite)}:null;
          if (data.get("confirm")!=="yes") throw new InputError("请先确认撤销这条邀请。",400);
          if (invite) db.run("DELETE FROM invites WHERE id=? AND space=?",inviteId,id);
          return {revoked:true,...lists(s,time)};
        });
        return result?apiReply(200,result):denied();
      }
      if (editing) {
        res.setHeader("Referrer-Policy","no-referrer");
        const [,id,operation]=editing;
        const denied=()=>apiReply(404,{error:"现在无法管理这个空间。请返回我的纪念空间。"});
        if (!email) return apiReply(401,{error:"请先登录念归。"});
        const initial=spaceById(id);
        if (roleFor(initial)!=="owner") return denied();
        if (method==="GET") {
          if (operation!=="/draft") return apiReply(200,storyState(initial));
          const {status,payload}=webDraft(id,method);
          return apiReply(status,payload);
        }
        const data=await getForm();
        if (operation==="/draft/save") {
          const live=spaceById(id);
          if (roleFor(live)!=="owner"||!db.get("SELECT 1 FROM sessions WHERE digest=? AND email=? AND expires>?",digest(session),email,Date.now())) return denied();
          const base=/^[1-9]\d{0,11}$/.test(data.get("revision")||"")?Number(data.get("revision")):live.revision;
          const {status,payload}=webDraft(id,method,data,Math.min(base,live.revision));
          return apiReply(status,payload);
        }
        const result=db.transaction(()=>{
          const live=spaceById(id);
          if (roleFor(live)!=="owner"||!db.get("SELECT 1 FROM sessions WHERE digest=? AND email=? AND expires>?",digest(session),email,Date.now())) return null;
          const conflict=updateStory(live,data);
          return {conflict,current:storyState(conflict?live:spaceById(id))};
        });
        if (!result) return denied();
        if (result.conflict) return apiReply(409,{error:result.conflict.error,current:result.current});
        return apiReply(200,result.current);
      }
      if (reporting) {
        res.setHeader("Referrer-Policy","no-referrer");
        const [,id,photo,send]=reporting;
        const denied=()=>apiReply(404,{error:"现在无法反馈这个空间。请重新打开原邀请，或到「隐私与使用」联系念归。"});
        const admitted=s=>accessible(s)&&(pilot||s.visibility==="private");
        const binding=browser?"visitor:"+browser:email&&"session:"+digest(session);
        if (!admitted(spaceById(id))||!binding) return denied();
        if (!send) {
          if (photo&&!db.get("SELECT 1 FROM photos WHERE id=? AND space=?",photo,id)) return apiReply(409,{photoMissing:true});
          return apiReply(200,{ticket:reportFormTicket(id,now+dayMs,photo,binding)});
        }
        const data=await getForm(), time=Date.now();
        if (!admitted(recheckRemembrance(id,time))) return denied();
        const result=saveReport(id,photo,data,time,{required:true,binding});
        if (result==="missing") return apiReply(409,{photoMissing:true});
        if (result==="expired") return apiReply(409,{ticketExpired:true});
        if (result==="saved") deliveries?.kick();
        return apiReply(200,{received:true});
      }
      if (reading) {
        res.setHeader("Referrer-Policy","no-referrer");
        const [,id,photoId,readingAction,withdrawalAction,withdrawalId]=reading, action=readingAction||withdrawalAction, s=spaceById(id);
        const draftKey=readingDraftKey(id);
        const noAccess=()=>{
          if (!photoId&&(!action||action==="access")&&draftKey) {
            // This browser-and-route binding is the same even for an unknown space.
            res.setHeader("Access-Control-Expose-Headers","Memora-Draft-Binding");
            res.setHeader("Memora-Draft-Binding",draftKey);
          }
          return apiReply(404,{error:"现在无法打开纪念空间。请重新打开亲友发来的邀请。"});
        };
        const publicTransition=()=>apiReply(409,{visibility:"public",draftKey});
        if (!accessible(s)) return noAccess();
        const privateReading=pilot||s.visibility==="private";
        // Only authorized private readers receive an opaque content version.
        if (privateReading&&!photoId&&(!action||action==="access")) {
          res.setHeader("Access-Control-Expose-Headers","Memora-Reading-Version");
          res.setHeader("Memora-Reading-Version",creationProof(secret,["reading-edition-v2",id,s.revision,s.scope_revision,draftKey]));
        }
        if (action==="access") {
          if (!privateReading) return publicTransition();
          res.writeHead(204);
          return res.end();
        }
        if (action==="memories") {
          if (!privateReading) return noAccess();
          return apiReply(200,displayedMemories(id,url.searchParams.get("page")||""));
        }
        if (action==="my-memories") {
          if (!privateReading) return noAccess();
          if (!withdrawalId) {
            const list=personalMemories(id,url.searchParams.get("page")||"");
            return apiReply(200,{...list,items:list.items.map(item=>{
              const {moderation_revision,...record}=item;
              return {...record,proof:withdrawalProof(id,item)};
            })});
          }
          const data=await getForm();
          const result=db.transaction(()=>{
            const latest=recheckRemembrance(id,Date.now());
            if (!latest||(!pilot&&latest.visibility!=="private")) return null;
            const receipt=browser && receiptFor(id,browser);
            const item=receipt && db.get("SELECT id,approved,moderation_revision FROM memories WHERE id=? AND space=? AND receipt=?",withdrawalId,id,receipt);
            if (!item) return "missing";
            if (!equals(withdrawalProof(id,item),data.get("proof")||"")) return "changed";
            db.run("DELETE FROM memories WHERE id=? AND space=? AND receipt=?",item.id,id,receipt);
            db.run("UPDATE spaces SET scope_revision=scope_revision+1 WHERE id=?",id);
            return "withdrawn";
          });
          if (!result) return noAccess();
          if (result==="missing") return apiReply(404,{memoryMissing:true});
          if (result==="changed") return apiReply(409,{memoryChanged:true});
          return apiReply(200,{withdrawn:true});
        }
        if (action==="light") {
          if (!privateReading||!lightMemorial(id,await getForm(),{privateOnly:true})) return noAccess();
          return apiReply(200,{lit:true});
        }
        if (action==="memory") {
          const unavailable=()=>apiReply(404,{error:"现在无法提交回忆。请先复制文字，再重新打开亲友发来的邀请。"});
          if (!privateReading) return publicTransition();
          const data=await getForm(), time=Date.now(), latest=recheckRemembrance(id,time);
          if (!latest) return unavailable();
          if (!pilot&&latest.visibility!=="private") return publicTransition();
          if (!data.has("submission")) throw new InputError("这次提交标识无效，请重新打开纪念空间。");
          const saved=saveMemory(id,latest,data,time);
          if (!saved.result) return apiReply(409,memoryReview(saved.audience));
          return apiReply(200,{result:saved.result,next:memoryComposer(latest)});
        }
        if (photoId) {
          const size=url.searchParams.get("size");
          const photo=size==="full"?
            db.get("SELECT image FROM photos WHERE id=? AND space=?",photoId,id):
            size==="cover"?
              db.get("SELECT c.image FROM photos p JOIN photo_covers c ON c.photo=p.id WHERE p.id=? AND p.space=?",photoId,id):
            size==="preview"?
              db.get("SELECT t.image FROM photos p JOIN photo_previews t ON t.photo=p.id WHERE p.id=? AND p.space=?",photoId,id):
              db.get("SELECT coalesce(t.image,p.image) AS image FROM photos p LEFT JOIN photo_previews t ON t.photo=p.id WHERE p.id=? AND p.space=?",photoId,id);
          if (!photo) return apiReply(404,{error:"照片暂时无法打开。"});
          res.writeHead(200,{"Content-Type":"image/webp","Content-Length":photo.image.length});
          return res.end(photo.image);
        }
        if (!privateReading&&!photoId&&!action) return apiReply(200,{visibility:"public",draftKey});
        const photos=listPhotos(id);
        const summary=({id,caption,description})=>({id,caption,description});
        if (action==="album") {
          if (!privateReading) return noAccess();
          const pageSize=6, pages=Math.max(1,Math.ceil(photos.length/pageSize));
          const selected=url.searchParams.get("photo");
          const index=selected===null?-1:photos.findIndex(photo=>photo.id===selected);
          if (selected!==null&&index<0) return apiReply(404,{photoMissing:true});
          const requested=url.searchParams.get("page")||"";
          const page=index>=0?Math.floor(index/pageSize)+1:/^[1-9]\d?$/.test(requested)?Math.min(pages,Number(requested)):1;
          return apiReply(200,{total:photos.length,page,pages,photos:photos.slice((page-1)*pageSize,page*pageSize).map(summary),
            detail:index>=0?{photo:summary(photos[index]),hasPreview:Boolean(photos[index].preview),number:index+1,previous:photos[index-1]?.id||null,next:photos[index+1]?.id||null}:null});
        }
        const cover=photos.find(photo=>photo.cover);
        const memories=db.all("SELECT author,body,created FROM memories WHERE space=? AND approved=1 ORDER BY created DESC,id DESC LIMIT 4",id);
        return apiReply(200,{name:s.name,years:s.years,story:s.story,visibility:pilot?"private":s.visibility,photoCount:photos.length,
          ...(privateReading?{light:lightStatus(id,now),composer:memoryComposer(s),hasAlbum:true,hasPersonalMemories:true,hasReport:true,hasMoreMemories:memories.length>3}:{}),
          cover:cover?summary(cover):null,coverHasDisplay:Boolean(cover?.coverImage),photos:photos.slice(0,view.memorialAlbumPreviewSize).map(summary),
          memories:memories.slice(0,3)});
      }
      if (path==="/api/invites/visit" && api) {
        res.setHeader("Referrer-Policy","no-referrer");
        const data=await getForm(), operation=data.get("operation"), time=Date.now();
        if (!["preview","accept","continue"].includes(operation)) return apiReply(400,{error:"没有识别到邀请操作。"});
        limit("invite-read",client,180,3600000,time);
        const invite=validInvite(data.get("invitation"),time);
        if (!invite) return apiReply(404,{error:"这份邀请现在无法打开。"});
        if (operation==="preview") return apiReply(200,{available:true});
        if (operation==="accept") {
          limit("grant",client,90,3600000,time);
          db.run("INSERT OR IGNORE INTO grants VALUES(?,?)",identify(),invite.id);
          return apiReply(200,{accepted:true});
        }
        if (!browser||!db.get("SELECT 1 FROM grants WHERE visitor=? AND invite=?",browser,invite.id)) {
          return apiReply(409,{error:"这个浏览器还没有保留访问权限。"});
        }
        const target=spaceById(invite.space);
        return apiReply(200,{location:"/m/"+invite.space,privateReading:Boolean(target&&(pilot||target.visibility==="private"))});
      }
      if (path==="/api/session" && api) {
        if (email) return apiReply(200,{authenticated:true});
        if (friendenOnly) return apiReply(200,{authenticated:false,frienden:true,friendenOnly:true,challenge:false,canVerify:false,wait:0});
        const flow = browserLogin();
        return apiReply(200,{authenticated:false,...(frienden&&webOrigin?{frienden:true}:{}),challenge:Boolean(flow),canVerify:Boolean(flow?.issued && flow.attempts<6),
          wait:flow?.issued?Math.max(0,Math.ceil((flow.issued+60000-now)/1000)):0});
      }

      if (method !== "POST" && Object.hasOwn(assets,path)) {
        const [file,type] = assets[path];
        const bundle = bundles[path];
        const bytes = bundle?.bytes || readFileSync(new URL(file,publicDir));
        const cache = bundle ? (url.searchParams.get("v")===bundle.version ? "public, max-age=31536000, immutable" : "no-cache") : "public, max-age=3600";
        res.writeHead(200,{"Content-Type":type,"Content-Length":bytes.length,"Cache-Control":cache});
        return res.end(bytes);
      }
      if (method !== "POST" && path === "/healthz") {
        if (releaseCommit) res.setHeader("Memora-Release",releaseCommit);
        res.writeHead(200,{"Content-Type":"text/plain; charset=utf-8"});
        return res.end("ok\n");
      }
      if (method !== "POST" && path === "/robots.txt") {
        res.writeHead(200,{"Content-Type":"text/plain; charset=utf-8"});
        return res.end(development || pilot ? "User-agent: *\nDisallow: /\n" : "User-agent: *\nDisallow: /i/\nDisallow: /handover/\nDisallow: /collaborate/\nDisallow: /spaces\nDisallow: /login\nSitemap: "+origin+"/sitemap.xml\n");
      }
      if (method !== "POST" && path === "/sitemap.xml" && !development && !pilot) {
        const max = 10000;
        const sets = db.get("SELECT count(*) n FROM active_spaces WHERE visibility='public'").n;
        const pages = Math.ceil(sets/max);
        const part = url.searchParams.get("page");
        res.setHeader("Content-Type","application/xml; charset=utf-8");
        const xml = '<?xml version="1.0" encoding="UTF-8"?>';
        if (!part && pages>1) {
          res.writeHead(200);
          return res.end(xml+'<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+Array.from({length:pages},(_,index)=>'<sitemap><loc>'+view.h(origin)+'/sitemap.xml?page='+(index+1)+'</loc></sitemap>').join("")+'</sitemapindex>');
        }
        const p = part===null ? 1 : Number(part);
        if (!Number.isSafeInteger(p) || p<1 || p>Math.max(pages,1)) return notFound();
        const rows = db.all("SELECT id FROM active_spaces WHERE visibility='public' ORDER BY id LIMIT ? OFFSET ?",max,(p-1)*max);
        res.writeHead(200);
        return res.end(xml+'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+(p===1?'<url><loc>'+view.h(origin)+'/</loc></url>':"")+rows.map(({id})=>'<url><loc>'+view.h(origin)+'/m/'+id+'</loc></url>').join("")+'</urlset>');
      }
      if (method !== "POST" && path === "/") return html("为想念留一处地方",view.home({email}),200,{index:true,home:true});
      if (method !== "POST" && path === "/example") {
        return html("虚构示例",view.memorial(example,{example:true,photos:examplePhotos,memories:exampleMemories}),200,{reading:true});
      }
      const fromSheet = url.searchParams.get("from")==="album";
      if (method !== "POST" && path === "/example/yearbook") return html("岁末年册 · 虚构示例",view.yearbook(example,exampleYearbook));
      if (method !== "POST" && path === "/example/album") return html("相册 · 虚构示例",view.albumSheet(example,examplePhotos,{example:true}));
      if (method !== "POST" && path.startsWith("/example/album/")) {
        const index = examplePhotos.findIndex(p=>path==="/example/album/"+p.id);
        if (index>=0) return html("相册 · 虚构示例",view.album(example,examplePhotos,index,{example:true,fromSheet}));
        return notFound();
      }
      if (method !== "POST" && path === "/privacy") return html("隐私与使用",view.privacy(support,policy,friendenOnly),200,{index:true});

      if (["/login","/login/code"].includes(path) && method !== "POST") {
        const next = url.searchParams.get("next")==="create"?"create":"";
        if (email) return go(next?"/spaces/new":"/spaces");
        if (friendenOnly) return html("登录",view.friendenLogin(next));
        const flow = cookieToken(current[loginFlowName]);
        const resume = flow && db.get(`SELECT f.email,f.destination,c.issued,c.attempts FROM login_flows f
          LEFT JOIN codes c ON c.email=f.email AND c.expires>? WHERE f.digest=? AND f.expires>?`,now,digest(flow),now);
        if (path==="/login/code") {
          if (!resume || !enrolled(resume.email)) return go("/login"+(next?"?next=create":""));
          const candidate = rehearsalCode?.(resume.email);
          const confirmed = candidate && db.get("SELECT 1 FROM codes WHERE email=? AND digest=? AND expires>?",resume.email,codeHash(secret,resume.email,candidate),now);
          const expired = !resume.issued;
          return html("查看邮箱",view.login({email:resume.email,next:resume.destination,phase:"verify",development,rehearsal,sent:!expired,
            wait:Math.max(0,Math.ceil(((resume.issued||0)+60000-now)/1000)),expired,exhausted:expired||resume.attempts>=6,syntheticCode:confirmed?candidate:undefined}));
        }
        return html("登录",view.login({next,development,rehearsal,frienden:Boolean(frienden),syntheticEmails:rehearsalCode?[...pilotOrganizers]:undefined,
          canContinue:!url.searchParams.has("change") && resume && enrolled(resume.email) ? (resume.issued?"verify":"resend") : ""}));
      }
      const webLogin = next => webOrigin+"/start/"+(next?"?next=create":"");
      if (frienden && webOrigin && method==="GET" && path==="/auth/frienden/web") {
        const next=url.searchParams.get("next")==="create";
        if (email) return go(next?webLogin(true):webOrigin+"/spaces/");
        // A same-origin form POST needs its Origin header; omit the path from the referrer.
        res.setHeader("Referrer-Policy","strict-origin");
        return html("使用友间登录",view.friendenWeb(next,webLogin(next)));
      }
      const direct=api&&path==="/api/frienden";
      if (direct&&(!friendenOnly||!frienden)) return apiReply(200,{direct:false});
      if (frienden && method==="POST" && (direct||path==="/auth/frienden/start")) {
        const data = await getForm();
        const linking = !direct&&data.get("mode")==="link";
        if (direct&&email) return apiReply(200,{authenticated:true});
        if (linking!==Boolean(email)) return go(email?"/spaces":"/login");
        const account = linking ? email : "";
        const next=data.get("next")==="create";
        const fromWeb=Boolean(!linking&&webOrigin&&(direct?req.headers.origin===webOrigin:data.get("entry")==="web"));
        const destination=fromWeb?(next?"web-create":"web-spaces"):next?"/spaces/new":"/spaces";
        limit("frienden-start",client,30,3600000,now);
        const previous = cookieToken(current[oauthName]);
        const attempt = token(), state = token(), verifier = token(48);
        if (previous) db.run("DELETE FROM frienden_attempts WHERE digest=?",digest(previous));
        db.run("INSERT INTO frienden_attempts VALUES(?,?,?,?,?,?)",digest(attempt),state,verifier,account,destination,now+600000);
        issue(oauthName,attempt,600);
        res.setHeader("Referrer-Policy","no-referrer");
        const authorize=authorizationUrl(frienden,callbackUrl,state,verifier);
        if (direct) return apiReply(200,{authorize});
        return html("即将打开友间",view.friendenContinue(authorize,fromWeb?webLogin(next):account?"/spaces":"/login"));
      }
      if (frienden && method==="GET" && path===friendenCallback) {
        res.setHeader("Referrer-Policy","no-referrer");
        const attempt = cookieToken(current[oauthName]);
        const pending = attempt && db.get("SELECT * FROM frienden_attempts WHERE digest=? AND expires>?",digest(attempt),now);
        const returnToWeb=webOrigin && ["web-spaces","web-create"].includes(pending?.destination);
        const invalid = (title,message,status=400) => html(title,view.authProblem(title,message,email,returnToWeb?webLogin(pending.destination==="web-create"):undefined),status);
        if (!pending || pending.state!==url.searchParams.get("state") || pending.account!==email) {
          return invalid("这次登录未能继续","请回到念归，重新发起友间登录。");
        }
        db.run("DELETE FROM frienden_attempts WHERE digest=?",pending.digest);
        issue(oauthName,"",0);
        const needsVerification = ()=>invalid("请先完成友间账号验证","请在友间的「账号安全」完成账号验证，再回念归重新登录。念归只读取已验证邮箱，不读取手机号。"+(friendenOnly?"":"你也可以使用邮箱验证码登录。"),403);
        if (url.searchParams.get("error")==="verification_required") return needsVerification();
        if (url.searchParams.has("error")) return invalid("未完成授权","没有修改你的念归账号。你可以重新发起友间登录。");
        const authorizationCode = url.searchParams.get("code");
        if (!/^[A-Za-z0-9_-]{16,512}$/.test(authorizationCode||"")) return invalid("这次登录未能继续","授权凭据无效，请重新发起友间登录。");
        let identity;
        try { identity = await friendenIdentity(frienden,callbackUrl,authorizationCode,pending.verifier); }
        catch (error) {
          if (error instanceof FriendenVerificationRequired) return needsVerification();
          return invalid("暂时无法连接友间","请稍后再试。",502);
        }
        if (!identity) return invalid("友间邮箱尚未验证","请在友间验证邮箱并允许念归读取邮箱。");
        if (!enrolled(identity.email)) return invalid("这个邮箱尚未加入试用","如受邀试用管理功能，请联系试用组织者。受邀访客可直接使用纪念空间邀请链接。",403);
        if (pending.account && !db.get("SELECT 1 FROM sessions WHERE digest=? AND expires>?",digest(session),Date.now())) {
          return invalid("念归登录已过期","请重新登录念归，再发起绑定。");
        }
        if (pending.account && pending.account!==identity.email) return invalid("两个账号的邮箱不同","请使用和当前念归账号相同的已验证邮箱。念归不会合并两个账号。",409);
        const existing = db.get("SELECT email FROM frienden_accounts WHERE subject=?",identity.subject);
        const other = db.get("SELECT subject FROM frienden_accounts WHERE email=?",identity.email);
        if ((existing && existing.email!==identity.email) || (other && other.subject!==identity.subject)) {
          return invalid("友间账号已有不同的绑定","不会更改你已有的绑定或转移纪念空间。"+(friendenOnly?"请使用原来绑定的友间账号和邮箱。":"请使用原来的邮箱验证码登录。"),409);
        }
        if (!existing && !pending.account && db.get("SELECT 1 FROM accounts WHERE email=?",identity.email)) {
          if (friendenOnly) return invalid("原账号尚未绑定友间","念归不会自动合并账号。请通过隐私页联系念归核对。",409);
          return invalid("先登录原来的念归账号","请先用邮箱验证码登录念归，再从「我的空间」绑定友间。念归不会自动合并账号。",409);
        }
        db.transaction(()=>{
          signIn(identity.email);
          db.run("INSERT OR IGNORE INTO frienden_accounts VALUES(?,?)",identity.subject,identity.email);
        });
        return go(pending.account?"/spaces?done=linked":returnToWeb?(pending.destination==="web-create"?webLogin(true):webOrigin+"/spaces/"):
          pending.destination==="/spaces/new"?"/spaces/new":"/spaces");
      }
      if (method === "POST" && ["/login/send","/login/verify"].includes(path)) {
        if (friendenOnly) return api ? apiReply(403,{error:"请使用友间登录。",restart:true}) : go("/login");
        await getForm();
        const verify = path.endsWith("/verify");
        if (api && email) return apiReply(200,{authenticated:true});
        if (api && (verify || form.get("resend")==="yes")) {
          const flow=browserLogin();
          if (!flow) return apiReply(409,{error:"这次登录已失效。请重新填写邮箱。",restart:true});
          form.set("email",flow.email);
          form.set("next",flow.destination);
        }
        const next = form.get("next")==="create"?"create":"";
        const displayEmail = bounded(form,"email",254);
        renderError = (err) => {
          const row = verify ? db.get("SELECT issued,expires,attempts FROM codes WHERE email=?",displayEmail.trim().toLowerCase()) : null;
          const wait = row ? Math.max(0,Math.ceil((row.issued+60000-Date.now())/1000)) : 0;
          if (api) return apiReply(err.status,{error:err.message,wait,canVerify:verify&&Boolean(row&&row.attempts<6&&row.expires>Date.now())});
          return html("登录",view.login({email:displayEmail,phase:verify?"verify":"",next,development,rehearsal,frienden:Boolean(frienden),error:err.message,wait,
            exhausted:verify && (!row || row.attempts>=6 || row.expires<=Date.now())}),err.status);
        };
        const address = emailField(form);
        if (!enrolled(address)) throw new InputError("这个邮箱尚未加入试用。如受邀试用管理功能，请联系试用组织者。",403);
        if (!verify) {
          limit("send-ip",client,30,60*60*1000,now);
          const previous = db.get("SELECT issued FROM codes WHERE email=? AND issued>?",address,now-60000);
          if (previous) {
            const wait = Math.ceil((previous.issued+60000-now)/1000);
            res.setHeader("Retry-After",String(wait));
            if (api) return apiReply(429,{error:"刚刚已请求验证码，请稍等。",wait});
            return html("登录",view.login({email:address,phase:"verify",next,development,rehearsal,wait,error:"刚刚已请求验证码，请稍等。"}),429);
          }
          limit("send-email",address,5,60*60*1000,now);
          const value = code();
          const hash = codeHash(secret,address,value);
          db.run("INSERT INTO codes VALUES(?,?,?,?,0) ON CONFLICT(email) DO UPDATE SET digest=excluded.digest,issued=excluded.issued,expires=excluded.expires,attempts=0",address,hash,now,now+600000);
          try { await sendCode(address,value); }
          catch (error) {
            db.run("DELETE FROM codes WHERE email=? AND digest=?",address,hash);
            throw new InputError(error instanceof DeliveryError && error.category==="unconfirmed" ?
              "暂时无法确认邮件是否发出。若稍后收到这封邮件，请忽略其中的验证码，再从这里重新发送。" :
              "验证码暂时发不出去。请稍后再试。",503);
          }
          if (api || form.get("continue_in_browser")==="yes") {
            const flow = token();
            const currentCode = db.get("SELECT 1 FROM codes WHERE email=? AND digest=? AND expires>?",address,hash,Date.now());
            if (currentCode) {
              const previousFlow = cookieToken(current[loginFlowName]);
              if (previousFlow) db.run("DELETE FROM login_flows WHERE digest=?",digest(previousFlow));
              db.run("INSERT INTO login_flows VALUES(?,?,?,?)",digest(flow),address,next,Date.now()+1000*loginFlowSeconds);
              issue(loginFlowName,flow,loginFlowSeconds);
              if (api) return apiReply(200,{challenge:true,canVerify:true,wait:60});
              return go("/login/code"+(next?"?next=create":""));
            }
          }
          if (api) return apiReply(409,{error:"这次登录未能继续。请稍后重新发送。"});
          return html("查看邮箱",view.login({email:address,phase:"verify",next,development,rehearsal,sent:true,wait:Math.max(0,Math.ceil((now+60000-Date.now())/1000))}));
        }
        limit("verify-ip",client,90,15*60*1000,now);
        const attempt = bounded(form,"code",20).trim();
        const existing = db.get("SELECT * FROM codes WHERE email=?",address);
        if (!existing || existing.expires<=now || existing.attempts>=6) throw new InputError("验证码已过期或尝试次数过多。请重新发送。");
        if (!/^\d{6}$/.test(attempt) || !equals(existing.digest,codeHash(secret,address,attempt))) {
          db.run("UPDATE codes SET attempts=attempts+1 WHERE email=?",address);
          throw new InputError("验证码不正确。请检查邮件中的六位数字。");
        }
        db.transaction(()=>{
          db.run("DELETE FROM codes WHERE email=?",address);
          signIn(address);
        });
        if (current[loginFlowName]) issue(loginFlowName,"",0);
        if (api) return apiReply(200,{authenticated:true});
        return go(next ? "/spaces/new" : "/spaces");
      }
      if (method === "POST" && path === "/logout") {
        if (session) db.run("DELETE FROM sessions WHERE digest=?",digest(session));
        issue(sessionName,"",0);
        if (current[loginFlowName]) issue(loginFlowName,"",0);
        if (api) return apiReply(200,{authenticated:false});
        return go("/");
      }
      if (path === "/shared-device") {
        if (method!=="POST") return html("离开共享设备",view.sharedDevice());
        const data = await getForm();
        if (data.get("confirm")!=="yes") return html("离开共享设备",view.sharedDevice({error:"尚未确认，没有清除浏览器访问权限。"}),400);
        const flow = cookieToken(current[loginFlowName]), oauth = cookieToken(current[oauthName]);
        db.transaction(()=>{
          if (session) db.run("DELETE FROM sessions WHERE digest=?",digest(session));
          if (browser) db.run("DELETE FROM grants WHERE visitor=?",browser);
          if (flow) db.run("DELETE FROM login_flows WHERE digest=?",digest(flow));
          if (oauth) db.run("DELETE FROM frienden_attempts WHERE digest=?",digest(oauth));
        });
        for (const name of [sessionName,visitorName,lightName,loginFlowName,oauthName]) issue(name,"",0);
        email = "";
        return html("已清除浏览器访问权限",view.sharedDevice({finished:true,webOrigin}),200,{deviceCleared:true});
      }
      if (path === "/account/security" || path === "/account/security/end-others") {
        if (!email) return go("/login");
        const live = ()=>db.get("SELECT 1 FROM sessions WHERE digest=? AND email=? AND expires>?",digest(session),email,Date.now());
        const count = ()=>db.get("SELECT count(*) AS n FROM sessions WHERE email=? AND digest<>? AND expires>?",email,digest(session),Date.now()).n;
        const securityPage = (error="",statusCode=200)=>html("账号安全",view.accountSecurity(email,count(),status(),error),statusCode);
        if (method!=="POST" && path==="/account/security") return securityPage();
        if (method!=="POST" || path!=="/account/security/end-others") return notFound();
        const data = await getForm();
        if (!live()) return go("/login");
        if (data.get("confirm")!=="yes") return securityPage("尚未确认，其他浏览器没有退出。",400);
        db.transaction(()=>{
          db.run("DELETE FROM sessions WHERE email=? AND digest<>?",email,digest(session));
          db.run("DELETE FROM codes WHERE email=?",email);
          db.run("DELETE FROM frienden_attempts WHERE account=?",email);
        });
        return go("/account/security?done=sessionsEnded");
      }
      if (["/account/frienden/unlink","/account/frienden/unlink/send","/account/frienden/unlink/confirm"].includes(path)) {
        if (friendenOnly) return notFound();
        if (!email) return go("/login");
        const base="/account/frienden/unlink", key=digest(session);
        const binding=()=>db.get("SELECT subject FROM frienden_accounts WHERE email=?",email)?.subject;
        const live=()=>db.get("SELECT 1 FROM sessions WHERE digest=? AND email=? AND expires>?",key,email,Date.now());
        const challenge=()=>db.get("SELECT * FROM frienden_unlinks WHERE session=? AND expires>?",key,Date.now());
        const review=(error,status=200)=>{
          res.setHeader("Referrer-Policy","strict-origin");
          const current=challenge();
          return html("解除友间绑定",view.friendenUnlink(email,{canConfirm:Boolean(current?.attempts<6&&current.subject===binding()),error}),status);
        };
        if (!binding()) return notFound();
        if (path===base) return method==="GET"?review():notFound();
        if (method!=="POST") return notFound();
        const data=await getForm();
        const subject=binding();
        if (!subject||!live()) return notFound();
        const time=Date.now();
        const proof=value=>creationProof(secret,["frienden-unlink-v1",key,subject,value]);
        renderError=err=>review(err.message,err.status);
        if (path.endsWith("/send")) {
          const current=challenge();
          if (current?.issued>time-60000) return review("刚刚已请求验证码，请稍等一分钟再重发。",429);
          limit("send-ip",client,30,3600000,time);
          limit("send-email",email,5,3600000,time);
          const value=code(), hash=proof(value);
          db.run("INSERT OR REPLACE INTO frienden_unlinks VALUES(?,?,?,?,?,0)",key,subject,hash,time,time+600000);
          try {await sendCode(email,value,"frienden-unlink");}
          catch {
            db.run("DELETE FROM frienden_unlinks WHERE session=? AND digest=?",key,hash);
            return review("没有确认验证码已发送。如果稍后收到，请忽略并重新发送。",503);
          }
          return go(base);
        }
        limit("verify-ip",client,90,900000,time);
        const current=challenge(), value=bounded(data,"code",20).trim();
        if (!current||current.subject!==subject||current.attempts>=6) return review("此验证码已失效，请重新发送。",409);
        if (!/^\d{6}$/.test(value)||!equals(current.digest,proof(value))) {
          db.run("UPDATE frienden_unlinks SET attempts=attempts+1 WHERE session=?",key);
          return review("验证码不正确。请核对解除绑定邮件里的六位数字。",400);
        }
        db.transaction(()=>{
          db.run("DELETE FROM frienden_accounts WHERE subject=? AND email=?",subject,email);
          db.run("DELETE FROM frienden_attempts WHERE account=?",email);
          db.run("DELETE FROM codes WHERE email=?",email);
          db.run("DELETE FROM sessions WHERE email=?",email);
          signIn(email);
        });
        if (current[oauthName]) issue(oauthName,"",0);
        return go("/account/security?done=unlinked");
      }
      const handover = path.match(/^\/handover\/([A-Za-z\d_-]{16})(?:\/(verify|accept|decline))?$/);
      if (handover) {
        if (!email) return go("/login");
        const [,transferId,action] = handover;
        const findRequest = (time) => db.get("SELECT h.*,s.name,s.visibility,s.revision,s.scope_revision FROM handovers h JOIN active_spaces s ON s.id=h.space AND s.owner=h.sender WHERE h.id=? AND h.recipient=? AND h.expires>?",transferId,email,time);
        const sessionActive = () => db.get("SELECT 1 FROM sessions WHERE digest=? AND email=? AND expires>?",digest(session),email,Date.now());
        const findLive = () => {
          const request = findRequest(Date.now());
          return request && enrolled(request.sender) && enrolled(email) && sessionActive() ? request : null;
        };
        let pending = findRequest(now);
        if (!pending || !enrolled(pending.sender)) return notFound();
        if (method!=="POST" && !action) return html("核对交接",view.handoverProof(pending));
        if (method!=="POST" || !action) return notFound();
        if (action==="decline") {
          await getForm();
          if (!findLive()) return notFound();
          db.run("DELETE FROM handovers WHERE id=? AND recipient=?",transferId,email);
          return go("/spaces?done=declined");
        }
        const values = await getForm();
        pending = findLive();
        if (!pending) return notFound();
        if (action==="verify") {
          const proof = values.get("proof")?.trim() || "";
          limit("handover-check",email,25,3600000,now);
          if (!/^[A-Za-z\d_-]{12}$/.test(proof) || !equals(pending.proof,digest(proof))) {
            return html("核对交接",view.handoverProof(pending,"交接码不匹配。请向家人核对后再试。"),400);
          }
          const expires = String(Math.min(pending.expires,Date.now()+600000));
          return html("确认交接",view.handover(pending,expires,handoverApproval(secret,pending,session,expires)));
        }
        const expires = values.get("confirmation_until") || "";
        const approval = values.get("confirmation_proof") || "";
        const result = db.transaction(()=>{
          pending = findLive();
          if (!pending) return "gone";
          if (!/^\d{13}$/.test(expires) || Number(expires)<=Date.now() || !/^[a-f0-9]{64}$/.test(approval) ||
              !equals(approval,handoverApproval(secret,pending,session,expires))) return "stale";
          if (db.get("SELECT count(*) n FROM active_spaces WHERE owner=?",email).n>=30) {
            throw new InputError("你的账号已管理 30 个空间，暂时无法接手。",409);
          }
          if (!db.run("UPDATE spaces SET owner=?,revision=revision+1,scope_revision=scope_revision+1 WHERE id=? AND owner=?",email,pending.space,pending.sender).changes) {
            throw new InputError("这份交接请求已经失效。",409);
          }
          db.run("DELETE FROM invites WHERE space=?",pending.space);
          db.run("DELETE FROM collaborations WHERE space=?",pending.space);
          db.run("DELETE FROM story_drafts WHERE scope=?",pending.space);
          db.run("DELETE FROM handovers WHERE id=?",transferId);
          return "accepted";
        });
        if (result==="gone") return notFound();
        if (result==="stale") return html("重新核对交接",view.handoverProof(pending,"确认已过期或空间有更新，尚未完成交接。请重新核对交接码。"),409);
        return go("/spaces/"+pending.space+"/edit?section=handover&done=taken");
      }
      const collaboration = path.match(/^\/collaborate\/([A-Za-z\d_-]{16})(?:\/(verify|accept|decline))?$/);
      if (collaboration) {
        if (!email) return go("/login");
        const [,accessId,operation] = collaboration;
        const pending = () => {
          const entry = db.get("SELECT c.*,s.name,s.revision FROM collaborations c JOIN active_spaces s ON s.id=c.space AND s.owner=c.sender WHERE c.id=? AND c.recipient=? AND c.accepted=0 AND c.expires>? AND NOT EXISTS(SELECT 1 FROM restrictions r WHERE r.space=c.space)",accessId,email,Date.now());
          return entry && enrolled(entry.sender) && enrolled(email) ? entry : null;
        };
        const record = pending();
        if (!record) return notFound();
        if (method!=="POST" && !operation) return html("核对协管邀请",view.collaboratorProof(record));
        if (method!=="POST" || !operation) return notFound();
        const data = await getForm();
        const sessionActive = ()=>db.get("SELECT 1 FROM sessions WHERE digest=? AND email=? AND expires>?",digest(session),email,Date.now());
        const live = pending();
        if (!live || !sessionActive()) return notFound();
        if (operation==="decline") {
          db.run("DELETE FROM collaborations WHERE id=? AND recipient=? AND accepted=0",accessId,email);
          return go("/spaces?done=collaboratorDeclined");
        }
        if (operation==="verify") {
          const proof = data.get("proof")?.trim() || "";
          limit("collaboration-check",email,25,3600000,now);
          if (!/^[A-Za-z\d_-]{12}$/.test(proof) || !equals(live.proof,digest(proof))) {
            return html("核对协管邀请",view.collaboratorProof(live,"加入码不匹配，请向家人核对。"),400);
          }
          const expires = String(Math.min(live.expires,Date.now()+600000));
          return html("确认协管",view.confirmCollaboration(live,expires,collaborationApproval(secret,live,session,expires)));
        }
        const joined = db.transaction(()=>{
          const current = pending();
          if (!current || !sessionActive()) return "gone";
          const expires = data.get("confirmation_until") || "";
          const proof = data.get("confirmation_proof") || "";
          if (!/^\d{13}$/.test(expires) || Number(expires)<=Date.now() || !/^[a-f0-9]{64}$/.test(proof) ||
              !equals(proof,collaborationApproval(secret,current,session,expires))) return "stale";
          return db.run("UPDATE collaborations SET accepted=?,proof='' WHERE id=? AND accepted=0",Date.now(),accessId).changes ? "joined" : "gone";
        });
        if (joined==="stale") return html("重新核对协管",view.collaboratorProof(live,"这次确认已失效，没有加入协管。请重新核对加入码。"),409);
        return joined==="joined" ? go("/spaces/"+live.space+"/edit?done=collaboratorAdded") : notFound();
      }
      const checkCreation = path==="/api/creation-check" && api;
      if (path==="/api/new-draft" && api) {
        if (!email) return apiReply(401,{error:"登录已失效。请先复制填写的内容，再登录。"});
        const data=method==="POST"?await getForm():null;
        if (data&&!db.get("SELECT 1 FROM sessions WHERE digest=? AND email=? AND expires>?",digest(session),email,Date.now())) return apiReply(401,{error:"登录已失效。请先复制填写的内容，再登录。"});
        const {status,payload}=webDraft("new",method,data,0);
        return apiReply(status,payload);
      }
      if (checkCreation || path === "/spaces" || path === "/spaces/new" || path==="/spaces/create" || path==="/spaces/new/draft" || path==="/spaces/new/draft/discard") {
        if (!email) return api ? apiReply(401,{error:"请先登录念归。"}) : go(path.endsWith("/new") ? "/login?next=create" : "/login");
        if (method !== "POST" && path === "/spaces") {
          const msg = status();
          const incoming = db.all("SELECT h.id,h.expires,h.sender FROM handovers h JOIN active_spaces s ON s.id=h.space AND s.owner=h.sender WHERE h.recipient=? AND h.expires>? ORDER BY h.expires",email,now).filter(item=>enrolled(item.sender));
          const linked = Boolean(db.get("SELECT 1 FROM frienden_accounts WHERE email=?",email));
          const shared = db.all("SELECT s.id,s.name,s.years,s.visibility,s.owner,c.accepted,(SELECT count(*) FROM memories m WHERE m.space=s.id AND m.approved=0) AS pending FROM collaborations c JOIN active_spaces s ON s.id=c.space AND s.owner=c.sender WHERE c.recipient=? AND c.accepted>0 AND NOT EXISTS(SELECT 1 FROM restrictions r WHERE r.space=c.space) ORDER BY c.accepted DESC",email).filter(item=>enrolled(item.owner));
          const requests = db.all("SELECT c.id,c.sender,c.expires FROM collaborations c JOIN active_spaces s ON s.id=c.space AND s.owner=c.sender WHERE c.recipient=? AND c.accepted=0 AND c.expires>? AND NOT EXISTS(SELECT 1 FROM restrictions r WHERE r.space=c.space) ORDER BY c.expires",email,now).filter(item=>enrolled(item.sender));
          const owned = db.all("SELECT s.id,s.name,s.years,s.visibility,s.created,(SELECT count(*) FROM memories m WHERE m.space=s.id AND m.approved=0) AS pending FROM active_spaces s WHERE s.owner=? ORDER BY s.created DESC,s.id",email);
          if (api) return apiReply(200,{owned,shared:shared.map(({id,name,years,visibility,pending})=>({id,name,years,visibility,pending})),
            incoming:{handover:incoming.length,collaboration:requests.length}});
          return html("我的纪念空间",view.dashboard(owned,email,msg,incoming,frienden||linked?{linked,friendenOnly}:null,{shared,requests}));
        }
        function creation(extra={},code=200) {
          const stored = currentDraft(db,email,"new");
          const loaded = stored && url.searchParams.get("draft")==="open" ? stored : null;
          const expires = Date.now()+dayMs, nonce = token(12);
          const ticket = [expires,nonce,creationProof(secret,["create-ticket-v1",session,expires,nonce])].join(".");
          const noBackup=policy?.backupDays===0;
          if (api) return apiReply(200,{ticket,hasDraft:Boolean(stored),...(noBackup?{noBackup}:{})});
          return html("创建空间",view.create({stored,loaded,ticket,noBackup,status:status(),...extra}),code);
        }
        const createJson = path==="/spaces/create" && (api || req.headers.accept==="application/json");
        const draftJson = path==="/spaces/new/draft" && req.headers.accept==="application/json";
        function creationReply(code,payload) {
          res.writeHead(code,{"Content-Type":"application/json; charset=utf-8"});
          return res.end(JSON.stringify(payload));
        }
        if (method !== "POST") return path==="/spaces/new" ? creation() : notFound();
        if (path === "/spaces/new") return notFound();
        await getForm();
        if (!db.get("SELECT 1 FROM sessions WHERE digest=? AND email=? AND expires>?",digest(session),email,Date.now())) return api?apiReply(401,{error:"登录已失效。请先复制填写的内容，再登录。"}):notFound();
        function verifiedCreationTicket() {
          const raw = form.get("creation_ticket") || "";
          const parts = raw.match(/^(\d{13})\.([A-Za-z\d_-]{16})\.([a-f0-9]{64})$/);
          const expiry = Number(parts?.[1]);
          if (!parts || !equals(parts[3],creationProof(secret,["create-ticket-v1",session,expiry,parts[2]]))) throw new InputError("这份创建表单不再有效。请先到「我的纪念空间」确认是否已保存。",409);
          if (expiry<=Date.now()) throw new InputError("本次创建的确认期限已过。请先到「我的纪念空间」核对。",409);
          return {key:digest(raw),expiry};
        }
        const creationDestination=id=>"/spaces/"+id+"/edit?done=made";
        const creationReceipt=key=>db.get("SELECT c.content_proof,s.id FROM space_creations c LEFT JOIN active_spaces s ON s.id=c.space AND s.owner=? WHERE c.digest=?",email,key);
        if (checkCreation) {
          const {key}=verifiedCreationTicket();
          const prior=creationReceipt(key);
          if (!prior) return apiReply(200,{state:"unconfirmed"});
          if (!prior.id) return apiReply(409,{error:"这次创建已处理，但原空间现在不可管理。不会另建空间。"});
          return apiReply(200,{state:"saved",location:creationDestination(prior.id)});
        }
        renderError = (err) => createJson || draftJson ? creationReply(err.status,{error:err.message}) : creation({error:err.message,status:"",
          ticket:path==="/spaces/create"?bounded(form,"creation_ticket",100):undefined,
          entered:{name:bounded(form,"name",40),years:bounded(form,"years",30),story:bounded(form,"story",5000),version:bounded(form,"draft_version",16)}},err.status);
        if (path==="/spaces/new/draft/discard") {
          return go("/spaces/new?done="+(discardDraft(db,email,"new",form.get("draft_version"))?"draftDiscarded":"draftChanged"));
        }
        if (path==="/spaces/new/draft") {
          const result = saveDraft(db,email,"new",form);
          const target = "/spaces/new?draft=open&done=draftSaved";
          if (draftJson) return result.saved ? creationReply(200,{location:target}) :
            creationReply(result.status,{error:result.error,current:result.current,missing:result.missing});
          if (!result.saved) return creation({...result,status:""},result.status);
          return go(target);
        }
        const value = choose(form);
        let key, contentProof, expiry;
        if (path==="/spaces/create") {
          ({key,expiry} = verifiedCreationTicket());
          contentProof = creationProof(secret,["create-content-v1",key,value,form.get("draft_version")||""]);
        }
        const id = db.transaction(()=>{
          if (key) {
            const prior = creationReceipt(key);
            if (prior) {
              if (!prior.id) throw new InputError("这次创建已处理，但原空间现在不可管理。这次不会另建空间。",409);
              if (!equals(prior.content_proof,contentProof)) throw new InputError("先前版本已保存，这次改动没有保存。请到「我的纪念空间」核对原空间。",409);
              return prior.id;
            }
          }
          if (db.get("SELECT count(*) n FROM active_spaces WHERE owner=?",email).n>=30) throw new InputError("每个账号最多创建 30 个纪念空间。");
          const id = token(12);
          db.run("INSERT INTO spaces(id,owner,name,years,story,visibility,created) VALUES(?,?,?,?,?,'private',?)",id,email,value.name,value.years,value.story,now);
          if (key) db.run("INSERT INTO space_creations VALUES(?,?,?,?)",key,contentProof,id,expiry);
          if (!api) discardDraft(db,email,"new",form.get("draft_version"));
          return id;
        });
        const destination = creationDestination(id);
        return createJson ? creationReply(200,{location:destination}) : go(destination);
      }
      const manage = path.match(/^\/spaces\/([A-Za-z\d_-]{16})\/(.+)$/);
      if (manage) {
        const [,id,action] = manage;
        let s = spaceById(id);
        const role = roleFor(s);
        const allowed = currentRole => currentRole==="owner" || (currentRole==="collaborator" &&
          (action==="team/leave" || (action==="edit" ? method!=="POST" : ["photos","moderation"].includes(sectionFor(action)))));
        if (!allowed(role)) return notFound();
        const edit = "/spaces/"+id+"/edit";
        const section = sectionFor(action);
        const after = (done) => go(edit+"?section="+section+"&done="+done);
        const photoAction = action.match(/^photos\/([A-Za-z\d_-]{16})\/(cover|caption|delete|move)$/);
        const mod = action.match(/^memories\/([A-Za-z\d_-]{16})\/(approve|delete|hide|restore)$/);
        const inviteAction = action.match(/^invites\/([A-Za-z\d_-]{16})\/(show|replace|revoke|renew|scan)$/);
        const removeTeam = action.match(/^team\/([A-Za-z\d_-]{16})\/remove$/);
        const revealFamily = action.match(/^(handover|team)\/([A-Za-z\d_-]{16})\/show$/);
        function selectedInvite() {
          const time = Date.now();
          return inviteAction[2]==="renew" ? expiredInvite(id,inviteAction[1],time) :
            db.get("SELECT * FROM invites WHERE id=? AND space=? AND expires>?",inviteAction[1],id,time);
        }
        const upload = action==="photos" || action==="photos/upload";
        const uploadJson = upload && req.headers.accept==="application/json";
        const inviteJson = action==="invites" && req.headers.accept==="application/json";
        const storyJson = action==="edit" && req.headers.accept==="application/json";
        const draftJson = action==="draft" && req.headers.accept==="application/json";
        let keptInviteTicket;
        function managementReply(status,payload) {
          res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});
          return res.end(JSON.stringify(payload));
        }
        function stillAuthorized() {
          s = spaceById(id);
          return allowed(roleFor(s)) && Boolean(db.get("SELECT 1 FROM sessions WHERE digest=? AND expires>?",digest(session),Date.now()));
        }
        async function managementForm() {
          const data = await getForm();
          if (!stillAuthorized()) throw new InputError("管理权限已改变，请返回我的空间。",403);
          return data;
        }
        function disclosureCounts() {
          return db.get(`SELECT (SELECT count(*) FROM photos WHERE space=?) AS photos,
            (SELECT count(*) FROM memories WHERE space=? AND approved=1) AS published,
            (SELECT count(*) FROM memories WHERE space=? AND approved=0) AS pending,
            (SELECT count(*) FROM memories WHERE space=? AND approved=-1) AS hidden`,id,id,id,id);
        }
        function confirmDeletion(error,code = 200) {
          const expires = String(Date.now()+600000);
          const counts = disclosureCounts();
          return html("确认删除空间",view.confirmSpaceDeletion(s,counts,policy,expires,deletionApproval(secret,s,session,expires,counts),error),code);
        }
        function confirmVisitorClosure(message,code = 200) {
          const expires = String(Date.now()+600000);
          const invites = activeClosureInvites();
          return html("停止访客访问",view.confirmVisitorClosure(s,invites,expires,visitorClosureProof(secret,s,session,expires,invites),message),code);
        }
        function activeClosureInvites() {
          return db.all("SELECT id,label,expires FROM invites WHERE space=? AND expires>? ORDER BY expires,id",id,Date.now());
        }
        function photoForRemoval(photoId) {
          const item = db.get("SELECT id,caption,description,cover FROM photos WHERE id=? AND space=?",photoId,id);
          if (!item) return null;
          const next = item.cover ? db.get("SELECT id,caption FROM photos WHERE space=? AND id<>? ORDER BY coalesce(position,created),created,id LIMIT 1",id,photoId) : null;
          return {...item,next:next || null};
        }
        function coverChoice(photoId) {
          const photos = listPhotos(id), photo = photos.find(item=>item.id===photoId);
          if (!photo) return null;
          const scope = memoryAudience(s).scope;
          return {photo,current:photos.find(item=>item.cover)?.id || "",scope,revision:s.scope_revision};
        }
        function reviewCover(choice,message,code=200) {
          const expires = String(Date.now()+600000);
          const proof = removalProof(secret,s,session,"cover-choice",expires,choice);
          return html("预览封面",view.reviewCover(s,choice,{expires,proof,message}),code,
            {resume:method==="POST"?edit+"?section=photos":undefined});
        }
        function memoryForRemoval() {
          const item = db.get("SELECT id,body,author,approved,moderation_revision FROM memories WHERE id=? AND space=?",mod[1],id);
          return item ? {...item,visibility:item.approved!==0?s.visibility:null} : null;
        }
        function visibilityReview(item) {
          return {...item,scope:memoryAudience(s).scope,revision:s.scope_revision};
        }
        function confirmRemoval(kind,item,message,code = 200) {
          const expires = String(Date.now()+600000);
          const check = {expires,proof:removalProof(secret,s,session,kind,expires,item),message};
          const resume = method==="POST"?edit+"?section="+section:undefined;
          if (kind==="photo") return html("移除照片",view.confirmPhotoRemoval(s,item,check),code,{resume});
          const position = moderationPosition(url.searchParams), mode = moderationMode(item.approved);
          return html("移除回忆",view.confirmMemoryRemoval(s,item,{...check,mode,page:position.mode===mode?position.page:1}),code,{resume});
        }
        function reviewMemoryVisibility(item,operation,message,code=200) {
          const position = moderationPosition(url.searchParams), mode = moderationMode(item.approved);
          const expires = String(Date.now()+600000);
          const check = visibilityReview(item);
          const proof = removalProof(secret,s,session,"memory-"+operation,expires,check);
          const title = operation==="hide"?"暂停展示":operation==="approve"?"通过并展示":"恢复展示";
          return html(title,view.confirmMemoryVisibility(s,item,{operation,mode,page:position.mode===mode?position.page:1,expires,proof,message,scope:check.scope}),code,
            {resume:method==="POST"?edit+"?section=moderation":undefined});
        }
        function confirmedRemoval(kind,item,data) {
          const expires = data.get("confirmation_until") || "", proof = data.get("confirmation_proof") || "";
          return /^\d{13}$/.test(expires) && Number(expires)>Date.now() && /^[a-f0-9]{64}$/.test(proof) &&
            equals(proof,removalProof(secret,s,session,kind,expires,item));
        }
        if (method !== "POST") {
          if (action==="edit") return management(s);
          if (action==="yearbook" && role==="owner") {
            const edition=readYearbook(db,s,url.searchParams,now);
            if (!edition) return html("找不到这本年册",view.problem("这本年册暂时无法打开","请回到空间概览，重新选择年份。"),404);
            res.setHeader("Referrer-Policy","no-referrer");
            return html(edition.year+" · 岁末年册",view.yearbook(s,edition));
          }
          if (action==="delete") return confirmDeletion();
          const previewPath = action.match(/^preview(\/public|\/overview)?(\/album(?:\/([A-Za-z\d_-]{16}))?)?$/);
          if (previewPath) {
            const publish = previewPath[1]==="/public", overview = previewPath[1]==="/overview";
            if ((publish&&pilot) || ((publish||overview) && db.get("SELECT 1 FROM restrictions WHERE space=?",id))) return notFound();
            res.setHeader("Referrer-Policy","no-referrer");
            const preview = "/spaces/"+id+"/preview"+(previewPath[1]||"");
            if (!previewPath[2]) return remembrance(publish?{...s,visibility:"public"}:s,{preview,publish});
            const photos = listPhotos(id);
            const title = (publish?"公开后预览":"访客预览")+" · 相册";
            if (!previewPath[3]) return html(title,view.albumSheet(s,photos,{preview,publish}));
            const index = photos.findIndex(photo=>photo.id===previewPath[3]);
            if (index<0) return html("照片无法打开",view.albumUnavailable(s,preview,fromSheet),404);
            return html(title,view.album(s,photos,index,{preview,publish,fromSheet}));
          }
          if (action==="visitors/close") return confirmVisitorClosure();
          if (removeTeam || (action==="team/leave" && role==="collaborator")) {
            const member = removeTeam ? db.get("SELECT id,recipient,accepted FROM collaborations WHERE id=? AND space=? AND sender=?",removeTeam[1],id,email) : null;
            if (removeTeam && !member) return notFound();
            return html("协管权限",view.confirmTeamRemoval(s,member));
          }
          if (inviteAction && inviteAction[2]!=="show") {
            if (db.get("SELECT 1 FROM restrictions WHERE space=?",id)) return notFound();
            const current = selectedInvite();
            if (!current) return notFound();
            if (inviteAction[2]==="scan") {
              if (!replayable(current)) return notFound();
              const invitation = inviteResult(current);
              const qr = generateQR(0,"M");
              qr.addData(invitation.address);
              qr.make();
              res.setHeader("Referrer-Policy","no-referrer");
              return html("当面扫码",view.scanInvitation(s,invitation,qr.createSvgTag({scalable:true})));
            }
            return html("管理邀请",view.confirmInviteChange(s,current,inviteAction[2]));
          }
          if (photoAction && photoAction[2]==="delete") {
            const record = photoForRemoval(photoAction[1]);
            return record ? confirmRemoval("photo",record) : notFound();
          }
          if (photoAction?.[2]==="cover") {
            const choice = coverChoice(photoAction[1]);
            return choice ? reviewCover(choice) : notFound();
          }
          if (mod?.[2]==="delete") {
            const record = memoryForRemoval();
            return record ? confirmRemoval("memory",record) : notFound();
          }
          if (mod && Object.hasOwn(memoryVisibilityStates,mod[2])) {
            const record = memoryForRemoval(), operation = mod[2];
            return record?.approved===memoryVisibilityStates[operation] ? reviewMemoryVisibility(record,operation) : notFound();
          }
          if (action!=="export") return notFound();
          const headers = {"Content-Type":"application/zip","Content-Disposition":'attachment; filename="memora-'+id+'.zip"',
            "X-Accel-Buffering":"no"};
          if (method==="HEAD") {
            res.writeHead(200,headers);
            return res.end();
          }
          if (activeExports>=2) {
            res.setHeader("Retry-After","10");
            return html("稍后下载空间备份",view.archiveBusy(s),503);
          }
          const {owner,revision,scope_revision,deleted_at,...details} = s;
          const photos = listPhotos(id).map(({preview,coverImage,...photo})=>({...photo,file:"photos/"+photo.id+".webp"}));
          const memories = db.all("SELECT author,body,approved,created FROM memories WHERE space=? ORDER BY created,id",id);
          const verify = ()=>{
            if (!stillAuthorized() || s.revision!==revision || s.scope_revision!==scope_revision) throw new ArchiveChanged();
          };
          activeExports++;
          try {
            res.writeHead(200,headers);
            res.setTimeout(60000,()=>res.destroy());
            await pipeline(archiveStream(details,photos,memories,now,{
              verify,
              imageFor:photo=>db.get("SELECT image FROM photos WHERE id=? AND space=?",photo,id)?.image,
            }),res);
          } catch (error) {
            if (!(error instanceof ArchiveChanged) && !["ERR_STREAM_PREMATURE_CLOSE","ECONNRESET"].includes(error.code)) throw error;
          } finally { activeExports--; }
          return;
        }
        renderError = (err) => {
          if (!stillAuthorized()) return notFound();
          if (uploadJson || inviteJson || storyJson || draftJson) return managementReply(err.status,{error:err.message});
          return management(s,{section,error:err.message,status:"",
            draft:section==="details"?{name:bounded(form,"name",80),years:bounded(form,"years",60),story:bounded(form,"story",10000),version:bounded(form,"draft_version",16)}:undefined,
            draftRevision:section==="details"?bounded(form,"revision",12):undefined,
            ...(action==="edit"?{storyScope:bounded(form,"story_scope",64)}:{}),
            inviteLabel:action==="invites"?bounded(form,"label",80):undefined,
            ...(keptInviteTicket?{inviteTicket:keptInviteTicket,inviteDays:form.get("days")}:{}),
            photoCaption:upload?bounded(form,"caption",240):undefined,
            photoDraft:photoAction?.[2]==="caption"?{id:photoAction[1],caption:bounded(form,"caption",240),
              description:bounded(form,"description",440),textProof:bounded(form,"text_proof",64)}:undefined,
          },err.status);
        };
        if (action==="draft" || action==="draft/discard") {
          const data = await managementForm();
          if (action==="draft/discard") return after(discardDraft(db,email,id,data.get("draft_version"))?"draftDiscarded":"draftChanged");
          const result = saveDraft(db,email,id,data);
          const target = edit+"?section=details&draft=open&done=draftSaved";
          if (draftJson) return result.saved ? managementReply(200,{location:target}) :
            managementReply(result.status,{error:result.error,current:result.current,missing:result.missing});
          if (!result.saved) return management(s,{section,status:"",draft:result.entered,draftRevision:result.entered.revision,
            draftConflict:result.current,draftMissing:result.missing,error:result.error},result.status);
          return go(target);
        }
        if (action==="edit") {
          const data = await managementForm();
          const result=db.transaction(()=>{
            if (!stillAuthorized()) return "gone";
            return updateStory(s,data,{discardSavedDraft:true});
          });
          if (result==="gone") return notFound();
          if (result) {
            if (!stillAuthorized()) return notFound();
            const {contentChanged,audienceChanged,scope,audienceProof,error,value}=result;
            if (storyJson) return managementReply(409,{error,
              ...(contentChanged?{current:{name:s.name,years:s.years,story:s.story,revision:s.revision}}:{}),
              ...(audienceChanged?{audience:view.storyAudience(scope),proof:audienceProof}:{})});
            return management(s,{section,draft:{...value,version:bounded(data,"draft_version",16)},conflict:contentChanged,storyAudienceChanged:audienceChanged,status:"",
              error},409);
          }
          return storyJson ? managementReply(200,{location:edit+"?section=details&done=saved"}) : after("saved");
        }
        if (action==="visitors/close") {
          const data = await managementForm();
          const expires = data.get("confirmation_until") || "";
          const proof = data.get("confirmation_proof") || "";
          const result = db.transaction(()=>{
            if (!stillAuthorized() || s.owner!==email) return "gone";
            if (!/^\d{13}$/.test(expires) || Number(expires)<=Date.now() || !/^[a-f0-9]{64}$/.test(proof) ||
                !equals(proof,visitorClosureProof(secret,s,session,expires,activeClosureInvites()))) return "stale";
            db.run("DELETE FROM invites WHERE space=?",id);
            db.run("UPDATE spaces SET visibility='private',scope_revision=scope_revision+1 WHERE id=?",id);
            return "closed";
          });
          if (result==="stale") return confirmVisitorClosure("邀请或访问设置可能已有变化。没有停止访问，请重新核对。",409);
          return result==="closed" ? after("visitorsClosed") : notFound();
        }
        if (action==="visibility") {
          const data = await managementForm();
          const value = data.get("visibility");
          if (!["private","public"].includes(value)) throw new InputError("请选择私密或公开。");
          if (pilot && value==="public") throw new InputError("封闭试用期间，空间仅能通过邀请访问。",403);
          const outcome = db.transaction(()=>{
            if (!stillAuthorized() || s.owner!==email) return "gone";
            if (value==="public" && db.get("SELECT 1 FROM restrictions WHERE space=?",id)) throw new InputError("此空间暂时停止分享。如有疑问，请联系念归。",403);
            if (value===s.visibility && (value==="public" || pilot)) return "saved";
            if (value==="public") {
              const expires = data.get("confirmation_until") || "";
              const proof = data.get("confirmation_proof") || "";
              const counts = disclosureCounts();
              const initial = !expires && !proof;
              if (initial || !/^\d{13}$/.test(expires) || Number(expires)<=Date.now() ||
                  !/^[a-f0-9]{64}$/.test(proof) || !equals(proof,disclosureProof(secret,s,session,expires,counts))) {
                const until = String(Date.now()+600000);
                return {counts,until,proof:disclosureProof(secret,s,session,until,counts),stale:!initial};
              }
            }
            db.run("UPDATE spaces SET visibility=?,scope_revision=scope_revision+1 WHERE id=?",value,id);
            return "saved";
          });
          if (outcome==="gone") return notFound();
          if (typeof outcome==="object") return html("确认公开",view.confirmPublic(s,outcome.counts,outcome.until,outcome.proof,{stale:outcome.stale}),
            outcome.stale?409:200,{resume:edit+"?section=sharing"});
          return after("access");
        }
        if (action==="invites") {
          const data = await managementForm();
          const inviteId = db.transaction(()=>{
            if (!stillAuthorized()) throw new InputError("管理权限已改变，请返回我的空间。",403);
            if (db.get("SELECT 1 FROM restrictions WHERE space=?",id)) throw new InputError("此空间暂时停止分享。如有疑问，请联系念归。",403);
            const result=createInvitation(s,data,ticket=>{keptInviteTicket=ticket;});
            return result.id;
          });
          const destination = edit+"?section=sharing&ready="+inviteId;
          return inviteJson ? managementReply(200,{location:destination}) : go(destination);
        }
        if (inviteAction) {
          const operation = inviteAction[2];
          if (operation==="scan") return notFound();
          const data = await managementForm();
          const result = db.transaction(()=>{
            if (!stillAuthorized()) return null;
            if (db.get("SELECT 1 FROM restrictions WHERE space=?",id)) return null;
            const invite = selectedInvite();
            if (!invite) return null;
            if (operation==="show") {
              if (!replayable(invite)) throw new InputError("此邀请无法再次显示，请更换链接。",409);
              return inviteResult(invite);
            }
            if (data.get("confirm")!=="yes") return null;
            if (operation==="renew") return replaceExpiredInvite(id,invite,data.get("days")||"",Date.now());
            db.run("DELETE FROM invites WHERE id=? AND space=?",invite.id,id);
            if (operation==="revoke") return "revoked";
            return newInvite(id,invite.label,invite.expires);
          });
          if (!result) return notFound();
          return result==="revoked" ? after("revoked") : management(s,{section,status:"",fresh:result},operation==="show"?200:201);
        }
        if (upload) {
          const nPhotos = () => db.get("SELECT count(*) n FROM photos WHERE space=?",id).n;
          const finish = (count,replayed = false) => {
            const destination = edit+"?section=photos&done="+(replayed?"photoReceived":"photo")+"&added="+count;
            return uploadJson ? managementReply(replayed?200:201,{location:destination}) : go(destination);
          };
          const noAccess = () => uploadJson ? managementReply(404,{error:"现在不能管理此相册。如需确认上一次上传，请重新打开相册或请负责人核对。"}) : notFound();
          const photoScope = () => db.get("SELECT 1 FROM restrictions WHERE space=?",id)?"restricted":s.visibility;
          const reviewScope = () => {
            const error = "空间的可见范围已变化，这批照片没有保存。请先核对现在谁能看，再决定是否上传。";
            const scope = photoScope();
            const uploadTicket = photoTicket(secret,id,digest(session),Date.now(),scope,ticket);
            return uploadJson ? managementReply(409,{error,audience:view.photoAudience(s.visibility,scope==="restricted"),ticket:uploadTicket}) :
              management(s,{section,status:"",error,uploadTicket,reviewPhotoScope:true,photoCaption:bounded(form,"caption",240)},409);
          };
          const type = req.headers["content-type"] || "";
          if (!type.startsWith("multipart/form-data;")) throw new InputError("请选择照片后再上传。");
          if (conversions>=2) throw new InputError("正在处理其他照片，请稍后再试。",503);
          conversions++;
          let clean, ticket, proof;
          function earlierUpload() {
            if (ticket.expires<=Date.now()) throw new InputError("本批上传的确认期限已过。请先查看相册，再决定是否重新上传。",409);
            const prior = db.get("SELECT content_proof,count FROM photo_uploads WHERE space=? AND digest=?",id,ticket.key);
            if (prior && !equals(prior.content_proof,proof)) throw new InputError("先前版本已保存，这次改动没有保存。请在相册中核对照片和说明。",409);
            return prior;
          }
          try {
            const bytes = await readBody(req,photoLimits.batchBytes+131072);
            let data;
            try { data = await new Response(bytes,{headers:{"Content-Type":type}}).formData(); }
            catch { throw new InputError("读不到照片，请重新选择后上传。"); }
            form = new URLSearchParams({caption:String(data.get("caption")||"")});
            if (!stillAuthorized()) return noAccess();
            ticket = checkPhotoTicket(data.get("upload_ticket"),secret,id,digest(session),Date.now());
            const queue = photoQueue(data);
            proof = await photoProof(queue,secret,ticket.key);
            if (!stillAuthorized()) return noAccess();
            const prior = earlierUpload();
            if (prior) return finish(prior.count,true);
            if (ticket.visibility!==photoScope()) return reviewScope();
            limit("upload",email,30,3600000,Date.now());
            if (queue.length>photoLimits.album-nPhotos()) throw new InputError("相册剩余位置不足，本次没有保存任何照片。");
            clean = await preparePhotos(queue);
          }
          finally { conversions--; }
          if (!stillAuthorized()) return noAccess();
          const result = db.transaction(()=>{
            if (!stillAuthorized()) throw new InputError("协管权限已失效。",403);
            const prior = earlierUpload();
            if (prior) return {count:prior.count,replayed:true};
            if (ticket.visibility!==photoScope()) return {review:true};
            const existing = db.get("SELECT count(*) AS total, max(created) AS latest, max(coalesce(position,created)) AS last_position, coalesce(max(cover),0) AS has_cover FROM photos WHERE space=?",id);
            if (existing.total+clean.length>photoLimits.album) throw new InputError("相册剩余位置不足，本次没有保存任何照片。");
            const timestamp = Math.max(Date.now(),(existing.latest||0)+1);
            for (const [index,{caption,image,preview,coverImage}] of clean.entries()) {
              const photoId = token(12);
              db.run("INSERT INTO photos(id,space,caption,image,created,cover,position) VALUES(?,?,?,?,?,?,?)",photoId,id,caption,image,timestamp+index,index===0&&!existing.has_cover?1:0,(existing.last_position??0)+index+1);
              if (preview) db.run("INSERT INTO photo_previews VALUES(?,?)",photoId,preview);
              if (coverImage) db.run("INSERT INTO photo_covers VALUES(?,?)",photoId,coverImage);
            }
            db.run("INSERT INTO photo_uploads VALUES(?,?,?,?,?)",id,ticket.key,proof,clean.length,ticket.expires);
            db.run("UPDATE spaces SET scope_revision=scope_revision+1 WHERE id=?",id);
            return {count:clean.length,replayed:false};
          });
          if (result.review) return reviewScope();
          return finish(result.count,result.replayed);
        }
        if (photoAction) {
          const [,photoId,operation] = photoAction;
          if (operation==="cover") {
            const data = await managementForm();
            const outcome = db.transaction(()=>{
              if (!stillAuthorized()) throw new InputError("管理权限已改变。",403);
              const choice = coverChoice(photoId);
              if (!choice) return "missing";
              if (data.get("confirm")!=="yes" || !confirmedRemoval("cover-choice",choice,data)) return choice;
              if (!choice.photo.cover) {
                db.run("UPDATE photos SET cover=(id=?) WHERE space=?",photoId,id);
                db.run("UPDATE spaces SET scope_revision=scope_revision+1 WHERE id=?",id);
              }
              return "saved";
            });
            if (outcome==="missing") return after("photoChanged");
            if (typeof outcome==="object") return reviewCover(outcome,"没有更换封面。照片、现有封面或访问范围可能已变化，请重新核对。",409);
            return go(edit+"?section=photos&done=cover#photo-"+photoId);
          }
          if (operation==="move") {
            const data = await managementForm();
            const dir = data.get("direction"), neighbor = data.get("neighbor"), position=data.get("position");
            if (position===null?!["up","down"].includes(dir)||!/^[A-Za-z\d_-]{16}$/.test(neighbor||""):!/^([1-9]|1\d|2[0-4])$/.test(position)) {
              throw new InputError("无法确认移动位置，请重新打开相册。");
            }
            const moved = db.transaction(()=>{
              if (!stillAuthorized()) throw new InputError("管理权限已改变。",403);
              const photos = listPhotos(id);
              const index = photos.findIndex(photo=>photo.id===photoId);
              const next = position===null?index+(dir==="up"?-1:1):Number(position)-1;
              if (index<0 || (position===null?photos[next]?.id!==neighbor:
                next>=photos.length||!equals(data.get("order_proof")||"",photoOrderProof(id,photos)))) return false;
              if (index===next) return true;
              photos.splice(next,0,photos.splice(index,1)[0]);
              photos.forEach((photo,position)=>db.run("UPDATE photos SET position=? WHERE id=? AND space=?",position+1,photo.id,id));
              db.run("UPDATE spaces SET scope_revision=scope_revision+1 WHERE id=?",id);
              return true;
            });
            return go(edit+"?section=photos&done="+(moved?"photoMoved":"photoOrderChanged")+(moved?"#photo-"+photoId:""));
          }
          let caption, description, textProof;
          if (operation==="caption") {
            const data = await managementForm();
            caption = field(data,"caption",{max:120,label:"照片说明"});
            description = field(data,"description",{max:220,label:"画面描述"});
            textProof = data.get("text_proof") || "";
          }
          const removal = operation==="delete" ? await managementForm() : null;
          if (removal && removal.get("remove")!=="yes") return notFound();
          const outcome = db.transaction(()=>{
            if (!stillAuthorized()) throw new InputError("管理权限已改变。",403);
            const record = removal ? photoForRemoval(photoId) : db.get("SELECT id,caption,description FROM photos WHERE id=? AND space=?",photoId,id);
            if (!record) return "changed";
            if (operation==="caption") {
              if (caption===record.caption && description===record.description) return "saved";
              if (!/^[a-f0-9]{64}$/.test(textProof) || !equals(textProof,photoTextProof(secret,id,session,record))) return "conflict";
              db.run("UPDATE photos SET caption=?,description=? WHERE id=? AND space=?",caption,description,photoId,id);
            }
            else {
              if (!confirmedRemoval("photo",record,removal)) return record;
              db.run("DELETE FROM photos WHERE id=? AND space=?",photoId,id);
              db.run("UPDATE photos SET cover=1 WHERE id=(SELECT id FROM photos WHERE space=? ORDER BY coalesce(position,created),created,id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM photos WHERE space=? AND cover=1)",id,id);
            }
            db.run("UPDATE spaces SET scope_revision=scope_revision+1 WHERE id=?",id);
            return "saved";
          });
          if (outcome==="changed") return after("photoChanged");
          if (outcome==="conflict") return management(s,{section,status:"",error:"这里的照片文字已有更新。你的输入还在，没有覆盖已保存的版本。",
            photoDraft:{id:photoId,caption,description,conflict:true}},409);
          if (typeof outcome==="object") return confirmRemoval("photo",outcome,"确认已失效，或照片、封面已有变化。没有移除照片，请重新核对。",409);
          if (operation==="caption") return go(edit+"?section=photos&done=caption#photo-"+photoId);
          return after("removed");
        }
        if (mod) {
          const data = await managementForm();
          const {mode,page} = moderationPosition(url.searchParams);
          const operation = mod[2], changesVisibility = Object.hasOwn(memoryVisibilityStates,operation);
          if (data.get("confirm")!=="yes") throw new InputError("尚未确认，这段回忆没有改变。",400);
          const changed = db.transaction(()=>{
            if (!stillAuthorized()) throw new InputError("管理权限已改变。",403);
            const item = memoryForRemoval();
            if (!item||changesVisibility&&item.approved!==memoryVisibilityStates[operation]) return {changes:0};
            if (!confirmedRemoval(changesVisibility?"memory-"+operation:"memory",changesVisibility?visibilityReview(item):item,data)) return {item};
            const changed = operation==="delete" ? db.run("DELETE FROM memories WHERE id=? AND space=?",mod[1],id) :
              db.run("UPDATE memories SET approved=?,moderation_revision=moderation_revision+1 WHERE id=? AND space=? AND approved=?",
                operation==="hide"?-1:1,mod[1],id,memoryVisibilityStates[operation]);
            if (changed.changes) db.run("UPDATE spaces SET scope_revision=scope_revision+1 WHERE id=?",id);
            return changed;
          });
          if (changed.item) {
            if (changesVisibility) return reviewMemoryVisibility(changed.item,operation,"确认已失效或可见范围已变化。展示状态没有改变，请重新核对。",409);
            return confirmRemoval("memory",changed.item,"确认已失效，或这段回忆的展示状态已有变化。没有移除回忆，请重新核对。",409);
          }
          const result = operation==="hide"?"memoryHidden":operation==="delete"?"moderated":"accepted";
          return go(moderationHref("/spaces/"+id,mode,page)+"&done="+(changed.changes?result:"memoryChanged"));
        }
        if (action==="delete") {
          const data = await managementForm();
          const expires = data.get("confirmation_until") || "";
          const approval = data.get("confirmation_proof") || "";
          const result = db.transaction(()=>{
            if (!stillAuthorized() || s.owner!==email) return "gone";
            if (!/^\d{13}$/.test(expires) || Number(expires)<=Date.now() || !/^[a-f0-9]{64}$/.test(approval) ||
                !equals(approval,deletionApproval(secret,s,session,expires,disclosureCounts()))) return "stale";
            if (data.get("confirm")?.trim()!==s.name) return "name";
            const changed = db.run("UPDATE spaces SET deleted_at=?,visibility='private',revision=revision+1,scope_revision=scope_revision+1 WHERE id=? AND owner=? AND name=? AND deleted_at IS NULL",Date.now(),id,email,s.name).changes;
            if (changed) db.run("DELETE FROM story_drafts WHERE scope=?",id);
            return changed?"deleted":"gone";
          });
          if (result==="gone") return notFound();
          if (result==="name") return confirmDeletion("空间名称不一致，没有删除任何内容。",400);
          if (result==="stale") return confirmDeletion("确认已过期或空间内容有变化。没有删除任何内容，请重新核对。",409);
          return go("/spaces?done=deleted");
        }
        if (action==="handover") {
          const recipient = emailField(await managementForm());
          if (recipient===email) throw new InputError("请填写另一位亲友的邮箱。");
          if (!enrolled(recipient)) throw new InputError("试用期间，只能交接给已获准管理空间的邮箱。");
          const proof = db.transaction(()=>{
            if (!stillAuthorized()) throw new InputError("管理权限已改变，请返回我的空间。",403);
            if (db.get("SELECT 1 FROM handovers WHERE space=? AND expires>?",id,Date.now())) {
              throw new InputError("已有一份交接请求。可查看原交接码，或在确认不再需要时取消原请求。",409);
            }
            limit("handover-sender",email,10,dayMs,now);
            limit("handover-recipient",recipient,10,dayMs,now);
            const entry = {id:token(12),space:id,sender:email,recipient,expires:Date.now()+7*dayMs};
            const code = familyCode("handover",entry);
            db.run("DELETE FROM handovers WHERE space=?",id);
            db.run("INSERT INTO handovers VALUES(?,?,?,?,?,?)",entry.id,id,email,recipient,entry.expires,digest(code));
            return code;
          });
          res.setHeader("Referrer-Policy","no-referrer");
          return management(s,{section,handoverProof:proof,status:feedback.handover},201);
        }
        if (action==="handover/cancel") {
          const request = (await managementForm()).get("request");
          const removed = db.run("DELETE FROM handovers WHERE id=? AND space=? AND sender=?",request||"",id,email).changes;
          return removed ? after("cancelled") : management(s,{section,error:"没有取消交接。此请求已变化，请核对当前状态。"},409);
        }
        if (action==="team") {
          const recipient = emailField(await managementForm());
          if (recipient===email) throw new InputError("请填写另一位家人的邮箱。");
          if (!enrolled(recipient)) throw new InputError("试用期间，只能邀请已经加入试用的邮箱。");
          const proof = db.transaction(()=>{
            if (!stillAuthorized() || db.get("SELECT 1 FROM restrictions WHERE space=?",id)) throw new InputError("此空间暂时不能添加协管。",403);
            db.run("DELETE FROM collaborations WHERE space=? AND accepted=0 AND expires<=?",id,now);
            if (db.get("SELECT 1 FROM collaborations WHERE space=? AND recipient=?",id,recipient)) throw new InputError("这个邮箱已有协管或待确认邀请。",409);
            if (db.get("SELECT count(*) n FROM collaborations WHERE space=?",id).n>=5) throw new InputError("每个空间最多保留 5 位协管或待确认邀请。");
            limit("team-sender",email,15,dayMs,now);
            const entry = {id:token(12),space:id,sender:email,recipient,expires:Date.now()+7*dayMs};
            const code = familyCode("team",entry);
            db.run("INSERT INTO collaborations(id,space,sender,recipient,created,expires,proof) VALUES(?,?,?,?,?,?,?)",entry.id,id,email,recipient,now,entry.expires,digest(code));
            return {code,recipient};
          });
          res.setHeader("Referrer-Policy","no-referrer");
          return management(s,{section,status:"加入请求已创建，请将加入码私下交给家人。",teamProof:proof},201);
        }
        if (revealFamily) {
          await managementForm();
          const [,kind,requestId] = revealFamily;
          const table = kind==="handover"?"handovers":"collaborations";
          const request = db.get("SELECT * FROM "+table+" WHERE id=? AND space=? AND sender=? AND expires>?"+
            (kind==="team"?" AND accepted=0 AND NOT EXISTS(SELECT 1 FROM restrictions r WHERE r.space=collaborations.space)":""),requestId,id,email,Date.now());
          if (!request || !enrolled(request.recipient)) return notFound();
          const proof = recoverFamilyCode(kind,request);
          if (!proof) throw new InputError("无法再次显示此旧请求的码。如果原码已遗失，请取消请求后重新发起。",409);
          res.setHeader("Referrer-Policy","no-referrer");
          return management(s,kind==="handover"?{section,handoverProof:proof,status:""}:
            {section,teamProof:{code:proof,recipient:request.recipient},status:""});
        }
        if (removeTeam) {
          const data = await managementForm();
          if (data.get("confirm")!=="yes") return notFound();
          db.run("DELETE FROM collaborations WHERE id=? AND space=? AND sender=?",removeTeam[1],id,email);
          return after("collaboratorRemoved");
        }
        if (action==="team/leave") {
          if (role!=="collaborator" || (await managementForm()).get("confirm")!=="yes") return notFound();
          db.run("DELETE FROM collaborations WHERE space=? AND recipient=? AND accepted>0",id,email);
          return go("/spaces?done=collaboratorLeft");
        }
        return notFound();
      }

      if (invitationPath) {
        const route = path.match(/^\/i\/([A-Za-z\d_-]{32})(\/continue)?$/);
        const raw = route?.[1], receipt = Boolean(route?.[2]);
        const unavailable = () => html("邀请无法打开",view.invitationUnavailable(),404,{invited:true});
        const invite = validInvite(raw,now);
        if (!invite) return unavailable();
        const offerWeb = Boolean(webOrigin && webInviteReading);
        if (receipt) {
          if (method==="POST") return unavailable();
          if (browser && db.get("SELECT 1 FROM grants WHERE visitor=? AND invite=?",browser,invite.id)) {
            const target=spaceById(invite.space);
            if (offerWeb && url.searchParams.get("reader")==="web" && target && (pilot||target.visibility==="private")) {
              return html("已确认亲友访问",view.invitationAccepted(webOrigin+"/remember/#"+invite.space,"/m/"+invite.space),200,{invited:true});
            }
            return go("/m/"+invite.space);
          }
          res.setHeader("Referrer-Policy","strict-origin");
          return html("还没进入纪念空间",view.invited(raw,origin+"/i/"+raw,{recover:true,offerWeb}),200,{invited:true});
        }
        if (method !== "POST") {
          // Keep the form's same-origin proof without sending the invitation path as a referrer.
          res.setHeader("Referrer-Policy","strict-origin");
          return html("收到邀请",view.invited(raw,origin+path,{offerWeb}),200,{invited:true});
        }
        if (req.headers["content-type"]?.startsWith("application/x-www-form-urlencoded")) await getForm();
        const time = Date.now();
        const active = validInvite(raw,time);
        if (!active || active.id!==invite.id) return unavailable();
        limit("grant",client,90,3600000,time);
        db.run("INSERT OR IGNORE INTO grants VALUES(?,?)",identify(),active.id);
        const reader=offerWeb && form.get("reader")==="web" ? "?reader=web" : "";
        return go(form.get("check_browser")==="yes"?path+"/continue"+reader:"/m/"+active.space);
      }
      const memorial = path.match(/^\/m\/([A-Za-z\d_-]{16})(?:\/(.*))?$/);
      if (memorial) {
        const [,id,action] = memorial;
        let s = spaceById(id);
        if (!accessible(s)) {
          if (method!=="POST" && !action) return html("纪念空间无法打开",view.invitationUnavailable({direct:true}),404,{invited:true});
          return notFound();
        }
        const base = "/m/"+id;
        if (action==="my-memories" && method!=="POST") {
          res.setHeader("Referrer-Policy","no-referrer");
          return html("我的回忆",view.myMemories(s,{...personalMemories(id,url.searchParams.get("page")||""),status:url.searchParams.get("done")==="withdrawn"?feedback.withdrawn:""}));
        }
        const withdrawal = action?.match(/^memory\/([A-Za-z\d_-]{16})\/withdraw$/);
        if (withdrawal) {
          const authored = browser && db.get("SELECT id,body,approved FROM memories WHERE id=? AND space=? AND receipt=?",withdrawal[1],id,receiptFor(id,browser));
          if (!authored) return notFound();
          if (method !== "POST") return html("撤回自己的回忆",view.withdrawMemory(s,authored));
          db.transaction(()=>{
            db.run("DELETE FROM memories WHERE id=? AND space=? AND receipt=?",authored.id,id,receiptFor(id,browser));
            db.run("UPDATE spaces SET scope_revision=scope_revision+1 WHERE id=?",id);
          });
          return go(base+"/my-memories?done=withdrawn");
        }
        const photoReport = action?.match(/^album\/([A-Za-z\d_-]{16})\/report$/)?.[1];
        const reportPath = photoReport ? base+"/album/"+photoReport+"/report" : base+"/report";
        const reportTarget = () => db.get("SELECT caption FROM photos WHERE id=? AND space=?",photoReport,id);
        function photoFeedback(photo,extra={},code=200) {
          return html("反馈这张照片",view.photoFeedback(base,photoReport,photo,{...extra,fromSheet}),code);
        }
        if (method !== "POST") {
          if (!action) return remembrance(s,url.searchParams.get("feedback")==="space"?{panel:"report"}:{});
          if (action==="album") return html("相册 · "+s.name,view.albumSheet(s,listPhotos(id)));
          if (photoReport) {
            const photo = reportTarget();
            if (url.searchParams.get("done")==="report") return photoFeedback(photo,{reported:true});
            if (!photo) return photoFeedback(null,{},404);
            return photoFeedback(photo,{ticket:reportFormTicket(id,Date.now()+dayMs,photoReport)});
          }
          const album = action.match(/^album\/([A-Za-z\d_-]{16})$/);
          if (album) {
            const photos = listPhotos(id);
            const index = photos.findIndex(photo=>photo.id===album[1]);
            if (index<0) return html("照片无法打开",view.albumUnavailable(s,undefined,fromSheet),404);
            return html("相册 · "+s.name,view.album(s,photos,index,{fromSheet}));
          }
          const match = action.match(/^photo\/([A-Za-z\d_-]{16})$/);
          const size = url.searchParams.get("size");
          const variants = size==="preview" ? "photo_previews" : size==="cover" ? "photo_covers" : null;
          const photo = match && (variants ?
            db.get("SELECT coalesce(t.image,p.image) AS image FROM photos p LEFT JOIN "+variants+" t ON t.photo=p.id WHERE p.id=? AND p.space=?",match[1],id) :
            db.get("SELECT image FROM photos WHERE id=? AND space=?",match[1],id));
          if (!photo) return notFound();
          res.writeHead(200,{"Content-Type":"image/webp","Content-Length":photo.image.length});
          return res.end(photo.image);
        }
        const lightJson = action==="light" && req.headers.accept==="application/json";
        const memoryJson = action==="memory" && req.headers.accept==="application/json";
        const isReport = action==="report" || Boolean(photoReport);
        const reportJson = isReport && req.headers.accept==="application/json";
        function remembranceReply(code,payload) {
          res.writeHead(code,{"Content-Type":"application/json; charset=utf-8"});
          return res.end(JSON.stringify(payload));
        }
        renderError = (err) => {
          s = recheckRemembrance(id,Date.now());
          if (!s) return notFound();
          if (lightJson || memoryJson || reportJson) return remembranceReply(err.status,{error:err.message});
          if (photoReport) return photoFeedback(reportTarget(),{error:err.message,ticket:bounded(form,"report_ticket",100),reason:bounded(form,"reason",1000)},err.status);
          return remembrance(s,{error:err.message,panel:action,
            ...(action==="report"&&form.has("report_ticket")?{reportTicket:bounded(form,"report_ticket",100)}:{}),
            ...(action==="memory"&&/^[A-Za-z\d_-]{32}$/.test(form.get("submission")||"")?{submission:form.get("submission")}:{}),
            draft:{author:form.get("author"),body:form.get("memory"),reason:bounded(form,"reason",1000)}},err.status);
        };
        if (action==="light") {
          if (!lightMemorial(id,await getForm())) return notFound();
          return lightJson ? remembranceReply(200,{lit:true}) : go(base+"?done=light#light");
        }
        if (action==="memory") {
          await getForm();
          const time = Date.now();
          s = recheckRemembrance(id,time);
          if (!s) return memoryJson ? remembranceReply(404,{error:"访问权限已变化，这次回忆没有保存。请先复制文字，再重新登录或打开亲友发来的邀请。"}) : notFound();
          const saved=saveMemory(id,s,form,time);
          if (saved.result) {
            const location=base+"?done="+saved.result+"#my-memories";
            return memoryJson?remembranceReply(200,{location}):go(location);
          }
          if (memoryJson) return remembranceReply(409,memoryReview(saved.audience));
          return remembrance(s,{panel:"memory",error:memoryReviewMessage,draft:{body:saved.body,author:form.get("author")||""},
            ...(saved.submission?{submission:saved.submission}:{}),memoryAudienceChanged:true},409);
        }
        if (isReport) {
          await getForm();
          const time = Date.now();
          if (!recheckRemembrance(id,time)) return reportJson ? remembranceReply(404,{error:"访问权限已变化，这次反馈没有保存。请先复制文字；若无法重新打开纪念空间，可到「隐私与使用」联系念归。"}) : notFound();
          const result=saveReport(id,photoReport,form,time,{required:reportJson});
          if (result==="missing") throw new InputError("这张照片已无法打开，反馈未提交。你仍可以反馈空间的问题。",409);
          if (result==="saved") deliveries?.kick();
          const location = (photoReport?reportPath:base)+"?done=report"+(photoReport&&fromSheet?"&from=album":"")+"#report";
          return reportJson ? remembranceReply(200,{location}) : go(location);
        }
        return notFound();
      }
      return notFound();
    } catch (error) {
      if (res.headersSent) return res.destroy();
      if (error instanceof InputError) {
        if (renderError) return renderError(error);
        if (api) return apiReply(error.status,{error:error.message});
        return html("操作未完成",view.problem("操作未完成",error.message),error.status);
      }
      console.error("Request failed:",error.code || error.name);
      if (api) return apiReply(500,{error:"服务遇到了一点问题。请稍后再试。"});
      return html("暂时无法打开",view.problem("暂时无法打开","服务遇到了一点问题。请稍后再试。"),500);
    }
  });
  function cleanupSpaces() {
    try { cleanDeletedSpaces(db); }
    catch (error) { console.error("Pending space cleanup failed:",error.code||error.name); }
  }
  const startupCleanup = setImmediate(cleanupSpaces);
  const cleanup = setInterval(()=>{
    cleanupSpaces();
    deliveries?.kick();
  },purgeInterval);
  cleanup.unref();
  return {server,close:()=>{clearImmediate(startupCleanup);clearInterval(cleanup);deliveries?.stop();db.close();}};
}

function chinaDay(now) { return new Date(now+8*3600000).toISOString().slice(0,10); }
function receiptFor(id,browser) { return digest(id+":"+browser); }

function installedRelease() {
  try {
    const receipt=readFileSync(new URL("../.memora-release",import.meta.url),"utf8");
    return receipt.match(/^([a-f\d]{40}) [a-f\d]{64}\n?$/)?.[1];
  } catch { return undefined; }
}

function start(env) {
  const {production,port,host,origin,webOrigin,webInviteReading,release,frienden,friendenOnly,support,policy,dbPath,trustProxy} = runtimeConfig(env);
  process.umask(0o077);
  if (production) privateDatabaseFile(dbPath);
  mkdirSync(dirname(dbPath),{recursive:true,mode:0o700});
  const mail = production && !friendenOnly ? makeMailer({key:env.MAIL_API_KEY,from:env.MAIL_FROM}) : null;
  const app = createApp({dbPath,origin,webOrigin,webInviteReading,secret:env.APP_SECRET||undefined,development:!production,support,policy,frienden,friendenOnly,...release,
    releaseCommit:production?installedRelease():undefined,
    trustProxy,
    sendCode:friendenOnly?undefined:production?(to,value,purpose)=>purpose==="frienden-unlink"?
      mail(to,"念归解除友间绑定验证码",value+" 用于解除念归与友间的绑定，不用于登录。10 分钟内有效。若非本人操作，请忽略。"):
      mail(to,"念归登录验证码",value+" 是你的念归验证码。10 分钟内有效。若非本人操作，请忽略。"):(to,value)=>console.log("本地验证码："+value+"（"+to+"）"),
    notifyReport:mail?(reportId,spaceId,idempotencyKey)=>mail(support,"念归收到一条空间反馈","反馈编号："+reportId+"\n空间编号："+spaceId+"。请在内部管理流程中查阅。",{idempotencyKey}):undefined,
  });
  app.server.listen(port,host,()=>console.log("念归："+origin));
  for (const signal of ["SIGINT","SIGTERM"]) process.once(signal,()=>app.server.close(()=>app.close()));
}

if (import.meta.url===pathToFileURL(process.argv[1]||".").href) {
  const options = process.argv.slice(2);
  if (options.length && (options.length!==1 || options[0]!=="--production-only")) throw new Error("Unknown Memora startup option.");
  if (options[0]==="--production-only" && process.env.NODE_ENV!=="production") throw new Error("This launch requires NODE_ENV=production.");
  start(process.env);
}
