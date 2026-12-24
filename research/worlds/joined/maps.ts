// The four maps of the rim rules, from the trail of the colony (NOTES.md). A copy of maps() and ground() of
// ../room.c, made to work with walls, a closed arena and a grid that is not square.
//
// A cell is OPEN when an agent may stand on it: inside the arena and no wall. A closed cell is never "ground not
// reached": it is no edge, and no distance and no mean goes through it.
//   D   distance of a reached cell to the nearest open cell that the colony never reached, less `reach` (> 0: inside
//       the colony). FAR where no such cell can be reached along open cells: there every rule is off.
//   U   the unit vector outward: down the slope of D after three box means, turned by the uneven ground. 0 where D is
//       flat (FAR too).
//   S   the factor of the step length near the edge (tension). 1 away from the edge.

export interface Rim {
  /** The maps are renewed every this many steps. */
  every: number;
  /** Ground counts as reached for good once a trail above `trail` came within `reach` cells. */
  trail: number;
  reach: number;
  /** 1. Turn round: chance, trail from which, cells behind the edge, cells until full. */
  tr: number;
  tm: number;
  td: number;
  tw: number;
  /** Half width of the three box means that smooth D for U. */
  us: number;
  /** 2. Tubes along the edge starve: strength, |cos| below which, trail from which (in full from 1.5 times that). */
  da: number;
  ca: number;
  dt: number;
  /** Uneven ground: spread of the angle in radians, half width of its three box means. */
  na: number;
  nl: number;
  /** 3. Tension: strength, half width of the three box means of the share, cells behind the edge where it ends. */
  ts: number;
  ch: number;
  tb2: number;
  /** 4. Mean of the trail: weight of a corner and variance per axis. kk = 1/9 with kv = 2/3 is the mean of the app. */
  kk: number;
  kv: number;
  /** Not in the prototype: gaps of open ground with fewer cells than this are no edge. 0: every gap counts. */
  pocket: number;
  /** 6: rule G gives births only up to this many cells behind the edge, half at 1.25 times it. 0: everywhere. */
  bb: number;
  /** 7: behind the front births go on where the flow has changed the flow memory, up to this trail. 0: none there. */
  bf: number;
}

/** The values of the runs `rim` of ../run.sh. NOTES.md has those that joined with growth: kk 0.14, bb 60, bf 6. */
export const RIM: Rim = {
  every: 10,
  trail: 0.5,
  reach: 15,
  tr: 0.0125,
  tm: 10,
  td: 20,
  tw: 40,
  us: 20,
  da: 1,
  ca: 0.7,
  dt: 20,
  na: 0.5,
  nl: 30,
  ts: 0.6,
  ch: 40,
  tb2: 50,
  kk: 0.1225,
  kv: 0.6667,
  pocket: 0,
  bb: 0,
  bf: 0,
};

export const FAR = 1e4;

const pcg = (v: number) => {
  const s = (Math.imul(v, 747796405) + 2891336453) >>> 0;
  const w = Math.imul((s >>> ((s >>> 28) + 4)) ^ s, 277803737) >>> 0;
  return ((w >>> 22) ^ w) >>> 0;
};

function erf(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const p = [
    -1.26551223, 1.00002368, 0.37409196, 0.09678418, -0.18628806, 0.27886807, -1.13520398, 1.48851587, -0.82215223,
    0.17087277,
  ].reduceRight((a, c) => c + t * a, 0);
  const r = 1 - t * Math.exp(-z * z + p);
  return x >= 0 ? r : -r;
}

/** The nearest and the next closed cell of each cell of a line, for a mean that stops at closed cells. */
interface Runs {
  lo: Int32Array;
  hi: Int32Array;
}

export class RimMaps {
  /** x, y of U, D and S of each cell: the texels of the map that the passes read. */
  readonly out: Float32Array<ArrayBuffer>;
  readonly D: Float32Array;
  readonly reached: Uint8Array;
  /** Open cells never reached, those of them in gaps below `pocket`, and reached cells with an outward way. */
  gaps = 0;
  small = 0;
  pulled = 0;
  readonly w: number;
  readonly h: number;
  readonly open: Uint8Array;
  readonly rim: Rim;
  private readonly wrap: boolean;
  private readonly C: number;
  private readonly walls: boolean;
  private readonly plain: boolean;
  private readonly ground: Float32Array | undefined;
  private readonly rows: Runs | undefined;
  private readonly cols: Runs | undefined;
  private readonly q: Float32Array;
  private readonly seeds: Uint8Array;

  /**
   * `open`: 1 where an agent may stand. `wrap`: the grid is periodic. `walls`: an open cell may be hidden behind a
   * wall, so distances run along open cells. Without walls a closed arena is convex and the straight distance is right.
   */
  constructor(w: number, h: number, open: Uint8Array, wrap: boolean, walls: boolean, rim: Rim, seed: number) {
    [this.w, this.h, this.open, this.wrap, this.rim] = [w, h, open, wrap, rim];
    this.C = w * h;
    this.walls = walls;
    this.plain = wrap && !open.includes(0);
    this.out = new Float32Array(this.C * 4);
    this.D = new Float32Array(this.C);
    this.reached = new Uint8Array(this.C);
    this.seeds = new Uint8Array(this.C);
    this.q = new Float32Array(this.C);
    if (!this.plain) [this.rows, this.cols] = [this.runs(false), this.runs(true)];
    if (rim.na > 0) this.ground = this.uneven(seed);
  }

  /** The maps after `trail`, one value per cell. */
  update(trail: Float32Array) {
    const { C, D, reached, open, seeds, rim, out } = this;
    for (let c = 0; c < C; c++) seeds[c] = open[c] && trail[c]! > rim.trail ? 1 : 0;
    const near = this.distance(seeds, rim.reach);
    this.gaps = 0;
    for (let c = 0; c < C; c++) {
      if (open[c] && near[c]! <= rim.reach) reached[c] = 1;
      seeds[c] = open[c] && !reached[c] ? 1 : 0;
      this.gaps += seeds[c]!;
    }
    if (rim.pocket > 0) this.dropPockets();
    const d = this.distance(seeds, Infinity);
    for (let c = 0; c < C; c++) D[c] = d[c]! >= FAR ? FAR : d[c]! - rim.reach;
    this.outward();
    this.tension();
    this.pulled = 0;
    for (let c = 0; c < C; c++) if (reached[c] && (out[c * 4] !== 0 || out[c * 4 + 1] !== 0)) this.pulled++;
  }

  /** Cells to the nearest seed; at least FAR where there is none, along open cells while there are walls. */
  private distance(seed: Uint8Array, most: number): Float32Array {
    return this.walls ? this.along(seed, most) : this.straight(seed);
  }

  /** Straight distance (Felzenszwalb and Huttenlocher), periodic on a periodic grid. */
  private straight(seed: Uint8Array): Float32Array {
    const { w, h, wrap, q } = this;
    const INF = 1e12;
    for (let c = 0; c < this.C; c++) q[c] = seed[c] ? 0 : INF;
    const n = Math.max(w, h);
    const [f, z, v] = [new Float64Array(2 * n), new Float64Array(2 * n + 1), new Int32Array(2 * n)];
    for (const [L, M, step, line] of [
      [h, w, w, 1],
      [w, h, 1, w],
    ] as const) {
      // A periodic line is read with half a period more on each side: the nearest seed lies no farther.
      const pad = wrap ? L >> 1 : 0;
      const E = L + 2 * pad;
      for (let m = 0; m < M; m++) {
        const at = m * line;
        for (let i = 0; i < E; i++) f[i] = q[at + ((i - pad + L) % L) * step]!;
        let k = 0;
        [v[0], z[0], z[1]] = [0, -Infinity, Infinity];
        for (let i = 1; i < E; i++) {
          let s: number;
          for (;;) {
            const j = v[k]!;
            s = (f[i]! + i * i - f[j]! - j * j) / (2 * (i - j));
            if (s <= z[k]! && k > 0) k--;
            else break;
          }
          if (s > z[k]!) k++;
          else s = -Infinity;
          v[k] = i;
          z[k] = s;
          z[k + 1] = Infinity;
        }
        k = 0;
        for (let i = 0; i < L; i++) {
          while (z[k + 1]! < i + pad) k++;
          const j = v[k]!;
          q[at + i * step] = f[j]! + (i + pad - j) ** 2;
        }
      }
    }
    for (let c = 0; c < this.C; c++) q[c] = Math.sqrt(q[c]!);
    return q;
  }

  /**
   * Distance along open cells: steps of 1 (cost 5), of a diagonal (7) and of a knight (11), in buckets by cost. A step
   * passes only between open cells, so no way crosses a wall or a corner of one. At most about 2 % off the straight distance.
   */
  private along(seed: Uint8Array, most: number): Float32Array {
    const { w, h, wrap, open, q, C } = this;
    const cost = new Int32Array(C).fill(0x3fffffff);
    const buckets = Array.from({ length: 12 }, () => [] as number[]);
    let left = 0;
    for (let c = 0; c < C; c++)
      if (seed[c]) {
        cost[c] = 0;
        // A seed inside the seeds starts nothing.
        const [x, y] = [c % w, (c / w) | 0];
        const inner =
          x > 0 && y > 0 && x < w - 1 && y < h - 1 && seed[c - 1] && seed[c + 1] && seed[c - w] && seed[c + w];
        if (!inner) {
          buckets[0]!.push(c);
          left++;
        }
      }
    const max = most === Infinity ? Infinity : most * 5;
    const X = (x: number) => (x < 0 ? (wrap ? x + w : -1) : x >= w ? (wrap ? x - w : -1) : x);
    const Y = (y: number) => (y < 0 ? (wrap ? y + h : -1) : y >= h ? (wrap ? y - h : -1) : y);
    for (let now = 0; left > 0 && now <= max; now++) {
      const b = buckets[now % 12]!;
      // A step costs at least 5, so the bucket does not grow while it is read.
      for (const c of b) {
        left--;
        if (cost[c] !== now) continue;
        const [x, y] = [c % w, (c / w) | 0];
        const go = (e: number, k: number) => {
          if (now + k < cost[e]!) {
            cost[e] = now + k;
            buckets[(now + k) % 12]!.push(e);
            left++;
          }
        };
        const [xl, xr, yu, yd] = [X(x - 1), X(x + 1), Y(y - 1), Y(y + 1)];
        const free = (a: number, e: number) => a >= 0 && e >= 0 && open[e * w + a] === 1;
        const [l, r, u, d] = [free(xl, y), free(xr, y), free(x, yu), free(x, yd)];
        if (l) go(y * w + xl, 5);
        if (r) go(y * w + xr, 5);
        if (u) go(yu * w + x, 5);
        if (d) go(yd * w + x, 5);
        for (const [sx, sideX] of [
          [xl, l],
          [xr, r],
        ] as const)
          for (const [sy, sideY] of [
            [yu, u],
            [yd, d],
          ] as const) {
            if (sx < 0 || sy < 0 || open[sy * w + sx] !== 1) continue;
            if (sideX && sideY) go(sy * w + sx, 7);
            // The knight passes the side cell and the diagonal one.
            if (sideX) {
              const x2 = X(sx === xl ? x - 2 : x + 2);
              if (free(x2, sy)) go(sy * w + x2, 11);
            }
            if (sideY) {
              const y2 = Y(sy === yu ? y - 2 : y + 2);
              if (free(sx, y2)) go(y2 * w + sx, 11);
            }
          }
      }
      b.length = 0;
    }
    for (let c = 0; c < C; c++) q[c] = cost[c]! >= 0x3fffffff ? 1e6 : cost[c]! / 5;
    return q;
  }

  /** Gaps of fewer than `pocket` cells are no seeds of the distance. They still count as not reached. */
  private dropPockets() {
    const { w, h, wrap, seeds, C, rim } = this;
    const seen = new Uint8Array(C);
    this.small = 0;
    for (let c = 0; c < C; c++) {
      if (!seeds[c] || seen[c]) continue;
      const gap = [c];
      seen[c] = 1;
      for (const g of gap) {
        const [x, y] = [g % w, (g / w) | 0];
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          let [a, b] = [x + dx, y + dy];
          if (wrap) [a, b] = [(a + w) % w, (b + h) % h];
          else if (a < 0 || b < 0 || a >= w || b >= h) continue;
          const e = b * w + a;
          if (seeds[e] && !seen[e]) {
            seen[e] = 1;
            gap.push(e);
          }
        }
      }
      if (gap.length < rim.pocket) {
        for (const e of gap) seeds[e] = 0;
        this.small += gap.length;
      }
    }
  }

  /** For each cell the closed cell before and after it on its row or column, up to one period away. */
  private runs(column: boolean): Runs {
    const { w, h, open, wrap } = this;
    const [L, M] = column ? [h, w] : [w, h];
    const [lo, hi] = [new Int32Array(this.C), new Int32Array(this.C)];
    const at = (m: number, i: number) => (column ? i * w + m : m * w + i);
    for (let m = 0; m < M; m++) {
      let last = wrap ? -L - 1 : -1;
      for (let i = wrap ? -L : 0; i < L; i++) {
        if (!open[at(m, (i + L) % L)]) last = i;
        if (i >= 0) lo[at(m, i)] = last;
      }
      let next = wrap ? 2 * L : L;
      for (let i = wrap ? 2 * L - 1 : L - 1; i >= 0; i--) {
        if (!open[at(m, i % L)]) next = i;
        if (i < L) hi[at(m, i)] = next;
      }
    }
    return { lo, hi };
  }

  /**
   * Three box means of half width r, along the rows and then the columns each time. A window stops at the first closed
   * cell on each side, so that no value passes a wall, and the mean is over the cells of the window that are left.
   * Without closed cells it is blur() of ../room.c.
   */
  private blur(a: Float32Array, r: number, plain = this.plain) {
    const { w, h, wrap } = this;
    const sum = new Float64Array(Math.max(w, h) + 2 * r + 2);
    const o = new Float32Array(Math.max(w, h));
    const periodic = plain || wrap;
    for (let k = 0; k < 3; k++) {
      for (let y = 0; y < h; y++) this.line(a, y * w, 1, w, r, sum, o, plain ? undefined : this.rows, periodic);
      // Columns in blocks of 8 would be faster; a map takes a fraction of a second as it is.
      for (let x = 0; x < w; x++) this.line(a, x, w, h, r, sum, o, plain ? undefined : this.cols, periodic);
    }
  }

  private line(
    a: Float32Array,
    at: number,
    step: number,
    L: number,
    r: number,
    sum: Float64Array,
    o: Float32Array,
    runs: Runs | undefined,
    periodic: boolean,
  ) {
    // sum[i]: the values before cell i − r.
    let s = 0;
    for (let i = -r; i < L + r; i++) {
      sum[i + r] = s;
      const j = i < 0 ? i + L : i >= L ? i - L : i;
      if (periodic || (i >= 0 && i < L)) s += a[at + j * step]!;
    }
    sum[L + 2 * r] = s;
    if (!runs) {
      for (let i = 0; i < L; i++) o[i] = (sum[i + 2 * r + 1]! - sum[i]!) / (2 * r + 1);
    } else {
      for (let i = 0; i < L; i++) {
        const c = at + i * step;
        const [lo, hi] = [Math.max(i - r, runs.lo[c]! + 1), Math.min(i + r, runs.hi[c]! - 1)];
        o[i] = hi < lo ? a[c]! : (sum[hi + 1 + r]! - sum[lo + r]!) / (hi - lo + 1);
      }
    }
    for (let i = 0; i < L; i++) a[at + i * step] = o[i]!;
  }

  private outward() {
    const { w, h, D, open, out, rim, ground, rows, cols } = this;
    const a = this.scratch;
    a.set(D);
    if (rim.us > 0) this.blur(a, rim.us);
    const Q = 4;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c = y * w + x;
        let [gx, gy] = [0, 0];
        if (!rows || !cols) {
          gx = a[y * w + ((x - Q + w) % w)]! - a[y * w + ((x + Q) % w)]!;
          gy = a[((y - Q + h) % h) * w + x]! - a[((y + Q) % h) * w + x]!;
        } else if (open[c] && D[c]! < FAR) {
          // The slope over the open cells of the row and the column, as over 8 cells.
          const [x0, x1] = [Math.max(x - Q, rows.lo[c]! + 1), Math.min(x + Q, rows.hi[c]! - 1)];
          const [y0, y1] = [Math.max(y - Q, cols.lo[c]! + 1), Math.min(y + Q, cols.hi[c]! - 1)];
          if (x1 > x0) gx = ((a[y * w + ((x0 + w) % w)]! - a[y * w + (x1 % w)]!) * 2 * Q) / (x1 - x0);
          if (y1 > y0) gy = ((a[((y0 + h) % h) * w + x]! - a[(y1 % h) * w + x]!) * 2 * Q) / (y1 - y0);
        }
        const g = Math.hypot(gx, gy);
        let [ux, uy] = g < 1 ? [0, 0] : [gx / g, gy / g];
        if (ground && g >= 1) {
          const [s, k] = [Math.sin(ground[c]!), Math.cos(ground[c]!)];
          [ux, uy] = [ux * k - uy * s, ux * s + uy * k];
        }
        out[c * 4] = ux;
        out[c * 4 + 1] = uy;
        out[c * 4 + 2] = D[c]!;
      }
  }

  private tension() {
    const { C, D, open, out, rim } = this;
    if (!(rim.ts > 0)) {
      for (let c = 0; c < C; c++) out[c * 4 + 3] = 1;
      return;
    }
    const a = this.scratch;
    for (let c = 0; c < C; c++) a[c] = open[c] && D[c]! > 0 ? 1 : 0;
    this.blur(a, rim.ch);
    const sg = 1 / Math.sqrt((2 * 3 * ((2 * rim.ch + 1) ** 2 - 1)) / 12);
    for (let c = 0; c < C; c++) {
      const d = D[c]!;
      let s = 1;
      if (open[c] && d <= rim.tb2 && d >= 1 - rim.reach)
        s = Math.max(0.3, 1 + rim.ts * (a[c]! - 0.5 - 0.5 * erf(d * sg)));
      out[c * 4 + 3] = s;
    }
  }

  /** The angle of the uneven ground of each cell: the field of ../room.c for the same seed. */
  private uneven(seed: number): Float32Array {
    const { C, rim } = this;
    const g = new Float32Array(C);
    let z = pcg((seed ^ 0x3c6ef372) >>> 0);
    for (let c = 0; c < C; c++) {
      z = pcg(z);
      g[c] = (z >>> 8) / 16777216 - 0.5;
    }
    this.blur(g, rim.nl, true);
    let [m, v] = [0, 0];
    for (let c = 0; c < C; c++) m += g[c]! / C;
    for (let c = 0; c < C; c++) v += (g[c]! - m) ** 2 / C;
    for (let c = 0; c < C; c++) g[c] = ((g[c]! - m) * rim.na) / Math.sqrt(v);
    return g;
  }

  private scratchMap: Float32Array | undefined;
  private get scratch(): Float32Array {
    this.scratchMap ??= new Float32Array(this.C);
    return this.scratchMap;
  }
}

/** The open cells of a scene: `env` as Sim.readEnv() gives it (4 bytes per cell, the first the wall). */
export function openCells(w: number, h: number, env: Uint8Array, boundary: 'wrap' | 'box' | 'dish', fill = 0.945) {
  const open = new Uint8Array(w * h);
  let walls = false;
  const r = fill * 0.5 * Math.min(w, h);
  for (let c = 0; c < w * h; c++) {
    const inside = boundary !== 'dish' || Math.hypot((c % w) + 0.5 - w / 2, ((c / w) | 0) + 0.5 - h / 2) <= r;
    const wall = env[c * 4]! >= 128;
    open[c] = inside && !wall ? 1 : 0;
    if (inside && wall) walls = true;
  }
  return { open, walls };
}
