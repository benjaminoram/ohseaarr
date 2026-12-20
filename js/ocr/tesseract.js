// Tesseract: the first reader. Types of text and a confidence per line.
// Several workers share the pages through Tesseract's scheduler, so pages are read in parallel.
import { reportStatus, reportActivity } from "../events.js";
import { cpuCores, planThreads } from "../concurrency.js";

let pool = null, starting = null, startError = null;

const createOne = () => Tesseract.createWorker("eng", 1, {
  logger: m => {
    if (!m.status || m.status === "recognizing text") return;
    reportStatus("Tesseract: " + m.status + "...");
    reportActivity("tesseract", "Starting Tesseract: " + m.status, typeof m.progress === "number" ? m.progress : null);
  }
});

async function startPool() {
  const { tesseractWorkers } = planThreads({ cores: cpuCores(), isolated: false, webGpu: false });
  const scheduler = Tesseract.createScheduler();
  // The first worker starts alone so the language data downloads once; the rest load it from the browser's cache.
  scheduler.addWorker(await createOne());
  const rest = await Promise.allSettled(Array.from({ length: tesseractWorkers - 1 }, createOne));
  for (const r of rest) if (r.status === "fulfilled") scheduler.addWorker(r.value); else console.warn("Extra Tesseract worker did not start", r.reason);
  const size = scheduler.getNumWorkers();
  reportActivity("tesseract", "Tesseract ready", 1, true);
  return {
    size,
    /** Same arguments as worker.recognize; queued until a worker is free. */
    recognize: (image, options, output) => scheduler.addJob("recognize", image, options, output)
  };
}

/** Returns the shared pool ({ size, recognize }), or null (see tesseractError) if no worker could start. */
export async function getTesseract() {
  if (pool || startError) return pool;
  if (!starting) starting = startPool().then(p => { pool = p; }, e => { startError = e; console.error(e); })
    .finally(() => { starting = null; reportActivity("tesseract", "", 1, true); });
  await starting;
  return pool;
}
export const tesseractError = () => startError;

/** Normalise Tesseract output to [{ text, conf, bbox, minWord }]. */
export function extractLines(data) {
  let lines = data.lines;
  if (!lines && data.blocks) { lines = []; for (const b of data.blocks) for (const p of b.paragraphs || []) for (const l of p.lines || []) lines.push(l); }
  return (lines || []).map(l => ({
    text: (l.text || "").replace(/\s+/g, " ").trim(), conf: l.confidence, bbox: l.bbox,
    minWord: Math.min(100, ...(l.words || []).filter(w => (w.text || "").trim().length > 1).map(w => w.confidence))
  })).filter(l => l.text && l.bbox);
}

/** A typed line is doubtful when Tesseract is unsure of it, of one word in it, or it looks like junk. */
export function isDoubtful(line, threshold) {
  const junkShare = (line.text.match(/[^A-Za-z0-9\s.,;:'"()\-]/g) || []).length / line.text.length;
  return line.conf < threshold || line.minWord < threshold * 0.5 || junkShare > 0.3;
}
