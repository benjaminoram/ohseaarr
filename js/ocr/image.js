// Canvas helpers: rendering PDF pages, contrast boost, cropping lines, chunking wide lines.
import { RENDER_MAX_SCALE, RENDER_MAX_PIXELS, MODEL_INPUT_MAX_ASPECT, MODEL_CHUNK_ASPECT } from "../constants.js";

export const newCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
export const releaseCanvas = c => { c.width = c.height = 0; };

export async function renderPage(pdf, pageNumber) {
  const page = await pdf.getPage(pageNumber);
  const v1 = page.getViewport({ scale: 1 });
  const scale = Math.min(RENDER_MAX_SCALE, RENDER_MAX_PIXELS / Math.max(v1.width, v1.height));
  const vp = page.getViewport({ scale });
  const c = newCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
  const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return c;
}
export function boostContrast(c) {
  const o = newCanvas(c.width, c.height);
  const x = o.getContext("2d"); x.filter = "grayscale(1) contrast(1.35) brightness(1.05)"; x.drawImage(c, 0, 0);
  return o;
}
export const toJpegBlob = (c, quality = 0.9) => new Promise(r => c.toBlob(r, "image/jpeg", quality));
/** Crop a text line out of a page canvas, with padding so descenders and ascenders survive. */
export function cropLine(c, bbox, padFrac = 0.3) {
  const lineH = bbox.y1 - bbox.y0, padY = Math.max(5, lineH * padFrac), padX = Math.max(8, lineH * 0.3);
  const sx = Math.max(0, Math.floor(bbox.x0 - padX)), sy = Math.max(0, Math.floor(bbox.y0 - padY));
  const sw = Math.max(1, Math.min(c.width - sx, Math.ceil(bbox.x1 - bbox.x0 + padX * 2)));
  const sh = Math.max(1, Math.min(c.height - sy, Math.ceil(lineH + padY * 2)));
  const o = newCanvas(sw, sh);
  const x = o.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, sw, sh);
  x.drawImage(c, sx, sy, sw, sh, 0, 0, sw, sh);
  return o;
}
/* TrOCR squeezes its input to a square, so very wide lines are cut into chunks at quiet columns. */
export function chunkLine(c) {
  const aspect = c.width / c.height;
  if (aspect <= MODEL_INPUT_MAX_ASPECT) return [c];
  const k = Math.ceil(aspect / MODEL_CHUNK_ASPECT);
  const x = c.getContext("2d", { willReadFrequently: true });
  const d = x.getImageData(0, 0, c.width, c.height).data;
  const col = new Float32Array(c.width);
  for (let yy = 0; yy < c.height; yy++) for (let xx = 0; xx < c.width; xx++) { const i = (yy * c.width + xx) * 4; col[xx] += 255 - (d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114); }
  const cuts = [0];
  for (let i = 1; i < k; i++) {
    const ideal = Math.round(c.width * i / k), r = Math.round(c.width / k / 4);
    let best = ideal, bv = Infinity;
    for (let xx = Math.max(cuts[cuts.length - 1] + 10, ideal - r); xx < Math.min(c.width - 10, ideal + r); xx++) if (col[xx] < bv) { bv = col[xx]; best = xx; }
    cuts.push(best);
  }
  cuts.push(c.width);
  const out = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const w = cuts[i + 1] - cuts[i]; if (w < 6) continue;
    const o = document.createElement("canvas"); o.width = w; o.height = c.height;
    o.getContext("2d").drawImage(c, cuts[i], 0, w, c.height, 0, 0, w, c.height); out.push(o);
  }
  return out;
}

/* ---------- Compression ---------- */
