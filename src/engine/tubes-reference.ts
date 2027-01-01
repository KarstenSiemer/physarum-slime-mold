// CPU mirror of the passes of the picture of the tubes (shaders/tubes.wgsl, gl/glsl/tubes.frag), for tests only:
// tubes.gpu.test.ts checks both backends against it. tubes.ts states the rule.
import type { Boundary } from '../model/params';
import { dishRadius } from './brush';
import { FLOW, FLOW_EIGHT } from './flow';
import { bodyOf } from './joined';
import { STREAM, TUBES, TUBE_REACH, TUBE_WINDOW, VEINS } from './tubes';

/** The grid as the passes see it: 4 bytes per cell as Sim.readShape() returns them (the first is the wall byte). */
export interface TubeGrid {
  width: number;
  height: number;
  boundary: Boundary;
  shape: Uint8Array;
}

/** A wall byte from this on is a cell of a wall (WALL_BYTE in common.wgsl). */
const WALL_BYTE = 128;

/** The index of the cell at (x, y) if it lies in the arena, wrapped on the periodic grid; else −1 (cellXY()). */
export function arenaCell(grid: TubeGrid, x: number, y: number): number {
  const { width: w, height: h, boundary } = grid;
  if (boundary === 'wrap') [x, y] = [((x % w) + w) % w, ((y % h) + h) % h];
  else if (x < 0 || y < 0 || x >= w || y >= h) return -1;
  if (boundary === 'dish' && Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) > dishRadius(w, h)) return -1;
  return y * w + x;
}

/** The wall byte of a cell: WALL_BYTE and up in a cell of a wall. */
export const wallByte = (grid: TubeGrid, c: number) => grid.shape[c * 4] ?? 0;

/**
 * Whether a cell of a wall lies on the line between the centres of the cell (x, y) and of the cell (ox, oy) cells
 * from it. The line touches the cell (i, j) cells from the first one if that cell lies in the box of the two cells
 * and 2 |i oy − j ox| ≤ |ox| + |oy|: its centre is then no farther from the line than a corner of a cell is from its
 * centre. A line through a corner touches every cell at that corner, so no disc passes between two wall cells that
 * touch at a corner (wallOnLine() in tubes.wgsl).
 */
export function wallOnLine(grid: TubeGrid, x: number, y: number, ox: number, oy: number): boolean {
  const span = Math.abs(ox) + Math.abs(oy);
  for (let j = Math.min(oy, 0); j <= Math.max(oy, 0); j++)
    for (let i = Math.min(ox, 0); i <= Math.max(ox, 0); i++) {
      if ((i === 0 && j === 0) || (i === ox && j === oy) || 2 * Math.abs(i * oy - j * ox) > span) continue;
      const c = arenaCell(grid, x + i, y + j);
      if (c >= 0 && wallByte(grid, c) >= WALL_BYTE) return true;
    }
  return false;
}

/**
 * The cells of the 3 × 3 cells around the cell (x, y) whose strength adds to the strength across a tube there, as
 * their indices: the cells of the arena that are no cell of a wall, and that no wall parts from the cell. A wall
 * parts the cell from a cell at one of its corners if the two cells beside that corner are both cells of a wall
 * (openCells() in tubes.wgsl).
 */
export function openCells(grid: TubeGrid, x: number, y: number): number[] {
  const wallAt = (qx: number, qy: number) => {
    const c = arenaCell(grid, qx, qy);
    return c >= 0 && wallByte(grid, c) >= WALL_BYTE;
  };
  const open: number[] = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const q = arenaCell(grid, x + dx, y + dy);
      if (q < 0 || wallByte(grid, q) >= WALL_BYTE) continue;
      if (dx !== 0 && dy !== 0 && wallAt(x + dx, y) && wallAt(x, y + dy)) continue;
      open.push(q);
    }
  return open;
}

/**
 * The pass `roots`: per cell and strain (4 values per cell) the fourth root of the strength across the tube, and 0 on
 * a cell without a tube of the strain and on a cell of a wall. `memories`: the memory of the flow of each strain, 4
 * values per cell as Sim.readFlow() returns them.
 */
export function tubeRoots(grid: TubeGrid, memories: readonly Float32Array[]): Float32Array {
  const { width: w, height: h } = grid;
  const out = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = arenaCell(grid, x, y);
      // A cell of a wall holds no tube.
      if (p < 0 || wallByte(grid, p) >= WALL_BYTE) continue;
      const open = openCells(grid, x, y);
      memories.slice(0, 4).forEach((memory, s) => {
        // A cell without a tube of the strain is no disc.
        if ((memory[p * 4 + 1] ?? 0) < FLOW.bodyLow) return;
        let sum = 0;
        for (const q of open) {
          const [d, body] = [memory[q * 4] ?? 0, memory[q * 4 + 1] ?? 0];
          // With the joined rules y holds the age of the wall too. Else it is at most 1, and bodyOf() gives it as it is.
          if (body >= FLOW.bodyLow) sum += d * bodyOf(body);
        }
        out[p * 4 + s] = Math.sqrt(Math.sqrt(Math.min(sum / TUBES.span, 1)));
      });
    }
  return out;
}

/**
 * The veins at the point (px, py) of the grid, in cells (tubes.ts, point 7; `veinsAt` in render.wgsl): per strain how
 * far its colour goes to the deep shade, 0 to VEINS.deep. `roots`: the result of tubeRoots(). A cell outside the arena
 * holds no vein.
 */
export function veinDeep(grid: TubeGrid, roots: Float32Array, px: number, py: number): number[] {
  const spline = (u: number) => [0.5 * (0.5 - u) * (0.5 - u), 0.75 - u * u, 0.5 * (0.5 + u) * (0.5 + u)];
  const [cx, cy] = [Math.floor(px), Math.floor(py)];
  const [wx, wy] = [spline(px - 0.5 - cx), spline(py - 0.5 - cy)];
  return [0, 1, 2, 3].map((s) => {
    let sum = 0;
    for (let j = 0; j < 3; j++)
      for (let i = 0; i < 3; i++) {
        const q = arenaCell(grid, cx + i - 1, cy + j - 1);
        if (q >= 0) sum += (wx[i] ?? 0) * (wy[j] ?? 0) * (roots[q * 4 + s] ?? 0) ** 4;
      }
    const t = Math.min(1, Math.max(0, (Math.sqrt(sum) - VEINS.low) / (VEINS.high - VEINS.low)));
    return VEINS.deep * t * t * (3 - 2 * t);
  });
}

/** The colour of a strain (linear RGB) where it goes `deep` of the way to the deep shade (veinDeep()). */
export function veinShade(color: readonly number[], deep: number): number[] {
  return color.map((c) => c + (VEINS.dark * c * c - c) * deep);
}

/**
 * The pass `picture`: the trail that the view draws, 4 lanes per cell. `trail`: the trail of the view without the
 * tubes (Sim.readView()); `roots`: the result of tubeRoots().
 */
export function tubePicture(grid: TubeGrid, trail: Float32Array, roots: Float32Array): Float32Array {
  const { width: w, height: h } = grid;
  const out = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = arenaCell(grid, x, y);
      if (p < 0) continue;
      const here = wallByte(grid, p);
      // Per strain, of the discs that reach the cell: the largest weight, the sum of the weights, and the sum of the
      // trails by weight.
      const [top, sum, lit] = [
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
      ];
      // No disc reaches a cell of a wall.
      for (let dy = -TUBE_WINDOW; here < WALL_BYTE && dy <= TUBE_WINDOW; dy++)
        for (let dx = -TUBE_WINDOW; dx <= TUBE_WINDOW; dx++) {
          const d = Math.hypot(dx, dy);
          if (d >= TUBE_REACH) continue;
          const q = arenaCell(grid, x + dx, y + dy);
          if (q < 0) continue;
          // The disc of the cell itself reaches it. The disc of another cell: not across a cell of a wall. A cell of
          // a wall is no disc (tubeRoots()).
          if (wallOnLine(grid, x, y, dx, dy)) continue;
          for (let s = 0; s < 4; s++) {
            const root = roots[q * 4 + s] ?? 0;
            const cover = Math.min(1, Math.max(0, (TUBES.radius * root + TUBES.edge / 2 - d) / TUBES.edge));
            const weight = root * cover;
            top[s] = Math.max(top[s] ?? 0, weight);
            sum[s] = (sum[s] ?? 0) + weight;
            lit[s] = (lit[s] ?? 0) + (trail[q * 4 + s] ?? 0) * weight;
          }
        }
      for (let s = 0; s < 4; s++) {
        // The tube: the strongest disc, with the mean trail of the cells whose discs reach the cell.
        const tube = ((top[s] ?? 0) * (lit[s] ?? 0)) / Math.max(sum[s] ?? 0, 1e-20);
        out[p * 4 + s] = Math.max(TUBES.sheet * (trail[p * 4 + s] ?? 0), tube);
      }
    }
  return out;
}

/** The four neighbours of a cell: east, south, west, north. */
const NEIGHBOURS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;

/** The four diagonal neighbours of a cell over 8 neighbours (ADR 0086): south-east, south-west, north-east, north-west. */
const DIAGONALS = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
] as const;

/** The own edges of a cell in the solver of the joined rules (ADR 0143): east, south, south-east, south-west. */
const OWN_EDGES = [
  [1, 0],
  [0, 1],
  [1, 1],
  [-1, 1],
] as const;

/** The weights of the edges over 8 neighbours as the passes hold them, float32 (AXIS and DIAG in tubes.wgsl). */
const [AXIS, DIAG] = [Math.fround(FLOW_EIGHT.axis), Math.fround(FLOW_EIGHT.diag)];

/**
 * The stream of the plasm (tubes.ts, point 6; `stream` in tubes.wgsl): per cell the direction of the flow of the
 * plasm times its speed, 4 values per cell (x, y, 0, 0). `memories` and `pressures`: per strain 4 values per cell, as
 * Sim.readFlow() and Sim.readPressure() return them. The sums are 32-bit floats, as on the GPU, so the same lane has
 * the largest flux. `eight`: over 8 neighbours (ADR 0086), as the flow then runs: the axis edges with the weight AXIS,
 * and the diagonal edges with DIAG where both cells beside the edge are open (in the arena and no cell of a wall).
 * `fluxes`: with the joined rules (ADR 0143) per strain the flux that the solver keeps, 16 values per cell as
 * Sim.readFlux() returns them. It takes the place of the pressures, over 8 neighbours, and it holds the weights.
 */
export function tubeStream(
  grid: TubeGrid,
  memories: readonly Float32Array[],
  pressures: readonly Float32Array[],
  eight = false,
  fluxes?: readonly Float32Array[],
): Float32Array {
  const { width: w, height: h } = grid;
  const f = Math.fround;
  const out = new Float32Array(w * h * 4);
  const open = (qx: number, qy: number) => {
    const q = arenaCell(grid, qx, qy);
    return q >= 0 && wallByte(grid, q) < WALL_BYTE;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = arenaCell(grid, x, y);
      if (c < 0) continue;
      // The direction and the speed of the fastest flow: the speed is not yet over STREAM.fast, and not cut.
      let fastest = [0, 0, 0];
      memories.forEach((memory, s) => {
        const kept = fluxes?.[s];
        const pressure = kept ?? pressures[s];
        const g = memory[c * 4 + 2] ?? 0;
        if (!pressure || (memory[c * 4 + 1] ?? 0) < FLOW.bodyLow || g <= 0) return;
        const [flux, alongX, alongY] = [new Float32Array(4), new Float32Array(4), new Float32Array(4)];
        /** Adds the stored flux over an edge: an own edge of the cell, or of the neighbour `n` with the other sign. */
        const add = (stored: Float32Array, n: number, ox: number, oy: number) => {
          const own = OWN_EDGES.findIndex(([dx, dy]) => dx === ox && dy === oy);
          const edge = own >= 0 ? own : OWN_EDGES.findIndex(([dx, dy]) => dx === -ox && dy === -oy);
          for (let lane = 0; lane < 4; lane++) {
            const value = stored[(own >= 0 ? c : n) * 16 + edge * 4 + lane] ?? 0;
            const leaves = own >= 0 ? value : -value;
            flux[lane] = (flux[lane] ?? 0) + Math.abs(leaves);
            alongX[lane] = (alongX[lane] ?? 0) + ox * leaves;
            alongY[lane] = (alongY[lane] ?? 0) + oy * leaves;
          }
        };
        for (const [ox, oy] of NEIGHBOURS) {
          const n = arenaCell(grid, x + ox, y + oy);
          const gn = n < 0 ? 0 : (memory[n * 4 + 2] ?? 0);
          if (gn <= 0) continue;
          if (kept) {
            add(kept, n, ox, oy);
            continue;
          }
          // What leaves the cell over this edge: the conductance of the edge is the harmonic mean.
          const edge = f(f(f(2 * g) * gn) / f(g + gn));
          for (let lane = 0; lane < 4; lane++) {
            const leaves = f(edge * f((pressure[c * 4 + lane] ?? 0) - (pressure[n * 4 + lane] ?? 0)));
            flux[lane] = (flux[lane] ?? 0) + Math.abs(leaves);
            alongX[lane] = (alongX[lane] ?? 0) + ox * leaves;
            alongY[lane] = (alongY[lane] ?? 0) + oy * leaves;
          }
        }
        if (eight || kept) {
          for (let lane = 0; !kept && lane < 4; lane++) {
            flux[lane] = AXIS * (flux[lane] ?? 0);
            alongX[lane] = AXIS * (alongX[lane] ?? 0);
            alongY[lane] = AXIS * (alongY[lane] ?? 0);
          }
          for (const [ox, oy] of DIAGONALS) {
            if (!open(x + ox, y) || !open(x, y + oy)) continue;
            const n = arenaCell(grid, x + ox, y + oy);
            const gn = n < 0 ? 0 : (memory[n * 4 + 2] ?? 0);
            if (gn <= 0) continue;
            if (kept) {
              add(kept, n, ox, oy);
              continue;
            }
            const edge = f(DIAG * f(f(f(2 * g) * gn) / f(g + gn)));
            for (let lane = 0; lane < 4; lane++) {
              const leaves = f(edge * f((pressure[c * 4 + lane] ?? 0) - (pressure[n * 4 + lane] ?? 0)));
              flux[lane] = (flux[lane] ?? 0) + Math.abs(leaves);
              alongX[lane] = (alongX[lane] ?? 0) + ox * leaves;
              alongY[lane] = (alongY[lane] ?? 0) + oy * leaves;
            }
          }
        }
        let lane = 0;
        for (let k = 1; k < 4; k++) if ((flux[k] ?? 0) > (flux[lane] ?? 0)) lane = k;
        const [ax, ay] = [alongX[lane] ?? 0, alongY[lane] ?? 0];
        const length = Math.hypot(ax, ay);
        // Half the sum over the edges is the flux through the cell.
        const speed = (0.5 * (flux[lane] ?? 0)) / Math.sqrt(g);
        if (length > 0 && speed > (fastest[2] ?? 0)) fastest = [ax / length, ay / length, speed];
      });
      const speed = Math.min((fastest[2] ?? 0) / STREAM.fast, 1);
      out[c * 4] = (fastest[0] ?? 0) * speed;
      out[c * 4 + 1] = (fastest[1] ?? 0) * speed;
    }
  return out;
}
