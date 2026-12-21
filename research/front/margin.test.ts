// The measures of the margin of the growth front (margin.ts) on synthetic fields with known answers: the exact distance,
// the width W of a full rim, the vein crossings ρ_v of radial ridges, the front speed, and a rim that ignores the
// ground of a rival and a wall. A unit test has 5 s and CI is about five times slower: each one stays small.
import { describe, expect, it } from 'vitest';
import { edt, freeGround, margin, ownerOf, rimOf, NONE, type MarginFields } from './margin';

/** A square grid with a disc of reached ground of radius R in its middle, everything open, one strain. */
function disc(side: number, R: number, step = 10_000) {
  const cells = side * side;
  const f: MarginFields = {
    w: side,
    h: side,
    step,
    open: new Uint8Array(cells).fill(1),
    reached: new Uint8Array(cells),
    F: new Uint32Array(cells),
    own: new Uint8Array(cells),
    occ: new Uint8Array(cells),
    trail: new Float32Array(cells),
    B: new Float32Array(cells),
    D: new Float32Array(cells),
  };
  const rho = new Float32Array(cells);
  const angle = new Float32Array(cells);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const c = y * side + x;
      const [dx, dy] = [x + 0.5 - side / 2, y + 0.5 - side / 2];
      rho[c] = Math.hypot(dx, dy);
      angle[c] = Math.atan2(dy, dx);
      if (rho[c] > R) continue;
      f.reached[c] = 1;
      f.own[c] = 1;
      f.F[c] = 1;
    }
  return { f, rho, angle };
}

describe('margin of the growth front', () => {
  it('computes the exact Euclidean distance', () => {
    const [w, h] = [37, 23];
    const source = new Uint8Array(w * h);
    let seed = 7;
    for (let c = 0; c < w * h; c++) {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      source[c] = seed % 29 === 0 ? 1 : 0;
    }
    const { d2, near } = edt(source, w, h);
    for (let c = 0; c < w * h; c++) {
      let best = Infinity;
      for (let m = 0; m < w * h; m++)
        if (source[m]) best = Math.min(best, ((c % w) - (m % w)) ** 2 + (Math.floor(c / w) - Math.floor(m / w)) ** 2);
      expect(d2[c]).toBe(best);
      const m = near[c]!;
      expect(((c % w) - (m % w)) ** 2 + (Math.floor(c / w) - Math.floor(m / w)) ** 2).toBe(best);
    }
  });

  // The edge of a sheet of n rows of agents lies at r = n + 0.5: r counts from the centre of the free cell (margin.ts,
  // the note on W).
  // A sheet with an agent on a share `p` of its cells (a fixed hash of the cell decides).
  const sheet = (n: number, p: number) => {
    const R = 70;
    const { f, rho } = disc(160, R);
    for (let c = 0; c < f.occ.length; c++) {
      if (!f.own[c]) continue;
      // The full rim, and a sparse network behind it: one cell in ten.
      if (rho[c]! > R - n) f.occ[c] = (Math.imul(c, 2654435761) >>> 0) % 100 < p * 100 ? 1 : 0;
      else f.occ[c] = c % 10 === 3 ? 1 : 0;
    }
    return margin(f).row;
  };

  // The edge of a full sheet of n rows lies at r = n + 0.5 (margin.ts, the note on W).
  it.each([3, 6, 12])('finds the width of a full rim of %i rows within 1 cell', (n) => {
    const row = sheet(n, 1);
    expect(row.arcs).toBeGreaterThan(15);
    expect(Math.abs(row.W! - (n + 0.5))).toBeLessThan(1);
    expect(Math.abs(row.Wmedian! - (n + 0.5))).toBeLessThan(1);
    expect(row.arcsDeep).toBe(0);
  });

  // A sheet with agents on 55 % of its cells reads about half a row less: at its edge a square of 5 × 5 holds less
  // than THICK of agents one row sooner.
  it.each([6, 12])('finds the width of a rim of %i rows with agents on 55 % of its cells within 1 cell', (n) => {
    const row = sheet(n, 0.55);
    expect(Math.abs(row.W! - n)).toBeLessThan(1);
    expect(Math.abs(row.Wmedian! - n)).toBeLessThan(1);
  });

  // A ragged rim: 3 rows with an agent on one cell in five, then a full sheet of 9 rows, then the sparse network. Its
  // band reaches to r = 12.5, and the first fall below 0.5, the rule as written, reads 0.
  it('takes the outer edge of the full band behind a ragged rim', () => {
    const R = 70;
    const { f, rho } = disc(160, R);
    for (let c = 0; c < f.occ.length; c++) {
      if (!f.own[c]) continue;
      if (rho[c]! > R - 3) f.occ[c] = c % 5 === 1 ? 1 : 0;
      else if (rho[c]! > R - 12) f.occ[c] = 1;
      else f.occ[c] = c % 10 === 3 ? 1 : 0;
    }
    const { row } = margin(f);
    expect(Math.abs(row.W! - 12.5)).toBeLessThan(1);
    expect(Math.abs(row.Wmedian! - 12.5)).toBeLessThan(1);
    expect(row.first).toBe(0);
    expect(row.fringe!).toBeGreaterThan(1);
    expect(row.fringe!).toBeLessThan(4);
  });

  // The thickness of measure.ts counts the free ground in the square: the first shell of a sheet of 55 % reads thin, as
  // a ragged rim would.
  it('reads the rim of a sheet of 55 % as thin when the square counts the free ground', () => {
    const row = sheet(12, 0.55);
    expect(row.phi[1]).toBeGreaterThan(0.9);
    expect(row.open.phi[1]).toBeLessThan(0.5);
    expect(row.open.first).toBe(0);
    expect(Math.abs(row.open.W! - row.W!)).toBeLessThan(0.5);
  });

  it('finds N radial ridges at their spacing', () => {
    const [R, N] = [90, 12];
    const { f, rho, angle } = disc(200, R);
    for (let c = 0; c < f.D.length; c++) {
      if (!f.own[c]) continue;
      f.B[c] = 1;
      // The distance of the cell from the nearest ridge, along the circle through it.
      const k = Math.round((angle[c]! * N) / (2 * Math.PI));
      const off = Math.abs(angle[c]! - (2 * Math.PI * k) / N) * rho[c]!;
      f.D[c] = off < 1 ? 0.3 : 0.02;
    }
    const { row } = margin(f);
    for (const d of [4, 8, 16, 32, 64]) {
      const at = row.veins.find((v) => v.d === d)!;
      expect(at.fine.parts).toBe(N);
      expect(at.vein.parts).toBe(N);
      // The contour lies about R + 0.5 − d from the middle: the free cells start half a cell beyond R.
      const spacing = (2 * Math.PI * (R + 0.5 - d)) / N;
      expect(Math.abs(at.fine.rho * spacing - 1)).toBeLessThan(0.1);
    }
  });

  it('measures the front speed from the age of the ground', () => {
    const [R, v, step] = [70, 0.02, 10_000];
    const { f, rho } = disc(160, R, step);
    for (let c = 0; c < f.F.length; c++) if (f.own[c]) f.F[c] = step - Math.round((R - rho[c]!) / v);
    const { row } = margin(f);
    expect(row.speed).not.toBeNull();
    expect(Math.abs(row.speed!.v / v - 1)).toBeLessThan(0.05);
    // About one cell of distance per band of age.
    expect(row.band).toBe(50);
  });

  it('takes no rim at the ground of a rival, at a wall or at a small pocket', () => {
    const [w, h] = [120, 100];
    const cells = w * h;
    const open = new Uint8Array(cells).fill(1);
    const reached = new Uint8Array(cells);
    const trail = new Float32Array(2 * cells);
    const territory = new Uint8Array(cells);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c = y * w + x;
        if (y < 5)
          open[c] = 0; // a wall along the top
        else if (y < 70) {
          const pocket = x >= 20 && x < 25 && y >= 30 && y < 35;
          reached[c] = pocket ? 0 : 1;
          territory[c] = x < 60 ? 1 : 2;
          trail[(x < 60 ? 0 : 1) * cells + c] = 1;
        }
      }
    const owner = ownerOf(reached, trail, territory, 2, cells);
    expect(owner[50 * w + 10]).toBe(0);
    expect(owner[50 * w + 100]).toBe(1);
    expect(owner[32 * w + 22]).toBe(NONE);
    const free = freeGround(open, reached, w, h);
    expect(free[32 * w + 22]).toBe(0);
    expect(free[80 * w + 22]).toBe(1);
    const own = Uint8Array.from(owner, (o) => (o === 0 ? 1 : 0));
    const rim = rimOf(own, free, w, h);
    const rows = new Set<number>();
    let count = 0;
    for (let c = 0; c < cells; c++)
      if (rim[c]) {
        rows.add(Math.floor(c / w));
        count++;
      }
    expect([...rows]).toEqual([69]);
    expect(count).toBe(60);
    const fields: MarginFields = {
      w,
      h,
      step: 100,
      open,
      reached,
      F: Uint32Array.from(reached),
      own,
      occ: new Uint8Array(cells),
      trail: trail.subarray(0, cells),
      B: new Float32Array(cells),
      D: new Float32Array(cells),
    };
    const { row, maps } = margin(fields);
    expect(row.rim).toBe(60);
    // Beside the rival and beside the wall the distance runs to the free ground below, not to the border.
    expect(maps.r[30 * w + 59]).toBe(40);
    expect(maps.r[5 * w + 10]).toBe(65);
    expect(maps.r[30 * w + 19]).toBe(40);
  });
});
