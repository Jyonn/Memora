const root = document.querySelector("[data-pages-start]");
if (root) {
  const api = root.dataset.api;
  const createNext = new URLSearchParams(location.search).get("next")==="create";
  const panels = Object.fromEntries([...root.querySelectorAll("[data-step]")].map(panel=>[panel.dataset.step,panel]));
  const error = root.querySelector("[data-start-error]"), status = root.querySelector("[data-start-status]");
  const frienden=root.querySelector("[data-start-frienden]");
  let friendenAvailable=false;
  if (createNext) frienden.querySelector("a").href=api+"/auth/frienden/web?next=create";
  const resend = root.querySelector("[data-resend]"), code = panels.code.elements.code;
  const create=panels.create, createLabel=create.querySelector("[data-create-submit]"), createSubmit=createLabel.closest("button");
  const checkCreation=create.querySelector("[data-check-creation]"), reviewDirectory=create.querySelector("[data-review-directory]"), recovery=create.querySelector("[data-creation-recovery]");
  let active = false, ticket = "", creation, timer, until = 0, canVerify = false;
  function show(name,moveFocus=false) {
    for (const [key,panel] of Object.entries(panels)) panel.hidden = key!==name;
    frienden.hidden=name!=="email"||!friendenAvailable;
    if (moveFocus) panels[name].querySelector("input:not([disabled]),button:not([disabled])")?.focus();
  }
  function controls() {
    const wait = Math.max(0,Math.ceil((until-Date.now())/1000));
    resend.disabled = active || wait>0;
    resend.textContent = wait ? wait+" 秒后可重新发送" : "重新发送";
    code.disabled = active || !canVerify;
    panels.code.querySelector("button[type=submit]").disabled = active || !canVerify;
    panels.email.querySelector("button[type=submit]").disabled = active;
    const phase=creation?.phase;
    createSubmit.disabled=active||phase==="review";
    createLabel.textContent=phase==="uncertain"?"按原内容重试":"保存私密空间";
    checkCreation.hidden=phase!=="uncertain";
    checkCreation.disabled=active;
    for (const name of ["name","years","story"]) create.elements[name].readOnly=Boolean(creation);
    reviewDirectory.hidden=!phase;
    recovery.hidden=!phase;
    recovery.textContent=phase==="uncertain"?"原文仍在。核对只查询这次保存，不会创建新空间；也可以按原内容重试。":
      phase==="review"?"先到「我的纪念空间」核对。你也可以复制原文，再重新登录或新建空间。":"";
    for (const button of [checkCreation,createSubmit]) {
      if (phase) button.setAttribute("aria-describedby",recovery.id);
      else button.removeAttribute("aria-describedby");
    }
    root.querySelector("[data-new-space]").disabled = active;
    root.querySelector("[data-change]").disabled = active;
    if (!wait) clearInterval(timer);
  }
  function cooldown(wait) {
    clearInterval(timer);
    until=Date.now()+Math.min(60,Math.max(0,Number(wait)||0))*1000;
    timer=setInterval(controls,1000);
    controls();
  }
  async function request(path,body) {
    const response = await fetch(api+"/api/v1/"+path,{credentials:"include",cache:"no-store",redirect:"error",
      signal:AbortSignal.timeout(15000),...(body?{method:"POST",body}:{} )});
    const payload = await response.json();
    if (!response.ok) throw {payload,status:response.status};
    return payload;
  }
  async function perform(message,work,onError) {
    if (active) return;
    active = true;
    error.hidden = true;
    status.textContent = message;
    controls();
    try { await work(); }
    catch (fail) {
      status.textContent = "";
      error.textContent = onError?.(fail)||(typeof fail.payload?.error==="string"?fail.payload.error:"暂时无法连接念归。请稍后重试，或使用下方的原登录入口。");
      error.hidden = false;
      error.focus();
    } finally { active=false; controls(); }
  }
  async function beginCreate() {
    const reply = await request("spaces/new");
    if (!/^\d{13}\.[A-Za-z\d_-]{16}\.[a-f0-9]{64}$/.test(reply.ticket||"")) throw new Error("Unexpected creation response");
    ticket=reply.ticket;
    root.querySelector("[data-server-draft]").hidden=!reply.hasDraft;
    show("create",true);
    status.textContent="";
  }
  async function signedIn() {
    code.value="";
    panels.email.elements.email.value="";
    show("ready",true);
    status.textContent="已登录念归。";
    if (createNext) await beginCreate();
  }
  function challenge(reply) {
    canVerify=reply.canVerify===true;
    cooldown(reply.wait);
    show("code",true);
  }
  async function send(body) {
    const reply=await request("login/send",body);
    if (reply.authenticated) return signedIn();
    if (!reply.challenge) throw new Error("Missing challenge");
    const state=await request("session");
    if (!state.challenge) throw {payload:{error:"此浏览器没有保存登录状态，请用同一个常用浏览器重新打开。"}};
    challenge(state);
    status.textContent="验证码已发出，10 分钟内有效。也可以看看垃圾邮件。";
  }
  panels.email.addEventListener("submit",event=>{
    event.preventDefault();
    const body=new URLSearchParams(new FormData(panels.email));
    if (createNext) body.set("next","create");
    perform("正在发送验证码。",()=>send(body));
  });
  panels.code.addEventListener("submit",event=>{
    event.preventDefault();
    const body=new URLSearchParams({code:code.value});
    perform("正在确认验证码。",async()=>{
      try {
        const reply=await request("login/verify",body);
        if (!reply.authenticated || !(await request("session")).authenticated) throw new Error("Missing session");
      } catch (error) {
        if (error.payload?.restart) show("email",true);
        else if (error.payload?.canVerify===false) canVerify=false;
        if (error.payload?.wait!==undefined) cooldown(error.payload.wait);
        throw error;
      }
      await signedIn();
    });
  });
  resend.addEventListener("click",()=>{
    perform("正在重新发送。",async()=>{
      try { await send(new URLSearchParams({resend:"yes"})); }
      catch (error) {
        if (error.payload?.restart) show("email",true);
        if (error.payload?.wait!==undefined) cooldown(error.payload.wait);
        throw error;
      }
    });
  });
  root.querySelector("[data-change]").addEventListener("click",()=>{
    error.hidden=true; status.textContent=""; code.value=""; show("email",true);
  });
  root.querySelector("[data-new-space]").addEventListener("click",()=>perform("正在准备创建表单。",beginCreate));
  function openCreated(reply) {
    if (!/^\/spaces\/[A-Za-z\d_-]{16}\/edit\?done=made$/.test(reply.location||"")) throw new Error("Unexpected destination");
    location.assign(api+reply.location);
  }
  function reviewCreation(fail) {
    if (fail.status===401||fail.status===409) {creation.phase="review";return true;}
    return false;
  }
  create.addEventListener("submit",event=>{
    event.preventDefault();
    if (active||!ticket||creation?.phase==="review") return;
    if (!creation) {
      const body=new URLSearchParams(new FormData(create));
      body.set("creation_ticket",ticket);
      creation={body};
    }
    perform("正在保存。未收到确认前，请不要关闭页面。",async()=>{
      openCreated(await request("spaces",creation.body));
    },fail=>{
      if (!creation||reviewCreation(fail)) return;
      if (!fail.status||fail.status>=500||creation.phase==="uncertain") {
        creation.phase="uncertain";
        return "没收到保存确认。可以先核对保存结果，或按原内容重试。";
      }
      creation=undefined;
    });
  });
  checkCreation.addEventListener("click",()=>{
    if (creation?.phase!=="uncertain") return;
    perform("正在核对这次保存。",async()=>{
      const reply=await request("spaces/creation-check",new URLSearchParams({creation_ticket:ticket}));
      if (reply.state==="saved") {openCreated(reply);return;}
      if (reply.state!=="unconfirmed") throw new Error("Unexpected creation state");
      status.textContent="目前没有查到已保存的空间。可以按原内容重试。这次核对没有创建空间。";
      status.tabIndex=-1;
      status.focus();
    },fail=>creation&&!reviewCreation(fail)?"暂时无法核对保存结果。原文仍在，可以再核对一次。":null);
  });
  document.addEventListener("memora-browser-cleared",()=>{
    creation=undefined;
    ticket="";
    for (const panel of Object.values(panels)) {if (panel instanceof HTMLFormElement) panel.reset(); panel.hidden=true;}
    frienden.hidden=true;
    location.replace("/");
  });
  perform("正在确认登录状态。",async()=>{
    show("email");
    const reply=await request("session");
    if (reply.authenticated) return signedIn();
    friendenAvailable=reply.frienden===true;
    if (reply.challenge) {
      challenge(reply);
      status.textContent=reply.canVerify?"可以继续输入之前发送的验证码。":"原验证码已失效，请重新发送。";
    } else {show("email");status.textContent="";}
  });
}
