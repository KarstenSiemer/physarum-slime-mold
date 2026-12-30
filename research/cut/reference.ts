// The rule `near` on the CPU (rules.ts): where an agent of a held cut or under a painted wall goes in its step.
import { cellIndex } from '../../src/engine/brush';
import { rngSeed, stream } from '../../src/engine/growth-reference';
import type { Boundary } from '../../src/model/params';

const f = Math.fround;
const TOOL = 1; // the stream of the tools in agents.wgsl and tools.glsl
const DRAWS = 8;

export interface Ground {
  w: number;
  h: number;
  boundary: Boundary;
  seed: number;
  /** The step at which the last wall was painted. */
  painted: number;
  /** Before the step: 4 lanes per cell. */
  trail: ArrayLike<number>;
  /** The trail from which a cell holds living slime, per strain (slime.ts plasmLevels()). */
  low: readonly number[];
  /** Whether a tool may put an agent into the cell: no wall, and with one agent per cell nobody in it. */
  open: (cell: number) => boolean;
  /** Whether the cell is a wall. */
  wall: (cell: number) => boolean;
  cut?: { x: number; y: number; radius: number } | undefined;
}

export interface Landing {
  x: number;
  y: number;
  cell: number;
  /** A drawn point lies so close to the edge of the wound or of a cell that 32 bits can decide either way. */
  unsure: boolean;
}

/** The distance to the middle of the cut, over the edges of the torus. */
export function woundDistance(g: Ground, x: number, y: number): number {
  if (!g.cut) return Infinity;
  let [dx, dy] = [x - g.cut.x, y - g.cut.y];
  if (g.boundary === 'wrap') [dx, dy] = [dx - g.w * Math.round(dx / g.w), dy - g.h * Math.round(dy / g.h)];
  return Math.hypot(dx, dy);
}

/** The place of agent `id` of strain `s` at (x, y) in step `step`; cell -1: none, it moves as usual. */
export function landing(g: Ground, id: number, s: number, x: number, y: number, step: number): Landing {
  const none = { x, y, cell: -1, unsure: false };
  const own = cellIndex(Math.floor(x), Math.floor(y), g.w, g.h, g.boundary);
  const walled = own >= 0 && g.wall(own);
  const cut = g.cut;
  if (!walled && !(cut && woundDistance(g, x, y) < cut.radius)) return none;
  const draw = stream(rngSeed(id, TOOL, step, g.seed));
  let reach = 2 * (cut ? Math.max(8, cut.radius) : 8);
  if (walled) reach = Math.min(reach * 2 ** Math.min(step - g.painted, 12), Math.max(g.w, g.h));
  const last = walled ? reach : 2 * reach;
  let unsure = false;
  for (; reach <= last; reach *= 2)
    for (let k = 0; k < DRAWS; k++) {
      const u = draw();
      const px = f(x + f(reach * f(2 * u - 1)));
      const py = f(y + f(reach * f(2 * draw() - 1)));
      const near = (v: number) => Math.abs(v - Math.round(v)) < 1e-3;
      if (near(px) || near(py) || (cut && Math.abs(woundDistance(g, px, py) - cut.radius) < 1e-3)) unsure = true;
      const cell = cellIndex(Math.floor(px), Math.floor(py), g.w, g.h, g.boundary);
      if (cell < 0 || !g.open(cell) || (cut && woundDistance(g, px, py) < cut.radius)) continue;
      const at = { x: px - g.w * Math.floor(px / g.w), y: py - g.h * Math.floor(py / g.h), cell, unsure };
      if (f(g.trail[cell * 4 + s] ?? 0) >= f(g.low[s] ?? 0)) return at;
    }
  return { ...none, unsure };
}
