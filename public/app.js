for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    const source = document.getElementById(button.dataset.copy);
    const status = document.querySelector("[data-copy-status]");
    try {
      await navigator.clipboard.writeText(source.value);
      status.textContent = "链接已复制";
    } catch {
      source.focus();
      source.select();
      status.textContent = "链接已选中，请手动复制";
    }
  });
}

const invite = document.getElementById("invite-address");
if (invite) {
  invite.focus({ preventScroll: true });
  invite.scrollIntoView({ block: "center" });
}

const notice = document.querySelector(".notice");
if (notice && !invite) {
  const section = location.hash && document.getElementById(location.hash.slice(1));
  if (section && !section.contains(notice)) section.prepend(notice);
  notice.focus();
}
