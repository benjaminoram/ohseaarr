// Browser-side neural models via transformers.js.
// The handwriting readers (TrOCR and a small vision-language model) run in a pool of module workers
// (model-worker.js), so lines are read in parallel and the page stays responsive.
// The summary model still runs on this thread through getTransformers().
import { TRANSFORMERS_URL } from "../constants.js";
import { reportStatus, reportActivity } from "../events.js";
import { downloadProgress } from "./download-progress.js";
import { cpuCores, planThreads } from "../concurrency.js";
import { chunkLine } from "./image.js";

/* ---------- main-thread runtime, for the summary model ---------- */
let transformers = null;              // the loaded transformers.js module
let loading = null;                   // in-flight import, so concurrent callers share one load

export function getTransformers() {
  if (transformers) return Promise.resolve(transformers);
  if (!loading) {
    loading = (async () => {
      reportStatus("Loading the model runtime...");
      const mod = await import(TRANSFORMERS_URL);
      mod.env.allowLocalModels = false;
      // One thread here: several threads would need to block the main thread, which browsers do not allow.
      try { const w = mod.env.backends.onnx.wasm; w.proxy = false; w.numThreads = 1; }
      catch (e) { console.warn("Could not tune the WASM backend", e); }
      return (transformers = mod);
    })().finally(() => { loading = null; });
  }
  return loading;
}

/** Download progress reporter for a model, shown in the status line. */
export function downloadReporter(label) {
  const overall = downloadProgress((fraction, finished) => reportActivity("download " + label, `Downloading ${label}`, fraction, finished));
  return p => {
    overall(p);
    if (p.status === "progress" && p.file) reportStatus(`Downloading ${label}: ${p.file.split("/").pop()} ${Math.round(p.progress || 0)}%`);
    else if (p.status === "ready") reportStatus(`${label} ready`);
  };
}

/* ---------- the worker pool ---------- */
let pool = null;

function createPool(useWebGpu) {
  const isolated = !!self.crossOriginIsolated;
  const plan = planThreads({ cores: cpuCores(), isolated, webGpu: useWebGpu });
  const workers = [], queue = [], firstLoads = new Map();
  let nextId = 1;
  for (let i = 0; i < plan.modelWorkers; i++) {
    const w = new Worker(new URL("./model-worker.js", import.meta.url), { type: "module" });
    const slot = { w, busy: null };
    w.onmessage = ({ data }) => {
      if (data.type === "status") { reportStatus(data.text); return; }
      if (data.type === "activity") { reportActivity(data.key, data.label, data.fraction, data.finished); return; }
      const job = slot.busy;
      if (!job || job.id !== data.id) return;   // e.g. the reply to "init", which is not a queued job
      slot.busy = null;
      if (data.error) job.reject(new Error(data.error)); else job.resolve(data.text);
      pump();
    };
    w.onerror = e => {
      e.preventDefault();
      const job = slot.busy; slot.busy = null;
      if (job) job.reject(new Error("model worker failed: " + (e.message || "could not start")));
      pump();
    };
    w.postMessage({ id: 0, kind: "init", threads: plan.modelThreads });
    workers.push(slot);
  }
  function pump() {
    for (let q = 0; q < queue.length; q++) {
      const job = queue[q];
      const slot = job.only !== undefined ? (workers[job.only].busy ? null : workers[job.only]) : workers.find(s => !s.busy);
      if (!slot) continue;
      queue.splice(q--, 1);
      if (job.skip && job.skip()) { job.resolve(null); continue; }
      slot.busy = job;
      slot.w.postMessage(job.message);
    }
  }
  function enqueue(message, skip, only) {
    return new Promise((resolve, reject) => { queue.push({ id: message.id, message: { ...message }, skip, only, resolve, reject }); pump(); });
  }
  /**
   * Queue one reading. The first use of a model runs on worker 0 alone, so its files download once;
   * the other workers then load it from the browser's cache. The vision model only ever runs on worker 0.
   */
  async function run(message, skip) {
    message.id = nextId++;
    if (message.kind === "vision" || workers.length === 1) return enqueue(message, skip, 0);
    const key = message.kind + " " + message.modelId;
    if (!firstLoads.has(key)) {
      const first = enqueue(message, skip, 0);
      firstLoads.set(key, first.catch(() => {}));
      return first;
    }
    await firstLoads.get(key);
    return enqueue(message, skip);
  }
  const terminate = () => { for (const s of workers) s.w.terminate(); for (const j of queue) j.reject(new Error("model workers restarted")); };
  return { key: `${plan.modelWorkers}x${plan.modelThreads}`, run, terminate, size: workers.length };
}

function getPool(useWebGpu) {
  const isolated = !!self.crossOriginIsolated;
  const plan = planThreads({ cores: cpuCores(), isolated, webGpu: useWebGpu });
  if (pool && pool.key !== `${plan.modelWorkers}x${plan.modelThreads}`) { pool.terminate(); pool = null; }
  return pool || (pool = createPool(useWebGpu));
}

/* ---------- reading lines ---------- */
/** Pixels of each chunk of a cropped line, ready to send to a worker. Make once per line, reuse for every model. */
export function lineChunks(lineCanvas) {
  return chunkLine(lineCanvas).map(c => {
    const { data, width, height } = c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
    return { data, width, height };
  });
}

/**
 * Read one line with a TrOCR model. chunks come from lineChunks().
 * Resolves to the text, or to null when skip() said to drop the job before it started (the user pressed Stop).
 */
export const readWithTrocr = (modelId, chunks, { useWebGpu = false, skip } = {}) =>
  getPool(useWebGpu).run({ kind: "trocr", modelId, chunks, useWebGpu }, skip);

/** Read one line with the small vision-language model. Same contract as readWithTrocr. */
export const readWithVisionModel = (modelId, chunks, { useWebGpu = false, skip } = {}) =>
  getPool(useWebGpu).run({ kind: "vision", modelId, chunks, useWebGpu }, skip);
