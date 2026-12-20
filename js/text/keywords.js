// Instant, offline keyword scoring, short titles and extractive summaries. Pure functions.
const STOP_WORDS = new Set("the a an and or of to in on for with at by from is are was were be been being this that these those it its as not no but if then than so such will would can could may might shall should have has had do does did we you they he she i our your their his her them us me my which who whom whose what when where why how all any each other some more most also into over under about after before between through during per via etc please dear regards thank thanks yes sir madam page there here very just only date number ref reference tel phone fax email www http https com january february march april june july august september october november december monday tuesday wednesday thursday friday saturday sunday".split(" "));
function termScores(text) {
  const caps = new Set((text.match(/\b[A-Z][a-z]{2,}\b/g) || []).map(w => w.toLowerCase()));
  const toks = (text.toLowerCase().match(/[a-z][a-z'-]{2,}/g) || []).filter(w => !STOP_WORDS.has(w));
  const freq = new Map(), first = new Map();
  toks.forEach((w, i) => { freq.set(w, (freq.get(w) || 0) + 1); if (!first.has(w)) first.set(w, i); });
  const score = new Map();
  for (const [w, c] of freq) score.set(w, c * (caps.has(w) ? 1.5 : 1) * (first.get(w) < toks.length * 0.25 ? 1.3 : 1));
  return { score, first, caps };
}
export function keywordTitle(text, wordCount) {
  const { score, first, caps } = termScores(text);
  const top = [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, wordCount).map(e => e[0]).sort((a, b) => first.get(a) - first.get(b));
  return top.map(w => caps.has(w) ? w[0].toUpperCase() + w.slice(1) : w).join(" ");
}
export function extractiveSummary(text) {
  const flat = text.replace(/\s+/g, " ").trim();
  const sents = (flat.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || []).map(x => x.trim()).filter(x => x.length > 15);
  if (!sents.length) return flat.slice(0, 300);
  const { score } = termScores(text);
  const ranked = sents.map((t, i) => { const w = (t.toLowerCase().match(/[a-z][a-z'-]{2,}/g) || []); return { i, t, v: w.reduce((a, x) => a + (score.get(x) || 0), 0) / Math.pow(Math.max(w.length, 1), 0.6) }; });
  const pick = ranked.sort((a, b) => b.v - a.v).slice(0, 3).sort((a, b) => a.i - b.i).map(x => x.t).join(" ");
  return pick.length > 450 ? pick.slice(0, 447) + "..." : pick;
}
