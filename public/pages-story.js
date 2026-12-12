const editor=document.querySelector("[data-pages-story]");
if (editor) {
  const api=editor.dataset.api, form=editor.querySelector("form"), action=form.querySelector("button[type=submit]");
  const status=editor.querySelector("[data-story-status]"), error=editor.querySelector("[data-story-error]"), audience=editor.querySelector("[data-story-audience]");
  const comparison=editor.querySelector("[data-story-conflict]"), approved=editor.querySelector("[data-confirm-version]");
  const full=editor.querySelector("[data-story-full]"), draftNote=editor.querySelector("[data-story-draft]");
  const fields=["name","years","story"], validId=/^[A-Za-z\d_-]{16}$/;
  let id, saved, review, controller, generation=0, busy=false, warned=false;
  const leave=event=>{event.preventDefault();event.returnValue=true;};
  const values=()=>Object.fromEntries(fields.map(key=>[key,form.elements[key].value]));
  function guard() {
    const dirty=Boolean(saved&&fields.some(key=>form.elements[key].value!==saved[key]));
    if (dirty&&!warned) window.addEventListener("beforeunload",leave);
    if (!dirty&&warned) window.removeEventListener("beforeunload",leave);
    warned=dirty;
  }
  function clear() {
    generation++;
    controller?.abort();
    saved=review=undefined;
    form.reset();
    form.hidden=full.hidden=draftNote.hidden=comparison.hidden=true;
    full.removeAttribute("href");
    comparison.querySelectorAll("[data-current]").forEach(node=>{node.textContent="";});
    audience.textContent="";
    approved.checked=false;
    guard();
    lock(false);
  }
  function lock(value) {
    busy=value;
    for (const key of fields) form.elements[key].readOnly=value;
    action.disabled=value||Boolean(review&&!approved.checked);
  }
  function fail(message,focus=false) {
    status.textContent="";
    error.hidden=false;
    error.textContent=message;
    if (focus) error.focus();
  }
  function isStory(data) {
    return data&&fields.every(key=>typeof data[key]==="string")&&typeof data.audience==="string"&&Number.isSafeInteger(data.revision)&&/^[a-f\d]{64}$/.test(data.proof);
  }
  function apply(data) {
    saved=data;
    review=undefined;
    comparison.hidden=true;
    comparison.open=false;
    approved.checked=false;
    audience.textContent=data.audience;
    draftNote.hidden=!data.hasDraft;
    for (const key of fields) form.elements[key].value=data[key];
    action.textContent="保存修改";
    form.hidden=false;
    guard();
  }
  async function request(path,body) {
    return fetch(api+"/api/v1/spaces/"+id+"/story"+path,{credentials:"include",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",
      signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]),...(body?{method:"POST",body}:{})});
  }
  async function load() {
    clear();
    id=location.hash.slice(1);
    error.hidden=true;
    if (!validId.test(id)) {fail("请从「我的纪念空间」打开要编辑的故事。");return;}
    full.href=api+"/spaces/"+id+"/edit?section=details";
    full.hidden=false;
    status.textContent="正在核对管理权限。";
    controller=new AbortController();
    const current=generation;
    try {
      const response=await request("");
      if (current!==generation) return;
      if (response.status===401) {fail("请先登录，再从「我的纪念空间」打开要编辑的故事。");return;}
      if (response.status===404) {full.hidden=true;fail("现在无法管理这个空间。请返回我的纪念空间。");return;}
      const data=await response.json();
      if (current!==generation) return;
      if (!response.ok||!isStory(data)) throw new Error("Story unavailable");
      apply(data);
      status.textContent="";
    } catch {if (current===generation) fail("暂时无法打开故事。可以刷新或打开完整管理页。");}
  }
  form.addEventListener("input",guard);
  approved.addEventListener("change",()=>lock(busy));
  editor.querySelector("[data-use-current]").addEventListener("click",()=>{
    if (!review||busy) return;
    apply(review);
    lock(false);
    error.hidden=true;
    status.textContent="已载入服务器保存的版本。";
    form.elements.name.focus();
  });
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if (busy||!saved||(review&&!approved.checked)) return;
    const current=generation, version=review||saved;
    error.hidden=true;
    lock(true);
    status.textContent="正在保存修改。";
    try {
      const response=await request("/save",new URLSearchParams({...values(),revision:String(version.revision),story_scope:version.proof}));
      const reply=await response.json();
      if (current!==generation) return;
      if (response.status===409&&isStory(reply.current)) {
        review=reply.current;
        approval(review);
        fail(reply.error,true);
      } else if (response.ok&&isStory(reply)) {
        apply(reply);
        status.textContent="修改已保存。";
      } else {
        fail(reply.error||"没有保存修改，输入仍在。",true);
      }
    } catch {if (current===generation) fail("还没有收到保存确认。输入仍在，可以原样重试。",true);}
    finally {if (current===generation) lock(false);}
  });
  function approval(value) {
    comparison.querySelectorAll("[data-current]").forEach(node=>{node.textContent=value[node.dataset.current]||"未填写";});
    comparison.open=true;
    comparison.hidden=false;
    approved.checked=false;
    audience.textContent=value.audience;
    action.textContent="核对后保存";
  }
  document.querySelector('a.skip[href="#main"]')?.addEventListener("click",event=>{
    event.preventDefault();
    document.querySelector("#main")?.focus();
  });
  window.addEventListener("hashchange",load);
  window.addEventListener("pagehide",clear);
  window.addEventListener("pageshow",event=>{if(event.persisted) load();});
  document.addEventListener("memora-browser-cleared",()=>{clear();location.replace("/");});
  load();
}
