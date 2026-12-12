for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    const source = document.getElementById(button.dataset.copy);
    const status = document.querySelector("[data-copy-status]");
    try {
      await navigator.clipboard.writeText(source.value);
      status.textContent = button.dataset.copied || "链接已复制";
    } catch {
      source.focus();
      source.select();
      status.textContent = "文字已选中，请手动复制";
    }
  });
}

for (const button of document.querySelectorAll("[data-share]")) {
  if (typeof navigator.share !== "function") continue;
  button.hidden = false;
  button.addEventListener("click", async () => {
    const address = document.getElementById(button.dataset.share);
    const status = button.parentElement.querySelector("[data-copy-status]");
    try { await navigator.share({title:"念归 · 亲友邀请",url:address.value}); }
    catch (err) {
      if (err.name==="AbortError") return;
      address.focus();
      address.select();
      status.textContent = "未能打开分享菜单，请复制链接。";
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
  draft.addEventListener("submit",finish);
  draft.querySelector("[data-discard-draft]")?.addEventListener("click",finish);
  update();
}

const invite = document.querySelector("#invite-address, [data-focus]");
if (invite) {
  invite.focus({ preventScroll: true });
  invite.scrollIntoView({ block: "center" });
}

const notice = document.querySelector(".notice, [data-notice-focus]");
if (notice && !invite) {
  const section = location.hash && document.getElementById(location.hash.slice(1));
  if (section && !section.contains(notice)) section.prepend(notice);
  notice.focus();
}

const chapters = document.querySelectorAll(".folio-index a");
if (chapters.length) {
  function showCurrentChapter() {
    const hash = location.hash;
    const current = ["#album", "#story", "#remember"].includes(hash) ? hash : (hash ? "#remember" : "#story");
    for (const link of chapters) {
      if (link.hash===current) link.setAttribute("aria-current","location");
      else link.removeAttribute("aria-current");
    }
  }
  window.addEventListener("hashchange",showCurrentChapter);
  showCurrentChapter();
}
