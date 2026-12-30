// The measures of a maze with two foods, on the grid of the run: research/flow/prototype/maze.ts with the tube body of the
// engine in place of a level of the trail, and with its limits scaled to the grid.
import type { World } from '../flow/prototype/world.ts';
import { geodesic } from '../flow/prototype/world.ts';
import type { Food } from './net.ts';

export interface Maze {
  /** Whether tubes join the two foods, and the same for a trail above twice the mean of the open ground (the old measure). */
  joined: boolean;
  joinedTrail: boolean;
  /** The shortest way through the tubes over the shortest way through the maze. */
  tube: number;
  /** Mean trail in the dead ends over that on the shortest route. */
  dead: number;
  /** The same for the cells with a tube. */
  deadTube: number;
  route: number;
}

export interface Zones {
  dA: Float64Array;
  route: number;
  path: Uint8Array;
  dead: Uint8Array;
  a: number[];
  b: number[];
}

const cellsOf = (world: World, f: Food) => {
  const out: number[] = [];
  for (let c = 0; c < world.food.length; c++)
    if (
      world.food[c] &&
      f.discs.some((d) => Math.hypot((c % world.w) + 0.5 - d.x, Math.floor(c / world.w) + 0.5 - d.y) <= d.r + 1)
    )
      out.push(c);
  return out;
};

/** `scale`: cells of this grid for one cell of the grid of today. On that grid the route is 30 cells wide, and a dead end is 60 deep. */
export function zones(world: World, foods: Food[], scale: number): Zones {
  const [a, b] = [cellsOf(world, foods[0]!), cellsOf(world, foods[1]!)];
  const [dA, dB] = [geodesic(world, a), geodesic(world, b)];
  const route = dA[Math.floor(foods[1]!.y) * world.w + Math.floor(foods[1]!.x)]!;
  const [path, dead] = [new Uint8Array(dA.length), new Uint8Array(dA.length)];
  for (let c = 0; c < dA.length; c++) {
    // Ground that no way reaches holds no colony: the corners outside the Snail maze.
    if (!world.open[c] || !Number.isFinite(dA[c]!)) continue;
    const detour = dA[c]! + dB[c]! - route;
    if (detour <= 30 * scale) path[c] = 1;
    else if (detour >= 120 * scale) dead[c] = 1;
  }
  return { dA, route, path, dead, a, b };
}

export function measureMaze(world: World, z: Zones, trail: Float32Array, tube: Uint8Array): Maze {
  const [sum, cells] = [
    [0, 0, 0],
    [0, 0, 0],
  ];
  const tubes = [0, 0];
  for (let c = 0; c < trail.length; c++) {
    if (!world.open[c] || !Number.isFinite(z.dA[c]!)) continue;
    const at = z.path[c] ? 0 : z.dead[c] ? 1 : 2;
    sum[at]! += trail[c]!;
    cells[at]!++;
    if (at < 2) tubes[at]! += tube[c]!;
  }
  const level = (2 * (sum[0]! + sum[1]! + sum[2]!)) / (cells[0]! + cells[1]! + cells[2]!);
  const reach = (on: (c: number) => boolean) => {
    const d = geodesic(world, z.a, (c) => world.open[c] === 1 && (on(c) || world.food[c] === 1));
    return z.b.reduce((m, c) => Math.min(m, d[c]!), Infinity);
  };
  const way = reach((c) => tube[c] === 1);
  return {
    joined: Number.isFinite(way),
    joinedTrail: Number.isFinite(reach((c) => trail[c]! > level)),
    tube: Number.isFinite(way) ? way / z.route : NaN,
    dead: sum[1]! / cells[1]! / (sum[0]! / cells[0]!),
    deadTube: tubes[1]! / cells[1]! / (tubes[0]! / cells[0]!),
    route: z.route,
  };
}
