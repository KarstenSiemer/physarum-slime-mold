// CPU references of the looks (ADR 0113, ADR 0114), for looks.gpu.test.ts: a flat sheet of gel with Gel depth and Clear
// thin gel (`gel` in render.wgsl and render.frag), and the agents style with one agent per cell (`agentsAt`).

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
  const mix = (a: number, b: number, k = clearGel) => a + (b - a) * k;
  // The light l = (−0.45, −0.6, 0.65), and the normal (0, 0, 1).
  const lz = 0.65 / Math.hypot(0.45, 0.6, 0.65);
  const diffuse = clamp01((lz + 0.35) / 1.35);
  const shine = Math.sqrt((1 + lz) / 2); // the cosine of half the angle between the light and the view
  const full = smoothstep(0.05, 0.5, thick(h));
  const hides = clearHides(thick(h));
  const body = smoothstep(mix(0.02, 0.06), mix(0.14, 0.2), h);
  const cover = body * mix(mix(film, 1, full), hides);
  const spec = (0.9 * shine ** 120 + 0.1 * shine ** 14) * body * mix(1, hides);
  return [0, 1, 2].map((k) => {
    const lit = mix(color[k] ?? 0, 1, white * (1 - full) * (1 - clearGel)) * (0.3 + 0.8 * diffuse);
    return srgbByte(mix(base[k] ?? 0, lit, cover) + spec);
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
