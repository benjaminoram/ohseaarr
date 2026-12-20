// Writes the invisible text layer over the original (or compressed) pages.
/** Replace characters Helvetica (WinAnsi) cannot encode with close ASCII equivalents; encodeText throws on unsupported ones. */
export function toWinAnsi(s, font) {
  const map = { "\u2019": "'", "\u2018": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-", "\u2014": "-", "\u2026": "...", "\u00a0": " ", "\u2022": "*" };
  let out = "";
  for (const ch of s.replace(/[\u2019\u2018\u201c\u201d\u2013\u2014\u2026\u00a0\u2022]/g, c => map[c])) {
    try { font.encodeText(ch); out += ch; continue; } catch { /* unsupported: try without accents */ }
    const d = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    try { font.encodeText(d); out += d; } catch { out += "?"; }
  }
  return out;
}
/**
 * Build the final PDF: the file's base pages (compressed copy if any, else the original) plus invisible text.
 * Sets file.skippedPages to the number of rotated pages that were left without text.
 */
export async function buildSearchablePdf(file) {
  const doc = await PDFLib.PDFDocument.load((file.base || file.bytes).slice(0), { ignoreEncryption: true });
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const pages = doc.getPages(), canHideText = !!(PDFLib.setTextRenderingMode && PDFLib.TextRenderingMode);
  file.skippedPages = 0;
  file.pages.forEach((pageResult, i) => {
    const page = pages[i]; if (!pageResult || !page) return;
    if (page.getRotation().angle % 360 !== 0) { file.skippedPages++; return; }
    const { width: pw, height: ph } = page.getSize(), kx = pw / pageResult.w, ky = ph / pageResult.h;
    for (const line of pageResult.lines) {
      const t = toWinAnsi(line.text, font).trim(); if (!t) continue;
      const bw = (line.bbox.x1 - line.bbox.x0) * kx, bh = (line.bbox.y1 - line.bbox.y0) * ky;
      const size = Math.max(2, Math.min(72, bh * 1.1, bw / Math.max(0.5, font.widthOfTextAtSize(t, 1))));
      if (canHideText) page.pushOperators(PDFLib.pushGraphicsState(), PDFLib.setTextRenderingMode(PDFLib.TextRenderingMode.Invisible));
      page.drawText(t, { x: line.bbox.x0 * kx, y: ph - line.bbox.y1 * ky + bh * 0.2, size, font, ...(canHideText ? {} : { opacity: 0 }) });
      if (canHideText) page.pushOperators(PDFLib.popGraphicsState());
    }
  });
  doc.setProducer("OhSeaArr");
  return await doc.save();
}
