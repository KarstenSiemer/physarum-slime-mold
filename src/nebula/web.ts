import { at } from '../engine/at';

/**
 * The given web of a nebula: knots, filaments between them, and the points on both that draw the agents.
 * This is art. The web comes from a seed, not from the sky and not from a simulation of gas.
 */

type Vec3 = [number, number, number];

export interface Knot {
  /** Place in cells of the box. */
  p: Vec3;
  /** Brightness and pull; 1 is a large knot. */
  mass: number;
  /** Second at which the growing web reaches the knot. */
  birth: number;
}

export interface Web {
  knots: Knot[];
  filaments: number;
  /** x, y, z, strength, birth, 0, 0, 0 per point: the layout of `Source` in volume.wgsl. */
  sources: Float32Array<ArrayBuffer>;
  sourceCount: number;
  /**
   * x, y, z, mass, birth, hue, far, 0 per star, read by stars.wgsl. The knots come first. Behind them come the far stars:
   * `far` is 1, and x, y, z is a direction.
   */
  stars: Float32Array<ArrayBuffer>;
}

/** Knots from which the web grows. One alone makes a small figure in an empty picture. */
const STARTS = 5;

/** Stars all around, far behind the box: without them its edge shows against an empty sky. */
const FAR_STARS = 14_000;

/** Floats per source and per star. */
export const RECORD = 8;

/** Numbers from 0 to 1 with 32 bits of state (a Weyl sequence and a mixer). */
export function random(seed: number): () => number {
  let a = Math.imul(seed, 0x9e3779b1) ^ 0x5bd1e995;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const along = (a: Vec3, d: Vec3, t: number): Vec3 => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a: Vec3) => Math.sqrt(dot(a, a));
/** The distance from the middle, between a ball (2) and a box (∞): 3 fills the corners of a picture better. */
const roundBox = (a: Vec3) => Math.cbrt(Math.abs(a[0]) ** 3 + Math.abs(a[1]) ** 3 + Math.abs(a[2]) ** 3);

/** Values of the web that a caller may change. */
export interface WebOptions {
  /** Knots to place. */
  knots: number;
  /** Seconds until the front of the growth reaches the last knot. */
  growth: number;
}

/** Builds the web of a seed in a box of n cells per side. */
export function buildWeb(seed: number, n: number, { knots: wanted, growth }: WebOptions): Web {
  const rnd = random(seed);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const direction = (): Vec3 => {
    const z = 2 * rnd() - 1;
    const p = 2 * Math.PI * rnd();
    const r = Math.sqrt(1 - z * z);
    return [r * Math.cos(p), r * Math.sin(p), z];
  };
  const half = n / 2;
  const middle: Vec3 = [half, half, half];

  // Slow waves: many knots in some regions, few in others, so that the web gets clusters and voids.
  const waves = Array.from({ length: 14 }, () => ({
    k: [0, 0, 0].map(() => Math.round(rnd() * 5 - 2.5)) as Vec3,
    phase: rnd() * 2 * Math.PI,
  }));
  const crowd = (p: Vec3) =>
    waves.reduce((s, w) => s + Math.cos((2 * Math.PI * dot(w.k, p)) / n + w.phase), 0) / Math.sqrt(waves.length / 2);

  const knots: Knot[] = [];
  const apart = n * 0.046;
  for (let tries = 0; knots.length < wanted && tries < 2e5; tries++) {
    const p: Vec3 = [rnd() * n, rnd() * n, rnd() * n];
    const r = roundBox(sub(p, middle)) / half;
    // No knot near a face of the box: the web ends in open space and never shows the repeat of the box.
    if (r > 0.94) continue;
    const c = crowd(p) - 1.6 * Math.max(0, r - 0.55);
    if (rnd() > Math.exp(1.5 * (c - 1.6))) continue;
    if (knots.some((q) => length(sub(p, q.p)) < apart)) continue;
    knots.push({ p, mass: Math.min(5, (0.2 / (0.03 + rnd())) * Math.exp(0.4 * c)), birth: Infinity });
  }

  // A filament joins two knots when no third knot lies near the ball between them.
  const reach = n * 0.29;
  const edges: { a: number; b: number; l: number }[] = [];
  for (let a = 0; a < knots.length; a++)
    for (let b = 0; b < a; b++) {
      const d = sub(at(knots, b).p, at(knots, a).p);
      const l = length(d);
      if (l > reach) continue;
      const m = along(at(knots, a).p, d, 0.5);
      if (knots.some((c, i) => i !== a && i !== b && length(sub(m, c.p)) < l * 0.55)) continue;
      edges.push({ a, b, l });
    }

  // The growth starts at a few large knots around the middle and runs along the filaments (shortest ways).
  const far = new Array<number>(knots.length).fill(Infinity);
  const starts: Knot[] = [];
  for (let k = 0; k < STARTS; k++) {
    const pull = (q: Knot) =>
      starts.some((s) => length(sub(s.p, q.p)) < n * 0.2)
        ? 0
        : q.mass * Math.exp(-10 * (length(sub(q.p, middle)) / half) ** 2);
    const i = knots.reduce((best, q, j) => (pull(q) > pull(at(knots, best)) ? j : best), 0);
    starts.push(at(knots, i));
    far[i] = 0;
  }
  for (let changed = true; changed;) {
    changed = false;
    for (const { a, b, l } of edges) {
      const [da, db] = [at(far, a), at(far, b)];
      if (da + l < db - 1e-9) far[b] = da + l;
      else if (db + l < da - 1e-9) far[a] = db + l;
      else continue;
      changed = true;
    }
  }
  const last = Math.max(...far.filter(Number.isFinite), 1);
  // A little faster at the end: the front has more ways to run.
  const when = (d: number) => growth * Math.min(1, d / last) ** 0.8;
  knots.forEach((k, i) => (k.birth = Number.isFinite(at(far, i)) ? when(at(far, i)) : growth * 0.7));

  const points: number[] = [];
  const add = (p: Vec3, strength: number, birth: number) => void points.push(...p, strength, birth, 0, 0, 0);
  for (const k of knots)
    for (let i = 0; i < 2 + 4 * k.mass; i++)
      add(along(k.p, direction(), 0.4 + 2.6 * rnd() ** 2 * Math.sqrt(1 + k.mass)), 1, k.birth);
  for (const { a, b, l } of edges) {
    const A = at(knots, a);
    const B = at(knots, b);
    const d = sub(B.p, A.p);
    const bend = direction().map((v) => v * l * 0.16 * rnd()) as Vec3;
    const wave = direction().map((v) => v * l * 0.035 * rnd()) as Vec3;
    const strength = 0.35 + 0.65 * rnd();
    const m = Math.max(2, Math.round(l / 2.6));
    for (let i = 1; i < m; i++) {
      const t = i / m;
      const s = Math.sin(Math.PI * t);
      const w = Math.sin(3 * Math.PI * t);
      const p = [0, 1, 2].map(
        (c) => at(A.p, c) + at(d, c) * t + at(bend, c) * s + at(wave, c) * w + 0.35 * normal(),
      ) as Vec3;
      const da = Number.isFinite(at(far, a)) ? at(far, a) + l * t : last * 0.7;
      const db = Number.isFinite(at(far, b)) ? at(far, b) + l * (1 - t) : last * 0.7;
      add(p, strength, when(Math.min(da, db)));
    }
  }

  const stars = new Float32Array((knots.length + FAR_STARS) * RECORD);
  // The brightest first: they light the gas (volume.wgsl).
  knots
    .map((k) => [...k.p, k.mass, k.birth, rnd()])
    .sort((a, b) => at(b, 3) - at(a, 3))
    .forEach((record, i) => {
      stars.set(record, i * RECORD);
    });
  // Many faint ones and a few bright ones.
  for (let i = knots.length; i < knots.length + FAR_STARS; i++)
    stars.set([...direction(), 0.35 + 2.6 * rnd() ** 12, 0, rnd(), 1], i * RECORD);
  return {
    knots,
    filaments: edges.length,
    sources: new Float32Array(points),
    sourceCount: points.length / RECORD,
    stars,
  };
}
