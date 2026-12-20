// Pure text comparison and voting between the readers. No DOM, no network.
import { VOTE_AGREEMENT, TESSERACT_TRUSTED_CONFIDENCE } from "../constants.js";

export const normalise = s => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Levenshtein edit distance. */
export function editDistance(a, b) {
  if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** 0..1 similarity of two readings, ignoring case and punctuation. */
export function similarity(a, b) {
  const x = normalise(a), y = normalise(b), longest = Math.max(x.length, y.length);
  return longest ? 1 - editDistance(x, y) / longest : 1;
}

/**
 * Choose one reading from several.
 * @param {{src:string,text:string,conf?:number}[]} candidates
 * @returns {{text:string, agreed:boolean, how:string}}
 */
export function vote(candidates) {
  const c = candidates.filter(x => normalise(x.text).length > 0);
  if (!c.length) return { text: "", agreed: false, how: "no reading" };
  if (c.length === 1) return { text: c[0].text, agreed: false, how: "single reader" };
  let bestPair = [0, 1], bestScore = -1;
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
    const s = similarity(c[i].text, c[j].text);
    if (s > bestScore) { bestScore = s; bestPair = [i, j]; }
  }
  const pair = bestPair.map(i => c[i]);
  const trustedTesseract = pair.find(x => x.src === "Tesseract" && x.conf >= TESSERACT_TRUSTED_CONFIDENCE);
  const pick = trustedTesseract || pair.find(x => x.src !== "Tesseract") || pair[0];
  if (bestScore >= VOTE_AGREEMENT) return { text: pick.text, agreed: true, how: "readers agree" };
  // no agreement: the reading most similar to all the others (medoid)
  const totals = c.map((x, i) => c.reduce((sum, y, j) => sum + (i === j ? 0 : similarity(x.text, y.text)), 0));
  return { text: c[totals.indexOf(Math.max(...totals))].text, agreed: false, how: "best of disagreeing readers" };
}
