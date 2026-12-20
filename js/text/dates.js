// Finding a date in OCR text. Pure functions.
const MONTH = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MON_RE = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
export function validDate(y, m, d) { if (y < 100) y += y <= 69 ? 2000 : 1900; if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null; return { y, m, d }; }
/** First date in the text as YYYY-MM-DD, or "". Numeric dates read day-first when dayFirst is true. */
export function findDate(text, dayFirst) {
  const hits = [], add = (idx, v) => { if (v) hits.push({ idx, ...v }); };
  let m;
  const iso = /\b(19\d{2}|20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})\b/g;
  while ((m = iso.exec(text))) add(m.index, validDate(+m[1], +m[2], +m[3]));
  const dm = new RegExp("\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(" + MON_RE + ")[a-z]*\\.?,?\\s+(\\d{4})\\b", "gi");
  while ((m = dm.exec(text))) add(m.index, validDate(+m[3], MONTH[m[2].slice(0, 3).toLowerCase()], +m[1]));
  const md = new RegExp("\\b(" + MON_RE + ")[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b", "gi");
  while ((m = md.exec(text))) add(m.index, validDate(+m[3], MONTH[m[1].slice(0, 3).toLowerCase()], +m[2]));
  const num = /\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})\b/g;
  while ((m = num.exec(text))) {
    const a = +m[1], b = +m[2]; let d, mo;
    if (a > 12) { d = a; mo = b; } else if (b > 12) { mo = a; d = b; } else if (dayFirst) { d = a; mo = b; } else { mo = a; d = b; }
    add(m.index, validDate(+m[3], mo, d));
  }
  if (!hits.length) return "";
  hits.sort((a, b) => a.idx - b.idx);
  const first = hits[0];
  const pad = n => String(n).padStart(2, "0");
  return `${first.y}-${pad(first.m)}-${pad(first.d)}`;
}
