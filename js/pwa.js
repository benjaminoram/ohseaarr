/* Install prompt, service worker and the "opened from a file" notice.
   A classic script (not a module) on purpose: it must still run when the module scripts cannot load, e.g. from file://. */
(() => {
  const el = id => document.getElementById(id), note = el("pwaNote"), installButton = el("install");
  if (location.protocol === "file:") {
    note.textContent = "Opened from a file. The app's scripts, installing and offline use all need the folder served from http://localhost or over https (see README).";
    note.hidden = false;
  } else if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(e => console.warn("Service worker not registered", e));
    // The service worker adds the headers that make the page cross-origin isolated (multi-threaded models), but only
    // pages it controls get them. Reload once when it takes over, unless files are already loaded (see app.js).
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      const canReload = typeof window.ohseaarrCanReload === "function" ? window.ohseaarrCanReload() : true;
      if (window.crossOriginIsolated || !canReload || sessionStorage.getItem("ohseaarr-isolation-reload")) return;
      sessionStorage.setItem("ohseaarr-isolation-reload", "1");
      location.reload();
    });
  }
  // iPhone and iPad Safari have no install prompt, so say how to add the app to the Home Screen.
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  if (location.protocol !== "file:" && isIos && !standalone) {
    note.textContent = "To install on this device, tap the Share button, then Add to Home Screen.";
    note.hidden = false;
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
