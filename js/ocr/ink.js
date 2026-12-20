// Finds handwriting that Tesseract skipped: thresholds the page, removes rules, masks known text, groups ink into line boxes.
export function findInkRegions(canvas, knownBoxes) {
  const W = 1000, k = W / canvas.width, H = Math.max(1, Math.round(canvas.height * k));
  const o = document.createElement("canvas"); o.width = W; o.height = H;
  const x = o.getContext("2d", { willReadFrequently: true }); x.fillStyle = "#fff"; x.fillRect(0, 0, W, H); x.drawImage(canvas, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data, N = W * H, g = new Uint8Array(N), hist = new Uint32Array(256);
  for (let i = 0; i < N; i++) { const v = (d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114) | 0; g[i] = v; hist[v]++; }
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let wB = 0, sB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = N - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; thr = t; } }
  thr = Math.min(thr, 175);
  const ink = new Uint8Array(N); for (let i = 0; i < N; i++) ink[i] = g[i] < thr ? 1 : 0;
  // remove long rules and borders
  for (let y = 0; y < H; y++) { let s = -1; for (let xx = 0; xx <= W; xx++) { const on = xx < W && ink[y * W + xx]; if (on && s < 0) s = xx; if (!on && s >= 0) { if (xx - s > W * 0.3) ink.fill(0, y * W + s, y * W + xx); s = -1; } } }
  for (let xx = 0; xx < W; xx++) { let s = -1; for (let y = 0; y <= H; y++) { const on = y < H && ink[y * W + xx]; if (on && s < 0) s = y; if (!on && s >= 0) { if (y - s > H * 0.2) for (let q = s; q < y; q++) ink[q * W + xx] = 0; s = -1; } } }
  // mask what Tesseract already covers
  for (const b of knownBoxes) { const x0 = Math.max(0, Math.floor(b.x0 * k) - 4), x1 = Math.min(W, Math.ceil(b.x1 * k) + 4), y0 = Math.max(0, Math.floor(b.y0 * k) - 3), y1 = Math.min(H, Math.ceil(b.y1 * k) + 3); for (let y = y0; y < y1; y++) ink.fill(0, y * W + x0, y * W + x1); }
  // horizontal run smoothing joins letters and words into line blobs
  const G = Math.round(W * 0.03), sm = new Uint8Array(ink);
  for (let y = 0; y < H; y++) { let last = -1; for (let xx = 0; xx < W; xx++) if (ink[y * W + xx]) { if (last >= 0 && xx - last <= G) sm.fill(1, y * W + last, y * W + xx); last = xx; } }
  // connected components
  const seen = new Uint8Array(N), stack = new Int32Array(N), boxes = [];
  for (let s = 0; s < N; s++) {
    if (!sm[s] || seen[s]) continue;
    let sp = 0, x0 = W, x1 = 0, y0 = H, y1 = 0, area = 0, inkN = 0; stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const p = stack[--sp], py = (p / W) | 0, px = p - py * W; area++; inkN += ink[p];
      if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
      if (px > 0 && sm[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
      if (px < W - 1 && sm[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
      if (py > 0 && sm[p - W] && !seen[p - W]) { seen[p - W] = 1; stack[sp++] = p - W; }
      if (py < H - 1 && sm[p + W] && !seen[p + W]) { seen[p + W] = 1; stack[sp++] = p + W; }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (inkN < 80 || w < W * 0.03 || h < 8) continue;
    if (h <= 80) { if (area / (w * h) > 0.9 && h > 20) continue; boxes.push({ x0, y0, x1, y1 }); continue; }
    // tall blob: split into lines at quiet rows
    const rows = new Float32Array(h);
    for (let y = y0; y <= y1; y++) { let c = 0; for (let xx = x0; xx <= x1; xx++) c += ink[y * W + xx]; rows[y - y0] = c; }
    const sr = rows.map((_, i) => (rows[Math.max(0, i - 1)] + rows[i] + rows[Math.min(h - 1, i + 1)]) / 3);
    const mx = Math.max(...sr), cut = mx * 0.12; let a = -1;
    for (let i = 0; i <= h; i++) {
      const on = i < h && sr[i] > cut;
      if (on && a < 0) a = i;
      if (!on && a >= 0) {
        if (i - a >= 8 && i - a <= 90) {
          let bx0 = W, bx1 = 0;
          for (let y = y0 + a; y < y0 + i; y++) for (let xx = x0; xx <= x1; xx++) if (ink[y * W + xx]) { if (xx < bx0) bx0 = xx; if (xx > bx1) bx1 = xx; }
          if (bx1 - bx0 > W * 0.03) boxes.push({ x0: bx0, y0: y0 + a, x1: bx1, y1: y0 + i - 1 });
        }
        a = -1;
      }
    }
  }
  return boxes.map(b => ({ x0: b.x0 / k, y0: b.y0 / k, x1: (b.x1 + 1) / k, y1: (b.y1 + 1) / k }));
}

