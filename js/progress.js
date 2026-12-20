// Detailed progress of one file's run: the steps it goes through, how far each has got, and where each page is.
// DOM-free: the pipeline updates a tracker, the card in ui/cards.js draws it.
// Steps run in parallel (Tesseract reads ahead while the handwriting models and Claude work on earlier pages),
// so each step keeps its own count rather than the file having one "current step".

export const STEP = Object.freeze({
  RENDER: "render", TESSERACT: "tesseract", INK: "ink", HANDWRITING: "handwriting", CLAUDE: "claude",
  SAVE: "save", BUILD: "build", SUMMARY: "summary"
});
export const STEP_STATE = Object.freeze({ PENDING: "pending", ACTIVE: "active", DONE: "done" });

/** Where one page is. Pages move through these in order. */
export const PAGE_STATE = Object.freeze({
  WAITING: "waiting", RENDERING: "rendering", TESSERACT: "tesseract", READ: "read", HANDWRITING: "handwriting", DONE: "done"
});
export const PAGE_STATE_LABEL = Object.freeze({
  waiting: "waiting", rendering: "rendering", tesseract: "Tesseract reading", read: "read, waiting for the handwriting step",
  handwriting: "handwriting models reading", done: "done"
});

/**
 * @param o.pageCount number of pages
 * @param o.ocr        Make searchable is on
 * @param o.compress   Compress is on
 * @param o.findInk    the scan for handwriting Tesseract missed is on
 * @param o.claude     a Claude key is set, so disputed lines go to Claude
 * @param o.summaryWeight relative cost of the summary step (a local language model is slow, keywords are instant)
 */
export function createTracker({ pageCount, ocr, compress, findInk, claude, summaryWeight = 1 }, now = Date.now()) {
  const steps = [];
  // total null: the amount of work is not known yet and grows as pages are read (see addWork and closeStep)
  const add = (id, label, unit, weight, total, upstream) =>
    steps.push({ id, label, unit, weight, total, upstream, done: 0, state: STEP_STATE.PENDING, closed: total !== null, counts: {}, readers: {}, note: "" });
  add(STEP.RENDER, compress ? (ocr ? "Render and compress pages" : "Compress pages") : "Render pages", "pages", compress ? 2 : 1, pageCount);
  if (ocr) {
    add(STEP.TESSERACT, "Read typed text (Tesseract)", "pages", 3, pageCount);
    if (findInk) add(STEP.INK, "Look for handwriting Tesseract missed", "pages", 0.5, pageCount);
    add(STEP.HANDWRITING, "Read doubtful lines with handwriting models", "lines", 10, null, findInk ? STEP.INK : STEP.TESSERACT);
    if (claude) add(STEP.CLAUDE, "Ask Claude about disputed lines", "lines", 2, null, "pages");
  }
  if (compress) add(STEP.SAVE, "Save compressed pages", "", 0.5, 1);
  if (ocr) {
    add(STEP.BUILD, "Build the searchable PDF", "", 0.5, 1);
    add(STEP.SUMMARY, "Summarise and suggest a name", "", summaryWeight, 1);
  }
  return { steps, pages: Array(pageCount).fill(PAGE_STATE.WAITING), pageCount, startedAt: now, shown: 0 };
}

export const stepOf = (t, id) => t && t.steps.find(s => s.id === id);

/* ---------- updates (all ignore a missing tracker or a step this run does not have) ---------- */
function settle(s) { if (s.closed && s.done >= s.total) s.state = STEP_STATE.DONE; }

export function startStep(t, id) {
  const s = stepOf(t, id);
  if (s && s.state === STEP_STATE.PENDING) s.state = STEP_STATE.ACTIVE;
}
/** More work found for a step whose total grows (lines to read, lines to ask Claude about). */
export function addWork(t, id, n) {
  const s = stepOf(t, id); if (!s) return;
  s.total = (s.total || 0) + n;
  if (n > 0) startStep(t, id);
}
export function advance(t, id, n = 1) {
  const s = stepOf(t, id); if (!s) return;
  startStep(t, id);
  s.done += n; settle(s);
}
/** No more work will be added: the step is done once what it has is done. */
export function closeStep(t, id) {
  const s = stepOf(t, id); if (!s) return;
  s.closed = true; s.total = s.total || 0; settle(s);
}
/** Finish a one-shot step (build, summary, save). */
export function completeStep(t, id) {
  const s = stepOf(t, id); if (!s) return;
  s.done = s.total = Math.max(1, s.total || 0); s.closed = true; settle(s);
}
/** Count one outcome inside a step, such as "TrOCR small" readings or lines Claude settled. */
export function bump(t, id, key, n = 1) {
  const s = stepOf(t, id); if (s) s.counts[key] = (s.counts[key] || 0) + n;
}
/** Count one reading by a model inside a step ("TrOCR small", "vision model"). */
export function bumpReader(t, id, reader) {
  const s = stepOf(t, id); if (s) s.readers[reader] = (s.readers[reader] || 0) + 1;
}
export function setNote(t, id, note) {
  const s = stepOf(t, id); if (s) s.note = note;
}
export function setPage(t, n, state) {
  if (t && n >= 1 && n <= t.pageCount) t.pages[n - 1] = state;
}

/* ---------- reading ---------- */
const pagesDone = t => t.pages.filter(p => p === PAGE_STATE.DONE).length;

/** How far the upstream work that feeds a growing step has got (0..1). */
function upstreamFraction(t, s) {
  if (s.upstream === "pages") return t.pageCount ? pagesDone(t) / t.pageCount : 1;
  const u = stepOf(t, s.upstream);
  return u && u.total ? Math.min(1, u.done / u.total) : 0;
}

/**
 * Fraction of one step done (0..1). While a step's total is still growing, its final size is projected
 * from how much of the upstream work has been seen, so the fraction does not jump back as work is found.
 */
export function stepFraction(t, s) {
  if (s.state === STEP_STATE.DONE) return 1;
  if (!s.total) return 0;
  let total = s.total;
  if (!s.closed) { const uf = upstreamFraction(t, s); total = uf > 0 ? Math.max(total, total / uf) : total; }
  return Math.min(1, s.done / total);
}

/** Overall fraction done for the file, weighted by each step's rough cost. Never goes backwards. */
export function overallFraction(t) {
  const weight = t.steps.reduce((sum, s) => sum + s.weight, 0);
  const done = t.steps.reduce((sum, s) => sum + s.weight * stepFraction(t, s), 0);
  t.shown = Math.max(t.shown, weight ? done / weight : 0);
  return t.shown;
}

/** Elapsed time and, once there is enough to go on, an estimate of the time left (both in ms; remaining may be null). */
export function timing(t, now = Date.now()) {
  const elapsed = Math.max(0, now - t.startedAt), f = t.shown;
  const remaining = f >= 0.03 && f < 1 && elapsed >= 4000 ? Math.round(elapsed * (1 - f) / f) : null;
  return { elapsed, remaining };
}

/** "12 of 40 pages", "8 of 30 lines so far", "none needed", or "" for one-shot steps. */
export function describeCount(s) {
  if (!s.unit) return "";
  if (s.closed && s.total === 0) return s.state === STEP_STATE.DONE ? "none needed" : "";
  if (s.total === null || (s.total === 0 && !s.closed)) return "";
  return `${s.done} of ${s.total} ${s.unit}${s.closed ? "" : " so far"}`;
}

const listCounts = counts => Object.entries(counts).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(", ");
/** The step's outcomes as one line: "9 agreed, 3 disputed". */
export const describeCounts = s => listCounts(s.counts);
/** The step's readings by model as one line: "12 TrOCR small, 4 TrOCR base". */
export const describeReaders = s => listCounts(s.readers);

/** Page numbers in a given state, as compact ranges: "3-5, 8". */
export function pageRanges(t, state) {
  const out = [];
  for (let i = 0; i < t.pages.length; i++) {
    if (t.pages[i] !== state) continue;
    let j = i; while (j + 1 < t.pages.length && t.pages[j + 1] === state) j++;
    out.push(i === j ? `${i + 1}` : `${i + 1}-${j + 1}`); i = j;
  }
  return out.join(", ");
}
