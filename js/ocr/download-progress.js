// Turns transformers.js progress_callback events for one model into one overall download fraction.
// A model is several files downloaded together; the fraction is bytes loaded over bytes expected across them.
// No imports and no DOM, so both the page and the model worker can use it.

/**
 * @param emit (fraction, finished) => void; fraction is 0..1, or null before any size is known
 * @returns a progress_callback for transformers.js
 */
export function downloadProgress(emit) {
  const files = new Map();   // file -> { loaded, total }
  let finished = false;
  return p => {
    if (finished || !p) return;
    if (p.status === "ready") { finished = true; emit(1, true); return; }
    if (!p.file) return;
    const f = files.get(p.file) || { loaded: 0, total: 0 };
    if (p.status === "progress") {
      if (p.total) { f.total = p.total; f.loaded = p.loaded ?? p.total * (p.progress || 0) / 100; }
    } else if (p.status === "done") f.loaded = f.total;
    files.set(p.file, f);
    let loaded = 0, total = 0;
    for (const x of files.values()) { loaded += x.loaded; total += x.total; }
    emit(total ? Math.min(1, loaded / total) : null, false);
  };
}
