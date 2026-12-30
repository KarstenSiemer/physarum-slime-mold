// The measures of the margin of the growth front (margin.ts) on synthetic fields with known answers: the exact distance,
// the width W of a full rim, the vein crossings ρ_v of radial ridges, the front speed, and a rim that ignores the
// ground of a rival and a wall. A unit test has 5 s and CI is about five times slower: each one stays small.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  arcsOf,
  caseOf,
  components,
  edt,
  freeGround,
  frontSpeed,
  fullBand,
  margin,
  measureFolder,
  outParts,
  ownerOf,
  quantile,
  rimOf,
  roomAt,
  rowsOf,
  runsOf,
  tableOf,
  FIT_AGE,
  LEAST_CONTOUR,
  MEASURES,
  NONE,
  type MarginFields,
  type RunRow,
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
      // Each ridge crosses the contour.
      expect(at.fine.through).toBe(N);
      expect(at.vein.through).toBe(N);
      // The contour lies about R + 0.5 − d from the middle: the free cells start half a cell beyond R.
      const spacing = (2 * Math.PI * (R + 0.5 - d)) / N;
      expect(Math.abs(at.fine.rho! * spacing - 1)).toBeLessThan(0.1);
      expect(at.fine.rhoThrough).toBe(at.fine.rho);
    }
  });

  // Radial ridges that end 1 cell behind the contour d = 16, and a ring of high D along the rim at r = 7 to 9: both lie
  // on a contour, neither crosses it. A spiral ridge drifts from r 4 to 12 over 60 cells and does not cross either.
  it('counts tips and ridges along the rim as parts, but not as crossings', () => {
    const [R, N] = [90, 12];
    const { f, rho, angle } = disc(200, R);
    const draw = (high: (r: number, c: number) => boolean) => {
      for (let c = 0; c < f.D.length; c++) {
        if (!f.own[c]) continue;
        f.B[c] = 1;
        f.D[c] = high(R + 0.5 - rho[c]!, c) ? 0.3 : 0.02;
      }
      return margin(f).row;
    };
    const at = (row: ReturnType<typeof draw>, d: number) => row.veins.find((v) => v.d === d)!.fine;
    const ring = draw((r) => Math.abs(r - 8) < 1);
    expect(at(ring, 8).parts).toBeGreaterThan(0);
    for (const v of ring.veins) expect(v.fine.through).toBe(0);
    expect(at(ring, 8).rhoThrough).toBe(0);
    const tips = draw((r, c) => {
      const k = Math.round((angle[c]! * N) / (2 * Math.PI));
      return r > 15 && Math.abs(angle[c]! - (2 * Math.PI * k) / N) * rho[c]! < 1;
    });
    expect(at(tips, 16).parts).toBe(N);
    expect(at(tips, 16).through).toBe(0);
    expect(at(tips, 32).through).toBe(N);
    const spiral = draw((r, c) => {
      const along = angle[c]! * rho[c]!;
      return along > 0 && along < 60 && Math.abs(r - (4 + (8 * along) / 60)) < 1.2;
    });
    expect(at(spiral, 8).parts).toBeGreaterThan(0);
    expect(at(spiral, 8).through).toBe(0);
  });

  // Ground with a straight rim, along a row or along a diagonal, a full sheet of 12 rows and one agent on ten cells
  // behind it. `high` says by r and the place along the rim where D is 0.3 and not 0.02.
  const straight = (diagonal: boolean, high: (r: number, along: number) => boolean) => {
    const side = 170;
    const { f } = disc(side, 0);
    const at = (c: number) => [c % side, Math.floor(c / side)] as const;
    for (let c = 0; c < f.own.length; c++) {
      const [x, y] = at(c);
      const inside = diagonal ? x + y < 220 : y < 120;
      [f.reached[c], f.own[c], f.F[c], f.B[c]] = inside ? [1, 1, 1, 1] : [0, 0, 0, 0];
    }
    const { r } = margin(f).maps;
    for (let c = 0; c < f.own.length; c++) {
      if (!f.own[c]) continue;
      const [x, y] = at(c);
      f.occ[c] = r[c]! <= 12 || c % 10 === 3 ? 1 : 0;
      f.D[c] = high(r[c]!, diagonal ? (x - y) / Math.SQRT2 + 200 : x) ? 0.3 : 0.02;
    }
    return margin(f).row;
  };

  // The pattern that the study looks for: a comb of veins, 3 cells wide and one every 20 cells, that starts right
  // behind the sheet. No vein crosses W + 2 on both sides, because the sheet holds none, but each leads inward.
  it.each([
    [false, 13],
    [false, 14],
    [true, 13],
    [true, 14],
  ])('counts the veins that start right behind the sheet (diagonal rim %s, from r > %i)', (diagonal, from) => {
    const row = straight(diagonal, (r, along) => r > from && along % 20 < 3);
    const { fine, vein } = row.near!;
    expect(fine.parts).toBeGreaterThanOrEqual(8);
    expect([fine.through, fine.out, vein.out]).toEqual([0, fine.parts, fine.parts]);
    expect(Math.abs(row.HfineOut! - 1)).toBeLessThan(0.15);
    expect(Math.abs(row.HveinOut! - 1)).toBeLessThan(0.15);
  });

  // A ridge along the rim of up to 6 rows, wherever it lies on the contour W + 2, and a step of D at the edge of the
  // sheet, which reads as a ridge of a few rows: neither leads inward.
  it.each([false, true])(
    'counts no ridge along the rim as a vein that leads inward (diagonal rim %s)',
    (diagonal) => {
      for (const [from, rows] of [
        [11, 6],
        [13, 6],
        [14, 3],
      ] as const) {
        const ring = straight(diagonal, (r) => r >= from && r < from + rows).near!.fine;
        expect(ring.parts).toBeGreaterThan(0);
        expect([ring.out, ring.rhoOut]).toEqual([0, 0]);
      }
      for (const edge of [11, 12, 13, 14]) {
        expect(straight(diagonal, (r) => r > edge).near!.fine.out).toBe(0);
        expect(straight(diagonal, (r) => r <= edge).near!.fine.out).toBe(0);
      }
    },
    60_000,
  ); // 11 measurements: over the 5 s of the default on a busy machine

  // Ridges drawn on a grid whose row is r, on the contour d = 10: a vein; a tip that a short bar on the side of the rim
  // joins to the vein; a ridge that slants to r = 20 over 40 cells; and a vein with a kink of 5 cells.
  it('follows a ridge from its contour inward, neither back to the rim nor along it', () => {
    const [w, h, d] = [120, 40, 10];
    const V = new Uint8Array(w * h);
    const r = Float64Array.from(V, (_, c) => Math.floor(c / w));
    const on = Array.from({ length: w }, (_, x) => d * w + x);
    const column = (x: number, from: number, to: number) => {
      for (let y = from; y <= to; y++) V[y * w + x] = 1;
    };
    column(10, 8, 30);
    expect(outParts(V, r, on, d, w, h)).toBe(1);
    V[9 * w + 11] = 1;
    column(12, 9, 10);
    expect(outParts(V, r, on, d, w, h)).toBe(1);
    for (let x = 0; x < 48; x++) V[(8 + Math.floor(x / 4)) * w + 40 + x] = 1;
    expect(outParts(V, r, on, d, w, h)).toBe(1);
    column(100, 8, 12);
    for (let x = 100; x <= 105; x++) V[12 * w + x] = 1;
    column(105, 12, 30);
    expect(outParts(V, r, on, d, w, h)).toBe(2);
  });

  // The ground is deep only under the first `deep` of 100 columns; under the others r ends at 33.
  it.each([
    [30, false],
    [60, true],
  ])('has room for crossings when at least half of the contour has deep ground (%i columns: %s)', (deep, room) => {
    const [w, h] = [100, 60];
    const own = new Uint8Array(w * h).fill(1);
    const r = Float64Array.from(own, (_, c) => (c % w < deep ? Math.floor(c / w) : Math.min(33, Math.floor(c / w))));
    const on = Array.from({ length: w }, (_, x) => 32 * w + x);
    expect(roomAt(r, own, on, 32, 3, w, h)).toBe(room);
    expect(roomAt(r, own, [], 32, 3, w, h)).toBe(false);
  });

  it('gives no H on a short contour 32', () => {
    const { f, rho, angle } = disc(100, 37);
    for (let c = 0; c < f.own.length; c++) {
      if (!f.own[c]) continue;
      const off = Math.abs(angle[c]! - (Math.round((angle[c]! * 2) / Math.PI) * Math.PI) / 2) * rho[c]!;
      [f.B[c], f.D[c], f.occ[c]] = [1, off < 1 ? 0.3 : 0.02, rho[c]! > 31 || c % 10 === 3 ? 1 : 0];
    }
    const { row } = margin(f);
    expect(row.near!.fine.out).toBe(4);
    expect(row.veins.find((v) => v.d === 32)!.fine.parts).toBeGreaterThan(0);
    expect([row.Hfine, row.Hvein, row.HfineOut]).toEqual([null, null, null]);
  });

  // Where no vein has room to cross, 0 crossings are no measure: a strip of 68 rows with a rim on both sides reaches
  // r = 34, so its contour 32 is long but nothing lies at r ≥ 35. A disc of radius 37 reaches 37 on a contour of about
  // 35 cells, too short for a rate.
  it('gives no rate of crossings where they have no room', () => {
    const { f: strip } = disc(140, 0);
    for (let c = 0; c < strip.own.length; c++) {
      const y = Math.floor(c / 140);
      const inside = y >= 30 && y < 98;
      [strip.reached[c], strip.own[c], strip.F[c]] = inside ? [1, 1, 1] : [0, 0, 0];
    }
    const at = (f: MarginFields, d: number) => margin(f).row.veins.find((v) => v.d === d)!.fine;
    const thin = at(strip, 32);
    expect(thin.length).toBeGreaterThan(LEAST_CONTOUR);
    expect([thin.rho, thin.rhoThrough, thin.rhoOut]).toEqual([0, null, null]);
    // At d = 16 there is room for both.
    expect([at(strip, 16).rhoThrough, at(strip, 16).rhoOut]).toEqual([0, 0]);
    const small = at(disc(100, 37).f, 32);
    expect(small.length).toBeLessThan(LEAST_CONTOUR);
    expect(small.length).toBeGreaterThan(30);
    expect([small.rho, small.rhoThrough]).toEqual([0, null]);
  });

  // `lead` rows at the rim are as young as the front itself, as in the start scene, where the line meets r = 2 to 3 at
  // the age 0. WageCells must hold that part too.
  it.each([0, 4])('measures the front speed from the age of the ground (a lead of %i rows)', (lead) => {
    const [R, v, step, n] = [70, 0.02, 10_000, 10];
    const { f, rho } = disc(160, R, step);
    for (let c = 0; c < f.F.length; c++) {
      if (!f.own[c]) continue;
      f.F[c] = step - Math.round(Math.max(0, R - lead - rho[c]!) / v);
      f.occ[c] = rho[c]! > R - n || c % 10 === 3 ? 1 : 0;
    }
    const { row } = margin(f);
    expect(row.speed).not.toBeNull();
    expect(Math.abs(row.speed!.v / v - 1)).toBeLessThan(0.06);
    expect(Math.abs(row.speed!.r0 - lead)).toBeLessThan(1);
    expect(row.moving).toBe(1);
    expect([row.speed!.from, row.speed!.to]).toEqual([0, FIT_AGE]);
    // About one cell of distance per band of age.
    expect(Math.abs(row.band - 50)).toBeLessThan(4);
    // The width by age, as cells, is the width by distance.
    expect(Math.abs(row.WageCells! - row.W!)).toBeLessThan(1);
  });

  // A strip of 40 rows whose right end moves at v = 0.02, and whose long sides stand: r saturates at the distance to the
  // sides, with a median of 10 cells at the age 500. A fit over the older ground too reads far below v.
  const strip = (body: number) => {
    const [w, h, step, v, end] = [200, 120, 10_000, 0.02, 180];
    const cells = w * h;
    const f: MarginFields = {
      w,
      h,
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
    for (let y = 0; y < h; y++)
      for (let x = 0; x < end; x++) {
        if (!(y >= 40 && y < 80) && !(x < body && y >= 5 && y < 115)) continue;
        const c = y * w + x;
        [f.reached[c], f.own[c]] = [1, 1];
        f.F[c] = Math.max(1, step - Math.round((end - 0.5 - x) / v));
      }
    return margin(f).row;
  };

  // `body` is the length of a body of 110 rows at the left end: with it the deepest r lies far beyond that of the strip,
  // and the fit must see by itself that r no longer grows.
  it.each([0, 90])('fits the front speed only where r still grows (a body of %i columns)', (body) => {
    const row = strip(body);
    expect(Math.abs(row.speed!.v / 0.02 - 1)).toBeLessThan(0.1);
    expect(row.speed!.from).toBe(0);
    expect(row.speed!.to).toBeGreaterThanOrEqual(400);
    expect(row.speed!.to).toBeLessThanOrEqual(650);
    // The speed is that of the end alone. Of the rim of the strip, 38 cells of the end and 16 of each long side are
    // young, of 398; the body adds a rim that stands.
    if (body === 0) expect(row.moving).toBeCloseTo(70 / 398, 3);
    else expect(row.moving!).toBeLessThan(70 / 398);
  });

  it('gives no front speed with fewer than 3 bins, and follows a slow front to the end', () => {
    const ages = Array.from({ length: 1600 }, (_, i) => i / 2);
    expect(
      frontSpeed(
        ages,
        ages.map((a) => 1 + 0.02 * a),
        5,
      ),
    ).toBeNull();
    // r in whole cells: the median stands for up to 500 steps between two values.
    const slow = frontSpeed(
      ages,
      ages.map((a) => Math.round(1 + 0.002 * a)),
      40,
    );
    expect(slow!.to).toBe(FIT_AGE);
    expect(slow!.v).toBeGreaterThan(0.001);
    expect(slow!.v).toBeLessThan(0.004);
  });

  // A flat sheet of D beside a rival, 110 rows deep: the rival's ground holds no D of this strain, and no ridge may
  // stand on the border.
  it('finds no veins in a flat sheet beside a rival', () => {
    const [w, h] = [140, 130];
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
    for (let c = 0; c < w * 110; c++) {
      [f.reached[c], f.F[c]] = [1, 1];
      if (c % w >= 70) continue;
      [f.own[c], f.B[c], f.D[c]] = [1, 1, 0.06];
    }
    const { row } = margin(f);
    for (const k of ['fine', 'vein'] as const) {
      expect(row.ridges[k]).toEqual({ long: 0, short: 0, longCells: 0, shortCells: 0 });
      for (const v of row.veins) expect([v[k].cells, v[k].parts, v[k].rho]).toEqual([70, 0, 0]);
    }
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
    // W lies halfway between two rows here, and so does the contour W + 2: it holds one row all the same.
    expect(row.Wmedian! % 1).toBe(0.5);
    expect(row.near!.fine.cells).toBe(w);
    expect(row.near!.fine.rho).toBe(0);
    // Behind the band one cell in ten holds an agent.
    expect(row.emptyBehind!).toBeCloseTo(0.9, 1);
  });

  it('gives no ρ_v on a contour deeper than the colony', () => {
    const { f } = disc(100, 30);
    const { row } = margin(f);
    const deep = row.veins.find((v) => v.d === 64)!;
    expect(deep.fine.cells).toBe(0);
    expect([deep.fine.rho, deep.fine.rhoCells, deep.fine.rhoThrough, deep.finePerMm]).toEqual([null, null, null, null]);
    expect(row.veins.find((v) => v.d === 16)!.fine.rho).toBe(0);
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

  /** Writes a dump of one strain into `dir`; fields that are not given are zeros, and the ground is all open. */
  const dump = (dir: string, k: string, head: object, fields: Record<string, ArrayBufferView> = {}) => {
    const cells = 100 * 100;
    const all: Record<string, ArrayBufferView> = {
      'trail.f32': new Float32Array(cells),
      'D.f32': new Float32Array(cells),
      'B.f32': new Float32Array(cells),
      'F.u32': new Uint32Array(cells),
      'S.u32': new Uint32Array(cells),
      'terr.u8': new Uint8Array(cells),
      'occ.u8': new Uint8Array(cells),
      'open.u8': new Uint8Array(cells).fill(1),
      ...fields,
    };
    for (const [name, a] of Object.entries(all))
      writeFileSync(join(dir, `${k}-${name}`), new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
    const base = {
      scene: 'test',
      rules: false,
      patch: {},
      seed: 1,
      step: Number(k),
      w: 100,
      h: 100,
      backend: 'none',
      strains: 1,
      slimeSteps: 500,
      fresh: 0.2,
      tau: 100,
    };
    writeFileSync(join(dir, `${k}.json`), JSON.stringify({ ...base, ...head }));
  };
  const inFolder = (run: (dir: string) => void) => {
    const dir = mkdtempSync(join(tmpdir(), 'margin-'));
    try {
      run(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  // A dump folder of margin.gpu.test.ts: the front stamp counts only where the cell has slime that has not expired.
  it('takes only the ground with live slime as reached in a dump', () => {
    const [w, h, step] = [100, 100, 1000];
    const cells = w * h;
    inFolder((dir) => {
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
      dump(dir, '001000', {}, { 'F.u32': F, 'S.u32': S });
      const [row] = measureFolder(dir);
      expect(row!.own).toBe(disc);
      // The rim lies at the edge of the live slime: the expired slime is free ground, the pocket without slime is not.
      const live = Uint8Array.from(S, (v) => (v === step - 100 ? 1 : 0));
      const free = freeGround(new Uint8Array(cells).fill(1), live, w, h);
      expect(row!.rim).toBe(rimOf(live, free, w, h).reduce((a, x) => a + x, 0));
    });
  });

  it('copies the case of a run into its rows and refuses dumps of two runs in one folder', () => {
    inFolder((dir) => {
      const head = { rules: true, patch: { drift: 0 }, fresh: 0.05, tau: 5 };
      dump(dir, '001000', { ...head, alive: [7] });
      dump(dir, '002000', { ...head, alive: [9] });
      const rows = measureFolder(dir);
      expect(rows.map((r) => [r.step, r.alive])).toEqual([
        [1000, 7],
        [2000, 9],
      ]);
      for (const r of rows) expect(r).toMatchObject({ ...head, variant: null, strain: 0, measures: MEASURES });
      dump(dir, '002000', { ...head, patch: { drift: 1 }, variant: 'even' });
      expect(() => measureFolder(dir)).toThrow(/differ in patch, variant/);
      dump(dir, '001000', { ...head, variant: 'even' });
      dump(dir, '002000', { ...head, variant: 'even' });
      expect(measureFolder(dir)[0]!.variant).toBe('even');
    });
  });

  it('reads the rows of a run again and measures a run whose rows are old or short of a dump', () => {
    inFolder((root) => {
      for (const name of ['a-s10', 'a-s2', 'ab-s1']) {
        mkdirSync(join(root, name));
        dump(join(root, name), '001000', {});
      }
      mkdirSync(join(root, 'a-empty'));
      writeFileSync(join(root, 'a-s2.log'), '');
      const names = (args: string[]) => runsOf(root, args).map((d) => basename(d));
      expect(names(['a-*'])).toEqual(['a-s2', 'a-s10']);
      expect(names(['x/ab-s1', 'a*'])).toEqual(['ab-s1', 'a-s2', 'a-s10']);
      expect(() => runsOf(root, ['a-s3'])).toThrow(/no run/);
      expect(() => runsOf(root, ['b*'])).toThrow(/no run/);
      const dir = join(root, 'a-s2');
      const file = join(dir, 'margin.jsonl');
      const stored = (change: object) => {
        writeFileSync(file, JSON.stringify({ ...measureFolder(dir)[0]!, own: 5, ...change }) + '\n');
      };
      stored({});
      expect(rowsOf(dir)[0]!.own).toBe(5);
      stored({ measures: MEASURES - 1 });
      expect(rowsOf(dir)[0]!.own).toBe(0);
      stored({});
      dump(dir, '002000', {});
      expect(rowsOf(dir).map((r) => [r.step, r.own])).toEqual([
        [1000, 0],
        [2000, 0],
      ]);
    });
  });

  it('prints the median and the range over the seeds and the strains of a case', () => {
    const { f } = disc(100, 30);
    const { row } = margin(f);
    const one = row.veins[0]!;
    const near = { ...one, fine: { ...one.fine, rhoOut: 0.02 } };
    const run = (name: string, strain: number, change: Partial<RunRow> = {}): RunRow => ({
      ...row,
      name,
      scene: 'test',
      backend: 'none',
      seed: Number(name.split('-s')[1]),
      step: 1000,
      rules: false,
      patch: {},
      fresh: 0.2,
      tau: 100,
      variant: null,
      alive: 100,
      measures: MEASURES,
      strain,
      arcsMeasured: 10,
      arcsDeep: 0,
      Wmedian: 10,
      Wp90: 12,
      near,
      veins: row.veins.map((v) => (v.d === 16 ? { ...v, fine: { ...v.fine, rhoThrough: 0, rhoOut: 0.01 } } : v)),
      HfineOut: 0.5,
      moving: 1,
      ...change,
    });
    expect(caseOf('no-births-s12')).toBe('no-births');
    expect(caseOf('no-births')).toBe('no-births');
    const table = tableOf([
      run('x-s1', 0),
      run('x-s1', 1, { alive: 300, Wmedian: 14, arcsDeep: 5, Wp90: null }),
      run('x-s2', 0, { alive: 200, Wmedian: 11, speed: null, near: null, HfineOut: null, moving: 0.4 }),
      run('x-s2', 1, { alive: 400, arcsMeasured: 0, Wmedian: null, Wp90: null }),
      run('y-s1', 0, { patch: { drift: 0 } }),
    ]);
    const lines = table.split('\n').filter((l) => /^[xy] /.test(l));
    expect(lines.length).toBe(2);
    const cells = lines[0]!.split(/ {2,}/);
    // The median W of 10, 14 and 11: the strain without a measured arc has none. A p90 on a deep arc is infinite.
    expect(cells.slice(0, 7)).toEqual([
      'x',
      '1000',
      '2x2',
      '250 (100-400)',
      '11.0 (10.0-14.0):3',
      '12.0 (12.0-inf):3',
      '0.00 (0.00-0.50):3',
    ]);
    const title = table.split('\n').find((l) => l.startsWith('case'))!;
    const column = (name: string) => cells[title.split(/ {2,}/).indexOf(name)];
    expect(column('out W+2')).toBe('20.0 (20.0-20.0):3');
    expect([column('cross 16'), column('out 16')]).toEqual(['0.0 (0.0-0.0)', '10.0 (10.0-10.0)']);
    expect(column('H out')).toBe('0.50 (0.50-0.50):3');
    expect(column('moving')).toBe('1.00 (0.40-1.00)');
    expect(lines[1]!.split(/ {2,}/).slice(0, 5)).toEqual(['y', '1000', '1x1', '100', '10.0']);
    expect(() => tableOf([run('x-s1', 0), run('x-s2', 0, { tau: 5 })])).toThrow(/differ in tau/);
  });
});
