// Output file names: which parts, in what order, joined how. No DOM access.
import { NAME_MAX_LENGTH, SUMMARY_WORDS_MIN, SUMMARY_WORDS_MAX, SUMMARY_WORDS_DEFAULT } from "./constants.js";

export const NAME_PART = Object.freeze({ ORIGINAL: "orig", DATE: "date", SUMMARY: "sum", PAGES: "pages" });

/** The name parts, in order. The tile UI and saved settings edit this array in place. */
export const nameParts = [
  { id: NAME_PART.ORIGINAL, label: "Original file name", on: false },
  { id: NAME_PART.DATE, label: "Date found in the content (YYYY-MM-DD)", on: true },
  { id: NAME_PART.SUMMARY, label: "word summary", on: true, words: SUMMARY_WORDS_DEFAULT },
  { id: NAME_PART.PAGES, label: "Total number of pages", on: false }
];

export const summaryPart = () => nameParts.find(p => p.id === NAME_PART.SUMMARY);
export const summaryWordCount = () => Math.max(SUMMARY_WORDS_MIN, Math.min(SUMMARY_WORDS_MAX, parseInt(summaryPart().words, 10) || SUMMARY_WORDS_DEFAULT));

/** Keep letters, digits, spaces and . _ - only. */
export const safeName = t => t.replace(/[^\p{L}\p{N} ._-]/gu, "").replace(/\s+/g, " ").replace(/^[. ]+/, "").trim().slice(0, NAME_MAX_LENGTH);

const stripPdf = name => name.replace(/\.pdf$/i, "");

/**
 * Suggested name (without .pdf) for a file.
 * @param file { name, date, titlePhrase, pageCount, ocrSkipped }
 * @param separator the string between parts
 */
export function composeName(file, separator) {
  const innerSeparator = separator === " - " ? " " : separator;
  const base = stripPdf(file.name), bits = [];
  if (file.ocrSkipped) return safeName(base + " compressed") || "compressed";
  for (const p of nameParts) {
    if (!p.on) continue;
    if (p.id === NAME_PART.ORIGINAL) bits.push(base);
    if (p.id === NAME_PART.DATE) bits.push(file.date || "undated");
    if (p.id === NAME_PART.SUMMARY) bits.push(file.titlePhrase ? file.titlePhrase.split(/\s+/).join(innerSeparator) : "no summary");
    if (p.id === NAME_PART.PAGES) bits.push(file.pageCount ? `${file.pageCount}${innerSeparator}page${file.pageCount === 1 ? "" : "s"}` : "pages");
  }
  let name = safeName(bits.join(separator)) || base;
  if (name === base) name += " searchable";
  return name;
}

/** The name used when downloading: the user's edit if any, else the suggestion. */
export const downloadName = file => (safeName(stripPdf(file.exportName || stripPdf(file.name) + " searchable")) || "scan") + ".pdf";
