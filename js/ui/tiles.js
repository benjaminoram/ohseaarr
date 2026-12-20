// The draggable, keyboard-operable name-part tiles.
import { $, h, icon } from "../dom.js";
import { nameParts, summaryWordCount, NAME_PART } from "../naming.js";

const TILE_LABELS = {
  [NAME_PART.ORIGINAL]: { icon: "i-file", text: "Original name" },
  [NAME_PART.DATE]: { icon: "i-cal", text: "Date from content" },
  [NAME_PART.SUMMARY]: { icon: "i-text" },
  [NAME_PART.PAGES]: { icon: "i-pages", text: "Page count" }
};
const GRIP_SVG = '<svg viewBox="0 0 16 16" width="10" height="14" aria-hidden="true"><g fill="currentColor"><circle cx="5" cy="3.5" r="1.2"/><circle cx="11" cy="3.5" r="1.2"/><circle cx="5" cy="8" r="1.2"/><circle cx="11" cy="8" r="1.2"/><circle cx="5" cy="12.5" r="1.2"/><circle cx="11" cy="12.5" r="1.2"/></g></svg>';
const DRAG_START_PX = 5;

let onChange = () => {};   // called after any change to the parts (order, ticks, word count)

export function renderTiles(focusIndex) {
  const box = $("tiles"); box.textContent = "";
  nameParts.forEach((part, i) => {
    const label = TILE_LABELS[part.id];
    const tile = h("div", "tile" + (part.on ? " on" : "")); tile.tabIndex = 0; tile.dataset.i = i;
    tile.setAttribute("role", "listitem");
    tile.setAttribute("aria-label", (part.id === NAME_PART.SUMMARY ? summaryWordCount() + " word summary" : label.text) + (part.on ? ", included" : ", left out") + ", position " + (i + 1));
    tile.innerHTML = `<span class="grip">${GRIP_SVG}</span>${icon(label.icon)}`;
    if (part.id === NAME_PART.SUMMARY) {
      const words = h("input"); words.type = "number"; words.min = 1; words.max = 15; words.value = part.words; words.setAttribute("aria-label", "Number of words in the summary");
      words.addEventListener("input", () => { part.words = words.value; onChange(); });
      words.addEventListener("keydown", e => e.stopPropagation());
      tile.append(words, document.createTextNode("word summary"));
    } else tile.append(document.createTextNode(label.text));
    box.append(tile);
  });
  if (focusIndex != null) box.children[focusIndex]?.focus();
}

function moveTile(from, to) { const [moved] = nameParts.splice(from, 1); nameParts.splice(to, 0, moved); renderTiles(to); onChange(); }
function toggleTile(i) { nameParts[i].on = !nameParts[i].on; renderTiles(i); onChange(); }

/** Wire pointer and keyboard handling. changed() runs after every change to the parts. */
export function initTiles(changed) {
  onChange = changed;
  const box = $("tiles");
  let drag = null;   // { tile, from, to, startX, moved, rects, pointerId }

  box.addEventListener("pointerdown", e => {
    const tile = e.target.closest(".tile"); if (!tile || e.target.closest("input") || e.button > 0) return;
    drag = { tile, from: +tile.dataset.i, to: +tile.dataset.i, startX: e.clientX, moved: false, rects: [...box.children].map(c => c.getBoundingClientRect()), pointerId: e.pointerId };
    try { tile.setPointerCapture(e.pointerId); } catch { /* capture is optional */ }
  });
  box.addEventListener("pointermove", e => {
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) < DRAG_START_PX) return;
    if (!drag.moved) { drag.moved = true; drag.tile.classList.add("drag"); box.classList.add("dragging"); }
    drag.tile.style.transform = `translateX(${dx}px)`;
    const me = drag.rects[drag.from], centre = me.left + me.width / 2 + dx;
    let to = drag.from;
    drag.rects.forEach((r, j) => { const c = r.left + r.width / 2; if (j < drag.from && centre < c) to = Math.min(to, j); if (j > drag.from && centre > c) to = Math.max(to, j); });
    const gap = drag.rects.length > 1 ? Math.max(0, drag.rects[1].left - drag.rects[0].right) : 6, shift = me.width + gap;
    [...box.children].forEach((c, j) => {
      if (j === drag.from) return;
      let s = 0;
      if (drag.from < to && j > drag.from && j <= to) s = -shift;
      if (drag.from > to && j < drag.from && j >= to) s = shift;
      c.style.transform = s ? `translateX(${s}px)` : "";
    });
    drag.to = to;
  });
  const endDrag = cancelled => {
    if (!drag) return;
    const d = drag; drag = null; box.classList.remove("dragging");
    try { d.tile.releasePointerCapture(d.pointerId); } catch { /* already released */ }
    if (cancelled) { renderTiles(); return; }
    if (d.moved) { if (d.to !== d.from) moveTile(d.from, d.to); else renderTiles(d.from); }
    else toggleTile(d.from);
  };
  box.addEventListener("pointerup", () => endDrag(false));
  box.addEventListener("pointercancel", () => endDrag(true));
  box.addEventListener("keydown", e => {
    const tile = e.target.closest(".tile"); if (!tile || e.target.tagName === "INPUT") return;
    const i = +tile.dataset.i;
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggleTile(i); }
    else if (e.altKey && e.key === "ArrowLeft" && i > 0) { e.preventDefault(); moveTile(i, i - 1); }
    else if (e.altKey && e.key === "ArrowRight" && i < nameParts.length - 1) { e.preventDefault(); moveTile(i, i + 1); }
    else if (e.key === "ArrowLeft" && i > 0) box.children[i - 1].focus();
    else if (e.key === "ArrowRight" && i < nameParts.length - 1) box.children[i + 1].focus();
  });
}
