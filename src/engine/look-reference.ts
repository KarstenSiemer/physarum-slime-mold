// CPU references of the looks (ADR 0113, ADR 0114, ADR 0116), for looks.gpu.test.ts: a flat sheet of gel with Gel depth
// and Clear thin gel (`gel` in render.wgsl and render.frag), a gel of any height with Light and shade, the lift of Fine
// traces (`traceLift`), and the agents style with one agent per cell (`agentsAt`).

type Rgb = readonly [number, number, number];

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);

function smoothstep(a: number, b: number, x: number) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** The thickness of gel of the height `h` (render.wgsl thick()). */
export const thick = (h: number) => Math.max(h, 0) / (1 + 0.25 * Math.max(h, 0));

/** The share of the ground that clear gel of the thickness `t` hides (Clear thin gel at 1): all of it from 1.2 on. */
export function clearHides(t: number) {
  const u = Math.min(t / 1.2, 1);
  return u * (2 - u);
}

function unit(v: Rgb): Rgb {
  const n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
}

/** A value of each cell, also of cells outside the grid. */
export type Field = (x: number, y: number) => number;

/** `field` at the grid point p as a quadratic B-spline of the 3 × 3 cells around p (render.wgsl heightSmooth()). */
export function splineAt(field: Field, [px, py]: readonly [number, number]): number {
  const weights = (u: number) => [0.5 * (0.5 - u) ** 2, 0.75 - u * u, 0.5 * (0.5 + u) ** 2];
  const [cx, cy] = [Math.floor(px), Math.floor(py)];
  const [wx, wy] = [weights(px - cx - 0.5), weights(py - cy - 0.5)];
  let sum = 0;
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 3; i++) sum += (wx[i] ?? 0) * (wy[j] ?? 0) * field(cx + i - 1, cy + j - 1);
  return sum;
}

/** `field` at a grid point by the mean of the 4 cells around it (a texture with linear filtering). */
export function bilinearAt(field: Field, px: number, py: number): number {
  const [x, y] = [Math.floor(px - 0.5), Math.floor(py - 0.5)];
  const [u, v] = [px - 0.5 - x, py - 0.5 - y];
  const row = (j: number) => field(x, j) * (1 - u) + field(x + 1, j) * u;
  return row(y) * (1 - v) + row(y + 1) * v;
}

/**
 * The factor of the trail of the cell (x, y) with Fine traces at `amount` (ADR 0116): `trail` is the trail of each cell
 * above the black level times the exposure. A line has at least 1.2 times the trail beside it, 4 cells away (3 along
 * the diagonals), and trail along it on both sides.
 */
export function traceLift(trail: Field, x: number, y: number, amount: number): number {
  const here = trail(x, y);
  if (amount <= 0 || here <= 1e-5) return 1;
  const at = (dx: number, dy: number, r: number) => Math.max(trail(x + dx * r, y + dy * r), 0);
  let line = 0;
  for (const [dx, dy, near, far] of [
    [1, 0, 2, 4],
    [1, 1, 1, 3],
    [0, 1, 2, 4],
    [-1, 1, 1, 3],
  ] as const) {
    const beside = Math.max(at(-dy, dx, far), at(dy, -dx, far));
    const along = Math.min(...[1, -1].map((s) => (at(s * dx, s * dy, near) + at(s * dx, s * dy, far)) / 2));
    const sides = smoothstep(1.2, 2.2, here / Math.max(beside, 1e-6));
    line = Math.max(line, sides * smoothstep(0.2, 0.4, along / here));
  }
  return 1 + (8 * amount * line) / (1 + (here / 0.1) ** 2);
}

/**
 * A pixel of gel of one strain at the grid point p in a view of at most one cell per pixel, as RGB bytes: `height` is
 * the height of each cell (trail × exposure × lift × Gel depth). With Light and shade (`relief`, ADR 0116) the light
 * also takes the slope over two rings of 8 points, 6 and 13 cells away, and p is darker where the gel around it is
 * higher and where higher gel stands between it and the light. `beyond` is how far a point lies beyond the edge of the
 * arena or inside a wall: there is no gel, so the point counts as thick as p. `ends` are the heights between which clear
 * gel ends.
 */
export function gelPixel(
  height: Field,
  p: readonly [number, number],
  color: Rgb,
  base: Rgb,
  gelFx: readonly [number, number],
  {
    clearGel,
    relief,
    beyond,
    ends,
  }: { clearGel: number; relief: number; beyond: Field; ends?: readonly [number, number] },
): [number, number, number] {
  const h = splineAt(height, p);
  const at = (dx: number, dy: number) => thick(splineAt(height, [p[0] + dx, p[1] + dy]));
  const [east, west] = [1.25, -1.25].map((d) => [at(d, 0.5), at(d, -0.5)]) as [number[], number[]];
  const [south, north] = [1.25, -1.25].map((d) => [at(0.5, d), at(-0.5, d)]) as [number[], number[]];
  const total = (v: number[]) => v.reduce((a, b) => a + b, 0);
  const rise = [(total(east) - total(west)) / 5, (total(south) - total(north)) / 5] as const;
  const around = Math.max(...east, ...west, ...south, ...north);
  const wide: [number, number] = [0, 0];
  let light = 1;
  if (relief > 0) {
    const flat = (dx: number, dy: number) => {
      const q = [p[0] + dx, p[1] + dy] as const;
      const there = thick(bilinearAt(height, ...q));
      return there + (thick(h) - there) * smoothstep(-3, 0, beyond(...q));
    };
    let mean = 0;
    for (const [r, turn] of [
      [6, 0],
      [13, 0.5],
    ] as const)
      for (let i = 0; i < 8; i++) {
        const [c, s] = [Math.cos(((i + turn) * Math.PI) / 4), Math.sin(((i + turn) * Math.PI) / 4)];
        const t = flat(r * c, r * s);
        wide[0] += (t * c) / (8 * r);
        wide[1] += (t * s) / (8 * r);
        mean += t / 16;
      }
    let over = 0;
    for (let i = 1; i <= 12; i++) {
      const t = 1.75 * i;
      over = Math.max(over, flat(-0.6 * t, -0.8 * t) - thick(h) - 0.03 * t);
    }
    light = 1 - relief * 1.4 * Math.min(Math.max(mean - thick(h), 0), 0.5);
    light *= 1 - relief * 0.55 * smoothstep(0, 0.45, over);
  }
  const slope = (k: number) => [rise[0] + k * relief * wide[0], rise[1] + k * relief * wide[1]] as const;
  return gelColor(h, around, slope(3.5), slope(0.5), light, 0.9 - 0.3 * relief, color, base, gelFx, clearGel, ends);
}

/**
 * A pixel of a flat sheet of gel of one strain, as RGB bytes: `trail` above the black level times the exposure, the
 * linear colour `color`, the ground `base` (linear), `white` and `film` of the Gel color (GEL_FX), and the settings
 * Gel depth and Clear thin gel. A flat sheet lies square to the view, so its light is one number.
 */
export function gelSheet(
  trail: number,
  color: Rgb,
  base: Rgb,
  [white, film]: readonly [number, number],
  { gelDepth, clearGel }: { gelDepth: number; clearGel: number },
): [number, number, number] {
  const h = trail * gelDepth;
  return gelColor(h, thick(h), [0, 0], [0, 0], 1, 0.9, color, base, [white, film], clearGel);
}

/**
 * A pixel of gel of the height `h`: `around` is the largest thickness around it, `slope` and `wet` the slopes that the
 * light and the highlight take, `light` the share of the light that it gets, and `gloss` the small highlight.
 */
function gelColor(
  h: number,
  around: number,
  slope: readonly [number, number],
  wet: readonly [number, number],
  light: number,
  gloss: number,
  color: Rgb,
  base: Rgb,
  [white, film]: readonly [number, number],
  clearGel: number,
  ends: readonly [number, number] = [0.06, 0.2],
): [number, number, number] {
  const mix = (a: number, b: number, k = clearGel) => a + (b - a) * k;
  // The light, and the direction halfway between it and the view.
  const l = unit([-0.45, -0.6, 0.65]);
  const half = unit([l[0], l[1], l[2] + 1]);
  // 4 cells of height for one unit of the thickness.
  const lit = (s: readonly [number, number], to: Rgb) => {
    const n = unit([-4 * s[0], -4 * s[1], 1]);
    return n[0] * to[0] + n[1] * to[1] + n[2] * to[2];
  };
  const diffuse = clamp01((lit(slope, l) + 0.35) / 1.35);
  const shine = Math.max(lit(wet, half), 0);
  const full = smoothstep(0.05, 0.5, Math.max(thick(h), around));
  const hides = clearHides(thick(h));
  const body = smoothstep(mix(0.02, ends[0]), mix(0.14, ends[1]), h);
  const cover = body * mix(mix(film, 1, full), hides);
  const spec = (gloss * shine ** 120 + 0.1 * shine ** 14) * body * mix(1, hides);
  return [0, 1, 2].map((k) => {
    const c = mix(color[k] ?? 0, 1, white * (1 - full) * (1 - clearGel)) * (0.3 + 0.8 * diffuse) * light;
    return srgbByte(mix(base[k] ?? 0, c, cover) + spec);
  }) as [number, number, number];
}

/**
 * The agents style at the grid point p with one agent per cell (ADR 0114): the share of the cells near p that hold an
 * agent, per strain, by a tent filter whose half width is the pixel (`scale` cells) plus half a cell, from 1.5 to 4.5
 * cells. `cells` holds the agents of each cell, 4 lanes per cell; a cell outside the grid holds none (a box).
 */
export function agentsTent(
  cells: Float32Array,
  width: number,
  height: number,
  p: readonly [number, number],
  scale: number,
): [number, number, number, number] {
  const r = Math.min(Math.max(0.5 + scale, 1.5), 4.5);
  const sum: [number, number, number, number] = [0, 0, 0, 0];
  let weight = 0;
  for (let y = Math.floor(p[1] - r); y <= Math.floor(p[1] + r); y++)
    for (let x = Math.floor(p[0] - r); x <= Math.floor(p[0] + r); x++) {
      const w = Math.max(r - Math.abs(x + 0.5 - p[0]), 0) * Math.max(r - Math.abs(y + 0.5 - p[1]), 0);
      if (w <= 0) continue;
      weight += w;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      for (let k = 0; k < 4; k++) sum[k] = (sum[k] ?? 0) + w * (cells[(y * width + x) * 4 + k] ?? 0);
    }
  return sum.map((s) => s / Math.max(weight, 1e-6)) as [number, number, number, number];
}

/** Linear light → an sRGB byte, as render.wgsl `srgb()` and the target round it, without the dither. */
export function srgbByte(c: number): number {
  const v = Math.min(Math.max(c, 0), 1);
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
}

/**
 * A pixel of the agents style on a bare ground, as RGB bytes (render.wgsl `glow` without the bloom): the ground `base`
 * (linear) lit by the agents `dots` of up to 4 strains of the linear colours `colors`, at the exposure `exposure`.
 */
export function agentsPixel(
  dots: readonly number[],
  colors: readonly (readonly [number, number, number])[],
  base: readonly [number, number, number],
  exposure: number,
): [number, number, number] {
  return [0, 1, 2].map((k) => {
    let x = 0;
    colors.forEach((c, s) => (x += (dots[s] ?? 0) * (c[k] ?? 0)));
    const b = base[k] ?? 0;
    return srgbByte(b + (1 - b) * (1 - Math.exp(-x * exposure)));
  }) as [number, number, number];
}
