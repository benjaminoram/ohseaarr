// Anthropic Messages API, called straight from the browser with the user's own key.
import { ANTHROPIC_MESSAGES_URL, ANTHROPIC_VERSION, DEFAULT_CLAUDE_MODEL, CLAUDE_MAX_RETRIES, CLAUDE_RETRY_DELAY_MS } from "../constants.js";
import { sleep } from "../events.js";

export const resolveClaudeModel = name => (name || "").trim() || DEFAULT_CLAUDE_MODEL;

/** POST one request and return the text of the reply. Retries a bounded number of times on HTTP 429. */
async function sendMessage({ key, model, maxTokens, content }) {
  if (!key) throw new Error("no Claude key entered");
  const body = JSON.stringify({ model: resolveClaudeModel(model), max_tokens: maxTokens, messages: [{ role: "user", content }] });
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(ANTHROPIC_MESSAGES_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": ANTHROPIC_VERSION, "anthropic-dangerous-direct-browser-access": "true" },
      body
    });
    if (res.status === 429 && attempt < CLAUDE_MAX_RETRIES) { await sleep(CLAUDE_RETRY_DELAY_MS); continue; }
    if (!res.ok) throw new Error("Claude API " + res.status + ": " + (await res.text()).slice(0, 200));
    return ((await res.json()).content || []).map(c => c.text || "").join("").trim();
  }
}

/** Free-text question (summaries and titles). */
export const askClaude = (prompt, { key, model }) => sendMessage({ key, model, maxTokens: 400, content: prompt });

const JUDGE_INTRO = `You are settling disagreements between OCR readers on scanned documents that mix typed and handwritten text and are often poor quality. Below are cropped line images in order, each with the candidate readings and the lines above and below. Read the text from the image itself; treat the candidates and neighbours only as hints about vocabulary and context, and trust the image where it clearly disagrees. Keep original spelling, punctuation and capitalisation. Do not correct the writer's mistakes or invent words. Write [?] for any word you cannot read.\nReturn only JSON: {"lines":[{"n":1,"text":"...","confidence":0.0}]}, one entry per image, confidence between 0 and 1.`;

/**
 * Ask Claude to settle disputed lines.
 * @param items [{ cands:[{src,text}], above, below, crop:canvas }]
 * @returns [{ n, text, confidence }] where n is the 1-based index into items
 */
export async function judgeDisputedLines(items, { key, model }) {
  const content = [{ type: "text", text: JUDGE_INTRO }];
  items.forEach((it, k) => {
    content.push({ type: "text", text: `Image ${k + 1}. Candidates: ${it.cands.map(c => `${c.src}: "${c.text}"`).join("; ")}. Line above: "${it.above}". Line below: "${it.below}".` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: it.crop.toDataURL("image/jpeg", 0.9).split(",")[1] } });
  });
  const text = await sendMessage({ key, model, maxTokens: 1500, content });
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  return JSON.parse(text.slice(a, b + 1)).lines || [];
}
