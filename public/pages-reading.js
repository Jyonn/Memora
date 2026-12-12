const reading=document.querySelector("[data-pages-reading]");
if (reading) {
  const api=reading.dataset.api, title=reading.querySelector("[data-reading-title]"), body=reading.querySelector("[data-reading-content]");
  const status=reading.querySelector("[data-reading-status]"), error=reading.querySelector("[data-reading-error]");
  const retry=reading.querySelector("[data-reading-retry]"), original=reading.querySelector("[data-reading-original]");
  const date=new Intl.DateTimeFormat("zh-CN",{dateStyle:"long",timeZone:"Asia/Shanghai"});
  let pending, revision=0, imageUrls=[];
  const idPattern=/^[A-Za-z\d_-]{16}$/;
  const node=(tag,text,klass)=>{
    const element=document.createElement(tag);
    if (text!==undefined) element.textContent=text;
    if (klass) element.className=klass;
    return element;
  };
  function link(path,text,klass="button outline") {
    const result=node("a",text,klass);
    result.href=path;
    return result;
  }
  function clear() {
    revision++;
    pending?.abort();
    body.replaceChildren();
    for (const url of imageUrls) URL.revokeObjectURL(url);
    imageUrls=[];
    body.hidden=original.hidden=true;
    original.removeAttribute("href");
    title.textContent="纪念空间";
  }
  function fail(message) {
    status.textContent="";
    error.textContent=message;
    error.hidden=retry.hidden=false;
  }
  async function request(path,controller) {
    return fetch(api+"/api/v1/memorials/"+path,{credentials:"include",cache:"no-store",redirect:"error",
      referrerPolicy:"no-referrer",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])});
  }
  function picture(photo,id,controller,current,cover=false) {
    const figure=node("figure",undefined,cover?"memorial-print":"reading-print"), image=node("img"), fallback=node("span","正在加载照片。","quiet");
    image.alt=photo.description||photo.caption||"纪念照片";
    image.hidden=true;
    figure.append(fallback,image);
    if (photo.caption) figure.append(node("figcaption",photo.caption));
    (async()=>{
      try {
        const response=await request(id+"/photos/"+photo.id,controller);
        if (current!==revision) return;
        if (response.status===404) {
          const access=await request(id,controller);
          if (current!==revision) return;
          if (access.status===404) {
            clear();
            fail("现在无法打开纪念空间。请重新打开亲友发来的邀请。");
            return;
          }
        }
        if (!response.ok||response.headers.get("content-type")!=="image/webp") throw new Error("Photo unavailable");
        const data=await response.blob();
        if (current!==revision) return;
        const target=URL.createObjectURL(data);
        imageUrls.push(target);
        image.src=target;
        image.hidden=false;
        fallback.hidden=true;
      } catch {
        if (current===revision) fallback.textContent="照片暂时无法显示。";
      }
    })();
    return figure;
  }
  function section(title) {
    const result=node("section",undefined,"memorial-section");
    result.append(node("h2",title));
    return result;
  }
  function render(data,id,controller,current) {
    const base=api+"/m/"+id;
    title.textContent=data.name;
    original.href=base;
    original.hidden=false;
    if (data.years) body.append(node("p",data.years,"years"));
    body.append(node("p","私密纪念空间","quiet"));
    if (data.cover&&idPattern.test(data.cover.id)) body.append(picture(data.cover,id,controller,current,true));
    const story=section("记得的那些日子");
    story.append(node("p",data.story||"关于这个人的故事，还在慢慢整理。",data.story?"story reading-prose":"quiet"));
    body.append(story);
    const album=section("留下来的照片"), list=node("ul",undefined,"photo-grid");
    for (const photo of data.photos.filter(photo=>idPattern.test(photo.id||""))) {
      const item=node("li"), open=link(base+"/album/"+photo.id,undefined,"reading-photo-link");
      open.setAttribute("aria-label",photo.caption||"打开纪念照片");
      open.append(picture(photo,id,controller,current));
      item.append(open);
      list.append(item);
    }
    if (list.childElementCount) album.append(list,link(base+(data.photoCount>6?"/album":"#album"),"查看完整相册"));
    else album.append(node("p","这里还没有照片。","quiet"));
    body.append(album);
    const memories=section("亲友留下的回忆");
    if (data.memories.length) {
      const entries=node("ul",undefined,"entry-list");
      for (const memory of data.memories) {
        const item=node("li"), heading=node("div");
        heading.append(node("strong",memory.author),node("span",date.format(memory.created),"quiet"));
        item.append(heading,node("p",memory.body,"reading-prose"));
        entries.append(item);
      }
      memories.append(entries);
    } else memories.append(node("p","还没有展示的回忆。","quiet"));
    memories.append(link(base+"#remember","去点灯或写回忆","button primary"));
    body.append(memories);
    body.hidden=false;
    status.textContent="";
  }
  async function load() {
    clear();
    const id=location.hash.slice(1), current=revision;
    error.hidden=retry.hidden=true;
    status.textContent="正在核对访问权限。";
    if (!idPattern.test(id)) {fail("请从亲友发来的邀请进入。");return;}
    const controller=new AbortController();
    pending=controller;
    try {
      const response=await request(id,controller);
      if (current!==revision) return;
      if (response.status===404) {fail("现在无法打开纪念空间。请重新打开亲友发来的邀请。");return;}
      if (!response.ok) throw new Error("Memorial not available");
      const data=await response.json();
      if (current!==revision) return;
      if (data.visibility==="public") {location.replace(api+"/m/"+id);return;}
      if (typeof data.name!=="string"||!Array.isArray(data.photos)||!Array.isArray(data.memories)) throw new Error("Invalid memorial");
      render(data,id,controller,current);
    } catch {
      if (current!==revision) return;
      clear();
      fail("暂时无法打开纪念空间。请稍后重试。");
    }
  }
  retry.addEventListener("click",load);
  const skip=document.querySelector('a.skip[href="#main"]'), main=document.querySelector("#main");
  skip?.addEventListener("click",event=>{
    event.preventDefault();
    main?.focus();
  });
  window.addEventListener("hashchange",load);
  window.addEventListener("pagehide",clear);
  window.addEventListener("pageshow",event=>{if(event.persisted) load();});
  load();
}
