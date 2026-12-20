// Re-encodes rendered pages as JPEG pages in a new PDF.
import { COMPRESSION_PRESETS } from "../constants.js";
import { newCanvas, releaseCanvas, toJpegBlob } from "../ocr/image.js";

/** Add one page, scaled to the preset's dpi, to doc. widthPt/heightPt are the original page size in points. */
export async function addCompressedPage(doc, canvas, widthPt, heightPt, { level, greyscale }) {
  const { dpi, quality } = COMPRESSION_PRESETS[level] || COMPRESSION_PRESETS.bal;
  const k = Math.min(1, (widthPt * dpi / 72) / canvas.width);
  const o = newCanvas(Math.max(1, Math.round(canvas.width * k)), Math.max(1, Math.round(canvas.height * k)));
  const x = o.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, o.width, o.height);
  if (greyscale) x.filter = "grayscale(1)";
  x.imageSmoothingQuality = "high"; x.drawImage(canvas, 0, 0, o.width, o.height);
  const img = await doc.embedJpg(new Uint8Array(await (await toJpegBlob(o, quality)).arrayBuffer()));
  const page = doc.addPage([widthPt, heightPt]); page.drawImage(img, { x: 0, y: 0, width: widthPt, height: heightPt });
  releaseCanvas(o);
}
