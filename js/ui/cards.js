// One result card per file: progress, summary, name field, download and rebuild buttons.
import { $, h, hMarkup } from "../dom.js";
import { FILE_STATUS } from "../constants.js";
import { downloadName } from "../naming.js";
import { formatDuration } from "../format.js";
import {
  STEP_STATE, PAGE_STATE, PAGE_STATE_LABEL, stepFraction, timing, describeCount, describeCounts, describeReaders, pageRanges
} from "../progress.js";

const cards = new WeakMap();   // file record -> its DOM parts
export const cardOf = f => cards.get(f);

export function downloadBlob(name, blob) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const CARD_HTML = `<div class="fhead"><div><div class="fname"></div><div class="meta"></div></div><div class="fact"></div></div>
    <div class="bar" hidden><i></i></div>
    <div class="prog" hidden><div class="ptime"></div><ul class="acts"></ul><ol class="steps"></ol>
      <div class="pages"><div class="pstrip" aria-hidden="true"></div><div class="plegend"></div></div></div>
    <div class="fbody" hidden><div class="summ"></div>
      <div class="namebox"><span>Save as</span><input class="ctl" type="text" aria-label="Export file name"><span>.pdf</span></div>
      <div class="chkhost"></div></div>`;

/** @param actions.rebuild async (file) => void, rebuilds the PDF from the edited text */
export function createCard(f, actions) {
  const root = hMarkup("article", "file", CARD_HTML);
  const q = s => root.querySelector(s);
  const download = h("button", "btn pri", "Download PDF"); download.type = "button"; download.hidden = true;
  const rebuild = h("button", "btn", "Rebuild PDF with my edits"); rebuild.type = "button"; rebuild.hidden = true; rebuild.disabled = true;
  q(".fact").append(rebuild, download);
  const card = { root, meta: q(".meta"), bar: q(".bar"), fill: q(".bar i"),
    prog: q(".prog"), ptime: q(".ptime"), acts: q(".acts"), steps: q(".steps"), pstrip: q(".pstrip"), plegend: q(".plegend"), shownTracker: null, body: q(".fbody"), summary: q(".summ"), nameInput: q(".namebox input"), checkerHost: q(".chkhost"), download, rebuild };
  cards.set(f, card);
  q(".fname").textContent = f.name;
  card.nameInput.addEventListener("input", () => { f.exportName = card.nameInput.value; f.nameEdited = true; });
  download.addEventListener("click", () => downloadBlob(downloadName(f), new Blob([f.output], { type: "application/pdf" })));
  rebuild.addEventListener("click", async () => {
    rebuild.disabled = true; rebuild.textContent = "Rebuilding...";
    try { await actions.rebuild(f); rebuild.textContent = "Rebuilt, download again"; syncCard(f); }
    catch (e) { rebuild.textContent = "Rebuild failed: " + e.message; rebuild.disabled = false; }
  });
  $("results").append(root);
  syncCard(f);
}

/** Bring a card up to date with its file record. */
export function syncCard(f) {
  const c = cards.get(f); if (!c) return;
  c.meta.textContent = f.message; c.meta.className = "meta" + (f.status === FILE_STATUS.ERROR ? " err" : "");
  c.bar.hidden = c.prog.hidden = f.status !== FILE_STATUS.WORKING; c.fill.style.width = Math.round(f.progress * 100) + "%";
  c.download.hidden = c.rebuild.hidden = !f.output;
  if (f.hasEdits) { c.rebuild.disabled = false; if (c.rebuild.textContent.startsWith("Rebuilt")) c.rebuild.textContent = "Rebuild PDF with my edits"; }
  c.body.hidden = !f.output;
  c.summary.textContent = f.summary ? "Summary: " + f.summary : "";
  if (document.activeElement !== c.nameInput) c.nameInput.value = f.exportName || "";
}

/* ---------- the detailed progress panel ---------- */
const pct = x => Math.round(x * 100) + "%";

/** Build the step rows once per run; later updates only change text and widths. */
function buildSteps(c, t) {
  c.steps.replaceChildren(...t.steps.map(() => {
    const li = h("li", "step");
    li.append(h("span", "sdot"), h("span", "slbl"), hMarkup("span", "sbar", "<i></i>"), h("span", "scount"), h("div", "sdet"));
    return li;
  }));
  c.pstrip.replaceChildren(...t.pages.map(() => h("i")));
  c.shownTracker = t;
}

function renderSteps(c, t) {
  t.steps.forEach((s, i) => {
    const li = c.steps.children[i], [, lbl, bar, count, det] = li.children;
    li.className = "step " + s.state;
    lbl.textContent = s.label;
    const fraction = stepFraction(t, s);
    bar.firstChild.style.width = pct(fraction);
    bar.hidden = s.state === STEP_STATE.PENDING;
    count.textContent = describeCount(s) || (s.state === STEP_STATE.ACTIVE ? "working" : s.state === STEP_STATE.DONE ? "done" : "");
    const parts = [describeReaders(s) && "Readings: " + describeReaders(s), describeCounts(s), s.note].filter(Boolean);
    det.textContent = parts.join(". ");
    det.hidden = !parts.length || s.state === STEP_STATE.PENDING;
  });
}

const PAGE_ORDER = [PAGE_STATE.HANDWRITING, PAGE_STATE.READ, PAGE_STATE.TESSERACT, PAGE_STATE.RENDERING, PAGE_STATE.DONE, PAGE_STATE.WAITING];

function renderPages(c, t) {
  t.pages.forEach((state, i) => {
    const cell = c.pstrip.children[i];
    if (cell.className !== state) { cell.className = state; cell.title = `Page ${i + 1}: ${PAGE_STATE_LABEL[state]}`; }
  });
  const legend = [];
  for (const state of PAGE_ORDER) {
    const n = t.pages.filter(p => p === state).length;
    if (!n) continue;
    const item = h("span", "pl " + state);
    item.append(h("i"), document.createTextNode(state === PAGE_STATE.DONE || state === PAGE_STATE.WAITING
      ? `${n} ${PAGE_STATE_LABEL[state]}` : `${PAGE_STATE_LABEL[state]}: page${n === 1 ? "" : "s"} ${pageRanges(t, state)}`));
    legend.push(item);
  }
  c.plegend.replaceChildren(...legend);
}

function renderActivities(c, activities) {
  c.acts.replaceChildren(...activities.map(a => {
    const li = h("li", "act");
    li.append(h("span", "slbl", a.label), hMarkup("span", "sbar" + (a.fraction == null ? " busy" : ""), "<i></i>"),
      h("span", "scount", a.fraction == null ? "" : pct(a.fraction)));
    if (a.fraction != null) li.children[1].firstChild.style.width = pct(a.fraction);
    return li;
  }));
  c.acts.hidden = !activities.length;
}

/**
 * Progress update while a file is being processed: the overall bar plus, when the run has a tracker,
 * every step's count, each page's state, downloads in progress and the time taken and left.
 * @param extra.position  { index, count } of this file in the run, shown as "File 2 of 5"
 * @param extra.activities [{ label, fraction }] shared background work such as model downloads
 */
export function showProgress(f, { position, activities = [], now = Date.now() } = {}) {
  const c = cards.get(f); if (!c) return;
  c.fill.style.width = pct(f.progress); c.meta.textContent = f.message; c.bar.hidden = false;
  const t = f.tracker;
  c.prog.hidden = false;
  renderActivities(c, activities);
  if (!t) { c.steps.hidden = c.pstrip.parentNode.hidden = true; c.ptime.textContent = position && position.count > 1 ? `File ${position.index} of ${position.count}` : ""; return; }
  if (c.shownTracker !== t) buildSteps(c, t);
  c.steps.hidden = false; c.pstrip.parentNode.hidden = t.pageCount < 2;
  renderSteps(c, t);
  renderPages(c, t);
  const { elapsed, remaining } = timing(t, now);
  const time = [position && position.count > 1 && `File ${position.index} of ${position.count}`, `${pct(f.progress)} done`,
    `${formatDuration(elapsed)} so far`, remaining != null && `about ${formatDuration(remaining)} left`];
  c.ptime.textContent = time.filter(Boolean).join(" · ");
}
