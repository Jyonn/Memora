const visit=document.querySelector("[data-pages-invite]");
if (visit) {
  const api=visit.dataset.api, enter=visit.querySelector("[data-visit-enter]");
  const copy=visit.querySelector("[data-visit-copy]"), address=copy.querySelector("input"), fallback=visit.querySelector("[data-visit-fallback]");
  const status=visit.querySelector("[data-visit-status]"), error=visit.querySelector("[data-visit-error]");
  const actions=visit.querySelector("[data-visit-actions]"), retry=visit.querySelector("[data-visit-recheck]"), noLogin=visit.querySelector("[data-visit-no-login]");
  const intro=visit.querySelector("[data-visit-intro]"), home=visit.querySelector("[data-visit-home]"), forward=visit.parentElement.querySelector("[data-visit-forward]");
  const title=document.querySelector("#invitation-title");
  const defaultTitle=title.innerHTML;
  let revision=0, controller;
  const readKey=()=>location.hash.match(/^#([A-Za-z\d_-]{32})$/)?.[1];

  async function request(invitation,operation) {
    const response=await fetch(api+"/api/v1/invites/visit",{method:"POST",credentials:"include",cache:"no-store",redirect:"error",
      referrerPolicy:"no-referrer",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]),body:new URLSearchParams({invitation,operation})});
    return {status:response.status,payload:await response.json()};
  }
  function fail(message,{enterAgain=false,recheck=false,copyHelp=false}={}) {
    status.textContent="";
    error.textContent=message;
    error.hidden=false;
    actions.hidden=!(enterAgain||recheck);
    enter.hidden=noLogin.hidden=!enterAgain;
    retry.hidden=!recheck;
    if (enterAgain) enter.textContent="在此浏览器重试";
    if (copyHelp) copy.open=true;
    error.focus();
  }
  function unavailable({incomplete=false}={}) {
    title.textContent=incomplete?"没有找到完整的邀请。":"这份邀请现在无法打开。";
    intro.hidden=forward.hidden=true;
    home.hidden=false;
    address.value="";
    copy.hidden=fallback.hidden=true;
    fallback.querySelector("a").removeAttribute("href");
    fail(incomplete?"请回到聊天或邮件，打开亲友发来的完整链接。无需注册。":"这份邀请现在无法打开。请向发邀请的亲友索取新链接，无需注册。");
  }
  async function preview({fromRetry=false}={}) {
    const key=readKey(), current=++revision;
    controller?.abort();
    controller=new AbortController();
    enter.hidden=enter.disabled=actions.hidden=retry.hidden=noLogin.hidden=home.hidden=copy.hidden=fallback.hidden=error.hidden=forward.hidden=true;
    intro.hidden=false;
    title.innerHTML=defaultTitle;
    copy.open=false;
    address.value="";
    copy.querySelector("[data-copy-status]").textContent="";
    fallback.querySelector("a").removeAttribute("href");
    if (!key) {unavailable({incomplete:true}); return;}
    const original=new URL(location.pathname,location.origin);
    original.hash=key;
    address.value=original.href;
    fallback.querySelector("a").href=api+"/i/"+key;
    status.textContent="正在核对这份邀请。";
    try {
      const checked=await request(key,"preview");
      if (current!==revision) return;
      if (checked.status===404) {unavailable();return;}
      if (checked.status!==200 || checked.payload.available!==true) throw new Error("Invitation not confirmed");
      status.textContent="邀请有效。由你决定是否进入。";
      enter.textContent="打开纪念空间";
      actions.hidden=enter.hidden=enter.disabled=noLogin.hidden=copy.hidden=fallback.hidden=forward.hidden=false;
      if (fromRetry) enter.focus();
    } catch {
      if (current!==revision) return;
      copy.hidden=fallback.hidden=false;
      fail("暂时无法核对邀请。可以在这里重新核对，或改用原邀请入口。",{recheck:true});
    }
  }
  enter.addEventListener("click",async()=>{
    const key=readKey(), current=revision;
    if (!key || enter.disabled) return;
    enter.disabled=true;
    error.hidden=true;
    status.textContent="正在打开纪念空间。";
    try {
      const accepted=await request(key,"accept");
      if (current!==revision) return;
      if (accepted.status===404) {unavailable();return;}
      if (accepted.status!==200 || accepted.payload.accepted!==true) throw new Error("Access was not recorded");
      const next=await request(key,"continue");
      if (current!==revision) return;
      if (next.status===404) {unavailable();return;}
      if (next.status===409) {
        fail("这个浏览器还没有保留访问权限。可以重试，或复制原邀请到常用浏览器打开。",{enterAgain:true,copyHelp:true});
        return;
      }
      const target=next.payload.location;
      if (next.status!==200 || !/^\/m\/[A-Za-z\d_-]{16}$/.test(target||"")) throw new Error("Invalid memorial destination");
      // Do not retain the secret in the entry page's history after admission.
      history.replaceState(null,"",location.pathname);
      location.replace(next.payload.privateReading?"/remember/#"+target.slice(3):api+target);
    } catch {
      if (current===revision) fail("暂时无法打开。可在此浏览器重试，或改用原邀请入口。",{enterAgain:true});
    } finally {if (current===revision) enter.disabled=false;}
  });
  retry.addEventListener("click",()=>preview({fromRetry:true}));
  window.addEventListener("hashchange",preview);
  window.addEventListener("pageshow",event=>{if(event.persisted) preview();});
  function hideInvite() {
    revision++;
    controller?.abort();
    address.value="";
    fallback.querySelector("a").removeAttribute("href");
    actions.hidden=enter.hidden=retry.hidden=noLogin.hidden=copy.hidden=fallback.hidden=forward.hidden=true;
    copy.querySelector("[data-copy-status]").textContent="";
  }
  window.addEventListener("pagehide",hideInvite);
  document.addEventListener("memora-browser-cleared",()=>{
    hideInvite();
    history.replaceState(null,"",location.pathname);
    location.replace("/");
  });
  preview();
}
