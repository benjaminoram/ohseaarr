// Fixed values shared across modules. Anything tunable lives here, with a name, instead of inline.

export const APP_NAME = "OhSeaArr";

/* ---- external services and libraries ---- */
export const TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";
export const PDFJS_WORKER_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
export const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2023-06-01";
export const DEFAULT_CLAUDE_MODEL = "claude-sonnet-5-5";

/* ---- models ---- */
export const TROCR_BASE_MODEL = "Xenova/trocr-base-handwritten";
// Summary models, tried in turn because a given build can abort inside the WASM runtime on some machines.
export const SUMMARY_MODEL_BUILDS = [
  { id: "onnx-community/Qwen2.5-0.5B-Instruct", dtype: "q8" },
  { id: "onnx-community/Qwen2.5-0.5B-Instruct", dtype: "q4" },
  { id: "HuggingFaceTB/SmolLM2-360M-Instruct", dtype: "q8" }
];
export const VISION_DTYPE_GPU = { embed_tokens: "fp16", vision_encoder: "q4", decoder_model_merged: "q4" };
export const VISION_DTYPE_CPU = { embed_tokens: "q8", vision_encoder: "q8", decoder_model_merged: "q8" };

/* ---- processing status of one file ---- */
export const FILE_STATUS = Object.freeze({ QUEUED: "queued", WORKING: "working", DONE: "done", ERROR: "error" });

/* ---- how a recognised line was obtained / treated (line.work) ---- */
export const LINE_WORK = Object.freeze({
  CONFIDENT: "ok",          // typed line Tesseract is sure about; no handwriting model needed
  DOUBTFUL: "doubt",        // Tesseract found it but is unsure
  INK_REGION: "region"      // ink Tesseract did not detect at all, found by the ink scan
});

/* ---- summary engines (value of the summaryEngine select) ---- */
export const SUMMARY_ENGINE = Object.freeze({ KEYWORDS: "heur", LOCAL_LLM: "llm", CLAUDE: "claude" });

/* ---- OCR tuning ---- */
export const RENDER_MAX_SCALE = 3;                  // pdf.js render scale cap
export const RENDER_MAX_PIXELS = 3200;              // longest page side in pixels
export const VOTE_AGREEMENT = 0.8;                  // similarity at which two readers count as agreeing
export const TESSERACT_TRUSTED_CONFIDENCE = 50;     // Tesseract wins a tie only above this confidence (0-100)
export const CLAUDE_ACCEPT_CONFIDENCE = 0.6;        // below this, a Claude reading is still flagged for checking
export const CLAUDE_BATCH_SIZE = 5;                 // lines per Claude request
export const CLAUDE_MAX_CONCURRENT = 3;             // Claude requests in flight at once
export const CLAUDE_MAX_LINES_PER_FILE = 150;       // cost cap per file
export const CLAUDE_MAX_RETRIES = 3;                // attempts after HTTP 429
export const CLAUDE_RETRY_DELAY_MS = 8000;
export const MODEL_INPUT_MAX_ASPECT = 9;            // wider lines are split into chunks for TrOCR
export const MODEL_CHUNK_ASPECT = 7;
export const MIN_USEFUL_REGION_CHARS = 2;           // ink-region readings with fewer letters/digits are dropped
export const MIN_DISAGREED_REGION_CHARS = 4;

/* ---- parallelism (see planThreads in concurrency.js) ---- */
export const TESSERACT_MAX_WORKERS = 4;             // Tesseract workers, each reading one page at a time
export const MODEL_MAX_WORKERS = 2;                 // single-threaded handwriting-model workers when the page is not cross-origin isolated
export const MODEL_MAX_THREADS = 4;                 // threads for the one model worker when it is
export const TROCR_MAX_NEW_TOKENS = 48;
export const VISION_MAX_NEW_TOKENS = 64;

/* ---- compression presets: [target dpi, JPEG quality] ---- */
export const COMPRESSION_PRESETS = Object.freeze({
  high:  { dpi: 200, quality: 0.8 },
  bal:   { dpi: 150, quality: 0.65 },
  small: { dpi: 110, quality: 0.5 },
  tiny:  { dpi: 90,  quality: 0.4 }
});
export const COMPRESSION_MIN_SAVING = 0.95;         // keep the compressed copy only if under 95% of the original

/* ---- file naming ---- */
export const SUMMARY_WORDS_MIN = 1, SUMMARY_WORDS_MAX = 15, SUMMARY_WORDS_DEFAULT = 5;
export const NAME_MAX_LENGTH = 140;

/* ---- checker panel ---- */
export const CHECKER_ROW_HEIGHT = 38;               // px, virtual list row
export const CHECKER_CONTEXT_OPTIONS = [["0", "Line"], ["1", "±1 line"], ["3", "±3 lines"], ["p", "Page"]];

/* ---- storage ---- */
export const SETTINGS_KEY = "ohseearr-settings-v2";
export const LEGACY_SETTINGS_KEY = "ohseearr-settings-v1";
export const WINDOW_BOUNDS_KEY = "ohseearr-window-v1";       // installed app window size and position
export const WINDOW_MIN_SIZE = Object.freeze({ width: 360, height: 400 }); // px, smallest size restored

/* ---- title bar waves (see ui/waves.js); lengths in px, speeds in px/s ---- */
export const WAVE_COMPONENTS = 4;         // wave trains added together on each row
export const WAVE_SAMPLE_STEP = 3;        // spacing of the points the surface is drawn through
export const WAVE_SPRAY_GRAVITY = 90;     // pull on spray droplets
export const WAVE_SPRAY_MAX = 36;         // droplets alive at once, over both rows
export const WAVE_ROWS = Object.freeze([
  // swell: typical wavelength; speed: how fast a wave of that length travels (longer ones go faster);
  // amp: typical height of one train; steep: height-to-length range; lean: how far tall crests tip forward
  { name: "back",  height: 44, baseline: 28, swell: 170, speed: 15, amp: 3.8, steep: [0.035, 0.05], lean: 0.04, fill: "#c4e0f2" },
  { name: "front", height: 32, baseline: 21, swell: 120, speed: 19, amp: 3.1, steep: [0.035, 0.05], lean: 0.05, fill: "#a8d3ee" }
]);
