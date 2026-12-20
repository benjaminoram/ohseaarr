// One result card per file: progress, summary, name field, download and rebuild buttons.
import { $, h, hMarkup } from "../dom.js";
import { FILE_STATUS } from "../constants.js";
import { downloadName } from "../naming.js";

const cards = new WeakMap();   // file record -> its DOM parts
export const cardOf = f => cards.get(f);

export function downloadBlob(name, blob) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const CARD_HTML = `<div class="fhead"><div><div class="fname"></div><div class="meta"></div></div><div class="fact"></div></div>
    <div class="bar" hidden><i></i></div>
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
  const card = { root, meta: q(".meta"), bar: q(".bar"), fill: q(".bar i"), body: q(".fbody"), summary: q(".summ"), nameInput: q(".namebox input"), checkerHost: q(".chkhost"), download, rebuild };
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
  c.bar.hidden = f.status !== FILE_STATUS.WORKING; c.fill.style.width = Math.round(f.progress * 100) + "%";
  c.download.hidden = c.rebuild.hidden = !f.output;
  if (f.hasEdits) { c.rebuild.disabled = false; if (c.rebuild.textContent.startsWith("Rebuilt")) c.rebuild.textContent = "Rebuild PDF with my edits"; }
  c.body.hidden = !f.output;
  c.summary.textContent = f.summary ? "Summary: " + f.summary : "";
  if (document.activeElement !== c.nameInput) c.nameInput.value = f.exportName || "";
}

/** Cheap progress update while a file is being processed. */
export function showProgress(f) {
  const c = cards.get(f); if (!c) return;
  c.fill.style.width = Math.round(f.progress * 100) + "%"; c.meta.textContent = f.message; c.bar.hidden = false;
}
