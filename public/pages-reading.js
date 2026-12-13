const reading=document.querySelector("[data-pages-reading]");
if (reading) {
  const api=reading.dataset.api, title=reading.querySelector("[data-reading-title]"), body=reading.querySelector("[data-reading-content]");
  const masthead=reading.querySelector("[data-reading-cover]"), portrait=reading.querySelector("[data-reading-portrait]"), years=reading.querySelector("[data-reading-years]");
  const status=reading.querySelector("[data-reading-status]"), error=reading.querySelector("[data-reading-error]");
  const retry=reading.querySelector("[data-reading-retry]"), original=reading.querySelector("[data-reading-original]");
  const date=new Intl.DateTimeFormat("zh-CN",{dateStyle:"long",timeZone:"Asia/Shanghai"});
  let pending, displayController, display, chapterIndex, revision=0, imageUrls=new Set(), composer, albumView, personalView, reportView, loaded, checking, sheltered, personalNotice;
  const idPattern=/^[A-Za-z\d_-]{16}$/;
  const proofPattern=/^[a-f\d]{64}$/;
  const draftPrefix=id=>"memora:tab-memory:v1:website:"+id+":";
  function discardTabDrafts(id,keep) {
    if (!idPattern.test(id||"")) return;
    try {
      const prefix=draftPrefix(id);
      for (let index=sessionStorage.length-1;index>=0;index--) {
        const key=sessionStorage.key(index);
        if (key?.startsWith(prefix)&&key!==keep) sessionStorage.removeItem(key);
      }
    } catch { /* Site data can be disabled in the browser. */ }
  }
  function readTabDraft(id,key) {
    if (!idPattern.test(id||"")||!proofPattern.test(key||"")) return null;
    try {
      const saved=JSON.parse(sessionStorage.getItem(draftPrefix(id)+key));
      if (saved&&Number.isSafeInteger(saved.expires)&&saved.expires>Date.now()&&saved.expires<=Date.now()+7200000&&
          typeof saved.text==="string"&&typeof saved.author==="string"&&saved.text.length+saved.author.length<=90000&&
          /^[A-Za-z\d_-]{32}$/.test(saved.submission||"")&&proofPattern.test(saved.proof||"")) return saved;
    } catch { /* An invalid or inaccessible record is not restored. */ }
    return null;
  }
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
    checking?.abort();
    loaded=checking=sheltered=personalNotice=undefined;
    chapterIndex?.dispose();
    chapterIndex=undefined;
    clearDisplay();
    display=undefined;
    composer?.dispose();
    composer=undefined;
    personalView?.close();
    personalView=undefined;
    reportView?.dispose();
    reportView=undefined;
    body.replaceChildren();
    body.hidden=original.hidden=true;
    original.removeAttribute("href");
    title.textContent="纪念空间";
    years.textContent="";
    retry.textContent="重新打开";
  }
  function clearDisplay() {
    displayController?.abort();
    displayController=undefined;
    albumView?.dispose();
    albumView=undefined;
    display?.replaceChildren();
    portrait.replaceChildren();
    portrait.hidden=years.hidden=true;
    masthead.classList.remove("has-cover");
    for (const url of imageUrls) URL.revokeObjectURL(url);
    imageUrls=new Set();
  }
  function fail(message) {
    status.textContent="";
    error.textContent=message;
    error.hidden=retry.hidden=false;
  }
  function closeRestricted(message,{id=loaded?.id,key,publicPage=false,verified=!sheltered}={}) {
    const sameReader=proofPattern.test(key||"")&&key===composer?.key;
    const currentDraft=verified||sameReader?composer?.draft():null;
    const draft=currentDraft?.text.trim()||currentDraft?.author.trim()?currentDraft:readTabDraft(id,key);
    const reason=verified||sameReader?reportView?.draft():null;
    discardTabDrafts(id);
    clear();
    fail(message);
    if (draft?.text.trim()||draft?.author.trim()||reason?.trim()||publicPage) {
      retry.hidden=true;
      const hasText=draft?.text.trim()||draft?.author.trim()||reason?.trim();
      const recovery=section(hasText?"先带走你写下的文字":"继续阅读");
      if (hasText) recovery.append(node("p","下面只显示你写的文字，不包含纪念内容。不会自动提交这些文字；请先复制，离开后不会保留。","quiet"));
      for (const [label,value] of [["你写的回忆",draft?.text],["你写的署名",draft?.author],["未提交的反馈说明，可复制",reason]]) {
        if (!value) continue;
        const field=node("label",undefined,"field"), input=node("textarea");
        input.value=value;
        input.readOnly=true;
        input.rows=label==="你写的回忆"?5:2;
        field.append(node("span",label),input);
        recovery.append(field);
      }
      if (reason?.trim()) recovery.append(link(api+"/privacy","查看如何联系念归","button quiet-button"));
      if (publicPage) recovery.append(link(api+"/m/"+id,"打开公开纪念页"));
      body.append(recovery);
      body.hidden=false;
    }
    error.focus();
  }
  async function request(path,controller,options) {
    return fetch(api+"/api/v1/memorials/"+path,{...options,credentials:"include",cache:"no-store",redirect:"error",
      referrerPolicy:"no-referrer",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])});
  }
  function picture(photo,id,controller,current,cover=false,{full=false,hasPreview=false,coverHasDisplay=false,urls=imageUrls}={}) {
    const figure=node("figure",undefined,full?"contact-print":cover?"memorial-print":"reading-print");
    const frame=full?node("div",undefined,"contact-window"):figure;
    const thumbnail=!full&&!cover;
    const placeholder=thumbnail?node("span",undefined,"photo-placeholder"):node("span","正在加载照片。","quiet");
    if (thumbnail) placeholder.setAttribute("aria-hidden","true");
    const coverDegraded=cover?node("p","当前显示的是较小的封面预览。","quiet reading-cover-quality"):null;
    const recovery=node("div",undefined,"contact-recovery"), message=node("p",undefined,"quiet");
    const reload=node("button","重新加载大图","button outline");
    const address=id+"/photos/"+photo.id;
    let shown, busy=false;
    const active=()=>current===revision&&!controller.signal.aborted;
    const release=url=>{if (urls.delete(url)) URL.revokeObjectURL(url);};
    frame.append(placeholder);
    if (full) figure.append(frame);
    const caption=photo.caption||full?node("figcaption",full?undefined:photo.caption):null;
    if (full&&caption) {
      const plate=node("span",undefined,"print-number");
      plate.setAttribute("aria-hidden","true");
      caption.append(plate,node("span",photo.caption||"未添加照片说明"));
    }
    if (caption) figure.append(caption);
    if (coverDegraded) {coverDegraded.hidden=true;figure.append(coverDegraded);}
    const description=full&&photo.description&&photo.description!==photo.caption?node("details",undefined,"photo-description"):null;
    if (description) {
      description.append(node("summary","画面描述"),node("p",photo.description));
      figure.append(description);
    }
    const largerCover=cover&&coverHasDisplay&&!navigator.connection?.saveData&&!matchMedia("(prefers-reduced-data: reduce)").matches&&
      (matchMedia("(min-width: 561px)").matches||devicePixelRatio>1);
    if (full) {
      message.setAttribute("role","status");
      message.tabIndex=-1;
      reload.type="button";
      recovery.hidden=true;
      recovery.append(message,reload);
      figure.append(recovery);
      reload.addEventListener("click",()=>load(true));
    }
    async function show(size,optional=false) {
      let url;
      try {
        const response=await request(address+size,controller);
        if (!active()) return;
        if (response.status===404) {
          const access=await request(id+"/access",controller);
          if (!active()) return;
          if (access.status===404) {
            closeRestricted("现在无法打开纪念空间。请重新打开亲友发来的邀请。");
          } else if (access.status===204) {
            return optional?"unavailable":"missing";
          }
          return "unavailable";
        }
        if (!response.ok||response.headers.get("content-type")!=="image/webp") return "unavailable";
        const data=await response.blob();
        if (!active()) return;
        url=URL.createObjectURL(data);
        urls.add(url);
        const image=node("img");
        image.alt=photo.description||photo.caption||"纪念照片";
        image.src=url;
        await image.decode();
        if (!active()) return;
        shown?.remove();
        if (shown) release(shown.src);
        placeholder.hidden=true;
        frame.prepend(image);
        shown=image;
        return "shown";
      } catch {
        return "unavailable";
      } finally {
        if (url&&shown?.src!==url) release(url);
      }
    }
    async function load(retrying=false) {
      if (busy||!active()) return;
      busy=true;
      if (retrying) {
        reload.setAttribute("aria-disabled","true");
        message.textContent="正在重新加载大图。";
      }
      try {
        let result=await show(full?"?size=full":largerCover?"?size=cover":"",largerCover);
        if (largerCover&&result==="unavailable"&&active()) {
          result=await show("");
          if (active()&&result==="shown") coverDegraded.hidden=false;
        }
        if (!active()) return;
        if (result==="shown") {
          if (retrying) {
            message.textContent="大图已加载。";
            if (document.activeElement===reload) message.focus({preventScroll:true});
            reload.hidden=true;
          }
          return;
        }
        if (!full) {
          if (thumbnail) {
            const open=figure.closest("a");
            placeholder.textContent="预览不可用";
            if (open) open.setAttribute("aria-label",placeholder.textContent+" · "+open.getAttribute("aria-label"));
          } else placeholder.textContent="照片暂时无法显示。";
          return;
        }
        recovery.hidden=false;
        const preview=result!=="missing"&&hasPreview&&!shown;
        if (preview) {
          message.textContent="大图暂时无法加载，正在尝试显示预览。";
          reload.hidden=true;
        }
        const fallback=preview?await show("?size=preview"):undefined;
        if (!active()) return;
        if (result==="missing"||fallback==="missing") {
          shown?.remove();
          if (shown) release(shown.src);
          shown=undefined;
          caption?.remove();
          description?.remove();
          placeholder.textContent="这张照片已无法打开。";
          placeholder.hidden=false;
          message.textContent="你可以继续翻看其他照片。";
          if (document.activeElement===reload) message.focus({preventScroll:true});
          reload.hidden=true;
        } else {
          if (!shown) placeholder.textContent="照片暂时无法显示。";
          message.textContent=shown?"当前显示的是预览。你可以重新加载大图。":"你可以重新加载大图，或继续翻看相册。";
          reload.hidden=false;
        }
      } finally {
        busy=false;
        reload.removeAttribute("aria-disabled");
      }
    }
    load();
    return figure;
  }
  function section(title) {
    const result=node("section",undefined,"memorial-section");
    result.append(node("h2",title));
    return result;
  }
  function privateAlbum(id,base,current) {
    const panel=node("section",undefined,"reading-album album-edition"), heading=node("h3","完整相册");
    const controls=node("div",undefined,"page-actions"), back=node("button","返回纪念页","button outline");
    const interior=node("div"), status=node("p",undefined,"quiet"), problem=node("p",undefined,"notice error");
    back.type="button";
    heading.tabIndex=-1;
    status.setAttribute("role","status");
    problem.setAttribute("role","alert");
    problem.tabIndex=-1;
    problem.hidden=panel.hidden=true;
    controls.append(back,link(base+"/album","在原相册打开","button quiet-button"));
    panel.append(heading,controls,status,problem,interior);
    let controller, urls=new Set(), source, page=1;
    function reset() {
      controller?.abort();
      for (const url of urls) URL.revokeObjectURL(url);
      urls=new Set();
      interior.replaceChildren();
      problem.hidden=true;
      status.textContent="";
    }
    function close() {
      reset();
      panel.hidden=true;
      source?.focus();
    }
    back.addEventListener("click",close);
    panel.addEventListener("keydown",event=>{
      if (event.key==="Escape") {event.preventDefault();close();}
      else if ((event.key==="ArrowLeft"||event.key==="ArrowRight")&&!event.defaultPrevented&&!event.isComposing&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey) {
        const turn=interior.querySelector(event.key==="ArrowLeft"?"[data-previous-photo]":"[data-next-photo]");
        if (turn) {event.preventDefault();turn.click();}
      }
    });
    const button=(label,action,kind="outline")=>{
      const control=node("button",label,"button "+kind);
      control.type="button";
      control.addEventListener("click",action);
      return control;
    };
    async function show(selected=null,requested=1,trigger,returnTo) {
      if (trigger) source=trigger;
      reset();
      panel.hidden=false;
      panel.classList.toggle("album-plate",Boolean(selected));
      heading.textContent=selected?"翻看照片":"完整相册";
      heading.focus();
      status.textContent="正在打开相册。";
      const session=controller=new AbortController();
      try {
        const response=await request(id+"/album?"+new URLSearchParams(selected?{photo:selected}:{page:String(requested)}),session);
        const data=await response.json();
        if (session.signal.aborted||current!==revision) return;
        status.textContent="";
        if (response.status===404&&data.photoMissing===true) {
          problem.textContent="这张照片已无法打开。你可以继续翻看相册。";
          problem.hidden=false;
          problem.focus();
          interior.append(button("返回相册",()=>show(null,page)));
          return;
        }
        if (response.status===404) {closeRestricted("现在无法打开相册。请重新打开亲友发来的邀请。");return;}
        if (!response.ok||!Array.isArray(data.photos)) throw new Error("Album unavailable");
        page=data.page;
        if (data.detail) {
          const {photo,hasPreview,number,previous,next}=data.detail;
          const nav=node("nav",undefined,"contact-turns");
          nav.setAttribute("aria-label","翻阅照片");
          const turn=(target,label,key)=>{
            if (!idPattern.test(target||"")) return node("span");
            const control=button(label,()=>show(target));
            control.dataset[key]="";
            return control;
          };
          const numbering="第 "+number+" 张 / 共 "+data.total+" 张";
          nav.append(turn(previous,"上一张","previousPhoto"),node("p",numbering),turn(next,"下一张","nextPhoto"));
          status.textContent=numbering;
          const print=picture(photo,id,session,current,false,{full:true,hasPreview,urls});
          print.querySelector("figcaption .print-number").textContent="PL. "+String(number).padStart(2,"0");
          const hint=node("p","在照片上左右滑动，或用上方按钮翻页。","quiet album-gesture-hint");
          hint.hidden=true;
          if ((previous||next)&&typeof bindAlbumSwipe==="function") {
            bindAlbumSwipe(print.querySelector(".contact-window"),hint,direction=>{
              if (document.hidden||sheltered||session.signal.aborted) return;
              const target=direction==="next"?next:previous;
              if (idPattern.test(target||"")) show(target);
            },session.signal);
          }
          interior.append(nav,print,hint);
          const actions=node("div",undefined,"page-actions");
          const feedback=reportView?.action("反馈这张照片",{id:photo.id,number})||link(base+"/album/"+photo.id+"/report?from=album","反馈这张照片","button quiet-button");
          actions.append(button("返回相册",()=>show(null,page,undefined,photo.id)),feedback);
          interior.append(actions);
        } else {
          const list=node("ul",undefined,"photo-grid");
          let lastPrint;
          data.photos.filter(photo=>idPattern.test(photo.id||"")).forEach((photo,index)=>{
            const item=node("li"), open=link(base+"/album/"+photo.id+"?from=album",undefined,"reading-photo-link");
            open.setAttribute("aria-label",photo.caption||"打开第 "+((page-1)*6+index+1)+" 张照片");
            if (photo.id===returnTo) lastPrint=open;
            open.append(picture(photo,id,session,current,false,{urls}));
            open.addEventListener("click",event=>{
              if (event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey) return;
              event.preventDefault();
              show(photo.id);
            });
            item.append(open);
            list.append(item);
          });
          status.textContent=data.total?"共 "+data.total+" 张 · 第 "+page+" / "+data.pages+" 页":"相册里还没有照片。";
          if (list.childElementCount) interior.append(list);
          if (data.pages>1) {
            const pagination=node("nav",undefined,"page-actions");
            pagination.setAttribute("aria-label","相册分页");
            if (page>1) pagination.append(button("上一页",()=>show(null,page-1)));
            if (page<data.pages) pagination.append(button("下一页",()=>show(null,page+1)));
            interior.append(pagination);
          }
          if (lastPrint&&document.activeElement===heading) lastPrint.focus();
        }
      } catch {
        if (session.signal.aborted||current!==revision) return;
        status.textContent="";
        problem.textContent="暂时无法加载相册。请重试，或在原相册打开。";
        problem.hidden=false;
        interior.append(button("重试",()=>show(selected,requested)));
      }
    }
    return {panel,show,dispose:reset};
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
    const content=node("div",undefined,"light-content"), label=node("p","MEMORA / 03","light-kicker");
    label.setAttribute("aria-hidden","true");
    const heading=node("h2","点一盏灯"), description=node("p","仅当前浏览器可见。");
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
    let sending=false, expired=false;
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
      if (sending||expired) return;
      sending=true;
      button.textContent="等待确认…";
      button.setAttribute("aria-disabled","true");
      problem.hidden=fallback.hidden=true;
      progress.textContent="正在点灯。";
      try {
        const response=await request(id+"/light",controller,{method:"POST",body:new URLSearchParams({light_ticket:state.ticket||""})});
        if (current!==revision||controller.signal.aborted) return;
        if (response.status===404) {closeRestricted("现在无法点灯。请重新打开亲友发来的邀请。");return;}
        if (response.status===409) {
          expired=true;
          button.textContent="当前页面无法点灯";
          progress.textContent="";
          problem.textContent="这次点灯已无法确认。请在完整纪念页重试。";
          problem.hidden=fallback.hidden=false;
          if (document.activeElement===button) problem.focus({preventScroll:true});
          return;
        }
        if (!response.ok || (await response.json()).lit!==true) throw new Error("Light not confirmed");
        if (current!==revision||controller.signal.aborted) return;
        showLit(document.activeElement===button,true);
      } catch {
        if (current!==revision||controller.signal.aborted) return;
        progress.textContent="";
        problem.textContent="还没收到点灯确认。可以再试一次，同一浏览器今天只记一盏灯。";
        button.textContent="再试一次";
        problem.hidden=fallback.hidden=false;
      } finally {
        sending=false;
        if (!expired) button.removeAttribute("aria-disabled");
      }
    });
    return panel;
  }
  const validComposer=state=>state&&/^[A-Za-z\d_-]{32}$/.test(state.submission)&&/^[a-f\d]{64}$/.test(state.proof)&&
    typeof state.audience==="string"&&typeof state.submit==="string"&&Number.isSafeInteger(state.limits?.body)&&Number.isSafeInteger(state.limits?.author);

  function feedbackForm(id,current) {
    const panel=node("section",undefined,"reading-feedback"), heading=node("h2"), intro=node("p",undefined,"quiet");
    heading.id="reading-feedback-title";
    heading.tabIndex=-1;
    panel.id="reading-feedback";
    panel.setAttribute("aria-labelledby",heading.id);
    const form=node("form",undefined,"stack"), field=node("label",undefined,"field"), reason=node("textarea"), count=node("small");
    const problem=node("p",undefined,"notice error"), status=node("p",undefined,"quiet"), controls=node("div",undefined,"page-actions");
    const send=node("button","提交反馈","button primary"), back=node("button","返回阅读","button outline");
    const recheck=node("button","重试准备反馈","button outline"), change=node("button","改为反馈这个空间","button outline");
    const contact=link(api+"/privacy","其他联系方式","button quiet-button");
    send.type="submit";
    recheck.type=change.type=back.type="button";
    form.method="post";
    form.autocomplete="off";
    reason.name="reason";
    reason.rows=4;
    reason.required=true;
    count.id="reading-feedback-count";
    reason.setAttribute("aria-describedby",count.id);
    problem.setAttribute("role","alert");
    status.setAttribute("role","status");
    field.append(node("span","问题说明"),reason,count);
    controls.append(send,recheck,change,back,contact);
    form.append(field,problem,status,controls);
    panel.append(heading,intro,form);
    panel.hidden=problem.hidden=recheck.hidden=change.hidden=true;
    let source, photo=null, ticket, pending, sending=false, finished=false;
    const guard=event=>{event.preventDefault();event.returnValue=true;};
    const endpoint=()=>id+"/report"+(photo?"/photo/"+photo.id:"");
    function lengths() {
      const used=[...reason.value.trim()].length;
      count.textContent=used>1000?"超出 "+(used-1000)+" 字 · 最多 1000 字":"还可写 "+(1000-used)+" 字 · 最多 1000 字";
      if (used>1000) reason.setAttribute("aria-invalid","true");
      else reason.removeAttribute("aria-invalid");
      return used;
    }
    function issue(text) {problem.textContent=text;problem.hidden=false;}
    function unavailable() {
      ticket=undefined;
      change.hidden=false;
      send.disabled=true;
      issue("这张照片已无法打开，说明没有提交。若仍想告诉念归，可以改为反馈整个空间。");
    }
    async function prepare() {
      pending?.abort();
      const controller=pending=new AbortController();
      const valid=()=>current===revision&&!controller.signal.aborted;
      ticket=undefined;
      problem.hidden=recheck.hidden=change.hidden=send.disabled=true;
      status.textContent="正在准备反馈。";
      try {
        const response=await request(endpoint(),controller);
        if (!valid()) return;
        if (response.status===404) {closeRestricted("现在无法反馈这个空间。请重新打开原邀请，或联系念归。");return;}
        const data=await response.json();
        if (!valid()) return;
        if (response.status===409&&data.photoMissing) {unavailable();return;}
        if (!response.ok||!/^\d{13}\.[A-Za-z\d_-]{16}\.[a-f\d]{64}$/.test(data.ticket||"")) throw new Error("No feedback ticket");
        ticket=data.ticket;
        send.disabled=false;
      } catch {
        if (!valid()) return;
        issue("暂时无法准备反馈。说明仍在，可以重试。");
        recheck.hidden=false;
      } finally {if (valid()) status.textContent="";}
    }
    function label() {
      heading.textContent=photo?"反馈这张照片":"反馈这个纪念空间";
      intro.textContent=(photo?"反馈关联你打开表单时相册的第 "+photo.number+" 张照片。":"反馈仅关联这个纪念空间。")+"只有念归处理人员可以看到，不会显示给空间负责人或访客。请不要填写证件号码或联系方式。";
    }
    function open(target,trigger) {
      if (sending) return;
      const changed=target?.id!==photo?.id;
      const keep=reason.value.trim()&&changed;
      source=trigger;
      panel.hidden=false;
      if (!keep&&changed) {
        photo=target;
        ticket=undefined;
      }
      if (finished) {
        finished=false;
        field.hidden=send.hidden=false;
        ticket=undefined;
      }
      label();
      heading.focus();
      if (keep) {
        if (!ticket&&!change.hidden) change.focus();
        else {
          issue("先前的说明仍关联原来的反馈对象。请先提交，或清空说明后再选择其他反馈对象。");
          if (!ticket) recheck.hidden=false;
        }
      } else if (!ticket) prepare();
      lengths();
    }
    function dismiss() {
      if (sending) return;
      pending?.abort();
      panel.hidden=true;
      if (source?.isConnected&&source.getClientRects().length) source.focus();
      else title.focus();
    }
    reason.addEventListener("input",()=>{
      lengths();
      if (reason.value.trim()) window.addEventListener("beforeunload",guard);
      else window.removeEventListener("beforeunload",guard);
    });
    recheck.addEventListener("click",()=>{heading.focus();prepare();});
    change.addEventListener("click",()=>{
      photo=null;
      label();
      heading.focus();
      prepare();
    });
    back.addEventListener("click",dismiss);
    panel.addEventListener("keydown",event=>{if (event.key==="Escape") {event.preventDefault();dismiss();}});
    form.addEventListener("submit",async event=>{
      event.preventDefault();
      if (sending||!ticket||finished) return;
      const length=lengths();
      if (!length||length>1000) {issue("请核对说明字数后再提交，原文仍在。");reason.focus();return;}
      const data=new URLSearchParams({reason:reason.value,report_ticket:ticket});
      const controller=pending=new AbortController();
      const valid=()=>current===revision&&!controller.signal.aborted;
      sending=reason.readOnly=true;
      problem.hidden=true;
      send.setAttribute("aria-disabled","true");
      status.textContent="正在提交给念归。";
      try {
        const response=await request(endpoint()+"/send",controller,{method:"POST",body:data});
        if (!valid()) return;
        if (response.status===404) {closeRestricted("现在无法反馈这个空间。说明没有确认提交。");return;}
        const receipt=await response.json();
        if (!valid()) return;
        if (response.status===409&&receipt.photoMissing) {unavailable();change.focus();return;}
        if (response.status===409&&receipt.ticketExpired) {
          ticket=undefined;
          send.disabled=true;
          recheck.hidden=false;
          issue("这份反馈已超过确认期限。说明仍在；只有你重新准备并提交，才会另发一条反馈。");
          recheck.focus();
          return;
        }
        if (!response.ok&&response.status<500&&typeof receipt.error==="string") {issue(receipt.error);return;}
        if (!response.ok||receipt.received!==true) throw new Error("No report receipt");
        reason.value="";
        window.removeEventListener("beforeunload",guard);
        ticket=undefined;
        field.hidden=send.hidden=finished=true;
        status.textContent="反馈已交给念归，无需重复提交。";
        if (panel.contains(document.activeElement)||document.activeElement===document.body) back.focus();
      } catch {
        if (valid()) issue("还没收到反馈确认。说明仍在，原样重试不会重复提交。");
      } finally {
        if (valid()) {
          sending=reason.readOnly=false;
          send.removeAttribute("aria-disabled");
          if (!finished) status.textContent="";
        }
      }
    });
    return {panel,draft:()=>reason.value,dispose:()=>{pending?.abort();window.removeEventListener("beforeunload",guard);},action(label,target=null) {
      const control=node("button",label,"button quiet-button");
      control.type="button";
      control.setAttribute("aria-controls",panel.id);
      control.addEventListener("click",()=>open(target,control));
      return control;
    }};
  }

  function personalMemories(id,current,trigger) {
    const panel=node("section",undefined,"reading-receipts"), heading=node("h3","我的回忆"), intro=node("p",undefined,"quiet");
    const content=node("div"), status=node("p",undefined,"quiet"), problem=node("p",undefined,"notice error");
    heading.id="reading-personal-title";
    heading.tabIndex=-1;
    status.setAttribute("role","status");
    problem.setAttribute("role","alert");
    panel.setAttribute("aria-labelledby",heading.id);
    panel.id="reading-personal";
    function button(label,action,kind="outline") {
      const result=node("button",label,"button "+kind);
      result.type="button";
      result.addEventListener("click",action);
      return result;
    }
    const dismiss=button("关闭我的回忆",dismissPanel,"quiet-button");
    const controls=node("div",undefined,"page-actions");
    controls.append(dismiss,link(api+"/shared-device","清除本浏览器的访问权限","button quiet-button"));
    panel.append(heading,intro,controls,status,problem,content);
    panel.hidden=problem.hidden=true;
    let active, page=1, withdrawing=false;
    function dismissPanel() { if (!withdrawing) close(true); }
    function reset() {
      active?.abort();
      active=undefined;
      withdrawing=false;
      dismiss.removeAttribute("aria-disabled");
      trigger.removeAttribute("aria-disabled");
      content.replaceChildren();
      problem.textContent=status.textContent="";
      problem.hidden=true;
    }
    function close(focus=false) {
      if (panel.hidden) return;
      reset();
      panel.hidden=true;
      trigger.setAttribute("aria-expanded","false");
      if (focus) trigger.focus();
    }
    function view(title,note) {
      reset();
      panel.hidden=false;
      trigger.setAttribute("aria-expanded","true");
      heading.textContent=title;
      intro.textContent=note;
      heading.focus();
    }
    function issue(message) {
      problem.textContent=message;
      problem.hidden=false;
    }
    function confirm(item) {
      const impact=item.approved===1?"撤回后，亲友不会再在这里看到这条回忆。":item.approved===-1?"撤回后，家人不能再恢复展示。":"撤回后，这条回忆将从家人的待审核列表中移除。";
      view("撤回这条回忆？",impact+"撤回后无法恢复。");
      const actions=node("div",undefined,"page-actions"), remove=button("确认撤回",withdraw,"danger-button");
      const keep=button("保留回忆",()=>{if (!withdrawing) show(page);});
      actions.append(keep,remove);
      content.append(node("blockquote",item.body,"memory-preview"),actions);
      async function withdraw() {
        if (withdrawing) return;
        withdrawing=true;
        active?.abort();
        const controller=active=new AbortController();
        const valid=()=>current===revision&&!controller.signal.aborted;
        problem.hidden=true;
        for (const control of [remove,keep,dismiss,trigger]) control.setAttribute("aria-disabled","true");
        status.textContent="正在确认撤回。";
        try {
          const response=await request(id+"/my-memories/"+item.id+"/withdraw",controller,{method:"POST",body:new URLSearchParams({proof:item.proof})});
          const result=await response.json();
          if (!valid()) return;
          if (response.status===404&&!result.memoryMissing) {closeRestricted("现在无法查看我的回忆。请重新打开亲友发来的邀请。");return;}
          if (response.status===409&&result.memoryChanged) {await show(page,"这条回忆的展示状态已改变。请核对后再决定是否撤回。");return;}
          const message=response.ok&&result.withdrawn?"你的这条回忆已撤回。":response.status===404&&result.memoryMissing?"这条回忆已不在你的记录中。":"";
          if (!message) throw new Error("Unconfirmed withdrawal");
          close(true);
          personalNotice=message;
          await recheckVisible();
        } catch {
          if (valid()) {
            status.textContent="";
            issue("还没收到撤回确认。可以重试，或返回「我的回忆」核对。");
          }
        } finally {
          if (active===controller) {
            withdrawing=false;
            for (const control of [remove,keep,dismiss,trigger]) control.removeAttribute("aria-disabled");
          }
        }
      }
    }
    async function show(requested=1,message="") {
      view("我的回忆","这里只显示用当前浏览器提交的回忆。共用设备的人也可能打开此处，请在离开前清除访问权限。");
      status.textContent="正在核对投稿记录。";
      const controller=active=new AbortController();
      try {
        const response=await request(id+"/my-memories?page="+requested,controller);
        if (controller.signal.aborted||current!==revision) return;
        if (response.status===404) {closeRestricted("现在无法查看我的回忆。请重新打开亲友发来的邀请。");return;}
        const data=await response.json();
        if (controller.signal.aborted||current!==revision) return;
        if (!response.ok||!Array.isArray(data.items)) throw new Error("Personal memories unavailable");
        page=data.page;
        const list=node("ul",undefined,"entry-list");
        for (const item of data.items) {
          if (!idPattern.test(item.id||"")||!/^[a-f\d]{64}$/.test(item.proof||"")) continue;
          const row=node("li"), meta=node("div"), tools=node("div",undefined,"receipt-tools");
          const excerpt=node("p",item.body), withdraw=button("撤回这条回忆",()=>confirm(item),"quiet-button");
          excerpt.id="reading-personal-"+item.id;
          withdraw.setAttribute("aria-describedby",excerpt.id);
          meta.append(node("strong",item.author),node("span",date.format(item.created),"quiet"));
          tools.append(node("span",item.approved===1?"已展示":item.approved===-1?"已暂停展示":"待家人审核","badge"),withdraw);
          row.append(meta,excerpt,tools);
          list.append(row);
        }
        if (list.childElementCount) content.append(list);
        else content.append(node("p","这个浏览器没有可查看的回忆。若曾在其他浏览器提交，请回到原浏览器查看。","quiet"));
        if (data.pages>1) {
          const nav=node("nav",undefined,"page-actions");
          nav.setAttribute("aria-label","我的回忆翻页");
          if (page>1) nav.append(button("上一页",()=>show(page-1)));
          if (page<data.pages) nav.append(button("下一页",()=>show(page+1)));
          content.append(nav);
        }
        status.textContent=(message?message+" ":"")+(data.total?"共 "+data.total+" 条 · 第 "+page+" / "+data.pages+" 页":"");
      } catch {
        if (controller.signal.aborted||current!==revision) return;
        status.textContent="";
        issue("暂时无法打开投稿记录。可以重试，正在写的文字仍在。");
        content.append(button("重试",()=>show(requested,message)));
      }
    }
    trigger.setAttribute("aria-controls",panel.id);
    trigger.setAttribute("aria-expanded","false");
    trigger.addEventListener("click",()=>panel.hidden?show():dismissPanel());
    panel.addEventListener("keydown",event=>{if (event.key==="Escape") {event.preventDefault();dismissPanel();}});
    return {panel,close,contains:element=>panel.contains(element)};
  }
  function writeMemory(initial,id,controller,current,base,hasPersonalMemories) {
    const wrap=node("section",undefined,"write-panel reading-write"), form=node("form",undefined,"pen-form stack");
    const heading=node("h2","写一段回忆","entry-title"), audience=node("p",initial.audience,"memory-audience");
    audience.id="reader-memory-audience";
    const note=node("p","请勿写下联系方式等私人信息。未提交的文字默认不保存。","quiet");
    const text=node("textarea"), author=node("input");
    text.required=true;
    text.rows=6;
    text.name="memory";
    author.name="author";
    author.placeholder="留空将显示为「一位亲友」";
    form.autocomplete="off";
    form.method="post";
    const problem=node("p",undefined,"notice error"), status=node("p",undefined,"quiet");
    problem.hidden=true;
    problem.tabIndex=-1;
    problem.setAttribute("role","alert");
    status.setAttribute("role","status");
    const receipt=node("div",undefined,"memory-receipt"), receiptStatus=node("p",undefined,"notice"), receiptHelp=node("p","在原来的浏览器里查看审核状态，也可以撤回自己的回忆。","quiet");
    receiptStatus.setAttribute("role","status");
    receiptStatus.tabIndex=-1;
    const action=node("button",initial.submit,"button primary"), actions=node("div",undefined,"page-actions");
    action.type="submit";
    const personal=hasPersonalMemories?node("button","查看我的回忆","button outline"):link(base+"/my-memories","查看我的回忆","button outline");
    if (hasPersonalMemories) {
      personal.type="button";
      personalView=personalMemories(id,current,personal);
    }
    actions.append(action);
    receipt.append(receiptStatus,receiptHelp,personal);
    let state=initial, sending=false;
    const local=node("div",undefined,"memory-draft"), localLabel=node("label"), localSwitch=node("input");
    const localNote=node("p","开启后，两小时内可在此标签页刷新找回。未提交的文字只留在浏览器，不会上传。共享设备上请勿开启。","quiet");
    const localStatus=node("p",undefined,"quiet");
    localSwitch.type="checkbox";
    localNote.id="reader-tab-draft-note";
    localSwitch.setAttribute("aria-describedby",localNote.id);
    localStatus.setAttribute("role","status");
    localLabel.append(localSwitch," 暂存在此标签页");
    local.append(localLabel,localNote,localStatus);
    local.hidden=true;
    const fields=[[text,"你记得的事",initial.limits.body,"body"],[author,"署名 · 选填",initial.limits.author,"author"]].map(([input,label,max,key])=>{
      const field=node("label",undefined,"field"), count=node("small");
      count.id="reader-memory-count-"+key;
      input.setAttribute("aria-describedby",audience.id+" "+count.id);
      field.append(node("span",label),input,count);
      form.append(field);
      return {input,max,count};
    });
    form.append(local,problem,actions,status);
    wrap.append(heading,audience,note,form,receipt);
    queueMicrotask(()=>document.dispatchEvent(new Event("memora-reading-ready")));
    if (personalView) wrap.append(personalView.panel);
    const preventLoss=event=>{event.preventDefault();event.returnValue=true;};
    const draft=()=>({text:text.value,author:author.value});
    const hasText=()=>Boolean(text.value.trim()||author.value.trim());
    let key="", expires=0, timer;
    function guard() {
      if (hasText()&&!localSwitch.checked) window.addEventListener("beforeunload",preventLoss);
      else window.removeEventListener("beforeunload",preventLoss);
    }
    function forget() {
      clearTimeout(timer);
      expires=0;
      try {if (key) sessionStorage.removeItem(key);}
      catch {localStatus.textContent="无法清除暂存。请关闭此标签页，或清除此站点的浏览器数据。";}
    }
    function schedule() {
      clearTimeout(timer);
      if (expires) timer=setTimeout(()=>{
        localSwitch.checked=false;
        localStatus.textContent="暂存已到期，当前输入仍在。";
        forget();
        guard();
      },Math.max(0,expires-Date.now())+5);
    }
    function persist() {
      if (!key||!localSwitch.checked) return;
      if (!hasText()) {forget();localStatus.textContent="开始输入后才会暂存。";return;}
      if (expires&&expires<=Date.now()) {
        localSwitch.checked=false;
        localStatus.textContent="暂存已到期，当前输入仍在。";
        forget();
        return;
      }
      expires ||= Date.now()+2*60*60*1000;
      try {
        if (text.value.length+author.value.length>90000) throw new Error("Draft exceeds local storage limit");
        sessionStorage.setItem(key,JSON.stringify({...draft(),submission:state.submission,proof:state.proof,expires}));
        if (localStatus.textContent!=="已暂存在此标签页。") localStatus.textContent="已暂存在此标签页。";
        schedule();
      } catch {
        localSwitch.checked=false;
        localStatus.textContent="此浏览器未能暂存，离开前可先自行复制。";
        forget();
      }
    }
    localSwitch.addEventListener("change",()=>{
      if (localSwitch.checked) persist();
      else {localStatus.textContent="已关闭暂存，当前输入仍在。";forget();}
      guard();
    });
    function lengths() {
      let invalid;
      for (const {input,max,count} of fields) {
        const used=[...input.value.trim().replace(/\r\n/g,"\n")].length;
        count.textContent=used>max?"超出 "+(used-max)+" 字 · 最多 "+max+" 字":"还可写 "+(max-used)+" 字 · 最多 "+max+" 字";
        if (used>max) {input.setAttribute("aria-invalid","true");invalid||=input;}
        else input.removeAttribute("aria-invalid");
      }
      return invalid;
    }
    form.addEventListener("input",()=>{
      lengths();
      persist();
      guard();
    });
    function reject(message) {
      problem.textContent=message;
      problem.hidden=false;
      if (form.contains(document.activeElement)||document.activeElement===document.body) problem.focus({preventScroll:true});
    }
    form.addEventListener("submit",async event=>{
      event.preventDefault();
      if (sending) return;
      problem.hidden=true;
      status.textContent="";
      const tooLong=lengths();
      if (tooLong) {reject("请删减超出的文字后再提交，原文仍在。");tooLong.focus();return;}
      receiptStatus.textContent="";
      const payload=new URLSearchParams({memory:text.value,author:author.value,submission:state.submission,memory_scope:state.proof});
      sending=text.readOnly=author.readOnly=localSwitch.disabled=true;
      action.setAttribute("aria-disabled","true");
      status.textContent="正在提交回忆。";
      try {
        const response=await request(id+"/memory",controller,{method:"POST",body:payload});
        if (current!==revision) return;
        if (response.status===404) {closeRestricted("现在无法提交回忆。请先复制文字，再重新打开亲友发来的邀请。");return;}
        const reply=await response.json();
        if (current!==revision) return;
        if (response.status===409&&reply.visibility==="public") {publicChanged(id,reply.draftKey);return;}
        if (response.status===409&&/^[a-f\d]{64}$/.test(reply.proof)&&typeof reply.audience==="string"&&typeof reply.submit==="string") {
          state={...state,proof:reply.proof};
          audience.textContent=reply.audience;
          action.textContent=reply.submit;
          reject("可见范围有变化。请核对后再提交，文字仍在。");
          persist();
          guard();
        } else if (!response.ok && typeof reply.error==="string") reject(reply.error);
        else if (response.ok&&validComposer(reply.next)&&["memory","accepted","memoryReceived"].includes(reply.result)) {
          state=reply.next;
          audience.textContent=state.audience;
          action.textContent=state.submit;
          text.value=author.value="";
          localSwitch.checked=false;
          localStatus.textContent="";
          forget();
          lengths();
          window.removeEventListener("beforeunload",preventLoss);
          receiptStatus.textContent=reply.result==="memory"?"已交给家人。审核通过后才会展示。":reply.result==="accepted"?"这段回忆已发布。":"这次提交已处理，没有重复保存。";
          if (form.contains(document.activeElement)||document.activeElement===document.body) receiptStatus.focus();
        } else throw new Error("Unconfirmed memory receipt");
      } catch {
        if (current===revision) reject("还没收到提交确认。文字仍在，原样重试不会重复保存。");
      } finally {
        if (status.textContent==="正在提交回忆。") status.textContent="";
        sending=text.readOnly=author.readOnly=localSwitch.disabled=false;
        action.removeAttribute("aria-disabled");
      }
    });
    if (proofPattern.test(initial.draftKey||"")) {
      key=draftPrefix(id)+initial.draftKey;
      discardTabDrafts(id,key);
      try {
        const raw=sessionStorage.getItem(key);
        local.hidden=false;
        if (raw) {
          const saved=readTabDraft(id,initial.draftKey);
          if (saved) {
            expires=saved.expires;
            text.value=saved.text;
            author.value=saved.author;
            state={...state,submission:saved.submission,proof:saved.proof};
            localSwitch.checked=true;
            localStatus.textContent="已找回此标签页暂存的文字。";
            if (saved.proof!==initial.proof) {
              action.textContent="核对范围后提交";
              problem.textContent="可见范围可能已变化。请按当前提示核对，文字不会自动提交。";
              problem.hidden=false;
            }
            schedule();
          } else forget();
        }
      } catch { /* No restoration is offered without browser storage. */ }
    }
    lengths();
    guard();
    composer={draft,key:initial.draftKey,dispose:()=>{clearTimeout(timer);window.removeEventListener("beforeunload",preventLoss);}};
    return wrap;
  }
  function memoryReading(data,id,controller,current) {
    const panel=section("亲友留下的回忆"), heading=panel.firstElementChild;
    const entries=node("div"), controls=node("div",undefined,"receipt-pagination"), progress=node("p",undefined,"quiet");
    const problem=node("p",undefined,"notice error");
    heading.tabIndex=-1;
    progress.setAttribute("role","status");
    problem.setAttribute("role","alert");
    problem.hidden=true;
    panel.append(entries,progress,problem,controls);
    let busy=false;
    function display(items) {
      if (!items.length) {entries.replaceChildren(node("p","还没有展示的回忆。","quiet"));return;}
      const list=node("ul",undefined,"entry-list");
      for (const memory of items) {
        const item=node("li"), byline=node("div");
        byline.append(node("strong",memory.author),node("span",date.format(memory.created),"quiet"));
        item.append(byline,node("p",memory.body,"reading-prose"));
        list.append(item);
      }
      entries.replaceChildren(list);
    }
    function action(label,page,collapse=false) {
      const button=node("button",label,"button outline");
      button.type="button";
      button.addEventListener("click",()=>open(page,collapse,button));
      return button;
    }
    function preview(items,hasMore) {
      display(items);
      progress.textContent="";
      controls.replaceChildren();
      if (hasMore) controls.append(action("翻阅全部回忆",1));
    }
    async function open(page,collapse,trigger) {
      if (busy) return;
      busy=true;
      const buttons=[...controls.querySelectorAll("button")];
      const previousPosition=progress.textContent;
      for (const button of buttons) button.setAttribute("aria-disabled","true");
      problem.hidden=true;
      progress.textContent="正在加载回忆。";
      try {
        const response=await request(id+"/memories?page="+page,controller);
        if (current!==revision||controller.signal.aborted) return;
        if (response.status===404) {
          closeRestricted("现在无法翻阅回忆。请重新打开亲友发来的邀请。");
          return;
        }
        if (!response.ok) throw new Error("Memories unavailable");
        const result=await response.json();
        if (current!==revision||controller.signal.aborted) return;
        if (!Array.isArray(result.items)||![result.page,result.pages,result.total].every(Number.isInteger)) throw new Error("Invalid memory page");
        const moveFocus=document.activeElement===trigger;
        if (collapse) {
          preview(result.items.slice(0,3),result.total>3);
        } else {
          display(result.items);
          const navigation=node("nav",undefined,"page-actions");
          navigation.setAttribute("aria-label","翻阅亲友回忆");
          if (result.page>1) navigation.append(action("较新的回忆",result.page-1));
          if (result.page<result.pages) navigation.append(action("更早的回忆",result.page+1));
          navigation.append(action("只看最近的回忆",1,true));
          controls.replaceChildren(navigation);
          progress.textContent=result.total?"共 "+result.total+" 条回忆 · 第 "+result.page+" / "+result.pages+" 页":"";
        }
        if (moveFocus) heading.focus();
      } catch {
        if (current!==revision||controller.signal.aborted) return;
        progress.textContent=previousPosition;
        problem.textContent="没能加载这一页。你可以重试，正在写的文字不会受影响。";
        problem.hidden=false;
      } finally {
        busy=false;
        for (const button of buttons) button.removeAttribute("aria-disabled");
      }
    }
    preview(data.memories,data.hasMoreMemories===true);
    return panel;
  }
  function makeChapterIndex() {
    const nav=node("nav",undefined,"reading-index"), list=node("ul");
    nav.setAttribute("aria-label","纪念空间章节");
    const items=[
      ["故事","reading-story"],["相册","reading-photos"],["点灯","reading-light"],["写回忆","reading-write"],
    ].map(([label,id])=>{
      const item=node("li"), button=node("button",label);
      button.type="button";
      button.setAttribute("aria-controls",id);
      button.addEventListener("click",()=>{
        if (body.hidden) return;
        const target=body.querySelector("#"+id);
        if (!target) return;
        measure();
        target.focus({preventScroll:true});
        target.scrollIntoView({block:"start"});
        highlight(button);
        followScroll();
      });
      item.append(button);
      list.append(item);
      return {id,button,item};
    });
    nav.append(list);
    let frame;
    function measure() {
      body.style.setProperty("--reading-index-height",Math.ceil(nav.getBoundingClientRect().height)+"px");
    }
    function highlight(active) {
      for (const {button} of items) {
        if (button===active) button.setAttribute("aria-current","location");
        else button.removeAttribute("aria-current");
      }
    }
    function followScroll() {
      if (frame||body.hidden) return;
      frame=requestAnimationFrame(()=>{
        frame=undefined;
        if (body.hidden) return;
        // Match the actual scroll offset after text zoom and subpixel layout.
        const firstHeading=body.querySelector('h2[id^="reading-"]');
        const line=firstHeading?parseFloat(getComputedStyle(firstHeading).scrollMarginBlockStart)+4:0;
        let current=items[0], last=current;
        for (const item of items) {
          const target=body.querySelector("#"+item.id);
          if (!target) continue;
          last=item;
          if (target.getBoundingClientRect().top<=line) current=item;
        }
        if (scrollY>0&&scrollY+innerHeight>=document.documentElement.scrollHeight-2) current=last;
        highlight(current.button);
      });
    }
    function sync() {
      for (const {item,id} of items) item.hidden=!body.querySelector("#"+id);
      measure();
      followScroll();
    }
    const observer=typeof ResizeObserver==="function"?new ResizeObserver(sync):null;
    observer?.observe(nav);
    window.addEventListener("scroll",followScroll,{passive:true});
    window.addEventListener("resize",sync);
    return {nav,sync,dispose:()=>{
      if (frame) cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("scroll",followScroll);
      window.removeEventListener("resize",sync);
    }};
  }
  function chapter(heading,id) {
    heading.id=id;
    heading.tabIndex=-1;
  }
  function renderDisplay(data,id,current) {
    clearDisplay();
    const controller=displayController=new AbortController();
    const base=api+"/m/"+id;
    original.href=base;
    years.textContent=data.years||"";
    if (data.cover&&idPattern.test(data.cover.id)) portrait.append(picture(data.cover,id,controller,current,true,{coverHasDisplay:data.coverHasDisplay===true}));
    const story=section("记得的那些日子");
    chapter(story.firstElementChild,"reading-story");
    story.append(node("p",data.story||"关于这个人的故事，还在慢慢整理。",data.story?"story reading-prose":"quiet"));
    display.append(story);
    document.dispatchEvent(new Event("memora-reading-ready"));
    const album=section("留下来的照片"), list=node("ul",undefined,"photo-grid");
    chapter(album.firstElementChild,"reading-photos");
    if (data.hasAlbum===true && data.photoCount>0) albumView=privateAlbum(id,base,current);
    for (const photo of data.photos.filter(photo=>idPattern.test(photo.id||""))) {
      const item=node("li"), open=link(base+"/album/"+photo.id,undefined,"reading-photo-link");
      open.setAttribute("aria-label",photo.caption||"打开纪念照片");
      open.append(picture(photo,id,controller,current));
      if (albumView) open.addEventListener("click",event=>{
        if (event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey) return;
        event.preventDefault();
        albumView.show(photo.id,1,open);
      });
      item.append(open);
      list.append(item);
    }
    if (list.childElementCount) {
      const all=link(base+"/album","查看完整相册");
      if (albumView) all.addEventListener("click",event=>{
        if (event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey) return;
        event.preventDefault();
        albumView.show(null,1,all);
      });
      album.append(list,all);
      if (albumView) album.append(albumView.panel);
    }
    else album.append(node("p","这里还没有照片。","quiet"));
    display.append(album);
    if (typeof data.light?.lit==="boolean") {
      const light=lamp(data.light,id,controller,current,base);
      chapter(light.querySelector("h2"),"reading-light");
      display.append(light);
    }
    const memories=memoryReading(data,id,controller,current);
    if (!validComposer(data.composer)) memories.append(link(base+(data.light?"#write":"#remember"),data.light?"写下回忆":"去点灯或写回忆","button outline"));
    display.append(memories);
    if (reportView) {
      const actions=node("div",undefined,"page-actions reading-feedback-entry");
      actions.append(reportView.action("反馈这个纪念空间"));
      display.append(actions);
    }
  }
  function edition(response) {
    const value=response.headers.get("Memora-Reading-Version");
    if (!/^[a-f\d]{64}$/.test(value||"")) throw new Error("Missing reading version");
    return value;
  }
  function readingRecord(data,id,response) {
    if (data.visibility!=="private"||typeof data.name!=="string"||!Array.isArray(data.photos)||!Array.isArray(data.memories)) throw new Error("Invalid memorial");
    return {id,name:data.name,edition:edition(response)};
  }
  function shelter() {
    if (!loaded||sheltered) return;
    personalView?.close(personalView.contains(document.activeElement));
    const active=document.activeElement;
    sheltered={position:scrollY,focus:body.contains(active)||active===original||active===title?active:null};
    body.hidden=original.hidden=portrait.hidden=years.hidden=true;
    masthead.classList.remove("has-cover");
    title.textContent="纪念空间";
    status.textContent="正在重新核对访问权限。";
    error.hidden=retry.hidden=true;
  }
  function showReading(updated=false) {
    const resume=sheltered;
    sheltered=undefined;
    title.textContent=loaded.name;
    body.hidden=original.hidden=false;
    portrait.hidden=!portrait.childElementCount;
    years.hidden=!years.textContent;
    masthead.classList.toggle("has-cover",!portrait.hidden);
    chapterIndex?.sync();
    const draft=updated&&composer?.draft();
    status.textContent=personalNotice||(updated?(draft?.text||draft?.author?"已更新纪念空间。你写下的文字仍在。":"已更新纪念空间。"):"");
    personalNotice=undefined;
    error.hidden=retry.hidden=true;
    retry.textContent="重新打开";
    if (resume) {
      if (resume.focus&&(document.activeElement===status||document.activeElement===document.body)) {
        (resume.focus.isConnected?resume.focus:title).focus({preventScroll:true});
      }
      window.scrollTo(0,resume.position);
    }
  }
  async function load({retrying=false}={}) {
    clear();
    const id=location.hash.slice(1), current=revision;
    error.hidden=retry.hidden=true;
    status.textContent="正在核对访问权限。";
    if (retrying) status.focus();
    const focusResult=target=>{if (document.activeElement===status) target.focus();};
    if (!idPattern.test(id)) {
      fail("请从亲友发来的邀请进入。");
      focusResult(error);
      return;
    }
    const controller=new AbortController();
    pending=controller;
    try {
      const response=await request(id,controller);
      if (current!==revision) return;
      if (response.status===404) {
        const key=response.headers.get("Memora-Draft-Binding");
        const saved=readTabDraft(id,key);
        if (saved) {
          closeRestricted("现在无法打开纪念空间。请先复制文字，再联系亲友。",{id,key,verified:false});return;
        }
        discardTabDrafts(id);
        fail("现在无法打开纪念空间。请重新打开亲友发来的邀请。");
        focusResult(error);
        return;
      }
      if (!response.ok) throw new Error("Memorial not available");
      const data=await response.json();
      if (current!==revision) return;
      if (data.visibility==="public") {publicChanged(id,data.draftKey);return;}
      loaded=readingRecord(data,id,response);
      display=node("div");
      display.dataset.readingDisplay="";
      chapterIndex=makeChapterIndex();
      body.append(chapterIndex.nav,display);
      if (data.hasReport===true) reportView=feedbackForm(id,current);
      renderDisplay(data,id,current);
      if (validComposer(data.composer)) {
        const write=writeMemory(data.composer,id,controller,current,api+"/m/"+id,data.hasPersonalMemories===true);
        chapter(write.querySelector("h2"),"reading-write");
        body.append(write);
      }
      if (reportView) body.append(reportView.panel);
      if (document.hidden) shelter();
      else {showReading();focusResult(title);}
    } catch {
      if (current!==revision) return;
      clear();
      fail("暂时无法打开纪念空间。请稍后重试。");
      focusResult(error);
    }
  }
  function publicChanged(id,key) {
    closeRestricted("家人已将此空间设为公开。打开公开页前，请核对新的阅读范围。",{id,key,publicPage:true,verified:false});
  }
  async function recheckVisible({retrying=false}={}) {
    if (document.hidden||!loaded||checking) return;
    shelter();
    const current=revision, controller=checking=new AbortController();
    error.hidden=retry.hidden=true;
    status.textContent="正在重新核对访问权限。";
    if (retrying||sheltered.focus) status.focus({preventScroll:true});
    const active=()=>current===revision&&!controller.signal.aborted&&!document.hidden;
    const endAccess=(key)=>{
      if (proofPattern.test(key||"")&&key===composer?.key&&(composer.draft().text.trim()||composer.draft().author.trim()||reportView?.draft().trim())) {
        closeRestricted("访问权限已结束。可以先复制你写的文字，再联系亲友。",{key});return;
      }
      discardTabDrafts(loaded.id);
      const moveFocus=document.activeElement===status;
      clear();
      fail("访问权限已结束。请重新打开亲友发来的邀请。");
      if (moveFocus) error.focus();
    };
    try {
      const response=await request(loaded.id+"/access",controller);
      if (!active()) return;
      if (response.status===404) {endAccess(response.headers.get("Memora-Draft-Binding"));return;}
      if (response.status===409) {
        const result=await response.json();
        if (!active()) return;
        if (result.visibility==="public") {publicChanged(loaded.id,result.draftKey);return;}
      }
      if (response.status!==204) throw new Error("Access not confirmed");
      const updated=edition(response)!==loaded.edition;
      if (updated) {
        const id=loaded.id, fresh=await request(id,controller);
        if (!active()) return;
        if (fresh.status===404) {endAccess(fresh.headers.get("Memora-Draft-Binding"));return;}
        if (!fresh.ok) throw new Error("Reading not updated");
        const data=await fresh.json();
        if (!active()) return;
        if (data.visibility==="public") {publicChanged(id,data.draftKey);return;}
        if (data.composer?.draftKey!==composer?.key) {
          discardTabDrafts(id);
          await load();
          return;
        }
        const next=readingRecord(data,id,fresh);
        renderDisplay(data,id,current);
        loaded=next;
      }
      const focusHeading=retrying&&!sheltered.focus&&document.activeElement===status;
      showReading(updated);
      if (focusHeading) title.focus();
    } catch {
      if (current!==revision||controller.signal.aborted||document.hidden) return;
      const moveFocus=document.activeElement===status;
      fail("暂时无法确认访问权限。网络恢复后可重新核对，在此之前不会显示纪念内容。");
      retry.textContent="重新核对访问权限";
      if (moveFocus) retry.focus();
    } finally {
      if (checking===controller) checking=undefined;
    }
  }
  function visibilityChanged() {
    if (document.hidden) {
      checking?.abort();
      checking=undefined;
      shelter();
    } else {
      recheckVisible();
    }
  }
  retry.addEventListener("click",()=>{
    if (loaded&&sheltered) recheckVisible({retrying:true});
    else load({retrying:true});
  });
  const skip=document.querySelector('a.skip[href="#main"]'), main=document.querySelector("#main");
  skip?.addEventListener("click",event=>{
    event.preventDefault();
    main?.focus();
  });
  window.addEventListener("hashchange",load);
  window.addEventListener("pagehide",clear);
  window.addEventListener("pageshow",event=>{if(event.persisted) load();});
  window.addEventListener("focus",recheckVisible);
  document.addEventListener("visibilitychange",visibilityChanged);
  document.addEventListener("memora-browser-cleared",()=>{
    clear();
    location.replace("/");
  });
  load();
}
