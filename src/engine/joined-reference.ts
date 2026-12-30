// CPU mirror of the joined rules (agents.wgsl `//#if TRAIL` and `//#if BACK`; agents.frag and tools.glsl TRAIL and BACK;
// ADR 0133), for tests only: joined.gpu.test.ts checks both backends against it. It covers a grid without walls and
// without a tool: walls and tools have tests of what they do.
import type { Settings } from '../model/params';
import { FLOW, pcg } from './flow';
import { openCell, type FlowGrid } from './flow-reference';
import { JOINED } from './joined';
import { plasmLevels } from './slime';
import { supplyOf } from './supply';
import { dirOf } from './thick-reference';
import type { AgentState } from './types';

const f = Math.fround;
const TAU = f(6.28318530717959);
const ALIVE = 4;
/** The random streams of agents.wgsl. */
const [STARVE, RESPAWN, HOMEWARD, BLOCK] = [9, 8, 22, 3];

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

/** Whether an agent that is alive starves in this step (starved()). */
export function starves(g: JoinedGround, a: AgentState, id: number): boolean {
  const c = cellAt(g, a.x, a.y);
  if (c < 0) return false;
  const draw = draws(g, id, STARVE)();
  const death = f(JOINED.death);
  if (lane(g, a, c, 3) === -1) return draw < death;
  const [d, half2] = [lane(g, a, c, 0), f(FLOW.half * FLOW.half)];
  return draw < f(f(death * half2) / f(f(d * d) + half2));
}

/** The agent after a respawn, or none where it stays dead (respawn()). */
export function respawned(g: JoinedGround, a: AgentState, id: number): AgentState | undefined {
  const draw = draws(g, id, RESPAWN);
  const alive = (x: number, y: number): AgentState => ({ x, y, heading: f(draw() * TAU), bits: a.bits | ALIVE });
  if (a.heading < 0) {
    const c = cellAt(g, a.x, a.y);
    if (c < 0 || lane(g, a, c, 3) === -1 || lane(g, a, c, 1) < f(FLOW.bodyLow)) return undefined;
    return lane(g, a, c, 0) < f(JOINED.alive) ? undefined : alive(a.x, a.y);
  }
  const [x, y] = [f(draw() * g.grid.width), f(draw() * g.grid.height)];
  const c = cellAt(g, x, y);
  if (c < 0 || lane(g, a, c, 3) === -1) return undefined;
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
  let best = supplyOf(lane(g, a, cellAt(g, a.x, a.y), 3));
  let heading = -1;
  const first = Math.floor(draws(g, id, HOMEWARD)() * ways);
  for (let k = 0; k < ways; k++) {
    const t = f(((first + k) % ways) * f(TAU / ways));
    const [dx, dy] = dirOf(t);
    const c = cellAt(g, f(a.x + f(ahead * dx)), f(a.y + f(ahead * dy)));
    if (c < 0) continue;
    const there = supplyOf(lane(g, a, c, 3));
    if (f(there) > f(best)) [best, heading] = [there, t];
  }
  return heading;
}

const wrapped = (v: number, side: number) => f(v < 0 ? v + side : v >= side ? v - side : v);

/** An agent that is dead after its respawn failed: one on its way back takes a step of it (goBack()). */
export function goneBack(g: JoinedGround, a: AgentState, id: number): AgentState {
  if (a.heading >= 0) return a;
  const c = cellAt(g, a.x, a.y);
  const h = c < 0 || lane(g, a, c, 3) === -1 ? -1 : homeward(g, a, id);
  if (h < 0) return { ...a, heading: 0 };
  const [dx, dy] = dirOf(h);
  const { width, height } = g.grid;
  return {
    ...a,
    x: wrapped(f(a.x + f(JOINED.ahead * dx)), width),
    y: wrapped(f(a.y + f(JOINED.ahead * dy)), height),
  };
}

/** Whether the tube of its strain at (x, y) has closed for the agent (closed(), ADR 0143). */
export function closedTo(g: JoinedGround, a: AgentState, x: number, y: number): boolean {
  const [here, there] = [cellAt(g, a.x, a.y), cellAt(g, x, y)];
  if (here < 0 || there < 0) return false;
  const limit = f(JOINED.closed);
  return lane(g, a, there, 0) < limit && lane(g, a, there, 1) >= f(FLOW.bodyLow) && lane(g, a, here, 0) >= limit;
}

/**
 * A living agent that turned to `heading` and steps to (x, y) (advance()): there, or as at a wall where the grid ends or a
 * tube has closed.
 */
export function arrived(g: JoinedGround, a: AgentState, id: number, heading: number, x: number, y: number): AgentState {
  if (cellAt(g, x, y) < 0 || closedTo(g, a, x, y)) return { ...a, heading: f(draws(g, id, BLOCK)() * TAU) };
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
