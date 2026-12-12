const api=document.body.dataset.clearApi;
if (api && window.parent!==window && typeof BroadcastChannel==="function") {
  function notify(event) {
    if (event.source!==window.parent||event.origin!==api||event.data!=="memora:device-cleared") return;
    window.removeEventListener("message",notify);
    try {
      const channel=new BroadcastChannel("memora-browser-access");
      channel.postMessage("cleared");
      channel.close();
    } catch { /* The server-side access checks remain in force. */ }
  }
  window.addEventListener("message",notify);
  window.parent.postMessage("memora:clear-relay-ready",api);
}
