import { pcg3, type Vec3 } from '../agent-reference';

/**
 * CPU copy of one step, for the GPU tests: an agent as in shaders/agents.wgsl `go`, the trail as in shaders/lay.wgsl.
 * The same random numbers, the same rules.
 */

const TAU = 2 * Math.PI;
const add = (p: Vec3, d: Vec3, t: number): Vec3 => [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (a: Vec3) => add([0, 0, 0], a, 1 / Math.sqrt(dot(a, a)));
const unit3 = (v: Vec3): Vec3 => [(v[0] >>> 8) / 2 ** 24, (v[1] >>> 8) / 2 ** 24, (v[2] >>> 8) / 2 ** 24];

export function sphere(a: number, b: number): Vec3 {
  const z = 2 * a - 1;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return [r * Math.cos(TAU * b), r * Math.sin(TAU * b), z];
}

/** The heading and the steps of free flight from their word. */
export function unpackHeading(word: number): { heading: Vec3; flight: number } {
  const [x, y] = [((word & 8191) - 4095) / 4095, (((word >>> 13) & 8191) - 4095) / 4095];
  const z = 1 - Math.abs(x) - Math.abs(y);
  const t = Math.max(-z, 0);
  return { heading: normalize([x + (x >= 0 ? -t : t), y + (y >= 0 ? -t : t), z]), flight: word >>> 26 };
}
export function packHeading(d: Vec3, flight: number): number {
  const sum = Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]);
  const [x, y] = [d[0] / sum, d[1] / sum];
  const sign = (v: number) => (v >= 0 ? 1 : -1);
  const [a, b] = d[2] < 0 ? [(1 - Math.abs(y)) * sign(x), (1 - Math.abs(x)) * sign(y)] : [x, y];
  const part = (v: number) => Math.floor(v * 4095 + 0.5) + 4095;
  return (part(a) | (part(b) << 13) | (flight << 26)) >>> 0;
}

/** A place in the box that repeats. */
export const wrap = (p: Vec3, n: number): Vec3 => [
  p[0] - n * Math.floor(p[0] / n),
  p[1] - n * Math.floor(p[1] / n),
  p[2] - n * Math.floor(p[2] / n),
];

export interface StepRules {
  n: number;
  sensorAngle: number;
  turnAngle: number;
  sensor: number;
  sensorAdd: number;
  step: number;
  stepAdd: number;
  thick: number;
  look: number;
  stepNoise: number;
  randomTurn: number;
  above: number;
  chance: number;
  flight: number;
  drift: number;
  /** The slow stream: waves per cell, and where its waves are now. */
  wave: number;
  phase: Vec3;
}

/** The slow stream at a place, in cells per step. */
export function stream(p: Vec3, r: Pick<StepRules, 'drift' | 'wave' | 'phase'>): Vec3 {
  const part = (a: number, b: number, i: 0 | 1 | 2, j: 0 | 1 | 2) =>
    r.drift * (Math.sin(r.wave * a + r.phase[i]) + Math.cos(r.wave * b + r.phase[j]));
  return [part(p[1], p[2], 0, 1), part(p[2], p[0], 1, 2), part(p[0], p[1], 2, 0)];
}

export interface Move {
  /** What the agent did: it flies straight on, begins to fly, or looks at the trail; then it may turn. */
  flies: boolean;
  leaves: boolean;
  turns: boolean;
  /** The random turn. */
  lost: boolean;
  /** Cells to the sensors. */
  far: number;
  /** How far the best sensor is before the next best: a decision by a hair may differ on the graphics card. */
  lead: number;
  place: Vec3;
  heading: Vec3;
  /** Steps of free flight that are left. */
  left: number;
}

/** The step of an agent at `p` (its bits as `bits`) with the heading word `word`. `trail` gives a cell by whole numbers. */
export function move(
  p: Vec3,
  bits: Vec3,
  word: number,
  step: number,
  r: StepRules,
  trail: (x: number, y: number, z: number) => number,
): Move {
  const own = pcg3(bits[0] ^ word, bits[1], bits[2] ^ Math.imul(step, 2654435769));
  const draw = (k: number) => pcg3((own[0] + k) | 0, own[1], own[2]);
  const a = unit3(draw(1));
  const b = unit3(draw(2));
  const cell = (q: Vec3) => trail(...(wrap(q, r.n).map(Math.floor) as [number, number, number]));
  const near = (q: Vec3, w: number) => {
    const j = (shift: number) => (((w >>> shift) & 1023) + 0.5) / 1024 - 0.5;
    return cell([q[0] + j(0), q[1] + j(10), q[2] + j(20)]);
  };
  let { heading: h, flight } = unpackHeading(word);
  let leaves = false;
  if (flight === 0) {
    const t = cell(p);
    if (t > r.above && a[0] < r.chance * (t / r.above - 1)) {
      leaves = true;
      flight = Math.ceil(r.flight * (0.5 + b[2]));
      h = sphere(a[1], a[2]);
    }
  }
  if (flight > 0) {
    const place = wrap(add(add(p, h, 1), stream(p, r), 1), r.n);
    return { flies: true, leaves, turns: false, lost: false, far: 0, lead: 1, place, heading: h, left: flight - 1 };
  }
  const [j1, j2, j3] = [draw(3), draw(4), draw(5)];
  const c = unit3(draw(6));
  const k = Math.min(1, near(add(p, h, r.look), j1[0]) / r.thick);
  const far = r.sensor + r.sensorAdd * k ** 3;
  const s = h[2] >= 0 ? 1 : -1;
  const q = -1 / (s + h[2]);
  const m = h[0] * h[1] * q;
  const u: Vec3 = [1 + s * h[0] * h[0] * q, s * m, -s * h[0]];
  const v: Vec3 = [m, s + h[1] * h[1] * q, -h[1]];
  const [cs, sn] = [Math.cos((r.sensorAngle * Math.PI) / 180), Math.sin((r.sensorAngle * Math.PI) / 180)];
  const [cr, sr] = [Math.cos((r.turnAngle * Math.PI) / 180), Math.sin((r.turnAngle * Math.PI) / 180)];
  const front = near(add(p, h, far), j1[1]);
  const sensors = [j1[2], ...j2, j3[0], j3[1]].map((w, i) => {
    const angle = TAU * (c[0] + i / 6);
    const across = add(add([0, 0, 0], u, Math.cos(angle)), v, Math.sin(angle));
    return { across, t: near(add(add(p, h, far * cs), across, far * sn), w) };
  });
  // The first of equal ones wins, as on the graphics card.
  const best = sensors.reduce((x, y) => (y.t > x.t ? y : x));
  const turns = best.t > front;
  const others = [front, ...sensors.filter((x) => x !== best).map((x) => x.t)];
  if (turns) h = normalize(add(add([0, 0, 0], h, cr), best.across, sr));
  const lost = c[1] < r.randomTurn;
  if (lost) h = sphere(b[0], b[1]);
  const fast = Math.min(1, near(add(p, h, r.look), j3[2]) / r.thick);
  const size = Math.min(8, (r.step + r.stepAdd * fast) * (1 + r.stepNoise * (2 * c[2] - 1)));
  const lead = Math.min(...others.map((t) => Math.abs(best.t - t)));
  return {
    flies: false,
    leaves,
    turns,
    lost,
    far,
    lead,
    place: wrap(add(add(p, h, size), stream(p, r), 1), r.n),
    heading: h,
    left: 0,
  };
}

/** The trail after a step: what the agents of each cell lay, spread 1 : 4 : 1 along each axis, and faded. */
export function lay(
  trail: ArrayLike<number>,
  marks: ArrayLike<number>,
  n: number,
  { deposit, decay, crowd }: { deposit: number; decay: number; crowd: number },
): Float64Array {
  let from = Float64Array.from(trail, (t, i) => t + deposit * Math.sqrt(Math.min(marks[i] ?? 0, crowd)));
  for (const stride of [1, n, n * n]) {
    const to = new Float64Array(from.length);
    for (let i = 0; i < to.length; i++) {
      const c = Math.floor(i / stride) % n;
      const up = i + (((c + 1) % n) - c) * stride;
      const down = i + (((c + n - 1) % n) - c) * stride;
      to[i] = ((from[down] ?? 0) + 4 * (from[i] ?? 0) + (from[up] ?? 0)) / 6;
    }
    from = to;
  }
  return from.map((v) => {
    const t = v * (1 - decay);
    return t < 1e-4 ? 0 : t;
  });
}
