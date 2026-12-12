import { createHash } from "node:crypto";
import { setImmediate as nextTurn } from "node:timers/promises";
import { strToU8, Zip, ZipPassThrough } from "fflate";
import { h } from "./views.js";

const localDate = new Intl.DateTimeFormat("zh-CN",{dateStyle:"long",timeZone:"Asia/Shanghai"});
const styles = `
:root{color-scheme:light;--paper:#faf7ef;--ink:#302821;--quiet:#66574b;--rule:#cfc2b1;--mark:#8a392e;--serif:"Songti SC","Noto Serif CJK SC","SimSun",serif;--sans:"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:1rem/1.75 var(--sans);overflow-wrap:anywhere}
a{color:var(--mark);text-underline-offset:.22em}a:focus-visible{outline:2px solid var(--mark);outline-offset:4px}
.skip{position:absolute;inset:.5rem auto auto .5rem;padding:.45rem .75rem;background:var(--paper);z-index:1}.skip:not(:focus){clip-path:inset(50%);white-space:nowrap}
main,footer{width:min(58rem,calc(100% - 2rem));margin-inline:auto}header{margin-block:clamp(2rem,8vw,6rem) 2rem;padding-top:1.1rem;border-top:2px solid var(--ink)}
.folio{display:block;color:var(--mark);font-size:.85rem;letter-spacing:.13em}.folio b{font-family:Georgia,serif}.stamp,.quiet,figcaption{color:var(--quiet)}
h1,h2{font-family:var(--serif);line-height:1.23}h1{margin:.55em 0 .25em;font-size:clamp(2rem,9vw,5rem)}h2{margin:.2em 0 .6em;font-size:clamp(1.6rem,5vw,2.5rem)}h3{margin:0;font-size:1rem}p{margin:.45rem 0 .85rem}.note{max-width:46em;margin-top:1.3rem;border-left:2px solid var(--mark);padding-left:.8rem}
nav{display:flex;flex-wrap:wrap;gap:.4rem 1.4rem;margin-top:1.65rem}nav a{display:inline-block;padding:.35rem 0}
section{border-top:1px solid var(--rule);margin:0 0 clamp(2rem,6vw,4.5rem);padding-top:1.1rem}.prose{max-width:42em;white-space:pre-wrap;line-height:1.85}
.plates{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:1.2rem;list-style:none;padding:0;margin:1rem 0 0}
figure{margin:0;display:grid;gap:.4rem;border-bottom:1px solid var(--rule);padding-bottom:.55rem}figure img{display:block;width:100%;height:auto;max-height:36rem;object-fit:contain;object-position:left center}
figcaption{font-size:.9rem}.plates a,.plate-head span{font-family:Georgia,var(--serif);color:var(--mark)}.plate-head{display:flex;justify-content:space-between;gap:.6rem;flex-wrap:wrap}
.entries{margin:0;padding:0;max-width:42em;list-style:none}.entries li{padding:.8rem 0;border-bottom:1px solid var(--rule)}time{color:var(--quiet);font-size:.86rem}.pending{margin-top:1.8rem}
footer{border-top:1px solid var(--rule);padding-block:.8rem 2.5rem;font-size:.9rem;color:var(--quiet)}
@media print{body{background:white;color:#241e19}main,footer{width:auto}header{margin-top:0}nav,.skip{display:none}figure,.entries li{break-inside:avoid}h2,h3{break-after:avoid}figure img{max-height:16rem}}
`;
const styleHash = createHash("sha256").update(styles).digest("base64");

export class ArchiveChanged extends Error {}

export async function* archiveStream(space, photos, memories, now, {imageFor, verify}) {
  const chunks = [];
  let failure;
  const zip = new Zip((error,chunk)=>{
    if (error) failure = error;
    else if (chunk.length) chunks.push(chunk);
  });
  function* entry(name,bytes) {
    const file = new ZipPassThrough(name);
    file.mtime = new Date(now);
    zip.add(file);
    file.push(bytes,true);
    if (failure) throw failure;
    yield* chunks.splice(0);
  }
  try {
    for (const photo of photos) {
      await nextTurn();
      verify();
      const image = imageFor(photo.id);
      if (!image) throw new ArchiveChanged();
      yield* entry(photo.file,image);
    }
    verify();
    yield* entry("memorial.json",strToU8(JSON.stringify({version:1,space,photos,memories},null,2)));
    yield* entry("index.html",strToU8(archivePage(space,photos,memories,now)));
    yield* entry("readme.txt",strToU8(archiveText(space,photos,memories)));
    verify();
    zip.end();
    if (failure) throw failure;
    yield* chunks.splice(0);
  } finally { zip.terminate(); }
}

function archiveText(space,photos,memories) {
  const date = time => new Date(time+8*3600000).toISOString().slice(0,10);
  return [
    "念归离线纪念册：解压全部文件后，双击 index.html 可一起查看故事、照片和回忆。","",
    space.name,space.years,"","生平故事",space.story || "（未填写）","",
    "照片",...photos.flatMap(p=>[p.file+"  "+(p.caption||"无说明"),...(p.description?["画面："+p.description]:[])]),"",
    "留言",...memories.flatMap(m=>[m.author+" · "+date(m.created)+(m.approved===1?"":m.approved===-1?" · 暂停展示":" · 待审核"),m.body,""]),
    "这是一份由念归导出的空间备份。请妥善保存，不要把私密内容转发给不相关的人。",
  ].join("\r\n");
}

function memoryList(memories) {
  return '<ol class="entries" role="list">'+memories.map(m=>'<li><article><p><strong>'+h(m.author)+'</strong> · <time datetime="'+new Date(m.created).toISOString()+'">'+localDate.format(m.created)+'</time></p><p class="prose">'+h(m.body)+'</p></article></li>').join("")+'</ol>';
}

export function archivePage(space, photos, memories, now) {
  const published = memories.filter(m=>m.approved===1), pending = memories.filter(m=>m.approved===0), paused = memories.filter(m=>m.approved===-1);
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'sha256-'+styleHash+'\'; img-src file:; base-uri \'none\'; form-action \'none\'">'+
    '<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>'+h(space.name)+' · 念归离线纪念册</title><style>'+styles+'</style></head><body><a class="skip" href="#main">跳到主要内容</a><main id="main" tabindex="-1">'+
    '<header><span class="folio"><b>MEMORA</b> / 念归离线纪念册</span><h1>'+h(space.name)+'</h1>'+(space.years?'<p>'+h(space.years)+'</p>':"")+
    '<p class="stamp">导出于 '+localDate.format(now)+'</p><p class="note">这份本地副本不受邀请权限保护，可能包含尚未公开的内容。请妥善保存。之后在念归修改或删除的内容，不会同步到这里。</p>'+
    '<nav aria-label="纪念册目录"><a href="#story">01 故事</a><a href="#album">02 相册</a><a href="#memories">03 回忆</a></nav></header>'+
    '<section id="story"><span class="folio" aria-hidden="true">01 / STORY</span><h2>留下来的故事</h2>'+(space.story?'<p class="prose">'+h(space.story)+'</p>':'<p class="quiet">这份备份还没有故事。</p>')+'</section>'+
    '<section id="album"><span class="folio" aria-hidden="true">02 / ALBUM</span><h2>留下来的照片</h2>'+
    (photos.length?'<ol class="plates" role="list">'+photos.map((photo,i)=>{
      const number = String(i+1).padStart(2,"0"), label = "打开第 "+(i+1)+" 张照片文件";
      const description = photo.description && photo.description!==photo.caption ? photo.description : "";
      return '<li><figure><a href="'+h(photo.file)+'" aria-label="'+label+'"'+(description?' aria-describedby="plate-'+number+'"':"")+'><img src="'+h(photo.file)+'" alt="'+h(description||photo.caption||"第 "+(i+1)+" 张纪念照片")+'" decoding="async"></a>'+
        '<figcaption><div class="plate-head"><span>FOLIO '+number+'</span>'+(photo.cover?'封面照片':"")+'</div>'+(photo.caption?'<div class="prose">'+h(photo.caption)+'</div>':"")+
        (description?'<details><summary>画面描述</summary><p class="prose" id="plate-'+number+'">'+h(description)+'</p></details>':"")+'</figcaption></figure></li>';
    }).join("")+'</ol>':'<p class="quiet">这份备份还没有照片。</p>')+'</section>'+
    '<section id="memories"><span class="folio" aria-hidden="true">03 / MEMORIES</span><h2>亲友留下的回忆</h2>'+
    (published.length?memoryList(published):'<p class="quiet">这份备份还没有已展示的回忆。</p>')+
    (pending.length?'<div class="pending"><h3>待审核回忆</h3><p class="quiet">以下内容在导出时尚未向访客展示。</p>'+memoryList(pending)+'</div>':"")+
    (paused.length?'<div class="pending"><h3>暂停展示的回忆</h3><p class="quiet">这些回忆在导出时已从纪念页隐藏，请勿转发。</p>'+memoryList(paused)+'</div>':"")+'</section></main>'+
    '<footer>念归 · 把想念，也把日常，好好留下。<br>离线纪念册无需联网或登录。</footer></body></html>';
}
