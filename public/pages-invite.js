const visit=document.querySelector("[data-pages-invite]");
if (visit) {
  const api=visit.dataset.api, enter=visit.querySelector("[data-visit-enter]");
  const copy=visit.querySelector("[data-visit-copy]"), address=copy.querySelector("input"), fallback=visit.querySelector("[data-visit-fallback]");
  const status=visit.querySelector("[data-visit-status]"), error=visit.querySelector("[data-visit-error]");
  let revision=0;
  const readKey=()=>location.hash.match(/^#([A-Za-z\d_-]{32})$/)?.[1];

  async function request(invitation,operation) {
    const response=await fetch(api+"/api/v1/invites/visit",{method:"POST",credentials:"include",cache:"no-store",redirect:"error",
      referrerPolicy:"no-referrer",signal:AbortSignal.timeout(12000),body:new URLSearchParams({invitation,operation})});
    return {status:response.status,payload:await response.json()};
  }
  function fail(message,{retry=false,copyHelp=false}={}) {
    status.textContent="";
    error.textContent=message;
    error.hidden=false;
    enter.hidden=!retry;
    if (retry) enter.textContent="在此浏览器重试";
    if (copyHelp) copy.open=true;
    error.focus();
  }
  function unavailable() {
    address.value="";
    copy.hidden=fallback.hidden=true;
    fallback.querySelector("a").removeAttribute("href");
    fail("这份邀请现在无法打开。可能已过期或撤销，请向发邀请的亲友索取新链接。");
  }
  async function preview() {
    const key=readKey(), current=++revision;
    enter.hidden=copy.hidden=fallback.hidden=error.hidden=true;
    address.value="";
    fallback.querySelector("a").removeAttribute("href");
    if (!key) {unavailable(); return;}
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
      enter.hidden=copy.hidden=fallback.hidden=false;
    } catch {
      if (current!==revision) return;
      copy.hidden=fallback.hidden=false;
      fail("暂时无法核对邀请。请稍后刷新，或改用原邀请入口。");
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
        fail("这个浏览器还没有保留访问权限。可以重试，或复制原邀请到常用浏览器打开。",{retry:true,copyHelp:true});
        return;
      }
      const target=next.payload.location;
      if (next.status!==200 || !/^\/m\/[A-Za-z\d_-]{16}$/.test(target||"")) throw new Error("Invalid memorial destination");
      // Do not retain the secret in the entry page's history after admission.
      history.replaceState(null,"",location.pathname);
      location.replace(next.payload.privateReading?"/remember/#"+target.slice(3):api+target);
    } catch {
      if (current===revision) fail("暂时无法打开。可在此浏览器重试，或改用原邀请入口。",{retry:true});
    } finally {enter.disabled=false;}
  });
  window.addEventListener("hashchange",preview);
  window.addEventListener("pageshow",event=>{if(event.persisted) preview();});
  function hideInvite() {
    revision++;
    address.value="";
    fallback.querySelector("a").removeAttribute("href");
    enter.hidden=copy.hidden=fallback.hidden=true;
  }
  window.addEventListener("pagehide",hideInvite);
  document.addEventListener("memora-browser-cleared",()=>{
    hideInvite();
    history.replaceState(null,"",location.pathname);
    location.replace("/");
  });
  preview();
}
