// The CPU copy of the placement of the cut and of a painted wall in the extended model without growth (placement() in
// shaders/agents.wgsl and gl/glsl/tools.glsl; docs/model.md 7.2, ADR 0131), for tests only: sim.gpu.test.ts compares
// both GPU backends with it, agent by agent.
import type { Boundary } from '../model/params';
import { grid, rngSeed, stream } from './growth-reference';

const f = Math.fround;
const TOOL = 1; // the stream of the tools in agents.wgsl and tools.glsl
const DRAWS = 8; // points per square
const LEAST_RADIUS = 8;
/** 32-bit floats can put a point closer than this to the edge of a cell or of the wound on either side of it. */
const NEAR = 1e-3;

/** The state at the start of a step, as far as the placement reads it. */
export interface Ground {
  w: number;
  h: number;
  boundary: Boundary;
  seed: number;
  step: number;
  /** 4 values per cell, one for each strain. */
  trail: ArrayLike<number>;
  /** Per strain the trail from which a cell holds plasm (slime.ts plasmLevels()). */
  low: readonly number[];
  /** Whether the cell is a wall. */
  wall: (cell: number) => boolean;
  /** Whether a tool can put an agent into the cell: no wall, and with one agent per cell nobody in it. */
  open: (cell: number) => boolean;
  /** The radius of the wall that was painted over the agents, and the steps since then. */
  painted?: { radius: number; age: number } | undefined;
  cut?: { x: number; y: number; radius: number } | undefined;
}

export interface Landing {
  /** The point inside the grid, or none: then the agent moves as usual. */
  to?: { x: number; y: number };
  /** Whether a drawn point lies too close to an edge for the CPU to decide. */
  unsure: boolean;
}

/** How far (x, y) lies outside the radius of the cut, over the edges of the torus; below 0 inside. Infinity without a cut. */
export function outsideCut(g: Pick<Ground, 'w' | 'h' | 'boundary' | 'cut'>, x: number, y: number): number {
  if (!g.cut) return Infinity;
  let [dx, dy] = [x - g.cut.x, y - g.cut.y];
  if (g.boundary === 'wrap') [dx, dy] = [dx - g.w * Math.round(dx / g.w), dy - g.h * Math.round(dy / g.h)];
  return Math.hypot(dx, dy) - g.cut.radius;
}

/**
 * How far to each side an agent under a wall looks: 16 cells, then twice as far every 8 steps, up to 4 radii of the wall
 * (at least 32 cells); after 8 steps with the widest square 16 cells again. Written apart from pack.ts, to check it.
 */
function underWallReach(painted: Ground['painted']): number {
  const widest = Math.ceil(4 * Math.max(LEAST_RADIUS, painted?.radius ?? 0));
  const sizes = [2 * LEAST_RADIUS];
  while ((sizes.at(-1) ?? widest) < widest) sizes.push(Math.min(2 * (sizes.at(-1) ?? 0), widest));
  return sizes[Math.floor((painted?.age ?? 0) / 8)] ?? 2 * LEAST_RADIUS;
}

/** Where the alive agent `id` of strain `s` at (x, y) goes, or undefined for an agent that no cut and no wall reaches. */
export function landing(g: Ground, id: number, s: number, x: number, y: number): Landing | undefined {
  const { cellAt } = grid(g.w, g.h, g.boundary);
  const own = cellAt(Math.floor(x), Math.floor(y));
  const walled = own >= 0 && g.wall(own);
  if (!walled && outsideCut(g, x, y) >= 0) return undefined;
  const draw = stream(rngSeed(id, TOOL, g.step, g.seed));
  const near = 2 * Math.max(LEAST_RADIUS, g.cut?.radius ?? 0);
  const squares = walled ? [Math.max(near, underWallReach(g.painted))] : [near, 2 * near];
  let unsure = false;
  for (const reach of squares)
    for (let k = 0; k < DRAWS; k++) {
      const [u, v] = [draw(), draw()];
      const px = f(x + f(reach * f(2 * u - 1)));
      const py = f(y + f(reach * f(2 * v - 1)));
      const edge = Math.min(Math.abs(px - Math.round(px)), Math.abs(py - Math.round(py)));
      const rim = outsideCut(g, px, py);
      unsure ||= edge < NEAR || Math.abs(rim) < NEAR;
      const cell = cellAt(Math.floor(px), Math.floor(py));
      if (cell < 0 || !g.open(cell) || rim < 0) continue;
      if (f(g.trail[cell * 4 + s] ?? 0) < f(g.low[s] ?? 0)) continue;
      return { to: { x: px - g.w * Math.floor(px / g.w), y: py - g.h * Math.floor(py / g.h) }, unsure };
    }
  return { unsure };
}
