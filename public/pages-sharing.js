const workspace=document.querySelector("[data-pages-sharing]");
if (workspace) {
  const api=workspace.dataset.api, main=workspace.querySelector("[data-share-space]"), form=workspace.querySelector("form");
  const status=workspace.querySelector("[data-invite-progress]"), error=workspace.querySelector("[data-invite-problem]");
  const list=workspace.querySelector("[data-invite-list]"), ready=workspace.querySelector("[data-share-result]");
  const address=ready.querySelector("input"), fallback=workspace.querySelector("[data-share-settings]");
  const title=workspace.querySelector("[data-share-name]"), publicHint=workspace.querySelector("[data-public-hint]");
  const stop=workspace.querySelector("[data-sharing-stop]"), stopLink=stop.querySelector("[data-stop-visitors]");
  const audience=workspace.querySelector("[data-sharing-audience]"), preview=workspace.querySelector("[data-sharing-preview]");
  const expired=workspace.querySelector("[data-expired-invites]"), expiredList=expired.querySelector("[data-expired-list]");
  const renewal=workspace.querySelector("[data-renew-expiry]");
  const compose=form.querySelector('[type="submit"]'), composeLabel=compose.querySelector("[data-compose-action]");
  const note=form.querySelector("[data-compose-note]"), newInvitation=form.querySelector("[data-new-invitation]");
  const recheckButton=workspace.querySelector("[data-recheck-invites]");
  const expiry=new Intl.DateTimeFormat("zh-CN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Shanghai"});
  const idPattern=/^[A-Za-z\d_-]{16}$/;
  let id,ticket,attempt,active,shown,controller,counter=0;
  let publiclyVisible=false;
  let visibilityEpoch=0, needsCheck=false, queuedCheck=false;
  function node(tag,text,style) {
    const item=document.createElement(tag);
    if (text!==undefined) item.textContent=text;
    if (style) item.className=style;
    return item;
  }
  function button(text,onClick,style="outline") {
    const item=node("button",text,"button "+style);
    item.type="button";
    item.addEventListener("click",onClick);
    return item;
  }
  function hideLink() {
    shown=undefined;
    ready.hidden=true;
    address.value="";
    ready.querySelector("[data-copy-status]").textContent="";
    ready.querySelector("[data-share-expiry]").textContent="";
  }
  function clear() {
    counter++;
    controller?.abort();
    ticket=undefined;
    attempt=undefined;
    needsCheck=queuedCheck=false;
    recheckButton.hidden=true;
    hideLink();
    main.hidden=fallback.hidden=true;
    fallback.removeAttribute("href");
    preview.removeAttribute("href");
    stop.hidden=true;
    stopLink.removeAttribute("href");
    audience.textContent="";
    publiclyVisible=false;
    list.replaceChildren();
    expired.hidden=true;
    expired.open=false;
    expiredList.replaceChildren();
    title.textContent="";
    form.reset();
    setBusy(false);
  }
  function setBusy(value) {
    active=value;
    for (const item of main.querySelectorAll("button,input,select")) {
      if (item===address) continue;
      item.disabled=value;
    }
    const phase=attempt?.phase;
    form.elements.label.readOnly=Boolean(phase);
    form.elements.days.disabled=value||Boolean(phase);
    compose.disabled=value||!ticket||phase==="review";
    composeLabel.textContent=phase==="uncertain"?"按原内容重试":"生成邀请链接";
    newInvitation.hidden=!attempt?.nextTicket;
    note.hidden=!phase;
    note.textContent=phase==="review"?(attempt.nextTicket?"请先核对下方的有效邀请。如已找到，可再次分享；只有确实需要另一条链接时，再准备一份新邀请。":"这次不能继续。请先刷新列表，核对是否已有可用链接。"):
      phase==="uncertain"?"还没确认这次是否生成。可先刷新有效邀请，也可按原备注和有效期重试。重试不会为同一次操作生成第二条链接。":"";
    if (phase) compose.setAttribute("aria-describedby",note.id);
    else compose.removeAttribute("aria-describedby");
  }
  function fail(message) {
    status.textContent="";
    error.textContent=message;
    error.hidden=false;
    error.focus();
  }
  function show(invite,visibility) {
    const target=new URL(invite.address);
    if (target.origin!==api||!/^\/i\/[A-Za-z\d_-]{32}$/.test(target.pathname)||target.search||target.hash||!idPattern.test(invite.id)) throw new Error("Invalid invitation");
    hideLink();
    if (document.hidden||visibility!==visibilityEpoch||needsCheck) return false;
    shown=invite.id;
    address.value=target.href;
    ready.querySelector("[data-share-expiry]").textContent="有效至 "+expiry.format(invite.expires)+"（北京时间）。可转发给信任的亲友。";
    ready.hidden=false;
    ready.querySelector("h3").focus();
    return true;
  }
  function draw({invites,expired:old=[],public:visible}) {
    if (typeof visible==="boolean") publiclyVisible=visible;
    publicHint.hidden=!publiclyVisible;
    stop.hidden=!publiclyVisible&&!invites.length;
    list.replaceChildren();
    audience.textContent=publiclyVisible?"公开空间 · 任何人都可以访问。":invites.length?"私密空间 · 有 "+invites.length+" 条有效邀请。亲友凭邀请访问。":"私密空间 · 还没有有效邀请，仅负责人和协管可以访问。";
    drawExpired(old);
    if (shown&&!invites.some(item=>item.id===shown)) hideLink();
    if (!invites.length) {list.append(node("p","没有有效邀请。","quiet"));return;}
    const group=node("ul",undefined,"invite-list");
    for (const invite of invites) {
      if (!idPattern.test(invite.id)) continue;
      const item=node("li"), caption=node("div"), actions=node("div",undefined,"page-actions"), label=invite.label||"未命名邀请";
      caption.append(node("strong",label),node("p","有效至 "+expiry.format(invite.expires)+"（北京时间）","quiet"));
      if (invite.reusable) actions.append(button("再次分享",()=>run("正在取回这条邀请。",async (current,visibility)=>{
        const data=await request("/"+invite.id+"/show",new URLSearchParams());
        if (current!==counter) return;
        if (show(data.invite,visibility)) status.textContent="已打开原邀请，未延长有效期。";
      })));
      const confirm=node("details",undefined,"manage-fold"), summary=node("summary","撤销这条邀请");
      summary.setAttribute("aria-label","撤销这条邀请："+label);
      const wording=node("p","此链接会失效，通过它取得的访客权限也会撤销。其他邀请不受影响。"+
        (publiclyVisible?"空间仍是公开的，公开地址不会关闭。":"如果空间在其他设备上改为公开，撤销也不会关闭公开地址。"),"quiet");
      confirm.append(summary,wording,button("确认撤销",()=>run("正在撤销邀请。",async current=>{
        if (shown===invite.id) hideLink();
        const data=await request("/"+invite.id+"/revoke",new URLSearchParams({confirm:"yes"}));
        if (current!==counter) return;
        draw(data);
        status.textContent="已撤销这条邀请。";
        status.tabIndex=-1;
        status.focus();
      },cause=>!cause.status||cause.status>=500?"没收到撤销确认，已收起这条链接。请先刷新列表核对，或重试撤销同一条邀请。":null)),
      button("保留邀请",()=>{confirm.open=false;summary.focus();},"quiet-button"));
      actions.append(confirm);
      item.append(caption,actions);
      group.append(item);
    }
    list.append(group);
  }
  function drawExpired(invites) {
    expiredList.replaceChildren();
    expired.hidden=!invites.length;
    if (expired.hidden) {expired.open=false;return;}
    expired.querySelector("[data-expired-count]").textContent="（"+invites.length+"）";
    const group=node("ul",undefined,"invite-list");
    for (const invite of invites) {
      if (!idPattern.test(invite.id)) continue;
      const label=invite.label||"未命名邀请", item=node("li"), caption=node("span"), confirm=node("details",undefined,"manage-fold");
      const summary=node("summary","续发邀请"), form=node("form",undefined,"stack");
      summary.setAttribute("aria-label","续发邀请："+label);
      form.method="post";
      const actions=node("div",undefined,"page-actions"), submit=node("button","生成新邀请","button primary");
      submit.type="submit";
      actions.append(submit,button("暂不续发",()=>{confirm.open=false;summary.focus();},"quiet-button"));
      const select=renewal.content.cloneNode(true);
      form.append(node("p","新链接保留原备注，有效期从现在开始。旧链接和原访问权限不会恢复。生成后，请把新链接发给亲友。","quiet"),select,actions);
      form.addEventListener("submit",event=>{
        event.preventDefault();
        const payload=new URLSearchParams(new FormData(form));
        payload.set("confirm","yes");
        payload.set("invite_ticket",ticket);
        run("正在续发邀请。",async (current,visibility)=>{
          const data=await request("/"+invite.id+"/renew",payload);
          if (current!==counter) return;
          draw(data);
          status.textContent=show(data.invite,visibility)?"新邀请已就绪。旧链接仍然无效。":"续发已确认。请从有效邀请重新打开链接。";
        });
      });
      confirm.append(summary,form);
      caption.append(node("strong",label),node("small","到期于 "+expiry.format(invite.expires)+"（北京时间）","quiet"));
      item.append(caption,confirm);
      group.append(item);
    }
    expiredList.append(group);
  }
  async function request(path,body) {
    const response=await fetch(api+"/api/v1/spaces/"+id+"/invites"+path,{credentials:"include",cache:"no-store",referrerPolicy:"no-referrer",redirect:"error",
      signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]),...(body?{method:"POST",body}:{})});
    const payload=await response.json();
    if (!response.ok) throw {status:response.status,message:payload.error};
    return payload;
  }
  async function run(message,work,onError,{checking=false}={}) {
    if (active) return;
    const current=counter;
    error.hidden=true;
    status.textContent=message;
    setBusy(true);
    try {await work(current,visibilityEpoch);}
    catch (cause) {
      if (current!==counter) return;
      if (cause.status===401||(checking&&cause.status===404)) clear();
      else if (cause.status===404) hideLink();
      const message=onError?.(cause);
      fail(message||(cause.message&&cause.status?cause.message:"没收到确认。可以原样重试，或打开完整权限管理核对。"));
    } finally {
      if (current===counter) {
        setBusy(false);
        if (queuedCheck&&!document.hidden) refresh({returning:true});
      }
    }
  }
  function load() {
    clear();
    id=location.hash.slice(1);
    error.hidden=true;
    if (!idPattern.test(id)) {fail("请从「我的纪念空间」选择要分享的空间。");return;}
    controller=new AbortController();
    fallback.href=api+"/spaces/"+id+"/edit?section=sharing";
    stopLink.href=api+"/spaces/"+id+"/visitors/close";
    fallback.hidden=false;
    run("正在核对邀请权限。",async (current,visibility)=>{
      const data=await request("");
      if (current!==counter) return;
      ticket=data.ticket;
      title.textContent=data.name;
      preview.href=api+"/spaces/"+id+"/preview/overview";
      draw(data);
      status.textContent="";
      if (visibility===visibilityEpoch&&!document.hidden) {main.hidden=false;needsCheck=false;}
      else needsCheck=true;
    },undefined,{checking:true});
  }
  function refresh({returning=false,moveFocus=false}={}) {
    if (active||document.hidden) return;
    queuedCheck=false;
    recheckButton.hidden=true;
    run(returning?"正在重新核对邀请。":"正在刷新有效邀请。",async (current,visibility)=>{
      const data=await request("");
      if (current!==counter||visibility!==visibilityEpoch||document.hidden) return;
      if (!attempt) ticket=data.ticket;
      if (attempt?.phase==="review") attempt.nextTicket=data.ticket;
      title.textContent=data.name;
      preview.href=api+"/spaces/"+id+"/preview/overview";
      draw(data);
      needsCheck=false;
      main.hidden=false;
      status.textContent=returning?"已重新核对。要转发，请从有效邀请打开链接。":"已刷新有效邀请，没有生成新链接。";
      status.tabIndex=-1;
      if (!returning||moveFocus) status.focus();
    },cause=>{
      if (needsCheck) {
        recheckButton.hidden=false;
        return "暂时无法核对邀请。为避免发出已失效的链接，核对成功后才会显示有效邀请。";
      }
      return !cause.status||cause.status>=500?"暂时无法刷新列表。原表单没有改动，可以再试。":null;
    },{checking:true});
  }
  form.addEventListener("submit",event=>{
    event.preventDefault();
    if (active||!ticket||attempt?.phase==="review") return;
    if (!attempt) {
      const body=new URLSearchParams(new FormData(form));
      body.set("invite_ticket",ticket);
      attempt={body};
      hideLink();
    }
    run("正在生成邀请。",async (current,visibility)=>{
      const data=await request("/create",attempt.body);
      if (current!==counter) return;
      draw(data);
      const revealed=show(data.invite,visibility);
      ticket=data.ticket;
      attempt=undefined;
      form.elements.label.value="";
      status.textContent=revealed?"邀请链接已就绪。":"生成已确认。请从有效邀请重新打开链接。";
    },cause=>{
      if (!attempt) return;
      if (cause.status===409) attempt.phase="review";
      else if (!cause.status||cause.status>=500||attempt.phase==="uncertain") {
        attempt.phase="uncertain";
        return "没收到生成邀请的确认。可以刷新列表，或按原内容重试。";
      } else attempt=undefined;
    });
  });
  workspace.querySelector("[data-refresh-invites]").addEventListener("click",()=>refresh());
  recheckButton.addEventListener("click",()=>refresh({returning:true,moveFocus:true}));
  newInvitation.addEventListener("click",()=>{
    if (active||!attempt?.nextTicket) return;
    ticket=attempt.nextTicket;
    attempt=undefined;
    form.reset();
    hideLink();
    setBusy(false);
    status.textContent="可以填写新邀请。还没有生成链接。";
    form.elements.label.focus();
  });
  document.querySelector('a.skip[href="#main"]')?.addEventListener("click",event=>{event.preventDefault();document.querySelector("#main")?.focus();});
  window.addEventListener("hashchange",load);
  window.addEventListener("pagehide",clear);
  window.addEventListener("pageshow",event=>{if (event.persisted) load();});
  document.addEventListener("visibilitychange",()=>{
    if (!controller||controller.signal.aborted) return;
    if (document.hidden) {
      visibilityEpoch++;
      needsCheck=true;
      main.hidden=recheckButton.hidden=true;
      error.hidden=true;
      status.textContent="";
      hideLink();
    } else if (needsCheck) {
      queuedCheck=true;
      refresh({returning:true});
    }
  });
  document.addEventListener("memora-browser-cleared",()=>{clear();location.replace("/");});
  load();
}
