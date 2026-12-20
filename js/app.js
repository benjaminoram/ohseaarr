// Wiring: connects the form, the file list and the pipeline. All DOM event handling for the page starts here.
import { $ } from "./dom.js";
import { PDFJS_WORKER_URL, FILE_STATUS } from "./constants.js";
import { onStatus, onActivity, reportStatus, sleep } from "./events.js";
import { createFileRecord, processFile, analyseFile, collectText } from "./pipeline.js";
import { buildSearchablePdf } from "./pdf/build.js";
import { summariseFile } from "./text/summarise.js";
import { findDate } from "./text/dates.js";
import { composeName, downloadName, summaryWordCount } from "./naming.js";
import { readOptions, readNamingOptions, restoreSettings, saveSettings, clearSavedSettings } from "./settings.js";
import { createCard, syncCard, showProgress, downloadBlob } from "./ui/cards.js";
import { renderTiles, initTiles } from "./ui/tiles.js";
import { buildChecker, clearChecker } from "./ui/checker.js";
import { initScrollbarOffset } from "./ui/layout.js";
import { initWaves } from "./ui/waves.js";
import { initWindowBounds } from "./ui/window.js";

initWindowBounds();
pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;

const files = [];                 // every file record, in the order added
const run = { active: false, stopRequested: false, current: null, position: null };
const activities = new Map();     // key -> { label, fraction }: downloads and start-up work shared by every file

onStatus(text => { $("status").textContent = text; });
onActivity(({ key, label, fraction, finished }) => {
  if (finished) activities.delete(key); else activities.set(key, { label, fraction });
  if (run.current) drawProgress(run.current);
});
// pwa.js reloads the page once to become cross-origin isolated; never while files are loaded.
window.ohseaarrCanReload = () => files.length === 0;

/* ---------- run controls ---------- */
function updateRunControls() {
  const hasTask = $("taskOcr").checked || $("taskCompress").checked;
  const hasWork = files.some(f => f.status === FILE_STATUS.QUEUED || f.status === FILE_STATUS.ERROR);
  $("go").disabled = run.active || !hasTask || !hasWork;
  $("zip").hidden = files.filter(f => f.output).length < 2;
}
function syncTaskSections() {
  const ocr = $("taskOcr").checked, compress = $("taskCompress").checked;
  $("compressFields").hidden = !compress; $("section-readers").hidden = !ocr; $("section-names").hidden = !ocr;
  $("go").textContent = ocr && compress ? "Make searchable and compress" : compress ? "Compress" : "Make searchable";
  updateRunControls();
}

/* ---------- file names ---------- */
function updateNamePreview(finished) {
  const sample = finished || { name: "Scan 0042.pdf", date: "2024-03-14", titlePhrase: "Invoice Harbor Supply payment due", pageCount: 3 };
  const words = summaryWordCount();
  const preview = { ...sample, titlePhrase: sample.titlePhrase ? sample.titlePhrase.split(/\s+/).slice(0, words).join(" ") : "" };
  const stale = files.some(f => f.output && f.titleWords !== undefined && f.titleWords !== words);
  $("preview").textContent = composeName(preview, readNamingOptions().separator) + ".pdf" + (stale ? "   (press Apply to rebuild summaries for the new word count)" : "");
}
/** Recompute suggested names after a naming setting changed. recomputeDates also re-reads each file's date. */
function refreshNames(recomputeDates) {
  saveSettings();
  const naming = readNamingOptions(), finished = files.filter(f => f.output);
  for (const f of finished) {
    if (recomputeDates) f.date = findDate(f.text || "", naming.dayFirst);
    if (!f.nameEdited) f.exportName = composeName(f, naming.separator);
    syncCard(f);
  }
  updateNamePreview(finished[0]);
}

/* ---------- adding files ---------- */
async function addFiles(list) {
  for (const file of list) {
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") continue;
    const record = createFileRecord(file.name, await file.arrayBuffer());
    files.push(record);
    createCard(record, { rebuild });
  }
  updateRunControls();
}

/** Rebuild one PDF after the user edited lines in the check panel. */
async function rebuild(f) {
  f.output = await buildSearchablePdf(f); f.hasEdits = false;
  await analyseFile(f, readNamingOptions());
  refreshNames(false);
}

/* ---------- running ---------- */
// Progress reports arrive many times a second while lines are read in parallel; draw at most once a frame.
let drawQueued = null;
function drawProgress(f) {
  if (drawQueued) return;
  drawQueued = requestAnimationFrame(() => {
    drawQueued = null;
    if (f.status === FILE_STATUS.WORKING) showProgress(f, { position: run.position, activities: [...activities.values()] });
  });
}
const pipelineControl = { shouldStop: () => run.stopRequested, onProgress: f => (f.status === FILE_STATUS.WORKING ? drawProgress(f) : syncCard(f)) };

async function runAll() {
  if (run.active) return;
  run.active = true; run.stopRequested = false; updateRunControls(); $("stop").hidden = false;
  const options = readOptions(), naming = readNamingOptions();
  const todo = files.filter(f => f.status === FILE_STATUS.QUEUED || f.status === FILE_STATUS.ERROR);
  // redraw every second so the elapsed time keeps moving while a long step reports nothing
  const ticker = setInterval(() => { if (run.current) drawProgress(run.current); }, 1000);
  for (const [i, f] of todo.entries()) {
    if (run.stopRequested) break;
    run.current = f; run.position = { index: i + 1, count: todo.length };
    try {
      clearChecker(f);
      await processFile(f, options, naming, pipelineControl);
      if (f.status === FILE_STATUS.DONE && !f.ocrSkipped) buildChecker(f);
    } catch (e) {
      console.error(e); f.status = FILE_STATUS.ERROR; f.message = "Failed: " + (e && e.message || e); syncCard(f);
    }
    refreshNames(false);
  }
  clearInterval(ticker); run.current = run.position = null;
  run.active = false; $("stop").hidden = true;
  reportStatus(run.stopRequested ? "Stopped." : files.some(f => f.output) ? "Done." : "");
  updateRunControls();
}

/** Rebuild the summaries and names of every finished file (the Apply button). */
async function applyNamesToFinished() {
  const naming = readNamingOptions(), words = summaryWordCount();
  const finished = files.filter(f => f.output && !f.ocrSkipped);
  $("applyNames").disabled = true;
  try {
    for (const f of finished) {
      reportStatus(`Summarising ${f.name}...`);
      f.text = collectText(f);
      const failure = await summariseFile(f, words, naming.engine);
      if (failure) { reportStatus("Summary engine failed, used the keyword summary: " + failure); await sleep(1200); }
      f.nameEdited = false;
    }
    refreshNames(true);
    reportStatus(finished.length ? "File names updated." : "No finished files yet.");
  } finally { $("applyNames").disabled = false; }
}

async function downloadAllAsZip() {
  const zip = new JSZip(), used = new Set();
  for (const f of files) if (f.output) {
    let name = downloadName(f), n = 2; const stem = name.replace(/\.pdf$/, "");
    while (used.has(name.toLowerCase())) name = `${stem} ${n++}.pdf`;
    used.add(name.toLowerCase()); zip.file(name, f.output);
  }
  downloadBlob("searchable-pdfs.zip", await zip.generateAsync({ type: "blob" }));
}

/* ---------- event wiring ---------- */
function wireDropZone() {
  const drop = $("drop");
  ["dragenter", "dragover"].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", e => addFiles(e.dataTransfer.files));
  $("fileInput").addEventListener("change", e => { addFiles(e.target.files); e.target.value = ""; });
  // dropping a file anywhere on the page also works
  ["dragover", "drop"].forEach(t => addEventListener(t, e => {
    if (e.target.closest && e.target.closest("#drop")) return;
    if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { e.preventDefault(); if (t === "drop") addFiles(e.dataTransfer.files); }
  }));
  if ("launchQueue" in window) launchQueue.setConsumer(async launch => {
    const opened = []; for (const handle of launch.files || []) opened.push(await handle.getFile());
    if (opened.length) addFiles(opened);
  });
}
function wireShortcuts() {
  addEventListener("keydown", e => {
    if (!(e.metaKey || e.ctrlKey)) return;
    if (e.key === "o") { e.preventDefault(); $("fileInput").click(); }
    else if (e.key === "Enter" && !$("go").disabled) { e.preventDefault(); $("go").click(); }
  });
}
function wireControls() {
  $("doubtThreshold").addEventListener("input", () => { $("doubtThresholdOut").textContent = $("doubtThreshold").value; });
  ["taskOcr", "taskCompress"].forEach(id => $(id).addEventListener("change", syncTaskSections));
  $("nameSeparator").addEventListener("change", () => refreshNames(false));
  $("dateOrder").addEventListener("change", () => refreshNames(true));
  $("applyNames").addEventListener("click", applyNamesToFinished);
  $("go").addEventListener("click", runAll);
  $("stop").addEventListener("click", () => { run.stopRequested = true; reportStatus("Stopping after the current step..."); });
  $("zip").addEventListener("click", downloadAllAsZip);
  // The toolbar's reset button moves to the bottom of the page on narrow screens.
  for (const id of ["resetSettings", "resetSettingsInline"]) $(id).addEventListener("click", () => { clearSavedSettings(); location.reload(); });
  // any form change is saved; the saver reads only the known settings fields
  document.addEventListener("input", saveSettings);
  document.addEventListener("change", saveSettings);
}

/* ---------- start-up (order matters: settings first, then everything that renders from them) ---------- */
restoreSettings();
syncTaskSections();
initTiles(() => refreshNames(false));
renderTiles();
refreshNames(false);
wireControls();
wireDropZone();
wireShortcuts();
initScrollbarOffset();
initWaves();
