import { turnChance } from './rule';

/** CPU copy of a step in shaders/agents.wgsl `fly`, for its GPU test: the same random numbers, the same rule. */

export type Vec3 = readonly [number, number, number];

/** As LIFE and GRAIN in shaders/common.wgsl. */
const LIFE = 900;
export const GRAIN = 20;
/** As LOOK, CROWD and PRESS in shaders/agents.wgsl. */
const LOOK = 16;
const CROWD = 40;
const PRESS = 40;

const add = (p: Vec3, d: Vec3, t: number): Vec3 => [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (a: Vec3) => add([0, 0, 0], a, 1 / Math.sqrt(dot(a, a)));

/** Three random words from three words, as pcg3 in shaders/common.wgsl. */
export function pcg3(a: number, b: number, c: number): Vec3 {
  let [x, y, z] = [a, b, c].map((v) => (Math.imul(v, 1664525) + 1013904223) | 0) as [number, number, number];
  const mix = () => {
    x = (x + Math.imul(y, z)) | 0;
    y = (y + Math.imul(z, x)) | 0;
    z = (z + Math.imul(x, y)) | 0;
  };
  mix();
  x ^= x >>> 16;
  y ^= y >>> 16;
  z ^= z >>> 16;
  mix();
  return [x >>> 0, y >>> 0, z >>> 0];
}
const unit3 = (v: Vec3) => v.map((x) => (x >>> 8) / 2 ** 24) as unknown as Vec3;

/** A heading from its packed word, as unpack_direction in shaders/common.wgsl. */
export function unpackDirection(word: number): Vec3 {
  const part = (v: number) => Math.max(-1, ((v << 16) >> 16) / 32767);
  const [x, y] = [part(word), part(word >>> 16)];
  const z = 1 - Math.abs(x) - Math.abs(y);
  const t = Math.max(-z, 0);
  return normalize([x + (x >= 0 ? -t : t), y + (y >= 0 ? -t : t), z]);
}

export interface Choice {
  /** The agent begins anew in this step and makes no choice; `crowded` when the crowd is the reason. */
  begins: boolean;
  crowded: boolean;
  /** Angle between ahead and the side, radians. */
  angle: number;
  /** The chance to turn to the side, and whether it turns. */
  chance: number;
  turns: boolean;
  /** The heading of an agent that did not begin anew, and the place of any agent after the step, in cells. */
  heading: Vec3;
  place: Vec3;
}

/** The step of agent `i` of `count`, at place `p` with heading `h`, in the fields `scent` and `density`. */
export function choose(
  i: number,
  count: number,
  step: number,
  p: Vec3,
  h: Vec3,
  { sense, stride, cone, exponent, n }: { sense: number; stride: number; cone: number; exponent: number; n: number },
  scent: (p: Vec3) => number,
  density: (p: Vec3) => number = () => 0,
): Choice {
  const single = i < Math.floor(count / GRAIN);
  const r = pcg3(i, step, 3);
  const over = Math.max(0, density(p) - CROWD) / PRESS;
  const crowded = !single && r[1] % LOOK === 0 && (r[1] >>> 8) / 2 ** 24 < (over * over * LOOK) / LIFE;
  const old = single ? (step + (pcg3(i, 8, 9)[0] % LIFE)) % LIFE === 0 : r[0] % LIFE === 0;
  const begins = old || crowded;
  const a = unit3(pcg3(i, step, 1));
  const b = unit3(pcg3(i, step, 2));
  const g1 = Math.sqrt(-2 * Math.log(1 - a[0]));
  const g2 = Math.sqrt(-2 * Math.log(1 - a[1])) * Math.cos(2 * Math.PI * b[0]);
  const speed = 0.62666 * Math.sqrt(g1 * g1 + g2 * g2);
  const angle = a[2] * cone;
  const u = normalize(cross(Math.abs(h[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], h));
  const w = add(add([0, 0, 0], u, Math.cos(2 * Math.PI * b[1])), cross(h, u), Math.sin(2 * Math.PI * b[1]));
  const far = sense * speed;
  const ahead = scent(add(p, h, far));
  const side = scent(add(add(p, h, Math.cos(angle) * far), w, Math.sin(angle) * far));
  const chance = turnChance(ahead, side, exponent);
  const turns = b[2] < chance;
  const heading = turns ? normalize(add(add([0, 0, 0], h, Math.cos(angle / 2)), w, Math.sin(angle / 2))) : h;
  const place = begins ? add([0, 0, 0], unit3(pcg3(i, step, 11)), n) : wrap(add(p, heading, stride * speed), n);
  return { begins, crowded: crowded && !old, angle, chance, turns, heading, place };
}

/** A place in the box that repeats: what leaves on one side enters on the other. */
export const wrap = (p: Vec3, n: number) => p.map((v) => v - n * Math.floor(v / n)) as unknown as Vec3;
