// Document title phrase and summary, from one of three engines: keywords, a small local LLM, or Claude.
import { SUMMARY_ENGINE, SUMMARY_MODEL_BUILDS } from "../constants.js";
import { reportStatus } from "../events.js";
import { askClaude } from "../ai/claude.js";
import { getTransformers, downloadReporter } from "../ocr/models.js";
import { keywordTitle, extractiveSummary } from "./keywords.js";

/* ---- local language model ---- */
let generator = null;
let localModelDead = false;   // set after a failure; only a page reload clears it

async function loadGenerator() {
  const tf = await getTransformers();
  const progress = downloadReporter("summary model");
  const errors = [];
  for (const { id, dtype } of SUMMARY_MODEL_BUILDS) {
    const name = id.split("/")[1];
    try {
      reportStatus(`Loading summary model ${name} (${dtype})...`);
      const g = await tf.pipeline("text-generation", id, { dtype, device: "wasm", progress_callback: progress });
      await g([{ role: "user", content: "Say hi." }], { max_new_tokens: 2, do_sample: false });   // fails here, not mid-batch, if the build cannot run
      return g;
    } catch (e) { console.warn("summary model failed", id, dtype, e); errors.push(`${name} ${dtype}: ${(e && e.message || e).toString().slice(0, 60)}`); }
  }
  throw new Error("no local language model build could run here (" + errors.join("; ") + "). Reload the page before trying again");
}
async function askLocalModel(prompt, maxTokens) {
  if (localModelDead) throw new Error("the local language model failed earlier; reload the page to retry");
  if (!generator) { try { generator = await loadGenerator(); } catch (e) { localModelDead = true; throw e; } }
  let out;
  try { out = await generator([{ role: "user", content: prompt }], { max_new_tokens: maxTokens, do_sample: false }); }
  catch (e) { localModelDead = true; generator = null; throw e; }
  const reply = out[0].generated_text;
  return (Array.isArray(reply) ? reply[reply.length - 1].content : String(reply)).trim();
}

/* ---- the two outputs ---- */
const clipWords = (t, n) => t.replace(/["'`\n\r]/g, " ").replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/\s+/).filter(Boolean).slice(0, n).join(" ");
const flatten = text => text.replace(/\s+/g, " ").trim();

async function makeTitle(text, wordCount, { engine, claude }) {
  const flat = flatten(text);
  if (!flat) return "";
  if (engine === SUMMARY_ENGINE.KEYWORDS) return keywordTitle(text, wordCount);
  const q = `Describe this scanned document in exactly ${wordCount} words, as a short file name phrase. Reply with only those words.\n\n`;
  const reply = engine === SUMMARY_ENGINE.CLAUDE ? await askClaude(q + flat.slice(0, 8000), claude) : await askLocalModel(q + flat.slice(0, 3000), wordCount * 3 + 12);
  return clipWords(reply, wordCount);
}
async function makeSummary(text, { engine, claude }) {
  const flat = flatten(text);
  if (!flat) return "";
  if (engine === SUMMARY_ENGINE.KEYWORDS) return extractiveSummary(text);
  const q = "Summarise this scanned document in 2 or 3 sentences. The text came from OCR and may contain errors.\n\n";
  return engine === SUMMARY_ENGINE.CLAUDE ? askClaude(q + flat.slice(0, 12000), claude) : askLocalModel(q + flat.slice(0, 3000), 140);
}

/**
 * Fill file.summary, file.titlePhrase and file.titleWords from file.text.
 * If the chosen engine fails, falls back to the keyword engine and records the reason in file.summaryError.
 * @returns the error message when it fell back, else "".
 */
export async function summariseFile(file, wordCount, engineOptions) {
  let failure = "";
  try {
    file.summary = await makeSummary(file.text, engineOptions);
    file.titlePhrase = await makeTitle(file.text, wordCount, engineOptions);
    file.summaryError = null;
  } catch (e) {
    console.error(e);
    failure = e.message;
    file.summaryError = failure;
    file.summary = extractiveSummary(file.text);
    file.titlePhrase = keywordTitle(file.text, wordCount);
  }
  file.titleWords = wordCount;
  return failure;
}
