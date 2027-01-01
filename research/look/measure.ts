// The numbers of ADR 0113 and ADR 0114 from pictures and cells, as plain functions (measure.test.ts checks them). The
// scripts of this folder (README.md) take the pictures from the real engine.

/** A picture of one number per pixel, row by row. */
export interface Plane {
  width: number;
  height: number;
  data: Float32Array;
}

/** RGBA bytes, as ImageData holds them. */
export interface Rgba {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** The luma of each pixel, 0 to 255. */
export function luma({ width, height, data }: Rgba): Plane {
  const out = new Float32Array(width * height);
  for (let i = 0; i < out.length; i++)
    out[i] = 0.2126 * (data[4 * i] ?? 0) + 0.7152 * (data[4 * i + 1] ?? 0) + 0.0722 * (data[4 * i + 2] ?? 0);
  return { width, height, data: out };
}

const clampTo = (x: number, n: number) => Math.min(Math.max(x, 0), n - 1);

/** A Gaussian blur of the width `sigma` pixels; the edge repeats. */
export function gauss(p: Plane, sigma: number): Plane {
  const r = Math.floor(3 * sigma + 0.5);
  const kernel = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / sigma) ** 2));
  const total = kernel.reduce((a, b) => a + b, 0);
  const pass = (from: Float32Array, dx: number, dy: number) => {
    const to = new Float32Array(from.length);
    for (let y = 0; y < p.height; y++)
      for (let x = 0; x < p.width; x++) {
        let sum = 0;
        for (let i = -r; i <= r; i++) {
          const at = clampTo(y + i * dy, p.height) * p.width + clampTo(x + i * dx, p.width);
          sum += (kernel[i + r] ?? 0) * (from[at] ?? 0);
        }
        to[y * p.width + x] = sum / total;
      }
    return to;
  };
  return { ...p, data: pass(pass(p.data, 0, 1), 1, 0) };
}

/** The pixels whose neighbours up to `r` away all lie at or below `level`. */
export function dark(p: Plane, r: number, level: number): boolean[] {
  const out: boolean[] = [];
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) {
      let ok = true;
      for (let j = -r; j <= r && ok; j++)
        for (let i = -r; i <= r && ok; i++)
          ok = (p.data[clampTo(y + j, p.height) * p.width + clampTo(x + i, p.width)] ?? 0) <= level;
      out.push(ok);
    }
  return out;
}

/** The correlation of two planes over the pixels of `mask`. */
export function correlation(a: ArrayLike<number>, b: ArrayLike<number>, mask: readonly boolean[]): number {
  let [n, ma, mb] = [0, 0, 0];
  mask.forEach((on, i) => {
    if (!on) return;
    n++;
    ma += a[i] ?? 0;
    mb += b[i] ?? 0;
  });
  [ma, mb] = [ma / n, mb / n];
  let [ab, aa, bb] = [0, 0, 0];
  mask.forEach((on, i) => {
    if (!on) return;
    const [u, v] = [(a[i] ?? 0) - ma, (b[i] ?? 0) - mb];
    ab += u * v;
    aa += u * u;
    bb += v * v;
  });
  return ab / Math.sqrt(aa * bb);
}

/** How a picture of a look agrees with Agents only (ADR 0113). */
export interface Detail {
  /** The share of the ground without agents, in and beside the colony, that is as dark as in the picture `before`. */
  dark: number;
  /** The mean luma of that ground, 0 to 255. */
  ground: number;
  /** The correlation of the fine structure (a blur of 1 pixel minus a blur of 6) with that of Agents only. */
  fine: number;
  /** The correlation of the brightness (a blur of 1 pixel) with that of Agents only. */
  tone: number;
}

/** The numbers of `picture` against `agents`, the same view in the style Agents, and `before`, the look of before. */
export function detailOf(agents: Rgba, before: Rgba, picture: Rgba): Detail {
  const [a, m, p] = [luma(agents), luma(before), luma(picture)];
  // In or beside the colony: a wide blur of the agents is not dark there.
  const near = Array.from(gauss(a, 20).data, (v) => v > 12);
  const ground = dark(a, 2, 10).map((g, i) => g && (near[i] ?? false));
  const [a1, p1] = [gauss(a, 1), gauss(p, 1)];
  const [a6, p6] = [gauss(a, 6), gauss(p, 6)];
  const minus = (x: Plane, y: Plane) => x.data.map((v, i) => v - (y.data[i] ?? 0));
  let [n, same, sum] = [0, 0, 0];
  ground.forEach((on, i) => {
    if (!on) return;
    n++;
    sum += p.data[i] ?? 0;
    if ((p.data[i] ?? 0) <= (m.data[i] ?? 0) + 3) same++;
  });
  return {
    dark: same / n,
    ground: sum / n,
    fine: correlation(minus(p1, p6), minus(a1, a6), near),
    tone: correlation(p1.data, a1.data, near),
  };
}

/**
 * How much of the net of Agents only a picture keeps (ADR 0145): `lines` is the share of the pixels on and right beside
 * agents that stand out from the ground by more than 8 of 255 in luma, and `open` the share of the pixels away from
 * agents that do not. The ground is the 2nd percentile of the picture.
 */
export function keptOf(agents: Rgba, picture: Rgba): { lines: number; open: number } {
  const a = gauss(luma(agents), 1).data;
  const p = luma(picture).data;
  const ground = Array.from(p).sort((x, y) => x - y)[Math.floor(p.length / 50)] ?? 0;
  let [lines, shown, empty, open] = [0, 0, 0, 0];
  a.forEach((v, i) => {
    const stands = Math.abs((p[i] ?? 0) - ground) > 8;
    if (v > 12) {
      lines++;
      if (stands) shown++;
    } else if (v < 1) {
      empty++;
      if (!stands) open++;
    }
  });
  return { lines: shown / lines, open: open / empty };
}

/**
 * The flicker of frames in a row, over the RGB channels, 0 to 255: `jitter` is the mean |f(t) − (f(t−1) + f(t+1)) / 2|,
 * and `change` the mean |f(t) − f(t−1)|. A steady motion has change but little jitter.
 */
export function flicker(frames: readonly Uint8ClampedArray[]): { jitter: number; change: number } {
  let [jitter, change, n] = [0, 0, 0];
  for (let t = 1; t < frames.length - 1; t++) {
    const [p, c, q] = [frames[t - 1], frames[t], frames[t + 1]];
    if (!p || !c || !q) continue;
    for (let i = 0; i < c.length; i++) {
      if (i % 4 === 3) continue;
      jitter += Math.abs((c[i] ?? 0) - 0.5 * ((p[i] ?? 0) + (q[i] ?? 0)));
      change += Math.abs((c[i] ?? 0) - (p[i] ?? 0));
      n++;
    }
  }
  return { jitter: jitter / n, change: change / n };
}

/**
 * How full the colony is with one agent per cell (ADR 0114): `cells` is 1 where a cell holds an agent. The colony is
 * the cells with at least 15 % of the 17 × 17 cells around them held. A gap is a cell of the colony whose tent of the
 * style Agents, 1.5 cells wide on each side, is below 0.2; a full cell has a tent above 0.7.
 */
export function colonyOf(cells: Float32Array, width: number, height: number) {
  // A table of sums, for the means over boxes.
  const s = new Float64Array((width + 1) * (height + 1));
  const at = (x: number, y: number) => s[y * (width + 1) + x] ?? 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      s[(y + 1) * (width + 1) + x + 1] = (cells[y * width + x] ?? 0) + at(x + 1, y) + at(x, y + 1) - at(x, y);
  const box = (x: number, y: number, r: number) => {
    const [x0, y0] = [Math.max(0, x - r), Math.max(0, y - r)];
    const [x1, y1] = [Math.min(width, x + r + 1), Math.min(height, y + r + 1)];
    return (at(x1, y1) - at(x1, y0) - at(x0, y1) + at(x0, y0)) / (2 * r + 1) ** 2;
  };
  const tent = (x: number, y: number) => {
    let sum = 0;
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        if (x + i < 0 || y + j < 0 || x + i >= width || y + j >= height) continue;
        sum += (1.5 - Math.abs(i)) * (1.5 - Math.abs(j)) * (cells[(y + j) * width + x + i] ?? 0);
      }
    return sum / 6.25;
  };
  let [colony, held, gaps, full] = [0, 0, 0, 0];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (box(x, y, 8) < 0.15) continue;
      colony++;
      held += cells[y * width + x] ?? 0;
      const t = tent(x, y);
      if (t < 0.2) gaps++;
      if (t > 0.7) full++;
    }
  return { colony: colony / (width * height), held: held / colony, gaps: gaps / colony, full: full / colony };
}
