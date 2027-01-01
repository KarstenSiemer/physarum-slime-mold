// CPU mirror of the joined rules (agents.wgsl `//#if TRAIL` and `//#if BACK`; agents.frag and tools.glsl TRAIL and BACK;
// ADR 0133, ADR 0143), for tests only: joined.body.gpu.test.ts checks both backends against it. It covers a grid without a tool,
// and walls and light only for the hops of the way back: the others have tests of what they do.
import type { Settings } from '../model/params';
import { FLOW, pcg } from './flow';
import { openCell, type FlowGrid } from './flow-reference';
import { bodyOf, JOINED } from './joined';
import { sourceScale } from './pack';
import { plasmLevels } from './slime';
import { lightShutsOn, SUPPLY, smellOf, supplyIn } from './supply';
import { dirOf } from './thick-reference';
import type { AgentState } from './types';

const f = Math.fround;
const TAU = f(6.28318530717959);
const ALIVE = 4;
/** The random streams of agents.wgsl. */
const [STARVE, RESPAWN, HOMEWARD, BLOCK, LUMEN, WALL, LAY, HOP] = [9, 8, 22, 3, 23, 24, 25, 26];

/** What the agents of a step read: the state before it. */
export interface JoinedGround {
  grid: FlowGrid;
  settings: Settings;
  step: number;
  /** The flow memory of each strain, 4 values per cell (Sim.readFlow()). */
  memory: readonly Float32Array[];
  /** The trail, 4 lanes per cell. */
  trail: Float32Array;
}

/** The draws of an agent in one stream: rngSeed() and rand() of common.wgsl. */
function draws(g: JoinedGround, id: number, salt: number): () => number {
  let state = pcg((id ^ pcg((g.step ^ pcg((g.settings.seed ^ salt) >>> 0)) >>> 0)) >>> 0);
  return () => {
    state = pcg(state);
    return (state >>> 8) / 16777216;
  };
}

const cellAt = (g: JoinedGround, x: number, y: number) => openCell(g.grid, Math.floor(x), Math.floor(y));
const lane = (g: JoinedGround, a: AgentState, c: number, i: number) => g.memory[a.bits & 3]?.[c * 4 + i] ?? 0;
/** Whether the ground at c is cut off from the foods of the strain (outOf()), and the smell of new food there (smellOf()). */
const out = (g: JoinedGround, a: AgentState, c: number) => supplyIn(lane(g, a, c, 3)) <= 0;
const smell = (g: JoinedGround, a: AgentState, c: number) => smellOf(lane(g, a, c, 3));

/** Whether an agent that is alive starves in this step (starved()). */
export function starves(g: JoinedGround, a: AgentState, id: number): boolean {
  const c = cellAt(g, a.x, a.y);
  if (c < 0) return false;
  const draw = draws(g, id, STARVE)();
  const death = f(JOINED.death);
  if (out(g, a, c)) return draw < death;
  const [d, half2] = [lane(g, a, c, 0), f(FLOW.half * FLOW.half)];
  return draw < f(f(death * half2) / f(f(d * d) + half2));
}

/** The agent after a respawn, or none where it stays dead (respawn()). */
export function respawned(g: JoinedGround, a: AgentState, id: number): AgentState | undefined {
  const draw = draws(g, id, RESPAWN);
  const alive = (x: number, y: number): AgentState => ({ x, y, heading: f(draw() * TAU), bits: a.bits | ALIVE });
  if (a.heading < 0) {
    const c = cellAt(g, a.x, a.y);
    if (c < 0 || out(g, a, c) || lane(g, a, c, 1) < f(FLOW.bodyLow)) return undefined;
    const food = (g.grid.env[c * 4 + 1] ?? 0) > 0;
    return lane(g, a, c, 0) < f(JOINED.alive) && !food ? undefined : alive(a.x, a.y);
  }
  const [x, y] = [f(draw() * g.grid.width), f(draw() * g.grid.height)];
  const c = cellAt(g, x, y);
  if (c < 0 || out(g, a, c)) return undefined;
  const { trailGrowth, lightGrowth } = g.settings;
  const [d, half2] = [lane(g, a, c, 0), f(FLOW.half * FLOW.half)];
  const near = f((g.trail[c * 4 + (a.bits & 3)] ?? 0) / f(plasmLevels(g.settings)[a.bits & 3] ?? 0));
  if (f(d * d) >= half2 && near >= f(JOINED.least) && near <= JOINED.most) {
    const light = f((g.grid.env[c * 4 + 2] ?? 0) / 255);
    if (draw() < f(f(trailGrowth) * f(1 - f(f(lightGrowth) * light)))) return alive(x, y);
  }
  const [birth, from] = [f(FLOW.birth), f(FLOW.birthFrom)];
  if (lane(g, a, c, 1) < f(FLOW.bodyLow) || draw() >= f(f(birth * f(d - from)) / f(1 - from))) return undefined;
  return alive(x, y);
}

/** The direction in which the supply AHEAD cells away is greatest, or −1 where none is greater than here (homeward()). */
export function homeward(g: JoinedGround, a: AgentState, id: number): number {
  const { ahead, ways } = JOINED;
  let best = supplyIn(lane(g, a, cellAt(g, a.x, a.y), 3));
  let heading = -1;
  const first = Math.floor(draws(g, id, HOMEWARD)() * ways);
  for (let k = 0; k < ways; k++) {
    const t = f(((first + k) % ways) * f(TAU / ways));
    const [dx, dy] = dirOf(t);
    const c = cellAt(g, f(a.x + f(ahead * dx)), f(a.y + f(ahead * dy)));
    if (c < 0) continue;
    const there = supplyIn(lane(g, a, c, 3));
    if (f(there) > f(best)) [best, heading] = [there, t];
  }
  return heading;
}

/** The hop of the supply that leads to the most supply, or [0, 0] where no open one leads to more than here (hopHome(), ADR 0143). */
export function hopHome(g: JoinedGround, a: AgentState, id: number): readonly [number, number] {
  const [x, y] = [Math.floor(a.x), Math.floor(a.y)];
  const open = (dx: number, dy: number) =>
    [1, 2, SUPPLY.hop].every((j) => {
      const c = openCell(g.grid, x + j * dx, y + j * dy);
      return c >= 0 && !(lightShutsOn(g.settings) && (g.grid.env[c * 4 + 2] ?? 0) >= 128);
    });
  let best = supplyIn(lane(g, a, cellAt(g, a.x, a.y), 3));
  let hop: readonly [number, number] = [0, 0];
  const first = Math.floor(draws(g, id, HOP)() * 9);
  for (let k = 0; k < 9; k++) {
    const n = (first + k) % 9;
    const [dx, dy] = [(n % 3) - 1, Math.floor(n / 3) - 1];
    const c = cellAt(g, f(a.x + SUPPLY.hop * dx), f(a.y + SUPPLY.hop * dy));
    if (n === 4 || c < 0) continue;
    const there = supplyIn(lane(g, a, c, 3));
    if (f(there) > f(best) && open(dx, dy)) [best, hop] = [there, [SUPPLY.hop * dx, SUPPLY.hop * dy]];
  }
  return hop;
}

const wrapped = (v: number, side: number) => f(v < 0 ? v + side : v >= side ? v - side : v);

/** An agent that is dead after its respawn failed: one on its way back takes a step of it, or waits (goBack()). */
export function goneBack(g: JoinedGround, a: AgentState, id: number): AgentState {
  if (a.heading >= 0) return a;
  const c = cellAt(g, a.x, a.y);
  if (c < 0 || out(g, a, c)) return { ...a, heading: 0 };
  const h = homeward(g, a, id);
  const [dx, dy] = h < 0 ? hopHome(g, a, id) : dirOf(h);
  const far = h < 0 ? 1 : JOINED.ahead;
  const { width, height } = g.grid;
  return { ...a, x: wrapped(f(a.x + f(far * dx)), width), y: wrapped(f(a.y + f(far * dy)), height) };
}

/** Whether the step to (x, y) leads to new food: into a cell that smells at least as much as here (leads(), ADR 0143). */
export function leads(g: JoinedGround, a: AgentState, x: number, y: number): boolean {
  const there = smell(g, a, cellAt(g, x, y));
  return there > 0 && there >= smell(g, a, cellAt(g, a.x, a.y));
}

/**
 * What the smell of new food adds to the sensor at (x, y) of the agent, whose sensors lie `so` cells ahead (smellAt(), ADR 0143):
 * nothing where the first cell without a tube on the way does not smell.
 */
export function smellAt(g: JoinedGround, a: AgentState, so: number, x: number, y: number): number {
  const c = cellAt(g, x, y);
  const there = c < 0 ? 0 : smell(g, a, c);
  if (there <= 0) return 0;
  const cells = Math.max(1, Math.ceil(so));
  const part = [x - a.x, y - a.y].map((v) => f(f(v) * f(1 / cells)));
  for (let j = 0; j < cells; j++) {
    const q = cellAt(g, f(a.x + f(j * (part[0] ?? 0))), f(a.y + f(j * (part[1] ?? 0))));
    if (q < 0) return 0;
    if (lane(g, a, q, 1) >= f(FLOW.bodyLow)) continue;
    if (smell(g, a, q) <= 0) return 0;
    break;
  }
  const { foodStrength, scentDecay, strains } = g.settings;
  const scent = f(f(255 * foodStrength * sourceScale(g.settings)) * f(1 / f(1 - f(1 - scentDecay))));
  return f(f(strains[a.bits & 3]?.food ?? 0) * f(f(f(1 / JOINED.smell) * there) * scent));
}

/** Whether the wall of a new arm at (x, y) holds the agent: it has far less trail than the cell of the agent (armHolds(), ADR 0143). */
export function armAt(g: JoinedGround, a: AgentState, x: number, y: number): boolean {
  const [here, there] = [cellAt(g, a.x, a.y), cellAt(g, x, y)];
  if (here < 0 || there < 0) return false;
  const ticks = Math.floor(lane(g, a, there, 1) / 2);
  if (ticks <= JOINED.wallTicks || ticks > 2 * JOINED.wallTicks) return false;
  const [t, less] = [here, there].map((c) => g.trail[c * 4 + (a.bits & 3)] ?? 0) as [number, number];
  return t > JOINED.armTrail && less < f(JOINED.armShare * t);
}

/** Whether the agent would step into a tube of its strain at (x, y) that starves, from ground that does not (letsIn(), ADR 0143). */
export function closedTo(g: JoinedGround, a: AgentState, x: number, y: number): boolean {
  const [here, there] = [cellAt(g, a.x, a.y), cellAt(g, x, y)];
  if (here < 0 || there < 0) return false;
  const limit = f(JOINED.closed);
  if (leads(g, a, x, y)) return false;
  return lane(g, a, there, 0) < limit && lane(g, a, there, 1) >= f(FLOW.bodyLow) && lane(g, a, here, 0) >= limit;
}

/** Whether the step to (x, y) leads out of a thick tube into a much thinner one, whose wall lets few pass (holds(), ADR 0143). */
export function wallAt(g: JoinedGround, a: AgentState, x: number, y: number): boolean {
  const [here, there] = [cellAt(g, a.x, a.y), cellAt(g, x, y)];
  const low = f(FLOW.bodyLow);
  if (here < 0 || there < 0 || lane(g, a, here, 1) < low || lane(g, a, there, 1) < low) return false;
  /** The conductivity of the tube at c with the full thickness. */
  const most = (c: number) => f(bodyOf(lane(g, a, c, 1)) * f(f(JOINED.base) + lane(g, a, c, 0)));
  const [full, less] = [most(here), most(there)];
  const held = Math.min(lane(g, a, here, 2), full);
  return held > f(f(JOINED.holdFrom) * full) && f(lane(g, a, there, 2) * full) < f(JOINED.holdShare * f(held * less));
}

/** The chance D / `closed` of a tube that starves, with the draw of the agent in the stream `salt`. */
const passes = (g: JoinedGround, a: AgentState, id: number, salt: number, c: number) =>
  f(draws(g, id, salt)() * f(JOINED.closed)) < lane(g, a, c, 0);

/** Whether the wall of a tube stops the step of the agent to (x, y) (stopped(), ADR 0143). */
export const stopped = (g: JoinedGround, a: AgentState, id: number, x: number, y: number) =>
  (closedTo(g, a, x, y) && !passes(g, a, id, LUMEN, cellAt(g, x, y))) ||
  ((wallAt(g, a, x, y) || armAt(g, a, x, y)) && draws(g, id, WALL)() >= f(JOINED.leave));

/** Whether an agent that stepped to (x, y) lays its trail there (laysTrail(), ADR 0143). */
export function laysTrail(g: JoinedGround, a: AgentState, id: number, x: number, y: number): boolean {
  const c = cellAt(g, x, y);
  if (lane(g, a, c, 0) >= f(JOINED.closed) || lane(g, a, c, 1) < f(FLOW.bodyLow) || leads(g, a, x, y)) return true;
  return passes(g, a, id, LAY, c);
}

/**
 * A living agent that turned to `heading` and steps to (x, y) (advance()): there, or as at a wall where the grid ends or the
 * wall of a tube stops it.
 */
export function arrived(g: JoinedGround, a: AgentState, id: number, heading: number, x: number, y: number): AgentState {
  if (cellAt(g, x, y) < 0 || stopped(g, a, id, x, y)) return { ...a, heading: f(draws(g, id, BLOCK)() * TAU) };
  return { ...a, heading, x: wrapped(x, g.grid.width), y: wrapped(y, g.grid.height) };
}

/** A living agent after a step along its heading: in the first step of a run that moves first no agent turns. */
export function movedOn(g: JoinedGround, a: AgentState, id: number): AgentState {
  const step = f(g.settings.strains[a.bits & 3]?.stepSize ?? 0);
  const [dx, dy] = dirOf(a.heading);
  return arrived(g, a, id, a.heading, f(a.x + f(step * dx)), f(a.y + f(step * dy)));
}

/** Each agent after the step, or none for one that stays alive and moves: movedOn() and arrived() have those. */
export function joinedStep(g: JoinedGround, agents: readonly AgentState[]): (AgentState | undefined)[] {
  return agents.map((a, id) => {
    let dead = a;
    if (a.bits & ALIVE) {
      if (!starves(g, a, id)) return undefined;
      dead = { ...a, bits: a.bits & ~ALIVE, heading: -1 };
    }
    return respawned(g, dead, id) ?? goneBack(g, dead, id);
  });
}
