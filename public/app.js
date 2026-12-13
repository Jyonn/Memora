const historyPage = document.querySelector("[data-history-recheck]");
// Start OAuth only on an explicit click. A prefetched page, logout or denied
// callback must never start a new authorization attempt.
let entering=false;
document.addEventListener("click",async event=>{
  const link=event.target.closest("a[data-enter],a[href='/login'],a[href='/login?next=create']");
  if (!document.body.dataset.entryApi||!link||event.defaultPrevented||event.button||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||link.target) return;
  event.preventDefault();
  if (entering) return;
  entering=true;
  const api=document.body.dataset.entryApi;
  const next=link.dataset.enter==="create"||new URL(link.href).searchParams.get("next")==="create"?"create":"spaces";
  link.setAttribute("aria-busy","true");
  try {
    const response=await fetch(api+"/api/v1/frienden",{method:"POST",body:new URLSearchParams({next}),
      credentials:"include",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error("Login unavailable");
    const reply=await response.json();
    if (reply.authenticated) {
      location.assign(api===location.origin?(next==="create"?"/spaces/new":"/spaces"):(next==="create"?"/start/?next=create":"/spaces/"));
    } else if (reply.direct===false) location.assign(link.href);
    else {
      const url=new URL(reply.authorize);
      if (url.pathname!=="/oauth/authorize" || (url.origin!=="https://frienden.jyonn.space" && url.origin!==location.origin)) throw new Error("Untrusted entry");
      location.assign(url.href);
    }
  } catch {
    if(!link.hasAttribute("data-enter")||link.pathname==="/start/"||link.pathname==="/spaces/") location.assign(link.href);
    else {
      const alert=link.closest("[data-pages-start]")?.querySelector("[data-start-error]");
      if (alert) {alert.hidden=false;alert.textContent="暂时无法连接友间，请稍后再试。";}
    }
  } finally {
    entering=false;
    link.removeAttribute("aria-busy");
  }
});
const book=document.querySelector("[data-yearbook]");
if (book) {
  const find=selector=>book.querySelector(selector);
  const leaves=[...book.querySelectorAll("[data-leaf]")];
  const parts=[...book.querySelectorAll(".book-month")];
  const writing=find("textarea"), output=find(".letter-output");
  const curate=find("[data-curate]"), save=find("[data-letter-save]");
  const check=find("[data-review-book]"), resume=find("[data-resume]");
  const count=find("[data-book-count]"), error=find("[data-book-error]");
  const printButtons=book.querySelectorAll("[data-print]");
  const spine=find(".book-spine");
  const bulk=find("[data-bulk]");
  if (spine) {
    const links=[...spine.querySelectorAll("a")];
    const chapters=links.map(link=>find(link.hash));
    function followMonth() {
      const height=spine.offsetHeight;
      const line=height+36;
      const current=chapters.findLastIndex(section=>section.getBoundingClientRect().top<=line);
      links.forEach((link,i)=>{
        if (i===current) link.setAttribute("aria-current","location");
        else link.removeAttribute("aria-current");
      });
    }
    function measureSpine() {
      const tooTall=spine.offsetHeight>window.innerHeight*.35;
      spine.classList.toggle("unpin",tooTall);
      book.style.setProperty("--spine",(tooTall?0:spine.offsetHeight)+"px");
      followMonth();
    }
    if (typeof ResizeObserver==="function") new ResizeObserver(measureSpine).observe(spine);
    window.addEventListener("resize",measureSpine);
    window.addEventListener("scroll",followMonth,{passive:true});
    followMonth();
  }
  const warning=event=>{event.preventDefault();event.returnValue=true;};
  let downloaded="";
  function updateBook() {
    const text=writing.value.trim();
    output.textContent=text;
    find("[data-length]").textContent=writing.value.length+" / "+writing.maxLength;
    save.disabled=!text;
    error.hidden=true;
    const selected=leaves.filter(leaf=>{
      const picked=leaf.querySelector("input").checked;
      leaf.classList.toggle("omit",!picked);
      return picked;
    });
    for (const part of parts) part.classList.toggle("omit",!part.querySelector(".book-leaf:not(.omit)"));
    find("#letter").classList.toggle("no-letter",!text);
    count.textContent=[leaves.length?"已选 "+selected.length+" / "+leaves.length+" 篇":"",text?"附信 1 封":""].filter(Boolean).join(" · ")||"写信后即可打印";
    check.disabled=!selected.length&&!text;
    if (curate) {
      curate.dataset.count=selected.length+" / "+leaves.length;
      bulk.textContent=selected.length?"清空选择":"全选";
    }
    for (const button of printButtons) button.disabled=check.disabled;
    if (text && text!==downloaded) window.addEventListener("beforeunload",warning);
    else window.removeEventListener("beforeunload",warning);
  }
  function setPicking(picking) {
    if (!curate) return;
    curate.setAttribute("aria-pressed",String(picking));
    curate.textContent=picking?"完成挑选":"挑选内容";
    bulk.hidden=!picking;
    for (const option of book.querySelectorAll(".book-select")) option.hidden=!picking;
  }
  if (curate) {
    curate.hidden=false;
    curate.addEventListener("click",()=>setPicking(curate.getAttribute("aria-pressed")!=="true"));
    bulk.addEventListener("click",()=>{
      const select=!book.querySelector("[data-leaf] input:checked");
      for (const leaf of leaves) leaf.querySelector("input").checked=select;
      updateBook();
    });
  }
  find(".letter-compose").hidden=find(".book-finish").hidden=false;
  book.addEventListener("input",updateBook);
  for (const prompt of book.querySelectorAll("[data-prompt]")) {
    prompt.addEventListener("click",()=>{
      const prefix=writing.value&&!writing.value.endsWith("\n")?"\n":"";
      const sentence=prefix+prompt.textContent+"，";
      if (writing.value.length+sentence.length<=writing.maxLength) {
        writing.value+=sentence;
        prompt.closest("details").open=false;
        updateBook();
      } else {
        find("[data-length]").textContent="剩余字数不足，请先删减一些文字。";
      }
      writing.focus();
      writing.setSelectionRange(writing.value.length,writing.value.length);
    });
  }
  save.addEventListener("click",()=>{
    const file=document.createElement("a");
    file.download="念归-"+find(".book-date").firstChild.textContent+"-岁末手记.txt";
    file.href=URL.createObjectURL(new Blob(["\uFEFF",writing.value],{type:"text/plain;charset=utf-8"}));
    file.click();
    setTimeout(()=>URL.revokeObjectURL(file.href),30000);
    downloaded=writing.value.trim();
    updateBook();
    count.textContent+=" 已请求下载，请确认文件已保存。";
  });
  function preview(on) {
    setPicking(false);
    book.classList.toggle("proofing",on);
    find(".proof-actions").hidden=!on;
    if (on) {
      resume.focus({preventScroll:true});
      find(".book-jacket").scrollIntoView();
    } else check.focus();
  }
  check.addEventListener("click",()=>preview(true));
  resume.addEventListener("click",()=>preview(false));
  document.addEventListener("keydown",event=>{
    if (event.key==="Escape" && book.classList.contains("proofing")) preview(false);
  });
  for (const button of printButtons) button.addEventListener("click",()=>{
    const missing=leaves.find(leaf=>{
      const image=leaf.querySelector("img");
      return !leaf.classList.contains("omit")&&image&&(!image.complete||!image.naturalWidth);
    });
    if (!missing) { error.hidden=true; window.print(); return; }
    if (book.classList.contains("proofing")) preview(false);
    setPicking(true);
    error.textContent="有照片还未载入。请稍后再试，或取消选中未显示的照片后打印。";
    error.hidden=false;
    error.scrollIntoView({block:"center"});
  });
  function clearLetter() {
    writing.value=downloaded="";
    updateBook();
  }
  window.addEventListener("pagehide",clearLetter);
  document.addEventListener("memora-browser-cleared",clearLetter);
  updateBook();
}

function enhanceReading(root) {
  const article=root.querySelector(".reading-edition");
  if (!article) return;
  const story=article.querySelector(".story, #story > .quiet, #reading-story + .quiet");
  if (story&&!article.querySelector(".type-control")) {
    const size=document.createElement("button");
    size.type="button";
    size.className="type-control";
    size.textContent="大字阅读";
    size.setAttribute("aria-pressed",String(article.classList.contains("large-reading")));
    size.addEventListener("click",()=>{
      size.setAttribute("aria-pressed",String(article.classList.toggle("large-reading")));
    });
    story.before(size);
  }
  const field=article.querySelector("textarea[name=memory]");
  if (!field||article.querySelector(".memory-prompts")) return;
  const suggestions=document.createElement("details"), title=document.createElement("summary");
  title.textContent="想从哪儿说起？";
  suggestions.className="memory-prompts";
  suggestions.append(title);
  for (const phrase of ["我一直记得，","每次走过那里，","今天想跟你说，"]) {
    const choice=document.createElement("button");
    choice.type="button";
    choice.textContent=phrase;
    choice.addEventListener("click",()=>{
      if (field.disabled||field.readOnly) return;
      field.setRangeText(phrase,field.selectionEnd,field.selectionEnd,"end");
      field.dispatchEvent(new Event("input",{bubbles:true}));
      suggestions.open=false;
      field.focus();
    });
    suggestions.append(choice);
  }
  const form=field.closest("form");
  form.prepend(suggestions);
  const author=form.elements.author;
  const draft=form.querySelector(".memory-draft");
  if (author&&draft) {
    const options=document.createElement("details"), label=document.createElement("summary");
    options.className="setting-fold writing-options";
    label.textContent="署名与暂存";
    const row=author.closest("label").parentElement===form?author.closest("label"):author.closest("label").parentElement;
    row.before(options);
    options.append(label,row,draft);
    const sync=()=>{
      const saved=draft.querySelector("input").checked;
      label.textContent=(author.value.trim()?"已署名":"署名")+(saved?" · 暂存已开启":"与暂存");
      if (draft.querySelector('[role="status"]')?.textContent) options.open=true;
    };
    form.addEventListener("input",sync);
    form.addEventListener("change",sync);
    new MutationObserver(sync).observe(draft,{childList:true,subtree:true});
    author.addEventListener("invalid",()=>{options.open=true;});
    new MutationObserver(()=>{
      if (author.getAttribute("aria-invalid")==="true") options.open=true;
    }).observe(author,{attributes:true,attributeFilter:["aria-invalid"]});
    sync();
  }
}
enhanceReading(document);
document.addEventListener("memora-reading-ready",()=>enhanceReading(document));
const help = document.querySelector(".invitation-help");
if (help) {
  document.addEventListener("click",event=>{
    if (!help.contains(event.target)) help.open=false;
  });
  help.addEventListener("keydown",event=>{
    if (event.key==="Escape") {
      help.open=false;
      help.querySelector("summary").focus();
    }
  });
  help.addEventListener("focusout",event=>{
    if (!help.contains(event.relatedTarget)) help.open=false;
  });
}

const negatives = document.querySelector(".negatives");
if (negatives) {
  const buttons=[...negatives.querySelectorAll("button")];
  const frame=document.querySelector(".main-print");
  const caption=document.querySelector(".plate-caption span");
  let requested;
  async function select(button) {
    requested=button;
    if (button.getAttribute("aria-pressed")==="true") return;
    const image=new Image();
    image.alt=button.dataset.description;
    const path=button.querySelector("img").getAttribute("src");
    image.sizes="100vw";
    image.srcset=path+" 720w, "+path.replace("-small.webp",".webp")+" 1440w";
    image.src=path;
    try { await image.decode(); }
    catch {
      if (button!==requested) return;
      image.removeAttribute("srcset");
      try { await image.decode(); } catch { return; }
    }
    if (button!==requested) return;
    frame.replaceChildren(image);
    if (matchMedia("(prefers-reduced-motion: no-preference)").matches) {
      image.animate?.([{opacity:.55},{opacity:1}],{duration:420,easing:"ease-out"});
    }
    caption.textContent=button.dataset.caption;
    buttons.forEach(item=>item.setAttribute("aria-pressed",String(item===button)));
  }
  buttons.forEach((button,i)=>{
    button.addEventListener("click",()=>select(button));
    button.addEventListener("keydown",event=>{
      const offset={ArrowLeft:-1,ArrowRight:1}[event.key];
      if (!offset) return;
      event.preventDefault();
      const next=buttons[(i+offset+buttons.length)%buttons.length];
      next.focus();
      select(next);
    });
  });
  negatives.hidden=false;
}

// Keep the viewer inside the protected figure so removing a private cover removes its viewer too.
const portrait=document.querySelector(".reading-edition .edition-image");
if (portrait && typeof HTMLDialogElement!=="undefined" && HTMLDialogElement.prototype.showModal) {
  function enableViewer(image) {
    const figure=image.closest(".memorial-print");
    if (!figure || !image.naturalWidth || figure.querySelector(".enlarge")) return;
    const open=document.createElement("button"), close=document.createElement("button");
    const viewer=document.createElement("dialog");
    viewer.className="portrait-viewer";
    viewer.setAttribute("aria-label","封面大图");
    open.type=close.type="button";
    open.className="enlarge";
    open.setAttribute("aria-haspopup","dialog");
    open.textContent="放大封面";
    close.textContent="关闭大图";
    viewer.append(close);
    function expand() {
      const source=figure.querySelector("img");
      if (!source?.naturalWidth || viewer.open) return;
      const full=new Image();
      full.alt=source.alt;
      full.src=source.currentSrc;
      viewer.append(full);
      viewer.showModal();
    }
    open.addEventListener("click",expand);
    figure.addEventListener("click",event=>{
      if (event.target.matches("img") && !viewer.contains(event.target)) expand();
    });
    viewer.addEventListener("click",()=>viewer.close());
    viewer.addEventListener("close",()=>viewer.querySelector("img")?.remove());
    figure.append(open,viewer);
  }
  portrait.addEventListener("load",event=>{
    if (event.target.matches(".memorial-print img")) enableViewer(event.target);
  },true);
  // Pages inserts already decoded private images, and can upgrade a preview in place.
  const refresh=()=>{
    const image=portrait.querySelector(".memorial-print img");
    if (image) enableViewer(image);
    const enlarged=portrait.querySelector("dialog[open] img");
    if (enlarged && image?.currentSrc && enlarged.src!==image.currentSrc) enlarged.src=image.currentSrc;
  };
  if (portrait.hasAttribute("data-reading-portrait")) new MutationObserver(refresh).observe(portrait,{subtree:true,childList:true});
  refresh();
  const dismiss=()=>portrait.querySelector("dialog[open]")?.close();
  window.addEventListener("pagehide",dismiss);
  document.addEventListener("memora-browser-cleared",dismiss);
}
const invitationReader = document.querySelector("[data-invitation-reader]");
if (invitationReader && typeof AbortSignal.any==="function" && typeof AbortSignal.timeout==="function" && typeof URL.createObjectURL==="function") {
  invitationReader.value="web";
}
const confirmedReading = document.querySelector("[data-confirmed-reading]");
if (confirmedReading) location.replace(confirmedReading.href);
const friendenContinue = document.querySelector("[data-frienden-continue]");
if (friendenContinue) location.replace(friendenContinue.href);
const tabDraftPrefix = "memora:tab-memory:v1:";
let sharedBrowser;
try { if (typeof BroadcastChannel==="function") sharedBrowser = new BroadcastChannel("memora-browser-access"); } catch { /* Optional browser capability. */ }
function clearBrowserDrafts() {
  try {
    for (let i=sessionStorage.length-1;i>=0;i--) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(tabDraftPrefix)) sessionStorage.removeItem(key);
    }
  } catch { /* Closing the tabs is still advised. */ }
}
if (document.querySelector("[data-cleared-browser]")) {
  clearBrowserDrafts();
  sharedBrowser?.postMessage("cleared");
  const relay=document.querySelector("[data-installed-clear-relay]");
  if (relay) {
    const frame=document.createElement("iframe"), target=new URL(relay.dataset.installedClearRelay);
    frame.title="清除官网标签页通知";
    frame.referrerPolicy="no-referrer";
    frame.src=target.href;
    const notify=event=>{
      if (event.source!==frame.contentWindow||event.origin!==target.origin||event.data!=="memora:clear-relay-ready") return;
      frame.contentWindow.postMessage("memora:device-cleared",target.origin);
      window.removeEventListener("message",notify);
    };
    window.addEventListener("message",notify);
    relay.append(frame);
  }
}
sharedBrowser?.addEventListener("message",event=>{
  if (event.data!=="cleared") return;
  clearBrowserDrafts();
  document.dispatchEvent(new Event("memora-browser-cleared"));
  if (historyPage) {
    historyPage.hidden = true;
    document.title = "念归";
    location.replace("/");
  }
});
if (historyPage) {
  const historyMessage = document.querySelector("[data-history-message]");
  function shelterHistory() {
    historyPage.hidden = true;
    historyMessage.hidden = false;
    document.title = "念归";
  }
  window.addEventListener("pagehide",shelterHistory);
  window.addEventListener("pageshow",event=>{
    if (!event.persisted) return;
    shelterHistory();
    const destination = historyPage.dataset.historyRecheck;
    if (destination==="reload") location.reload();
    else if (/^\/(?:m|spaces)\/[A-Za-z\d_-]{16}(?:\/edit\?section=[a-z]+)?$/.test(destination)) location.replace(destination);
  });
}

function selectShareAddress(source) {
  source.focus();
  try {
    source.select();
    return source.selectionStart===0 && source.selectionEnd===source.value.length;
  } catch { return false; }
}

// Keep panels inside the protected record: revoking access also removes its dialog.
if (typeof HTMLDialogElement!=="undefined" && HTMLDialogElement.prototype.showModal) {
  const make=(tag,cls,text)=>{
    const el=document.createElement(tag);
    el.className=cls;
    if (text) el.textContent=text;
    return el;
  };
  const paths={
    plus:"M12 4v16M4 12h16",
    more:"M5 12h.1M12 12h.1M19 12h.1",close:"M6 6l12 12M18 6 6 18",
    back:"M15 5l-7 7 7 7",next:"M9 5l7 7-7 7",
    sort:"M6 20V4l-4 4m4-4 4 4m8-4v16l4-4m-4 4-4-4",
    search:"M17 17l5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
    pencil:"M4 16 16 4l4 4-12 12H4zM13 7l4 4",trash:"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
    cover:"M3 5h18v14H3zM3 16l6-6 5 5 3-3 4 4M15 9h.2",
  };
  function glyph(id) {
    const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");
    svg.setAttribute("aria-hidden","true");
    svg.setAttribute("viewBox","0 0 24 24");
    path.setAttribute("d",paths[id]);
    path.setAttribute("stroke-width",id==="more"?"3.5":"1.65");
    svg.append(path);
    svg.classList.add("tool-icon");
    return svg;
  }
  function tool(label,id,caption) {
    const button=make("button",caption?"tool-text":"tool-round");
    button.type="button";
    button.setAttribute("aria-label",label);
    button.append(glyph(id));
    if (caption) button.append(caption);
    return button;
  }
  function sheet(parent,title,items) {
    const open=tool("更多操作："+title,"more"), close=tool("关闭面板","close");
    const dialog=make("dialog","action-sheet"), head=make("header","sheet-head");
    open.setAttribute("aria-haspopup","dialog");
    dialog.setAttribute("aria-label",title+"的操作");
    head.append(make("strong","",title),close);
    dialog.append(head,...items);
    parent.append(open,dialog);
    open.addEventListener("click",()=>{
      dialog.showModal();
      dialog.scrollTop=0;
    });
    close.addEventListener("click",()=>dialog.close());
    dialog.addEventListener("click",event=>{
      if (event.target!==dialog) return;
      const box=dialog.getBoundingClientRect();
      if (event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom) dialog.close();
    });
    dialog.addEventListener("close",()=>open.focus({preventScroll:true}));
    return {dialog,open,head};
  }
  const dismiss=()=>document.querySelectorAll("dialog.action-sheet[open],dialog.album-viewer[open]").forEach(panel=>panel.close());
  window.addEventListener("pagehide",dismiss);
  document.addEventListener("memora-browser-cleared",dismiss);
  function directoryMenus() {
    for (const actions of document.querySelectorAll(".owned-spaces .space-list li > .page-actions")) {
      const links=[...actions.querySelectorAll(":scope > a.quiet-button")];
      if (!links.length) continue;
      sheet(actions,actions.closest("li").querySelector("h3").textContent,links);
    }
  }
  directoryMenus();
  document.addEventListener("memora-directory-ready",directoryMenus);
  document.querySelectorAll(".panel-moderation .entry-list .page-actions").forEach((actions,index)=>{
    const remove=actions.querySelector('a[href*="/delete"]');
    if (!remove) return;
    remove.prepend(glyph("trash"));
    sheet(actions,"第 "+(index+1)+" 条回忆",[remove]);
  });

  const album=document.querySelector(".managed-album");
  if (album) {
    const grid=album.querySelector(".managed-photos"), photos=[...grid.children];
    const search=album.querySelector(".album-finder"), field=search?.querySelector("input");
    const upload=document.querySelector("[data-photo-upload]");
    const bar=make("div","album-bar"), counter=document.querySelector(".album-counter");
    const main=album.closest(".workspace-main");
    main.querySelector("h2").after(bar);
    bar.append(main.querySelector("h2"),counter);
    const add=tool("添加照片","plus","添加照片");
    const sort=tool("排序","sort","排序"), find=tool("查找照片","search");
    const instructions=make("div","order-hint");
    instructions.setAttribute("role","status");
    instructions.hidden=true;
    album.prepend(instructions);
    let selected;
    function order(on) {
      selected=null;
      grid.classList.toggle("ordering",on);
      sort.setAttribute("aria-pressed",String(on));
      sort.lastChild.textContent=on?"取消":"排序";
      sort.setAttribute("aria-label",on?"取消排序":"排序");
      find.disabled=on;
      add.disabled=on;
      instructions.hidden=!on;
      instructions.textContent=on?"先选一张要移动的照片。":"";
      for (const item of photos) {
        const pick=item.querySelector(".order-pick");
        item.querySelector("figure a").tabIndex=on?-1:0;
        if (!pick) continue;
        pick.hidden=!on;
        pick.setAttribute("aria-pressed","false");
      }
    }
    if (field) {
      sort.setAttribute("aria-pressed","false");
      bar.append(find,sort);
      find.setAttribute("aria-expanded","false");
      search.classList.add("finder-closed");
      function searchMode(on) {
        search.classList.toggle("finder-closed",!on);
        find.setAttribute("aria-expanded",String(on));
        if (on) field.focus();
        else {
          field.value="";
          field.dispatchEvent(new Event("input"));
          find.focus();
        }
      }
      find.addEventListener("click",()=>searchMode(search.classList.contains("finder-closed")));
      field.addEventListener("keydown",e=>{if(e.key==="Escape") searchMode(false);});
      sort.addEventListener("click",()=>{
        if (!search.classList.contains("finder-closed")) searchMode(false);
        order(!grid.classList.contains("ordering"));
        sort.focus();
      });
      document.addEventListener("keydown",e=>{
        if(e.key==="Escape"&&grid.classList.contains("ordering")) {order(false);sort.focus();}
      });
    }
    if (upload) {
      bar.append(add);
      add.classList.add("add-photos");
      upload.id="album-upload";
      add.setAttribute("aria-controls",upload.id);
      function expand(on) {
        upload.hidden=!on;
        add.setAttribute("aria-expanded",String(on));
        const label=on?"收起上传":upload.querySelector("[data-selection]:not([hidden])")?"继续上传":"添加照片";
        add.lastChild.textContent=label;
        add.setAttribute("aria-label",label);
        add.firstChild.replaceWith(glyph(on?"close":"plus"));
      }
      expand(!!main.querySelector('[role="alert"]:not([hidden])'));
      add.addEventListener("click",()=>expand(upload.hidden));
    }
    const viewer=make("dialog","album-viewer"), large=make("img",""), caption=make("p",""), close=tool("关闭大图","close");
    const prev=tool("上一张","back"), next=tool("下一张","next"), turns=make("div","viewer-turns");
    const feedback=make("p","viewer-note");
    viewer.setAttribute("aria-label","相册大图");
    large.alt="";
    caption.setAttribute("aria-live","polite");
    feedback.setAttribute("role","status");
    turns.append(prev,caption,next);
    viewer.append(close,large,feedback,turns);
    album.append(viewer);
    let active,opener;
    function show(item) {
      if (!item) return;
      active=item;
      const visible=photos.filter(photo=>!photo.hidden), index=visible.indexOf(item);
      const image=item.querySelector("figure img");
      large.alt=image.alt;
      feedback.textContent="载入中";
      large.src=item.querySelector(".photo-tools").dataset.full;
      caption.textContent=(index+1)+" / "+visible.length+"　"+item.querySelector("[data-photo-caption]").textContent;
      prev.disabled=index===0;
      next.disabled=index===visible.length-1;
    }
    function turn(step) {
      const visible=photos.filter(photo=>!photo.hidden);
      show(visible[visible.indexOf(active)+step]);
    }
    large.onload=()=>{feedback.textContent="";};
    large.onerror=()=>{feedback.textContent="大图暂时无法显示";};
    close.onclick=()=>viewer.close();
    prev.onclick=()=>turn(-1);
    next.onclick=()=>turn(1);
    viewer.onkeydown=e=>{
      if (e.key==="ArrowLeft") turn(-1);
      if (e.key==="ArrowRight") turn(1);
    };
    let touch;
    large.ontouchstart=e=>{touch=e.touches.length===1?e.touches[0]:null;};
    large.ontouchend=e=>{
      if(!touch||e.touches.length) return;
      const dx=e.changedTouches[0].clientX-touch.clientX,dy=e.changedTouches[0].clientY-touch.clientY;
      if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.5) turn(dx<0?1:-1);
      touch=null;
    };
    viewer.onclose=()=>{large.removeAttribute("src");opener?.focus({preventScroll:true});};
    photos.forEach((item,index)=>{
      const tools=item.querySelector(".photo-tools"), figure=item.querySelector("figure"), original=figure.querySelector("a");
      const num="第 "+(index+1)+" 张", note=tools.querySelector(".photo-note"), position=tools.querySelector(".photo-position");
      const {dialog,open,head}=sheet(item,num,[tools]);
      const mini=figure.querySelector("img").cloneNode();
      mini.alt="";
      mini.loading="lazy";
      head.prepend(mini);
      dialog.classList.add("photo-sheet");
      note.querySelector("summary").prepend(glyph("pencil"));
      position?.querySelector("summary").prepend(glyph("sort"));
      for (const link of tools.querySelectorAll("a")) link.prepend(glyph(link.href.endsWith("/delete")?"trash":"cover"));
      const moves=make("div","step-moves");
      moves.append(...tools.querySelectorAll(":scope > form"));
      if (position) {
        position.querySelector("summary").after(moves);
        note.after(position);
      }
      for (const detail of tools.querySelectorAll("details")) {
        detail.addEventListener("toggle",()=>{
          if (detail.open) for (const other of tools.querySelectorAll("details")) if (other!==detail) other.open=false;
        });
      }
      if (note.open) {
        const error=main.querySelector('[role="alert"]:not([hidden])');
        if(error) head.after(error.cloneNode(true));
        open.click();
      }
      original.setAttribute("aria-haspopup","dialog");
      original.addEventListener("click",e=>{
        if(e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey) return;
        e.preventDefault();
        opener=original;
        viewer.showModal();
        show(item);
      });
      if (!position) return;
      const pick=make("button","order-pick");
      pick.type="button";
      pick.hidden=true;
      pick.setAttribute("aria-pressed","false");
      pick.setAttribute("aria-label","选择位置："+num);
      item.append(pick);
      pick.onclick=()=>{
        if (!selected) {
          selected=item;
          pick.setAttribute("aria-pressed","true");
          instructions.textContent="已选"+num+"，点目标位置保存。";
        } else if (selected===item) order(true);
        else {
          const target=selected.querySelector(".photo-position input[name=position]");
          target.value=index+1;
          target.form.requestSubmit();
        }
      };
    });
  }
}

const albumFinder=document.querySelector("[data-album-finder]");
if (albumFinder) {
  const input=albumFinder.querySelector("input"), status=albumFinder.querySelector("[data-album-matches]");
  const normalize=value=>value.normalize("NFKC").trim().toLowerCase();
  const prints=[...document.querySelectorAll(".managed-photos > li")].map(item=>{
    const caption=item.querySelector("[data-photo-caption]")?.textContent||"";
    const description=item.querySelector('[id^="picture-"]')?.textContent||"";
    return {item,position:item.querySelector("[data-photo-position]")?.dataset.photoPosition,words:normalize(caption+" "+description)};
  });
  input.value="";
  albumFinder.hidden=false;
  input.addEventListener("input",()=>{
    const query=normalize(input.value), position=query.match(/^(?:第\s*)?(\d{1,2})(?:\s*张)?$/)?.[1];
    let count=0;
    for (const print of prints) {
      print.item.hidden=query!==""&&!(position?Number(position)===Number(print.position):print.words.includes(query));
      if (!print.item.hidden) count++;
    }
    status.textContent=query?(count?"找到 "+count+" 张照片。":"没有找到照片。可以换个词，或清除搜索查看全部。"):"";
  });
}
const spaceSearch = document.querySelector("[data-space-search]");
if (spaceSearch) {
  const field = spaceSearch.querySelector("input");
  const review = document.querySelector("[data-review-filter]");
  const status = spaceSearch.querySelector("[data-space-search-status]");
  const normalize = value=>value.normalize("NFKC").toLowerCase().replace(/[\s·•\-–—]+/g,"");
  const groups = [...document.querySelectorAll("[data-space-group]")].map(group=>({group,items:[...group.querySelectorAll("[data-space-title]")]
    .map(item=>({item,words:normalize(item.dataset.spaceTitle)+" "+normalize(item.dataset.spaceYears)}))}));
  function filterSpaces() {
    const query = normalize(field.value);
    const reviewing=review.getAttribute("aria-pressed")==="true";
    let count = 0;
    for (const {group,items} of groups) {
      let matches = 0;
      for (const {item,words} of items) {
        item.hidden = !words.includes(query)||(reviewing&&!item.querySelector(".dashboard-queue"));
        if (!item.hidden) matches++;
      }
      group.hidden = matches===0;
      count += matches;
    }
    status.textContent = !query&&!reviewing ? "" : count ? "找到 "+count+" 个空间。" : "没有找到匹配的空间。请清除搜索或取消筛选。";
  }
  review.hidden=!document.querySelector(".dashboard-queue");
  review.addEventListener("click",()=>{
    review.setAttribute("aria-pressed",String(review.getAttribute("aria-pressed")!=="true"));
    filterSpaces();
  });
  spaceSearch.hidden = false;
  field.addEventListener("input",filterSpaces);
  field.addEventListener("keydown",event=>{
    if (event.key!=="Escape" || !field.value) return;
    field.value = "";
    filterSpaces();
  });
  filterSpaces();
}
for (const button of document.querySelectorAll("[data-copy]")) {
  button.hidden = false;
  button.addEventListener("click", async () => {
    const source = document.getElementById(button.dataset.copy);
    const status = (button.closest("[data-share-tools], .invite-result") || button.parentElement).querySelector("[data-copy-status]");
    if (source.hasAttribute("data-invitation-note") && !source.value.split(/\s+/).includes(source.dataset.invitationNote)) {
      status.textContent = "邀请文字中没有完整的原链接。请把原链接单独放一行，或使用「复制链接」。";
      source.focus();
      return;
    }
    try {
      await navigator.clipboard.writeText(source.value);
      status.textContent = button.dataset.copied || "链接已复制";
    } catch {
      status.textContent = selectShareAddress(source) ? "文字已选中，请手动复制" : "请长按或选中完整链接，再手动复制";
    }
  });
}

const resendForm = document.querySelector("[data-resend-wait]");
if (resendForm && Number(resendForm.dataset.resendWait)>0) {
  const button = resendForm.querySelector("button");
  const until = Date.now()+Number(resendForm.dataset.resendWait)*1000;
  let timer;
  function updateResend() {
    const remaining = Math.max(0,Math.ceil((until-Date.now())/1000));
    button.disabled = remaining>0;
    button.textContent = remaining ? remaining+" 秒后可重发" : "重新发送";
    if (!remaining) clearInterval(timer);
  }
  timer = setInterval(updateResend,1000);
  updateResend();
  window.addEventListener("pageshow",updateResend);
}

for (const button of document.querySelectorAll("[data-share]")) {
  if (typeof navigator.share !== "function") continue;
  button.hidden = false;
  button.addEventListener("click", async () => {
    const address = document.getElementById(button.dataset.share);
    const status = button.parentElement.querySelector("[data-copy-status]");
    try { await navigator.share({title:button.dataset.shareTitle,url:address.value}); }
    catch (err) {
      if (err.name==="AbortError") return;
      status.textContent = selectShareAddress(address) ? "未能打开分享菜单，链接已选中，请手动复制。" : "未能打开分享菜单，请长按或选中完整链接，再手动复制。";
    }
  });
}

const draft = document.querySelector("[data-guard-draft]");
if (draft) {
  const initial = new URLSearchParams(new FormData(draft)).toString();
  const warn = event => { event.preventDefault(); event.returnValue = true; };
  const update = () => {
    const changed = draft.hasAttribute("data-unsaved") || new URLSearchParams(new FormData(draft)).toString()!==initial;
    if (changed) window.addEventListener("beforeunload",warn);
    else window.removeEventListener("beforeunload",warn);
  };
  const finish = () => window.removeEventListener("beforeunload",warn);
  draft.addEventListener("input",update);
  draft.addEventListener("submit",event=>{ if (!event.defaultPrevented) finish(); });
  draft.addEventListener("draftconfirmed",finish);
  document.addEventListener("memora-browser-cleared",finish);
  draft.querySelector("[data-discard-draft]")?.addEventListener("click",finish);
  update();
}

const createForm = document.querySelector("[data-create-form]");
if (createForm && typeof XMLHttpRequest==="function") {
  const actions = [...createForm.querySelectorAll("button[type=submit]")];
  const fields = [...createForm.querySelectorAll("input:not([type=hidden]),textarea")];
  const error = createForm.querySelector("[data-create-error]");
  const status = createForm.querySelector("[data-create-status]");
  const review = createForm.querySelector("[data-create-review]");
  let active = false;
  const lock = value => {
    active = value;
    for (const action of actions) action.disabled = value;
    for (const field of fields) field.readOnly = value;
  };
  createForm.addEventListener("submit",event=>{
    if (event.submitter?.hasAttribute("formaction")) return;
    event.preventDefault();
    if (active) return;
    const payload = new URLSearchParams(new FormData(createForm));
    lock(true);
    error.hidden = true;
    status.textContent = "正在保存私密空间。";
    const request = new XMLHttpRequest();
    const failed = () => {
      lock(false);
      status.textContent = "";
      error.textContent = request.response?.error || "暂时无法确认是否保存成功。输入仍在，可以原样重试，不会重复创建。";
      review.hidden = ![0,409].includes(request.status) && Boolean(request.response?.error);
      error.hidden = false;
      error.focus();
    };
    request.open("POST",createForm.action);
    request.setRequestHeader("Accept","application/json");
    request.responseType = "json";
    request.timeout = 15000;
    request.addEventListener("load",()=>{
      const target = request.response?.location;
      if (request.status===200 && typeof target==="string" && /^\/spaces\/[A-Za-z\d_-]{16}\/edit\?done=made$/.test(target)) {
        createForm.dispatchEvent(new Event("draftconfirmed"));
        location.assign(target);
      } else failed();
    });
    request.addEventListener("error",failed);
    request.addEventListener("timeout",failed);
    request.send(payload);
  },{capture:true});
  window.addEventListener("pageshow",event=>{ if (event.persisted) {lock(false); status.textContent = "";} });
}

const editorForm=document.querySelector("[data-story-form], [data-pages-story] form");
if (editorForm && typeof HTMLDialogElement!=="undefined" && HTMLDialogElement.prototype.showModal) {
  const preview=document.createElement("button"), dialog=document.createElement("dialog");
  preview.type="button";
  preview.className="button quiet-button";
  preview.textContent="预览文字";
  preview.setAttribute("aria-haspopup","dialog");
  dialog.className="story-proof";
  dialog.setAttribute("aria-label","纪念文字预览");
  editorForm.querySelector("button[type=submit]").parentElement.append(preview);
  editorForm.append(dialog);
  function clearProof() {
    if (dialog.open) dialog.close();
    dialog.replaceChildren();
  }
  preview.addEventListener("click",()=>{
    const line=(tag,text)=>{
      const el=document.createElement(tag);
      el.textContent=text;
      dialog.append(el);
      return el;
    };
    const back=line("button","返回编辑");
    back.className="button outline";
    back.type="button";
    back.addEventListener("click",clearProof);
    line("p","仅在此设备预览，不会保存或发布。").className="quiet";
    const {name,years,story}=editorForm.elements;
    line("h2",name.value.trim()||"尚未填写名字");
    if (years.value.trim()) line("p",years.value.trim()).className="years";
    line("p",story.value.trim()||"尚未填写故事").className="story";
    dialog.showModal();
  });
  dialog.addEventListener("cancel",clearProof);
  editorForm.addEventListener("reset",clearProof);
  window.addEventListener("pagehide",clearProof);
  document.addEventListener("memora-browser-cleared",clearProof);
}
const storyForm = document.querySelector("[data-story-form]");
if (storyForm && typeof XMLHttpRequest==="function") {
  const actions = [...storyForm.querySelectorAll("button[type=submit]")];
  const fields = [...storyForm.querySelectorAll("input:not([type=hidden]),textarea")];
  const submit = actions[0];
  const error = storyForm.querySelector("[data-story-error]");
  const status = storyForm.querySelector("[data-story-status]");
  const compared = storyForm.querySelector("[data-story-current]");
  const audience = storyForm.querySelector("[data-story-audience]");
  const review = storyForm.querySelector("[data-story-review]");
  const target = new URL(storyForm.action).pathname+"?section=details&done=saved";
  let active = false, reviewedRevision;
  function lock(value) {
    active = value;
    for (const action of actions) action.disabled = value;
    for (const field of fields) field.readOnly = value;
  }
  storyForm.addEventListener("submit",event=>{
    if (event.submitter?.hasAttribute("formaction")) return;
    event.preventDefault();
    if (active) return;
    const body = new URLSearchParams(new FormData(storyForm));
    if (reviewedRevision) body.set("revision",reviewedRevision);
    lock(true);
    error.hidden = true;
    status.textContent = "正在保存修改。";
    const request = new XMLHttpRequest();
    function failed() {
      lock(false);
      status.textContent = "";
      const data = request.response;
      const current = data?.current;
      const changedScope = request.status===409 && /^[a-f\d]{64}$/.test(data?.proof||"") && typeof data?.audience==="string";
      if (request.status===409 && Number.isSafeInteger(current?.revision) && current.revision>0) {
        for (const [key,value] of [["name",current.name],["years",current.years],["body",current.story]]) {
          compared.querySelector("[data-story-"+key+"]").textContent = value || "未填写";
        }
        compared.hidden = false;
        compared.open = true;
        reviewedRevision = String(current.revision);
        submit.textContent = "确认保存为新版本";
      }
      if (changedScope) {
        storyForm.elements.story_scope.value = data.proof;
        audience.textContent = data.audience;
        submit.textContent = "核对范围后更新正文";
      }
      review.hidden = Boolean(data?.error) && request.status!==409;
      error.textContent = data?.error || ([403,404].includes(request.status) ?
        "现在无法管理这个空间。你的文字仍在，可以先复制，再回到「我的空间」核对。" :
        "暂时无法确认修改是否已保存。文字仍在，可原样重试，或在新标签页查看已保存版本。");
      if (changedScope) error.textContent += " "+data.audience;
      error.hidden = false;
      if (storyForm.contains(document.activeElement) || document.activeElement===document.body) error.focus();
    }
    request.open("POST",storyForm.action);
    request.setRequestHeader("Accept","application/json");
    request.responseType = "json";
    request.timeout = 15000;
    request.addEventListener("load",()=>{
      if (request.status===200 && request.response?.location===target) {
        storyForm.dispatchEvent(new Event("draftconfirmed"));
        location.assign(target);
      } else failed();
    });
    request.addEventListener("error",failed);
    request.addEventListener("timeout",failed);
    request.send(body);
  },{capture:true});
}

const saveDraftButton = document.querySelector("[data-keep-private-draft]");
if (saveDraftButton && typeof XMLHttpRequest==="function") {
  const form = saveDraftButton.form;
  const fields = [...form.querySelectorAll("input:not([type=hidden]),textarea")];
  const buttons = [...form.querySelectorAll("button[type=submit]")];
  const error = form.querySelector("[data-private-draft-error]");
  const current = form.querySelector("[data-private-draft-current]");
  const status = form.querySelector("[data-private-draft-status]");
  const action = new URL(saveDraftButton.formAction).pathname;
  const target = action==="/spaces/new/draft" ? "/spaces/new?draft=open&done=draftSaved" :
    action.replace(/\/draft$/,"/edit")+"?section=details&draft=open&done=draftSaved";
  let active = false, reviewedDraft;
  function lock(value) {
    active = value;
    for (const field of fields) field.readOnly = value;
    for (const button of buttons) button.disabled = value;
  }
  form.addEventListener("submit",event=>{
    if (event.submitter!==saveDraftButton) return;
    event.preventDefault();
    if (active) return;
    const data = new URLSearchParams(new FormData(form));
    if (reviewedDraft!==undefined) {
      data.delete("reviewed_draft");
      data.set("draft_version",reviewedDraft);
    }
    error.hidden = true;
    lock(true);
    status.textContent = "正在保存私人草稿。";
    const request = new XMLHttpRequest();
    function fail() {
      lock(false);
      status.textContent = "";
      const result = request.response;
      if (request.status===409 && /^[A-Za-z\d_-]{16}$/.test(result?.current?.version || "")) {
        for (const key of ["name","years","story"]) current.querySelector("[data-draft-"+key+"]").textContent = result.current[key] || "未填写";
        reviewedDraft = result.current.version;
        current.hidden = false;
        current.open = true;
        saveDraftButton.textContent = "确认替换私人草稿";
      } else if (request.status===409 && result?.missing===true) {
        reviewedDraft = "";
        current.hidden = true;
        saveDraftButton.textContent = "确认保存为新草稿";
      }
      error.textContent = result?.error || ([403,404].includes(request.status)?
        "现在不能保存这份草稿。文字仍在，可以先复制，再回到「我的空间」核对。":
        "还没收到私人草稿的保存确认。文字仍在，可以原样重试。");
      error.hidden = false;
      if (form.contains(document.activeElement) || document.activeElement===document.body) error.focus();
    }
    request.open("POST",action);
    request.setRequestHeader("Accept","application/json");
    request.responseType = "json";
    request.timeout = 15000;
    request.addEventListener("load",()=>{
      if (request.status===200 && request.response?.location===target) {
        form.dispatchEvent(new Event("draftconfirmed"));
        location.assign(target);
      } else fail();
    });
    request.addEventListener("error",fail);
    request.addEventListener("timeout",fail);
    request.send(data);
  },{capture:true});
}

const inviteForm = document.querySelector("[data-invite-form]");
if (inviteForm && typeof XMLHttpRequest==="function") {
  const submit = inviteForm.querySelector("button[type=submit]");
  const error = inviteForm.querySelector("[data-invite-error]");
  const status = inviteForm.querySelector("[data-invite-status]");
  const review = inviteForm.querySelector("[data-invite-review]");
  const list = document.querySelector("[data-invite-list]");
  const outdated = document.querySelector("[data-invite-list-pending]");
  const base = new URL(inviteForm.action).pathname.replace(/\/invites$/,"");
  const label = submit.textContent;
  let active = false, pending = false, listMayBeStale = false;
  function update() {
    submit.disabled = active;
    inviteForm.elements.label.readOnly = active || pending;
    inviteForm.elements.days.disabled = active || pending;
    submit.textContent = pending ? "重试同一次生成" : label;
    list.hidden = listMayBeStale;
    outdated.hidden = !listMayBeStale;
  }
  inviteForm.addEventListener("submit",event=>{
    event.preventDefault();
    if (active) return;
    const payload = new URLSearchParams(new FormData(inviteForm));
    payload.set("days",inviteForm.elements.days.value);
    active = true;
    update();
    error.hidden = true;
    status.textContent = "正在生成邀请。";
    const request = new XMLHttpRequest();
    const failed = () => {
      active = false;
      const message = request.response?.error;
      pending = !message && ![403,404].includes(request.status);
      listMayBeStale ||= pending || [403,404,409].includes(request.status);
      update();
      status.textContent = "";
      review.hidden = Boolean(message) && ![403,409].includes(request.status);
      error.textContent = message || (!pending ? "现在无法管理邀请，请重新打开「我的空间」核对。" :
        "暂时无法确认邀请是否已生成。原备注和有效期仍在，重试不会多生成一条。");
      error.hidden = false;
      error.focus();
    };
    request.open("POST",inviteForm.action);
    request.setRequestHeader("Accept","application/json");
    request.responseType = "json";
    request.timeout = 15000;
    request.addEventListener("load",()=>{
      const path = request.response?.location;
      const prefix = base+"/edit?section=sharing&ready=";
      if (request.status===200 && typeof path==="string" && path.startsWith(prefix) && /^[A-Za-z\d_-]{16}$/.test(path.slice(prefix.length))) location.assign(path);
      else failed();
    });
    request.addEventListener("error",failed);
    request.addEventListener("timeout",failed);
    request.send(payload);
  });
}

const photoForm = document.querySelector("[data-photo-upload]");
if (photoForm && typeof XMLHttpRequest === "function" && typeof FormData === "function") {
  const picker = photoForm.elements.photo;
  const formatHelp = photoForm.querySelector("#photo-formats");
  const submit = photoForm.querySelector("[type=submit]");
  const selection = photoForm.querySelector("[data-selection]");
  const details = photoForm.querySelector("[data-selection-list]");
  const fileStatus = photoForm.querySelector("[data-selection-status]");
  const uploadStatus = photoForm.querySelector("[data-upload-status]");
  const audience = photoForm.querySelector("[data-photo-audience]");
  const uploadError = photoForm.querySelector("[data-upload-error]");
  const review = photoForm.querySelector("[data-upload-review]");
  const progress = photoForm.querySelector("[data-upload-progress]");
  const oneCaption = photoForm.querySelector(".single-caption");
  const albumCountLabel = document.querySelector("[data-album-count-label]");
  const emptyAlbumHint = document.querySelector("[data-album-empty]");
  const submitLabel = submit.textContent;
  let active;
  let reviewScope = false;
  let confirmationPending = false;
  let currentFiles = [];
  const batchLimit = Math.min(Number(photoForm.dataset.remaining),6);
  const byteLimit = 24 * 1024 * 1024;
  const fileLimit = 8 * 1024 * 1024;
  const canPreview = typeof URL.createObjectURL === "function";
  photoForm.classList.add("photo-upload-enhanced");
  const canConvertHeic = canPreview && typeof HTMLCanvasElement.prototype.toBlob === "function";
  if (canConvertHeic) {
    picker.accept += ",image/heic,image/heif,.heic,.heif";
    formatHelp.textContent = "HEIC 照片会尝试在本机转换为 JPG，原片不会上传。如果浏览器打不开，可先另存为 JPG 或 PNG。";
  }
  const isHeic = file => /^image\/(?:heic|heif)(?:-sequence)?$/i.test(file.type) || /\.(?:heic|heif|heics|heifs)$/i.test(file.name);
  async function cleanCameraTags(jpeg) {
    const bytes = new Uint8Array(await jpeg.arrayBuffer());
    const parts = [];
    let keep = 0, offset = 2;
    // Canvas encoders may add new EXIF; omit metadata headers, but keep the color profile.
    while (bytes[0]===0xff && bytes[1]===0xd8 && offset+3<bytes.length && bytes[offset]===0xff) {
      const start = offset++;
      while (bytes[offset]===0xff) offset++;
      const marker = bytes[offset++];
      if (marker===0xda) return new Blob([...parts,bytes.subarray(keep)],{type:"image/jpeg"});
      const size = bytes[offset]*256+bytes[offset+1];
      if (!(size>=2 && offset+size<=bytes.length)) break;
      offset += size;
      if (marker===0xe1 || marker===0xed || marker===0xfe) {
        parts.push(bytes.subarray(keep,start));
        keep = offset;
      }
    }
    throw new Error("Invalid canvas JPEG");
  }
  async function localJpeg(file) {
    const source = URL.createObjectURL(file.slice(0,file.size,"image/heic"));
    const image = new Image();
    let timer, canvas;
    try {
      await new Promise((resolve,reject)=>{
        image.onload = resolve;
        image.onerror = reject;
        timer = setTimeout(reject,12000);
        image.src = source;
      });
      const {naturalWidth:width,naturalHeight:height} = image;
      if (!width || !height || width*height>40000000) throw new Error("Unsupported dimensions");
      const scale = Math.min(1,1600/Math.max(width,height));
      canvas = document.createElement("canvas");
      canvas.width = Math.max(1,Math.round(width*scale));
      canvas.height = Math.max(1,Math.round(height*scale));
      const context = canvas.getContext("2d",{alpha:false});
      context.fillStyle = "#fff";
      context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(image,0,0,canvas.width,canvas.height);
      const result = await new Promise((resolve,reject)=>{
        clearTimeout(timer);
        timer = setTimeout(reject,12000);
        canvas.toBlob(resolve,"image/jpeg",.92);
      });
      if (!result || result.type!=="image/jpeg") throw new Error("Missing JPEG");
      return await cleanCameraTags(result);
    } finally {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      image.removeAttribute("src");
      URL.revokeObjectURL(source);
      if (canvas) canvas.width = canvas.height = 1;
    }
  }
  function previewFor(file) {
    if (!canPreview) return "";
    const kind = isHeic(file) ? "image/heic" : ["image/jpeg","image/png","image/webp"].includes(file.type) ? file.type : "";
    return kind ? URL.createObjectURL(file.slice(0,file.size,kind)) : "";
  }
  const renderSelection = focus => {
    fileStatus.textContent = "已选 " + currentFiles.length + " / " + batchLimit + " 张";
    details.replaceChildren();
    uploadError.hidden = true;
    picker.required = !currentFiles.length;
    selection.hidden = !currentFiles.length;
    submit.hidden = !currentFiles.length;
    oneCaption.hidden = true;
    for (const [index,entry] of currentFiles.entries()) {
      const {file} = entry;
      const row = document.createElement("li");
      const print = document.createElement("div");
      print.className = "selection-print";
      print.setAttribute("aria-hidden","true");
      const folio = document.createElement("span");
      folio.className = "print-number";
      folio.textContent = String(index+1).padStart(2,"0");
      print.append(folio);
      if (entry.preview) {
        const image = new Image();
        image.alt = "";
        image.decoding = "async";
        image.addEventListener("error",()=>image.remove(),{once:true});
        image.src = entry.preview;
        print.prepend(image);
      }
      const label = document.createElement("label");
      label.className = "field";
      const title = document.createElement("span");
      title.textContent = "第 " + (index+1) + " 张说明 · 选填";
      const name = document.createElement("small");
      name.textContent = file.name;
      const input = document.createElement("input");
      input.maxLength = 120;
      input.value = entry.caption;
      input.addEventListener("input",()=>{ entry.caption=input.value; });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "button quiet-button";
      remove.textContent = "移除";
      remove.setAttribute("aria-label","移除第 " + (index+1) + " 张照片：" + file.name);
      remove.addEventListener("click",()=>{
        if (active) return;
        if (entry.preview) URL.revokeObjectURL(entry.preview);
        currentFiles.splice(index,1);
        renderSelection(index);
      });
      label.append(title,name,input);
      row.append(print,label,remove);
      details.append(row);
    }
    if (focus !== undefined) {
      const remaining = details.querySelectorAll("button");
      (remaining[Math.min(focus,remaining.length-1)] || picker).focus();
    }
  };
  oneCaption.hidden = true;
  submit.hidden = true;
  function stagePhotos(picked) {
    if (active || confirmationPending || picker.disabled) return;
    if (!picked.length) return;
    const invalid = picked.findIndex(file=>!file.size || file.size>fileLimit);
    const total = picked.reduce((sum,file)=>sum+file.size,currentFiles.reduce((sum,entry)=>sum+entry.file.size,0));
    const issue = currentFiles.length+picked.length>batchLimit ? "这一批最多可放 " + batchLimit + " 张。请少选几张，或先上传已选照片。" :
      invalid>=0 ? "这次所选的第 " + (invalid+1) + " 张是空文件或超过 8 MB。请重新选择。" :
      total>byteLimit ? "这一批照片合计不能超过 24 MB。请少选几张，或先上传已选照片。" : "";
    if (issue) {
      uploadError.textContent = issue + " 这次没有加入，原来的照片和说明未改动。";
      uploadError.hidden = false;
      uploadError.focus();
      return;
    }
    currentFiles.push(...picked.map(file=>({file,caption:"",preview:previewFor(file)})));
    renderSelection();
  }
  picker.addEventListener("change", () => {
    const picked = Array.from(picker.files);
    picker.value = "";
    stagePhotos(picked);
  });
  const zone=photoForm.querySelector(".photo-picker");
  const hint=document.createElement("small");
  hint.textContent="或拖入照片，最多 "+batchLimit+" 张";
  hint.setAttribute("aria-hidden","true");
  zone.append(hint);
  photoForm.addEventListener("dragover",event=>{
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    zone.classList.toggle("dragging",!picker.disabled);
  });
  photoForm.addEventListener("dragleave",event=>{
    if (!photoForm.contains(event.relatedTarget)) zone.classList.remove("dragging");
  });
  photoForm.addEventListener("drop",event=>{
    zone.classList.remove("dragging");
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    stagePhotos(Array.from(event.dataTransfer.files));
  });
  function lockSelection(disabled) {
    for (const input of details.querySelectorAll("input")) input.readOnly = disabled;
    for (const button of details.querySelectorAll("button")) {
      button.hidden = confirmationPending;
      button.disabled = disabled;
    }
  }
  const unlock = () => {
    active = undefined;
    picker.disabled = confirmationPending;
    submit.disabled = false;
    submit.textContent = confirmationPending ? "重试同一批照片" : reviewScope ? "确认范围并上传" : submitLabel;
    lockSelection(confirmationPending);
    progress.hidden = true;
    progress.removeAttribute("value");
    uploadStatus.textContent = "";
  };
  const uncertain = "暂时无法确认这批照片是否已保存。照片和说明仍在这里，再次上传同一批不会重复添加。";
  const failed = (message, pending = confirmationPending, offerReview = pending) => {
    confirmationPending = pending;
    unlock();
    picker.closest("label").hidden = pending;
    formatHelp.hidden = pending;
    if (emptyAlbumHint) emptyAlbumHint.hidden = pending;
    if (albumCountLabel) albumCountLabel.textContent = pending ? "上次打开时已保存" : "相册已保存";
    fileStatus.textContent = (pending ? "等待确认 · " : "已选 ") + currentFiles.length + " 张照片";
    review.hidden = !offerReview;
    uploadError.textContent = message;
    uploadError.hidden = false;
    uploadError.focus();
  };
  photoForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (active || !currentFiles.length) return;
    const payload = new FormData(photoForm);
    payload.delete("photo");
    payload.delete("caption");
    active = true;
    picker.disabled = true;
    submit.disabled = true;
    lockSelection(true);
    uploadError.hidden = true;
    for (const [index,entry] of currentFiles.entries()) {
      const {file,caption} = entry;
      if (canConvertHeic && isHeic(file)) {
        try {
          if (!entry.converted) {
            uploadStatus.textContent = "正在本机转换第 " + (index+1) + " 张照片。";
            entry.converted = await localJpeg(file);
          }
        } catch {
          failed("第 " + (index+1) + " 张 HEIC 照片无法在当前浏览器转换。请先另存为 JPG 或 PNG，或移除这张后再试。本批尚未上传。",false);
          return;
        }
        payload.append("photo",entry.converted,file.name.replace(/\.[^.]+$/,"")+".jpg");
      } else {
        payload.append("photo",file);
      }
      payload.append("caption."+index,caption);
    }
    const request = new XMLHttpRequest();
    progress.hidden = false;
    uploadStatus.textContent = "正在上传照片。";
    request.open("POST",photoForm.action);
    request.setRequestHeader("Accept","application/json");
    request.responseType = "json";
    request.timeout = 150000;
    request.upload.addEventListener("progress", e => {
      if (e.lengthComputable) progress.value = Math.floor(e.loaded/e.total*100);
    });
    request.upload.addEventListener("load", () => {
      progress.removeAttribute("value");
      uploadStatus.textContent = "照片已传输，正在检查和保存。";
    });
    request.addEventListener("load", () => {
      const path = request.response?.location;
      if ([200,201].includes(request.status) && typeof path==="string" && /^\/spaces\/[A-Za-z\d_-]{16}\/edit\?section=photos&done=(?:photo|photoReceived)&added=[1-6]$/.test(path)) {
        location.assign(path);
      } else if (request.status===409 && typeof request.response?.audience==="string" &&
          /^\d{13}\.(private|public|restricted)\.[A-Za-z\d_-]{16}\.[a-f\d]{64}$/.test(request.response?.ticket||"")) {
        reviewScope = true;
        photoForm.elements.upload_ticket.value = request.response.ticket;
        audience.textContent = request.response.audience;
        failed(request.response.error+" "+request.response.audience+" 已选照片和说明仍在此页。",false,true);
      } else if (request.status===404 || request.status===403) {
        failed(request.response?.error || "现在不能管理此相册。如需确认上一次上传，请重新打开相册或请负责人核对。",confirmationPending,true);
      } else {
        const message = request.response?.error || (request.status===413?"所选照片超过上传大小限制，请分批上传。":"");
        const pending = !message || (confirmationPending && request.status!==400 && request.status!==413);
        failed(message || uncertain,pending,pending || request.status===409);
      }
    });
    request.addEventListener("error",()=>failed(uncertain,true));
    request.addEventListener("timeout",()=>failed(uncertain,true));
    request.send(payload);
  });
  window.addEventListener("pageshow", e => { if (e.persisted) unlock(); });
}

const invite = document.querySelector("#invite-address, [data-focus]");
if (invite) {
  invite.focus({ preventScroll: true });
  invite.scrollIntoView({ block: "center" });
}

const lightForm = document.querySelector("[data-light-form]");
if (lightForm && typeof XMLHttpRequest === "function") {
  const panel = lightForm.closest("#light");
  const button = lightForm.querySelector("button");
  const status = lightForm.querySelector("[data-light-status]");
  const error = lightForm.querySelector("[data-light-error]");
  const reopen = lightForm.querySelector("[data-light-reopen]");
  const title = panel.querySelector("[data-light-title]");
  let active = false;
  reopen.addEventListener("click",event=>{
    if (location.search!=="?check=light") return;
    event.preventDefault();
    location.reload();
  });
  lightForm.addEventListener("submit",event=>{
    event.preventDefault();
    if (active) return;
    active = true;
    button.setAttribute("aria-disabled","true");
    button.textContent = "等待确认…";
    error.hidden = reopen.hidden = true;
    status.textContent = "正在点灯。";
    const request = new XMLHttpRequest();
    function failed() {
      active = false;
      status.textContent = "";
      const unavailable = [403,404].includes(request.status);
      const stale = request.status===409;
      if (!unavailable&&!stale) button.removeAttribute("aria-disabled");
      button.disabled = unavailable || stale;
      button.textContent = "再试一次";
      reopen.hidden = !button.disabled;
      error.textContent = request.response?.error || (unavailable ?
        "当前无法访问。请重新打开纪念页，或找亲友索取新的邀请。" :
        "还没收到点灯确认。可以再试一次，同一浏览器今天只记一盏灯。");
      error.hidden = false;
      if (lightForm.contains(document.activeElement) || document.activeElement===document.body) error.focus();
    }
    request.open("POST",lightForm.action);
    request.responseType = "json";
    request.setRequestHeader("Accept","application/json");
    request.timeout = 12000;
    request.addEventListener("load",()=>{
      if (request.status!==200 || request.response?.lit!==true) { failed(); return; }
      const moveFocus = lightForm.contains(document.activeElement) || document.activeElement===document.body;
      panel.classList.add("lit");
      title.textContent = "今天的灯已经亮了";
      panel.querySelector("[data-light-description]").textContent = "愿这盏灯陪你安静地待一会儿。";
      panel.querySelector("[data-light-confirmed]").hidden = false;
      button.hidden = true;
      status.textContent = moveFocus ? "" : "今天的灯已经亮了。";
      if (moveFocus) title.focus({preventScroll:true});
    });
    request.addEventListener("error",failed);
    request.addEventListener("timeout",failed);
    request.send(new URLSearchParams(new FormData(lightForm)));
  });
}

const memoryForm = document.querySelector("[data-memory-form]");
try {
  for (let i=sessionStorage.length-1;i>=0;i--) {
    const key = sessionStorage.key(i);
    if (!key?.startsWith(tabDraftPrefix)) continue;
    let expiry;
    try { expiry = JSON.parse(sessionStorage.getItem(key))?.expires; } catch { /* Discard an unreadable draft. */ }
    if (!Number.isSafeInteger(expiry) || expiry<=Date.now()) sessionStorage.removeItem(key);
  }
} catch { /* Local storage is optional. */ }
if (memoryForm && typeof XMLHttpRequest === "function") {
  const body = memoryForm.elements.memory;
  const author = memoryForm.elements.author;
  const action = memoryForm.querySelector("button[type=submit]");
  const error = memoryForm.querySelector("[data-memory-error]");
  const status = memoryForm.querySelector("[data-memory-status]");
  const tabDraft = memoryForm.querySelector("[data-local-draft]");
  const tabSwitch = tabDraft?.querySelector("input");
  const tabFeedback = tabDraft?.querySelector("[data-local-draft-status]");
  const submission = memoryForm.elements.submission;
  const scope = memoryForm.elements.memory_scope;
  const audience = document.querySelector("[data-memory-audience]");
  const lengthFields = [
    {input:body,hint:document.querySelector("#memory-body-length"),label:"回忆正文"},
    {input:author,hint:document.querySelector("#memory-author-length"),label:"署名"},
  ];
  let tabKey, expires = 0, expireTimer;
  const beforeExit = event => { event.preventDefault(); event.returnValue = true; };
  document.addEventListener("memora-browser-cleared",()=>window.removeEventListener("beforeunload",beforeExit));
  let active = false;
  if (tabDraft) {
    try {
      const key = tabDraftPrefix+tabDraft.dataset.localDraft;
      const saved = JSON.parse(sessionStorage.getItem(key));
      if (!saved || (typeof saved.body==="string" && typeof saved.author==="string" && saved.body.length+saved.author.length<=90000 && /^[A-Za-z\d_-]{32}$/.test(saved.submission))) {
        tabKey = key;
        tabDraft.hidden = false;
        tabSwitch.checked = Boolean(saved);
        if (saved) {
          expires = saved.expires;
          if (!body.value && !author.value) {
            body.value = saved.body;
            author.value = saved.author;
            submission.value = saved.submission;
            if (saved.scope!==scope.value) {
              action.textContent = "核对范围后提交";
              error.textContent = "已找回暂存文字，请重新核对可见范围。 "+audience.textContent;
              error.hidden = false;
            }
            tabFeedback.textContent = "已找回此标签页暂存的文字。请核对后再提交。";
          }
          scheduleExpiry();
        }
      }
    } catch { /* Leave the optional control hidden if session storage is unavailable. */ }
  }
  function clearTabDraft() {
    if (!tabKey) return;
    clearTimeout(expireTimer);
    try { sessionStorage.removeItem(tabKey); expires = 0; }
    catch { tabFeedback.textContent = "无法清除暂存。请关闭此标签页，或清除此站点的浏览器数据。"; }
  }
  function expireTabDraft() {
    if (!expires || expires>Date.now()) return;
    tabSwitch.checked = false;
    tabFeedback.textContent = "这份暂存已到期。当前文字仍在，可重新开启暂存。";
    clearTabDraft();
    guard();
  }
  function scheduleExpiry() {
    clearTimeout(expireTimer);
    expireTimer = setTimeout(expireTabDraft,Math.max(0,expires-Date.now())+5);
  }
  function saveTabDraft() {
    if (!tabKey || !tabSwitch.checked) return;
    if (!body.value.trim() && !author.value.trim()) { clearTabDraft(); return; }
    if (expires && expires<=Date.now()) {
      expireTabDraft();
      return;
    }
    expires ||= Date.now()+2*60*60*1000;
    try {
      if (body.value.length+author.value.length>90000) throw new Error("Draft exceeds the temporary storage limit.");
      sessionStorage.setItem(tabKey,JSON.stringify({body:body.value,author:author.value,submission:submission.value,scope:scope.value,expires}));
      scheduleExpiry();
      if (tabFeedback.textContent!=="已暂存在此标签页。") tabFeedback.textContent = "已暂存在此标签页。";
    } catch {
      clearTabDraft();
      tabSwitch.checked = false;
      tabFeedback.textContent = "此浏览器未能暂存。离开前可先自行复制。";
    }
  }
  tabSwitch?.addEventListener("change",()=>{
    if (tabSwitch.checked) {
      saveTabDraft();
      if (!body.value.trim() && !author.value.trim()) tabFeedback.textContent = "开始输入后才会暂存。";
    } else {
      tabFeedback.textContent = "已关闭暂存，当前输入仍在。";
      clearTabDraft();
    }
    guard();
  });
  function guard() {
    if ((body.value.trim() || author.value.trim()) && !tabSwitch?.checked) window.addEventListener("beforeunload",beforeExit);
    else window.removeEventListener("beforeunload",beforeExit);
  }
  function settle() {
    action.disabled = false;
    if (tabSwitch) tabSwitch.disabled = false;
    author.readOnly = false;
    body.readOnly = false;
    status.textContent = "";
    active = false;
  }
  function updateLengths() {
    let first;
    for (const {input,hint,label} of lengthFields) {
      const max = Number(hint.dataset.limit), used = [...input.value.trim().replace(/\r\n/g,"\n")].length;
      const excess = used-max;
      hint.textContent = excess>0?"超出 "+excess+" 字 · 最多 "+max+" 字":"还可写 "+(max-used)+" 字 · 最多 "+max+" 字";
      if (excess>0) {
        input.setAttribute("aria-invalid","true");
        first ||= {input,message:label+"超出 "+excess+" 字。请删减后再提交，原文仍在。"};
      } else input.removeAttribute("aria-invalid");
    }
    if (!first && error.dataset.lengthError) {
      error.hidden = true;
      delete error.dataset.lengthError;
    }
    return first;
  }
  memoryForm.addEventListener("input",event=>{ if (event.target===body || event.target===author) { updateLengths(); saveTabDraft(); guard(); } });
  updateLengths();
  guard();
  const uncertain = "没有确认这段回忆是否已交给家人。文字仍在这里，可以再次提交；同一次提交不会重复保存。";
  const fail = message => {
    settle();
    error.textContent = message;
    error.hidden = false;
    error.focus();
  };
  memoryForm.addEventListener("submit",event=>{
    event.preventDefault();
    if (active) return;
    const tooLong = updateLengths();
    if (tooLong) {
      error.dataset.lengthError = "true";
      error.textContent = tooLong.message;
      error.hidden = false;
      tooLong.input.focus();
      return;
    }
    active = true;
    const payload = new URLSearchParams(new FormData(memoryForm));
    action.disabled = true;
    if (tabSwitch) tabSwitch.disabled = true;
    author.readOnly = true;
    body.readOnly = true;
    error.hidden = true;
    status.textContent = "正在提交回忆。";
    const request = new XMLHttpRequest();
    request.open("POST",memoryForm.action);
    request.setRequestHeader("Accept","application/json");
    request.responseType = "json";
    request.timeout = 15000;
    request.addEventListener("load",()=>{
      const next = request.response?.location;
      const path = new URL(memoryForm.action).pathname.replace(/\/memory$/,"");
      if (request.status===200 && ["memory","accepted","memoryReceived"].some(value=>next===path+"?done="+value+"#my-memories")) {
        window.removeEventListener("beforeunload",beforeExit);
        clearTabDraft();
        body.value = "";
        author.value = "";
        location.assign(next);
      } else if (request.status===409 && /^[a-f\d]{64}$/.test(request.response?.proof||"") && typeof request.response?.audience==="string" &&
          typeof request.response?.submit==="string") {
        scope.value = request.response.proof;
        audience.textContent = request.response.audience;
        action.textContent = request.response.submit;
        fail(request.response.error+" "+request.response.audience);
      } else if (request.status===404 && !request.response?.error) {
        fail("现在无法打开纪念空间。这次未确认提交，请先复制文字，再打开亲友发来的邀请。");
      } else {
        fail(request.response?.error || uncertain);
      }
    });
    request.addEventListener("error",()=>fail(uncertain));
    request.addEventListener("timeout",()=>fail(uncertain));
    request.send(payload);
  });
  window.addEventListener("pageshow",event=>{ if (event.persisted) { settle(); updateLengths(); expireTabDraft(); guard(); } });
}

const reportForm = document.querySelector("[data-report-form]");
if (reportForm && typeof XMLHttpRequest==="function") {
  const reason = reportForm.elements.reason;
  const submit = reportForm.querySelector("button[type=submit]");
  const error = reportForm.querySelector("[data-report-error]");
  const status = reportForm.querySelector("[data-report-status]");
  const lock = value => { submit.disabled = value; reason.readOnly = value; };
  reportForm.addEventListener("submit",event=>{
    event.preventDefault();
    if (submit.disabled) return;
    const payload = new URLSearchParams(new FormData(reportForm));
    lock(true);
    error.hidden = true;
    status.textContent = "正在提交反馈。";
    const request = new XMLHttpRequest();
    const failed = () => {
      lock(false);
      status.textContent = "";
      error.textContent = request.response?.error || (request.status===404?"已无法访问这个空间。请先复制反馈文字，再到「隐私与使用」联系念归。":"暂时无法确认反馈是否已保存。文字仍在，原样重试不会重复提交。");
      error.hidden = false;
      error.focus();
    };
    request.open("POST",reportForm.action);
    request.setRequestHeader("Accept","application/json");
    request.responseType = "json";
    request.timeout = 15000;
    request.addEventListener("load",()=>{
      const endpoint = new URL(reportForm.action), photo = reportForm.hasAttribute("data-photo-feedback");
      const trail = photo && endpoint.searchParams.get("from")==="album"?"&from=album":"";
      const success = (photo?endpoint.pathname:endpoint.pathname.replace(/\/report$/,""))+"?done=report"+trail+"#report";
      if (request.status===200 && request.response?.location===success) {
        reason.value = "";
        location.assign(success);
      } else failed();
    });
    request.addEventListener("error",failed);
    request.addEventListener("timeout",failed);
    request.send(payload);
  });
  window.addEventListener("pageshow",event=>{ if (event.persisted) {lock(false); status.textContent = "";} });
}

const notice = document.querySelector(".notice:not([hidden]), [data-notice-focus]");
if (notice && !invite) {
  const section = location.hash && document.getElementById(location.hash.slice(1));
  if (section && !section.contains(notice)) section.prepend(notice);
  notice.focus();
}

const chapterNav = document.querySelector(".folio-index");
if (chapterNav) {
  const chapters = [...chapterNav.querySelectorAll("a")];
  const sections = chapters.map(link=>document.getElementById(link.hash.slice(1)));
  const folio = chapterNav.closest(".folio");
  const stacked = matchMedia("(max-width: 48rem)");
  let navHeight = 0;
  let queued = false;
  function showCurrentChapter(current) {
    for (const [index,link] of chapters.entries()) {
      if (index===current) link.setAttribute("aria-current","location");
      else link.removeAttribute("aria-current");
    }
  }
  function measure() {
    navHeight = Math.ceil(chapterNav.getBoundingClientRect().height);
    folio.style.setProperty("--folio-nav-height",navHeight+"px");
  }
  function followScroll() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(()=>{
      queued = false;
      const line = stacked.matches ? navHeight+28 : 80;
      let current = 0;
      for (const [index,section] of sections.entries()) {
        if (section.getBoundingClientRect().top<=line) current = index;
      }
      showCurrentChapter(current);
    });
  }
  function updateLayout() { measure(); followScroll(); }
  function followHash() {
    const target = document.getElementById(location.hash.slice(1));
    const section = target?.closest(".memorial-section");
    const index = sections.indexOf(section);
    if (index>=0) showCurrentChapter(index);
    followScroll();
  }
  measure();
  window.addEventListener("hashchange",followHash);
  window.addEventListener("scroll",followScroll,{passive:true});
  window.addEventListener("resize",updateLayout);
  window.addEventListener("pageshow",followScroll);
  if (window.ResizeObserver) new ResizeObserver(updateLayout).observe(chapterNav);
  followHash();
}

const albumTurns = document.querySelector("[data-album-turns]");
const albumImage = document.querySelector("[data-album-image]");
if (albumImage) {
  const recovery = document.querySelector("[data-album-recovery]");
  const status = recovery.querySelector("[data-album-status]");
  const retry = recovery.querySelector("[data-album-retry]");
  const original = albumImage.src;
  const preview = albumImage.dataset.albumPreview;
  let mode = "original";
  let moveFocus = false;
  let deadline;
  function unavailable() {
    clearTimeout(deadline);
    recovery.hidden = false;
    if (mode==="original" && preview) {
      mode = "preview";
      retry.disabled = true;
      status.textContent = "大图暂时无法加载，正在尝试显示预览。";
      albumImage.src = preview;
      deadline = setTimeout(unavailable,15000);
      return;
    }
    albumImage.hidden = true;
    retry.disabled = false;
    status.textContent = "照片暂时无法显示。可以重试，或返回相册。";
  }
  albumImage.addEventListener("error",unavailable);
  albumImage.addEventListener("load",()=>{
    clearTimeout(deadline);
    albumImage.hidden = false;
    retry.disabled = false;
    if (mode==="preview") {
      status.textContent = "当前显示的是预览，可重新加载大图。";
    } else if (!recovery.hidden) {
      const restoreFocus = moveFocus && [retry,document.body].includes(document.activeElement);
      status.textContent = "大图已加载。";
      retry.hidden = true;
      status.tabIndex = -1;
      if (restoreFocus) status.focus({preventScroll:true});
    }
  });
  retry.addEventListener("click",()=>{
    mode = "original";
    moveFocus = document.activeElement===retry;
    retry.disabled = true;
    status.textContent = "正在重新加载大图。";
    albumImage.src = original;
    deadline = setTimeout(unavailable,15000);
  });
  if (albumImage.complete && !albumImage.naturalWidth) unavailable();
  else if (!albumImage.complete) deadline = setTimeout(unavailable,15000);
}
function bindAlbumSwipe(surface,hint,turn,signal) {
  if (!surface||!hint||!window.PointerEvent||!CSS.supports("touch-action","pan-y pinch-zoom")) return;
  const pointers=new Set(), options={passive:true,signal};
  let gesture;
  const zoomed=()=> (window.visualViewport?.scale||1)>1.03;
  const reset=()=>{pointers.clear();gesture=null;};
  document.addEventListener("pointerdown",event=>{
    if (event.pointerType!=="touch") return;
    pointers.add(event.pointerId);
    if (pointers.size!==1) {gesture=null;return;}
    if (!surface.contains(event.target)||zoomed()||event.clientX<24||event.clientX>innerWidth-24) return;
    gesture={id:event.pointerId,x:event.clientX,y:event.clientY,time:performance.now()};
  },options);
  document.addEventListener("pointermove",event=>{
    if (!gesture||event.pointerId!==gesture.id) return;
    const x=Math.abs(event.clientX-gesture.x), y=Math.abs(event.clientY-gesture.y);
    if (zoomed()||(y>22&&y>x)) gesture=null;
  },options);
  document.addEventListener("pointerup",event=>{
    pointers.delete(event.pointerId);
    if (!gesture||event.pointerId!==gesture.id) return;
    const start=gesture;
    gesture=null;
    const x=event.clientX-start.x, y=event.clientY-start.y;
    if (zoomed()||performance.now()-start.time>750||Math.abs(x)<Math.max(48,2*Math.abs(y))) return;
    turn(x<0?"next":"previous");
  },options);
  document.addEventListener("pointercancel",event=>{
    pointers.delete(event.pointerId);
    if (gesture?.id===event.pointerId) gesture=null;
  },options);
  window.addEventListener("pagehide",reset,options);
  document.addEventListener("visibilitychange",reset,options);
  signal?.addEventListener("abort",()=>{delete surface.dataset.swipeReady;hint.hidden=true;},{once:true});
  surface.dataset.swipeReady="true";
  hint.hidden=false;
}

if (albumTurns) {
  const neighbor = direction => albumTurns.querySelector("[data-album-"+direction+"]");
  document.addEventListener("keydown",event=>{
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.target?.closest?.("a, button, input, textarea, select, [contenteditable]")) return;
    const link = event.key==="ArrowLeft" ? neighbor("previous") : event.key==="ArrowRight" ? neighbor("next") : null;
    if (link) { event.preventDefault(); location.assign(link.href); }
  });
  albumTurns.dataset.keyboardReady = "true";
  const surface = document.querySelector("[data-album-swipe]");
  const hint = document.querySelector("[data-album-hint]");
  bindAlbumSwipe(surface,hint,direction=>{
    const link=neighbor(direction);
    if (link) location.assign(link.href);
  });
}
