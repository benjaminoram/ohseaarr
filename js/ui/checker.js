// The "check uncertain lines" panel: a virtualised list, a magnified view of the page, and an editor for the text.
import { h, hMarkup } from "../dom.js";
import { CHECKER_ROW_HEIGHT, CHECKER_CONTEXT_OPTIONS } from "../constants.js";
import { checkerPrefs, saveSettings } from "../settings.js";
import { cardOf, syncCard } from "./cards.js";

const panels = new Set();            // every open panel, so preference changes reach all of them
const panelOfFile = new WeakMap();   // file record -> its panel

const checkerRows = panel => panel.f.reviews.filter(review => panel.filter === "all" || review.needsCheck);

/** Remove a file's panel (before it is processed again). */
export function clearChecker(f) {
  const previous = panelOfFile.get(f);
  if (previous) { panels.delete(previous); previous.bitmaps.forEach(b => b.close && b.close()); panelOfFile.delete(f); }
  cardOf(f).checkerHost.textContent = "";
}
export function buildChecker(f) {
  clearChecker(f);
  const host = cardOf(f).checkerHost;
  if (!f.reviews.length) return;
  f.reviews.sort((a, b) => a.page - b.page || a.line.bbox.y0 - b.line.bbox.y0);
  const panel = { f, filter: f.reviews.some(review => review.needsCheck) ? "todo" : "all", sel: null, rows: [], bitmaps: new Map(), token: 0, view: null, ui: {} };
  panelOfFile.set(f, panel); panels.add(panel);

  const root = h("details", "chk"); root.open = true;
  root.innerHTML = `<summary class="disc chkh"><span class="ttl">Check uncertain lines</span><span class="badge"></span></summary>
    <details><summary class="disc">About checking</summary><div class="ctxbody">
      <p>Lines on the left are the ones the readers disagreed on, or that were re-read and are worth a second look. Pick one, compare the image with the text, correct it if needed, then Accept. Accepted lines leave the "Needs checking" list.</p>
      <p>Context controls how much of the page you see around the line, and optionally the text of the neighbouring lines. Hover the image for a magnifying loupe and use the mouse wheel to change its zoom; on a touchscreen, tap the image and drag.</p>
      <p>Keys: Up and Down move through the list, Enter accepts the line and moves on. After editing, use Rebuild PDF with my edits at the top of this card.</p>
    </div></details>
    <div class="ckbar"></div>
    <div class="ckgrid"><div class="list" tabindex="0" aria-label="Lines to check"><div class="spacer"></div></div>
      <div><div class="empty" hidden></div><div class="detail" hidden>
        <div class="dmeta"><span class="where"></span><span class="tag"></span></div>
        <div class="ctxwrap"><canvas></canvas></div>
        <div class="hintline"><span class="mouse-only">Hover the image to magnify. Mouse wheel changes the zoom<span class="zl"></span></span><span class="touch-only">Tap the image to magnify, then drag to move the loupe. Tap it again to close.</span></div>
        <div class="ctxtext above"></div>
        <input class="big" type="text" aria-label="Text of this line" spellcheck="false" autocapitalize="off" autocorrect="off" enterkeyhint="next">
        <div class="ctxtext below"></div>
        <div class="chips"></div>
        <div class="acts"><button class="btn pri acc" type="button">Accept and next</button><button class="btn skip" type="button">Skip</button><span class="kbd">Enter accepts</span></div>
      </div></div></div>`;
  host.append(root);
  const q = s => root.querySelector(s), ui = panel.ui;
  Object.assign(ui, { root, badge: q(".badge"), bar: q(".ckbar"), list: q(".list"), spacer: q(".spacer"), empty: q(".empty"), detail: q(".detail"), where: q(".where"), tag: q(".tag"), wrap: q(".ctxwrap"), cv: q(".ctxwrap canvas"), zl: q(".zl"), above: q(".above"), below: q(".below"), input: q(".big"), chips: q(".chips") });

  // toolbar: filter, context amount, neighbouring text
  const fl = h("span", "seg"); ui.fbtns = {};
  for (const k of ["todo", "all"]) { const b = h("button", "", ""); b.type = "button"; b.dataset.k = k; ui.fbtns[k] = b; b.addEventListener("click", () => { panel.filter = k; panel.sel = null; refreshPanel(panel, true); }); fl.append(b); }
  const cs = h("span", "seg"); ui.cbtns = {};
  for (const [k, lab] of CHECKER_CONTEXT_OPTIONS) { const b = h("button", "", lab); b.type = "button"; b.addEventListener("click", () => setContext(k)); ui.cbtns[k] = b; cs.append(b); }
  const lc = h("span", "lbl", "Context"); const tl = hMarkup("label", "", `<input type="checkbox"> Text of surrounding lines`);
  ui.tcb = tl.querySelector("input"); ui.tcb.checked = checkerPrefs.showNeighbourText;
  ui.tcb.addEventListener("change", () => { checkerPrefs.showNeighbourText = ui.tcb.checked; saveSettings(); panels.forEach(p => { p.ui.tcb.checked = checkerPrefs.showNeighbourText; renderDetail(p); }); });
  const fw = h("span", ""); fw.append(fl);
  const cw = h("span", ""); cw.append(lc, cs);
  ui.bar.append(fw, cw, tl);

  // list scrolling and keys
  let raf = 0;
  ui.list.addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; renderList(panel); }); });
  ui.list.addEventListener("keydown", e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const i = panel.rows.indexOf(panel.sel) + (e.key === "ArrowDown" ? 1 : -1); if (panel.rows[i]) select(panel, panel.rows[i]); }
    else if (e.key === "Enter") { e.preventDefault(); accept(panel); }
  });
  // detail
  ui.input.addEventListener("input", () => applyText(panel, ui.input.value));
  ui.input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); accept(panel); } else if (e.key === "Escape") ui.list.focus(); });
  q(".acc").addEventListener("click", () => accept(panel));
  q(".skip").addEventListener("click", () => skip(panel));
  attachLoupe(panel);
  refreshPanel(panel, true);
}
function setContext(k) { checkerPrefs.context = k; saveSettings(); panels.forEach(p => { markContextButtons(p); renderDetail(p); }); }
function markContextButtons(panel) { for (const k in panel.ui.cbtns) panel.ui.cbtns[k].classList.toggle("s", k === checkerPrefs.context); }
function refreshPanel(panel, pickFirst) {
  const ui = panel.ui;
  updateBadge(panel);
  for (const k in ui.fbtns) ui.fbtns[k].classList.toggle("s", k === panel.filter);
  markContextButtons(panel);
  panel.rows = checkerRows(panel);
  if (pickFirst || !panel.rows.includes(panel.sel)) panel.sel = panel.rows[0] || null;
  ui.list.scrollTop = 0; renderList(panel); renderDetail(panel);
}
function renderList(panel) {
  const ui = panel.ui, rows = panel.rows, L = ui.list, hgt = L.clientHeight || 340;
  if (!rows.length) { ui.spacer.style.height = "auto"; ui.spacer.replaceChildren(h("div", "nothing", panel.filter === "todo" ? "Nothing left to check." : "No lines.")); return; }
  ui.spacer.style.height = rows.length * CHECKER_ROW_HEIGHT + "px";
  const a = Math.max(0, Math.floor(L.scrollTop / CHECKER_ROW_HEIGHT) - 2), b = Math.min(rows.length, Math.ceil((L.scrollTop + hgt) / CHECKER_ROW_HEIGHT) + 2);
  const frag = document.createDocumentFragment();
  for (let i = a; i < b; i++) {
    const review = rows[i], el = h("div", "lrow" + (review === panel.sel ? " sel" : "")); el.style.top = i * CHECKER_ROW_HEIGHT + "px";
    const dot = h("i", "dot " + (review.needsCheck ? "w" : "k")), img = h("img"); img.alt = ""; img.decoding = "async"; img.loading = "lazy"; img.src = review.thumbUrl;
    const t = h("span", "txt"); t.textContent = review.line.text || "(empty)";
    const pg = h("span", "pg"); pg.textContent = "p." + review.page;
    el.append(dot, img, t, pg); el.addEventListener("click", () => { select(panel, review); L.focus(); });
    frag.append(el);
  }
  ui.spacer.replaceChildren(frag);
}
function select(panel, review) {
  panel.sel = review;
  if (review) { const i = panel.rows.indexOf(review), L = panel.ui.list, hgt = L.clientHeight || 340; if (i * CHECKER_ROW_HEIGHT < L.scrollTop) L.scrollTop = i * CHECKER_ROW_HEIGHT; else if ((i + 1) * CHECKER_ROW_HEIGHT > L.scrollTop + hgt) L.scrollTop = (i + 1) * CHECKER_ROW_HEIGHT - hgt; }
  renderList(panel); renderDetail(panel);
}
function applyText(panel, text) {
  const review = panel.sel; if (!review) return;
  review.text = text; review.line.text = text; panel.f.hasEdits = true; syncCard(panel.f); renderList(panel);
}
function accept(panel) {
  const review = panel.sel; if (!review) return;
  const i = panel.rows.indexOf(review); review.needsCheck = false;
  panel.rows = checkerRows(panel);
  const next = panel.filter === "todo" ? panel.rows[Math.min(i, panel.rows.length - 1)] : panel.rows[Math.min(i + 1, panel.rows.length - 1)];
  panel.sel = next || null; updateBadge(panel); renderList(panel); renderDetail(panel);
}
function skip(panel) { const i = panel.rows.indexOf(panel.sel); if (panel.rows[i + 1]) select(panel, panel.rows[i + 1]); }
function updateBadge(panel) {
  const ui = panel.ui, todo = panel.f.reviews.filter(review => review.needsCheck).length, total = panel.f.reviews.length;
  ui.badge.textContent = `${todo} to check · ${total} re-read`; ui.badge.className = "badge" + (todo ? " w" : "");
  ui.fbtns.todo.textContent = `Needs checking (${todo})`; ui.fbtns.all.textContent = `All re-read (${total})`;
}
async function getPageBitmap(panel, n) {
  if (panel.bitmaps.has(n)) return panel.bitmaps.get(n);
  const pi = panel.f.pageImages[n]; if (!pi) return null;
  const bitmap = await createImageBitmap(pi.blob);
  panel.bitmaps.set(n, bitmap);
  if (panel.bitmaps.size > 2) { const k = panel.bitmaps.keys().next().value; panel.bitmaps.get(k).close && panel.bitmaps.get(k).close(); panel.bitmaps.delete(k); }
  return bitmap;
}
function regionFor(panel, review, pw, ph) {
  const lines = panel.f.pages[review.page - 1].lines, i = lines.indexOf(review.line), b = review.line.bbox;
  if (checkerPrefs.context === "p") return { x0: 0, y0: 0, x1: pw, y1: ph };
  const k = +checkerPrefs.context; let x0 = b.x0, x1 = b.x1, y0 = b.y0, y1 = b.y1;
  for (let j = Math.max(0, i - k); j <= Math.min(lines.length - 1, i + k); j++) { const q = lines[j].bbox; x0 = Math.min(x0, q.x0); x1 = Math.max(x1, q.x1); y0 = Math.min(y0, q.y0); y1 = Math.max(y1, q.y1); }
  const hh = b.y1 - b.y0, padX = Math.max(24, hh * 0.8), padY = Math.max(10, hh * (k ? 0.4 : 0.7));
  return { x0: Math.max(0, x0 - padX), y0: Math.max(0, y0 - padY), x1: Math.min(pw, x1 + padX), y1: Math.min(ph, y1 + padY) };
}
async function renderDetail(panel) {
  const review = panel.sel, ui = panel.ui;
  if (!review) { ui.detail.hidden = true; ui.empty.hidden = false; ui.empty.textContent = panel.f.reviews.some(x => x.needsCheck) ? "Select a line to check." : "All lines checked. Use Rebuild PDF with my edits to apply your corrections."; return; }
  ui.detail.hidden = false; ui.empty.hidden = true;
  ui.where.textContent = `Page ${review.page} · ${review.method}`;
  ui.tag.textContent = review.needsCheck ? "check by eye" : "checked"; ui.tag.className = "tag " + (review.needsCheck ? "w" : "k");
  if (ui.input.dataset.rid !== String(panel.f.reviews.indexOf(review)) || document.activeElement !== ui.input) ui.input.value = review.text;
  ui.input.dataset.rid = String(panel.f.reviews.indexOf(review));
  // readings
  ui.chips.textContent = ""; ui.chips.append(h("span", "lbl", "Readings"));
  for (const c of review.readings) { const b = h("button", "chip"); b.type = "button"; b.title = "Use this reading"; const s = h("b"); s.textContent = c.src; const t = h("span"); t.textContent = c.text; b.append(s, t); b.addEventListener("click", () => { ui.input.value = c.text; applyText(panel, c.text); }); ui.chips.append(b); }
  // neighbouring text
  const lines = panel.f.pages[review.page - 1].lines, i = lines.indexOf(review.line), k = checkerPrefs.context === "p" ? 3 : +checkerPrefs.context;
  ui.above.textContent = checkerPrefs.showNeighbourText && k ? lines.slice(Math.max(0, i - k), i).map(l => l.text).join("\n") : "";
  ui.below.textContent = checkerPrefs.showNeighbourText && k ? lines.slice(i + 1, i + 1 + k).map(l => l.text).join("\n") : "";
  await drawView(panel);
}
async function drawView(panel) {
  const review = panel.sel, ui = panel.ui, tok = ++panel.token;
  panel.hideLoupe?.();
  const pi = review && panel.f.pageImages[review.page]; if (!pi) { ui.wrap.hidden = true; return; }
  const bitmap = await getPageBitmap(panel, review.page); if (tok !== panel.token || !bitmap) return;
  ui.wrap.hidden = false;
  const reg = regionFor(panel, review, pi.w, pi.h), rw = reg.x1 - reg.x0, rh = reg.y1 - reg.y0;
  const avail = Math.max(200, (ui.detail.clientWidth || 600) - 26), maxH = checkerPrefs.context === "p" ? 560 : 360;
  const s = Math.min(avail / rw, maxH / rh, 2), cssW = Math.max(40, Math.round(rw * s)), cssH = Math.max(20, Math.round(rh * s)), dpr = Math.min(2, devicePixelRatio || 1);
  const cv = ui.cv; cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr); cv.style.width = cssW + "px"; cv.style.height = cssH + "px";
  const g = cv.getContext("2d"), kx = bitmap.width / pi.w, ky = bitmap.height / pi.h;
  g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(bitmap, reg.x0 * kx, reg.y0 * ky, rw * kx, rh * ky, 0, 0, cv.width, cv.height);
  if (checkerPrefs.context !== "0") {
    const b = review.line.bbox, sx = cv.width / rw, sy = cv.height / rh;
    g.fillStyle = "rgba(180,83,9,.12)"; g.strokeStyle = "#b45309"; g.lineWidth = 2 * dpr;
    g.fillRect((b.x0 - reg.x0) * sx, (b.y0 - reg.y0) * sy, (b.x1 - b.x0) * sx, (b.y1 - b.y0) * sy);
    g.strokeRect((b.x0 - reg.x0) * sx, (b.y0 - reg.y0) * sy, (b.x1 - b.x0) * sx, (b.y1 - b.y0) * sy);
  }
  panel.view = { bitmap, sx: reg.x0 * kx, sy: reg.y0 * ky, srcW: rw * kx, srcH: rh * ky, cssW, cssH };
}
function attachLoupe(panel) {
  const ui = panel.ui, L = 160, dpr = Math.min(2, devicePixelRatio || 1), FINGER_GAP = 28;
  const lens = h("canvas", "loupe"); lens.width = lens.height = L * dpr; lens.style.width = lens.style.height = L + "px"; ui.wrap.append(lens);
  let z = 3, raf = 0, last = null; ui.zl.textContent = " (now ×3)";
  // With a mouse the loupe follows the pointer. With touch a tap opens it, a drag moves it, and it sits above the finger
  // (fixed to the window, so a short crop does not clip it); another tap, or a tap elsewhere, closes it.
  let touch = null;   // { opened, moved, x, y } while a touch is down on the image
  const touchOn = () => ui.wrap.classList.contains("lens-on");
  const hide = () => { last = null; lens.style.display = "none"; lens.classList.remove("fixed"); ui.wrap.classList.remove("lens-on"); };
  panel.hideLoupe = hide;
  const draw = () => {
    raf = 0; const v = panel.view; if (!v || !last) return;
    const rc = ui.cv.getBoundingClientRect(), px = last.x - rc.left, py = last.y - rc.top;
    if (px < 0 || py < 0 || px > rc.width || py > rc.height) { lens.style.display = "none"; return; }
    const spx = v.srcW / v.cssW, spy = v.srcH / v.cssH, sw = (L / z) * spx, sh = (L / z) * spy;
    const g = lens.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, lens.width, lens.height);
    g.imageSmoothingQuality = "high";
    g.drawImage(v.bitmap, v.sx + px * spx - sw / 2, v.sy + py * spy - sh / 2, sw, sh, 0, 0, lens.width, lens.height);
    if (touchOn()) {
      const x = Math.max(4, Math.min(innerWidth - L - 4, last.x - L / 2)), above = last.y - L - FINGER_GAP;
      lens.style.left = x + "px"; lens.style.top = (above >= 4 ? above : last.y + FINGER_GAP) + "px";
    } else { lens.style.left = px - L / 2 + "px"; lens.style.top = py - L / 2 + "px"; }
    lens.style.display = "block";
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };
  ui.cv.addEventListener("pointerdown", e => {
    if (e.pointerType !== "touch") return;
    const opened = !touchOn();
    if (opened) { ui.wrap.classList.add("lens-on"); lens.classList.add("fixed"); }
    touch = { opened, moved: false, x: e.clientX, y: e.clientY }; last = { x: e.clientX, y: e.clientY }; kick();
  });
  ui.cv.addEventListener("pointermove", e => {
    if (e.pointerType === "touch") { if (!touchOn()) return; if (touch && Math.hypot(e.clientX - touch.x, e.clientY - touch.y) > 6) touch.moved = true; }
    last = { x: e.clientX, y: e.clientY }; kick();
  });
  ui.cv.addEventListener("pointerup", e => {
    if (e.pointerType !== "touch" || !touch) return;
    if (!touch.opened && !touch.moved) hide();
    touch = null;
  });
  ui.cv.addEventListener("pointercancel", () => { touch = null; });
  ui.cv.addEventListener("pointerleave", e => { if (e.pointerType !== "touch") hide(); });
  document.addEventListener("pointerdown", e => { if (touchOn() && e.target !== ui.cv) hide(); });
  ui.cv.addEventListener("wheel", e => { if (!last) return; e.preventDefault(); z = Math.max(2, Math.min(8, z + (e.deltaY < 0 ? 0.5 : -0.5))); ui.zl.textContent = ` (now ×${z})`; kick(); }, { passive: false });
}
