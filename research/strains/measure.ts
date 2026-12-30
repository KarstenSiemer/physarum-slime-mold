// Numbers of one state of a run, and of how it moves (NOTES.md). Plain functions on arrays: the runner calls them in
// the browser, and check.ts calls them in Node on made fields. No number here says that a picture is beautiful. They
// say what is broken (judge.ts), and how two pictures differ.

/** One state: the trail of the engine (4 channels per cell) and the agents of each strain in each cell. */
export interface Field {
  w: number;
  h: number;
  /** The number of strains, 1 to 4. */
  n: number;
  trail: Float32Array;
  agents: Uint16Array[];
}

/** The numbers of the picture of one strain, or of all strains together (`all`). Lengths are in cells. */
export interface Look {
  /** Share of the reached area without structure, 0 to 1. */
  ground: number;
  /** Share of the grid that the structure reaches, with its holes. */
  reach: number;
  /** Bright minus dark mean of the picture, 0 to 1: near 0 for an even field. */
  contrast: number;
  /** Mean distance from one tube or dot to the next one along a line, and the thickness of the tubes. */
  distance: number;
  thick: number;
  /** Spread of the thickness: log2 of the 90 % value over the 10 % value. 0: all tubes are alike. */
  spread: number;
  /** Closed holes per 100 x 100 cells of the reached area; the spread of their diameter, as `spread`. */
  loops: number;
  holeSpread: number;
  /** Separate pieces per 100 x 100 cells, and the share of the structure that the largest piece holds. */
  pieces: number;
  largest: number;
  /** 1: the structure is made of lines, 0: of round dots or of noise. */
  lines: number;
}

export interface StrainNumbers extends Look {
  /** Living agents, and the mean trail of the grid. */
  alive: number;
  trail: number;
  /** The level of a typical trail cell (toneOf()). */
  level: number;
  /** How unevenly the agents lie, beyond chance: 0 for a random spread, 1 when blocks of 2 to 16 cells differ by their mean. */
  clump: number;
}

export interface PairNumbers {
  a: number;
  b: number;
  /** Share of the cells of both with a cell of the other one within 4 cells. */
  touch: number;
  /** 1: every tile of 32 cells holds both alike. 0: each has land of its own. */
  mix: number;
  /** Share of their coloured cells where both are about as bright (0.6 or more): there the colours mix to a dull one. */
  blend: number;
  /**
   * Of the cells that a newly takes, how many b held before, against chance. 1: as chance. Above 1: a hunts b or eats
   * its land. Below 1: a keeps away from b. 0 also when a takes nothing.
   */
  aToB: number;
  bToA: number;
}

export interface State {
  all: Look;
  strains: StrainNumbers[];
  /** The share of the coloured cells that each strain rules. */
  rules: number[];
}

/**
 * 0 to 1 picture of the trail of a strain, on its own scale: a typical trail cell has 0.7. Its level is the one above
 * which half of the trail lies. Where most of the trail is thin dust between bright tubes, the tubes set the level: it
 * is at least half of the trail that the brightest 3 % of the cells reach.
 */
export function toneOf(f: Field, strain: number): { tone: Float32Array; level: number; mean: number } {
  const { w, h, trail } = f;
  const n = w * h;
  let [top, sum] = [0, 0];
  for (let c = 0; c < n; c++) {
    const t = trail[c * 4 + strain]!;
    if (t > top) top = t;
    sum += t;
  }
  const tone = new Float32Array(n);
  if (!(top > 0)) return { tone, level: 0, mean: 0 };
  // The level above which half of the trail lies, from a histogram of the logarithm over 9 powers of ten.
  const bins = new Float64Array(900);
  const binOf = (t: number) => Math.min(899, Math.max(0, Math.floor(899 + 100 * Math.log10(t / top))));
  for (let c = 0; c < n; c++) {
    const t = trail[c * 4 + strain]!;
    if (t > 0) bins[binOf(t)]! += t;
  }
  let [k, above] = [900, 0];
  while (k > 0 && above < sum / 2) above += bins[--k]!;
  const count = Float64Array.from({ length: 900 });
  for (let c = 0; c < n; c++) {
    const t = trail[c * 4 + strain]!;
    if (t > 0) count[binOf(t)]!++;
  }
  let [q, cells] = [900, 0];
  while (q > 0 && cells < 0.03 * n) cells += count[--q]!;
  const at = (bin: number) => top * 10 ** ((bin + 0.5 - 899) / 100);
  const level = Math.max(at(k), at(q) / 2);
  for (let c = 0; c < n; c++) tone[c] = Math.min(1, Math.sqrt(Math.max(0, trail[c * 4 + strain]!) / (2 * level)));
  return { tone, level, mean: sum / n };
}

/** The threshold of Otsu, and the means on its two sides. */
function split(tone: Float32Array) {
  const hist = new Float64Array(256);
  for (const v of tone) hist[Math.min(255, Math.floor(v * 256))]!++;
  let total = 0;
  for (let i = 0; i < 256; i++) total += i * hist[i]!;
  let [n0, s0, best, at] = [0, 0, -1, 0];
  let [low, high] = [0, 0];
  for (let i = 0; i < 255; i++) {
    n0 += hist[i]!;
    s0 += i * hist[i]!;
    const n1 = tone.length - n0;
    if (n0 === 0 || n1 === 0) continue;
    const [m0, m1] = [s0 / n0, (total - s0) / n1];
    const between = n0 * n1 * (m1 - m0) ** 2;
    if (between > best) [best, at, low, high] = [between, i + 1, m0 / 256, m1 / 256];
  }
  return { at: at / 256, contrast: Math.max(0, high - low) };
}

/** Labels the connected cells with mask === want. Returns the area of each region and whether it meets the edge. */
function regions(mask: Uint8Array, w: number, h: number, want: number, diagonal: boolean) {
  const label = new Int32Array(w * h).fill(-1);
  const stack = new Int32Array(w * h);
  const area: number[] = [];
  const edge: boolean[] = [];
  for (let s = 0; s < w * h; s++) {
    if (mask[s] !== want || label[s] !== -1) continue;
    const id = area.length;
    let [top, size, meets] = [0, 0, false];
    stack[top++] = s;
    label[s] = id;
    while (top > 0) {
      const c = stack[--top]!;
      const [x, y] = [c % w, (c / w) | 0];
      size++;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) meets = true;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx === 0 && dy === 0) || (!diagonal && dx !== 0 && dy !== 0)) continue;
          const [u, v] = [x + dx, y + dy];
          if (u < 0 || v < 0 || u >= w || v >= h) continue;
          const o = v * w + u;
          if (mask[o] === want && label[o] === -1) {
            label[o] = id;
            stack[top++] = o;
          }
        }
      }
    }
    area.push(size);
    edge.push(meets);
  }
  return { area, edge };
}

/** Distance of every cell of the mask to the nearest cell outside it (steps of 3 and 4, divided by 3). */
function depth(mask: Uint8Array, w: number, h: number): Float32Array {
  const d = new Float32Array(w * h);
  const get = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 1e6 : d[y * w + x]!);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x])
        d[y * w + x] = Math.min(get(x - 1, y) + 3, get(x, y - 1) + 3, get(x - 1, y - 1) + 4, get(x + 1, y - 1) + 4);
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--)
      if (mask[y * w + x])
        d[y * w + x] = Math.min(
          d[y * w + x]!,
          get(x + 1, y) + 3,
          get(x, y + 1) + 3,
          get(x + 1, y + 1) + 4,
          get(x - 1, y + 1) + 4,
        );
  for (let c = 0; c < d.length; c++) d[c]! /= 3;
  return d;
}

const quantile = (sorted: ArrayLike<number>, q: number) =>
  sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
const octaves = (sorted: ArrayLike<number>) =>
  sorted.length < 2 ? 0 : Math.log2(quantile(sorted, 0.9) / Math.max(1e-6, quantile(sorted, 0.1)));

/** Mean over a square of side 2r + 1, wrapped at the edges. */
export function blur(v: Float32Array, w: number, h: number, r: number): Float32Array {
  const [mid, out] = [new Float32Array(w * h), new Float32Array(w * h)];
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += v[y * w + ((i + w) % w)]!;
    for (let x = 0; x < w; x++) {
      mid[y * w + x] = s * k;
      s += v[y * w + ((x + r + 1) % w)]! - v[y * w + ((x - r + w) % w)]!;
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += mid[((i + h) % h) * w + x]!;
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s * k;
      s += mid[((y + r + 1) % h) * w + x]! - mid[((y - r + h) % h) * w + x]!;
    }
  }
  return out;
}

/** How much the edges in windows of 9 cells share one direction, weighted by their strength. */
function linesOf(tone: Float32Array, w: number, h: number): number {
  const v = blur(tone, w, h, 1);
  const [xx, yy, xy] = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = y * w + x;
      const gx = v[y * w + ((x + 1) % w)]! - v[y * w + ((x + w - 1) % w)]!;
      const gy = v[((y + 1) % h) * w + x]! - v[((y + h - 1) % h) * w + x]!;
      [xx[c], yy[c], xy[c]] = [gx * gx, gy * gy, gx * gy];
    }
  }
  const [a, b, m] = [blur(xx, w, h, 4), blur(yy, w, h, 4), blur(xy, w, h, 4)];
  let [num, den] = [0, 0];
  for (let c = 0; c < w * h; c++) {
    num += Math.hypot(a[c]! - b[c]!, 2 * m[c]!);
    den += a[c]! + b[c]!;
  }
  return den > 0 ? num / den : 0;
}

/** The cells of the area that the structure reaches, in tiles of 32 cells. */
function reachOf(mask: Uint8Array, w: number, h: number): number {
  const T = 32;
  const [tw, th] = [Math.ceil(w / T), Math.ceil(h / T)];
  const has = new Uint8Array(tw * th);
  for (let c = 0; c < w * h; c++) if (mask[c]) has[(((c / w) | 0) >> 5) * tw + ((c % w) >> 5)] = 1;
  // A tile counts when it holds structure, or when structure lies on both sides of it within 3 tiles.
  const near = (x: number, y: number, dx: number, dy: number) => {
    for (let k = 1; k <= 3; k++) {
      const [u, v] = [x + k * dx, y + k * dy];
      if (u >= 0 && v >= 0 && u < tw && v < th && has[v * tw + u]) return true;
    }
    return false;
  };
  const tile = has.map((v, i) => {
    const [x, y] = [i % tw, (i / tw) | 0];
    const both = (near(x, y, 1, 0) && near(x, y, -1, 0)) || (near(x, y, 0, 1) && near(x, y, 0, -1));
    return v || both ? 1 : 0;
  });
  let cells = 0;
  for (let c = 0; c < w * h; c++) cells += tile[(((c / w) | 0) >> 5) * tw + ((c % w) >> 5)]!;
  return cells;
}

/** The numbers of a 0 to 1 picture. */
export function lookOf(raw: Float32Array, w: number, h: number): Look {
  // Tubes that rise a little from ground full of dust: the grains would count as structure, so a blur takes them away.
  // The picture of the app does it with its black level.
  let tone = raw;
  let { at, contrast } = split(raw);
  if (contrast < 0.25 && Float32Array.from(raw).sort()[raw.length >> 1]! > 0.4) {
    tone = blur(raw, w, h, 2);
    ({ at, contrast } = split(tone));
  }
  const line = Math.max(0.15, at);
  const mask = new Uint8Array(w * h);
  let on = 0;
  for (let c = 0; c < w * h; c++) if (tone[c]! > line) on += mask[c] = 1;
  const cells = reachOf(mask, w, h);
  if (on === 0) {
    const none = { distance: 0, thick: 0, spread: 0, loops: 0, holeSpread: 0, pieces: 0, largest: 0, lines: 0 };
    return { ground: 1, reach: 0, contrast, ...none };
  }
  // Runs of the mask along all rows and columns: the length of the way over the number of runs is the distance. A
  // line that crosses stripes at every angle meets them pi / 2 times as far apart as they are.
  let runs = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      if (!mask[y * w + ((x + w - 1) % w)]) runs++;
      if (!mask[((y + h - 1) % h) * w + x]) runs++;
    }
  const distance = runs > 0 ? ((2 * cells) / runs) * (2 / Math.PI) : Math.max(w, h);
  // The middle lines of the tubes: cells that lie as deep as each neighbour.
  const d = depth(mask, w, h);
  const ridge: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const v = d[y * w + x]!;
      if (v === 0 || v > 1e5) continue;
      let top = true;
      for (let k = 0; k < 9 && top; k++) if (d[(y + ((k / 3) | 0) - 1) * w + x + (k % 3) - 1]! > v) top = false;
      if (top) ridge.push(2 * v - 1);
    }
  }
  // Each width counts as often as it is wide: many specks of one cell do not hide the tubes beside them.
  const widths = Float32Array.from(ridge.flatMap((v) => new Array<number>(Math.ceil(v)).fill(v))).sort();
  const pieces = regions(mask, w, h, 1, true);
  const holes = regions(mask, w, h, 0, false);
  const sizes = Float32Array.from(
    holes.area.filter((a, i) => a >= 12 && !holes.edge[i]).map((a) => 2 * Math.sqrt(a / Math.PI)),
  ).sort();
  let big = 0;
  for (const a of pieces.area) big = Math.max(big, a);
  return {
    ground: 1 - on / cells,
    reach: cells / (w * h),
    contrast,
    distance,
    thick: quantile(widths, 0.5),
    spread: octaves(widths),
    loops: (sizes.length / cells) * 1e4,
    holeSpread: octaves(sizes),
    pieces: (pieces.area.filter((a) => a >= 4).length / cells) * 1e4,
    largest: big / on,
    lines: linesOf(tone, w, h),
  };
}

/**
 * How much the agents in a block differ from those in its three neighbours, over the mean, without the part that a
 * random spread has too: the most over blocks of 2 to 16 cells.
 */
export function clumpOf(agents: Uint16Array, w: number, h: number): { alive: number; clump: number } {
  let level = Float64Array.from(agents);
  let [lw, lh, best, alive] = [w, h, 0, 0];
  for (const a of agents) alive += a;
  if (alive === 0) return { alive, clump: 0 };
  for (let side = 1; side <= 16; side *= 2) {
    const [nw, nh] = [lw >> 1, lh >> 1];
    const up = new Float64Array(nw * nh);
    let [square, total, means] = [0, 0, 0];
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        const c = 2 * y * lw + 2 * x;
        const [a, b, e, g] = [level[c]!, level[c + 1]!, level[c + lw]!, level[c + lw + 1]!];
        const s = a + b + e + g;
        up[y * nw + x] = s;
        square += (a * a + b * b + e * e + g * g - (s * s) / 4) / 3;
        total += s / 4;
        means += (s / 4) ** 2;
      }
    }
    if (side > 1 && means > 0) best = Math.max(best, Math.sqrt(Math.max(0, square - total) / means));
    [level, lw, lh] = [up, nw, nh];
  }
  return { alive, clump: best };
}

/** The tones of all strains of a state. The later functions take them, so that each is computed once. */
export const tonesOf = (f: Field) => Array.from({ length: f.n }, (_, i) => toneOf(f, i));

const maxOf = (tones: readonly Float32Array[]) => {
  if (tones.length === 1) return tones[0]!;
  const out = new Float32Array(tones[0]!.length);
  for (const t of tones) for (let c = 0; c < out.length; c++) if (t[c]! > out[c]!) out[c] = t[c]!;
  return out;
};

/** The strain that rules each cell, from tones blurred over 5 cells; 255 on the ground. */
function owners(tones: readonly Float32Array[], w: number, h: number): Uint8Array {
  const soft = tones.map((t) => blur(t, w, h, 2));
  const out = new Uint8Array(w * h).fill(255);
  for (let c = 0; c < w * h; c++) {
    let top = 0.25;
    for (let i = 0; i < soft.length; i++) if (soft[i]![c]! > top) [top, out[c]] = [soft[i]![c]!, i];
  }
  return out;
}

export function stateOf(f: Field, tones = tonesOf(f)): State {
  const { w, h, n } = f;
  const strains = tones.map(({ tone, level, mean }, i) => ({
    ...clumpOf(f.agents[i]!, w, h),
    trail: mean,
    level,
    ...lookOf(tone, w, h),
  }));
  const rules = new Array<number>(n).fill(0);
  let owned = 0;
  for (const o of owners(
    tones.map((t) => t.tone),
    w,
    h,
  )) {
    if (o === 255) continue;
    owned++;
    rules[o]!++;
  }
  const { alive: _a, trail: _t, level: _l, clump: _c, ...one } = strains[0]!;
  const all = n === 1 ? one : lookOf(maxOf(tones.map((t) => t.tone)), w, h);
  return { all, strains, rules: rules.map((r) => (owned > 0 ? r / owned : 0)) };
}

/** The correlation of two pictures. */
export function likeness(a: Float32Array, b: Float32Array): number {
  let [sa, sb, aa, bb, ab] = [0, 0, 0, 0, 0];
  const n = a.length;
  for (let c = 0; c < n; c++) {
    const [x, y] = [a[c]!, b[c]!];
    sa += x;
    sb += y;
    aa += x * x;
    bb += y * y;
    ab += x * y;
  }
  const va = aa - (sa * sa) / n;
  const vb = bb - (sb * sb) / n;
  // Two even fields are alike.
  return va > 1e-9 * n && vb > 1e-9 * n ? (ab - (sa * sb) / n) / Math.sqrt(va * vb) : 1;
}

/** The likeness of two states, strain by strain: the correlation of their tones. */
export function alike(a: { tone: Float32Array }[], b: { tone: Float32Array }[]): number[] {
  return a.map((t, i) => likeness(t.tone, b[i]!.tone));
}

/** How the strains lie to each other in `now`, and how they move against each other until `later`. */
export function pairsOf(
  now: { tone: Float32Array }[],
  later: { tone: Float32Array }[],
  w: number,
  h: number,
): PairNumbers[] {
  const n = now.length;
  if (n < 2) return [];
  const own = owners(
    now.map((t) => t.tone),
    w,
    h,
  );
  const next = owners(
    later.map((t) => t.tone),
    w,
    h,
  );
  const hunt = (a: number, b: number) => {
    let [taken, from, free, held] = [0, 0, 0, 0];
    for (let c = 0; c < w * h; c++) {
      if (own[c] === a) continue;
      free++;
      if (own[c] === b) held++;
      if (next[c] !== a) continue;
      taken++;
      if (own[c] === b) from++;
    }
    return taken > 0 && held > 0 ? (from / taken) * (free / held) : 0;
  };
  const T = 32;
  const [tw, th] = [Math.floor(w / T), Math.floor(h / T)];
  const out: PairNumbers[] = [];
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      let [near, both] = [0, 0];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const o = own[y * w + x]!;
          if (o !== a && o !== b) continue;
          both++;
          const other = o === a ? b : a;
          const hit =
            own[y * w + ((x + 4) % w)] === other ||
            own[y * w + ((x + w - 4) % w)] === other ||
            own[((y + 4) % h) * w + x] === other ||
            own[((y + h - 4) % h) * w + x] === other;
          if (hit) near++;
        }
      }
      let [mix, tiles] = [0, 0];
      for (let ty = 0; ty < th; ty++) {
        for (let tx = 0; tx < tw; tx++) {
          let [na, nb] = [0, 0];
          for (let y = ty * T; y < (ty + 1) * T; y++) {
            for (let x = tx * T; x < (tx + 1) * T; x++) {
              if (own[y * w + x] === a) na++;
              else if (own[y * w + x] === b) nb++;
            }
          }
          const s = na + nb;
          if (s === 0) continue;
          mix += s * ((4 * na * nb) / (s * s));
          tiles += s;
        }
      }
      let [lit, dull] = [0, 0];
      const [ta, tb] = [now[a]!.tone, now[b]!.tone];
      for (let c = 0; c < w * h; c++) {
        const top = Math.max(ta[c]!, tb[c]!);
        if (top < 0.3) continue;
        lit++;
        if (Math.min(ta[c]!, tb[c]!) > 0.6 * top) dull++;
      }
      out.push({
        a,
        b,
        touch: both > 0 ? near / both : 0,
        mix: tiles > 0 ? mix / tiles : 0,
        blend: lit > 0 ? dull / lit : 0,
        aToB: hunt(a, b),
        bToA: hunt(b, a),
      });
    }
  }
  return out;
}

/** The same object with every number cut to 4 significant digits, for short logs. */
export function short<T>(x: T): T {
  return JSON.parse(JSON.stringify(x, (_, v: unknown) => (typeof v === 'number' ? Number(v.toPrecision(4)) : v))) as T;
}

/** The trail of a strain in one byte per cell: 5 powers of ten below the top, which stands in front as a float. */
export function packTrail(f: Field, strain: number): Uint8Array {
  const n = f.w * f.h;
  let top = 0;
  for (let c = 0; c < n; c++) top = Math.max(top, f.trail[c * 4 + strain]!);
  const out = new Uint8Array(4 + n);
  new DataView(out.buffer).setFloat32(0, top, true);
  if (top === 0) return out;
  for (let c = 0; c < n; c++) {
    const t = f.trail[c * 4 + strain]!;
    if (t > 0) out[4 + c] = Math.max(0, Math.round(255 + 51 * Math.log10(t / top)));
  }
  return out;
}

export function unpackTrail(bytes: Uint8Array, into: Float32Array, strain: number) {
  const top = new DataView(bytes.buffer, bytes.byteOffset).getFloat32(0, true);
  for (let c = 4; c < bytes.length; c++)
    into[(c - 4) * 4 + strain] = bytes[c]! > 0 ? top * 10 ** ((bytes[c]! - 255) / 51) : 0;
}
