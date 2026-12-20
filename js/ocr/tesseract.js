// Tesseract: the first reader. Types of text and a confidence per line.
import { reportStatus } from "../events.js";

let worker = null, startError = null;

/** Returns the shared worker, or null (see tesseractError) if it could not start. */
export async function getTesseract() {
  if (worker || startError) return worker;
  try {
    worker = await Tesseract.createWorker("eng", 1, {
      logger: m => { if (m.status && m.status !== "recognizing text") reportStatus("Tesseract: " + m.status + "..."); }
    });
  } catch (e) { startError = e; console.error(e); }
  return worker;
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
