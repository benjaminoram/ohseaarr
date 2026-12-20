// Draws the two rows of waves in the title bar. Each row is a sum of wave trains, so crests overtake, merge and
// separate on their own. A tall crest tips forward (the crest travels faster than the water under it); when the
// front face leans past vertical the lip overhangs, breaks, and throws spray that falls under gravity.
import { WAVE_ROWS, WAVE_COMPONENTS, WAVE_SAMPLE_STEP, WAVE_SPRAY_GRAVITY, WAVE_SPRAY_MAX } from "../constants.js";

const TAU = Math.PI * 2;
const f = n => +n.toFixed(1);

/** Random wave trains for one row. Longer trains travel faster (deep-water dispersion: speed ~ sqrt(length)). */
export function createRow(row, rng = Math.random) {
  const g = TAU * row.speed ** 2 / row.swell;
  const trains = Array.from({ length: WAVE_COMPONENTS }, () => {
    const len = row.swell * (0.55 + rng() * 1.1), k = TAU / len;
    const steep = row.steep[0] + rng() * (row.steep[1] - row.steep[0]);
    return { k, w: Math.sqrt(g * k), a: Math.min(len * steep, row.amp * (0.7 + rng() * 0.6)) * (0.8 + 0.4 * len / row.swell), phase: rng() * TAU };
  });
  return { trains };
}

/** Water height above the baseline at x, time t (seconds). Crests are sharper than troughs. */
export function heightAt(state, x, t) {
  let h = 0;
  for (const tr of state.trains) h += tr.a * Math.cos(tr.k * x - tr.w * t + tr.phase);
  return h > 0 ? h + h * h * 0.02 : h;
}

/** Points [x, y, ...] of the surface from x = -pad to width + pad. Crests are pushed forward by lean * h^2. */
export function surfacePoints(state, row, t, vw) {
  const pts = [], pad = 40, top = row.baseline - 3, bottom = row.height - row.baseline - 3;
  for (let x0 = -pad; x0 <= vw + pad; x0 += WAVE_SAMPLE_STEP) {
    const h = heightAt(state, x0, t), up = h > 0 ? top * Math.tanh(h / top) : -bottom * Math.tanh(-h / bottom);
    pts.push(x0 + (h > 0 ? row.lean * h * h : 0), row.baseline - up);
  }
  return pts;
}

/** Indexes of crest tips that overhang: the last point before the surface turns back on itself. */
export function breakerTips(pts) {
  const tips = [];
  for (let i = 4; i < pts.length; i += 2) if (pts[i] < pts[i - 2] && pts[i - 2] >= pts[i - 4]) tips.push(i - 2);
  return tips;
}

export function spawnSpray(spray, tipX, tipY, speed, rng = Math.random) {
  for (let n = 0; n < 2 && spray.length < WAVE_SPRAY_MAX; n++) {
    spray.push({ x: tipX, y: tipY, vx: speed * (1.1 + rng() * 0.9), vy: -(4 + rng() * 14), life: 0, span: 0.6 + rng() * 0.7, r: 0.7 + rng() * 0.7 });
  }
}

/** Moves droplets on by dt; droplets that fall back to the water, or time out, are dropped. */
export function stepSpray(spray, dt, waterY) {
  for (let i = spray.length - 1; i >= 0; i--) {
    const p = spray[i];
    p.life += dt; p.vy += WAVE_SPRAY_GRAVITY * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.life > p.span || p.y > waterY) spray.splice(i, 1);
  }
}

function outline(pts, row) {
  let d = `M${f(pts[0])} ${f(pts[1])}`;
  for (let i = 2; i < pts.length; i += 2) d += `L${f(pts[i])} ${f(pts[i + 1])}`;
  return { line: d, area: `${d}V${row.height}H${f(pts[0])}Z` };
}

export function initWaves(rng = Math.random) {
  const box = document.querySelector(".waves"), NS = "http://www.w3.org/2000/svg";
  const make = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const k in attrs) el.setAttribute(k, attrs[k]); return el; };
  const rows = WAVE_ROWS.map(row => {
    const el = box.querySelector("." + row.name);
    const svg = make("svg", { preserveAspectRatio: "none", height: row.height });
    const fill = make("path", { fill: row.fill, "fill-rule": "evenodd" });
    const line = make("path", { fill: "none", stroke: "#fff", "stroke-opacity": ".8", "stroke-width": "1.4", "stroke-linecap": "round", "stroke-linejoin": "round" });
    const drops = make("g", { fill: "#fff", "fill-opacity": ".85" });
    svg.append(fill, line, drops); el.replaceChildren(svg); el.style.height = row.height + "px";
    return { row, svg, fill, line, drops, state: createRow(row, rng), spray: [], cool: 0 };
  });
  let vw = box.clientWidth || 1000, t = rng() * 200;
  new ResizeObserver(() => { vw = box.clientWidth || vw; }).observe(box);
  const draw = dt => {
    for (const r of rows) {
      const pts = surfacePoints(r.state, r.row, t, vw), { line, area } = outline(pts, r.row);
      r.svg.setAttribute("viewBox", `0 0 ${vw} ${r.row.height}`);
      r.fill.setAttribute("d", area); r.line.setAttribute("d", line);
      r.cool -= dt;
      if (dt > 0 && r.cool <= 0) {
        const tips = breakerTips(pts);
        if (tips.length) { const i = tips[Math.floor(rng() * tips.length)]; spawnSpray(r.spray, pts[i], pts[i + 1], r.row.speed, rng); r.cool = 0.05; }
      }
      stepSpray(r.spray, dt, r.row.baseline + 2);
      r.drops.replaceChildren(...r.spray.map(p => make("circle", { cx: f(p.x), cy: f(p.y), r: p.r, "fill-opacity": f(0.85 * (1 - p.life / p.span)) })));
    }
  };
  draw(0);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let last = performance.now();
  const frame = now => { const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt; draw(dt); requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
}
