// Remembers the installed app's window size and position, and puts the window back there when the app opens.
// Only in an app window (standalone, window controls overlay or minimal UI): a browser tab cannot be resized.
import { WINDOW_BOUNDS_KEY, WINDOW_MIN_SIZE } from "../constants.js";

const APP_DISPLAY_MODES = ["standalone", "window-controls-overlay", "minimal-ui"];
const RESTORED_FLAG = "ohseaarr-window-restored";   // sessionStorage: restore once per window, not on every reload
const POLL_MS = 1000;                               // there is no "move" event, so position is checked on a timer

/**
 * The bounds to restore, or null when the saved value is unusable. Size is kept between the minimum and the
 * available screen; position is moved so the window's top-left stays within the screen's available area. With more
 * than one screen the position is left as saved, since it may be on another screen, and the browser keeps it visible.
 * @param {unknown} saved  {x, y, width, height} as stored
 * @param {{availLeft?: number, availTop?: number, availWidth: number, availHeight: number, isExtended?: boolean}} screen
 */
export function restorableBounds(saved, screen) {
  if (!saved || typeof saved !== "object") return null;
  const { x, y, width, height } = /** @type {Record<string, unknown>} */ (saved);
  if (![x, y, width, height].every(n => typeof n === "number" && Number.isFinite(n))) return null;
  const left = screen.availLeft || 0, top = screen.availTop || 0;
  const clamp = (n, lo, hi) => Math.round(Math.min(Math.max(n, lo), Math.max(lo, hi)));
  const w = clamp(width, WINDOW_MIN_SIZE.width, screen.availWidth);
  const h = clamp(height, WINDOW_MIN_SIZE.height, screen.availHeight);
  if (screen.isExtended) return { width: Math.round(Math.max(width, WINDOW_MIN_SIZE.width)), height: Math.round(Math.max(height, WINDOW_MIN_SIZE.height)), x: Math.round(x), y: Math.round(y) };
  return {
    width: w, height: h,
    x: clamp(x, left, left + screen.availWidth - w),
    y: clamp(y, top, top + screen.availHeight - h)
  };
}

const isAppWindow = () => APP_DISPLAY_MODES.some(m => matchMedia(`(display-mode: ${m})`).matches);
const currentBounds = () => ({ x: screenX, y: screenY, width: outerWidth, height: outerHeight });
const sameBounds = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

function readSaved() {
  try { return JSON.parse(localStorage.getItem(WINDOW_BOUNDS_KEY) || "null"); } catch { return null; }
}

export function initWindowBounds() {
  if (!isAppWindow() || typeof window.resizeTo !== "function") return;
  try {
    if (!sessionStorage.getItem(RESTORED_FLAG)) {
      sessionStorage.setItem(RESTORED_FLAG, "1");
      const bounds = restorableBounds(readSaved(), screen);
      if (bounds) { resizeTo(bounds.width, bounds.height); moveTo(bounds.x, bounds.y); }
    }
  } catch (e) { console.warn("Could not restore the window size", e); }

  let last = currentBounds();
  const save = () => {
    const now = currentBounds();
    if (sameBounds(now, last) || now.width <= 0 || now.height <= 0) return;
    last = now;
    try { localStorage.setItem(WINDOW_BOUNDS_KEY, JSON.stringify(now)); } catch { /* storage full or blocked */ }
  };
  let resizeTimer = 0;
  addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(save, 250); });
  setInterval(() => { if (document.visibilityState === "visible") save(); }, POLL_MS);
  addEventListener("pagehide", save);
}
