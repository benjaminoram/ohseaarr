// Runs the handwriting models (TrOCR and the vision-language model) off the page's main thread.
// Messages in:  { id, kind: "init", threads }
//               { id, kind: "trocr" | "vision", modelId, chunks: [{ data, width, height }], useWebGpu }
// Messages out: { type: "status", text }, { type: "activity", key, label, fraction, finished }  and  { type: "done", id, text } / { type: "done", id, error }
// The pool sends a worker one job at a time and waits for its "done" before sending the next.
import { downloadProgress } from "./download-progress.js";
import { TRANSFORMERS_URL, VISION_DTYPE_GPU, VISION_DTYPE_CPU, TROCR_MAX_NEW_TOKENS, VISION_MAX_NEW_TOKENS } from "../constants.js";

let tf = null, threads = 1;
const trocr = new Map();            // model id -> image-to-text pipeline
let vision = null;                  // { id, processor, model }
const failedLoads = new Map();      // model id -> error, so a model that cannot load fails fast afterwards

const status = text => postMessage({ type: "status", text });

async function runtime() {
  if (tf) return tf;
  const mod = await import(TRANSFORMERS_URL);
  mod.env.allowLocalModels = false;
  try { const w = mod.env.backends.onnx.wasm; w.proxy = false; w.numThreads = threads; }
  catch (e) { console.warn("Could not tune the WASM backend", e); }
  return (tf = mod);
}

/** Reports a model download both as status text and as one activity with an overall fraction. */
function downloadReporter(label) {
  const overall = downloadProgress((fraction, finished) =>
    postMessage({ type: "activity", key: "download " + label, label: `Downloading ${label}`, fraction, finished }));
  return p => {
    overall(p);
    if (p.status === "progress" && p.file) status(`Downloading ${label}: ${p.file.split("/").pop()} ${Math.round(p.progress || 0)}%`);
    else if (p.status === "ready") status(`${label} ready`);
  };
}

/** Try WebGPU first when asked and available, then fall back to WASM. */
async function withDeviceFallback(wantGpu, what, load) {
  if (wantGpu && self.navigator.gpu) {
    try { return await load("webgpu"); } catch (e) { console.warn(`WebGPU failed for ${what}, using WASM`, e); }
  }
  return load("wasm");
}

async function loadOnce(modelId, load) {
  if (failedLoads.has(modelId)) throw failedLoads.get(modelId);
  try { return await load(); } catch (e) { failedLoads.set(modelId, e); throw e; }
}

async function getTrocr(modelId, useWebGpu) {
  if (trocr.has(modelId)) return trocr.get(modelId);
  const pipe = await loadOnce(modelId, async () => {
    const t = await runtime();
    const progress = downloadReporter(modelId.split("/")[1]);
    return withDeviceFallback(useWebGpu, modelId, device => t.pipeline("image-to-text", modelId, { device, progress_callback: progress }));
  });
  trocr.set(modelId, pipe);
  return pipe;
}

async function getVision(modelId, useWebGpu) {
  if (vision && vision.id === modelId) return vision;
  return loadOnce(modelId, async () => {
    const t = await runtime();
    const progress = downloadReporter(modelId.split("/")[1]);
    const processor = await t.AutoProcessor.from_pretrained(modelId, { progress_callback: progress });
    const model = await withDeviceFallback(useWebGpu, modelId, device =>
      t.AutoModelForVision2Seq.from_pretrained(modelId, { dtype: device === "webgpu" ? VISION_DTYPE_GPU : VISION_DTYPE_CPU, device, progress_callback: progress }));
    return (vision = { id: modelId, processor, model });
  });
}

const VISION_PROMPT = "Transcribe the text in this image exactly, on a single line. Reply with only the text.";

const toImage = ({ data, width, height }) => new tf.RawImage(new Uint8ClampedArray(data), width, height, 4);

async function readTrocr({ modelId, chunks, useWebGpu }) {
  const pipe = await getTrocr(modelId, useWebGpu);
  const pieces = [];
  for (const c of chunks) pieces.push(((await pipe(toImage(c), { max_new_tokens: TROCR_MAX_NEW_TOKENS }))[0]?.generated_text || "").trim());
  return pieces;
}

async function readVision({ modelId, chunks, useWebGpu }) {
  const { processor, model } = await getVision(modelId, useWebGpu);
  const pieces = [];
  for (const c of chunks) {
    const messages = [{ role: "user", content: [{ type: "image" }, { type: "text", text: VISION_PROMPT }] }];
    const prompt = processor.apply_chat_template(messages, { add_generation_prompt: true });
    const inputs = await processor(prompt, [toImage(c)], { do_image_splitting: false });
    const ids = await model.generate({ ...inputs, max_new_tokens: VISION_MAX_NEW_TOKENS, do_sample: false });
    const out = processor.batch_decode(ids.slice(null, [inputs.input_ids.dims.at(-1), null]), { skip_special_tokens: true });
    pieces.push((out[0] || "").trim());
  }
  return pieces;
}

self.onmessage = async ({ data: job }) => {
  try {
    let text = "";
    if (job.kind === "init") threads = job.threads || 1;
    else {
      await runtime();
      const pieces = job.kind === "vision" ? await readVision(job) : await readTrocr(job);
      text = pieces.join(" ").replace(/\s+/g, " ").trim();
    }
    postMessage({ type: "done", id: job.id, text });
  } catch (e) {
    postMessage({ type: "done", id: job.id, error: (e && e.message) || String(e) });
  }
};
