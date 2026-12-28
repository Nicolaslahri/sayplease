// Carries the page's passkey questions to the extension. The address is added by the browser there, never taken from the page.
window.addEventListener("message", (e) => {
  const m = e.data; if (e.source !== window || !m || m.sayplease !== "ask" || !["pk_get", "pk_make", "pk_state"].includes(m.do)) return;
  const back = (r) => window.postMessage({ sayplease: "back", id: m.id, ...r }, location.origin);
  try { chrome.runtime.sendMessage({ ...m, title: document.title }, (r) => back(chrome.runtime.lastError || !r ? { none: true } : r)); } catch { back({ none: true }); }
});
