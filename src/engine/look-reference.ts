// CPU references of the passes of the looks (ADR 0113, ADR 0114), for looks.gpu.test.ts: the mean of the agents per
// cell (`countMean` in render.wgsl, count-mean.frag) and the agents style with one agent per cell (`agentsAt` in
// render.wgsl and render.frag).
import { meanShare } from './render';

/**
 * The mean of the agents per cell after the frames `frames` (4 lanes per cell each, the agents of a cell in the frame),
 * as `countMean` keeps it: the frame n (from 0) takes the share meanShare(n), so the first frames give their plain mean.
 */
export function meanReference(frames: readonly Float32Array[]): Float32Array {
  const mean = new Float32Array(frames[0]?.length ?? 0);
  frames.forEach((agents, n) => {
    const share = meanShare(n);
    for (let i = 0; i < mean.length; i++) mean[i] = (mean[i] ?? 0) + ((agents[i] ?? 0) - (mean[i] ?? 0)) * share;
  });
  return mean;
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
