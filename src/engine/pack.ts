import {
  BOUNDARIES,
  crowdOn,
  emissionScale,
  LAYOUTS,
  MAX_STRAINS,
  strainSpec,
  thickAdds,
  thickOn,
  type Settings,
  type Strain,
} from '../model/params';
import { joinedOn } from './joined';
import { repelGrains } from './repel';
import { plasmLevels, slimeSteps } from './slime';
import { supplyLoss } from './supply';

// Slot order of `struct Params` in shaders/common.wgsl (16 bytes each); a test checks it.
export const PARAM_SLOTS = [
  'grid',
  'cfg',
  'sensorAngle',
  'sensorOffset',
  'rotationAngle',
  'stepSize',
  'deposit',
  'keep',
  'randomTurn',
  'food',
  'light',
  'attraction', // 4 slots
  'scent',
  'tool',
  'tool2',
  'strainEnd',
  'extra',
  'model',
  'growth',
  'shrinkage',
  'startEnd',
  'electrode',
  'slimeLow',
  'slime',
  'drift',
  'sensorAdd',
  'stepAdd',
  'thickTrail',
  'lookAhead',
  'stepNoise',
  'crowdLimit',
] as const;
export const PARAMS_BYTES = (PARAM_SLOTS.length + 3) * 16;

const slot = (name: (typeof PARAM_SLOTS)[number]) => {
  const i = PARAM_SLOTS.indexOf(name);
  return (i > PARAM_SLOTS.indexOf('attraction') ? i + 3 : i) * 4;
};

/**
 * Claim rounds that place the agents on cells of their own with one agent per cell (init.wgsl claimStart and
 * settleStart, gl/glsl/init.frag modes 1 and 2). ROUNDS in those shaders is another count: the draws of an agent
 * without the rule. In each round a waiting agent finds a free cell with about the share of the free cells, so after
 * n rounds about N · f^n agents of N wait, at the filled share f. Shrinking plasmodium fills 0.71 of Jones' dish
 * (ADR 0027): after 32 rounds 0 to 2 of its 45,000 agents started dead in 15 of 61 seeds on WebGPU (13 on WebGL2),
 * and after 64 rounds none in 61 seeds on either backend. Before Jones' dish (0.64 of the app's dish), 32 rounds left
 * one agent dead in 1 to 4 of 61 seeds (ADR 0019).
 */
export const START_ROUNDS = 64;

/**
 * Claim rounds for a start: the mixed layout on a grid without walls and dish gives every agent a free cell of its
 * own in the first round (a permutation of the grid), so one round does.
 */
export function startRounds(s: Pick<Settings, 'layout' | 'boundary'>, walls: boolean): number {
  return s.layout === 'mixed' && s.boundary !== 'dish' && !walls ? 1 : START_ROUNDS;
}

/**
 * Cells per side of a clearance tile (shaders/walls.wgsl, gl/glsl/walls.frag, ADR 0020): each tile keeps how far the
 * nearest wall lies at least, so that agents far from every wall skip the walks of their sensors and moves.
 */
export const CLEAR_TILE = 8;

/**
 * A wall painted over the placed agents (ADR 0038, ADR 0131): the step before which its last stroke was painted, and the
 * radius of the stroke in cells.
 */
export interface PaintedWall {
  step: number;
  radius: number;
}

/** The first square in which an agent under a painted wall looks for its colony, in cells to each side (ADR 0131). */
const NEAR_REACH = 16;
/** Steps with one size of that square, before it doubles. */
const STEPS_PER_REACH = 8;

/**
 * How far to each side an agent under a wall of the given radius looks for its colony, `age` steps after the wall was
 * painted (ADR 0131): first near, then twice as far every 8 steps, up to 4 radii of the wall and at least 32 cells, as
 * the cut does. Undefined after the 8 steps with the widest square: the search is over.
 */
function searchReach(age: number, radius: number): number | undefined {
  const widest = Math.ceil(4 * Math.max(NEAR_REACH / 2, radius));
  const reach = NEAR_REACH * 2 ** Math.floor(age / STEPS_PER_REACH);
  return reach < 2 * widest ? Math.min(reach, widest) : undefined;
}

/**
 * The wall over the agents after a stroke of `radius` cells before `step`. While the agents under the strokes before
 * still look for their colony, the wider stroke counts.
 */
export function paintedWall(before: PaintedWall | undefined, step: number, radius: number): PaintedWall {
  const busy = before && searchReach(step - before.step, before.radius) !== undefined;
  return { step, radius: busy ? Math.max(before.radius, radius) : radius };
}

/** Agent-pass tools (`Params.tool.w`). */
export const AgentToolKind = { inoculate: 1, cut: 2 } as const;

/** An agent tool for the steps of one `Sim.run()` call: it acts on every one of them (ADR 0023). */
export interface AgentTool {
  kind: (typeof AgentToolKind)[keyof typeof AgentToolKind];
  x: number;
  y: number;
  radius: number;
  strain: number;
  /** Inoculate: the chance per step that a dead agent of the strain is placed. Living agents never move. */
  revive: number;
}

/**
 * The chance that a dead agent is placed in one step that stands for `seconds` of holding the inoculate tool, at
 * `rate` placements per dead agent and second. Over any time t the agent stays dead with the chance e^(−rate · t),
 * however frames and steps cut t up: so the amount per second of holding does not depend on the frame rate or the
 * steps per second (ADR 0023).
 */
export function stepChance(rate: number, seconds: number): number {
  return rate > 0 && seconds > 0 ? -Math.expm1(-rate * seconds) : 0;
}

/**
 * The rate of the inoculate tool, in placements per dead agent of `strain` and second, for a brush of `radius` cells.
 * While every agent of the strain is dead, a second of holding places 30 times the brush area times the density (at
 * least 0.25): the brush fills to the density in about 1/30 s. A frame at 60 Hz placed the same before (2026-11-11).
 * With the rule, the free cells of the brush limit it (ADR 0008).
 */
export function inoculateRate(
  radius: number,
  s: Pick<Settings, 'density' | 'strains'>,
  agents: number,
  strain: number,
) {
  const total = s.strains.reduce((a, st) => a + st.share, 0);
  const share = (s.strains[strain]?.share ?? 1) / total;
  return (30 * Math.PI * radius * radius * Math.max(0.25, s.density)) / (agents * share);
}

export interface Runtime {
  width: number;
  height: number;
  agents: number;
  step: number;
  tool?: AgentTool | undefined;
  /** The environment may hold walls: moves and sensors then check every cell they cross (agents.wgsl `clearPath`). */
  walls?: boolean;
  /**
   * The wall that was painted over the placed agents, or undefined while no alive agent can stand on a wall cell (ADR
   * 0038, decision 8). Only with a wall does the agent pass read the wall byte of each agent's cell (agents.wgsl
   * `underWall`), and its age and radius say how far an agent under it looks for its colony (ADR 0131).
   */
  painted?: PaintedWall | undefined;
  /** The claim round of the start placement with one agent per cell (init.wgsl). */
  round?: number;
  /**
   * Agents alive at the start: the first ones of each strain (startEnds()). Fewer than `agents` when the capacity
   * holds more than the start population (ADR 0025). Default: `agents`.
   */
  start?: number;
}

/**
 * Exclusive end index of each strain's agents that the layout places at the start: the first `start` agents of the
 * population, split by the shares as strainEnds() splits all `agents`, each at the start of its strain's agents. With
 * `start` equal to `agents` these are strainEnds() (ADR 0025).
 */
export function startEnds(strains: readonly Strain[], agents: number, start = agents): number[] {
  const ends = strainEnds(strains, agents);
  if (start >= agents) return ends;
  const counts = strainAgents(strains, start);
  // Rounding can give a strain one start agent more than it has agents: it then starts them all.
  return ends.map((end, i) => Math.min(end, (i > 0 ? (ends[i - 1] ?? 0) : 0) + (counts[i] ?? 0)));
}

/**
 * Node counts of the levels 1 and up of a pyramid of sums over `n` elements with a fan-in of 4 (growth.wgsl,
 * gl/glsl/growth.frag): the last level has one node.
 */
export function pyramidLevels(n: number): number[] {
  const sizes: number[] = [];
  let m = n;
  do {
    m = Math.ceil(m / 4);
    sizes.push(m);
  } while (m > 1);
  return sizes;
}

/** Growth and shrinkage run (ADR 0025): only with one agent per cell, which constrain() also asks for. */
export const growthOn = (s: Pick<Settings, 'growth' | 'collisions'>) => s.growth && s.collisions;

type GrowthTests = Pick<Settings, 'growth' | 'collisions' | 'growthEvery' | 'shrinkEvery'>;

/**
 * Which tests of growth and shrinkage run in step `step` (Jones 2011, Sec. 5.1: every Gf and Sf steps): the steps
 * whose number is a multiple of the interval, from step 0 on. An interval of 0 turns that test off.
 */
export function growthTests(s: GrowthTests, step: number): { grow: boolean; shrink: boolean } {
  const on = growthOn(s);
  return {
    grow: on && s.growthEvery > 0 && step % s.growthEvery === 0,
    shrink: on && s.shrinkEvery > 0 && step % s.shrinkEvery === 0,
  };
}

/** Agents of each strain: alive and dead, as strainEnds() splits them. A strain keeps its agents for good. */
export function strainAgents(strains: readonly Strain[], agents: number): number[] {
  const ends = strainEnds(strains, agents);
  return strains.slice(0, MAX_STRAINS).map((_, i) => (ends[i] ?? 0) - (i > 0 ? (ends[i - 1] ?? 0) : 0));
}

/** Exclusive end index of each strain's agents, proportional to the population shares. */
export function strainEnds(strains: readonly Strain[], agents: number): number[] {
  const total = strains.reduce((a, s) => a + s.share, 0);
  let acc = 0;
  return Array.from({ length: MAX_STRAINS }, (_, i) => {
    acc += strains[i]?.share ?? 0;
    return i >= strains.length - 1 ? agents : Math.round((acc / total) * agents);
  });
}

const DEG = Math.PI / 180;

/**
 * K of the saturating trail perception (agents.wgsl sense()), or 0 when the sensors read the trail as it is: the
 * Jones model never saturates (ADR 0022). Above 0 the agent passes are built with SATURATE. A K below 1 is off: the
 * slider's steps are whole numbers, and a K that f32 cannot hold (1e-300 packs as 0) would divide every lane by 0.
 */
export const trailSaturation = (s: Pick<Settings, 'model' | 'trailSaturation'>) =>
  s.model === 'extended' && s.trailSaturation >= 1 ? s.trailSaturation : 0;

/**
 * Factor on the food and light sources: 1 in the Jones model, emissionScale() of the step order in the extended model
 * (ADR 0022, ADR 0027).
 */
export const sourceScale = (s: Pick<Settings, 'model' | 'scentDecay' | 'stepOrder'>) =>
  s.model === 'extended' ? emissionScale(s.scentDecay, s.stepOrder) : 1;

/**
 * Packs the settings for the GPU. In the Jones model the GPU runs Jones' one trail map whatever the settings hold
 * (ADR 0022): the scent decays with the strain's decay, the strain weighs food as its own trail, and the cut tool
 * leaves the chemicals in the wound (Jones 2010, p. 148). Drawn light is a repellent source of that map (ADR 0044;
 * Jones and Adamatzky 2015, Sec. 4.1): its source has the factor 1, as the food has, and the strain weighs it as its
 * own trail. The sensors subtract the repellent, so trail + food scent − repellent is Jones' one map with a source
 * below 0.
 */
export function packParams(s: Settings, rt: Runtime, buf = new ArrayBuffer(PARAMS_BYTES)): ArrayBuffer {
  const jones = s.model === 'jones';
  const u = new Uint32Array(buf);
  const f = new Float32Array(buf);
  u.fill(0);
  const strains = s.strains.slice(0, MAX_STRAINS); // 4 lanes per slot: a fifth would spill into the next slot
  u.set([rt.width, rt.height, rt.agents, rt.step], slot('grid'));
  u.set([s.seed, strains.length, BOUNDARIES.indexOf(s.boundary), s.collisions ? 1 : 0], slot('cfg'));
  const lanes = (name: Parameters<typeof slot>[0], get: (st: Strain, i: number) => number) => {
    strains.forEach((st, i) => (f[slot(name) + i] = get(st, i)));
  };
  lanes('sensorAngle', (st) => st.sensorAngle * DEG);
  lanes('sensorOffset', (st) => st.sensorOffset);
  lanes('rotationAngle', (st) => st.rotationAngle * DEG);
  lanes('stepSize', (st) => st.stepSize);
  lanes('deposit', (st) => st.deposit);
  lanes('keep', (st) => 1 - st.decay);
  lanes('randomTurn', (st) => st.randomTurn);
  lanes('food', (st, i) => (jones ? (st.attraction[i] ?? 0) : st.food));
  lanes('light', (st, i) => (jones ? (st.attraction[i] ?? 0) : st.light));
  strains.forEach((st, r) => {
    st.attraction.slice(0, strains.length).forEach((v, c) => (f[slot('attraction') + r * 4 + c] = v));
  });
  const g = sourceScale(s);
  const scentDecay = jones ? (strains[0]?.decay ?? s.scentDecay) : s.scentDecay;
  f.set([255 * s.foodStrength * g, 255 * s.lightStrength * g, 1 - scentDecay, s.shrink], slot('scent'));
  const t = rt.tool;
  if (t) {
    f.set([t.x, t.y, t.radius, t.kind], slot('tool'));
    // tool2.z: 1 keeps the chemicals in a cut (diffuse.wgsl), as Jones did; the extended model clears them.
    f.set([t.strain, t.revive, jones && t.kind === AgentToolKind.cut ? 1 : 0, 0], slot('tool2'));
  }
  u.set(strainEnds(strains, rt.agents), slot('strainEnd'));
  // The start layout 'food' starts every agent dead, as 'empty' does; the engine then places the colony (ADR 0025).
  const layout = LAYOUTS.indexOf(s.layout === 'food' ? 'empty' : s.layout);
  // Without a wall over agents 0. After the search an agent under the wall looks near itself only (ADR 0131).
  const reach = rt.painted ? (searchReach(rt.step - rt.painted.step, rt.painted.radius) ?? NEAR_REACH) : 0;
  u.set([layout, rt.walls ? 1 : 0, rt.round ?? 0, reach], slot('extra'));
  // model.z: 1 in the Jones model. There walls diffuse as part of Jones' lattice, and in the extended model they are
  // sinks; and there a cut scatters its agents over the grid, and in the extended model they go back into their colony
  // (ADR 0131). model.w: 1 if a step senses first, in either model (ADR 0027).
  const senseFirst = s.stepOrder === 'sense-first' ? 1 : 0;
  f.set([trailSaturation(s), s.coveredFood ? s.coveredFoodFactor : 1, jones ? 1 : 0, senseFirst], slot('model'));
  // Growth and shrinkage (ADR 0025): an interval of 0 turns a test off, and both are off without the rule.
  const on = growthOn(s);
  u.set([on ? s.growthEvery : 0, s.growthWindow, s.growthMin, s.growthMax], slot('growth'));
  u.set([on ? s.shrinkEvery : 0, s.shrinkWindow, s.shrinkMin, s.shrinkMax], slot('shrinkage'));
  u.set(startEnds(strains, rt.agents, rt.start), slot('startEnd'));
  // The Electrode tool (ADR 0047): each cell of a pole releases this per step, the cathode into the food scent and the
  // anode into the repellent, with the factor of the food and light sources. In the Jones model that is ±255 times
  // the strength in Jones' one map (Tsuda, Jones et al. 2011, p. 10).
  // electrode.y: Light stops growth (ADR 0050), a rule of the extended model, so 0 in the Jones model: a birth onto a lit cell fails with the
  // chance of this value times the light byte / 255 (growth.wgsl lightStops()).
  // electrode.z: the part of the full supply that a hop over thick trail costs (ADR 0132), 0 while the rule is off.
  f.set([255 * s.electrodeStrength * g, jones ? 0 : s.lightGrowth, supplyLoss(s), 0], slot('electrode'));
  // electrode.w: Growth on the trail (ADR 0133), 0 while the joined rules are off. A line of its own.
  f[slot('electrode') + 3] = joinedOn(s) ? s.trailGrowth : 0;
  // The slime field (ADR 0055). slimeLow: per strain the trail from which a cell holds plasm, the low level of the
  // strain. slime.x: the life time of the slime in steps, 0 in the Jones model and for a life time of 0; then the pass
  // of the stamps does not run (slime.wgsl).
  f.set(plasmLevels(s), slot('slimeLow'));
  u[slot('slime')] = slimeSteps(s);
  // slime.y: what a cell with slime gives off in a step, in grains (ADR 0134); 0 while slime does not repel.
  u[slot('slime') + 1] = repelGrains(s);
  // slime.w stays 0: the solver of the joined rules needs a 0 that no compiler knows (flow.wgsl exact(), ADR 0143).
  // The drift of the rules of stage 4 (ADR 0070; ADR 0065, decision 6): per strain the weight of the pressure of its
  // flow in its sensors, as the food weight. One setting for all strains for now. Only the agent passes of the rules
  // read it (agents.wgsl `//#if TERRITORY`).
  lanes('drift', () => s.drift);
  // The rules of agents that share cells (params.ts sharesCells()): 0 in every lane while no pass runs them. Only the
  // agent passes with THICK and the diffusion with CROWD read these slots. The extras keep the limits of a sensor and
  // of a step (thickAdds()), so the walks to a wall reach as far as they must (agents.wgsl WALK). A thick trail below
  // 1, which sanitize() never gives, would divide by 0 in f32, and a crowd limit below 1 is off, as K below 1.
  if (thickOn(s)) {
    lanes('sensorAdd', (st) => thickAdds(st).sensor);
    lanes('stepAdd', (st) => thickAdds(st).step);
    lanes('thickTrail', (st) => Math.max(strainSpec.thickTrail.min, st.thickTrail));
    lanes('lookAhead', (st) => st.lookAhead);
    lanes('stepNoise', (st) => st.stepNoise);
  }
  if (crowdOn(s)) lanes('crowdLimit', (st) => (st.crowdLimit >= 1 ? st.crowdLimit : 0));
  return buf;
}
