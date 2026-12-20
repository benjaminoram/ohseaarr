// Browser-side neural models via transformers.js: TrOCR (handwriting) and a small vision-language model.
import { TRANSFORMERS_URL, VISION_DTYPE_GPU, VISION_DTYPE_CPU } from "../constants.js";
import { reportStatus } from "../events.js";
import { chunkLine, toJpegBlob } from "./image.js";

let transformers = null;              // the loaded transformers.js module
let loading = null;                   // in-flight import, so concurrent callers share one load
const pipelines = new Map();          // model id -> image-to-text pipeline
let vision = null;                    // { id, processor, model }

export function ensureTransformers() {
  if (transformers) return Promise.resolve(transformers);
  if (!loading) {
    loading = (async () => {
      reportStatus("Loading the model runtime...");
      const mod = await import(TRANSFORMERS_URL);
      mod.env.allowLocalModels = false;
      try { const w = mod.env.backends.onnx.wasm; w.proxy = false; w.numThreads = 1; }
      catch (e) { console.warn("Could not tune the WASM backend", e); }
      return (transformers = mod);
    })().finally(() => { loading = null; });
  }
  return loading;
}
/** The loaded transformers.js module, for modules that build their own pipelines (summaries). */
export const getTransformers = ensureTransformers;

/** Download progress reporter for a model, shown in the status line. */
export function downloadReporter(label) {
  return p => {
    if (p.status === "progress" && p.file) reportStatus(`Downloading ${label}: ${p.file.split("/").pop()} ${Math.round(p.progress || 0)}%`);
    else if (p.status === "ready") reportStatus(`${label} ready`);
  };
}

/** Try WebGPU first when asked and available, then fall back to WASM. */
async function withDeviceFallback(wantGpu, what, load) {
  if (wantGpu && navigator.gpu) {
    try { return await load("webgpu"); } catch (e) { console.warn(`WebGPU failed for ${what}, using WASM`, e); }
  }
  return load("wasm");
}

async function getTrocrPipeline(modelId, useWebGpu) {
  if (pipelines.has(modelId)) return pipelines.get(modelId);
  const tf = await ensureTransformers();
  const progress = downloadReporter(modelId.split("/")[1]);
  const pipe = await withDeviceFallback(useWebGpu, modelId, device => tf.pipeline("image-to-text", modelId, { device, progress_callback: progress }));
  pipelines.set(modelId, pipe);
  return pipe;
}

/** Run a model over each chunk of a line image and join the pieces into one string. */
async function readChunks(lineCanvas, readOne) {
  const pieces = [];
  for (const chunk of chunkLine(lineCanvas)) {
    const url = URL.createObjectURL(await toJpegBlob(chunk, 0.92));
    try { pieces.push(await readOne(url)); } finally { URL.revokeObjectURL(url); }
  }
  return pieces.join(" ").replace(/\s+/g, " ").trim();
}

/** Read one cropped line with a TrOCR model. */
export async function readWithTrocr(modelId, lineCanvas, { useWebGpu = false } = {}) {
  const pipe = await getTrocrPipeline(modelId, useWebGpu);
  return readChunks(lineCanvas, async url => ((await pipe(url, { max_new_tokens: 48 }))[0]?.generated_text || "").trim());
}

async function getVisionModel(modelId, useWebGpu) {
  if (vision && vision.id === modelId) return vision;
  const tf = await ensureTransformers();
  const progress = downloadReporter(modelId.split("/")[1]);
  const processor = await tf.AutoProcessor.from_pretrained(modelId, { progress_callback: progress });
  const model = await withDeviceFallback(useWebGpu, modelId, device =>
    tf.AutoModelForVision2Seq.from_pretrained(modelId, { dtype: device === "webgpu" ? VISION_DTYPE_GPU : VISION_DTYPE_CPU, device, progress_callback: progress }));
  return (vision = { id: modelId, processor, model });
}

const VISION_PROMPT = "Transcribe the text in this image exactly, on a single line. Reply with only the text.";

/** Read one cropped line with a small vision-language model. */
export async function readWithVisionModel(modelId, lineCanvas, { useWebGpu = false } = {}) {
  const { processor, model } = await getVisionModel(modelId, useWebGpu);
  const tf = await ensureTransformers();
  return readChunks(lineCanvas, async url => {
    const image = await tf.load_image(url);
    const messages = [{ role: "user", content: [{ type: "image" }, { type: "text", text: VISION_PROMPT }] }];
    const prompt = processor.apply_chat_template(messages, { add_generation_prompt: true });
    const inputs = await processor(prompt, [image], { do_image_splitting: false });
    const ids = await model.generate({ ...inputs, max_new_tokens: 64, do_sample: false });
    const out = processor.batch_decode(ids.slice(null, [inputs.input_ids.dims.at(-1), null]), { skip_special_tokens: true });
    return (out[0] || "").trim();
  });
}
