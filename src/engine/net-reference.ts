import type { Field } from './look-reference';

// The CPU reference of the whole net (ADR 0145), for net.gpu.test.ts: what the picture draws of each strain in a cell
// (`netAt` in render.wgsl and height.frag), and the pixel of the gel on open ground.

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);

function smoothstep(a: number, b: number, x: number) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** The heights between which the gel ends (render.wgsl NET_CLEAR). */
export const NET_CLEAR = [0.01, 0.2] as const;

/** The numbers of a frame: the marks, the white level, the exposure, the thinnest line and the lift of Fine traces. */
export interface NetLevels {
  marks: readonly number[];
  white: number;
  exposure: number;
  lowest: number;
  ridge: number;
}

/**
 * What the picture draws of each strain in the cell (x, y), times the exposure. `strains` holds the trail of each strain,
 * 0 outside a closed arena. A cell below the mean of the 3 × 3 cells around it goes down by twice the difference.
 */
export function netCell(strains: readonly Field[], x: number, y: number, n: NetLevels): number[] {
  const lines = strains.map((trail, i) => {
    const here = Math.max(trail(x, y), 0);
    let mean = 0;
    for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) mean += Math.max(trail(x + dx, y + dy), 0) / 9;
    const above = here - mean;
    const level = Math.max(here + (above < 0 ? 2 : n.ridge) * above, 0);
    const edge = smoothstep(0.5, 4, level / (n.marks[i] ?? 1));
    return edge * (n.lowest * n.white + (1 - n.lowest) * level) * n.exposure;
  });
  const total = lines.reduce((a, b) => a + b, 0);
  return lines.map((h) => (total > 1e-6 ? (h * h) / total : 0));
}
