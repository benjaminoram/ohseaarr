// Draws the two rows of drifting waves in the title bar. Outlines are generated, not fixed:
// every swell has its own width and height, and some crests curl over into a small hook.
import { WAVE_ROWS, WAVE_TILE_WIDTH, WAVE_CURL_CHANCE } from "../constants.js";

const f = n => +n.toFixed(1);

/** Builds one row's outline as an SVG path that starts and ends at the baseline, so tiles join seamlessly. */
export function wavePath(row, rng = Math.random) {
  // Swell widths vary by up to +-35%, then are scaled so they add up to exactly one tile.
  const raw = [];
  for (let sum = 0; sum < WAVE_TILE_WIDTH; ) { const w = row.swell * (0.65 + rng() * 0.7); raw.push(w); sum += w; }
  const total = raw.reduce((a, b) => a + b, 0);
  const widths = raw.map(w => w * WAVE_TILE_WIDTH / total);
  const y = row.baseline;
  let x = 0, d = `M0 ${y}`;
  for (const w of widths) {
    let a = row.amp * (0.6 + rng() * 0.8);
    if (rng() < WAVE_CURL_CHANCE) {
      a = Math.min(a * 1.35, (y - 4) / 1.2);   // curling crests stand taller; keep the lip inside the row
      // A breaking crest: the face rises, the lip tips forward and down, then rolls back on itself.
      const px = x + w * 0.5, py = y - a;
      d += ` C${f(x + w * 0.2)} ${y} ${f(px - w * 0.14)} ${f(py + a * 0.15)} ${f(px)} ${f(py)}`;
      d += ` C${f(px + w * 0.14)} ${f(py - a * 0.2)} ${f(px + w * 0.28)} ${f(py - a * 0.02)} ${f(px + w * 0.25)} ${f(py + a * 0.4)}`;
      d += ` C${f(px + w * 0.23)} ${f(py + a * 0.58)} ${f(px + w * 0.08)} ${f(py + a * 0.55)} ${f(px + w * 0.09)} ${f(py + a * 0.36)}`;
      d += ` C${f(px + w * 0.12)} ${f(py + a * 0.62)} ${f(x + w * 0.88)} ${y} ${f(x + w)} ${y}`;
    } else {
      const peak = x + w * (0.4 + rng() * 0.2);
      d += ` C${f(x + w * 0.22)} ${y} ${f(peak - w * 0.18)} ${f(y - a)} ${f(peak)} ${f(y - a)}`;
      d += ` C${f(peak + w * 0.18)} ${f(y - a)} ${f(x + w * 0.78)} ${y} ${f(x + w)} ${y}`;
    }
    x += w;
  }
  return d;
}

function waveSvg(row, rng) {
  const d = wavePath(row, rng), h = row.height;
  return `<svg xmlns='http://www.w3.org/2000/svg' width='${WAVE_TILE_WIDTH}' height='${h}' viewBox='0 0 ${WAVE_TILE_WIDTH} ${h}'>`
    + `<path d='${d} V${h} H0Z' fill='${row.fill}'/>`
    + `<path d='${d}' fill='none' stroke='#fff' stroke-opacity='.75' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/></svg>`;
}

export function initWaves(rng = Math.random) {
  const box = document.querySelector(".waves");
  for (const row of WAVE_ROWS) {
    const el = box.querySelector("." + row.name);
    el.style.height = row.height + "px";
    el.style.left = -WAVE_TILE_WIDTH + "px";
    el.style.backgroundSize = `${WAVE_TILE_WIDTH}px ${row.height}px`;
    el.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(waveSvg(row, rng))}")`;
    el.style.animationDuration = WAVE_TILE_WIDTH / row.speed + "s";
    el.style.animationDirection = row.reverse ? "reverse" : "normal";
  }
}
