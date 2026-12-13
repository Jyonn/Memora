const directory = document.querySelector("[data-pages-directory]");
if (directory) {
  const api=directory.dataset.api;
  const content=directory.querySelector("[data-directory-content]"), actions=directory.querySelector("[data-directory-actions]");
  const search=directory.querySelector("[data-directory-search]"), field=search.querySelector("input"), matches=directory.querySelector("[data-directory-match]");
  const retry=directory.querySelector("[data-directory-retry]"), logout=directory.querySelector("[data-directory-logout]");
  const review=directory.querySelector("[data-review-filter]");
  const status=directory.querySelector("[data-directory-status]"), error=directory.querySelector("[data-directory-error]");
  const date=new Intl.DateTimeFormat("zh-CN",{dateStyle:"long",timeZone:"Asia/Shanghai"});
  let groups=[], pending=null, epoch=0, checking;
  function node(tag,text,className) {
    const element=document.createElement(tag);
    if (text!==undefined) element.textContent=text;
    if (className) element.className=className;
    return element;
  }
  function link(path,text,className) {
    const a=node("a",text,className);
    a.href=path;
    return a;
  }
  const number=value=>Number.isSafeInteger(value)&&value>=0?value:0;
  const normalize=value=>String(value||"").normalize("NFKC").toLowerCase().replace(/[\s·•\-–—]+/g,"");
  function filter() {
    const query=normalize(field.value);
    const reviewing=review.getAttribute("aria-pressed")==="true";
    let count=0;
    for (const {section,items} of groups) {
      let found=0;
      for (const {item,words} of items) {
        item.hidden=!words.includes(query)||(reviewing&&!item.querySelector(".dashboard-queue"));
        if (!item.hidden) found++;
      }
      section.hidden=!found;
      count+=found;
    }
    matches.textContent=query||reviewing?(count?"找到 "+count+" 个空间。":"没有找到匹配的空间。请清除搜索或取消筛选。"):"";
  }
  function group(title,records,shared) {
    const section=node("section",undefined,shared?"shared-spaces":"owned-spaces"), list=node("ul",undefined,"space-list");
    const items=[];
    for (const record of records) {
      if (!/^[A-Za-z\d_-]{16}$/.test(record.id||"")||typeof record.name!=="string") continue;
      const path=api+"/spaces/"+record.id+"/edit", item=node("li"), information=node("div"), label=node("h3");
      label.append(shared?node("span",record.name):link(api+"/m/"+record.id,record.name));
      information.append(node("span",shared?"协管":record.visibility==="public"?"公开":"私密","badge"),label);
      const years=typeof record.years==="string"?record.years:"";
      if (years) information.append(node("span",years,"quiet"));
      else if (!shared&&number(record.created)&&record.created<=8640000000000000) information.append(node("span","创建于 "+date.format(record.created),"quiet"));
      if (number(record.pending)) information.append(link(path+"?section=moderation",record.pending+" 条待审核回忆","dashboard-queue"));
      const manage=link(path,shared?"打开协管空间":"管理","button outline");
      manage.setAttribute("aria-label",(shared?"打开协管空间":"管理")+"："+record.name);
      const photos=link(path+"?section=photos","整理相册","button quiet-button");
      photos.setAttribute("aria-label","整理相册："+record.name);
      const actions=node("div",undefined,"page-actions");
      actions.append(manage,photos);
      item.append(information,actions);
      if (!shared) {
        const story=link("/story/#"+record.id,"编辑故事","button quiet-button");
        story.setAttribute("aria-label","编辑故事："+record.name);
        const sharing=link("/sharing/#"+record.id,"邀请亲友","button quiet-button");
        sharing.setAttribute("aria-label","邀请亲友："+record.name);
        actions.append(story,sharing);
        const yearbook=link(api+"/spaces/"+record.id+"/yearbook","岁末年册","button quiet-button");
        yearbook.setAttribute("aria-label","岁末年册："+record.name);
        actions.append(yearbook);
      }
      list.append(item);
      items.push({item,words:normalize(record.name)+" "+normalize(years)});
    }
    if (!items.length) return;
    section.append(node("h2",title),list);
    content.append(section);
    groups.push({section,items});
  }
  function clear() {
    groups=[];
    content.replaceChildren();
    content.hidden=search.hidden=actions.hidden=true;
    review.setAttribute("aria-pressed","false");
    review.hidden=true;
    field.value="";
    matches.textContent="";
  }
  function render(payload) {
    const handover=number(payload.incoming?.handover), collaboration=number(payload.incoming?.collaboration);
    if (handover||collaboration) {
      const section=node("section",undefined,"incoming");
      const label=[handover?handover+" 项交接请求":"",collaboration?collaboration+" 项协管邀请":""].filter(Boolean).join("、");
      section.append(node("h2","收到的请求"),node("p",label,"quiet"),link(api+"/spaces","去管理目录核对","button outline"));
      content.append(section);
    }
    group("我负责的空间",payload.owned,false);
    group("与家人一起管理",payload.shared,true);
    if (!groups.length) {
      const empty=node("div",undefined,"empty");
      empty.append(node("h2","你还没有管理纪念空间"),node("p","先写下一个名字。照片和故事，可以慢慢补上。"));
      content.append(empty);
    }
    const count=groups.reduce((total,item)=>total+item.items.length,0);
    review.hidden=count<2||!content.querySelector(".dashboard-queue");
    search.hidden=count<3&&review.hidden;
    actions.hidden=content.hidden=false;
    document.dispatchEvent(new Event("memora-directory-ready"));
  }
  async function load() {
    clear();
    pending?.abort();
    const controller=new AbortController(), requestEpoch=++epoch;
    pending=controller;
    retry.hidden=error.hidden=true;
    status.textContent="正在读取你的纪念空间。";
    const timer=setTimeout(()=>controller.abort(),12000);
    try {
      const response=await fetch(api+"/api/v1/spaces/mine",{credentials:"include",cache:"no-store",redirect:"error",signal:controller.signal});
      if (requestEpoch!==epoch) return;
      if (response.status===401) {location.replace("/start/"); return;}
      if (!response.ok) throw new Error("Directory unavailable");
      const results=await response.json();
      if (requestEpoch!==epoch) return;
      if (!Array.isArray(results.owned)||!Array.isArray(results.shared)) throw new Error("Invalid directory");
      render(results);
      status.textContent="";
    } catch {
      if (requestEpoch!==epoch) return;
      clear();
      status.textContent="";
      error.textContent="暂时无法读取目录。请重试，或打开原管理目录。";
      retry.hidden=error.hidden=false;
    } finally { clearTimeout(timer); }
  }
  retry.addEventListener("click",load);
  field.addEventListener("input",filter);
  field.addEventListener("keydown",event=>{
    if (event.key==="Escape") { field.value=""; filter(); }
  });
  review.addEventListener("click",()=>{
    review.setAttribute("aria-pressed",String(review.getAttribute("aria-pressed")!=="true"));
    filter();
  });
  logout.addEventListener("click",async()=>{
    clear();
    pending?.abort();
    epoch++;
    status.textContent="正在退出登录。";
    try {
      const response=await fetch(api+"/api/v1/logout",{method:"POST",body:new URLSearchParams(),credentials:"include",
        cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000)});
      if (!response.ok) throw new Error("Logout not confirmed");
      location.replace("/start/");
    } catch {
      status.textContent="";
      error.textContent="暂时无法确认退出。若在使用共享设备，请打开「离开共享设备」完成清除。";
      error.hidden=false;
      error.focus();
    }
  });
  window.addEventListener("pagehide",()=>{epoch++; pending?.abort(); clear();});
  window.addEventListener("pageshow",event=>{if (event.persisted) load();});
  async function recheckVisible() {
    if (document.hidden||content.hidden||checking) return;
    const current=epoch;
    checking=true;
    try {
      const response=await fetch(api+"/api/v1/session",{credentials:"include",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000)});
      if (response.ok&&(await response.json()).authenticated===false&&current===epoch) {
        clear();
        location.replace("/start/");
      }
    } catch { /* Account and space actions still check the server session. */ }
    finally {checking=false;}
  }
  window.addEventListener("focus",recheckVisible);
  document.addEventListener("visibilitychange",recheckVisible);
  document.addEventListener("memora-browser-cleared",()=>{
    epoch++;
    pending?.abort();
    clear();
    location.replace("/");
  });
  load();
}
