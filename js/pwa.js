/* Install prompt, service worker and the "opened from a file" notice.
   A classic script (not a module) on purpose: it must still run when the module scripts cannot load, e.g. from file://. */
(() => {
  const el = id => document.getElementById(id), note = el("pwaNote"), installButton = el("install");
  if (location.protocol === "file:") {
    note.textContent = "Opened from a file. The app's scripts, installing and offline use all need the folder served from http://localhost or over https (see README).";
    note.hidden = false;
  } else if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(e => console.warn("Service worker not registered", e));
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  let installEvent = null;
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvent = e; installButton.hidden = false; });
  installButton.addEventListener("click", async () => {
    if (!installEvent) return;
    installEvent.prompt();
    try { await installEvent.userChoice; } catch { /* dismissed */ }
    installEvent = null; installButton.hidden = true;
  });
  addEventListener("appinstalled", () => { installButton.hidden = true; });
})();
