// Settings: reading the form into plain option objects, and saving/restoring it in localStorage.
import { $ } from "./dom.js";
import { SETTINGS_KEY, LEGACY_SETTINGS_KEY, DEFAULT_CLAUDE_MODEL } from "./constants.js";
import { resolveClaudeModel } from "./ai/claude.js";
import { nameParts } from "./naming.js";

/** Form controls whose value is saved. Keys are the HTML ids. */
const SAVED_FIELD_IDS = [
  "doubtThreshold", "firstPassModel", "visionModelId", "claudeModel", "askBaseModel", "useVision", "findMissedInk",
  "boostContrast", "useWebGpu", "nameSeparator", "dateOrder", "summaryEngine", "rememberKey", "taskOcr", "taskCompress",
  "compressLevel", "compressGrey"
];
/** Saved-settings ids from before the descriptive renames. */
const LEGACY_FIELD_IDS = {
  thr: "doubtThreshold", m1: "firstPassModel", vlmid: "visionModelId", cmodel: "claudeModel", useBase: "askBaseModel", vlm: "useVision",
  detect: "findMissedInk", enh: "boostContrast", gpu: "useWebGpu", sep: "nameSeparator", dmy: "dateOrder", engine: "summaryEngine",
  rememberKey: "rememberKey", doOcr: "taskOcr", doComp: "taskCompress", cpreset: "compressLevel", cgray: "compressGrey"
};

/** Preferences of the check panel, kept here so they are saved with everything else. */
export const checkerPrefs = { context: "1", showNeighbourText: true };

/* ---- reading the form ---- */
export function readOptions() {
  return {
    ocr: $("taskOcr").checked,
    compress: $("taskCompress").checked,
    compression: { level: $("compressLevel").value, greyscale: $("compressGrey").checked },
    doubtThreshold: +$("doubtThreshold").value,
    firstPassModel: $("firstPassModel").value,
    askBaseModel: $("askBaseModel").checked,
    findMissedInk: $("findMissedInk").checked,
    boostContrast: $("boostContrast").checked,
    useVision: $("useVision").checked,
    visionModelId: $("visionModelId").value,
    useWebGpu: $("useWebGpu").checked,
    claude: readClaudeOptions()
  };
}
export const readClaudeOptions = () => ({ key: $("claudeKey").value.trim(), model: resolveClaudeModel($("claudeModel").value) });
export const readNamingOptions = () => ({
  separator: $("nameSeparator").value,
  dayFirst: $("dateOrder").value === "dmy",
  engine: { engine: $("summaryEngine").value, claude: readClaudeOptions() }
});

/* ---- saving ---- */
let saveTimer = 0;
export function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const fields = {};
      for (const id of SAVED_FIELD_IDS) { const el = $(id); fields[id] = el.type === "checkbox" ? el.checked : el.value; }
      const data = { version: 2, fields, nameParts: nameParts.map(p => ({ id: p.id, on: p.on, words: p.words })), checker: { ...checkerPrefs } };
      if ($("rememberKey").checked) data.claudeKey = $("claudeKey").value;
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(data));
    } catch (e) { console.warn("Could not save settings", e); }
  }, 250);
}
export function clearSavedSettings() {
  try { localStorage.removeItem(SETTINGS_KEY); localStorage.removeItem(LEGACY_SETTINGS_KEY); } catch (e) { console.warn("Could not clear settings", e); }
}

/* ---- restoring ---- */
function loadStored() {
  try {
    const current = localStorage.getItem(SETTINGS_KEY);
    if (current) return JSON.parse(current) || {};
    const old = localStorage.getItem(LEGACY_SETTINGS_KEY);
    return old ? upgradeV1(JSON.parse(old) || {}) : {};
  } catch (e) { console.warn("Could not read saved settings", e); return {}; }
}
function upgradeV1(old) {
  const fields = {};
  for (const [oldId, value] of Object.entries(old.f || {})) if (LEGACY_FIELD_IDS[oldId]) fields[LEGACY_FIELD_IDS[oldId]] = value;
  return {
    fields, claudeKey: old.key, checker: { context: old.ckCtx, showNeighbourText: old.ckText },
    nameParts: (old.parts || []).map(p => ({ id: p.id, on: p.on, words: p.n }))
  };
}

/** Put saved values into the form, the name parts and the checker preferences. */
export function restoreSettings() {
  const saved = loadStored();
  for (const id of SAVED_FIELD_IDS) {
    const el = $(id), value = (saved.fields || {})[id];
    if (!el || value === undefined) continue;
    if (el.type === "checkbox") el.checked = !!value; else el.value = value;
  }
  $("doubtThresholdOut").textContent = $("doubtThreshold").value;
  if ($("rememberKey").checked && typeof saved.claudeKey === "string") $("claudeKey").value = saved.claudeKey;
  if (!$("claudeModel").value) $("claudeModel").value = DEFAULT_CLAUDE_MODEL;

  if (Array.isArray(saved.nameParts)) {
    const byId = Object.fromEntries(nameParts.map(p => [p.id, p]));
    const order = saved.nameParts.map(x => x.id).filter(id => byId[id]);
    const next = [...order.map(id => byId[id]), ...nameParts.filter(p => !order.includes(p.id))];
    nameParts.splice(0, nameParts.length, ...next);
    for (const sp of saved.nameParts) { const p = byId[sp.id]; if (p) { p.on = !!sp.on; if (sp.words !== undefined) p.words = sp.words; } }
  }
  const c = saved.checker || {};
  if (typeof c.context === "string") checkerPrefs.context = c.context;
  if (typeof c.showNeighbourText === "boolean") checkerPrefs.showNeighbourText = c.showNeighbourText;
}
