// CPU mirror of the repellent of slime (shaders/repel.wgsl, gl/glsl/repel.frag; ADR 0134), for tests only:
// repel.gpu.test.ts checks both backends against it.
import type { Settings } from '../model/params';
import { openCell, type FlowGrid } from './flow-reference';
import { REPEL, repelGrains } from './repel';
import { slimeSteps } from './slime';
import { hasSlime } from './slime-reference';

/** The wound of a held cut in cells: its middle and its radius. */
export interface Wound {
  x: number;
  y: number;
  radius: number;
}

/** The nearest distance from (x, y) to the wound's middle, over the edges of a periodic grid. */
function toWound(grid: FlowGrid, x: number, y: number, w: Wound): number {
  const near = (d: number, side: number) => (grid.boundary === 'wrap' ? d - side * Math.round(d / side) : d);
  return Math.hypot(near(x - w.x, grid.width), near(y - w.y, grid.height));
}

/**
 * The repellent after the step `step`. `before`: the field before it, one value per cell. `stamps`: the slime as the step
 * before left it (Sim.readSlime() before the step), because the pass runs before the stamps of the step.
 */
export function repelStep(
  grid: FlowGrid,
  s: Settings,
  step: number,
  before: ArrayLike<number>,
  stamps: ArrayLike<number>,
  wound?: Wound,
): Float32Array {
  const { width: w, height: h } = grid;
  const out = new Float32Array(w * h);
  const [life, gives, decay] = [slimeSteps(s), repelGrains(s), REPEL.decay];
  const cut = (c: number) =>
    wound !== undefined && toWound(grid, (c % w) + 0.5, Math.floor(c / w) + 0.5, wound) < wound.radius;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = openCell(grid, x, y);
      if (c < 0) continue;
      let [sum, open] = [0, 0];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const q = openCell(grid, x + dx, y + dy);
          if (q < 0) continue;
          open++;
          if (!cut(q)) sum += (before[q] ?? 0) * REPEL.grain;
        }
      // The mean less its decay, and at least a grain less than the mean.
      const rest = Math.max(0, Math.min(Math.round((sum * (decay - 1)) / (decay * open)), Math.ceil(sum / open) - 1));
      out[c] = (rest + (hasSlime(stamps[c] ?? 0, step, life) && !cut(c) ? gives : 0)) / REPEL.grain;
    }
  return out;
}
