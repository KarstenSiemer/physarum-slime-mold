// The margin of the growth front (the study of 2026-12-21): how deep the full sheet reaches behind the rim, and how
// many veins cross the contours behind it, per strain, from the model fields alone (never the picture). Prototype code.
//
// The rim of a strain is only its border to free ground: open ground that the front has not reached, in areas of at
// least OUTSIDE cells (e2m.ts). A border with the ground of a rival strain or with a wall is no rim.
//
// Measure 1, the margin width W. r(c) is the exact Euclidean distance from a cell of the strain to the centre of the
// nearest cell of its own front: the free ground beside its rim (frontOf(), edt()). A strain behind the ground of a
// rival thus measures to its own rim, not to the free ground beyond the rival (margin.test.ts). A cell is full when its
// thickness is at least THICK = 0.4 (measure.ts): the share of the cells of the strain's own ground in the 5 × 5 square
// that hold an agent of the strain (thicknessOn()). φ(d) is the share of full cells in the shell d ≤ r < d + 1. A
// growing rim is ragged: the first shells behind it hold few agents, then comes the full sheet. So W is the outer edge
// of the full band (fullBand()). The band must last: it starts at the first of 2 shells in a row with φ ≥ 0.5 and ends
// at the first fall below 0.5 after which φ stays below 0.5 for the next shell too; the edge is interpolated linearly
// from the shell before. W is 0 when φ never holds 0.5 for 2 shells. A shell counts only with cells in it (per arc: at
// least LEAST_SHELL cells). The row keeps the plain edge too (`Wplain`: the first fall after the first shell with
// φ ≥ 0.5), the inner edge (`fringe`) and the first d with φ(d) < 0.5 (`first`, which reads 0 at the ragged rim of the
// Crown at step 8,000).
//
// W is computed over all cells and per arc of about ARC rim cells: each cell goes to the arc of its nearest rim cell.
// An arc counts only when its cells reach deep enough to show the end of its band (arcWidth()): 2 populated shells
// below 0.5 after the fall when the band ends; to the overall W + 2 when it has no band (a thin arc, W 0); to the
// overall W + 3 when its band does not end (a deep arc, W infinite in the quantiles). A lobe of the rim keeps a region
// of few shells behind it; such an arc counts as shallow and stays out of the quantiles (`arcsShallow`). The quantiles
// interpolate (type 7).
//
// The row keeps W with the thickness of measure.ts too (`open`), which counts all open cells of the square: at the rim
// it counts the free ground as empty, and a sheet with agents on less than 2/3 of its cells reads thin in the first
// shell (margin.test.ts).
//
// Note: r counts from the centre of the free cell, so the edge of a sheet of n rows of agents lies at r = n + 0.5. W
// reads n − 0.6 to n + 1.1 on a disc of radius 70 (n = 3 to 12, agents on 55 % to 100 % of the sheet; margin.test.ts),
// and n + 1.5 on a full straight edge along a row, where the 5 × 5 square at THICK 0.4 counts the row beyond the sheet
// as full (2 of its 5 rows hold agents). So the resolution of W between scenes with other shapes of the rim (the
// nearly straight front of the Crown, the small round colonies of the start scene) is ±1 cell (0.54 mm): compare W
// across the causes within one scene.
//
// Measure 2, the vein crossings ρ_v(d). V are the ridges of D with a body (measure.ts ridgeCells(), rise 1.5, span
// SPAN) with D at least FINE_D = 0.01, and with D at least VEIN_D = 0.05 as a check (still.ts), on the strain's own
// ground. A vein is a long ridge: only the 8-connected parts of V with at least LONG_VEIN = 4 · SPAN = 16 cells count,
// taken over the whole own ground. The shorter parts at the rim are the speckle of the fresh D in the thin fringe: D of
// 0.15 to 0.20 on lines of 1 to 15 cells, mostly along the rim, within 9 cells of the front (the Crown at steps 4,001
// and 8,001, the start scene at 3,001). 2 · SPAN = 8 let 6 of them pass at d = 2 and 4 at step 8,001. The row counts
// the short parts apart (`short`, `ridges`). A probe that changes the fresh D or a wider fringe can make longer lines:
// look at `short` and at the overlay then. The ridges compare D only with ground of the strain: the ground of a rival
// holds no D of this strain, so a flat sheet beside it would read as one long ridge (margin.test.ts).
//
// n(d) is the number of 8-connected parts of the long V on the contour d − 0.5 ≤ r < d + 0.5 (e2n.ts partSizes()), and
// ρ_v(d) = n(d) / the length of the contour in cells. The length is not the count of the cells of the contour, which is
// off by up to 41 % along a diagonal (contourLength()); that count gives ρ_v per cell as a check. H = ρ_v(W + 2) /
// ρ_v(32), with W the median over the arcs. ρ_v is null where the contour has no cells, H where the contour 32 is
// shorter than LEAST_CONTOUR.
//
// n(d) also counts the tip of a vein that ends on the contour and a ridge that runs along the rim. So `through` counts
// only the parts that cross: the piece of the ridge around the part, within |r − d| ≤ THROUGH + 1, reaches both
// r ≤ d − THROUGH and r ≥ d + THROUGH, with THROUGH = 3 cells. r is at least 1, so near the rim the reach shrinks to
// d / 2: 1 cell at d = 2, 2 cells at d = 4 (throughReach()). The way through the piece from the one side to the other
// is at most WINDING = 2 times the straight way: a ridge of 103 cells along the rim of the start scene (step 3,001)
// drifts from r 5 to 11 and takes 14 steps for 6 cells, while the veins of the Crown at d = 32 and 64 take 5 to 7.
// `rhoThrough` is ρ_v of these parts. A piece counts as a whole: a tip that a ridge along the rim joins to a crossing
// vein counts too. A broad patch of high D counts as one crossing: `perPart` and the overlay show it (69 cells in the
// start scene at d = 8, step 3,001).
//
// `through` is blind to the veins that the study looks for, those that start right behind the sheet: at W + 2 it asks
// for a ridge at r ≤ W − 1, inside the sheet. A comb of veins that starts 1 row behind a sheet of 12 rows has 9 parts
// on W + 2 and none through (margin.test.ts), and so have 4 veins of the Crown at step 8,001 that run 6 to 16 cells
// inward. At d = 16 it is blind in the same way as soon as W passes 13. So `out` counts the parts that lead inward,
// away from the rim, and asks nothing on the side of the rim: from the cells of the part on the contour a way through
// the ridge, at r ≥ d − 0.5, reaches r ≥ d + OUT, over at most WINDING · OUT steps. OUT = 2 · THROUGH = 6 cells, as
// long as the way of `through`. With 3 cells a ring of high D along the rim and a step of D at the edge of the sheet
// would count: such ridges are several cells wide, because ridgeCells() compares with ground 4 cells away. With 6 cells
// a ring of up to 6 rows never counts (margin.test.ts); a ring of 7 rows or more can count once. HfineOut and HveinOut
// are H of these parts on both contours. A vein that starts more than 2 rows behind W does not meet the contour W + 2
// at all: read `out` at 16 then. And where the sheet of an arc is deeper than the median, the contour lies in the
// sheet.
//
// Both rates are null, not 0, where a crossing has no room: on a contour shorter than LEAST_CONTOUR, or when fewer than
// half of its cells have ground of the strain at the depth that a crossing must reach (roomAt()).
//
// Both measures also against the age of the ground, step − F with F the front stamp, in bands of about one cell of
// distance at the measured front speed v: the slope of the median r over the age (frontSpeed()). v is the speed of the
// moving parts of the rim: a part that stands has no young ground and gives no point. So the row holds `moving`, the
// share of the rim cells younger than FIT_AGE: read v with it. In a small colony, or in one that grows on one side
// only, r of the older ground stops to grow at the depth of the colony. So the fit takes the young ground alone, up to
// FIT_AGE steps, and ends where r reaches half of the deepest r or no longer grows.
//
// Usage, on a folder of dumps of margin.gpu.test.ts:
//   node --import ./research/flow/register.mjs research/front/margin.ts research/front/out/margin/<name>
// It writes margin.jsonl (one line per dump and strain) and <k>-overlay.png per dump into the folder, and prints a
// table. And over many runs:
//   node --import ./research/flow/register.mjs research/front/margin.ts table <name> <name> ... | '<prefix>*'
// It prints one line per case and step: the runs whose names differ only in the suffix -s<seed> are one case, and each
// column is the median and the range over its seeds and strains (tableOf()). It reads the margin.jsonl of each run, and
// measures a run first when that file is missing, older than these rules (MEASURES) or short of a dump.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { writePng } from '../flow/prototype/world';
import { OUTSIDE } from './e2m';
import { partSizes } from './e2n';
import { THICK, ridgeCells, thickness, type CrownFields } from './measure';
import { FINE_D, VEIN_D } from './still';

/** The scale of the scenes of Reid et al. in presets.ts: 0.54 mm per cell. */
export const MM_PER_CELL = 0.54;
/** The steps of an hour of model time (slime.ts STEPS_PER_HOUR). */
const STEPS_PER_HOUR = 1800;
/** The rim cells of an arc, about: a chain of rim cells is cut into round(n / ARC) arcs of the same length. */
export const ARC = 20;
/** A shell of an arc counts in its profile only with at least this many cells. */
export const LEAST_SHELL = 5;
/** The span of the ridges of D (measure.ts ridgeCells()), and the least cells of a part of the ridges that is a vein. */
export const SPAN = 4;
export const LONG_VEIN = 4 * SPAN;
/** The distances behind the rim of the contours of the veins, in cells. */
export const CONTOURS = [2, 4, 8, 16, 32, 64] as const;
/** The contour of the reference of the hierarchy H. */
export const DEEP = 32;
/** The reach of a crossing vein on both sides of its contour, in cells (throughReach()). */
export const THROUGH = 3;
/** The reach of a vein that leads inward from its contour, in cells (outParts()): as long as the way of `through`. */
export const OUT = 2 * THROUGH;
/** The longest way of a crossing vein over its reach, as a multiple of the straight way: 2, about 60° off the normal. */
export const WINDING = 2;
/** The least length of a contour, in cells, for a rate of crossings: the Crown has about one vein per 25 cells. */
export const LEAST_CONTOUR = 40;
/**
 * The front speed (frontSpeed()): bins of FIT_BIN steps of age up to FIT_AGE, each with at least FIT_LEAST cells. The
 * fit ends where the median r passes FIT_DEPTH of the deepest r, and where it lags by FIT_STALL cells.
 */
export const FIT_AGE = 800;
export const FIT_BIN = 50;
export const FIT_LEAST = 20;
export const FIT_DEPTH = 0.5;
export const FIT_STALL = 2;
/** The version of the rules of the measures, in each row: `table` measures a run with another version again. */
export const MEASURES = 3;
/** The owner of a cell that no strain holds (ownerOf()). */
export const NONE = 255;

/**
 * The exact Euclidean distance transform: for each cell the squared distance to the centre of the nearest source cell
 * and the index of that cell (Felzenszwalb and Huttenlocher 2012, the lower envelope of parabolas, one pass per
 * column, then one per row). Infinity and −1 where the grid has no source.
 */
export function edt(source: Uint8Array, w: number, h: number): { d2: Float64Array; near: Int32Array } {
  const cells = w * h;
  const col = new Float64Array(cells).fill(Infinity);
  const colNear = new Int32Array(cells).fill(-1);
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const arg = new Int32Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  // The lower envelope of the parabolas (q − p)² + f(p) of the finite values f(p), p < len.
  const line = (len: number) => {
    let k = -1;
    for (let q = 0; q < len; q++) {
      if (!Number.isFinite(f[q]!)) continue;
      if (k < 0) {
        k = 0;
        v[0] = q;
        z[0] = -Infinity;
        z[1] = Infinity;
        continue;
      }
      let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
      while (s <= z[k]!) {
        k--;
        s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    if (k < 0) {
      d.fill(Infinity, 0, len);
      arg.fill(-1, 0, len);
      return;
    }
    let j = 0;
    for (let q = 0; q < len; q++) {
      while (z[j + 1]! < q) j++;
      const p = v[j]!;
      d[q] = (q - p) * (q - p) + f[p]!;
      arg[q] = p;
    }
  };
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = source[y * w + x] ? 0 : Infinity;
    line(h);
    for (let y = 0; y < h; y++) {
      col[y * w + x] = d[y]!;
      colNear[y * w + x] = arg[y]! < 0 ? -1 : arg[y]! * w + x;
    }
  }
  const d2 = new Float64Array(cells);
  const near = new Int32Array(cells);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = col[y * w + x]!;
    line(w);
    for (let x = 0; x < w; x++) {
      d2[y * w + x] = d[x]!;
      near[y * w + x] = arg[x]! < 0 ? -1 : colNear[y * w + arg[x]!]!;
    }
  }
  return { d2, near };
}

/**
 * Free ground: the open cells that the front has not reached, in areas of at least OUTSIDE cells over 8 neighbours,
 * as rimDistance() of e2m.ts takes them. A small pocket inside the colony is no free ground.
 */
export function freeGround(open: Uint8Array, reached: Uint8Array, w: number, h: number): Uint8Array {
  const cells = w * h;
  const out = new Uint8Array(cells);
  const seen = new Uint8Array(cells);
  const fresh = (c: number) => open[c] === 1 && reached[c] === 0;
  for (let c = 0; c < cells; c++) {
    if (!fresh(c) || seen[c]) continue;
    const area = [c];
    seen[c] = 1;
    // The iterator of an array also visits the cells that the loop appends.
    for (const a of area) {
      const [x, y] = [a % w, Math.floor(a / w)];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [xx, yy] = [x + dx, y + dy];
          const m = yy * w + xx;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h || seen[m] || !fresh(m)) continue;
          seen[m] = 1;
          area.push(m);
        }
    }
    if (area.length >= OUTSIDE) for (const a of area) out[a] = 1;
  }
  return out;
}

/** The rim of a strain: its cells with a cell of free ground among their 8 neighbours. */
export function rimOf(own: Uint8Array, free: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = y * w + x;
      if (!own[c]) continue;
      search: for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [xx, yy] = [x + dx, y + dy];
          if (xx < 0 || yy < 0 || xx >= w || yy >= h || !free[yy * w + xx]) continue;
          out[c] = 1;
          break search;
        }
    }
  return out;
}

/**
 * The front of a strain: the cells of free ground beside its rim (8 neighbours). r counts to these cells, so a cell of
 * the strain beside the ground of a rival does not measure to the free ground beyond the rival.
 */
export function frontOf(rim: Uint8Array, free: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!rim[y * w + x]) continue;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [xx, yy] = [x + dx, y + dy];
          if (xx >= 0 && yy >= 0 && xx < w && yy < h && free[yy * w + xx]) out[yy * w + xx] = 1;
        }
    }
  return out;
}

/** The 8-connected parts of a mask: the part of each cell (−1 off the mask) and the cells of each part. */
export function components(mask: Uint8Array, w: number, h: number): { part: Int32Array; sizes: number[] } {
  const part = new Int32Array(w * h).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let c = 0; c < w * h; c++) {
    if (!mask[c] || part[c]! >= 0) continue;
    const k = sizes.length;
    let size = 0;
    part[c] = k;
    stack.push(c);
    while (stack.length > 0) {
      const a = stack.pop()!;
      size++;
      const [x, y] = [a % w, Math.floor(a / w)];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [xx, yy] = [x + dx, y + dy];
          const m = yy * w + xx;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h || !mask[m] || part[m]! >= 0) continue;
          part[m] = k;
          stack.push(m);
        }
    }
    sizes.push(size);
  }
  return { part, sizes };
}

/**
 * The strain that holds each reached cell. With one strain, that strain. Else the strain of the territory when exactly
 * one territory holds the cell; else the strain with the most trail among those of the territories that hold it (all
 * strains when none does); NONE when that trail is 0 everywhere and no territory holds the cell. The trail decides at
 * the border of two territories, and in the fringe beyond a territory where trail of the strain gave the cell slime.
 */
export function ownerOf(
  reached: Uint8Array,
  trail: Float32Array,
  territory: Uint8Array,
  strains: number,
  cells: number,
): Uint8Array {
  const out = new Uint8Array(cells).fill(NONE);
  const all = (1 << strains) - 1;
  for (let c = 0; c < cells; c++) {
    if (!reached[c]) continue;
    if (strains === 1) {
      out[c] = 0;
      continue;
    }
    const bits = (territory[c] ?? 0) & all;
    if (bits !== 0 && (bits & (bits - 1)) === 0) {
      out[c] = 31 - Math.clz32(bits);
      continue;
    }
    const among = bits === 0 ? all : bits;
    let [best, most] = [NONE, 0];
    for (let s = 0; s < strains; s++) {
      if (!(among & (1 << s))) continue;
      const t = trail[s * cells + c] ?? 0;
      if (t > most) [best, most] = [s, t];
    }
    if (best === NONE && bits !== 0) best = 31 - Math.clz32(bits & -bits);
    out[c] = best;
  }
  return out;
}

/**
 * The cuts of the rim into arcs: the rim cells in chains, each chain a walk from cell to touching cell (a side before
 * a corner, then the cell with the fewest cells left beside it), started at the cells with the fewest rim cells beside
 * them. A chain of n cells gives max(1, round(n / len)) arcs of the same length. Returns the arc of each rim cell, −1
 * elsewhere, and the number of arcs.
 */
export function arcsOf(rim: Uint8Array, w: number, h: number, len = ARC): { arc: Int32Array; arcs: number } {
  const cells = w * h;
  const arc = new Int32Array(cells).fill(-1);
  const left = new Uint8Array(rim);
  const STEPS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const;
  const beside = (c: number) => {
    const [x, y] = [c % w, Math.floor(c / w)];
    let n = 0;
    for (const [dx, dy] of STEPS) {
      const [xx, yy] = [x + dx, y + dy];
      if (xx >= 0 && yy >= 0 && xx < w && yy < h && left[yy * w + xx]) n++;
    }
    return n;
  };
  const starts: number[] = [];
  for (let c = 0; c < cells; c++) if (rim[c]) starts.push(c);
  const degree = new Map(starts.map((c) => [c, beside(c)]));
  starts.sort((a, b) => degree.get(a)! - degree.get(b)! || a - b);
  let arcs = 0;
  for (const start of starts) {
    if (!left[start]) continue;
    const chain = [start];
    left[start] = 0;
    for (let at = start; ;) {
      const [x, y] = [at % w, Math.floor(at / w)];
      let [next, fewest] = [-1, Infinity];
      for (let i = 0; i < STEPS.length; i++) {
        const [dx, dy] = STEPS[i]!;
        const [xx, yy] = [x + dx, y + dy];
        const m = yy * w + xx;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h || !left[m]) continue;
        const n = beside(m);
        if (n < fewest) [next, fewest] = [m, n];
        // A side before a corner: the first four steps are the sides.
        if (i === 3 && next >= 0) break;
      }
      if (next < 0) break;
      left[next] = 0;
      chain.push(next);
      at = next;
    }
    const pieces = Math.max(1, Math.round(chain.length / len));
    for (let i = 0; i < chain.length; i++) arc[chain[i]!] = arcs + Math.floor((i * pieces) / chain.length);
    arcs += pieces;
  }
  return { arc, arcs };
}

/** The full band of a profile (fullBand()): its inner and outer edge, and the first fall below 0.5. */
export interface Band {
  /**
   * The outer edge of the lasting band: the first fall of the share below 0.5 after which it stays below 0.5 for the
   * next position too (or the profile ends), interpolated linearly from the position before. 0 when the share never
   * holds 0.5 for 2 positions in a row (no full sheet); null when the band never ends (the sheet reaches as deep as
   * the profile).
   */
  to: number | null;
  /**
   * The inner edge of the lasting band: the first of 2 positions in a row with a share of at least 0.5, interpolated
   * from the position before; 0 when it is the first position.
   */
  from: number | null;
  /** The plain outer edge: the first fall below 0.5 after the first position with 0.5; 0 and null as `to`. */
  plain: number | null;
  /** The rule of 2026-12-21 as written: the first position below 0.5, interpolated; 0 when the first is below 0.5. */
  first: number | null;
  /** The deepest position with at least `least` cells; −Infinity when none has. */
  reach: number;
  /**
   * True when a second position below 0.5 follows the fall at `to`: the end of the band is seen. False when the
   * profile ends after the fall, and when `to` is 0 or null.
   */
  ends: boolean;
}

/**
 * The full band of a profile, the share full / all over the positions `pos` that hold at least `least` cells. The rim
 * of a growing colony is ragged: the first shells behind it hold few agents, then comes the full sheet, then the
 * network. So W is the outer edge of the band (`to`), and `first`, the first fall below 0.5, reads 0 at a ragged rim
 * (the Crown at step 8,000, 2026-12-21). With 5 to 40 cells per shell of an arc a single shell is noisy, so the band
 * must last 2 positions to start and to end (the Crown at step 8,001: a profile 0.5 0.4 0.9 0.9 1.0 1.0 0.8 0.6 0.4
 * read 1.0 with the plain rule).
 */
export function fullBand(pos: ArrayLike<number>, full: ArrayLike<number>, all: ArrayLike<number>, least = 1): Band {
  const pts: [number, number][] = [];
  for (let i = 0; i < all.length; i++) if (all[i]! >= least) pts.push([pos[i]!, full[i]! / all[i]!]);
  const reach = pts.length > 0 ? pts[pts.length - 1]![0] : -Infinity;
  // The position where the share crosses 0.5 between the point before (i − 1) and the point i.
  const at = (i: number) => {
    const [p, q] = [pts[i - 1]!, pts[i]!];
    return p[0] + ((p[1] - 0.5) / (p[1] - q[1])) * (q[0] - p[0]);
  };
  const high = (i: number) => pts[i]![1] >= 0.5;
  let first: number | null = null;
  for (let i = 0; i < pts.length && first === null; i++) if (!high(i)) first = i === 0 ? 0 : at(i);
  let plain: number | null = null;
  const up = pts.findIndex((_, i) => high(i));
  if (up < 0) plain = 0;
  else for (let i = up + 1; i < pts.length && plain === null; i++) if (!high(i)) plain = at(i);
  const start = pts.findIndex((_, i) => i + 1 < pts.length && high(i) && high(i + 1));
  if (start < 0) return { to: 0, from: null, plain, first, reach, ends: false };
  const from = start === 0 ? 0 : at(start);
  for (let i = start + 2; i < pts.length; i++)
    if (!high(i) && (i + 1 === pts.length || !high(i + 1)))
      return { to: at(i), from, plain, first, reach, ends: i + 1 < pts.length };
  return { to: null, from, plain, first, reach, ends: false };
}

/**
 * The width of an arc from its band, or null when its cells do not reach deep enough to show the end of its band
 * (a shallow arc). A band that ends must show 2 populated shells below 0.5 after the fall (Band `ends`), so the arc
 * reaches at least to its W + 1. An arc without a band (W 0) must reach the overall W `ref` + 2, and an arc whose band
 * does not end (W infinite) must reach `ref` + 3. The arcs of a lobe of the rim keep regions of few shells (the Crown at
 * step 8,001: 6 arcs of 58 to 106 cells, populated 5 to 8 shells deep, on the curved front).
 */
export function arcWidth(band: Band, ref: number): number | null {
  if (band.to === null) return band.reach >= ref + 3 ? Infinity : null;
  if (band.to === 0) return band.reach >= ref + 2 ? 0 : null;
  return band.ends ? band.to : null;
}

/** The fields of one strain that margin() reads. Every array has one value per cell, rows from y = 0. */
export interface MarginFields {
  w: number;
  h: number;
  /** The steps done: a cell that the front reached in the last step has F = step, age 0. */
  step: number;
  /** 1 for an open cell: in the arena and no wall. */
  open: Uint8Array;
  /** 1 for a cell that any strain reached: a front stamp on a cell with slime. */
  reached: Uint8Array;
  /** The front stamps: the step plus 1 at which the front reached the cell; read only where `reached`. */
  F: Uint32Array;
  /** 1 for a reached cell that the strain holds (ownerOf()). */
  own: Uint8Array;
  /** 1 where an alive agent of the strain lies. */
  occ: Uint8Array;
  /** The trail, the tube body and the flow memory of the strain. */
  trail: Float32Array;
  B: Float32Array;
  D: Float32Array;
}

/** The veins on one contour, for one level of D. */
export interface Crossings {
  /** The cells of the contour, its length in cells (contourLength(); the cells for a band of age), the parts of V. */
  cells: number;
  length: number;
  parts: number;
  /** ρ_v = parts / length, and parts / cells as a check; null without cells. */
  rho: number | null;
  rhoCells: number | null;
  /** The mean cells of V per part on the contour: the width of a vein where it crosses. */
  perPart: number;
  /** The parts of the short ridges (fewer than LONG_VEIN cells over the own ground) on the contour: no veins. */
  short: number;
}

/** The veins on a contour of r, with those that cross it apart. */
export interface ContourCrossings extends Crossings {
  /** The parts whose piece of ridge crosses the contour (throughParts()), and those / length; null without room. */
  through: number;
  rhoThrough: number | null;
  /** The parts that lead inward from the contour (outParts()), and those / length; null without room. */
  out: number;
  rhoOut: number | null;
}

/** The front speed: r = r0 + v · age over `bins` bins of FIT_BIN steps, on ground of the ages `from` to `to`. */
export interface Speed {
  v: number;
  r0: number;
  bins: number;
  from: number;
  to: number;
  mmPerHour: number;
}

/** One line of margin.jsonl: the measures of one strain at one dump. Distances in cells unless named mm. */
export interface MarginRow {
  strain: number;
  /** The cells of the strain, those with an r, its rim cells and the arcs of its rim. */
  own: number;
  measured: number;
  rim: number;
  arcs: number;
  /**
   * W over all cells, and the median and p90 over the measured arcs (arcsMeasured: arcsWith + arcsDeep + arcsThin);
   * null where the band never ends, or where p90 falls on a deep arc. The quantiles interpolate (type 7).
   */
  W: number | null;
  Wmedian: number | null;
  Wp90: number | null;
  /** The p90 over the arcsWith arcs only: thin arcs (W 0) and deep arcs are left out, which raises it. */
  Wp90With: number | null;
  /** W with the plain band (fullBand() `plain`), over all cells and the median over the measured arcs. */
  Wplain: number | null;
  WplainMedian: number | null;
  /**
   * The arcs with a full band that ends, those whose band reaches as deep as their cells (their W counts as infinite
   * in the quantiles), those without a full band (W 0), and those too shallow to show the end of the band (arcWidth();
   * left out of the quantiles). arcsMeasured = arcsWith + arcsDeep + arcsThin.
   */
  arcsWith: number;
  arcsDeep: number;
  arcsThin: number;
  arcsShallow: number;
  arcsMeasured: number;
  /** The inner edge of the full band (fullBand() `from`): the ragged fringe at the rim, over all cells and per arc. */
  fringe: number | null;
  fringeMedian: number | null;
  /** The first fall of φ below 0.5 (fullBand() `first`), the rule of 2026-12-21 as written, over all cells and per arc. */
  first: number | null;
  firstMedian: number | null;
  /** The same in mm. */
  Wmm: number | null;
  WmedianMm: number | null;
  Wp90Mm: number | null;
  /** φ(d) and the cells of the shell d, for d = 0 to the deepest shell. */
  phi: number[];
  shell: number[];
  /**
   * W and φ with the thickness of measure.ts, over the open cells of the square (the definition of 2026-12-21). At the
   * rim half of the square lies on free ground without agents, so a sheet with agents on less than 2/3 of its cells
   * reads thin in the first shell there, and W reads 0 (the smoke run of the Crown, 2026-12-21).
   */
  open: {
    W: number | null;
    Wmedian: number | null;
    Wp90: number | null;
    arcsWith: number;
    arcsDeep: number;
    arcsShallow: number;
    first: number | null;
    phi: number[];
  };
  /** The parts of the ridges on the own ground, long (veins) and short, and their cells, for both levels of D. */
  ridges: { fine: Ridges; vein: Ridges };
  /** The veins on the contours of CONTOURS and on W + 2, for D ≥ FINE_D (fine) and D ≥ VEIN_D (vein). */
  veins: {
    d: number;
    dMm: number;
    fine: ContourCrossings;
    vein: ContourCrossings;
    finePerMm: number | null;
    veinPerMm: number | null;
  }[];
  /**
   * The veins on the contour W + 2, with W the median over the arcs; null without it. Read `out` here: `through` asks
   * for a ridge inside the sheet.
   */
  near: MarginRow['veins'][number] | null;
  /** H = ρ_v(W + 2) / ρ_v(DEEP) for both levels; null without a W, without veins at DEEP or on a short contour. */
  Hfine: number | null;
  Hvein: number | null;
  /** The same with the veins that lead inward from both contours (`rhoOut`). */
  HfineOut: number | null;
  HveinOut: number | null;
  /**
   * The cells of the strain behind the band (r ≥ the median W over the arcs), and the share of them without an agent of
   * the strain; null without a W, and without such cells.
   */
  behind: number | null;
  emptyBehind: number | null;
  /** The front speed (frontSpeed()); null with fewer than 3 bins, as when the front has stopped. */
  speed: Speed | null;
  /** The share of the rim cells with a front stamp that are younger than FIT_AGE: the part of the rim that v is of. */
  moving: number | null;
  /** The bands of age, `band` steps wide (about one cell at the speed v; 100 without a speed). */
  band: number;
  age: { from: number; cells: number; r: number; phi: number; fine: Crossings; vein: Crossings }[];
  /**
   * The age at which φ falls below 0.5, in steps, and as cells: r0 + v · Wage. Beyond the ages of the fit (`speed.to`)
   * the cells take the front as steady.
   */
  Wage: number | null;
  WageCells: number | null;
}

const round = (x: number, digits = 4) => {
  if (!Number.isFinite(x)) return x;
  const k = 10 ** digits;
  return Math.round(x * k) / k;
};
const orNull = (x: number | null, k = 1) => (x === null || !Number.isFinite(x) ? null : round(x * k));
/** The parts of the ridges on the own ground. */
export interface Ridges {
  long: number;
  short: number;
  longCells: number;
  shortCells: number;
}

/** The quantile q of v, interpolated between the order statistics (type 7); Infinity counts above every number. */
export function quantile(v: number[], q: number): number {
  if (v.length === 0) return NaN;
  const s = [...v].sort((a, b) => a - b);
  const x = (s.length - 1) * q;
  const lo = Math.floor(x);
  const [a, b] = [s[lo]!, s[Math.min(s.length - 1, lo + 1)]!];
  if (x === lo || a === b) return a;
  if (b === Infinity) return Infinity;
  return a + (x - lo) * (b - a);
}
const median = (v: number[]) => quantile(v, 0.5);

/** The fields as measure.ts reads them. */
export function crownFields(f: MarginFields): CrownFields {
  const cells = f.w * f.h;
  const F = Uint32Array.from(f.F, (v, c) => (f.reached[c] ? v : 0));
  return {
    w: f.w,
    h: f.h,
    cells,
    step: f.step,
    layout: { open: f.open, start: [0, 0] },
    occ: f.occ,
    F,
    trail: f.trail,
    B: f.B,
    D: f.D,
    Q: new Float32Array(cells),
  };
}

const inContour = (r: number, d: number) => r >= d - 0.5 && r < d + 0.5;

/** The cells that a crossing vein must reach on both sides of the contour d: THROUGH, less near the rim (r ≥ 1). */
export const throughReach = (d: number) => Math.min(THROUGH, d / 2);

/**
 * The parts of the ridges V on the contour `on` of r = d that cross it. The 8-connected piece of V within
 * throughReach() + 1 of d that holds the part must reach throughReach() to both sides, and the shortest way through the
 * piece from the one side to the other must be at most WINDING times that distance, in steps to one of the 8 neighbours.
 */
function throughParts(V: Uint8Array, r: Float64Array, on: number[], d: number, w: number, h: number): number {
  const reach = throughReach(d);
  // The cells of V within the window that touch the cells of `list`, breadth first; the steps to each cell of `way`.
  const spread = (list: number[], way: Map<number, number>) => {
    // The iterator of an array also visits the cells that the loop appends.
    for (const c of list) {
      const [x, y] = [c % w, Math.floor(c / w)];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [xx, yy] = [x + dx, y + dy];
          const m = yy * w + xx;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h || !V[m] || way.has(m)) continue;
          if (Math.abs(r[m]! - d) > reach + 1) continue;
          way.set(m, way.get(c)! + 1);
          list.push(m);
        }
    }
    return list;
  };
  const seen = new Map<number, number>();
  const crossing = new Set<number>();
  for (const start of on) {
    if (!V[start] || seen.has(start)) continue;
    seen.set(start, 0);
    const piece = spread([start], seen);
    const low = piece.filter((c) => r[c]! <= d - reach);
    const way = new Map(low.map((c) => [c, 0]));
    const over = spread(low, way).some((c) => r[c]! >= d + reach && way.get(c)! <= WINDING * 2 * reach);
    if (over) for (const c of piece) if (inContour(r[c]!, d)) crossing.add(c);
  }
  return partSizes(crossing, w, h).length;
}

/**
 * The parts of the ridges V on the contour `on` of r = d that lead inward: from the cells of the part a way through V,
 * in steps to one of the 8 neighbours and never at r < d − 0.5, reaches r ≥ d + OUT within WINDING · OUT steps.
 */
export function outParts(V: Uint8Array, r: Float64Array, on: number[], d: number, w: number, h: number): number {
  const line = new Uint8Array(w * h);
  for (const c of on) line[c] = V[c]!;
  const { part, sizes } = components(line, w, h);
  const starts = sizes.map((): number[] => []);
  for (const c of on) if (line[c]) starts[part[c]!]!.push(c);
  let out = 0;
  for (const start of starts) {
    const way = new Map(start.map((c) => [c, 0]));
    const list = [...start];
    // The iterator of an array also visits the cells that the loop appends.
    for (const c of list) {
      if (r[c]! >= d + OUT) {
        out++;
        break;
      }
      const steps = way.get(c)!;
      if (steps >= WINDING * OUT) continue;
      const [x, y] = [c % w, Math.floor(c / w)];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [xx, yy] = [x + dx, y + dy];
          const m = yy * w + xx;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h || !V[m] || way.has(m) || r[m]! < d - 0.5) continue;
          way.set(m, steps + 1);
          list.push(m);
        }
    }
  }
  return out;
}

/**
 * Whether the ground behind the contour `on` of r = d leaves room for a rate of crossings that reach `reach` cells
 * inward: at least half of the cells of the contour have own ground at r ≥ d + reach within WINDING · reach cells. In a
 * colony that is hardly deeper than d no vein can cross, and 0 crossings would read as a colony without veins.
 */
export function roomAt(r: Float64Array, own: Uint8Array, on: number[], d: number, reach: number, w: number, h: number) {
  const behind = Uint8Array.from(own, (o, c) => (o && r[c]! >= d + reach ? 1 : 0));
  const { d2 } = edt(behind, w, h);
  const most = (WINDING * reach) ** 2;
  return on.length > 0 && 2 * on.filter((c) => d2[c]! <= most).length >= on.length;
}

/**
 * The front speed from pairs of the age of a cell and its r. The points are the medians of r over bins of FIT_BIN steps
 * with at least FIT_LEAST cells, up to the age FIT_AGE. r of the older ground saturates at the depth of the colony: in a
 * strip that grows at its end, the median over the strip stops at a quarter of its height, half of the deepest r. So
 * the fit ends before the first point beyond FIT_DEPTH of the deepest r. It also ends at the highest point when the
 * line through the points so far expects FIT_STALL cells more than that point and none came: a narrow arm of a colony
 * with a deep body. A slow front does not stall by this rule, because the line expects little of it too.
 */
export function frontSpeed(ages: ArrayLike<number>, r: ArrayLike<number>, deepest: number): Speed | null {
  const bins = new Map<number, number[]>();
  for (let i = 0; i < ages.length; i++) {
    if (ages[i]! < 0 || ages[i]! >= FIT_AGE) continue;
    const b = Math.floor(ages[i]! / FIT_BIN);
    const list = bins.get(b) ?? [];
    list.push(r[i]!);
    bins.set(b, list);
  }
  const all = [...bins.entries()]
    .filter(([, l]) => l.length >= FIT_LEAST)
    .sort((a, b) => a[0] - b[0])
    .map(([b, l]) => [(b + 0.5) * FIT_BIN, median(l)] as const);
  const line = (points: (readonly [number, number])[]) => {
    const n = points.length;
    const mx = points.reduce((s, p) => s + p[0], 0) / n;
    const my = points.reduce((s, p) => s + p[1], 0) / n;
    let [sxy, sxx] = [0, 0];
    for (const [x, y] of points) [sxy, sxx] = [sxy + (x - mx) * (y - my), sxx + (x - mx) ** 2];
    const v = sxx > 0 ? sxy / sxx : 0;
    return { v, r0: my - v * mx };
  };
  let points = all;
  let top = 0;
  for (let i = 0; i < all.length; i++) {
    if (all[i]![1] > FIT_DEPTH * deepest) {
      points = all.slice(0, i);
      break;
    }
    if (all[i]![1] > all[top]![1]) top = i;
    else if (top >= 2 && line(all.slice(0, top + 1)).v * (all[i]![0] - all[top]![0]) >= FIT_STALL) {
      points = all.slice(0, top + 1);
      break;
    }
  }
  if (points.length < 3) return null;
  const { v, r0 } = line(points);
  return {
    v: round(v, 6),
    r0: round(r0, 3),
    bins: points.length,
    from: points[0]![0] - FIT_BIN / 2,
    to: points[points.length - 1]![0] + FIT_BIN / 2,
    mmPerHour: round(v * STEPS_PER_HOUR * MM_PER_CELL, 3),
  };
}

/**
 * The veins of a set V on the cells `on` (a contour or a band), whose length is `length` cells; `short` holds the
 * short ridges, counted apart.
 */
function crossings(
  V: Uint8Array,
  short: Uint8Array,
  on: number[],
  w: number,
  h: number,
  length = on.length,
): Crossings {
  const set = new Set<number>();
  const rest = new Set<number>();
  for (const c of on) {
    if (V[c]) set.add(c);
    if (short[c]) rest.add(c);
  }
  const sizes = partSizes(set, w, h);
  const parts = sizes.length;
  return {
    cells: on.length,
    length: round(length, 1),
    parts,
    rho: on.length > 0 && length > 0 ? round(parts / length, 5) : null,
    rhoCells: on.length > 0 ? round(parts / on.length, 5) : null,
    perPart: parts > 0 ? round(set.size / parts, 2) : 0,
    short: partSizes(rest, w, h).length,
  };
}

/** The half width of the tent of contourLength(), in cells. */
export const TENT = 2;

/**
 * The length of the contour r = d in cells: the cells of the strain, each weighed with a tent of half width TENT
 * around d and area 1. The cells of the contour, d − 0.5 ≤ r < d + 0.5, are a poor count of its length: r of the cells takes
 * only discrete values, so along a diagonal the contour holds 1 or 2 lines of cells 0.71 apart, 0.71 or 1.41 cells
 * per cell of length (−29 % to +41 %, by d). The tent of half width 2 sums to 1 over rows 1 apart and to within about
 * 1 % over lines 0.71 apart. Its part below r = 0.5, the edge of the free ground, has no cells, so the sum is divided
 * by the area of the tent above 0.5.
 */
export function contourLength(r: Float64Array, own: Uint8Array, d: number): number {
  let sum = 0;
  for (let c = 0; c < r.length; c++) {
    if (!own[c]) continue;
    const x = Math.abs(r[c]! - d);
    if (x < TENT) sum += (TENT - x) / (TENT * TENT);
  }
  const a = 0.5 - d;
  const cut = a <= -TENT ? 0 : a <= 0 ? (TENT + a) ** 2 / (2 * TENT * TENT) : 1 - (TENT - a) ** 2 / (2 * TENT * TENT);
  return cut < 1 ? sum / (1 - cut) : 0;
}

/** The fields of the measures, kept for the overlay picture. */
export interface MarginMaps {
  own: Uint8Array;
  r: Float64Array;
  free: Uint8Array;
  rim: Uint8Array;
  full: Uint8Array;
  fine: Uint8Array;
}

/**
 * The thickness on the ground of the strain: the share of the cells of `ground` in the square of 5 × 5 cells around
 * each cell that hold an agent; 0 where the square holds no such cell. measure.ts thickness() counts all open cells of
 * the square, free ground and the ground of a rival too.
 */
export function thicknessOn(occ: Uint8Array, ground: Uint8Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let [a, n] = [0, 0];
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const [xx, yy] = [x + dx, y + dy];
          if (xx < 0 || yy < 0 || xx >= w || yy >= h || !ground[yy * w + xx]) continue;
          a += occ[yy * w + xx]!;
          n++;
        }
      out[y * w + x] = n > 0 ? a / n : 0;
    }
  return out;
}

/** Both measures and the age profile of one strain. */
export function margin(f: MarginFields): { row: MarginRow; maps: MarginMaps } {
  const { w, h, own } = f;
  const cells = w * h;
  const free = freeGround(f.open, f.reached, w, h);
  const rim = rimOf(own, free, w, h);
  // The distance to the strain's own front, not to any free ground (a strain behind a rival, margin.test.ts).
  const r = edt(frontOf(rim, free, w, h), w, h).d2.map(Math.sqrt);
  const cf = crownFields(f);
  const { arc, arcs } = arcsOf(rim, w, h);
  const toRim = edt(rim, w, h).near;
  let [count, measured, deepest] = [0, 0, 0];
  for (let c = 0; c < cells; c++) {
    if (!own[c]) continue;
    count++;
    if (!Number.isFinite(r[c]!)) continue;
    measured++;
    deepest = Math.max(deepest, Math.floor(r[c]!));
  }
  const D1 = deepest + 1;
  const pos = Array.from({ length: D1 - 1 }, (_, i) => i + 1);
  // The profile of a map of full cells over all cells and per arc, and W from them. Shell 0 holds no cell of the
  // strain: r is at least 1.
  const widths = (full: Uint8Array) => {
    const shell = new Float64Array(D1);
    const shellFull = new Float64Array(D1);
    const arcAll = new Float64Array(arcs * D1);
    const arcFull = new Float64Array(arcs * D1);
    for (let c = 0; c < cells; c++) {
      if (!own[c] || !Number.isFinite(r[c]!)) continue;
      const d = Math.floor(r[c]!);
      shell[d]!++;
      shellFull[d]! += full[c]!;
      const a = toRim[c]! >= 0 ? arc[toRim[c]!]! : -1;
      if (a < 0) continue;
      arcAll[a * D1 + d]!++;
      arcFull[a * D1 + d]! += full[c]!;
    }
    const all = fullBand(pos, shellFull.subarray(1), shell.subarray(1));
    // The depth an arc must reach to count (arcWidth()): from the overall W, 0 when the overall band does not end.
    const ref = all.to ?? 0;
    const perArc: number[] = [];
    const plains: number[] = [];
    const fringes: number[] = [];
    const firsts: number[] = [];
    let [arcsWith, arcsDeep, arcsThin, arcsShallow] = [0, 0, 0, 0];
    for (let a = 0; a < arcs; a++) {
      const shells = arcAll.subarray(a * D1 + 1, (a + 1) * D1);
      const x = fullBand(pos, arcFull.subarray(a * D1 + 1, (a + 1) * D1), shells, LEAST_SHELL);
      const width = arcWidth(x, ref);
      if (width === null) {
        arcsShallow++;
        continue;
      }
      if (width === Infinity) arcsDeep++;
      else if (width === 0) arcsThin++;
      else arcsWith++;
      perArc.push(width);
      plains.push(x.plain ?? Infinity);
      if (x.first !== null) firsts.push(x.first);
      if (x.from !== null) fringes.push(x.from);
    }
    return {
      W: all.to,
      Wmedian: median(perArc),
      Wp90: quantile(perArc, 0.9),
      Wp90With: quantile(
        perArc.filter((x) => Number.isFinite(x) && x > 0),
        0.9,
      ),
      Wplain: all.plain,
      WplainMedian: median(plains),
      arcsWith,
      arcsDeep,
      arcsThin,
      arcsShallow,
      fringe: all.from,
      fringeMedian: median(fringes),
      first: all.first,
      firstMedian: median(firsts),
      phi: Array.from(shell, (n, d) => (n > 0 ? round(shellFull[d]! / n, 3) : 0)),
      shell: Array.from(shell),
    };
  };
  // Full on the ground of the strain (the measure), and full on the open cells as measure.ts thickness() counts them.
  const fullOf = (thick: Float32Array) => Uint8Array.from(thick, (t, c) => (own[c] && t >= THICK ? 1 : 0));
  const full = fullOf(thicknessOn(f.occ, own, w, h));
  const onOwn = widths(full);
  const onOpen = widths(fullOf(thickness(cf)));
  const { W, Wmedian, Wp90, arcsWith, arcsDeep, arcsThin, arcsShallow } = onOwn;
  // The veins on the contours: the long parts of the ridges on the own ground; the short parts apart. A side of a ridge
  // counts only on the own ground: on the ground of a rival this strain has no D.
  const ownStamps = { ...cf, F: cf.F.map((v, c) => (own[c] ? v : 0)) };
  const parts = (minD: number) => {
    const V = ridgeCells(ownStamps, 1.5, SPAN, minD);
    for (let c = 0; c < cells; c++) if (!own[c]) V[c] = 0;
    const { part, sizes } = components(V, w, h);
    const short = new Uint8Array(cells);
    for (let c = 0; c < cells; c++)
      if (V[c] && sizes[part[c]!]! < LONG_VEIN) {
        V[c] = 0;
        short[c] = 1;
      }
    const longs = sizes.filter((n) => n >= LONG_VEIN);
    const shorts = sizes.filter((n) => n < LONG_VEIN);
    const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
    const count: Ridges = {
      long: longs.length,
      short: shorts.length,
      longCells: sum(longs),
      shortCells: sum(shorts),
    };
    return { V, short, count };
  };
  const [fineParts, veinParts] = [parts(FINE_D), parts(VEIN_D)];
  const [fine, vein] = [fineParts.V, veinParts.V];
  const contour = (d: number) => {
    const on: number[] = [];
    for (let c = 0; c < cells; c++) if (own[c] && inContour(r[c]!, d)) on.push(c);
    return on;
  };
  const veinsAt = (d: number) => {
    const on = contour(d);
    const length = contourLength(r, own, d);
    const long = length >= LEAST_CONTOUR;
    const [roomThrough, roomOut] = [throughReach(d), OUT].map((reach) => long && roomAt(r, own, on, d, reach, w, h));
    const at = (V: Uint8Array, short: Uint8Array): ContourCrossings => {
      const x = crossings(V, short, on, w, h, length);
      const through = throughParts(V, r, on, d, w, h);
      const out = outParts(V, r, on, d, w, h);
      return {
        ...x,
        through,
        rhoThrough: roomThrough ? round(through / length, 5) : null,
        out,
        rhoOut: roomOut ? round(out / length, 5) : null,
      };
    };
    const [a, b] = [at(fine, fineParts.short), at(vein, veinParts.short)];
    return {
      d: round(d, 2),
      dMm: round(d * MM_PER_CELL, 2),
      fine: a,
      vein: b,
      finePerMm: a.rho === null ? null : round(a.rho / MM_PER_CELL, 5),
      veinPerMm: b.rho === null ? null : round(b.rho / MM_PER_CELL, 5),
    };
  };
  const veins = CONTOURS.map(veinsAt);
  const deep = veins.find((v) => v.d === DEEP)!;
  const longDeep = deep.fine.length >= LEAST_CONTOUR;
  let near: MarginRow['near'] = null;
  if (Number.isFinite(Wmedian)) near = veinsAt(Wmedian + 2);
  const ratio = (a: number | null | undefined, b: number | null) =>
    a === null || a === undefined || b === null || b === 0 ? null : round(a / b, 3);
  // The ground behind the band.
  let behind: number | null = null;
  let emptyBehind: number | null = null;
  if (Number.isFinite(Wmedian)) {
    let empty = 0;
    behind = 0;
    for (let c = 0; c < cells; c++) {
      if (!own[c] || !Number.isFinite(r[c]!) || r[c]! < Wmedian) continue;
      behind++;
      if (!f.occ[c]) empty++;
    }
    if (behind > 0) emptyBehind = round(empty / behind);
  }
  // The age of the ground and the front speed.
  const ages: number[] = [];
  const cellsAged: number[] = [];
  let deepestR = 0;
  let [stamped, young] = [0, 0];
  for (let c = 0; c < cells; c++) {
    if (!own[c] || !Number.isFinite(r[c]!)) continue;
    deepestR = Math.max(deepestR, r[c]!);
    if ((f.F[c] ?? 0) === 0) continue;
    ages.push(f.step - f.F[c]!);
    cellsAged.push(c);
    if (!rim[c]) continue;
    stamped++;
    if (f.step - f.F[c]! < FIT_AGE) young++;
  }
  const speed = frontSpeed(
    ages,
    cellsAged.map((c) => r[c]!),
    deepestR,
  );
  const band = speed && speed.v > 0 ? Math.min(1000, Math.max(10, Math.round(1 / speed.v))) : 100;
  const byBand = new Map<number, number[]>();
  for (let i = 0; i < ages.length; i++) {
    if (ages[i]! < 0) continue;
    const b = Math.floor(ages[i]! / band);
    const list = byBand.get(b) ?? [];
    list.push(cellsAged[i]!);
    byBand.set(b, list);
  }
  const age = [...byBand.keys()]
    .sort((a, b) => a - b)
    .map((b) => {
      const on = byBand.get(b)!;
      let fulls = 0;
      for (const c of on) fulls += full[c]!;
      return {
        from: b * band,
        cells: on.length,
        r: round(median(on.map((c) => r[c]!)), 2),
        phi: round(fulls / on.length, 3),
        fine: crossings(fine, fineParts.short, on, w, h),
        vein: crossings(vein, veinParts.short, on, w, h),
      };
    });
  const Wage = fullBand(
    age.map((a) => a.from),
    age.map((a) => a.phi * a.cells),
    age.map((a) => a.cells),
    LEAST_SHELL,
  ).to;
  const row: MarginRow = {
    strain: 0,
    own: count,
    measured,
    rim: rim.reduce((s, x) => s + x, 0),
    arcs,
    W: orNull(W),
    Wmedian: orNull(Wmedian),
    Wp90: orNull(Wp90),
    Wp90With: orNull(onOwn.Wp90With),
    Wplain: orNull(onOwn.Wplain),
    WplainMedian: orNull(onOwn.WplainMedian),
    arcsWith,
    arcsDeep,
    arcsThin,
    arcsShallow,
    arcsMeasured: arcsWith + arcsDeep + arcsThin,
    fringe: orNull(onOwn.fringe),
    fringeMedian: orNull(onOwn.fringeMedian),
    first: orNull(onOwn.first),
    firstMedian: orNull(onOwn.firstMedian),
    Wmm: orNull(W, MM_PER_CELL),
    WmedianMm: orNull(Wmedian, MM_PER_CELL),
    Wp90Mm: orNull(Wp90, MM_PER_CELL),
    phi: onOwn.phi,
    shell: onOwn.shell,
    open: {
      W: orNull(onOpen.W),
      Wmedian: orNull(onOpen.Wmedian),
      Wp90: orNull(onOpen.Wp90),
      arcsWith: onOpen.arcsWith,
      arcsDeep: onOpen.arcsDeep,
      arcsShallow: onOpen.arcsShallow,
      first: orNull(onOpen.first),
      phi: onOpen.phi,
    },
    ridges: { fine: fineParts.count, vein: veinParts.count },
    veins,
    near,
    Hfine: longDeep ? ratio(near?.fine.rho, deep.fine.rho) : null,
    Hvein: longDeep ? ratio(near?.vein.rho, deep.vein.rho) : null,
    HfineOut: ratio(near?.fine.rhoOut, deep.fine.rhoOut),
    HveinOut: ratio(near?.vein.rhoOut, deep.vein.rhoOut),
    behind,
    emptyBehind,
    speed,
    moving: stamped > 0 ? round(young / stamped) : null,
    band,
    age,
    Wage: orNull(Wage),
    WageCells: Wage !== null && speed ? orNull(speed.r0 + speed.v * Wage) : null,
  };
  return { row, maps: { own, r, free, rim, full, fine } };
}

/** The header of a dump of margin.gpu.test.ts. */
interface Header {
  scene: string;
  rules: boolean;
  patch: unknown;
  seed: number;
  step: number;
  w: number;
  h: number;
  backend: string;
  strains: number;
  slimeSteps: number;
  fresh: number;
  tau: number;
  /** The name of a variant of the shaders; absent in dumps from before the runner had variants. */
  variant?: unknown;
  /** The alive agents per strain. */
  alive?: number[];
}

/** A row of margin.jsonl: the measures and the case of its run, from the header of the dump. */
export interface RunRow extends MarginRow {
  name: string;
  scene: string;
  backend: string;
  seed: number;
  step: number;
  /** The rules of the growth front as the switch of the panel sets them, the patch of settings, and the probes. */
  rules: boolean;
  patch: unknown;
  fresh: number;
  tau: number;
  variant: unknown;
  /** The alive agents of the strain. */
  alive: number | null;
  /** MEASURES at the time of the measure. */
  measures: number;
}

/** The fields of the headers of one run that differ, `step` and `alive` aside. */
function differing(a: object, b: object): string[] {
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(
    (k) => k !== 'step' && k !== 'alive' && !isDeepStrictEqual(x[k], y[k]),
  );
}

const readAs = <T>(file: string, Type: new (b: ArrayBuffer) => T) => {
  const b = readFileSync(file);
  return new Type(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};

/**
 * The picture of the measures of one dump over the trail (the most of the strains, grey): free ground black, walls
 * blue, full cells green, the long fine ridges yellow, the contours d = 4, 16 and 32 cyan, magenta and white, the rim red.
 */
function overlay(path: string, head: Header, trail: Float32Array, open: Uint8Array, maps: MarginMaps[]) {
  const { w, h } = head;
  const cells = w * h;
  const top = new Float32Array(cells);
  for (let s = 0; s < head.strains; s++)
    for (let c = 0; c < cells; c++) top[c] = Math.max(top[c]!, trail[s * cells + c]!);
  const sorted = Float32Array.from(top.filter((t) => t > 0)).sort();
  const white = sorted[Math.floor(0.99 * sorted.length)] ?? 1;
  const rgb = new Uint8Array(cells * 3);
  const paint = (c: number, [r, g, b]: readonly [number, number, number]) => {
    rgb.set([r, g, b], c * 3);
  };
  for (let c = 0; c < cells; c++) {
    if (!open[c]) {
      paint(c, [25, 35, 80]);
      continue;
    }
    const v = Math.round(150 * Math.min(1, top[c]! / white) ** 0.6);
    paint(c, [v, v, v]);
  }
  const marks: [number, readonly [number, number, number]][] = [
    [4, [0, 200, 255]],
    [16, [255, 0, 200]],
    [32, [255, 255, 255]],
  ];
  for (const m of maps)
    for (let c = 0; c < cells; c++) {
      if (m.full[c]) {
        const g = rgb[c * 3 + 1]!;
        paint(c, [rgb[c * 3]! >> 1, Math.min(255, g + 90), rgb[c * 3 + 2]! >> 1]);
      }
    }
  for (const m of maps)
    for (let c = 0; c < cells; c++) {
      if (m.fine[c]) paint(c, [255, 220, 0]);
      if (!m.own[c]) continue;
      for (const [d, colour] of marks) if (inContour(m.r[c]!, d)) paint(c, colour);
    }
  for (const m of maps) for (let c = 0; c < cells; c++) if (m.rim[c]) paint(c, [255, 40, 40]);
  writePng(path, w, h, rgb, w <= 600 ? 2 : 1);
}

/** The dumps of a folder: their steps in 6 digits. */
const dumpsOf = (dir: string) =>
  readdirSync(dir)
    .filter((f) => /^\d{6}\.json$/.test(f))
    .map((f) => f.slice(0, 6))
    .sort();

/**
 * Measures every dump of a folder of margin.gpu.test.ts. The dumps must be of one run: it throws when their headers
 * differ in more than the step and the alive agents.
 */
export function measureFolder(dir: string): RunRow[] {
  const heads = dumpsOf(dir).map((k) => ({
    k,
    head: JSON.parse(readFileSync(join(dir, `${k}.json`), 'utf8')) as Header,
  }));
  for (const { k, head } of heads) {
    const others = differing(heads[0]!.head, head);
    if (others.length > 0)
      throw new Error(`${dir}: the dumps ${heads[0]!.k} and ${k} are of two runs, they differ in ${others.join(', ')}`);
  }
  const rows: RunRow[] = [];
  for (const { k, head } of heads) {
    const { w, h, strains, step } = head;
    const cells = w * h;
    const at = (name: string) => join(dir, `${k}-${name}`);
    const trail = readAs(at('trail.f32'), Float32Array);
    const D = readAs(at('D.f32'), Float32Array);
    const B = readAs(at('B.f32'), Float32Array);
    const F = readAs(at('F.u32'), Uint32Array);
    const S = readAs(at('S.u32'), Uint32Array);
    const territory = new Uint8Array(readFileSync(at('terr.u8')));
    const occBits = new Uint8Array(readFileSync(at('occ.u8')));
    const open = new Uint8Array(readFileSync(at('open.u8')));
    // A front stamp counts where the cell has slime (amount.wgsl hasSlime()), as the next step sees it.
    const reached = new Uint8Array(cells);
    for (let c = 0; c < cells; c++)
      reached[c] = open[c] && F[c]! > 0 && S[c]! > 0 && step + 1 - S[c]! < head.slimeSteps ? 1 : 0;
    const owner = ownerOf(reached, trail, territory, strains, cells);
    const maps: MarginMaps[] = [];
    for (let s = 0; s < strains; s++) {
      const plane = (a: Float32Array) => a.subarray(s * cells, (s + 1) * cells);
      const fields: MarginFields = {
        w,
        h,
        step,
        open,
        reached,
        F,
        own: Uint8Array.from(owner, (o) => (o === s ? 1 : 0)),
        occ: Uint8Array.from(occBits, (b) => (b >> s) & 1),
        trail: plane(trail),
        B: plane(B),
        D: plane(D),
      };
      const { row, maps: m } = margin(fields);
      maps.push(m);
      rows.push({
        name: basename(dir),
        scene: head.scene,
        backend: head.backend,
        seed: head.seed,
        step,
        rules: head.rules,
        patch: head.patch,
        fresh: head.fresh,
        tau: head.tau,
        variant: head.variant ?? null,
        alive: head.alive?.[s] ?? null,
        measures: MEASURES,
        ...row,
        strain: s,
      });
    }
    overlay(at('overlay.png'), head, trail, open, maps);
  }
  return rows;
}

/** Measures a folder and writes its margin.jsonl. */
function measureAndWrite(dir: string): RunRow[] {
  const rows = measureFolder(dir);
  writeFileSync(join(dir, 'margin.jsonl'), rows.map((r) => JSON.stringify(r) + '\n').join(''));
  return rows;
}

const num = (x: number | null, d = 1) => (x === null ? '-' : x.toFixed(d));

/**
 * One line of the table of one run: the arcs by kind, W (all, median, p90 over the measured arcs), ρ_v of the long fine
 * veins at the contours and of those that cross them, the veins that lead inward from W + 2, H of all parts and of
 * those that lead inward, the speed, the ages of its fit and the share of the rim that moves.
 */
export function marginLine(r: RunRow): string {
  const rho = r.veins.map((v) => `${String(v.d)}:${num(v.fine.rho, 3)}/${num(v.fine.rhoThrough, 3)}`).join(' ');
  const v = r.speed ? `${r.speed.v.toFixed(4)} (age ${String(r.speed.from)}-${String(r.speed.to)})` : '-';
  return [
    `${String(r.step).padStart(6)} s${String(r.strain)}`,
    `own ${String(r.own).padStart(7)} rim ${String(r.rim).padStart(5)} arcs ${String(r.arcs).padStart(4)}`,
    `with/deep/thin/shallow ${[r.arcsWith, r.arcsDeep, r.arcsThin, r.arcsShallow].join('/')}`,
    `W ${num(r.W)} med ${num(r.Wmedian)} p90 ${num(r.Wp90)} (${num(r.WmedianMm, 2)} mm)`,
    `rho all/through ${rho}`,
    `W+2 all/out ${num(r.near?.fine.rho ?? null, 3)}/${num(r.near?.fine.rhoOut ?? null, 3)}`,
    `H ${num(r.Hfine, 2)} out ${num(r.HfineOut, 2)}`,
    `v ${v} moving ${num(r.moving, 2)} Wage ${num(r.Wage, 0)} (${num(r.WageCells)})`,
  ].join(' | ');
}

/** The case of a run: its name without the suffix -s<seed>. */
export const caseOf = (name: string) => name.replace(/-s\d+$/, '');

// A quantile of W is null in the row when it falls on a deep arc: it then counts as infinite. Without a measured arc it
// has no value.
const wide = (r: RunRow, w: number | null) => (w === null && r.arcsMeasured > 0 ? Infinity : w);
const arcShare = (r: RunRow, n: number) => (r.arcsMeasured > 0 ? n / r.arcsMeasured : null);
const perThousand = (rho: number | null | undefined) => (rho === null || rho === undefined ? null : 1000 * rho);
const rateAt = (d: number, k: 'rhoThrough' | 'rhoOut') => (r: RunRow) =>
  perThousand(r.veins.find((v) => v.d === d)?.fine[k]);
/** The columns of the table over many runs: the title, the digits, and the value of a row. */
const COLUMNS: [string, number, (r: RunRow) => number | null][] = [
  ['alive', 0, (r) => r.alive],
  ['W med', 1, (r) => wide(r, r.Wmedian)],
  ['W p90', 1, (r) => wide(r, r.Wp90)],
  ['deep arcs', 2, (r) => arcShare(r, r.arcsDeep)],
  ['thin arcs', 2, (r) => arcShare(r, r.arcsThin)],
  ['cross 4', 1, rateAt(4, 'rhoThrough')],
  ['cross 8', 1, rateAt(8, 'rhoThrough')],
  ['cross 16', 1, rateAt(16, 'rhoThrough')],
  ['cross 32', 1, rateAt(32, 'rhoThrough')],
  ['out W+2', 1, (r) => perThousand(r.near?.fine.rhoOut)],
  ['out 16', 1, rateAt(16, 'rhoOut')],
  ['H out', 2, (r) => r.HfineOut],
  ['v', 4, (r) => r.speed?.v ?? null],
  ['moving', 2, (r) => r.moving],
  ['own', 0, (r) => r.own],
  ['empty', 2, (r) => r.emptyBehind],
];

/**
 * One table over many runs: a line per case (caseOf()) and step, and per column the median and the range over the seeds
 * and the strains of the case. `n` is the number of seeds x strains; a column with fewer values says so as :k. It throws
 * when the runs of a case differ in more than the seed.
 */
export function tableOf(rows: RunRow[]): string {
  const groups = new Map<string, RunRow[]>();
  const first = new Map<string, RunRow>();
  for (const r of rows) {
    const name = caseOf(r.name);
    const one = first.get(name) ?? r;
    first.set(name, one);
    for (const k of ['scene', 'backend', 'rules', 'patch', 'fresh', 'tau', 'variant'] as const)
      if (!isDeepStrictEqual(one[k], r[k]))
        throw new Error(`${one.name} and ${r.name} are one case but differ in ${k}`);
    const key = `${name} ${String(r.step)}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const lines = [['case', 'step', 'n', ...COLUMNS.map(([title]) => title)]];
  for (const g of groups.values()) {
    const cell = ([, digits, value]: (typeof COLUMNS)[number]) => {
      const v = g.map(value).filter((x) => x !== null);
      if (v.length === 0) return '-';
      const f = (x: number) => (x === Infinity ? 'inf' : x.toFixed(digits));
      const range = v.length > 1 ? ` (${f(Math.min(...v))}-${f(Math.max(...v))})` : '';
      return `${f(median(v))}${range}${v.length < g.length ? `:${String(v.length)}` : ''}`;
    };
    const count = (k: 'seed' | 'strain') => String(new Set(g.map((r) => r[k])).size);
    lines.push([caseOf(g[0]!.name), String(g[0]!.step), `${count('seed')}x${count('strain')}`, ...COLUMNS.map(cell)]);
  }
  const width = lines[0]!.map((_, i) => Math.max(...lines.map((l) => l[i]!.length)));
  return [
    'Median (range) over seeds x strains (n); :k = only k values. W in cells, inf = the band never ends. deep, thin:',
    'share of the measured arcs. cross d: fine veins that cross the contour d, per 1,000 cells of its length; not those',
    'that start less than 3 cells before d. out d: fine veins that lead inward from d, wherever they start; W+2 is',
    'W med + 2. H out: out(W + 2) / out(32). v: the moving rim, cells per step; moving: its share of the rim. own:',
    'cells. empty: share of the own cells behind W med without an agent.',
    ...lines.map((l) =>
      l
        .map((x, i) => x.padEnd(width[i]!))
        .join('  ')
        .trimEnd(),
    ),
  ].join('\n');
}

/** The rows of a run: from its margin.jsonl when that is of these rules and holds every dump, else measured again. */
export function rowsOf(dir: string): RunRow[] {
  const file = join(dir, 'margin.jsonl');
  if (existsSync(file)) {
    const rows = readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as RunRow);
    const steps = new Set(rows.map((r) => r.step));
    if (rows.every((r) => r.measures === MEASURES) && dumpsOf(dir).every((k) => steps.has(Number(k)))) return rows;
  }
  console.error(`measures ${dir}`);
  return measureAndWrite(dir);
}

/** The folders of the runs of the names under `root`: a name (or its path), or a prefix that ends with *. */
export function runsOf(root: string, names: string[]): string[] {
  const isRun = (n: string) => statSync(join(root, n)).isDirectory() && dumpsOf(join(root, n)).length > 0;
  const out = new Set<string>();
  for (const arg of names) {
    const name = basename(arg);
    const found = name.endsWith('*')
      ? readdirSync(root).filter((n) => n.startsWith(name.slice(0, -1)) && isRun(n))
      : existsSync(join(root, name)) && isRun(name)
        ? [name]
        : [];
    if (found.length === 0) throw new Error(`no run with dumps: ${join(root, name)}`);
    // By name, with the numbers in their order: -s2 before -s10.
    for (const n of found.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) out.add(join(root, n));
  }
  return [...out];
}

const isMain = process.argv[1]?.endsWith('margin.ts');
if (isMain) {
  const [what, ...names] = process.argv.slice(2);
  if (what === 'table' && names.length > 0) {
    console.log(tableOf(runsOf('research/front/out/margin', names).flatMap(rowsOf)));
  } else {
    if (!what || !existsSync(what))
      throw new Error(
        "usage: margin.ts <folder of dumps of margin.gpu.test.ts> | table <name> ... | table '<prefix>*'",
      );
    for (const r of measureAndWrite(what)) console.log(marginLine(r));
  }
}
