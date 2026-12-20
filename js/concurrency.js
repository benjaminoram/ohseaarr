// How much work runs at once. Pure helpers, no DOM, so they can be unit tested.
import { TESSERACT_MAX_WORKERS, MODEL_MAX_WORKERS, MODEL_MAX_THREADS } from "./constants.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Logical CPU cores, with a modest guess when the browser will not say. */
export const cpuCores = () => Math.max(1, (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 4);

/**
 * Split the cores between Tesseract and the handwriting models.
 * Tesseract gets about half the cores, one worker each. The models get either one worker with several
 * threads (only possible when the page is cross-origin isolated) or a few single-threaded workers.
 * With WebGPU the GPU does the model work, so one model worker is enough.
 */
export function planThreads({ cores, isolated, webGpu }) {
  const tesseractWorkers = clamp(Math.floor(cores / 2), 1, TESSERACT_MAX_WORKERS);
  // Tesseract is done with a page long before the models are, so the models may use all but one core.
  const modelThreads = isolated ? clamp(cores - 1, 1, MODEL_MAX_THREADS) : 1;
  if (webGpu || isolated) return { tesseractWorkers, modelWorkers: 1, modelThreads };
  return { tesseractWorkers, modelWorkers: clamp(Math.floor(cores / 4), 1, MODEL_MAX_WORKERS), modelThreads: 1 };
}

/** Returns run(task): calls task() with at most `limit` of them running at once, in the order asked. */
export function makeLimiter(limit) {
  let active = 0;
  const waiting = [];
  const next = () => {
    if (active >= limit || !waiting.length) return;
    active++;
    const { task, resolve, reject } = waiting.shift();
    Promise.resolve().then(task).then(resolve, reject).finally(() => { active--; next(); });
  };
  return task => new Promise((resolve, reject) => { waiting.push({ task, resolve, reject }); next(); });
}
