// The processing pipeline for one PDF: render, (compress), read, vote, (ask Claude), build, summarise.
// Pages overlap: while the handwriting models work on one page, Tesseract workers are already reading the
// next ones, and Claude requests run in the background until the PDF is built.
// This module never touches the DOM. It reports through `ctl`:
//   ctl.shouldStop()   -> true when the user pressed Stop
//   ctl.onProgress(f)  -> called after f.progress / f.message change
// and through reportStatus() for the one-line status text.
import {
  FILE_STATUS, LINE_WORK, TROCR_BASE_MODEL, CLAUDE_BATCH_SIZE, CLAUDE_MAX_LINES_PER_FILE, CLAUDE_ACCEPT_CONFIDENCE,
  CLAUDE_MAX_CONCURRENT, COMPRESSION_MIN_SAVING, MIN_USEFUL_REGION_CHARS, MIN_DISAGREED_REGION_CHARS
} from "./constants.js";
import { reportStatus, sleep } from "./events.js";
import { formatSize, pluralPages } from "./format.js";
import { renderPage, boostContrast, cropLine, newCanvas, releaseCanvas, toJpegBlob } from "./ocr/image.js";
import { getTesseract, tesseractError, extractLines, isDoubtful } from "./ocr/tesseract.js";
import { findInkRegions } from "./ocr/ink.js";
import { readWithTrocr, readWithVisionModel, lineChunks } from "./ocr/models.js";
import { vote } from "./ocr/vote.js";
import { judgeDisputedLines } from "./ai/claude.js";
import { addCompressedPage } from "./pdf/compress.js";
import { buildSearchablePdf } from "./pdf/build.js";
import { summariseFile } from "./text/summarise.js";
import { findDate } from "./text/dates.js";
import { composeName, summaryWordCount } from "./naming.js";
import { makeLimiter } from "./concurrency.js";

/** Fields of one file record (created by createFileRecord, filled in by processFile). */
export function createFileRecord(name, bytes) {
  return {
    name, bytes, status: FILE_STATUS.QUEUED, progress: 0, message: "Waiting",
    pages: [],            // per page: { w, h, lines:[{ text, conf, bbox }] } in rendered-canvas pixels
    reviews: [],          // lines worth a second look: see makeReview()
    pageImages: {},       // page number -> { blob, w, h } kept for the check panel
    output: null,         // final PDF bytes
    compressedBytes: null,// compressed pages (when compression ran and helped), the base for the text layer
    hasEdits: false,      // text changed in the check panel since output was built
    ocrSkipped: false,    // true when only compression was requested
    exportName: "", nameEdited: false,
    text: "", date: "", summary: "", titlePhrase: "", titleWords: undefined
  };
}

export const collectText = f => f.pages.map(p => p.lines.map(l => l.text).join("\n")).join("\n\n");

/** Recompute the document text, date, summary and suggested name. */
export async function analyseFile(f, naming) {
  f.text = collectText(f);
  f.date = findDate(f.text, naming.dayFirst);
  const failure = await summariseFile(f, summaryWordCount(), naming.engine);
  if (failure) reportStatus("Summary engine failed, using the keyword summary: " + failure);
  if (!f.nameEdited) f.exportName = composeName(f, naming.separator);
}

/* ---------- review records for the check panel ---------- */
async function makeThumbnail(crop) {
  const k = Math.min(1, 320 / crop.width), o = newCanvas(Math.max(1, Math.round(crop.width * k)), Math.max(1, Math.round(crop.height * k)));
  o.getContext("2d").drawImage(crop, 0, 0, o.width, o.height);
  return URL.createObjectURL(await toJpegBlob(o, 0.7));
}
async function storePageImage(f, pageNumber, canvas) {
  const k = Math.min(1, 2400 / Math.max(canvas.width, canvas.height));
  const o = newCanvas(Math.round(canvas.width * k), Math.round(canvas.height * k));
  o.getContext("2d").drawImage(canvas, 0, 0, o.width, o.height);
  f.pageImages[pageNumber] = { blob: await toJpegBlob(o, 0.8), w: canvas.width, h: canvas.height };
}
const makeReview = (line, page, readings, result, needsCheck, thumbUrl) =>
  ({ line, page, readings: readings.filter(c => c.text), text: result.text, method: result.how, needsCheck, thumbUrl });

/* ---------- reading one doubtful line ---------- */
/**
 * Run the handwriting readers over one cropped line, stopping as soon as two agree.
 * Returns null when the user pressed Stop before the first reading started.
 */
async function readDoubtfulLine(line, crop, opt, report, shouldStop) {
  const chunks = lineChunks(crop), gpu = opt.useWebGpu;
  const readings = [];
  if (line.text) readings.push({ src: "Tesseract", text: line.text, conf: line.conf });
  const first = await readWithTrocr(opt.firstPassModel, chunks, { useWebGpu: gpu, skip: shouldStop });
  if (first === null) return null;
  readings.push({ src: "TrOCR " + (opt.firstPassModel.includes("small") ? "small" : "base"), text: first });
  let result = vote(readings);
  if (!result.agreed && opt.askBaseModel && opt.firstPassModel !== TROCR_BASE_MODEL) {
    const text = await readWithTrocr(TROCR_BASE_MODEL, chunks, { useWebGpu: gpu, skip: shouldStop });
    if (text !== null) { readings.push({ src: "TrOCR base", text }); result = vote(readings); }
  }
  if (!result.agreed && opt.useVision && !report.visionFailed) {
    try {
      const text = await readWithVisionModel(opt.visionModelId, chunks, { useWebGpu: gpu, skip: () => shouldStop() || !!report.visionFailed });
      if (text !== null) { readings.push({ src: "Vision model", text }); result = vote(readings); }
    } catch (e) {
      if (!report.visionFailed) { console.error(e); report.visionFailed = e.message; reportStatus("Vision model failed, continuing without it: " + e.message); }
    }
  }
  return { readings, result };
}

/** Ink regions with almost no readable characters are noise, not handwriting. */
function isNoiseRegion(result) {
  const alnum = (result.text.match(/[A-Za-z0-9]/g) || []).length;
  return alnum < MIN_USEFUL_REGION_CHARS || (!result.agreed && alnum < MIN_DISAGREED_REGION_CHARS);
}

/* ---------- one page ---------- */
/** Start Tesseract on a rendered page. The job waits in the pool's queue until a worker is free. */
function startTesseract(n, canvas, tess, opt) {
  const input = opt.boostContrast ? boostContrast(canvas) : canvas;
  const job = tess.recognize(input, {}, { blocks: true }).finally(() => { if (input !== canvas) releaseCanvas(input); });
  job.catch(() => {});   // a page abandoned after Stop must not raise an unhandled rejection
  return { n, canvas, job };
}

/** Finish a page Tesseract has read: find missed ink, then read every doubtful line in parallel. */
async function readPage(f, page, opt, tag, run, ctl) {
  const { canvas, n: pageNumber } = page;
  reportStatus(`${tag}: Tesseract`);
  const { data } = await page.job;
  const lines = extractLines(data);
  for (const l of lines) l.origin = isDoubtful(l, opt.doubtThreshold) ? LINE_WORK.DOUBTFUL : LINE_WORK.CONFIDENT;
  run.stats.typed += lines.filter(l => l.origin === LINE_WORK.CONFIDENT).length;

  if (opt.findMissedInk) {
    reportStatus(`${tag}: looking for handwriting Tesseract missed`);
    await sleep(0);
    for (const bbox of findInkRegions(canvas, lines.map(l => l.bbox))) lines.push({ text: "", conf: 0, bbox, origin: LINE_WORK.INK_REGION, minWord: 0 });
  }
  lines.sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);

  const todo = lines.filter(l => l.origin !== LINE_WORK.CONFIDENT);
  if (todo.length) reportStatus(`${tag}: handwriting models, ${todo.length} lines`);
  let finished = 0;
  // Every line is queued at once; the model workers take them as they come free.
  const results = await Promise.all(todo.map(async line => {
    const crop = cropLine(canvas, line.bbox);
    const read = await readDoubtfulLine(line, crop, opt, run.report, ctl.shouldStop);
    if (read) reportStatus(`${tag}: handwriting models, ${++finished} of ${todo.length} lines`);
    return read && { ...read, crop };
  }));

  const disputed = [];
  for (let t = 0; t < todo.length; t++) {
    if (!results[t]) continue;   // stopped before this line was read
    const line = todo[t], idx = lines.indexOf(line), { readings, result, crop } = results[t];
    if (line.origin === LINE_WORK.INK_REGION && isNoiseRegion(result)) { line.discard = true; continue; }
    line.text = result.text; run.stats.handwriting++;
    const review = makeReview(line, pageNumber, readings, result, false, await makeThumbnail(crop));
    if (result.agreed) { if (readings.length > 1 && line.origin === LINE_WORK.DOUBTFUL) f.reviews.push(review); }
    else { review.needsCheck = true; f.reviews.push(review); disputed.push({ line, review, crop, cands: readings, above: lines[idx - 1]?.text || "", below: lines[idx + 1]?.text || "" }); }
  }
  return { lines, disputed };
}

/**
 * Send disputed lines to Claude in batches, within the per-file line budget.
 * Batches go out in parallel through run.claudeLimit; the returned promise settles when all are answered.
 */
function settleWithClaude(f, disputed, opt, tag, run, ctl) {
  const batches = [];
  let failed = false;   // after one failed call, the rest of this page's batches are not sent
  for (let s = 0; s < disputed.length && run.claudeBudget > 0; s += CLAUDE_BATCH_SIZE) {
    const group = disputed.slice(s, s + CLAUDE_BATCH_SIZE); run.claudeBudget -= group.length;
    const upTo = Math.min(s + CLAUDE_BATCH_SIZE, disputed.length);
    batches.push(run.claudeLimit(async () => {
      if (failed || ctl.shouldStop()) return;
      reportStatus(`${tag}: asking Claude about ${upTo} of ${disputed.length} disputed lines`);
      try {
        for (const answer of await judgeDisputedLines(group, opt.claude)) {
          const item = group[(answer.n | 0) - 1];
          if (!item || typeof answer.text !== "string" || !answer.text.trim()) continue;
          item.line.text = answer.text.trim();
          item.review.readings.push({ src: "Claude", text: item.line.text });
          item.review.text = item.line.text; item.review.method = "Claude";
          item.review.needsCheck = (+answer.confidence || 0) < CLAUDE_ACCEPT_CONFIDENCE;
          run.stats.claude++;
        }
      } catch (e) { console.error(e); failed = true; f.apiError = e.message; reportStatus("Claude call failed: " + e.message); await sleep(1500); }
    }));
  }
  return Promise.all(batches);
}

/* ---------- one file ---------- */
function setProgress(f, fraction, message, ctl) { f.progress = fraction; f.message = message; ctl.onProgress(f); }

function resetForRun(f) {
  Object.assign(f, { status: FILE_STATUS.WORKING, progress: 0, message: "Starting", reviews: [], pages: [], output: null, pageImages: {}, hasEdits: false, summary: "", apiError: null, visionError: null });
}

function finishWithoutOcr(f, pageCount, compressionNote, naming, ctl) {
  f.output = f.compressedBytes || f.bytes; f.pageCount = pageCount; f.nameEdited = false;
  f.exportName = composeName(f, naming.separator);
  f.status = FILE_STATUS.DONE; f.progress = 1; f.message = `${pluralPages(pageCount)}. ${compressionNote}`;
  ctl.onProgress(f);
}

function describeResult(f, stats, compressionNote) {
  const total = f.pages.reduce((sum, p) => sum + p.lines.length, 0);
  const notes = [`${pluralPages(f.pageCount)}, ${total} lines: ${stats.typed} typed and confident, ${stats.handwriting} sent to handwriting models, ${stats.claude} settled by Claude, ${stats.flagged} to check by eye`];
  if (f.skippedPages) notes.push(`${f.skippedPages} rotated page(s) left without text`);
  if (f.apiError) notes.push(`Claude error: ${f.apiError}`);
  if (f.visionError) notes.push(`Vision model could not run: ${f.visionError}`);
  if (compressionNote) notes.push(compressionNote + (f.compressedBytes ? ` (final file ${formatSize(f.output.byteLength)} with text layer)` : ""));
  return notes.join(". ");
}

/**
 * Process one file according to opt (see readOptions in settings.js) and naming (see readNamingOptions).
 * Leaves f.status as DONE, or QUEUED if stopped. Throws on failure; the caller marks the file as errored.
 */
export async function processFile(f, opt, naming, ctl) {
  resetForRun(f); ctl.onProgress(f);
  const run = {
    stats: { typed: 0, handwriting: 0, claude: 0, flagged: 0 }, claudeBudget: CLAUDE_MAX_LINES_PER_FILE, report: { visionFailed: "" },
    claudeLimit: makeLimiter(CLAUDE_MAX_CONCURRENT)
  };
  const pdf = await pdfjsLib.getDocument({ data: f.bytes.slice(0) }).promise;
  const pageCount = pdf.numPages;
  const tess = opt.ocr ? await getTesseract() : null;
  if (opt.ocr && !tess) throw new Error("Tesseract could not start: " + (tesseractError() && tesseractError().message || "unknown error"));
  f.ocrSkipped = !opt.ocr; f.compressedBytes = null; f.originalSize = f.bytes.byteLength;
  const compressedDoc = opt.compress ? await PDFLib.PDFDocument.create() : null;

  const readAhead = tess ? tess.size : 0;   // pages handed to Tesseract beyond the one being finished
  const inFlight = [];                       // pages rendered and queued for Tesseract, oldest first
  const claudeWork = [];
  let pagesDone = 0;

  const finishPage = async page => {
    const tag = `${f.name}, page ${page.n} of ${pageCount}`;
    const { lines, disputed } = await readPage(f, page, opt, tag, run, ctl);
    if (opt.claude.key && disputed.length && !ctl.shouldStop()) claudeWork.push(settleWithClaude(f, disputed, opt, tag, run, ctl));
    f.pages[page.n - 1] = { w: page.canvas.width, h: page.canvas.height, lines: lines.filter(l => !l.discard && l.text) };
    if (f.reviews.some(r => r.page === page.n)) await storePageImage(f, page.n, page.canvas);
    releaseCanvas(page.canvas);
    setProgress(f, ++pagesDone / pageCount, `Page ${pagesDone} of ${pageCount}`, ctl);
  };
  const stop = () => {
    for (const page of inFlight) releaseCanvas(page.canvas);
    f.status = FILE_STATUS.QUEUED; f.message = "Stopped"; ctl.onProgress(f);
  };

  for (let n = 1; n <= pageCount; n++) {
    if (ctl.shouldStop()) { stop(); return; }
    const tag = `${f.name}, page ${n} of ${pageCount}`;
    if (!opt.ocr) setProgress(f, (n - 1) / pageCount, `Page ${n} of ${pageCount}`, ctl);
    reportStatus(`${tag}: rendering`);
    const canvas = await renderPage(pdf, n);
    if (compressedDoc) {
      reportStatus(`${tag}: compressing`);
      const size = (await pdf.getPage(n)).getViewport({ scale: 1 });
      await addCompressedPage(compressedDoc, canvas, size.width, size.height, opt.compression);
    }
    if (!opt.ocr) { releaseCanvas(canvas); continue; }
    inFlight.push(startTesseract(n, canvas, tess, opt));
    if (inFlight.length > readAhead) await finishPage(inFlight.shift());
  }
  while (inFlight.length) {
    if (ctl.shouldStop()) { stop(); return; }
    await finishPage(inFlight.shift());
  }
  if (claudeWork.length) { reportStatus(`${f.name}: waiting for Claude`); await Promise.all(claudeWork); }
  if (ctl.shouldStop()) { stop(); return; }
  run.stats.flagged = f.reviews.filter(r => r.needsCheck).length;
  f.visionError = run.report.visionFailed || null;

  let compressionNote = "";
  if (compressedDoc) {
    reportStatus(`${f.name}: saving compressed pages`);
    const bytes = await compressedDoc.save();
    if (bytes.byteLength < f.originalSize * COMPRESSION_MIN_SAVING) { f.compressedBytes = bytes; compressionNote = `Compressed ${formatSize(f.originalSize)} to ${formatSize(bytes.byteLength)}`; }
    else compressionNote = `Compression would not make this file smaller (${formatSize(f.originalSize)}), so the original pages were kept`;
  }
  if (!opt.ocr) { finishWithoutOcr(f, pageCount, compressionNote, naming, ctl); return; }

  reportStatus(`${f.name}: building PDF`);
  f.output = await buildSearchablePdf(f); f.hasEdits = false; f.pageCount = pageCount; f.nameEdited = false;
  reportStatus(`${f.name}: summarising`);
  await analyseFile(f, naming);
  f.status = FILE_STATUS.DONE; f.progress = 1;
  f.message = describeResult(f, run.stats, compressionNote);
  ctl.onProgress(f);
}
