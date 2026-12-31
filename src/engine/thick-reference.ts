// CPU reference of the rules of agents that share cells (agents.wgsl and agents.frag with THICK, diffuse.wgsl and
// diffuse.frag with CROWD), for tests only. Every operation is rounded to float32 in the order of the shaders, from
// the lanes that packParams() gives. The gate and the limits of the sums are those of params.ts (sharesCells(),
// thickAdds()): packLanes() below reads the packed bytes, so a test compares with what the GPU gets.
import type { Boundary, Settings } from '../model/params';
import { cellIndex } from './brush';
import { pcg } from './flow';
import { JOINED } from './joined';
import { PARAM_SLOTS, packParams } from './pack';

const f = Math.fround;
const PI = f(3.14159265358979);
const TAU = f(6.28318530717959);

/** The longest step in cells, also with Uneven steps. */
export const STEP_MAX = 8;

/** The lanes of one strain in the uniform block that the rules read. */
export interface ThickLanes {
  sensorAngle: number;
  sensorOffset: number;
  rotationAngle: number;
  stepSize: number;
  deposit: number;
  randomTurn: number;
  sensorAdd: number;
  stepAdd: number;
  thickTrail: number;
  lookAhead: number;
  stepNoise: number;
  crowdLimit: number;
}

/** The lanes of strain `s` as the GPU gets them for these settings (pack.ts packParams()). */
export function packLanes(settings: Settings, s: number): ThickLanes {
  const floats = new Float32Array(packParams(settings, { width: 8, height: 8, agents: 1, step: 0 }));
  const lane = (name: (typeof PARAM_SLOTS)[number]) => {
    const i = PARAM_SLOTS.indexOf(name);
    return floats[(i > PARAM_SLOTS.indexOf('attraction') ? i + 3 : i) * 4 + s] ?? 0;
  };
  return {
    sensorAngle: lane('sensorAngle'),
    sensorOffset: lane('sensorOffset'),
    rotationAngle: lane('rotationAngle'),
    stepSize: lane('stepSize'),
    deposit: lane('deposit'),
    randomTurn: lane('randomTurn'),
    sensorAdd: lane('sensorAdd'),
    stepAdd: lane('stepAdd'),
    thickTrail: lane('thickTrail'),
    lookAhead: lane('lookAhead'),
    stepNoise: lane('stepNoise'),
    crowdLimit: lane('crowdLimit'),
  };
}

/** The direction of an angle (dir() in common.wgsl). A GPU gives sin and cos to a few units in the last place. */
export function dirOf(angle: number): [number, number] {
  const a = f(angle);
  const w = f(a - f(TAU * Math.floor(f(f(a + PI) / TAU))));
  return [f(Math.cos(w)), f(Math.sin(w))];
}

/**
 * The bound for the error of a direction on a GPU, per cell of the way. SwiftShader (CI) takes sine and cosine less
 * exactly than Metal: its cosine is up to 0.00019 off, and its agents end up to 0.00019 cells per cell of the step
 * beside the CPU copy (2026-12-21). WGSL allows 0.00049.
 */
export const DIR_ERROR = 2.5e-4;

/**
 * Whether a point lies so near a cell edge that the rounding of a GPU can put it into the next cell. The margin holds
 * the error of a direction (DIR_ERROR) over 30 cells, more than the reach of every sensor that the tests check.
 */
export const nearEdge = (x: number, y: number) =>
  Math.min(x - Math.floor(x), Math.ceil(x) - x, y - Math.floor(y), Math.ceil(y) - y) < 30 * DIR_ERROR;

/** The point `by` cells from (x, y) along the heading. At `by` 0 it is (x, y). */
export function pointAhead(x: number, y: number, heading: number, by: number): [number, number] {
  const [dx, dy] = dirOf(heading);
  return [f(f(x) + f(f(by) * dx)), f(f(y) + f(f(by) * dy))];
}

/** A trail map: 4 lanes per cell, as Sim.readTrail() returns it. */
export interface TrailGrid {
  w: number;
  h: number;
  boundary: Boundary;
  trail: ArrayLike<number>;
}

/** The trail of strain `s` in the cell of a point; 0 outside a closed arena. */
export function trailAt(g: TrailGrid, x: number, y: number, s: number): number {
  const c = cellIndex(Math.floor(x), Math.floor(y), g.w, g.h, g.boundary);
  return c < 0 ? 0 : f(g.trail[c * 4 + s] ?? 0);
}

/** k: the trail as a share of Thick trail, 1 at most. */
export const thickShare = (trail: number, thickTrail: number) => Math.min(f(f(trail) / f(thickTrail)), 1);

/**
 * k of an agent of strain `s` at (x, y) with this heading, from its own trail Look ahead cells ahead. The trail is not
 * saturated, and walls do not block the look.
 */
export function thicknessOf(g: TrailGrid, p: ThickLanes, s: number, x: number, y: number, heading: number): number {
  const [qx, qy] = pointAhead(x, y, heading, p.lookAhead);
  return thickShare(trailAt(g, qx, qy, s), p.thickTrail);
}

/**
 * The distance of the three sensors: SO + sensorAdd · k³, with k at the heading before the turn. `age`: with the joined rules
 * the age of the wall of the tube in the cell of the agent (joined.ts wallAge()), which takes from sensorAdd what is above
 * JOINED.wallAdd (addedLook() in agents.wgsl, ADR 0143).
 */
export function thickOffset(p: Pick<ThickLanes, 'sensorOffset' | 'sensorAdd'>, k: number, age = 0): number {
  const add = f(f(p.sensorAdd) - f(f(age) * Math.max(0, f(f(p.sensorAdd) - JOINED.wallAdd))));
  return f(f(p.sensorOffset) + f(add * f(f(k * k) * k)));
}

/**
 * The length of a step: (SS + stepAdd · k) · (1 + stepNoise · (2 · draw − 1)), STEP_MAX at most, with k at the heading
 * after the turn. `draw` in [0, 1) is the next number of the stream of the turn.
 */
export function thickStep(p: Pick<ThickLanes, 'stepSize' | 'stepAdd' | 'stepNoise'>, k: number, draw: number): number {
  const base = f(f(p.stepSize) + f(f(p.stepAdd) * f(k)));
  const uneven = f(1 + f(f(p.stepNoise) * f(f(2 * f(draw)) - 1)));
  return Math.min(f(base * uneven), STEP_MAX);
}

/**
 * How many deposits a cell gets from `n` agents of one strain that moved into it: √min(n, limit). It is n itself for n
 * up to 1 and at a limit of 0, so there no root rounds.
 */
export const laid = (n: number, crowdLimit: number) =>
  n <= 1 || crowdLimit === 0 ? f(n) : f(Math.sqrt(Math.min(f(n), f(crowdLimit))));

/** The trail that `n` moved agents of one strain add to their cell: laid() times depT. */
export const crowdDeposit = (p: Pick<ThickLanes, 'deposit' | 'crowdLimit'>, n: number) =>
  f(laid(n, p.crowdLimit) * f(p.deposit));

/** The draws of the stream STEER of an agent in a step: rngSeed() and rand() of common.wgsl with the salt 0. */
export function steerDraws(id: number, step: number, seed: number): () => number {
  let state = pcg((id ^ pcg((step ^ pcg(seed >>> 0)) >>> 0)) >>> 0);
  return () => {
    state = pcg(state);
    return (state >>> 8) / 16777216;
  };
}

/**
 * The heading after the turn and the random turn (steer() in agents.wgsl), from what the three sensors read. `slime`: the
 * repellent of slime at them (better() in agents.wgsl, ADR 0134).
 */
export function turned(
  p: Pick<ThickLanes, 'rotationAngle' | 'randomTurn'>,
  heading: number,
  [front, left, right]: readonly [number, number, number],
  draw: () => number,
  [sf, sl, sr]: readonly [number, number, number] = [0, 0, 0],
): number {
  const better = (a: number, ra: number, b: number, rb: number) => (ra === rb ? a > b : f(a - b) > f(ra - rb));
  const ra = f(p.rotationAngle);
  let h = f(heading);
  if (better(front, sf, left, sl) && better(front, sf, right, sr)) {
    // keep the heading
  } else if (better(left, sl, front, sf) && better(right, sr, front, sf)) h = f(h + (draw() < 0.5 ? ra : -ra));
  else if (better(right, sr, left, sl)) h = f(h + ra);
  else if (better(left, sl, right, sr)) h = f(h - ra);
  if (draw() < f(p.randomTurn)) h = f(draw() * TAU);
  return f(h - f(TAU * Math.floor(f(h / TAU))));
}

/** What an agent does in a step: its new heading, and the point that it moves to if nothing blocks it. */
export interface ThickMove {
  /** The distance of its sensors, or null in a step that does not sense. */
  offset: number | null;
  heading: number;
  step: number;
  /** Not wrapped: the shaders check the cell and the way to it, and wrap then. */
  x: number;
  y: number;
}

/**
 * The step of an agent of strain `s` (advance() in agents.wgsl with THICK). `sense(x, y)` gives what a sensor at a
 * point reads. `senses`: false in step 0 moving first, where an agent moves with its start heading. The order of the
 * draws: those of the turn, then one for the length of the step. `age`: the age of the wall (thickOffset()).
 */
export function thickMove(
  g: TrailGrid,
  p: ThickLanes,
  s: number,
  a: { x: number; y: number; heading: number },
  draw: () => number,
  sense: (x: number, y: number) => number,
  senses = true,
  age = 0,
): ThickMove {
  let heading = f(a.heading);
  let offset: number | null = null;
  if (senses) {
    const so = thickOffset(p, thicknessOf(g, p, s, a.x, a.y, heading), age);
    const read = (angle: number) => sense(...pointAhead(a.x, a.y, angle, so));
    offset = so;
    const left = f(heading - p.sensorAngle);
    const right = f(heading + p.sensorAngle);
    heading = turned(p, heading, [read(heading), read(left), read(right)], draw);
  }
  const step = thickStep(p, thicknessOf(g, p, s, a.x, a.y, heading), draw());
  const [x, y] = pointAhead(a.x, a.y, heading, step);
  return { offset, heading, step, x, y };
}
