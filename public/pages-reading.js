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
  async function request(path,controller,options) {
    return fetch(api+"/api/v1/memorials/"+path,{...options,credentials:"include",cache:"no-store",redirect:"error",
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
  function lamp(state,id,controller,current,base) {
    const panel=node("section",undefined,"light-panel"), art=node("div",undefined,"light-photo"), img=node("img");
    art.setAttribute("aria-hidden","true");
    img.src="/assets/evening-lamp.webp";
    img.alt="";
    img.width=720;
    img.height=480;
    img.loading="lazy";
    art.append(img);
    const content=node("div",undefined,"light-content"), label=node("p","留一盏灯","light-kicker");
    const heading=node("h2","点一盏灯"), description=node("p","不必写下什么，也可以留下一份想念。");
    heading.tabIndex=-1;
    const button=node("button","点亮这盏灯","button light-button"), confirmed=node("span","已点亮","light-state");
    const progress=node("p",undefined,"light-note"), problem=node("p",undefined,"light-note light-error");
    const fallback=link(base+"?check=light#light","在完整纪念页点灯","light-reopen");
    button.type="button";
    confirmed.hidden=problem.hidden=fallback.hidden=true;
    progress.setAttribute("role","status");
    problem.setAttribute("role","alert");
    problem.tabIndex=-1;
    content.append(label,heading,description,button,confirmed,progress,problem,fallback);
    panel.append(art,content);
    let sending=false;
    function showLit(moveFocus=false,announce=false) {
      panel.classList.add("lit");
      heading.textContent="今天的灯已经亮了";
      description.textContent="愿这盏灯陪你安静地待一会儿。";
      confirmed.hidden=false;
      button.hidden=true;
      progress.textContent=announce&&!moveFocus?"今天的灯已经亮了。":"";
      if (moveFocus) heading.focus({preventScroll:true});
    }
    if (state.lit) showLit();
    button.addEventListener("click",async()=>{
      if (sending) return;
      sending=true;
      button.setAttribute("aria-disabled","true");
      problem.hidden=fallback.hidden=true;
      progress.textContent="正在点灯。";
      try {
        const response=await request(id+"/light",controller,{method:"POST",body:new URLSearchParams({light_ticket:state.ticket||""})});
        if (current!==revision) return;
        if (response.status===404) {await load({focusError:true});return;}
        if (response.status===409) {
          progress.textContent="";
          problem.textContent="这次点灯已无法确认。请在完整纪念页重试。";
          problem.hidden=fallback.hidden=false;
          if (document.activeElement===button) problem.focus({preventScroll:true});
          return;
        }
        if (!response.ok || (await response.json()).lit!==true) throw new Error("Light not confirmed");
        if (current!==revision) return;
        showLit(document.activeElement===button,true);
      } catch {
        if (current!==revision) return;
        progress.textContent="";
        problem.textContent="还没收到点灯确认。可以再试一次，同一浏览器今天只记一盏灯。";
        button.textContent="再试一次";
        problem.hidden=fallback.hidden=false;
      } finally {
        sending=false;
        button.removeAttribute("aria-disabled");
      }
    });
    return panel;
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
    if (typeof data.light?.lit==="boolean") body.append(lamp(data.light,id,controller,current,base));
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
    memories.append(link(base+(data.light?"#write":"#remember"),data.light?"写下回忆":"去点灯或写回忆","button outline"));
    body.append(memories);
    body.hidden=false;
    status.textContent="";
  }
  async function load({focusError=false}={}) {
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
      if (response.status===404) {
        fail("现在无法打开纪念空间。请重新打开亲友发来的邀请。");
        if (focusError) error.focus();
        return;
      }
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
      if (focusError) error.focus();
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
