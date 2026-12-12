import { exampleCover, examplePhotos } from "./example.js";

const entities = {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};
export const h = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => entities[c]);
const icons = {
  sprig: '<path d="M5 20c3-5 7-9 14-14M9 15c-4 0-6-3-6-7 4 0 7 2 7 6M13 11c0-4 3-7 8-8 0 4-3 8-8 8m-3 5c3-3 7-3 10-1-3 3-7 4-10 2"/>',
  overview: '<path d="M3 4h18v16H3zM10 4v16m0-9h11"/>',
  moderation: '<path d="M6 18H3V4h18v14H12l-6 4zM8 9h8m-8 4h5"/>',
  sharing: '<path d="M3 10 21 3l-6 18-4-7-8-4Zm8 4L21 3"/>',
  team: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 6 0 0 1 14 0v2M16 4a4 4 0 0 1 0 8m2 2q4 1 4 7"/>',
  handover: '<path d="M3 7h17l-4-4M21 17H4l4 4"/>',
  data: '<path d="M4 8h16v13H4zM2 3h20v5H2zM9 12h6"/>',
  settings: '<path d="M3 7h5m4 0h9M3 17h10m4 0h4"/><circle cx="10" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H5m6-6-6 6 6 6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3"/>',
  book: '<path d="M12 6c-3-3-7-3-10-2v14c4-1 7 0 10 2 3-2 6-3 10-2V4c-3-1-7-1-10 2v14"/>',
  flame: '<path d="M11 2c3 4 6 7 6 12a5 5 0 1 1-10 0c0-2 1-4 3-6 0 2 1 3 2 3 1-3 0-6-1-9Z"/><path d="M9 19h6m-9 3h12"/>',
  photo: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m3 17 5-4 4 3 4-5 5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18m-9-9a15 15 0 0 1 0 18 15 15 0 0 1 0-18"/>',
};
const icon = (key) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[key] + '</svg>';
const link = (path, title, kind = "", art = "") => '<a class="button '+kind+'" href="'+path+'">'+title+(art ? icon(art) : "")+'</a>';
const dash = (label) => '<span class="eyebrow"><i aria-hidden="true"></i>'+label+'</span>';
const button = (label, kind = "", art = "") => '<button class="button '+kind+'" type="submit">'+label+(art ? icon(art) : "")+'</button>';
const input = (label, name, value = "", attrs = "", hint = "") => '<label class="field"><span>'+label+'</span><input name="'+name+'" value="'+h(value)+'" '+attrs+'>'+ (hint ? '<small>'+hint+'</small>' : '')+'</label>';
const area = (label, name, value = "", attrs = "", hint = "") => '<label class="field"><span>'+label+'</span><textarea name="'+name+'" '+attrs+'>'+h(value)+'</textarea>'+(hint ? '<small>'+hint+'</small>' : '')+'</label>';
const form = (path, content, attrs = "") => '<form action="'+path+'" method="post" '+attrs+'>'+content+'</form>';
const hidden = (name,value) => '<input type="hidden" name="'+name+'" value="'+h(value)+'">';
const notice = (message, type = "info") => message ? '<p tabindex="-1" class="notice '+type+'" role="'+(type === "error" ? "alert" : "status")+'">'+h(message)+'</p>' : "";
const date = (value) => new Intl.DateTimeFormat("zh-CN", {dateStyle:"long",timeZone:"Asia/Shanghai"}).format(value);
const brand = '<a href="/" class="brand" aria-label="念归 MEMORA 首页"><svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.45" aria-hidden="true">'+
  [0,30,60,90,120,150].map(angle=>'<ellipse cx="20" cy="20" rx="6.1" ry="18" transform="rotate('+angle+' 20 20)"/>').join("")+
  '</svg><b>念归</b><small>MEMORA</small></a>';
const invitationHelp = '<details class="invitation-help"><summary>收到邀请？</summary><section aria-labelledby="invitation-title">'+
  '<h2 id="invitation-title">收到亲友邀请？</h2><p>从原消息打开邀请链接，无需注册。</p><p>如果链接已过期，请联系发来邀请的亲友重新分享。</p></section></details>';
const noBackupNotice = "念归不提供自动备份。服务器故障可能导致资料永久丢失，请保留原件，定期从「导出与删除」下载空间备份。";
const archiveRetention = policy => policy?.backupDays===0 ? noBackupNotice : policy ? '此前的加密备份最多保留 <strong>'+h(policy.backupDays)+' 天</strong>。' : '此前的加密备份按其保留规则清理。';

export function layout(title, body, {email, index = false, home = false, support, reading, invited, bundles, pilot, rehearsal, recheck, publicShare, sharedDevice, holding} = {}) {
  const asset = path => path+(bundles?.[path] ? "?v="+bundles[path].version : "");
  const navigation = holding ? '<a href="/example/">看看示例</a><a href="/privacy/">隐私与使用</a>' : invited ? '<a href="/privacy">隐私与使用</a>' : reading ? link("#remember","点灯与留言","small outline") :
    (home?invitationHelp:"")+'<a href="'+(email?"/spaces":"/login")+'">我的空间'+(home?icon("arrow"):"")+'</a>'+(home?"":link(email?"/spaces/new":"/login?next=create","创建空间","small outline","arrow"));
  const description = invited ? "一份来自亲友的纪念空间邀请。打开原邀请即可访问，无需注册。" : publicShare ?
    "一处公开的纪念空间。来读一段故事，留一盏灯，或写下你的回忆。" :
    "念归，一个安静的纪念空间。留住照片和故事，也给想念留一个可以回来的地方。";
  const shareMetadata = invited ? '<meta property="og:title" content="念归 · 亲友邀请"><meta property="og:description" content="'+description+'">' :
    publicShare ? '<link rel="canonical" href="'+h(publicShare.address)+'"><meta property="og:type" content="website"><meta property="og:title" content="'+h(publicShare.title)+'">'+
    '<meta property="og:url" content="'+h(publicShare.address)+'"><meta property="og:description" content="'+description+'">' : "";
  const environment = rehearsal ? "私有验收 · 请勿使用真实资料 · 数据不会保留" : pilot ? "封闭试用 · 空间仅向受邀亲友开放" : "";
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="'+(home?"#151515":"#fafaf8")+'"><meta name="robots" content="'+(index?"index, follow":"noindex, nofollow")+'"><meta name="description" content="'+description+'">'+shareMetadata+'<title>'+h(title)+'</title><link rel="icon" href="/assets/mark.svg" type="image/svg+xml"><link rel="stylesheet" href="'+asset("/styles.css")+'"><script src="'+asset("/app.js")+'" defer></script></head><body class="'+(home ? "home" : "inside")+'"><a class="skip" href="#main">跳到主要内容</a><header class="site-header"><div class="shell top">'+brand+'<nav aria-label="主导航">'+navigation+'</nav></div></header><main id="main" tabindex="-1"'+(recheck?' data-history-recheck="'+h(recheck)+'"':"")+'>'+(environment?'<div class="pilot-note"><p class="shell">'+environment+'</p></div>':"")+body+'</main>'+
    (recheck?'<p class="shell history-check" hidden data-history-message role="status">正在重新确认访问权限。</p>':"")+'<footer class="site-footer"><div class="shell footer-inner">'+brand+'<p>把想念，也把日常，好好留下。</p><nav aria-label="页脚"><a href="/privacy">隐私与使用</a>'+(sharedDevice?'<a href="/shared-device">离开共享设备</a>':'')+(support?'<a href="mailto:'+h(support)+'">联系念归</a>':'')+'</nav></div></footer></body></html>';
}

export function home({email,holding} = {}) {
  const create = email ? "/spaces/new" : "/login?next=create";
  const plates = [
    [exampleCover,"周静宜","肖像"],
    [examplePhotos[0],"河边买菜","河畔"],
    [examplePhotos[2],"旧照与窗台","窗台"],
  ];
  const selector = plates.map(([photo,title,label],i)=>
    '<button type="button" aria-label="查看'+label+'" aria-pressed="'+(i===0)+'" data-caption="'+title+'" data-description="'+h(photo.description)+'">'+
    '<img alt="" src="/assets/'+(photo.smallAsset||photo.asset)+'" width="72" height="54"></button>').join("");
  return '<section class="archive" aria-labelledby="hero-title">'+
    '<div class="main-print"><img src="/assets/zhou-portrait.webp" srcset="/assets/zhou-portrait-small.webp 720w, /assets/zhou-portrait.webp 1440w" sizes="100vw" alt="'+h(exampleCover.description)+'" width="1440" height="960" fetchpriority="high"></div>'+
    '<div class="archive-copy"><span class="dedication" lang="en">In loving memory</span>'+
    '<h1 id="hero-title">给想念，<br>留个地方。</h1><p>为逝去的家人留下一本纪念册，<br>和亲友一起，记住那些平常的日子。</p><div class="hero-actions">'+
    (holding?link("/example","看看虚构示例","primary","arrow")+link("/privacy/","了解隐私设计","quiet-button"):
      link(create,"创建纪念空间","primary","arrow")+'<a class="sample-link" href="/example">'+icon("book")+'看看虚构示例</a>')+
    '</div>'+(holding?'<p class="opening-note"><strong>念归正在准备开放</strong><br>目前仅提供虚构示例，暂不接收真实姓名、照片或回忆。</p>':
      '<span class="privacy-line">'+icon("lock")+'默认私密，谁能看见由你决定。</span>')+'</div>'+
    '<div class="archive-foot"><a class="discover" href="#about">'+icon("arrow")+'了解念归</a>'+
    '<div class="plate-picker"><a class="plate-caption" href="/example" aria-live="polite" aria-atomic="true"><span>周静宜</span><small>虚构示例</small></a>'+
    '<div class="negatives" role="group" aria-label="翻阅示例照片" hidden>'+selector+'</div></div></div></section>'+
    '<section class="shell first-page" id="about" aria-labelledby="about-title"><figure><img loading="lazy" src="/assets/archive-table.webp" alt="三代人围坐在窗边吃饭。" width="540" height="360">'+
    '<figcaption>「饿不饿？锅里还有呢。」<a href="/example#story">读外婆的故事'+icon("arrow")+'</a></figcaption></figure>'+
    '<div><h2 id="about-title">从一个名字开始。</h2><p>一张旧照，一句常挂在嘴边的话。想起什么，就记下一点。不必一次写完。</p>'+
    (holding?link("/privacy/","了解开放前的隐私安排","outline","arrow"):
    '<details><summary>还没整理好照片，也能开始吗？</summary><p>可以。只写名字或称呼就能创建纪念空间，照片、年份和故事都能以后再添。</p></details>'+
    '<details><summary>谁能看见这些回忆？</summary><p>新空间默认私密。拿到有效邀请链接的人都能访问，包括收到转发的人。你可以撤销邀请。<a href="/privacy">了解隐私与使用</a></p></details>'+
    '<details><summary>亲友能一起参与吗？</summary><p>亲友通过邀请链接就能来看照片、点灯、写下回忆，不需要注册。留言经审核后才会展示。<a href="/example#remember">看看点灯与留言</a></p></details>'+
    link(create,"开始创建","primary","arrow"))+'</div></section>'+
    (holding?"":annualLink("/example/yearbook",true));
}

function annualLink(path,sample=false) {
  return '<a href="'+path+'" class="annual-link">'+
    '<img src="/assets/winter-lake.webp" alt="" loading="lazy" width="1536" height="1024">'+
    '<span><i lang="en">A year in memory</i><strong>岁末年册</strong><span>'+
    (sample?"翻阅周静宜的年册 · 虚构示例":"重温这一年的照片和回忆，给思念的人写封信。")+'</span></span>'+icon("arrow")+'</a>';
}

export function yearbook(s,{year,earliest,latest,photos,memories,example,volume,volumes}) {
  const base="/spaces/"+s.id;
  const local=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",month:"long",day:"numeric"});
  const monthOf=value=>new Date(value+8*3600000).getUTCMonth()+1;
  const entries=[...photos.map(photo=>({...photo,photo:true})),...memories].sort((a,b)=>a.created-b.created);
  const months=Array.from(new Set(entries.map(entry=>monthOf(entry.created))));
  const firstDate=entries.length?local.format(entries[0].created):"";
  const lastDate=entries.length?local.format(entries.at(-1).created):"";
  const span=firstDate===lastDate?firstDate:"从 "+firstDate+" 到 "+lastDate;
  const number=n=>String(n).padStart(2,"0");
  const yearNav=[];
  for (let y=latest;y>=earliest;y--) yearNav.push('<a href="'+base+'/yearbook?year='+y+'"'+(y===year?' aria-current="page"':'')+'>'+y+' 年</a>');
  const back=example?link("/example","返回示例","quiet-button","back"):link(base+"/edit","返回空间概览","quiet-button","back");
  const paging=volumes>1?'<nav class="book-volumes" aria-label="年册分卷">'+
    (volume>1?link(base+"/yearbook?year="+year+"&amp;volume="+(volume-1),"上一卷","outline","back"):"")+
    '<span>第 '+volume+' / '+volumes+' 卷 · 照片在第一卷</span>'+
    (volume<volumes?link(base+"/yearbook?year="+year+"&amp;volume="+(volume+1),"下一卷","outline","arrow"):"")+'</nav>':"";
  function leaf(entry,i) {
    const day=local.format(entry.created);
    const label=(entry.photo?"照片":"回忆")+" "+(i+1);
    const path=example?"/assets/"+entry.asset:"/m/"+s.id+"/photo/"+entry.id+"?size=cover";
    return '<li class="book-leaf '+(entry.photo?"book-image":"book-quote")+'" data-leaf>'+
      (entry.photo?'<figure><img src="'+path+'" alt="'+h(entry.description||entry.caption||label)+'" decoding="async">'+
        '<figcaption>'+h(entry.caption||"未题名")+'<small>'+day+' 入册</small></figcaption></figure>':
        '<figure><blockquote>'+h(entry.body)+'</blockquote><figcaption>'+h(entry.author||"一位亲友")+'<small>'+day+' 写下</small></figcaption></figure>')+
      '<label class="book-select" hidden><input type="checkbox" checked autocomplete="off" aria-label="选入纸本：'+label+'">选入纸本</label></li>';
  }
  const chapters=months.map(month=>'<section id="month-'+month+'" class="book-month"><h2><span aria-hidden="true">'+number(month)+'</span>'+month+' 月</h2>'+
    '<ol>'+entries.map((entry,i)=>monthOf(entry.created)===month?leaf(entry,i):"").join("")+'</ol></section>').join("");
  return '<article class="yearbook" data-yearbook><div class="shell book-tools">'+back+
    (yearNav.length>1?'<details class="choose-year"><summary>'+year+' 年 · 切换年份</summary><nav aria-label="选择年份">'+yearNav.join("")+'</nav></details>':"")+
    '<span>'+icon("lock")+(example?"虚构年册示例":"仅空间负责人可见")+'</span></div>'+
    '<header class="book-jacket"><img src="/assets/winter-lake.webp" width="1536" height="1024" fetchpriority="high" alt="">'+
    '<div class="shell"><span class="book-date">'+year+'<i lang="en">A year in memory</i></span>'+
    '<h1>岁末年册</h1><p>致 '+h(s.name)+'</p>'+
    '<div class="page-actions">'+link(entries.length?"#pages":"#letter",entries.length?"翻开年册":"写一封信","primary","arrow")+
    (entries.length?'<a class="letter-link" href="#letter">写一封信</a>':'')+'</div></div></header>'+
    '<div class="book-body shell"><div class="book-intro" id="pages">'+
    (entries.length?'<div><h2>这一年，关于你。</h2><p>'+span+'，这一卷留下了<br>'+[photos.length?photos.length+" 张照片":"",memories.length?memories.length+" 段回忆":""].filter(Boolean).join("、")+'。</p></div>'+
      '<p class="quiet">按照片入册和回忆写下的月份排列，以北京时间为准。只收录仍在相册的照片和当前已展示的回忆。</p>':
      '<div><h2>还没有收录的篇章。</h2><p>这一年没有入册的照片或已展示的回忆。也可以只写一封信。</p></div>'+
      '<div class="page-actions">'+(year===latest?link(base+"/edit?section=photos","添加照片","outline","photo"):"")+link("/m/"+s.id,"回到纪念空间","quiet-button")+'</div>')+
    '</div>'+paging+
    (entries.length?'<nav class="book-spine" aria-label="年册月份">'+months.map(month=>'<a href="#month-'+month+'">'+month+' 月</a>').join("")+
      '<a href="#letter">书信</a><button type="button" hidden data-curate aria-pressed="false">挑选内容</button>'+
      '<button type="button" hidden data-bulk>清空选择</button></nav>':"")+
    chapters+
    '<section class="letter-page" id="letter"><span class="eyebrow">岁末手记</span><h2>给你的一封信</h2>'+
    '<div class="letter-compose" hidden><p class="quiet" id="letter-help">信件只在当前页面，离开后不保留。不会上传或发布到纪念空间。</p>'+
    '<div class="letter-prompts"><span>从一句话开始</span>'+["今年，我最想告诉你的是","有一天，我忽然想起","你教我的那件事"].map(prompt=>'<button type="button" data-prompt>'+prompt+'</button>').join("")+'</div>'+
    '<label class="field"><span>信的正文</span><textarea rows="7" maxlength="4000" autocomplete="off" spellcheck="false" aria-describedby="letter-help" placeholder="见字如面。"></textarea></label>'+
    '<div class="letter-tools"><span class="quiet" data-length></span><button type="button" class="button outline" data-letter-save>下载信件文本</button></div></div>'+
    '<p class="letter-output"></p><noscript>启用浏览器脚本后可以在这里写信、挑选内容。也可以直接使用浏览器打印年册。</noscript></section>'+
    '<section class="book-finish" hidden><h2>留一份纸本</h2><p data-book-count role="status"></p>'+
    '<p class="quiet">只打印本卷中选中的内容和写好的信。可在系统打印窗口选择另存为 PDF。文件不受空间权限保护，请妥善保存。</p>'+
    '<div class="page-actions"><button class="button primary" type="button" data-print>打印或存为 PDF</button>'+
    '<button class="button outline" type="button" data-review-book>预览纸本</button>'+
    '<a href="#pages" class="text-link">回到卷首</a></div><p role="alert" hidden data-book-error></p></section>'+
    '<div class="proof-actions" hidden><button type="button" data-resume class="button outline">返回编辑</button><button type="button" class="button primary" data-print>打印或存为 PDF</button></div>'+
    (example?'<div class="book-end">'+link("/login?next=create","创建自己的纪念空间","quiet-button","arrow")+'</div>':"")+'</div></article>';
}


function page(label, title, intro, content, kind = "") {
  return '<section class="shell page '+kind+'">'+dash(label)+'<h1>'+title+'</h1>'+(intro ? '<p class="intro">'+intro+'</p>' : "")+content+'</section>';
}

export function holdingPrivacy() {
  return page("开放前说明","隐私与使用","念归还在准备开放。现在可以阅读虚构示例，不需要登录，也没有收集家人资料的表单。",
    '<div class="prose"><h2>示例不是真实空间</h2><p>示例中的人物、照片和故事用于展示页面。不会保存点灯或回忆。</p>'+
    '<h2>正式开放后，由家人决定谁能看见</h2><p>新空间将默认私密。负责人可以发出带有效期的邀请，也可以撤销。如果选择公开，其他人和搜索引擎可能看到内容。</p>'+
    '<h2>什么时候可以提交真实资料？</h2><p>开放前，念归不会请你在此站留下联系方式、真实姓名或照片。正式开放时会公布运营联系、数据保留和删除说明。</p></div>'+
    '<div class="page-actions">'+link("/example/","看看虚构示例","outline","arrow")+'</div>',"narrow");
}

export function problem(title, message) {
  return page("念归 · MEMORA",h(title),h(message),link("/","回到念归","outline","back"),"narrow");
}

export function authProblem(title,message,email,returnTo) {
  return page("友间登录",h(title),h(message),link(h(returnTo||(email?"/spaces":"/login")),"返回念归","outline","back"),"narrow auth-page");
}

function authFolio(title,intro,content) {
  return '<div class="shell auth-folio family-edition"><section class="auth-content">'+dash("我的念归")+'<h1 data-auth-title tabindex="-1">'+title+'</h1><p class="intro" data-auth-intro>'+intro+'</p>'+content+'</section>'+
    '<figure class="auth-print"><div class="print-image"><img src="/assets/archive-table.webp" alt="" width="540" height="360"></div><figcaption><span>晚饭的时候 · 虚构示例</span><span class="print-number" aria-hidden="true">MEMORA / 01</span></figcaption></figure></div>';
}

export function pagesStart(api) {
  const feedback = '<p class="notice error" role="alert" tabindex="-1" hidden data-start-error></p><p class="quiet" role="status" data-start-status></p>';
  return authFolio("为想念留个地方","登录后即可创建私密纪念空间。受邀亲友凭链接就能访问。",
    '<div data-pages-start data-api="'+h(api)+'">'+feedback+
    '<form class="stack" hidden data-step="email">'+input("邮箱地址","email","","type=\"email\" required maxlength=\"254\" autocomplete=\"email\"")+button("发送登录验证码","primary","arrow")+'</form>'+
    '<div class="auth-choice" hidden data-start-frienden>'+link(api+"/auth/frienden/web","使用友间登录","outline","arrow")+'<p class="quiet">念归只申请你的已验证邮箱，不会读取聊天或通讯录。</p></div>'+
    '<form class="stack" hidden data-step="code">'+input("六位验证码","code","","inputmode=\"numeric\" autocomplete=\"one-time-code\" pattern=\"[0-9]{6}\" maxlength=\"6\" required")+button("登入念归","primary")+
    '<div class="page-actions"><button type="button" class="button outline" data-resend>重新发送</button><button type="button" class="button quiet-button" data-change>更换邮箱</button></div></form>'+
    '<div class="stack" hidden data-step="ready"><p>你已登录。可以直接打开「我的纪念空间」，或先创建一个仅自己可见的空间。</p>'+
    '<div class="page-actions">'+link("/spaces/","我的纪念空间","outline")+'<button type="button" class="button primary" data-new-space>创建纪念空间</button></div></div>'+
    '<form class="stack creation-form" autocomplete="off" hidden data-step="create">'+nameField({})+
    '<p class="quiet" hidden data-no-backup>'+noBackupNotice+'</p>'+
    '<p class="quiet" id="creation-recovery" hidden data-creation-recovery></p><div class="page-actions">'+button('<span data-create-submit>保存私密空间</span>',"primary","arrow")+
    '<button class="button outline" type="button" hidden data-check-creation>核对保存结果</button><a class="button quiet-button" href="/spaces/" target="_blank" rel="noopener" hidden data-review-directory>在新标签页核对空间</a></div>'+
    '<aside class="draft-note" aria-label="私人草稿" hidden data-start-draft><p class="quiet" data-draft-summary></p><div class="page-actions"><button class="button outline" type="button" data-open-draft>继续私人草稿</button>'+
    '<a class="button quiet-button" href="'+h(api)+'/spaces/new">管理已存草稿</a></div></aside>'+
    '<details class="saved-copy" hidden data-compare-draft><summary>核对已保存的私人草稿</summary><dl><dt>名字</dt><dd data-draft-name></dd><dt>年份</dt><dd data-draft-years></dd><dt>故事</dt><dd data-draft-story></dd></dl>'+
    '<button class="button outline" type="button" data-use-draft>改用已保存的草稿</button></details>'+
    creationExtras({},'<button class="button outline" type="button" data-save-draft>保存私人草稿</button>')+
    '</form>'+
    '<p class="form-help" data-start-fallback>'+link(api+"/login","改用备用登录页","quiet-button")+'</p></div>');
}

export function friendenLogin(next) {
  return authFolio(next?"为想念留个地方":"欢迎回到念归","使用友间账号创建和管理纪念空间。受邀亲友凭链接就能访问。",
    form("/auth/frienden/start",hidden("next",next?"create":"")+button("使用友间登录","primary","arrow"),'class="stack"')+
    '<p class="quiet">念归只申请你的已验证邮箱，不会读取聊天或通讯录。</p>');
}

export function friendenWeb(next,back) {
  return authFolio("使用友间登录","接下来将在友间确认授权。念归只读取你的已验证邮箱，不会读取聊天或通讯录。",
    form("/auth/frienden/start",hidden("entry","web")+hidden("next",next?"create":"")+button("前往友间授权","primary","arrow"),'class="stack"')+
    '<div class="page-actions">'+link(h(back),"返回念归","quiet-button")+'</div>');
}

export function friendenContinue(address,back) {
  return page("友间登录","即将打开友间","如果没有自动打开，可以手动继续。",
    '<div class="page-actions"><a class="button primary" data-frienden-continue href="'+h(address)+'">继续到友间</a>'+link(h(back),"返回念归","outline")+'</div>',"narrow auth-page");
}

function familyDirectory(description,content) {
  return '<div class="shell dashboard family-edition"><header class="directory-masthead">'+
    '<img class="still-life" src="/assets/windowsill-small.webp" alt="" width="720" height="480">'+
    '<div><span class="directory-imprint" aria-hidden="true">Family archive</span>'+
    '<h1>我的纪念空间</h1><p>'+description+'</p></div></header><div class="directory-body">'+content+'</div></div>';
}

const reviewFilter='<button type="button" class="review-filter" aria-pressed="false" hidden data-review-filter>'+icon("moderation")+'只看待审核</button>';


export function pagesDirectory(api) {
  return familyDirectory("这里是你负责或协管的空间。可以按名字或年份查找。",
    '<div data-pages-directory data-api="'+h(api)+'">'+
    '<p class="notice error" role="alert" tabindex="-1" hidden data-directory-error></p><p class="quiet" role="status" data-directory-status></p>'+
    '<div class="page-actions" hidden data-directory-actions>'+reviewFilter+link("/start/?next=create","创建空间","primary","plus")+
    '<button class="button quiet-button" type="button" data-directory-logout>退出登录</button></div>'+
    '<section class="space-search" aria-label="查找空间" hidden data-directory-search>'+
    '<label class="field"><span>查找空间</span><input type="search" placeholder="输入名字或年份" maxlength="80" autocomplete="off"></label><p class="quiet" role="status" data-directory-match></p></section>'+
    '<div hidden data-directory-content></div><div class="page-actions"><button class="button outline" hidden type="button" data-directory-retry>重新加载目录</button>'+
    link(api+"/spaces","打开原管理目录","quiet-button")+link(api+"/shared-device","离开共享设备","quiet-button")+'</div></div>');
}

export function pagesStory(api) {
  return authFolio("整理纪念故事","可以从一个名字、一件小事开始。不用一次写完。",
    '<div data-pages-story data-api="'+h(api)+'"><p class="quiet" role="status" data-story-status>正在核对管理权限。</p>'+
    '<p class="notice error" role="alert" tabindex="-1" hidden data-story-error></p>'+
    '<form method="post" class="stack" hidden><p class="quiet" data-story-audience></p>'+fields({})+
    '<p class="quiet" data-draft-explanation>只想先留一份文字，可以另存私人草稿。更新纪念页正文不会覆盖这份草稿。</p>'+
    '<details class="saved-copy" hidden data-story-conflict><summary>核对服务器已保存的版本</summary><dl><dt>名字</dt><dd data-current="name"></dd><dt>年份</dt><dd data-current="years"></dd><dt>故事</dt><dd data-current="story"></dd></dl>'+
    '<div class="page-actions"><button class="button outline" type="button" data-use-current>改用已保存的版本</button><label><input type="checkbox" data-confirm-version> 我已核对，使用我的版本</label></div></details>'+
    '<details class="saved-copy" hidden data-story-draft-comparison><summary>核对私人草稿</summary><dl><dt>名字</dt><dd data-draft-name></dd><dt>年份</dt><dd data-draft-years></dd><dt>故事</dt><dd data-draft-story></dd></dl>'+
    '<button type="button" class="button outline" data-use-story-draft>改用这份私人草稿</button></details>'+
    '<div class="page-actions">'+button("更新纪念页正文","primary","arrow")+'<button type="button" class="button outline" data-save-story-draft>保存私人草稿</button></div></form>'+
    '<aside class="draft-note" hidden data-story-draft><p class="quiet">还有一份仅自己可见的私人草稿。更新正文不会覆盖它。</p><button class="button outline" type="button" data-open-story-draft>继续私人草稿</button></aside>'+
    '<div class="page-actions"><a class="button outline" hidden data-story-full>打开完整管理页</a>'+link("/spaces/","返回我的纪念空间","quiet-button")+'</div></div>');
}

export function pagesSharing(api) {
  return page("亲友邀请","邀请亲友","生成邀请不会将空间设为公开。拿到有效链接的人无需注册，即使链接是别人转发的，也能打开。请只发给信任的亲友。",
    '<div data-pages-sharing data-api="'+h(api)+'"><p class="quiet" role="status" data-invite-progress></p><p class="notice error" role="alert" tabindex="-1" hidden data-invite-problem></p>'+
    '<button class="button outline" type="button" hidden data-recheck-invites>重新核对邀请</button>'+
    '<section hidden data-share-space><h2 data-share-name></h2><section class="sharing-review" aria-labelledby="sharing-review-title">'+
    '<h3 id="sharing-review-title">发出之前，先看看</h3><p class="quiet" data-sharing-audience></p>'+
    '<p class="quiet" hidden data-public-hint>撤销邀请不会关闭公开地址；如需一起关闭，请用「核对并停止访客访问」。</p>'+
    '<div class="page-actions"><a class="button outline" target="_blank" rel="noopener noreferrer" data-sharing-preview>预览亲友看到的页面（新标签页）'+icon("arrow")+'</a></div>'+
    '<p class="quiet">预览不生成邀请。回来后，已填写的备注和有效期仍在。</p></section>'+
    '<div class="sharing-stop" hidden data-sharing-stop><p class="quiet">如果链接被误转，可以一次撤销所有邀请；公开地址也会一起关闭。下一步先核对，不会立即停止访问。</p><a class="text-link" data-stop-visitors>核对并停止访客访问</a></div>'+
    '<section class="invite-result share-ready" hidden data-share-result><h3 tabindex="-1">可发给亲友的邀请</h3><p class="quiet" data-share-expiry></p>'+
    '<label class="field"><span>邀请链接</span><input readonly spellcheck="false" autocomplete="off" id="pages-share-address"></label><div class="page-actions" data-share-tools>'+
    shareTools("pages-share-address",{copy:"复制邀请链接",confirmation:"邀请链接已复制",share:"发给亲友",title:"念归 · 亲友邀请"})+'</div></section>'+
    '<form method="post" class="stack" data-invite-compose>'+input("邀请备注 · 仅你可见","label","",'maxlength="40" placeholder="例如：家人群"')+inviteDuration(7)+
    '<p class="quiet" id="invite-compose-note" hidden data-compose-note></p><div class="page-actions">'+button('<span data-compose-action>生成邀请链接</span>',"primary","plus")+
    '<button type="button" class="button quiet-button" data-refresh-invites>刷新列表</button><button type="button" class="button outline" hidden data-new-invitation>核对完毕，准备新邀请</button></div></form>'+
    '<section class="subsection"><h3>有效邀请</h3><div data-invite-list></div></section>'+
    '<details class="manage-fold" hidden data-expired-invites><summary>最近到期的邀请 <span data-expired-count></span></summary>'+
    '<p class="quiet">最多展示最近 30 天内到期的 20 条邀请。旧邀请不能再打开。</p><div data-expired-list></div></details>'+
    '<template data-renew-expiry>'+inviteDuration(7)+'</template></section>'+
    '<div class="page-actions"><a class="button outline" hidden data-share-settings>打开完整权限管理</a>'+link("/spaces/","返回我的纪念空间","quiet-button")+'</div></div>',"narrow family-edition");
}

export function login({email, phase, next, error, sent, development, rehearsal, frienden, canContinue, wait=0, exhausted=false, expired=false, syntheticCode, syntheticEmails}) {
  const tail = hidden("next",next)+hidden("continue_in_browser","yes");
  const dev = rehearsal ? '<small class="quiet">请使用验收邮箱，不会发送真实邮件。</small>' : development ? '<small class="quiet">当前是本地预览。验证码显示在运行服务的终端里，不会发送邮件。</small>' : "";
  if (phase === "verify") {
    return authFolio(expired?"重新获取验证码":rehearsal?"输入验收验证码":"查看你的邮箱",expired?"这次登录的验证码已失效。可以直接为 <strong>"+h(email)+"</strong> 重新获取，不需要再填写邮箱。":
      rehearsal?(syntheticCode?"输入下方的合成验证码。不发送邮件。":"请在验收终端查看六位验证码，10 分钟内有效。") :"用发往 <strong>"+h(email)+'</strong> 的最新六位验证码，发送后 10 分钟内有效。',
      notice(error,"error")+(sent?notice(rehearsal?"验证码已生成，不会寄出邮件。":"验证码已发出。如果没有收到，也可以看看垃圾邮件。"):"")+
      (syntheticCode&&!exhausted?'<p class="synthetic-code">合成验证码：<code>'+h(syntheticCode)+'</code></p>':"")+
      (exhausted?(expired?"":'<p class="quiet">请重新发送验证码后再继续。</p>'):form("/login/verify",tail+hidden("email",email)+input("六位验证码","code","","required inputmode=\"numeric\" pattern=\"[0-9]{6}\" maxlength=\"6\" autocomplete=\"one-time-code\"")+button("登入念归","primary","arrow"),'class="stack"'))+
      '<div class="form-help">'+form("/login/send",tail+hidden("email",email)+button("重新发送",exhausted?"primary":"quiet-button"),'data-resend-wait="'+wait+'"')+'<a href="/login?change=1'+(next?"&amp;next=create":"")+'">更换邮箱</a></div>'+dev);
  }
  return authFolio(next?"为想念留个地方":"欢迎回到念归","用邮箱登录即可创建、管理纪念空间，不用设置密码。",
    notice(error,"error")+(syntheticEmails?'<p class="quiet">验收账号：<code>'+syntheticEmails.map(h).join('</code>、<code>')+'</code>。不要使用真实邮箱。</p>':"")+(canContinue?'<p>'+link("/login/code",canContinue==="resend"?"为原邮箱重新获取验证码":"继续输入验证码","outline","arrow")+'</p>':"")+form("/login/send",tail+input("邮箱地址","email",email,'type="email" required maxlength="254" autocomplete="email" placeholder="name@example.com"')+button("发送登录验证码","primary","arrow"),'class="stack"')+
    (frienden?'<div class="auth-choice">'+form("/auth/frienden/start",tail+button("使用友间登录","outline","arrow"))+'<p class="quiet">念归只申请你的已验证邮箱，不会读取聊天或通讯录。</p></div>':"")+
    '<p class="form-help">受邀访客不用登录，请直接打开亲友发给你的邀请链接。</p>'+dev);
}

export function dashboard(items, email, message, incoming = [], frienden, {shared=[],requests=[]} = {}) {
  const filter = items.length+shared.length>=2 ? '<section class="space-search" hidden data-space-search aria-label="查找空间">'+
    '<label class="field"><span>查找空间</span><input type="search" maxlength="80" placeholder="输入名字或年份" aria-describedby="space-search-help" autocomplete="off"></label>'+
    '<p class="quiet" id="space-search-help">只查找你负责或协管的空间。</p><p role="status" class="quiet" data-space-search-status></p></section>' : '';
  function manageLink(s,shared=false) {
    const edit="/spaces/"+s.id+"/edit";
    const action=(path,title,style)=>'<a class="button '+style+'" href="'+path+'" aria-label="'+title+'：'+h(s.name)+'">'+title+'</a>';
    return '<div class="page-actions">'+action(edit,shared?"打开协管空间":"管理","outline")+
      action(edit+"?section=photos","整理相册","quiet-button")+(shared?"":action(edit+"?section=details","编辑故事","quiet-button")+
      action(edit+"?section=sharing","邀请亲友","quiet-button")+action("/spaces/"+s.id+"/yearbook","岁末年册","quiet-button"))+'</div>';
  }
  return familyDirectory("这里是你负责或协管的空间。私密空间不会被搜索引擎收录。",
    notice(message)+'<div class="page-actions">'+reviewFilter+link("/spaces/new","创建空间","primary","plus")+form("/logout",button("退出登录","quiet-button"))+'</div>'+
    (incoming.length ? '<section class="incoming"><h2>收到的交接请求</h2><ul class="space-list">'+incoming.map(item=>'<li><div><h3>家人发来的交接</h3><span class="quiet">有效至 '+date(item.expires)+'</span></div>'+link("/handover/"+item.id,"核对交接","outline","arrow")+'</li>').join("")+'</ul></section>':"")+
    (requests.length ? '<section class="incoming"><h2>收到的协管邀请</h2><ul class="space-list">'+requests.map(item=>'<li><div><h3>家人邀请你协管</h3><span class="quiet">有效至 '+date(item.expires)+'</span></div>'+link("/collaborate/"+item.id,"核对协管邀请","outline","arrow")+'</li>').join("")+'</ul></section>':"")+
    filter+
    (items.length ? '<section class="owned-spaces" data-space-group><h2>我负责的空间</h2><ul class="space-list">'+items.map(s=>'<li data-space-title="'+h(s.name)+'" data-space-years="'+h(s.years)+'"><div><span class="badge">'+icon(s.visibility==="public"?"globe":"lock")+(s.visibility==="public"?"公开":"私密")+'</span><h3><a href="/m/'+s.id+'">'+h(s.name)+'</a></h3><span class="quiet">'+h(s.years||"创建于 "+date(s.created))+'</span>'+
      (s.pending?'<a class="dashboard-queue" href="/spaces/'+s.id+'/edit?section=moderation">'+s.pending+' 条待审核回忆</a>':"")+'</div>'+manageLink(s)+'</li>').join("")+'</ul></section>' : (shared.length?"":'<div class="empty">'+icon("book")+'<h2>你还没有管理纪念空间</h2><p>先写下一个名字。照片和故事，可以慢慢补上。</p></div>'))+
    (shared.length?'<section class="shared-spaces" data-space-group><h2>与家人一起管理</h2><ul class="space-list">'+shared.map(s=>'<li data-space-title="'+h(s.name)+'" data-space-years="'+h(s.years)+'"><div><span class="badge">协管</span><h3>'+h(s.name)+'</h3>'+(s.years?'<span class="quiet">'+h(s.years)+'</span>':'')+(s.pending?'<a class="dashboard-queue" href="/spaces/'+s.id+'/edit?section=moderation">'+s.pending+' 条待审核回忆</a>':"")+'</div>'+manageLink(s,true)+'</li>').join("")+'</ul></section>':"")+
    '<p class="quiet account-note">当前账号：'+h(email)+' · <a href="/account/security">账号安全</a></p>'+
    (frienden?'<div class="auth-choice"><h2>登录方式</h2>'+(frienden.linked&&frienden.friendenOnly?'<p class="quiet">已绑定友间。请继续使用同一友间账号登录。</p>':frienden.linked?'<p class="quiet">已绑定友间；也可以继续使用邮箱验证码。</p>'+link("/account/frienden/unlink","解除友间绑定","outline"):
      '<p class="quiet">绑定后，下次可以直接使用友间登录。两个账号的已验证邮箱需要一致。</p>'+form("/auth/frienden/start",'<input type="hidden" name="mode" value="link">'+button("绑定友间","outline","arrow")))+'</div>':""));
}

export function friendenUnlink(email,{canConfirm,error}) {
  const base="/account/frienden/unlink";
  return page("账号安全","解除友间绑定","先用念归邮箱验证身份。完成后，友间不能再登录这个念归账号，但你仍可用邮箱验证码登录。",
    notice(error,"error")+'<p class="quiet account-note">验证码只会发往当前念归邮箱：<strong>'+h(email)+'</strong>。</p>'+
    '<p>当前浏览器会保持登录，其他浏览器会退出。纪念空间、协管和已发出的邀请不变。</p>'+
    form(base+"/send",button(canConfirm?"重新发送验证码":"发送解绑验证码","outline"),'class="page-actions"')+
    (canConfirm?form(base+"/confirm",input("解绑邮件中的六位验证码","code","",'inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required')+
      button("验证并解除绑定","danger-button"),'class="stack"'):"")+
    '<div class="page-actions">'+link("/spaces","保留绑定，返回我的空间","quiet-button","back")+'</div>',"narrow");
}

export function accountSecurity(email,others,message,error) {
  return page("我的念归","账号安全","管理念归的登录状态，不改变纪念空间的访问范围。",
    notice(message)+notice(error,"error")+'<p class="quiet">当前账号：'+h(email)+'</p><div class="prose"><h2>其他浏览器的登录</h2><p>'+ (others?"还有 "+others+" 个其他登录会话。":"目前没有其他登录会话。")+'同一个设备上的多个浏览器也可能分别登录。</p>'+ (others?'<details class="danger"'+(error?' open':'')+'><summary>让其他浏览器退出</summary><p>其他浏览器要重新验证后才能管理空间。当前浏览器会保留登录，访客邀请和已保存的内容不受影响。</p>'+form("/account/security/end-others",hidden("confirm","yes")+button("确认退出其他浏览器","danger-button"),"class=\"stack\"")+'</details>':"")+'</div><div class="page-actions">'+link("/spaces","回到我的空间","outline","back")+'</div>',"narrow");
}

export function sharedDevice({finished=false,error,webOrigin}={}) {
  return finished ? page("共享设备","已清除这个浏览器的访问权限","念归已退出登录，并清除了这个浏览器持有的邀请访问权限。",
    '<p class="quiet" data-cleared-browser>请关闭留有念归页面、回忆草稿或邀请消息的标签页。这不会撤回已提交的回忆，不能删除截图、下载或聊天里的原邀请。</p>'+
    (webOrigin?'<div hidden data-installed-clear-relay="'+h(webOrigin)+'/device-cleared/"></div>':"")+
    '<div class="page-actions">'+link("/","回到念归","outline","back")+'</div>',"narrow") :
    page("共享设备","离开共享设备？","如果接下来还有别人使用这个浏览器，可以结束这里的登录和受邀访问。",
      notice(error,"error")+'<div class="prose"><p>请先处理其他标签页中未保存的内容。清除后，仍打开的纪念页或管理页可能会自动关闭。</p><p>这不会让其他设备退出，也不会撤销之前发出的邀请。用原邀请仍可重新进入。</p><p>已提交的回忆会保留。清除后，这个浏览器不能再通过「我的回忆」撤回它们，如有需要，请联系空间负责人。</p></div>'+
      form("/shared-device",hidden("confirm","yes")+'<div class="page-actions">'+button("清除本浏览器访问权限","danger-button")+link("/privacy","先不清除","outline")+'</div>','class="stack"'),"narrow");
}

export function handoverProof(request,error) {
  const base = "/handover/"+request.id;
  return page("家庭交接","核对交接码","请向发起交接的亲友索取交接码。核对后，你可以先查看空间名称，再决定是否接手。",
    notice(error,"error")+form(base+"/verify",input("交接码","proof","","required maxlength=\"12\" autocapitalize=\"none\" spellcheck=\"false\"")+button("核对交接码","primary","arrow"),'class="stack"')+
    '<div class="page-actions handover-actions">'+form(base+"/decline",button("婉拒","quiet-button"))+link("/spaces","稍后决定","outline")+'</div>',"narrow");
}

export function handover(request,expires,approval) {
  const base = "/handover/"+request.id;
  return page("家庭交接","接手「"+h(request.name)+"」？","确认后，你将负责照片、回忆、访客邀请和访问设置。原负责人将失去管理权限，现有邀请也会失效。",
    '<p><strong>当前范围：'+(request.visibility==="public"?"公开":"私密")+'</strong>。接手不会改变此设置。故事、照片和回忆（含待审核）都会保留。</p>'+
    '<p class="quiet">原协管和待确认的协管邀请会失效，原负责人的私人草稿不会移交。如果家人仍要协管，请接手后重新邀请。</p>'+
    '<div class="page-actions handover-actions">'+form(base+"/accept",hidden("confirmation_until",expires)+hidden("confirmation_proof",approval)+button("确认接手","primary","arrow"))+form(base+"/decline",button("婉拒","quiet-button"))+link("/spaces","稍后决定","outline")+'</div>',"narrow");
}

export function collaboratorProof(request,error) {
  const base = "/collaborate/"+request.id;
  return page("家人协管","核对协管邀请","请向发起邀请的家人索取加入码。核对成功后，再决定是否加入。",
    notice(error,"error")+form(base+"/verify",input("协管加入码","proof","","required maxlength=\"12\" autocapitalize=\"none\" spellcheck=\"false\"")+button("核对加入码","primary","arrow"),'class="stack"')+
    '<div class="page-actions">'+form(base+"/decline",button("婉拒协管","quiet-button"))+link("/spaces","稍后决定","outline")+'</div>',"narrow");
}

export function confirmCollaboration(request,expires,approval) {
  const base = "/collaborate/"+request.id;
  return page("家人协管","协管「"+h(request.name)+"」？","加入以后，你可以整理相册、审核亲友留下的回忆。你不会接手这个空间。",
    '<p class="quiet">只有空间负责人可以管理邀请、公开范围、家庭交接、导出或删除空间。你可以随时退出协管。</p>'+
    '<div class="page-actions handover-actions">'+form(base+"/accept",hidden("confirmation_until",expires)+hidden("confirmation_proof",approval)+button("确认协管","primary","arrow"))+link("/spaces","稍后决定","outline")+'</div>',"narrow");
}

export function confirmTeamRemoval(s,member) {
  const base = "/spaces/"+s.id;
  const verb = member ? "撤销协管" : "退出协管";
  const description = member ? "将撤销 "+h(member.recipient)+" 的协管权限或待确认邀请。对方原来的管理页面也不能继续提交。" : "退出后，你将不再能整理相册或审核回忆。如果想再次加入，需要负责人重新邀请你。";
  return page("家人协管",verb+"？",description,
    '<p class="quiet">空间里已经保存的照片和回忆会保留。</p>'+
    form(member ? base+"/team/"+member.id+"/remove" : base+"/team/leave",hidden("confirm","yes")+'<div class="page-actions">'+button("确认"+verb,"danger-button")+link(base+'/edit'+(member?"?section=team":""),"暂不更改","outline")+'</div>','class="stack"'),"narrow");
}

function nameField(s) {
  return input("纪念的人 · 必填","name",s.name,'required maxlength="40" placeholder="姓名、称呼，或家人熟悉的名字"');
}

function extraFields(s) {
  return input("生卒年份 · 选填","years",s.years,'maxlength="30" placeholder="例如：1942–2023"',"不确定的话，可以留空。")+
    area("想留下的故事 · 选填","story",s.story,'maxlength="5000" rows="6" placeholder="从一个你还记得的片段写起，也可以以后再补。"');
}

function fields(s) { return nameField(s)+extraFields(s); }

function creationExtras(s,saveDraft) {
  return '<details class="creation-extras" data-creation-extras'+(s.years||s.story?' open':'')+'><summary>现在补充年份或故事</summary><div class="stack">'+
    extraFields(s)+'<p class="quiet">还没想好名字，也可以只保存草稿。草稿仅自己可见，保留 30 天，不会创建空间。</p>'+saveDraft+'</div></details>';
}

function draftNotice(stored, loaded, path, discard) {
  if (!stored) return "";
  return '<aside class="draft-note" aria-label="私人草稿"><strong>'+(loaded?"正在编辑私人草稿":"有一份私人草稿")+'</strong>'+
    '<p class="quiet">仅你可见，不会发布。保留至 '+date(stored.expires)+'。</p><div class="page-actions">'+
    (loaded?"":link(path,"继续这份草稿","outline","arrow"))+
    form(discard,hidden("draft_version",stored.version)+button("删除草稿","quiet-button"))+'</div></aside>';
}

function draftComparison(stored) {
  return '<details class="saved-copy" open><summary>查看另一份已保存的私人草稿</summary><dl><dt>名字</dt><dd>'+h(stored.name||"未填写")+'</dd><dt>年份</dt><dd>'+h(stored.years||"未填写")+'</dd><dt>故事</dt><dd>'+h(stored.story||"未填写")+'</dd></dl></details>';
}

function keepDraft(path, replacing,missing) {
  return '<button class="button outline" type="submit" formnovalidate data-keep-private-draft formaction="'+path+'">'+
    (replacing?"确认替换私人草稿":missing?"确认保存为新草稿":"保存私人草稿")+'</button>';
}

function privateDraftFeedback() {
  return '<p class="notice error" role="alert" tabindex="-1" hidden data-private-draft-error></p>'+
    '<details class="saved-copy" hidden data-private-draft-current><summary>查看另一份已保存的私人草稿</summary><dl>'+
    '<dt>名字</dt><dd data-draft-name></dd><dt>年份</dt><dd data-draft-years></dd><dt>故事</dt><dd data-draft-story></dd></dl></details>'+
    '<p class="quiet" role="status" data-private-draft-status></p>';
}

export function create({stored,loaded,status,error,entered,current,missing,ticket,noBackup} = {}) {
  const values = entered || loaded || {};
  const draftPath="/spaces/new/draft";
  return page("新建纪念空间","先写下一个名字","只有你能看到刚创建的空间。以后再决定要不要分享。",
    notice(error,"error")+notice(status)+
    (current?draftComparison(current):"")+
    form("/spaces/create",hidden("creation_ticket",ticket)+hidden("draft_version",values.version??"")+
      hidden("reviewed_draft",current?.version??"")+privateDraftFeedback()+nameField(values)+
      (noBackup?'<p class="quiet">'+noBackupNotice+'</p>':"")+
      '<p class="notice error" role="alert" tabindex="-1" hidden data-create-error></p><div class="page-actions">'+
      button("保存私密空间","primary","arrow")+link("/spaces","返回","quiet-button")+
      '<a class="button outline" href="/spaces" target="_blank" rel="noopener" hidden data-create-review>在新标签页核对</a></div><p class="quiet" role="status" data-create-status></p>'+
      creationExtras(values,keepDraft(draftPath,Boolean(current),missing)),'class="stack creation-form" data-guard-draft data-create-form'+(entered?' data-unsaved':""))+
    draftNotice(stored,loaded,"/spaces/new?draft=open",draftPath+"/discard"),"narrow family-edition");
}

export const memorialAlbumPreviewSize = 6;

function photoList(photos, base, manage, preview, {fromSheet=false}={}) {
  const move = (photo, neighbor, up) => neighbor ? form(manage.base+'/photos/'+photo.id+'/move',
    hidden("direction",up?"up":"down")+hidden("neighbor",neighbor.id)+'<button type="submit" class="button quiet-button" aria-label="'+(up?"上移":"下移")+'：'+h(photo.caption||"这张照片")+'">'+(up?"上移":"下移")+'</button>') : "";
  return '<ul class="photo-grid'+(photos.length===1?" single-print":"")+(manage?" managed-photos":"")+'">'+photos.map((p,i)=>{
    const draft = manage?.photoDraft?.id===p.id ? manage.photoDraft : null;
    const name = p.caption || "查看第 "+(i+1)+" 张纪念照片";
    const description = p.description && p.description!==p.caption ? p.description : "";
    const position=i+1;
    const reorder=manage?.orderProof?'<details class="photo-position"><summary aria-label="移动到指定位置：第 '+position+' 张">移动到指定位置</summary>'+
      form(manage.base+'/photos/'+p.id+'/move',hidden("order_proof",manage.orderProof)+
        '<label class="field"><span>目标位置 · 第 1 到 '+photos.length+' 张</span><input type="number" inputmode="numeric" name="position" min="1" max="'+photos.length+'" required value="'+position+'"></label>'+
        button("保存位置","outline"),'class="stack"')+'</details>':"";
    return '<li id="photo-'+p.id+'"'+(manage?' tabindex="-1"':"")+'><figure><a '+(manage?'':'id="print-'+p.id+'" ')+'href="'+(preview||base)+'/album/'+p.id+(fromSheet?'?from=album':'')+'"'+
    (description?' aria-label="'+h(name)+'" aria-describedby="picture-'+p.id+'"':"")+'><img src="'+(p.asset?"/assets/"+p.asset:base+'/photo/'+p.id+(p.preview?'?size=preview':''))+'" alt="'+h(description || name)+'" loading="lazy" decoding="async"></a>'+
    (p.caption||manage?'<figcaption>'+(manage?'<span><span class="print-number managed-print-number" data-photo-position="'+position+'">第 '+position+' 张</span><span data-photo-caption>'+h(p.caption||"没有说明")+'</span></span>':h(p.caption))+(manage&&p.cover?'<span class="badge">封面</span>':"")+'</figcaption>':"")+'</figure>'+
    (description?'<span id="picture-'+p.id+'" hidden>'+h(description)+'</span>':"")+
    (manage ? '<div class="photo-tools">'+
      '<details class="photo-note"'+(draft?' open':"")+'><summary>编辑说明与描述</summary>'+
      (draft?.conflict?'<div class="saved-copy photo-saved"><p><strong>目前已保存</strong></p><dl><dt>照片说明</dt><dd>'+h(p.caption||"未填写")+'</dd><dt>画面描述</dt><dd>'+h(p.description||"未填写")+'</dd></dl></div>':"")+
      form(manage.base+'/photos/'+p.id+'/caption',hidden("text_proof",draft?.textProof??p.textProof)+
        input("照片说明 · 可选","caption",draft?.caption??p.caption,'maxlength="120"',"例如：搬来新家那天。会显示在照片下方。")+
        area("画面描述 · 可选","description",draft?.description??p.description,'maxlength="220" rows="2"',"例如：三位家人坐在窗边，桌上摆着一壶茶。用于朗读，也可在大图页展开。")+
        button(draft?.conflict?"以我的版本保存":"保存照片文字","outline"),'class="stack"')+'</details>'+
      move(p,photos[i-1],true)+move(p,photos[i+1],false)+(!p.cover?link(manage.base+'/photos/'+p.id+'/cover',"预览设为封面","quiet-button"):"")+
      link(manage.base+'/photos/'+p.id+'/delete',"移除照片","quiet-button")+reorder+'</div>' : "")+'</li>';
  }).join("")+'</ul>';
}

export function confirmPhotoRemoval(s, photo, {expires,proof,message}) {
  const base = "/spaces/"+s.id;
  const back = base+"/edit?section=photos#photo-"+photo.id;
  const consequence = photo.cover ? (photo.next ? (photo.next.caption ? '移除后，「'+h(photo.next.caption)+'」会成为新封面。' : '移除后，剩余照片中排在最前的那张会成为新封面。') : '移除后，纪念空间将没有封面照片。') : '';
  return page("整理相册","移除这张照片？","移除后，亲友将不能再从纪念空间打开它。此操作不可恢复。",
    notice(message,"error")+(photo.cover?'<p class="quiet">这张照片是当前封面。'+consequence+'</p>':'')+
    '<figure class="album-photo removal-print"><img src="/m/'+s.id+'/photo/'+photo.id+'" alt="'+h(photo.description||photo.caption||"要移除的照片")+'">'+
    (photo.caption?'<figcaption>'+h(photo.caption)+'</figcaption>':"")+'</figure>'+
    form(base+'/photos/'+photo.id+'/delete',hidden("remove","yes")+hidden("confirmation_until",expires)+hidden("confirmation_proof",proof)+'<div class="page-actions">'+button("确认移除","danger-button")+link(back,"保留照片","outline")+'</div>','class="stack"'),"narrow");
}

function memorialPrint(base,cover,caption) {
  const media = cover.asset?"/assets/"+cover.asset:base+"/photo/"+cover.id;
  return '<figure class="memorial-print"><div class="print-image"><picture>'+
    (cover.coverImage&&cover.preview?'<source media="(max-width: 560px)" srcset="'+media+'?size=preview 1x, '+media+'?size=cover 2x">':'')+
    '<img src="'+media+(cover.coverImage?'?size=cover':'')+'"'+(cover.smallAsset?' width="1440" height="960" srcset="/assets/'+cover.smallAsset+' 720w, '+media+' 1440w" sizes="(max-width: 720px) 100vw, 70vw"':'')+' alt="'+h(cover.description||cover.caption||"纪念空间封面照片")+'" fetchpriority="high"></picture></div><figcaption><span>'+h(cover.caption||caption)+'</span><span class="print-number" aria-hidden="true">PL. 01</span></figcaption></figure>';
}

export function reviewCover(s,{photo,scope},{expires,proof,message}) {
  const base = "/spaces/"+s.id, back = base+"/edit?section=photos#photo-"+photo.id;
  const audience = scope==="public"?"确认后，所有人打开公开纪念页时都会看到这张封面。":
    scope==="restricted"?"目前空间已暂停分享，只有负责人可看到封面。恢复分享后，获准访问的亲友也会看到。":"确认后，有权访问这个私密空间的亲友会看到这张封面。";
  return '<section class="shell contact-album cover-review" aria-labelledby="cover-review-title">'+dash("整理相册")+'<h1 id="cover-review-title">预览纪念页封面</h1>'+
    notice(message,"error")+'<p class="intro">'+(photo.cover?"这张照片已经是当前封面，没有替换其他照片。":audience+" 预览不会保存，也不会更改相册顺序。")+'</p>'+
    '<div class="remembrance-header edition-cover has-cover cover-sample" aria-label="纪念页首屏预览"><div class="memorial-identity">'+dash(scope==="public"?"公开纪念空间":"私密纪念空间")+
    '<p class="cover-sample-name">'+h(s.name)+'</p>'+(s.years?'<p class="years">'+h(s.years)+'</p>':'')+'</div><div class="edition-image">'+memorialPrint("/m/"+s.id,photo,"封面照片")+'</div></div>'+
    '<div class="page-actions">'+link(back,"返回相册", "outline","back")+(photo.cover?'':form(base+'/photos/'+photo.id+'/cover',
      hidden("confirm","yes")+hidden("confirmation_until",expires)+hidden("confirmation_proof",proof)+button("确认更换封面","primary")))+'</div></section>';
}

export function albumSheet(s,photos,{example=false,preview,publish}={}) {
  const base = example?"/example":"/m/"+s.id, navigation = preview||base;
  return (preview?previewBar(s,publish,preview):"")+'<section class="shell contact-album album-edition album-sheet" aria-labelledby="album-title"><header class="contact-header">'+
    '<div>'+dash(example?"虚构示例 / CONTACT SHEET":"纪念相册 / CONTACT SHEET")+'<h1 id="album-title">'+h(s.name)+'的相册</h1></div>'+link(navigation+'#album',"返回纪念页","outline","back")+'</header>'+
    '<p class="quiet album-sheet-count">'+(photos.length?"共 "+photos.length+" 张照片。选择一张，便可打开大图。":"这里还没有照片。")+'</p>'+
    (photos.length?photoList(photos,base,false,preview,{fromSheet:true}):"")+'</section>';
}

export function album(s, photos, index, {example=false,preview,publish,fromSheet=false} = {}) {
  const base = example ? "/example" : "/m/"+s.id, navigation = preview || base, photo = photos[index];
  const trail = fromSheet?'?from=album':'';
  const back = navigation+(fromSheet || index>=memorialAlbumPreviewSize?'/album':'')+'#print-'+photo.id;
  const image = photo.asset?"/assets/"+photo.asset:base+"/photo/"+photo.id;
  const numbering = "第 "+(index+1)+" 张 / 共 "+photos.length+" 张";
  const turn = (neighbor, label, direction, art) => neighbor ?
    '<a class="button outline album-turn" data-album-'+direction+' href="'+navigation+'/album/'+neighbor.id+trail+'">'+(direction==="previous"?icon(art):"")+label+(direction==="next"?icon(art):"")+'</a>' : '<span aria-hidden="true"></span>';
  return (preview?previewBar(s,publish,preview):"")+'<section class="shell contact-album album-edition album-plate" aria-labelledby="album-title"><header class="contact-header">'+
    '<div>'+dash(example?"虚构示例 / PLATE":"纪念相册 / PLATE")+'<h1 id="album-title">'+h(s.name)+'</h1></div>'+link(back,"返回相册","outline","back")+'</header>'+
    '<nav class="contact-turns" aria-label="翻阅照片" data-album-turns>'+turn(photos[index-1],"上一张","previous","back")+
    '<p>'+numbering+'</p>'+turn(photos[index+1],"下一张","next","arrow")+'</nav>'+
    '<figure class="contact-print"><div class="contact-window" data-album-swipe><img src="'+image+'" alt="'+h(photo.description||photo.caption||"第 "+(index+1)+" 张纪念照片")+'" fetchpriority="high" data-album-image'+(photo.preview?' data-album-preview="'+image+'?size=preview"':'')+'></div>'+
    '<figcaption><span class="print-number" aria-hidden="true">PL. '+String(index+1).padStart(2,"0")+'</span><span>'+h(photo.caption||"未添加照片说明")+'</span></figcaption></figure>'+
    '<div class="contact-recovery" hidden data-album-recovery><p class="quiet" role="status" data-album-status></p><button type="button" class="button outline" data-album-retry>重新加载大图</button></div>'+
    (photo.description && photo.description!==photo.caption?'<details class="photo-description"><summary>画面描述</summary><p>'+h(photo.description)+'</p></details>':"")+
    (photos.length>1?'<p class="album-gesture-hint quiet" data-album-hint hidden>在照片上左右滑动，或用上方按钮翻页。</p>':"")+
    (!example&&!preview?'<div class="contact-feedback">'+link(base+'/album/'+photo.id+'/report'+trail,"反馈这张照片","outline")+'</div>':"")+'</section>';
}

function feedbackForm(action, ticket, reason, photo=false) {
  return form(action,hidden("report_ticket",ticket)+area("说明问题","reason",reason,'required maxlength="1000" rows="3" autocomplete="off"')+
    '<p class="notice error" role="alert" tabindex="-1" hidden data-report-error></p><div class="page-actions">'+button("提交反馈","outline")+'<span class="quiet" role="status" data-report-status></span></div>',
    'class="stack" autocomplete="off" data-report-form'+(photo?' data-photo-feedback':''));
}

export function photoFeedback(base,id,photo,{ticket,reason,error,reported,fromSheet=false}={}) {
  const album = base+'/album/'+id;
  const trail = fromSheet?'?from=album':'';
  let content = error?notice(error,"error"):"";
  if (reported) {
    content = notice("反馈已提交给念归。你不需要重复提交。");
  } else if (photo) {
    content += (photo.caption?'<p class="quiet photo-report-caption">照片说明：'+h(photo.caption)+'</p>':"")+
      '<p class="quiet">反馈会关联这张照片，不用另写编号。只有念归处理人员能看到反馈，不会显示给空间负责人或其他访客。请不要填写证件或联系方式。</p>'+
      feedbackForm(album+"/report"+trail,ticket,reason,true);
  } else {
    if (!error) content += '<p class="quiet">这张照片已无法打开。你仍可以向念归反馈这个纪念空间的问题。</p>';
    if (reason) content += area("未提交的说明，可复制","saved_reason",reason,'readonly rows="3" autocomplete="off"');
  }
  const back = photo?link(album+trail,"返回照片","outline","back"):link(base+"?feedback=space#report","返回纪念空间反馈","outline","back");
  return page("纪念相册","反馈这张照片",photo&&!reported?"如果这张照片涉及隐私、未经同意公开，或有其他问题，可以告诉念归。":"",
    '<div id="report" class="stack">'+content+'<div class="page-actions">'+back+'</div></div>',"narrow");
}

export function albumUnavailable(s,preview,fromSheet=false) {
  return page("纪念相册","这张照片暂时无法打开。","相册可能更新了，你可以回去看看其他照片。",link((preview||"/m/"+s.id)+(fromSheet?"/album":"#album"),"返回相册","outline","back"),"narrow");
}

function previewBar(s,publish,preview) {
  const title = publish?"公开后预览":"访客预览";
  const overview = preview.endsWith("/overview");
  return '<aside class="visitor-preview" aria-label="'+title+'"><div class="shell preview-inner"><div><strong>'+title+'</strong><p>'+
    (publish?"这里只模拟公开后的页面。预览本身不会公开、分享或被收录。":"这里只展示访客可见的内容，不会改变访问权限。")+
    '</p></div>'+link("/spaces/"+s.id+"/edit"+(overview?"":"?section=sharing"),overview?"返回空间概览":"返回访问与邀请","outline","back")+'</div></aside>';
}

export function confirmPublic(s, counts, expires, proof, {stale=false}={}) {
  const base = "/spaces/"+s.id;
  return page("确认可见范围",stale?"这次没有公开空间":"公开纪念空间？","任何人都能打开公开空间，不需要邀请。页面可能被搜索引擎收录，也可能被他人转发或保存。",
    (stale?notice("原确认已失效，空间仍是私密的。请核对下面最新的内容清单，再决定是否公开。","error"):"")+
    '<section class="public-review" aria-labelledby="public-review-title"><h2 id="public-review-title">本次会公开</h2><dl>'+
    '<div><dt>纪念的人</dt><dd>'+h(s.name)+(s.years?' <span class="quiet">（'+h(s.years)+'）</span>':"")+'</dd></div>'+
    '<div><dt>生平故事</dt><dd>'+(s.story?"目前已保存的全文":"尚未填写")+'</dd></div>'+
    '<div><dt>相册</dt><dd>'+counts.photos+' 张照片'+(counts.photos?"，包括说明和画面描述":"")+'</dd></div>'+
    '<div><dt>已展示回忆</dt><dd>'+counts.published+' 段</dd></div></dl>'+
    '<a class="button outline" href="'+base+'/preview/public" target="_blank" rel="noopener">预览公开后的页面（新标签页）</a></section>'+
    '<section class="public-withheld" aria-labelledby="public-withheld-title"><h2 id="public-withheld-title">仍不公开</h2><dl>'+
    '<div><dt>待审核回忆</dt><dd>'+counts.pending+' 段</dd></div><div><dt>暂停展示的回忆</dt><dd>'+counts.hidden+' 段</dd></div></dl>'+
    '<p class="quiet">未展示的回忆不会出现在公开纪念页。私人草稿、邀请与其备注、反馈也不会公开。</p></section>'+
    '<div class="public-after"><h2>公开之后</h2><p>新保存的照片和故事会对外展示；待审核或已暂停的回忆，只有家人明确通过或恢复展示后才会公开。</p>'+
    '<p>之后可改回私密，但念归无法收回外部副本，也不能让搜索引擎立即删除已有记录。</p></div>'+
    form(base+'/visibility',hidden("visibility","public")+hidden("confirmation_until",expires)+hidden("confirmation_proof",proof)+'<div class="page-actions">'+button("确认公开","primary")+link(base+'/edit?section=sharing',"先不公开","outline")+'</div>','class="stack"'),"narrow");
}

const workspaceTabs = [
  ["overview","空间概览","overview"],["details","名字与故事","book"],["photos","相册","photo"],
  ["moderation","回忆审核","moderation"],["sharing","访问与邀请","sharing"],["team","家人协管","team"],
  ["handover","家庭交接","handover"],["data","导出与删除","data"],
];


function workspaceAccess(s,{totals,restricted,pilot},base,href) {
  const active = totals.invites, isPublic = s.visibility==="public"&&!pilot&&!restricted;
  const title = restricted?"分享已暂停":isPublic?"任何人都能访问":active?"受邀亲友可以访问":"没有有效的亲友邀请";
  const detail = restricted?"目前只有负责人能访问。故事、照片和回忆仍保留。":
    isPublic?"知道网址的人无需邀请即可访问，也可能从搜索结果找到这个空间。":
    active?"目前有 "+active+" 条有效邀请。拿到有效链接的人都能打开，包括收到转发的人。":"目前只有你和已加入的协管可以访问。";
  return '<section class="workspace-access" aria-labelledby="workspace-access-title"><div><span class="access-mark">'+
    icon(isPublic?"globe":"lock")+'</span><div><h2 id="workspace-access-title">'+title+'</h2><p>'+detail+'</p></div></div>'+
    (restricted?'':'<div class="page-actions">'+link(href("sharing"),isPublic?"管理公开地址":active?"管理邀请":"邀请亲友","primary","sharing")+
      link(base+"/preview/overview","预览亲友看到的页面","quiet-button")+'</div>')+'</section>';
}


function workspaceOverview(s, options, href) {
  const {totals,role,cover,stored}=options;
  const owner=role==="owner";
  const excerpt=Array.from(s.story?.trim()||"");
  const summary=excerpt.slice(0,62).join("")+(excerpt.length>62?"…":"");
  const row=(key,label,note,art,address=href(key))=>'<li>'+icon(art)+
    '<span><a href="'+address+'">'+label+'</a><small>'+h(note)+'</small></span>'+icon("arrow")+'</li>';
  const moderation=row("moderation",totals.pending?"审核回忆 · "+totals.pending+" 条待审核":"亲友回忆",
    totals.pending?"亲友写下了回忆，核对后再决定是否展示。":"暂无待审核的回忆。","moderation");
  return '<div class="workspace-overview"><h2>'+(owner?"整理纪念空间":"与你的家人一起整理")+'</h2>'+
    (owner?"":'<p class="quiet">你可以整理相册和审核回忆。分享与空间设置由负责人管理。</p>')+
    '<ul class="workspace-index">'+(totals.pending?moderation:"")+
    (owner&&stored?row("details","继续私人草稿","仅自己可见，尚未更新纪念页。","book",href("details")+"&amp;draft=open"):"")+
    row("photos",totals.photos?"整理相册 · "+totals.photos+" 张":"添加封面照片",
      cover?cover.caption||"更换封面、整理顺序或补充照片说明。":"第一张照片会成为封面，以后可以更换。","photo")+
    (owner?row("details",summary?"编辑故事":"写下故事",summary||"从一句常说的话，或一件小事写起。","book"):"")+
    (!totals.pending?moderation:"")+'</ul></div>'+
    (owner?annualLink("/spaces/"+s.id+"/yearbook")+workspaceAccess(s,options,"/spaces/"+s.id,href):link("/spaces/"+s.id+"/team/leave","退出协管","quiet-button"));
}


export function storyAudience(scope) {
  return scope==="public" ? "公开空间：更新后，任何人都能看到正文，也可能被搜索引擎收录。" :
    scope==="restricted" ? "分享已暂停：目前只有负责人能看到更新后的正文。" :
    "私密空间：更新后，仅负责人、协管和持有效邀请的亲友能看到正文。";
}

function workspaceDetails(s, {draft,conflict,draftRevision,stored,loaded,draftConflict,draftMissing,restricted,storyScope,storyAudienceChanged}, base, href) {
  const stale = loaded && !draft && loaded.revision!==s.revision;
  const values = draft || loaded || s;
  const saved = conflict || stale ? '<details class="saved-copy" open><summary>查看服务器上已保存的版本</summary><dl><dt>名字</dt><dd>'+h(s.name)+'</dd><dt>年份</dt><dd>'+h(s.years||"未填写")+'</dd><dt>故事</dt><dd>'+h(s.story||"未填写")+'</dd></dl></details>' : "";
  return '<p class="quiet">私人草稿只留给自己，不会更新纪念页。</p>'+
    draftNotice(stored,loaded,href("details")+"&draft=open",base+"/draft/discard")+
    (stale?'<p class="quiet">保存草稿之后，空间正文有过变化。请核对已保存的版本，再决定如何更新正文。</p>':"")+
    saved+(draftConflict?draftComparison(draftConflict):"")+
    form(base+'/edit',hidden("revision",draftRevision??loaded?.revision??s.revision)+hidden("story_scope",storyScope)+
      hidden("draft_version",values.version??"")+hidden("reviewed_draft",draftConflict?.version??"")+
      '<p class="notice error" role="alert" tabindex="-1" hidden data-story-error></p>'+
      '<p class="quiet" data-story-audience>'+storyAudience(restricted?"restricted":s.visibility)+'</p>'+
      '<details class="saved-copy" hidden data-story-current><summary>查看服务器上已保存的版本</summary><dl><dt>名字</dt><dd data-story-name></dd><dt>年份</dt><dd data-story-years></dd><dt>故事</dt><dd data-story-body></dd></dl></details>'+
      privateDraftFeedback()+fields(values)+
      '<div class="page-actions">'+button(storyAudienceChanged?"核对范围后更新正文":conflict?"确认保存为新版本":"保存修改","primary")+keepDraft(base+"/draft",Boolean(draftConflict),draftMissing)+
      '<a class="button outline" href="'+href("details")+'" target="_blank" rel="noopener" hidden data-story-review>在新标签页核对</a>'+
      (conflict?'<a class="button quiet-button" href="'+href("details")+'" data-discard-draft>放弃我的改动</a>':"")+
      '<span class="quiet" role="status" data-story-status></span></div>',
      'class="stack story-form" data-story-form data-guard-draft'+(draft?' data-unsaved':""));
}

const inviteDuration = days => '<label class="field invite-duration"><span>邀请有效期</span><select name="days">'+[1,7,30].map(value=>'<option value="'+value+'"'+(value===days?' selected':"")+'>'+value+' 天</option>').join("")+'</select></label>';

function shareTools(id,{copy,confirmation,share,title}) {
  return '<button type="button" class="button outline" data-copy="'+id+'" data-copied="'+h(confirmation)+'">'+h(copy)+'</button>'+
    '<button type="button" class="button outline" data-share="'+id+'" data-share-title="'+h(title)+'" hidden>'+h(share)+'</button>'+
    '<span class="quiet" role="status" data-copy-status></span>';
}

function invitationMessage(address) {
  const text = "想邀请你来念归，一起记得。打开下面的链接，无需注册。\n"+address;
  return '<details class="invitation-message"><summary>带一段邀请说明</summary><p class="quiet">可直接发给亲友。下方的文字修改不会保存到念归。</p>'+
    '<label class="field"><span>给亲友的邀请文字</span><textarea id="invitation-message" rows="4" spellcheck="false" autocomplete="off" maxlength="1000" data-invitation-note="'+h(address)+'">'+h(text)+'</textarea></label>'+
    '<div class="page-actions" data-share-tools><button type="button" class="button outline" data-copy="invitation-message" data-copied="邀请文字已复制" hidden>复制邀请文字</button><span class="quiet" role="status" data-copy-status></span></div></details>';
}

function workspaceSharing(s, {invites,expiredInvites,fresh,restricted,inviteTicket,inviteLabel,inviteDays,pilot,publicAddress}, base) {
  if (restricted) return '<p class="quiet">此空间暂时停止分享，仅负责人可访问。如有疑问，请联系念归。</p>';
  const scope = pilot ? '<p class="quiet">封闭试用期间，空间保持私密，只能通过邀请访问，不会被搜索引擎收录。</p>' : form(base+'/visibility',
    '<fieldset><legend>谁能看见</legend><label class="choice"><input type="radio" name="visibility" value="private" '+(s.visibility==="private"?"checked":"")+'><span><strong>私密</strong><small>负责人、协管和持有效邀请的亲友可见。</small></span></label><label class="choice"><input type="radio" name="visibility" value="public" '+(s.visibility==="public"?"checked":"")+'><span><strong>公开</strong><small>知道网址的人都能看见，也可能被搜索引擎收录。</small></span></label></fieldset>'+
    (publicAddress?'<p class="quiet">改回私密会关闭无邀请访问，但不会撤销有效邀请。如需一并撤销，请用下方的「停止访客访问」。</p>':"")+
    button("保存访问设置","outline"),'class="stack"');
  const publicShare = publicAddress ? '<section class="public-share" aria-labelledby="public-share-title"><h3 id="public-share-title">公开地址</h3>'+
    '<p class="quiet" id="public-link-help">任何人打开这个地址都能看到纪念空间，不需要邀请。改回私密后，未获授权的访客不能通过它访问。</p>'+
    '<label class="field"><span>纪念空间的公开链接</span><input id="public-address" aria-describedby="public-link-help" readonly value="'+h(publicAddress)+'"></label>'+
    '<div class="page-actions" data-share-tools>'+shareTools("public-address",{copy:"复制公开链接",confirmation:"公开链接已复制",share:"分享公开链接",title:"念归 · 公开纪念空间"})+
    '<a class="text-link" href="'+h(publicAddress)+'" target="_blank" rel="noopener">打开公开页（新标签页）</a></div></section>':"";
  const share = fresh ? '<div class="invite-result share-ready"><h3>邀请链接已就绪</h3><p><strong>'+h(fresh.label||"未命名邀请")+'</strong> · 有效至 '+preciseDate(fresh.expires)+'</p><label class="field"><span>复制这条邀请链接</span><input id="invite-address" aria-describedby="invite-link-help" readonly value="'+h(fresh.address)+'"></label><div class="page-actions" data-share-tools>'+
    shareTools("invite-address",{copy:"复制链接",confirmation:"邀请链接已复制",share:"发给亲友",title:"念归 · 亲友邀请"})+
    link(base+'/invites/'+fresh.id+'/scan',"当面扫码","outline")+'</div><p class="quiet" id="invite-link-help">可把同一条链接再发给信任的亲友。只要未过期、未撤销，就能从列表重新打开。</p>'+invitationMessage(fresh.address)+'</div>' : "";
  return share+publicShare+'<h3>邀请亲友</h3><p>拿到有效链接的人无需注册，即使链接是别人转发的，也能打开。请只发给信任的亲友。'+
    (publicAddress?"改回私密后，亲友仍可凭有效邀请进入。":"生成邀请不会将空间设为公开。")+'</p><p class="quiet">有效期从生成时计算；复制或再次发送不会延长。</p>'+
    '<p><a class="text-link" href="'+base+'/preview">先预览访客视角</a></p>'+
    form(base+'/invites',hidden("invite_ticket",inviteTicket)+input("邀请备注 · 仅你可见","label",inviteLabel,'maxlength="40" placeholder="例如：家人群、老同学"')+
      inviteDuration(inviteDays===undefined?7:Number(inviteDays))+
      '<p class="notice error" tabindex="-1" data-invite-error role="alert" hidden></p>'+
      '<div class="page-actions">'+button("生成邀请链接","primary","plus")+
      '<a class="button outline" href="'+base+'/edit?section=sharing#active-invites" target="_blank" rel="noopener" hidden data-invite-review>在新标签页核对邀请</a>'+
      '<span class="quiet" data-invite-status role="status"></span></div>','class="stack invite-form" data-invite-form')+
    '<h3 class="invite-list-title" id="active-invites">有效邀请</h3><p class="quiet" data-invite-list-pending hidden>当前列表尚未更新。请重试确认，或在新标签页查看最新列表。</p><div data-invite-list>'+
    (invites.length?'<ul class="invite-list">'+invites.map(i=>'<li><span><strong>'+h(i.label||"未命名邀请")+'</strong><small class="quiet">有效至 '+preciseDate(i.expires)+'</small></span><div class="page-actions">'+
      (i.reusable?form(base+'/invites/'+i.id+'/show',button("再次分享","outline")):link(base+'/invites/'+i.id+'/replace',"更换旧链接","outline"))+
      link(base+'/invites/'+i.id+'/revoke',"撤销这条邀请","quiet-button")+'</div></li>').join("")+'</ul>':'<p class="quiet">没有有效邀请。</p>')+'</div>'+
    (expiredInvites.length?'<details class="manage-fold"><summary>最近到期的邀请</summary><p class="quiet">展示最近 30 天内到期的最多 20 条邀请。续发会保留备注，但旧链接不会恢复。</p><ul class="invite-list">'+expiredInvites.map(i=>
      '<li><span><strong>'+h(i.label||"未命名邀请")+'</strong><small class="quiet">到期于 '+preciseDate(i.expires)+'</small></span>'+link(base+'/invites/'+i.id+'/renew',"续发邀请","outline")+'</li>').join("")+'</ul></details>':"")+
    '<div class="subsection"><h3>空间可见范围</h3>'+scope+'</div>'+
    (invites.length || s.visibility==="public"?'<div class="subsection"><h3>停止访客访问</h3><p>如果链接被误转，可一次撤销所有邀请；如果空间是公开的，也会同时改为私密。</p>'+link(base+'/visitors/close',"核对并停止访客访问","outline")+'</div>':"");
}

function preciseDate(value) {
  return new Intl.DateTimeFormat("zh-CN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Shanghai"}).format(value)+"（北京时间）";
}

export function scanInvitation(s,invite,qr) {
  const back = '/spaces/'+s.id+'/edit?section=sharing&amp;ready='+invite.id;
  return page("亲友邀请","当面扫码","请亲友用手机扫一扫，在自己的浏览器里打开邀请。不需要登录。",
    '<figure class="invitation-print"><div class="invitation-matrix" role="img" aria-label="亲友邀请二维码" aria-describedby="scan-help">'+qr+'</div>'+
    '<figcaption><span class="print-number">MEMORA / INVITATION</span><strong>一份亲友邀请</strong><p id="scan-help">有效至 '+preciseDate(invite.expires)+'。这与原链接是同一份邀请，撤销或到期后都会失效。</p></figcaption></figure>'+
    '<p class="quiet">任何看到二维码的人都可以尝试打开。请只给信任的亲友看，不要公开张贴。</p>'+
    '<div class="page-actions">'+link(back,"返回并复制链接","outline","back")+'</div>',"narrow");
}

export function confirmInviteChange(s,invite,operation) {
  const replacing = operation==="replace";
  const base = "/spaces/"+s.id;
  if (operation==="renew") return page("访问与邀请","续发这条邀请？",
    '邀请「'+h(invite.label||"未命名邀请")+'」已于 '+preciseDate(invite.expires)+' 到期。',
    '<p class="quiet">新链接保留原备注，有效期从现在开始。旧链接和旧访问权限不会恢复，请把新链接发给亲友。</p>'+
    form(base+'/invites/'+invite.id+'/renew',hidden("confirm","yes")+inviteDuration(7)+'<div class="page-actions">'+
      button("生成新邀请","primary","plus")+link(base+'/edit?section=sharing',"暂不续发","outline")+'</div>','class="stack"'),"narrow");
  return page("访问与邀请",replacing?"更换这条邀请？":"撤销这条邀请？",
    '邀请「'+h(invite.label||"未命名邀请")+'」，原有效期至 '+preciseDate(invite.expires)+'。',
    '<p class="quiet">原链接和通过它进入的访客权限会立即失效。其他邀请不受影响。'+(s.visibility==="public"?"空间仍是公开的，公开地址不会关闭。":"")+
    (replacing?"新链接保留原有效期，请重新发给亲友。":"已经保存到其他设备上的副本不会随之删除。")+'</p>'+
    form(base+'/invites/'+invite.id+'/'+operation,hidden("confirm","yes")+'<div class="page-actions">'+
      button(replacing?"确认更换":"确认撤销",replacing?"primary":"danger-button")+
      link(base+'/edit?section=sharing',"先保留原邀请","outline")+'</div>','class="stack"'),"narrow");
}

export function confirmVisitorClosure(s,invites,expires,proof,error) {
  const base = "/spaces/"+s.id;
  return page("访问与邀请","停止访客访问？","「"+h(s.name)+"」将保持或改为私密。确认时，所有仍有效的邀请都会失效。",
    notice(error,"error")+'<p>目前有 <strong>'+invites.length+' 条有效邀请</strong>。通过旧邀请进入的亲友也会失去访问权限。</p>'+
    (invites.length?'<details class="manage-fold"'+(error?' open':'')+'><summary>核对将失效的邀请</summary><ul class="invite-list">'+invites.map(invite=>
      '<li><span><strong>'+h(invite.label||"未命名邀请")+'</strong><small class="quiet">有效至 '+preciseDate(invite.expires)+'</small></span></li>').join("")+'</ul></details>':'')+
    '<p class="quiet">照片、故事、回忆和已加入的协管不变。此前已被打开或另存的内容无法收回。之后仍可创建新邀请。</p>'+
    form(base+'/visitors/close',hidden("confirmation_until",expires)+hidden("confirmation_proof",proof)+'<div class="page-actions">'+
      button("确认停止访客访问","danger-button")+link(base+'/edit?section=sharing',"先不停止","outline")+'</div>','class="stack"'),"narrow");
}

export function archiveBusy(s) {
  const base = "/spaces/"+s.id;
  return page("导出与删除","稍后再下载空间备份","这会儿有其他备份正在下载。请稍等几秒再试，不需要重新整理资料。",
    '<div class="page-actions">'+link(base+"/export","重试下载","primary","arrow")+link(base+"/edit?section=data","返回导出与删除","outline")+'</div>',"narrow");
}

export function confirmSpaceDeletion(s,counts,policy,expires,proof,error) {
  const base = "/spaces/"+s.id;
  return page("导出与删除","删除「"+h(s.name)+"」？","删除后，纪念页、照片链接和所有邀请立即失效。没有恢复期。",
    notice(error,"error")+'<div class="prose"><p>这会删除空间正文、<strong>'+counts.photos+' 张照片</strong>、<strong>'+counts.published+' 段已展示回忆</strong>、<strong>'+counts.pending+' 段待审核回忆</strong>'+(counts.hidden?'和 <strong>'+counts.hidden+' 段暂停展示的回忆</strong>':'')+'。</p>'+
    '<p class="quiet">念归会在后台清理资料。'+(policy?.backupDays===0?"念归没有自动备份，删除后无法恢复。":archiveRetention(policy)+"念归不会从中恢复已删除的空间。")+'你或亲友事先保存的副本不会随之删除。</p></div>'+
    '<div class="page-actions">'+link(base+'/export',"先下载空间备份","outline","arrow")+'</div>'+
    form(base+'/delete',hidden("confirmation_until",expires)+hidden("confirmation_proof",proof)+input("输入纪念空间名称以确认","confirm","",'required maxlength="40" autocomplete="off"')+
      '<div class="page-actions">'+link(base+'/edit?section=data',"先不删除","outline","back")+button("删除空间（不可撤回）","danger-button")+'</div>','class="stack"'),"narrow");
}

const moderationQuery = (mode,page) => [mode!=="pending"?"queue="+mode:"",page>1?"page="+page:""].filter(Boolean).join("&amp;");
const moderationLink = (base,mode,page=1) => {
  const query = moderationQuery(mode,page);
  return base+'/edit?section=moderation'+(query?"&amp;"+query:"");
};
const moderationAction = (path,mode,page) => {
  const query = moderationQuery(mode,page);
  return path+(query?"?"+query:"");
};

function workspaceModeration({mode,current,pages,approved,pending,hidden:paused,items}, base, scope) {
  const isPending = mode==="pending", isHidden = mode==="hidden";
  const list = items.length?'<ul class="entry-list">'+items.map(m=>record(m,
    '<div class="page-actions">'+(isPending?link(moderationAction(base+'/memories/'+m.id+'/approve',mode,current),"核对后展示","outline"):
      link(moderationAction(base+'/memories/'+m.id+(isHidden?'/restore':'/hide'),mode,current),isHidden?"核对并恢复展示":"暂停展示","outline"))+
    link(moderationAction(base+'/memories/'+m.id+'/delete',mode,current),"移除留言","quiet-button")+'</div>')).join("")+'</ul>':
    '<p class="quiet">'+(isPending?"目前没有待审核的回忆。":isHidden?"目前没有暂停展示的回忆。":"还没有已展示的回忆。")+'</p>';
  const audience = scope==="public" ? "这是公开空间。通过后，任何人都能看到这段回忆，也可能被搜索引擎收录。" :
    scope==="restricted" ? "空间目前暂停分享，只有负责人可进入。" : "这是私密空间。通过后，只有目前有权访问这个空间的亲友和家属管理者能看到。";
  const tabs = [["pending","待审核",pending],["published","已展示的回忆",approved],["hidden","暂停展示",paused]].map(([key,label,total])=>
    '<a class="button outline" href="'+moderationLink(base,key)+'"'+(mode===key?' aria-current="page"':"")+'>'+label+' · '+total+'</a>').join("");
  const pagesNav = pages>1?'<nav class="page-actions receipt-pagination" aria-label="审核列表翻页">'+
    (current>1?link(moderationLink(base,mode,current-1),"上一页","outline","back"):"")+'<span class="quiet">第 '+current+' / '+pages+' 页</span>'+
    (current<pages?link(moderationLink(base,mode,current+1),"下一页","outline","arrow"):"")+'</nav>':"";
  const hint = isHidden?"这些回忆不在纪念页上展示。原作者可以查看自己的回忆，家属可以核对后恢复展示。":audience;
  return '<p>访客的回忆只有经过家人确认才会展示。</p><p class="quiet">'+hint+'</p><nav class="page-actions moderation-queues" aria-label="回忆审核列表">'+tabs+'</nav>'+
    '<h3>'+(isPending?"等待审核的回忆":isHidden?"暂停展示的回忆":"已经展示的回忆")+'</h3>'+list+pagesNav;
}

export function confirmMemoryVisibility(s,item,{operation,mode,page:current,expires,proof,message,scope}) {
  const base = "/spaces/"+s.id;
  const pausing = operation==="hide", approving = operation==="approve", result = approving?"通过后":"恢复后";
  const audience = scope==="public"?result+"，任何人都能看到这段回忆，搜索引擎也可能收录。":
    scope==="restricted"?"空间目前暂停分享。"+result+"，这段回忆只对负责人展示；将来重新开放访问时，届时有权进入的人也能看到。":
    approving?"通过后，这段回忆只会展示给有权访问这个空间的亲友和家属管理者。":"恢复后，有权访问这个空间的亲友和管理者都能看到这段回忆。";
  return page("审核回忆",pausing?"暂停展示这段回忆？":approving?"通过并展示这段回忆？":"恢复展示这段回忆？",
    pausing?"暂停后，正文会立即从纪念页隐藏。内容仍保留，原作者可在当前浏览器查看并撤回。线上暂停不能收回已经保存或转发的副本。":audience,
    notice(message,"error")+'<p class="quiet">署名：'+h(item.author)+'</p><blockquote class="memory-preview">'+h(item.body)+'</blockquote>'+
    form(moderationAction(base+'/memories/'+item.id+'/'+operation,mode,current),hidden("confirm","yes")+hidden("confirmation_until",expires)+hidden("confirmation_proof",proof)+
      '<div class="page-actions">'+link(moderationLink(base,mode,current),"返回审核列表","outline","back")+button(pausing?"确认暂停展示":approving?"确认通过并展示":"确认恢复展示",pausing?"outline":"primary")+'</div>','class="stack"'),"narrow");
}

export function confirmMemoryRemoval(s,item,{mode,page:current,expires,proof,message}) {
  const base = "/spaces/"+s.id;
  const impact = item.approved===-1 ? "这段回忆已暂停展示。移除后，原作者也不能再从「我的回忆」查看。" : item.approved===0 ? "这段回忆仍在等待审核，还未向亲友展示。" : item.visibility==="public" ? "这段回忆已公开展示。移除后，念归不再展示，但无法收回外部副本。" : "这段回忆已向获准访问的亲友展示。移除后，他们将不能再从纪念空间读到它。";
  return page("审核回忆","移除这段回忆？",impact,
    notice(message,"error")+'<p class="quiet">署名：'+h(item.author)+'</p><blockquote class="memory-preview">'+h(item.body)+'</blockquote><p class="quiet">移除后不可恢复。</p>'+
    form(moderationAction(base+'/memories/'+item.id+'/delete',mode,current),hidden("confirm","yes")+hidden("confirmation_until",expires)+hidden("confirmation_proof",proof)+'<div class="page-actions">'+link(moderationLink(base,mode,current),"保留这段回忆","outline")+button("确认移除","danger-button")+'</div>','class="stack"'),"narrow");
}

function workspaceHandover({handover,handoverProof,error,friendenOnly},base) {
  const address=friendenOnly?"对方在友间已验证的邮箱":"对方登录念归的邮箱";
  const account=friendenOnly?"与这个邮箱对应的友间账号":"这个邮箱";
  if (!handover) return '<p>如果以后想由另一位家人照料这个空间，可以请对方接手。对方确认后，你和原协管会失去管理权限，旧邀请也会失效。故事、照片和回忆会保留，私人草稿不会移交。</p>'+
    '<details class="manage-fold"'+(error?" open":"")+'><summary>发起交接</summary><p class="quiet">请填写'+address+'。对方需在 7 天内登录，核对交接码后再确认接手。</p>'+
    form(base+'/handover',input("接手人的邮箱","email","","type=\"email\" maxlength=\"254\" autocomplete=\"off\" required")+button("创建交接请求","outline"),'class="stack"')+'</details>';
  return '<div class="handover-card"><h3>等待对方确认</h3><p>接手邮箱：<strong>'+h(handover.recipient)+'</strong> · 有效至 '+date(handover.expires)+'</p><p>请把交接码私下发给对方。对方用'+account+'登录后，可以在「我的空间」核对。念归不会代发交接邮件。</p>'+
    (handoverProof?'<div class="invite-result"><label class="field"><span>本次交接码</span><input id="handover-code" data-focus readonly value="'+h(handoverProof)+'"></label><button class="button outline" data-copy="handover-code" data-copied="交接码已复制">复制交接码</button><span role="status" data-copy-status></span></div>':"")+
    '<div class="page-actions">'+(!handoverProof && handover.recoverable ? form(base+'/handover/'+handover.id+'/show',button("查看原交接码","primary")):"")+
    form(base+'/handover/cancel',hidden("request",handover.id)+button("取消交接请求","outline"))+'</div>'+
    (!handover.recoverable?'<p class="quiet">此请求的交接码无法再次显示。若已遗失，可取消请求后重新发起。</p>':'<p class="quiet">再次查看不会延长有效期。</p>')+'</div>';
}

function workspaceTeam({team,teamProof,restricted,friendenOnly},base) {
  const account=friendenOnly?"与这个邮箱对应的友间账号":"指定邮箱";
  return '<p>请一位家人帮忙整理相册、审核回忆。协管不能更改名字与故事、开放空间、创建链接、导出、删除或发起交接。</p>'+
    (restricted?'<p class="quiet">分享受限时，暂停新增协管及协管访问。</p>':
    (friendenOnly?'<p class="quiet">请填写家人在友间已验证的邮箱。念归不会发送邀请邮件，请私下转交加入码。</p>':"")+
    form(base+'/team',input("家人的邮箱","email","","type=\"email\" maxlength=\"254\" autocomplete=\"off\" required")+button("创建协管邀请","primary","plus"),'class="stack"'))+
    (teamProof?'<div class="invite-result"><p>协管邮箱：<strong>'+h(teamProof.recipient)+'</strong></p><label class="field"><span>本次协管加入码</span><input id="team-code" data-focus readonly value="'+h(teamProof.code)+'"></label><button class="button outline" data-copy="team-code" data-copied="加入码已复制">复制加入码</button><span role="status" data-copy-status></span><p class="quiet">请私下把加入码发给对方。请对方用'+account+'登录，在「我的空间」核对。再次查看不会延长有效期。</p></div>':"")+
    (team.length?'<ul class="invite-list">'+team.map(member=>'<li><span><strong>'+h(member.recipient)+'</strong><small class="quiet">'+(member.accepted?"已加入协管":"待确认 · 有效至 "+date(member.expires))+'</small></span>'+
      '<div class="page-actions">'+(member.recoverable?form(base+'/team/'+member.id+'/show',button("查看原加入码","outline")):"")+
      link(base+'/team/'+member.id+'/remove',member.accepted?"撤销协管":"取消这份协管邀请","quiet-button")+'</div></li>').join("")+'</ul>':'<p class="quiet">还没有协管或待确认的邀请。</p>')+
    (team.some(member=>!member.accepted&&!member.recoverable)&&!restricted?'<p class="quiet">无法再次显示旧邀请的加入码。若原码已遗失，可取消对应邀请后重新发起。</p>':"");
}

export function photoAudience(visibility, restricted = false) {
  return restricted ? "分享已暂停：目前只有负责人可以访问。" : visibility==="public" ? "公开空间：保存后任何人都能看到这些照片，也可能被搜索引擎收录。" :
    "私密空间：保存后仅负责人、协管和持有效邀请的亲友能看到这些照片。";
}

export function manage(s, options) {
  const {section,totals,status,error,restricted,photos,photoCaption,photoDraft,role,policy,uploadTicket,reviewPhotoScope,orderProof,cover} = options;
  const base = "/spaces/"+s.id, memorial = "/m/"+s.id;
  const href = key => base+'/edit'+(key==="overview"?"":"?section="+key);
  const contents = {
    overview:()=>workspaceOverview(s,options,href), details:()=>workspaceDetails(s,options,base,href),
    sharing:()=>workspaceSharing(s,options,base), moderation:()=>workspaceModeration(options.moderation,base,options.restricted?"restricted":options.pilot?"private":s.visibility),
    photos:()=>'<div class="album-counter"><span class="print-number">'+String(photos.length).padStart(2,"0")+' / 24</span><span data-album-count-label>相册已保存</span></div>'+
      (!photos.length?'<p class="quiet" data-album-empty>相册是空的。第一张照片会用作封面，之后可以更换。</p>':'')+
      (photos.length<24?form(base+'/photos/upload',hidden("upload_ticket",uploadTicket)+'<p class="quiet" id="photo-audience" data-photo-audience>'+
      photoAudience(s.visibility,restricted)+'</p><label class="field photo-picker"><span>选择照片</span><input name="photo" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple required aria-describedby="photo-audience"></label>'+
      '<p class="notice error" hidden tabindex="-1" data-upload-error role="alert"></p>'+
      '<div class="photo-selection" data-selection hidden><p data-selection-status role="status"></p><small class="quiet">可分次选择。预览只留在本机，点击上传后才会保存。</small><ol role="list" data-selection-list></ol></div>'+
      '<div class="single-caption">'+input("照片说明 · 选填","caption",photoCaption,'maxlength="120" placeholder="这是什么时候拍的？"',"此处仅用于单张上传。")+'</div>'+
      '<div class="page-actions">'+button(reviewPhotoScope?"确认范围并上传":"上传照片","primary")+'<a class="button outline" href="'+href("photos")+'" target="_blank" rel="noopener" hidden data-upload-review>在新标签页核对相册</a><span class="quiet" data-upload-status role="status"></span></div>'+
      '<progress hidden data-upload-progress max="100" aria-label="照片上传进度"></progress>'+
      '<details class="photo-upload-help"><summary>照片格式与上传限制</summary><p>支持 JPG、PNG 和静态 WebP。一次最多 6 张，单张不超过 8 MB，一批总计不超过 24 MB。上传时会移除照片的原始元数据。</p>'+
      '<p id="photo-formats">如果手机照片是 HEIC，请先另存为 JPG 或 PNG。</p></details>',
      'class="stack photo-upload" enctype="multipart/form-data" data-photo-upload data-remaining="'+(24-photos.length)+'"'):'<p class="quiet">相册已满。移除一张照片后，可以继续上传。</p>')+
      (photos.length?'<section class="managed-album" aria-labelledby="managed-album-title"><h3 id="managed-album-title">已入册的照片</h3><p class="quiet">可为每张照片补充画面描述，让看不清照片的亲友也能了解画面。</p>'+
      (photos.length>1?'<p class="quiet">可逐张移动，也可直接选择目标位置。顺序改变不会更换封面。</p>'+
        '<div class="album-finder" data-album-finder hidden><label class="field"><span>查找已入册的照片</span><input type="search" autocomplete="off" placeholder="例如：饭桌、12" aria-describedby="album-finder-help"></label>'+
        '<p class="quiet" id="album-finder-help">输入说明、画面描述或照片序号，只筛选本页，不影响相册顺序。</p><p class="quiet" data-album-matches role="status"></p></div>':"")+
      photoList(photos,memorial,{base,photoDraft,orderProof})+'</section>':''),
    handover:()=>workspaceHandover(options,base),
    team:()=>workspaceTeam(options,base),
    data:()=>'<p>备份包含故事、照片和回忆，包括待审核和暂停展示的回忆。解压后打开 <code>index.html</code>，无需登录就能阅读离线纪念册。</p><p class="quiet">下载的文件不受邀请权限保护，也不会随空间更新，请妥善保存。如果网络中断，或下载时相册、正文、已展示内容或权限发生变化，请重新下载。</p>'+link(base+'/export',"下载空间备份","outline","arrow")+
      '<div class="subsection"><h3>删除空间</h3><p class="quiet">删除没有恢复期。你可以先下载备份，再核对将要删除的内容。</p>'+link(base+'/delete',"删除这个空间","danger-button")+'</div>',
  };
  const active = workspaceTabs.find(([id])=>id===section);
  const isPublic = s.visibility==="public"&&!options.pilot&&!restricted;
  const scope = role==="collaborator"?"协管 · 相册和回忆":restricted?"暂停分享":isPublic?"公开空间":"私密空间";
  const compact={overview:"概览",details:"故事",photos:"相册",moderation:"审核",sharing:"邀请"};
  const tabs = (items) => '<ul>'+items.map(([id,label,art])=>
    '<li><a href="'+href(id)+'" aria-label="'+label+(id==="moderation"&&totals.pending?"，"+totals.pending+" 条待审核":"")+'"'+(id===section?' aria-current="page"':"")+'>'+icon(art)+'<span>'+label+'</span>'+
      (compact[id]?'<span class="compact-label">'+compact[id]+'</span>':"")+
      (id==="moderation"&&totals.pending?'<span class="workspace-count">'+totals.pending+'</span>':"")+'</a></li>'
  ).join("")+'</ul>';
  const primary=workspaceTabs.slice(0,5).filter(([key])=>role==="owner"||["overview","photos","moderation"].includes(key));
  const advanced=workspaceTabs.slice(5);
  const overview=section==="overview";
  const years=overview&&s.years?'<span class="workspace-years">'+h(s.years)+'</span>':"";
  const print=overview&&cover?'<figure class="workspace-print"><img src="'+memorial+'/photo/'+cover.id+(cover.coverImage?'?size=cover':'')+
    '" alt="'+h(cover.description||cover.caption||"纪念空间封面")+'"></figure>':"";
  return '<div class="shell workspace family-edition"><div class="workspace-path">'+
    '<a class="text-link workspace-back" href="/spaces">'+icon("back")+'我的纪念空间</a><span aria-hidden="true">/</span>'+
    (overview?'空间概览':'<a href="'+href("overview")+'">'+h(s.name)+'</a><span aria-hidden="true">/</span>'+active[1])+'</div>'+
    '<header class="workspace-head'+(overview?' workspace-cover':'')+(print?' has-print':'')+'">'+
    (overview?(print||'<img class="still-life" src="/assets/windowsill-small.webp" alt="" width="720" height="480">'):"")+
    '<div class="workspace-identity"><h1>'+h(s.name)+'</h1><div class="workspace-meta">'+years+
    '<p class="workspace-scope">'+icon(isPublic?"globe":"lock")+' '+scope+'</p></div></div>'+
    '<div class="page-actions">'+link(memorial,"查看纪念空间","outline","eye")+
    (!overview&&role==="owner"&&section!=="sharing"&&!restricted?link(href("sharing"),isPublic?"分享空间":"邀请亲友","primary","sharing"):"")+'</div></header>'+
    (status?'<div class="workspace-status">'+notice(status)+'</div>':'')+
    '<div class="workspace-grid"><nav class="workspace-nav" aria-label="空间管理">'+tabs(primary)+
    (role==="owner"?'<details class="workspace-more"'+(advanced.some(([id])=>id===section)?' open':'')+'><summary aria-label="更多管理">'+icon("settings")+'<span>更多管理</span><span class="compact-label">更多</span></summary>'+tabs(advanced)+'</details>':'')+'</nav>'+
    '<section class="workspace-main panel-'+section+'" id="workspace-panel">'+notice(error,"error")+
    (section!=="overview"?'<h2>'+active[1]+'</h2>':"")+contents[section]()+'</section></div></div>';
}


function invitationPaper(title, content, {opens = false} = {}) {
  return '<section class="shell invitation" aria-labelledby="invitation-title"><div class="invitation-paper"><header class="invitation-cover"><div class="invitation-envelope"><span class="invitation-label">'+icon("lock")+' '+(opens?"亲友来信":"亲友访问")+'</span></div><h1 id="invitation-title">'+title+'</h1><span class="invitation-edition" aria-hidden="true">念归 / PRIVATE CORRESPONDENCE</span></header><div class="invitation-interior">'+content+'</div></div></section>';
}

export function pagesMemorial(api) {
  return '<article class="remembrance reading-edition pages-reading" data-pages-reading data-api="'+h(api)+'">'+
    '<header class="remembrance-header edition-cover" data-reading-cover><div class="memorial-identity">'+dash("念归 / 私密纪念")+
    '<h1 tabindex="-1" data-reading-title>纪念空间</h1><p class="years" hidden data-reading-years></p></div><div class="edition-image" hidden data-reading-portrait></div></header>'+
    '<p class="quiet reading-status" role="status" tabindex="-1" data-reading-status>正在核对访问权限。</p>'+
    '<p class="notice error" role="alert" tabindex="-1" hidden data-reading-error></p><div data-reading-content hidden></div>'+
    '<div class="page-actions"><button type="button" class="button outline" hidden data-reading-retry>重新打开</button>'+
    '<a class="button outline" hidden data-reading-original>打开完整纪念页</a>'+link(api+"/shared-device","离开共享设备","quiet-button")+link("/","返回念归","quiet-button")+'</div>'+
    '<noscript><p class="quiet">此页面需要脚本核对权限。你也可以重新打开亲友最初发来的邀请。</p></noscript></article>';
}

export function pagesInvitation(api) {
  return invitationPaper('想请你，<br>一起记得。',
    '<div data-pages-invite data-api="'+h(api)+'"><p class="invitation-lede" data-visit-intro>持有亲友发来的邀请，就可以翻看照片、读故事，或写下回忆。</p>'+
    '<p class="quiet invitation-status" role="status" data-visit-status></p><p class="notice error" role="alert" tabindex="-1" hidden data-visit-error></p>'+
    '<div class="invitation-action" hidden data-visit-actions><button type="button" class="button primary" hidden data-visit-enter>打开纪念空间</button>'+
    '<button type="button" class="button outline" hidden data-visit-recheck>重新核对邀请</button><span hidden data-visit-no-login>不需要注册或登录</span></div>'+
    '<details class="invitation-browser" hidden data-visit-copy><summary>换个浏览器打开</summary>'+
    '<p>复制下面的原邀请，在常用浏览器中打开。</p><label class="field"><span>原邀请链接</span><input id="pages-invite-link" readonly spellcheck="false" autocomplete="off"></label>'+
    '<div class="page-actions" data-share-tools><button class="button outline" type="button" data-copy="pages-invite-link" data-copied="原邀请已复制" hidden>复制原邀请</button><span class="quiet" role="status" data-copy-status></span></div></details>'+
    '<p class="form-help" hidden data-visit-fallback><a class="text-link">改用原邀请入口</a></p><p class="form-help" hidden data-visit-home>'+link("/","返回念归","quiet-button","back")+'</p>'+
    '<noscript><p class="quiet">此页面需要脚本来核对邀请。若无法启用，请向亲友索取原邀请入口。</p></noscript></div>'+
    '<footer hidden data-visit-forward>这份邀请可被转发，请只转给信任的亲友。</footer>',{opens:true});
}

export function invited(key,address,{recover=false,offerWeb=false}={}) {
  const intro = recover?"邀请仍然有效，但这个浏览器还没有保留访问权限。你可以重试，或用下方的原邀请换个浏览器打开。":"一位亲友邀请你来访。你可以翻看照片、读一段故事，或写下自己的回忆。";
  return invitationPaper(recover?"还没进入纪念空间。":'想请你，<br>一起记得。',
    '<p class="invitation-lede">'+intro+'</p>'+
    form("/i/"+key,hidden("check_browser","yes")+(offerWeb?'<input type="hidden" name="reader" data-invitation-reader value="">':"")+
      button(recover?"在此浏览器重试":"打开纪念空间","primary","arrow")+'<span>不需要注册或登录</span>','class="invitation-action"')+
    '<details class="invitation-browser"'+(recover?' open':'')+'><summary>换个浏览器打开</summary><p>复制下面的原邀请，粘贴到常用浏览器的地址栏，再点「打开纪念空间」。</p>'+
    '<label class="field"><span>原邀请链接</span><input id="original-invitation" readonly value="'+h(address)+'" spellcheck="false" autocomplete="off"></label>'+
    '<div class="page-actions" data-share-tools><button class="button outline" type="button" data-copy="original-invitation" data-copied="原邀请已复制" hidden>复制原邀请</button><span class="quiet" role="status" data-copy-status></span></div></details>'+
    '<footer>这份邀请可被转发，请只转给信任的亲友。</footer>',{opens:true});
}

export function invitationAccepted(web,original) {
  return invitationPaper("访问已确认。",'<p class="invitation-lede" role="status">正在打开纪念空间。</p>'+
    '<div class="invitation-action"><a class="button primary" data-confirmed-reading href="'+h(web)+'">继续阅读</a>'+
    link(original,"在当前站点阅读","quiet-button")+'</div>');
}

export function invitationUnavailable({direct = false} = {}) {
  return invitationPaper(direct?"现在无法打开纪念空间。":"这份邀请现在无法打开。",
    '<p class="invitation-lede">'+(direct?"如果你是受邀亲友，请回到聊天或邮件，重新打开收到的邀请链接。换了浏览器，也需要从原邀请重新进入。":"邀请可能已过期、撤销，或没有被完整转发。请向发邀请的亲友索取新链接。")+'</p>'+
    '<div class="invitation-action">'+link("/","回到念归","outline","back")+'</div>'+
    '<footer>'+(direct?"如果重新打开还是进不去，请确认浏览器允许站点保存 Cookie，或向亲友索取新的邀请。":"受邀访问不需要注册或登录。")+'</footer>');
}

function record(item, extra = "") {
  return '<li><div><strong>'+h(item.author)+'</strong><span class="quiet">'+date(item.created)+'</span></div><p>'+h(item.body)+'</p>'+extra+'</li>';
}

export function myMemories(s,{items,page:current,pages,status}) {
  const base = "/m/"+s.id, address = base+"/my-memories";
  const linkPage = number => address+(number>1?"?page="+number:"");
  const list = items.length?'<ul class="entry-list">'+items.map(m=>record(m,
    '<div class="receipt-tools"><span class="badge">'+(m.approved===1?"已展示":m.approved===-1?"已暂停展示":"待家人审核")+'</span>'+link(base+'/memory/'+m.id+'/withdraw',"撤回这条回忆","quiet-button")+'</div>')).join("")+'</ul>':
    '<p class="quiet">这个浏览器没有可查看的提交记录。若曾用其他浏览器写过，可在原浏览器打开，或请空间负责人协助。</p>';
  const pagination = pages>1?'<nav class="page-actions receipt-pagination" aria-label="我的回忆翻页">'+
    (current>1?link(linkPage(current-1),"上一页","outline","back"):"")+'<span class="quiet">第 '+current+' / '+pages+' 页</span>'+
    (current<pages?link(linkPage(current+1),"下一页","outline","arrow"):"")+'</nav>':"";
  return page("投稿记录","我的回忆","这里只显示你用当前浏览器提交、仍然保留的回忆。共用这台设备的人也可能打开此页，离开前请清除访问权限。",
    notice(status)+list+pagination+'<div class="page-actions">'+link(base+'#my-memories',"返回纪念页","outline","back")+link("/shared-device","清除本浏览器的访问权限","quiet-button")+'</div>',"narrow");
}

export function withdrawMemory(s, item) {
  const base = "/m/"+s.id;
  return page("我的回忆","撤回这条回忆？",item.approved===1?"撤回后，亲友将无法再在纪念空间里看到这条回忆。":item.approved===-1?"这条回忆目前没有展示。撤回后，家人不能再恢复展示，你也不能再从「我的回忆」查看。":"撤回后，这条回忆将从家人的待审核列表中移除。",
    '<blockquote class="memory-preview">'+h(item.body)+'</blockquote><p class="quiet">撤回不可恢复。如果愿意，以后可以重新写一段。</p>'+
    form(base+'/memory/'+item.id+'/withdraw','<div class="page-actions">'+button("确认撤回","danger-button")+link(base+'/my-memories',"保留回忆","outline")+'</div>','class="stack"'),"narrow");
}

export function memoryAudience({owner,scope}) {
  const readers = scope==="public" ? "任何人都可以看到，也可能被搜索引擎收录" :
    scope==="restricted" ? "目前只有负责人能看到" : "只有获准访问空间的亲友和管理者能看到";
  return owner ? "这段文字将直接展示。"+readers+"。" : "这段文字会先交给空间负责人。审核通过后，"+readers+"。";
}

export function memorySubmit(owner,reviewed) {
  return reviewed ? (owner?"核对范围后发布":"核对范围后提交") : (owner?"发布留言":"提交给家人");
}

export const memoryLimits = {body:1500,author:40};
function memoryLengthHint(id,limit) {
  return '<p class="quiet memory-length" id="'+id+'" data-limit="'+limit+'">最多 '+limit+' 字</p>';
}

export function memorial(s, {owner, manager, example = false, holding, preview, publish, photos, memories, memoryPage = 1, pages = 1, lit, lightNotice, lightTicket, status, error, panel, draft, submission, localDraft, reportTicket, publicShare,memoryScope,memoryAudienceChanged}) {
  const base = example ? "/example" : "/m/"+s.id;
  const cover = example ? exampleCover : photos.find(p=>p.cover);
  const art = cover ? '<div class="edition-image">'+memorialPrint(base,cover,"封面照片")+'</div>' : "";
  const scope = example ? '虚构纪念示例' : s.visibility === "public" ? '公开纪念空间' : '私密纪念空间';
  const chapters = [["story","故事"],["album","相册"],["remember","点灯与留言"]];
  const reported = status==="反馈已提交给念归，不会展示在纪念空间。";
  const memoryHref = page => (preview||base)+(page>1?"?memories="+page:"")+"#memories";
  const pagination = pages>1?'<nav class="page-actions receipt-pagination" aria-label="翻阅亲友回忆">'+
    (memoryPage>1?link(memoryHref(memoryPage-1),"上一页","outline","back"):"")+
    '<span class="quiet">第 '+memoryPage+' / '+pages+' 页</span>'+
    (memoryPage<pages?link(memoryHref(memoryPage+1),"下一页","outline","arrow"):"")+'</nav>':"";
  return (preview?previewBar(s,publish,preview):"")+'<article class="remembrance reading-edition'+(example?' edition-example':'')+'"><header class="remembrance-header edition-cover'+(art?' has-cover':'')+'"><div class="memorial-identity">'+dash(scope)+'<h1>'+h(s.name)+'</h1>'+(s.years?'<p class="years">'+h(s.years)+'</p>':"")+
    (example?'<p class="remembrance-note">人物与故事为虚构示例。</p>':'')+
    '<div class="page-actions memorial-shortcuts">'+(holding?link("/","了解念归开放状态","quiet-button","arrow"):example?link("/login?next=create","创建自己的空间","quiet-button","arrow"):link("#write","写一段回忆","quiet-button","arrow"))+
    (manager?link("/spaces/"+s.id+"/edit","管理空间","outline"):'')+
    (example&&!holding?link("/example/yearbook","翻阅岁末年册","quiet-button","book"):"")+'</div>'+
    (publicShare?'<details class="memorial-share"><summary>分享公开纪念页</summary><div><p class="quiet" id="memorial-link-help">这是公开地址。所有人都能打开，无需邀请。</p>'+
      '<label class="field"><span>公开纪念页链接</span><input id="memorial-share-address" aria-describedby="memorial-link-help" readonly value="'+h(publicShare.address)+'"></label>'+
      '<div class="page-actions" data-share-tools>'+shareTools("memorial-share-address",{copy:"复制链接",confirmation:"公开纪念页链接已复制",share:"打开分享菜单",title:publicShare.title})+
      '</div></div></details>':"")+'</div>'+art+'</header>'+
    '<div class="shell folio"><nav class="folio-index" aria-label="纪念空间章节"><p>目录 / INDEX</p><ol>'+chapters.map(([id,label],i)=>'<li><a href="#'+id+'"><span aria-hidden="true" class="print-number">0'+(i+1)+'</span>'+label+'</a></li>').join("")+'</ol></nav><div class="folio-content">'+
    '<section class="memorial-section" id="story">'+dash("01 · STORY")+'<h2>记得的那些日子</h2>'+(s.story?'<p class="story">'+h(s.story)+'</p>':'<p class="quiet">关于这个人的故事，还在慢慢整理。</p>')+'</section>'+
    '<section class="memorial-section" id="album">'+dash("02 · ALBUM")+'<h2>留下来的照片</h2>'+(photos.length?
      (photos.length>memorialAlbumPreviewSize?'<div class="album-preview-tools"><p class="quiet">先翻看前 '+memorialAlbumPreviewSize+' 张，完整相册共 '+photos.length+' 张。</p>'+link((preview||base)+'/album',"查看全部照片","outline","arrow")+'</div>':"")+
      photoList(photos.slice(0,memorialAlbumPreviewSize),base,false,preview):'<p class="quiet">这里还没有照片。</p>')+'</section>'+
    '<section class="memorial-section remembrance-section" id="remember">'+dash("03 · REMEMBRANCE")+'<h2>想念的时候</h2>'+
    '<div class="light-panel'+(lit?" lit":"")+'" id="light"><div class="light-photo" aria-hidden="true"><img src="/assets/evening-lamp.webp" alt="" width="720" height="480" loading="lazy"></div><div class="light-content"><span class="light-kicker" aria-hidden="true">MEMORA / 03</span><h3 tabindex="-1" data-light-title'+(lit&&lightNotice?' data-notice-focus':"")+'>'+(lit?"今天的灯已经亮了":"点一盏灯")+'</h3><p data-light-description>'+(lit?"愿这盏灯陪你安静地待一会儿。":"不必写下什么。点灯状态只在自己的浏览器里显示。")+'</p>'+
    '<span class="light-state" data-light-confirmed'+(lit?"":" hidden")+'>已点亮</span>'+
    (lit?"":preview?'<span class="light-state">预览中不点灯</span>':example?'<span class="light-state">示例空间 · 不保存</span>':
      (panel==="light"?notice(error,"error"):"")+form(base+'/light',(lightTicket?hidden("light_ticket",lightTicket):"")+
        button("点亮这盏灯","light-button")+'<p class="light-note" role="status" data-light-status></p>'+
        '<p class="light-note light-error" role="alert" tabindex="-1" hidden data-light-error></p>'+
        '<a class="light-reopen" href="'+base+'?check=light#light" hidden data-light-reopen>重新打开纪念页</a>',
        'data-light-form'))+'</div></div>'+
    '<h3 class="entry-title" id="memories">亲友留下的回忆</h3>'+(memories.length?'<ul class="entry-list">'+memories.map(m=>record(m)).join("")+'</ul>'+pagination:'<p class="quiet">还没有展示的回忆。</p>')+
    (preview?'<div class="write-panel" id="write"><h3 class="entry-title">写一段回忆</h3><p class="quiet">亲友可在这里写回忆，审核通过后才会展示。预览中不会提交或暂存文字。</p></div>':!example?'<div class="write-panel" id="write"><h3 class="entry-title">写一段回忆</h3><p class="memory-audience" id="memory-audience" data-memory-audience>'+memoryAudience(memoryScope)+'</p><p class="quiet">'+(s.visibility==="private"&&!owner?"负责人以后可能调整可见范围。":"")+'请勿写下联系方式等私人信息；未提交的文字默认不保存。</p>'+(panel==="memory"?notice(error,"error"):"")+
    form(base+'/memory',hidden("submission",submission)+hidden("memory_scope",memoryScope.proof)+
      '<div>'+area("你记得的事","memory",draft?.body,'required rows="6" autocomplete="off" aria-describedby="memory-audience memory-body-length"')+memoryLengthHint("memory-body-length",memoryLimits.body)+'</div>'+
      '<div>'+input("署名 · 选填","author",draft?.author,'autocomplete="off" aria-describedby="memory-author-length" placeholder="留空将显示为「一位亲友」"')+memoryLengthHint("memory-author-length",memoryLimits.author)+'</div>'+
      '<p class="notice error" role="alert" tabindex="-1" hidden data-memory-error></p><div class="page-actions">'+button(memorySubmit(owner,memoryAudienceChanged),"primary","arrow")+'<span class="quiet" role="status" data-memory-status></span></div>'+
    (localDraft?'<div class="memory-draft" hidden data-local-draft="'+h(localDraft)+'"><label><input type="checkbox" aria-describedby="memory-draft-note"> 暂存在此标签页</label><p class="quiet" id="memory-draft-note">两小时内可在此标签页刷新后找回。草稿留在浏览器里，不会上传。共享设备上请勿开启。</p><p class="quiet" role="status" data-local-draft-status></p></div>':""),'class="stack pen-form" autocomplete="off" data-memory-form')+'</div>'+
    '<div id="my-memories" class="own-memories memory-receipt">'+(reported?"":notice(status))+'<p class="quiet">在原来的浏览器里查看审核状态，也可以撤回自己的回忆。</p><div class="page-actions">'+link(base+'/my-memories',"查看我的回忆","outline","arrow")+'</div></div>':"")+'</section>'+
    (!example&&!preview?'<details class="report" id="report"'+(panel==="report" || reported?" open":"")+'><summary>反馈此空间的问题</summary>'+
      (reported?notice(status):"")+(panel==="report"?notice(error,"error"):"")+
      '<p class="quiet">反馈交给念归处理，不会显示给空间负责人或其他访客。请说明是哪张照片、哪段内容或什么权限出了问题，不必提供身份证件或联系方式。</p>'+
      feedbackForm(base+'/report',reportTicket,draft?.reason)+'</details>':"")+'</div></div></article>';
}

export function privacy(support,policy,friendenOnly=false) {
  const service = (policy ? '<h2>运营与联系</h2><dl class="privacy-contact" data-service-disclosure><dt>服务运营者</dt><dd data-service-operator>'+h(policy.operator)+'</dd><dt>隐私与使用反馈</dt><dd><a data-support-contact href="mailto:'+h(support)+'">'+h(support)+'</a></dd></dl>' : "")+
    (friendenOnly?'<p>登录时，念归保存友间账号标识和已验证邮箱，用于识别你的账号。念归不发送邮件。站内反馈由运营者在后台查阅。</p>':"");
  return page("使用说明","隐私与使用","家庭内容本来就应该由家庭决定怎么保存、怎么分享。",
    '<div class="prose">'+service+'<h2>私密和公开有什么不同？</h2><p>新空间默认私密。只有负责人、受邀协管和持有效链接的亲友能看见。邀请可转发，负责人可以撤销。公开空间可能被搜索引擎抓取或被其他人保存。</p><h2>保存了哪些信息？</h2><p>负责人的邮箱用于登录和管理空间。你上传的照片会经过转换，不保留原始拍摄信息。访客的回忆与署名用于展示；必要的浏览器会话记住访问权限、哪些回忆由你提交，以及当天是否已经点灯。点灯状态不对其他访客展示。页面不使用广告追踪器。</p><p>未提交的回忆默认不保存。主动开启暂存时，文字和署名只留在此标签页的浏览器会话里，两小时内可找回，不会上传。共享设备上请勿开启；随时可以关闭暂存并清除副本。</p><h2>怎么取回或删除内容？</h2><p>负责人可以导出并删除空间。删除后页面、照片链接和邀请立即失效，没有恢复期，念归会在后台清理资料。</p><p'+(policy?' data-backup-retention="'+h(policy.backupDays)+'"':'')+'>'+archiveRetention(policy)+'念归不会从中恢复已删空间。已经导出、转发或被第三方保存的副本不会随之消失。</p><p>访客可以在原浏览器的「我的回忆」撤回自己提交的内容。如果不能使用原浏览器，可以请空间负责人移除。</p><h2>哪些内容适合放在念归？</h2><p>请征得相关亲友同意，尊重照片中仍在世的人的隐私；不要上传联系方式、住址或其他不适合分享的信息。遇到冒用、骚扰或隐私问题，请使用纪念页下方的反馈入口'+(support?'，或<a href="mailto:'+h(support)+'">联系念归</a>':'')+'。</p></div>',"narrow");
}
