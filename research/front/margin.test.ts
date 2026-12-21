// The measures of the margin of the growth front (margin.ts) on synthetic fields with known answers: the exact distance,
// the width W of a full rim, the vein crossings ρ_v of radial ridges, the front speed, and a rim that ignores the
// ground of a rival and a wall. A unit test has 5 s and CI is about five times slower: each one stays small.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  arcsOf,
  components,
  edt,
  freeGround,
  fullBand,
  margin,
  measureFolder,
  ownerOf,
  quantile,
  rimOf,
  NONE,
  type MarginFields,
} from './margin';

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

  // A strain behind the ground of a rival: A holds x < 60, y < 80, B holds 60 ≤ x < 80, y < 80, the rest is free. A's
  // rim is row 79 alone, and r counts to the free ground below it, not to the free ground beyond B (x ≥ 80).
  it('measures r to the own front of a strain behind a rival', () => {
    const [w, h] = [120, 110];
    const cells = w * h;
    const f: MarginFields = {
      w,
      h,
      step: 100,
      open: new Uint8Array(cells).fill(1),
      reached: new Uint8Array(cells),
      F: new Uint32Array(cells),
      own: new Uint8Array(cells),
      occ: new Uint8Array(cells),
      trail: new Float32Array(cells),
      B: new Float32Array(cells),
      D: new Float32Array(cells),
    };
    for (let y = 0; y < 80; y++)
      for (let x = 0; x < 80; x++) {
        const c = y * w + x;
        f.reached[c] = 1;
        f.F[c] = 1;
        f.own[c] = x < 60 ? 1 : 0;
      }
    const { row, maps } = margin(f);
    expect(row.rim).toBe(60);
    expect(maps.r[10 * w + 59]).toBe(70);
    // Each shell holds one row of A, 60 cells: the strip of A beside B joins no shell twice.
    for (let d = 1; d <= 80; d++) expect(row.shell[d]).toBe(60);
  });

  // A straight edge: the 5 × 5 square at THICK 0.4 counts the row beyond a full sheet of n rows as full (margin.ts, the
  // note on W), so W reads n + 1.5.
  it.each([4, 8])('finds the width of a straight full band of %i rows at n + 1.5', (n) => {
    const [w, h, edge] = [120, 90, 70];
    const cells = w * h;
    const f: MarginFields = {
      w,
      h,
      step: 100,
      open: new Uint8Array(cells).fill(1),
      reached: new Uint8Array(cells),
      F: new Uint32Array(cells),
      own: new Uint8Array(cells),
      occ: new Uint8Array(cells),
      trail: new Float32Array(cells),
      B: new Float32Array(cells),
      D: new Float32Array(cells),
    };
    for (let c = 0; c < w * edge; c++) {
      [f.reached[c], f.F[c], f.own[c]] = [1, 1, 1];
      f.occ[c] = Math.floor(c / w) >= edge - n ? 1 : c % 10 === 3 ? 1 : 0;
    }
    const { row } = margin(f);
    expect(row.rim).toBe(w);
    expect(Math.abs(row.W! - (n + 1.5))).toBeLessThan(1);
    expect(Math.abs(row.Wmedian! - (n + 1.5))).toBeLessThan(1);
    expect(row.arcsShallow).toBe(0);
  });

  it('cuts the rim of a disc into connected arcs of about ARC cells', () => {
    const { f } = disc(160, 70);
    const free = freeGround(f.open, f.reached, 160, 160);
    const rim = rimOf(f.own, free, 160, 160);
    const { arc, arcs } = arcsOf(rim, 160, 160);
    expect(arcs).toBeGreaterThan(15);
    for (let a = 0; a < arcs; a++) {
      const mine = Uint8Array.from(arc, (x) => (x === a ? 1 : 0));
      const { sizes } = components(mine, 160, 160);
      // One connected piece of 10 to 30 rim cells.
      expect(sizes.length).toBe(1);
      expect(sizes[0]).toBeGreaterThanOrEqual(10);
      expect(sizes[0]).toBeLessThanOrEqual(30);
    }
    for (let c = 0; c < rim.length; c++) expect(arc[c]! >= 0).toBe(rim[c] === 1);
  });

  // A lobed rim: a disc with 12 small lobes. Each cell goes to the arc of its nearest rim cell, so the arcs on a lobe
  // keep a region of few shells. They are shallow, not deep, and stay out of the quantiles.
  it('leaves the shallow arcs of a lobed rim out of the quantiles', () => {
    const [side, R, n] = [160, 50, 6];
    const { f, rho, angle } = disc(side, R);
    for (let c = 0; c < f.own.length; c++) {
      for (let k = 0; k < 12; k++) {
        const a = (2 * Math.PI * k) / 12;
        const [x, y] = [rho[c]! * Math.cos(angle[c]!), rho[c]! * Math.sin(angle[c]!)];
        if (Math.hypot(x - (R + 3) * Math.cos(a), y - (R + 3) * Math.sin(a)) > 6) continue;
        [f.reached[c], f.own[c], f.F[c]] = [1, 1, 1];
      }
    }
    const outside = Uint8Array.from(f.own, (o) => 1 - o);
    const depth = edt(outside, side, side).d2;
    for (let c = 0; c < f.own.length; c++) if (f.own[c]) f.occ[c] = depth[c]! <= n * n ? 1 : c % 10 === 3 ? 1 : 0;
    const { row } = margin(f);
    expect(row.arcsShallow).toBeGreaterThan(0);
    expect(row.arcsDeep).toBe(0);
    expect(row.arcsMeasured).toBe(row.arcs - row.arcsShallow);
    expect(Math.abs(row.Wmedian! - (n + 0.5))).toBeLessThan(1);
    expect(row.Wp90).not.toBeNull();
    expect(row.Wp90!).toBeLessThan(n + 2.5);
  });

  // A profile with a dip of one shell inside the band and one at its inner edge: the band must last 2 shells to start
  // and to end.
  it('takes a lasting band over a dip of one shell', () => {
    const phi = [0.2, 0.6, 0.3, 0.9, 0.9, 0.4, 0.9, 0.9, 0.2, 0.1, 0.1, 0.1];
    const pos = phi.map((_, i) => i + 1);
    const all = phi.map(() => 10);
    const band = fullBand(
      pos,
      phi.map((p) => p * 10),
      all,
    );
    expect(band.from).toBeCloseTo(3 + 0.2 / 0.6, 6);
    expect(band.to).toBeCloseTo(8 + 0.4 / 0.7, 6);
    expect(band.ends).toBe(true);
    expect(band.plain).toBeCloseTo(2 + 0.1 / 0.3, 6);
    expect(band.first).toBe(0);
    // A fall at the last shell is no seen end; one shell at 0.5 is no band.
    expect(fullBand([1, 2, 3, 4], [9, 9, 9, 1], [10, 10, 10, 10]).ends).toBe(false);
    expect(fullBand([1, 2, 3, 4], [1, 9, 1, 1], [10, 10, 10, 10]).to).toBe(0);
  });

  it('interpolates the quantiles', () => {
    expect(quantile([4, 1, 3, 2], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4], 0.9)).toBeCloseTo(3.7, 9);
    expect(quantile([1, 2, Infinity], 0.5)).toBe(2);
    expect(quantile([1, 2, Infinity], 0.9)).toBe(Infinity);
    expect(quantile([Infinity, Infinity], 0.5)).toBe(Infinity);
    expect(quantile([], 0.5)).toBeNaN();
  });

  // The fresh D of the thin fringe at the rim, as the Crown shows it at step 8,001: a body on 65 % of the cells of the
  // first 4 rows, with D from 0 to 0.2, and an even D behind. Its ridges are parts of up to 10 cells. They count as short,
  // not as veins.
  it('counts no veins in the speckle of fresh D at the rim', () => {
    const R = 70;
    const { f, rho } = disc(160, R);
    for (let c = 0; c < f.own.length; c++) {
      if (!f.own[c]) continue;
      const r = R + 0.5 - rho[c]!;
      const hash = (Math.imul(c, 2654435761) >>> 0) / 2 ** 32;
      const noise = (Math.imul(c ^ 0x5bd1e995, 2246822519) >>> 0) / 2 ** 32;
      f.B[c] = r > 4 || hash < 0.65 ? 1 : 0;
      f.D[c] = r > 4 ? 0.02 : 0.2 * noise ** 2;
    }
    const { row } = margin(f);
    for (const v of row.veins) expect(v.fine.parts).toBe(0);
    expect(row.ridges.fine.long).toBe(0);
    for (const d of [2, 4]) expect(row.veins.find((v) => v.d === d)!.fine.short).toBeGreaterThan(20);
  });

  it('gives a cell of two territories to the strain with the most trail', () => {
    const cells = 5;
    const reached = Uint8Array.from([1, 1, 1, 1, 0]);
    const territory = Uint8Array.from([3, 3, 3, 0, 3]);
    const trail = Float32Array.from([1, 3, 0, 0, 9, 2, 2, 0, 1, 9]);
    expect([...ownerOf(reached, trail, territory, 2, cells)]).toEqual([1, 0, 0, 1, NONE]);
  });

  // A dump folder of margin.gpu.test.ts: the front stamp counts only where the cell has slime that has not expired.
  it('takes only the ground with live slime as reached in a dump', () => {
    const [w, h, step, slimeSteps] = [100, 100, 1000, 500];
    const cells = w * h;
    const dir = mkdtempSync(join(tmpdir(), 'margin-'));
    try {
      const F = new Uint32Array(cells);
      const S = new Uint32Array(cells);
      let disc = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const c = y * w + x;
          const r = Math.hypot(x + 0.5 - 50, y + 0.5 - 50);
          if (r > 40) continue;
          F[c] = 10;
          // Live slime inside radius 30; expired slime from 30 to 40; a pocket of 5 × 5 cells with a stamp but no slime.
          const pocket = x >= 45 && x < 50 && y >= 45 && y < 50;
          S[c] = pocket ? 0 : r <= 30 ? step - 100 : 100;
          if (r <= 30 && !pocket) disc++;
        }
      const write = (name: string, a: ArrayBufferView) => {
        writeFileSync(join(dir, `001000-${name}`), new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
      };
      writeFileSync(
        join(dir, '001000.json'),
        JSON.stringify({
          scene: 'test',
          rules: false,
          patch: {},
          seed: 1,
          step,
          w,
          h,
          backend: 'none',
          strains: 1,
          slimeSteps,
          fresh: 0.2,
          tau: 100,
        }),
      );
      write('trail.f32', new Float32Array(cells));
      write('D.f32', new Float32Array(cells));
      write('B.f32', new Float32Array(cells));
      write('F.u32', F);
      write('S.u32', S);
      write('terr.u8', new Uint8Array(cells));
      write('occ.u8', new Uint8Array(cells));
      write('open.u8', new Uint8Array(cells).fill(1));
      const [row] = measureFolder(dir);
      expect(row!.own).toBe(disc);
      // The rim lies at the edge of the live slime: the expired slime is free ground, the pocket without slime is not.
      const live = Uint8Array.from(S, (v) => (v === step - 100 ? 1 : 0));
      const free = freeGround(new Uint8Array(cells).fill(1), live, w, h);
      expect(row!.rim).toBe(rimOf(live, free, w, h).reduce((a, x) => a + x, 0));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
