// Draws the two rows of waves in the title bar and animates them. Swells travel along the row; each one
// has its own life cycle: it rises, then either subsides or steepens, curls over and crashes.
import { WAVE_ROWS, WAVE_BREAK_CHANCE } from "../constants.js";

const f = n => +n.toFixed(1);
const ease = s => s * s * (3 - 2 * s);
const clamp01 = s => Math.min(1, Math.max(0, s));
const MIN_H = 0.15;          // height of a swell at the start and end of its cycle, as a share of its full height
const RISE_END = 0.45, BREAK_END = 0.78;

/** Shape of a swell at phase p (0 to 1): height share h, crest position pk along its width, curl amount c (0 to 1). */
export function swellProfile(p, breaks) {
  if (!breaks) return { h: MIN_H + (1 - MIN_H) * Math.sin(Math.PI * p), pk: 0.58, c: 0 };
  if (p < RISE_END) { const s = p / RISE_END; return { h: MIN_H + (1 - MIN_H) * ease(s), pk: 0.58 + 0.04 * s * s, c: 0 }; }
  if (p < BREAK_END) { const s = (p - RISE_END) / (BREAK_END - RISE_END); return { h: 1 - 0.15 * s, pk: 0.62 + 0.06 * s, c: ease(clamp01(s * 1.4)) }; }
  const s = (p - BREAK_END) / (1 - BREAK_END), e = ease(s);
  return { h: 0.85 + (MIN_H - 0.85) * e, pk: 0.68 + (0.58 - 0.68) * e + 0.12 * Math.sin(Math.PI * s), c: 1 - ease(clamp01((s - 0.35) / 0.65)) };
}

/** Path segment for one swell starting at (x0, y) and ending at (x0 + w, y). X maps row coordinates to screen. */
export function swellSegment(x0, w, y, amp, p, breaks, X = v => v) {
  const { h: hs, pk, c } = swellProfile(p, breaks), h = amp * hs, py = y - h, px = x0 + w * pk;
  const P = (u, v) => `${f(X(u))} ${f(v)}`;
  if (c < 0.04) {
    return ` C${P(x0 + w * 0.22, y)} ${P(px - w * 0.18, py)} ${P(px, py)} C${P(px + w * 0.18, py)} ${P(x0 + w * 0.78, y)} ${P(x0 + w, y)}`;
  }
  // Breaking: the face rises, the lip tips forward and down, then rolls back on itself.
  return ` C${P(x0 + w * 0.2, y)} ${P(px - w * 0.14, py + h * 0.15)} ${P(px, py)}`
    + ` C${P(px + w * 0.14 * c, py - h * 0.2 * c)} ${P(px + w * 0.28 * c, py - h * 0.02 * c)} ${P(px + w * 0.25 * c, py + h * 0.4 * c)}`
    + ` C${P(px + w * 0.23 * c, py + h * 0.58 * c)} ${P(px + w * 0.08 * c, py + h * 0.55 * c)} ${P(px + w * 0.09 * c, py + h * 0.36 * c)}`
    + ` C${P(px + w * 0.12 * c, py + h * 0.62)} ${P(x0 + w * 0.88, y)} ${P(x0 + w, y)}`;
}

function newSwell(row, rng) {
  const period = row.period[0] + rng() * (row.period[1] - row.period[0]);
  return { x: 0, w: row.swell * (0.65 + rng() * 0.7), age: rng() * period, period, ...roll(row, rng) };
}
function roll(row, rng) {   // a fresh size and fate for the next cycle
  return { amp: Math.min(row.amp * (0.6 + rng() * 0.8) * 1.35, (row.baseline - 3) / 1.3), breaks: rng() < WAVE_BREAK_CHANCE };
}

/** Moves a row's swells on by dt seconds, adding and dropping swells so the row always covers width vw. */
export function advanceRow(state, row, dt, vw, rng = Math.random) {
  const margin = row.swell * 1.5, swells = state.swells;
  for (const s of swells) {
    s.x += row.speed * dt; s.age += dt;
    if (s.age >= s.period) { s.age -= s.period; Object.assign(s, roll(row, rng)); }
  }
  while (!swells.length || swells[0].x > -margin) {
    const s = newSwell(row, rng); s.x = (swells.length ? swells[0].x : 0) - s.w; swells.unshift(s);
  }
  while (swells.length > 1 && swells[swells.length - 1].x > vw + margin) swells.pop();
  for (let last = swells.at(-1); last.x + last.w < vw + margin; last = swells.at(-1)) {
    const s = newSwell(row, rng); s.x = last.x + last.w; swells.push(s);
  }
}

export function rowPath(state, row, vw) {
  const X = row.reverse ? v => vw - v : v => v, y = row.baseline, first = state.swells[0];
  let d = `M${f(X(first.x))} ${y}`;
  for (const s of state.swells) d += swellSegment(s.x, s.w, y, s.amp, s.age / s.period, s.breaks, X);
  const last = state.swells[state.swells.length - 1];
  return { d, closed: `${d} V${row.height} H${f(X(first.x))} Z`, end: last.x + last.w };
}

export function initWaves(rng = Math.random) {
  const box = document.querySelector(".waves"), NS = "http://www.w3.org/2000/svg";
  const rows = WAVE_ROWS.map(row => {
    const el = box.querySelector("." + row.name), svg = document.createElementNS(NS, "svg");
    svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("height", row.height);
    const fill = document.createElementNS(NS, "path"), line = document.createElementNS(NS, "path");
    fill.setAttribute("fill", row.fill);
    for (const [k, v] of Object.entries({ fill: "none", stroke: "#fff", "stroke-opacity": ".75", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round" })) line.setAttribute(k, v);
    svg.append(fill, line); el.replaceChildren(svg); el.style.height = row.height + "px";
    return { row, svg, fill, line, state: { swells: [] } };
  });
  let vw = box.clientWidth || 1000;
  new ResizeObserver(() => { vw = box.clientWidth || vw; }).observe(box);
  const draw = () => {
    for (const r of rows) {
      const { d, closed } = rowPath(r.state, r.row, vw);
      r.svg.setAttribute("viewBox", `0 0 ${vw} ${r.row.height}`);
      r.fill.setAttribute("d", closed); r.line.setAttribute("d", d);
    }
  };
  for (const r of rows) advanceRow(r.state, r.row, 0, vw, rng);
  draw();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let last = performance.now();
  const frame = now => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    for (const r of rows) advanceRow(r.state, r.row, dt, vw, rng);
    draw(); requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
