const workspace=document.querySelector("[data-pages-sharing]");
if (workspace) {
  const api=workspace.dataset.api, main=workspace.querySelector("[data-share-space]"), form=workspace.querySelector("form");
  const status=workspace.querySelector("[data-invite-progress]"), error=workspace.querySelector("[data-invite-problem]");
  const list=workspace.querySelector("[data-invite-list]"), ready=workspace.querySelector("[data-share-result]");
  const address=ready.querySelector("input"), fallback=workspace.querySelector("[data-share-settings]");
  const title=workspace.querySelector("[data-share-name]"), publicHint=workspace.querySelector("[data-public-hint]");
  const expired=workspace.querySelector("[data-expired-invites]"), expiredList=expired.querySelector("[data-expired-list]");
  const renewal=workspace.querySelector("[data-renew-expiry]");
  const expiry=new Intl.DateTimeFormat("zh-CN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Shanghai"});
  const idPattern=/^[A-Za-z\d_-]{16}$/;
  let id,ticket,active,shown,controller,counter=0;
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
    hideLink();
    main.hidden=fallback.hidden=true;
    fallback.removeAttribute("href");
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
  }
  function fail(message) {
    status.textContent="";
    error.textContent=message;
    error.hidden=false;
    error.focus();
  }
  function show(invite) {
    const target=new URL(invite.address);
    if (target.origin!==api||!/^\/i\/[A-Za-z\d_-]{32}$/.test(target.pathname)||target.search||target.hash||!idPattern.test(invite.id)) throw new Error("Invalid invitation");
    hideLink();
    shown=invite.id;
    address.value=target.href;
    ready.querySelector("[data-share-expiry]").textContent="有效至 "+expiry.format(invite.expires)+"（北京时间）。可转发给信任的亲友。";
    ready.hidden=false;
    ready.querySelector("h3").focus();
  }
  function draw({invites,expired:old=[]}) {
    list.replaceChildren();
    drawExpired(old);
    if (shown&&!invites.some(item=>item.id===shown)) hideLink();
    if (!invites.length) {list.append(node("p","没有有效邀请。","quiet"));return;}
    const group=node("ul",undefined,"invite-list");
    for (const invite of invites) {
      if (!idPattern.test(invite.id)) continue;
      const item=node("li"), caption=node("div"), actions=node("div",undefined,"page-actions"), label=invite.label||"未命名邀请";
      caption.append(node("strong",label),node("p","有效至 "+expiry.format(invite.expires)+"（北京时间）","quiet"));
      if (invite.reusable) actions.append(button("再次分享",()=>run("正在取回这条邀请。",async current=>{
        const data=await request("/"+invite.id+"/show",new URLSearchParams());
        if (current!==counter) return;
        show(data.invite);
        status.textContent="已打开原邀请，未延长有效期。";
      })));
      const confirm=node("details",undefined,"manage-fold"), wording=node("p","此链接及已用它进入的浏览器都会失去访问权限。其他邀请不受影响。","quiet");
      confirm.append(node("summary","撤销这条邀请"),wording,button("确认撤销",()=>run("正在撤销邀请。",async current=>{
        const data=await request("/"+invite.id+"/revoke",new URLSearchParams({confirm:"yes"}));
        if (current!==counter) return;
        draw(data);
        status.textContent="已撤销这条邀请。";
        status.tabIndex=-1;
        status.focus();
      })),button("保留邀请",()=>{confirm.open=false;confirm.querySelector("summary").focus();},"quiet-button"));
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
        run("正在续发邀请。",async current=>{
          const data=await request("/"+invite.id+"/renew",payload);
          if (current!==counter) return;
          draw(data);
          show(data.invite);
          status.textContent="新邀请已就绪。旧链接仍然无效。";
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
  async function run(message,work) {
    if (active) return;
    const current=counter;
    error.hidden=true;
    status.textContent=message;
    setBusy(true);
    try {await work(current);}
    catch (cause) {
      if (current!==counter) return;
      if (cause.status===401) clear();
      if (cause.status===404) hideLink();
      fail(cause.message&&cause.status?cause.message:"没收到确认。可以原样重试，或打开完整权限管理核对。");
    } finally {if (current===counter) setBusy(false);}
  }
  function load() {
    clear();
    id=location.hash.slice(1);
    error.hidden=true;
    if (!idPattern.test(id)) {fail("请从「我的纪念空间」选择要分享的空间。");return;}
    controller=new AbortController();
    fallback.href=api+"/spaces/"+id+"/edit?section=sharing";
    fallback.hidden=false;
    run("正在核对邀请权限。",async current=>{
      const data=await request("");
      if (current!==counter) return;
      ticket=data.ticket;
      title.textContent=data.name;
      publicHint.hidden=!data.public;
      draw(data);
      status.textContent="";
      main.hidden=false;
    });
  }
  form.addEventListener("submit",event=>{
    event.preventDefault();
    if (!ticket) return;
    const body=new URLSearchParams(new FormData(form));
    body.set("invite_ticket",ticket);
    run("正在生成邀请。",async current=>{
      const data=await request("/create",body);
      if (current!==counter) return;
      ticket=data.ticket;
      draw(data);
      show(data.invite);
      form.elements.label.value="";
      status.textContent="邀请链接已就绪。";
    });
  });
  workspace.querySelector("[data-refresh-invites]").addEventListener("click",load);
  document.querySelector('a.skip[href="#main"]')?.addEventListener("click",event=>{event.preventDefault();document.querySelector("#main")?.focus();});
  window.addEventListener("hashchange",load);
  window.addEventListener("pagehide",clear);
  window.addEventListener("pageshow",event=>{if (event.persisted) load();});
  document.addEventListener("memora-browser-cleared",()=>{clear();location.replace("/");});
  load();
}
