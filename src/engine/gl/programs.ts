import agentLightFrag from './glsl/agent-light.frag?raw';
import agentLightVert from './glsl/agent-light.vert?raw';
import agentsFrag from './glsl/agents.frag?raw';
import bloomFrag from './glsl/bloom.frag?raw';
import blocksVert from './glsl/blocks.vert?raw';
import brushGlsl from './glsl/brush.glsl?raw';
import common from './glsl/common.glsl?raw';
import countsFrag from './glsl/counts.frag?raw';
import diffuseFrag from './glsl/diffuse.frag?raw';
import fillFrag from './glsl/fill.frag?raw';
import flowFrag from './glsl/flow.frag?raw';
import fluxGlsl from './glsl/flux.glsl?raw';
import fullscreen from './glsl/fullscreen.vert?raw';
import growthFrag from './glsl/growth.frag?raw';
import growthGlsl from './glsl/growth.glsl?raw';
import growthVert from './glsl/growth.vert?raw';
import ownersVert from './glsl/owners.vert?raw';
import heightFrag from './glsl/height.frag?raw';
import initFrag from './glsl/init.frag?raw';
import orderFrag from './glsl/order.frag?raw';
import paidVert from './glsl/paid.vert?raw';
import paintFrag from './glsl/paint.frag?raw';
import pointsFrag from './glsl/points.frag?raw';
import pointsVert from './glsl/points.vert?raw';
import renderFrag from './glsl/render.frag?raw';
import repelFrag from './glsl/repel.frag?raw';
import sampleFrag from './glsl/sample.frag?raw';
import scentDownFrag from './glsl/scent-down.frag?raw';
import shapeFrag from './glsl/shape.frag?raw';
import amountGlsl from './glsl/amount.glsl?raw';
import frontMapFrag from './glsl/front-map.frag?raw';
import slimeDownFrag from './glsl/slime-down.frag?raw';
import slimeFilmFrag from './glsl/slime-film.frag?raw';
import slimePaintFrag from './glsl/slime-paint.frag?raw';
import slimeFrag from './glsl/slime.frag?raw';
import sinksFrag from './glsl/sinks.frag?raw';
import territoryFrag from './glsl/territory.frag?raw';
import toolsGlsl from './glsl/tools.glsl?raw';
import trailDownFrag from './glsl/trail-down.frag?raw';
import tubesFrag from './glsl/tubes.frag?raw';
import viewGlsl from './glsl/view.glsl?raw';
import wallsFrag from './glsl/walls.frag?raw';
import { FLOW } from '../flow';
import { JOINED } from '../joined';
import type { AgentRule } from '../agent-rules';
import type { DoorRule } from '../supply';
import { STREAM, TUBE_TILE, TUBE_WINDOW, TUBES } from '../tubes';
import { bindBlock, program, startProgram, type GL } from './gl';

/** Uniform block binding points. */
export const PARAMS_BINDING = 0;
export const VIEW_BINDING = 1;
/** The uniform block of the flow in the tubes (flow.frag, tools.glsl; flow.ts packFlow()). */
export const FLOW_BINDING = 2;
/** The uniform block of the light of the agents (agent-light.vert; exposure-trace.ts packLight()). */
export const LIGHT_BINDING = 3;
/**
 * Side in cells of the tiles that order the agents and the point passes (order.frag, ADR 0028): 64 measured best among 8 to 128 in
 * Three strains.
 */
export const ORDER_TILE = 64;

const V = '#version 300 es\n';

/** A number as a float literal of GLSL: a whole number needs its point. */
const literal = (v: number) => (Number.isInteger(v) ? `${String(v)}.0` : String(v));
/** The numbers of the picture of the tubes (tubes.ts) for tubes.frag, as sim.ts sets them for tubes.wgsl. */
const TUBE_DEFINES =
  `#define RADIUS ${literal(TUBES.radius)}\n#define EDGE ${literal(TUBES.edge)}\n#define SHEET ${literal(TUBES.sheet)}\n` +
  `#define SPAN ${literal(TUBES.span)}\n#define BODY_LOW ${literal(FLOW.bodyLow)}\n#define FAST ${literal(STREAM.fast)}\n` +
  `#define TILE ${String(TUBE_TILE)}\n#define WINDOW ${String(TUBE_WINDOW)}\n`;

/**
 * The defines of the passes with the joined rules (ADR 0143), and the store of the flux: CARRY is JOINED.carry, DAMP is
 * JOINED.damp, and STIFF is RELAX · CARRY of flow.wgsl.
 */
const JOINED_LINES =
  `#define EIGHT 1\n#define JOINED 1\n#define CARRY ${literal(JOINED.carry)}\n` +
  `#define DAMP ${literal(JOINED.damp)}\n#define STIFF ${literal(JOINED.relax * JOINED.carry)}\n${fluxGlsl}`;

export interface Program {
  program: WebGLProgram;
  /** Cached uniform locations. */
  loc: (name: string) => WebGLUniformLocation | null;
}

/** The programs for an environment that may hold walls (Programs.walled()). */
export interface Walled {
  /** The agent pass whose sensors check for walls (SENSE_WALLS in agents.frag, ADR 0020). */
  agents: Program;
  /** The clearance passes (walls.frag). */
  walls: Program;
}

/** The programs of the maps of the scent view (ADR 0009, amendment 2026-11-11). Its render passes: `viewed`. */
export interface ScentPrograms {
  /** The pass that fills its coarse map (scent-down.frag): the scent of its texels and the share that holds scent. */
  down: Program;
  /** The pass that refreshes the scent of its texels after steps and keeps their share (SUM_ONLY). */
  sum: Program;
}

/** The agent passes with the saturating trail perception (SATURATE in agents.frag, ADR 0022). */
export interface Saturated {
  /** Without the wall check of the sensors. */
  agents: Program;
  /** With the wall check of the sensors (SENSE_WALLS). */
  walled: Program;
}

/** The passes of the style Agents only with one agent per cell (agent-light.vert and .frag, exposure-trace.ts). */
export interface LightPrograms {
  /** PASS 0: the places of the agents after a step. */
  remember: Program;
  /** PASS 1: the points of the crowd. */
  crowd: Program;
  /** PASS 3: one axis of a blur of the crowd. */
  blur: Program;
  /** PASS 4: the light of the crowd. */
  ground: Program;
  /** PASS 2: the lines and the dots. */
  pieces: Program;
}

/** The passes of the sort of the agents and of the point passes (order.frag, ADR 0028). PASS 3 is `later.moved`. */
export interface Order {
  /** PASS 0: per slot the tile of its agent and the slot. */
  keys: Program;
  /** PASS 1: one level of the pyramid of digit counts. */
  level: Program;
  /** PASS 2: the gather of one radix pass. */
  gather: Program;
}

/** The passes that every flow in the tubes runs (flow.frag, ADR 0029). Its update and its solver: PlainFlow and JoinedFlow. */
export interface FlowPrograms {
  /** PASS 2 to 4: the hits of the blocks of the list of cells, the lanes of each site, and the port of every site and
   *  strain (decision 17). */
  blocks: Program;
  lanes: Program;
  sites: Program;
  /** The claim points whose agents the flow brings to life (FLOW in tools.glsl). */
  points: Program;
}

/** The passes of the flow of a strain (flow.frag), but not with the joined rules. */
export interface PlainFlow {
  /** PASS 0: the memory of each cell. */
  update: Program;
  /** PASS 1: one iteration of the pressure. */
  pressure: Program;
}

/** The passes of the flow of a strain with the joined rules (JOINED in flow.frag, ADR 0143). */
export interface JoinedFlow {
  /** PASS 12: the foods that smell. */
  smelling: Program;
  /** PASS 0: the memory of each cell, from the stored flux, and the smell of new food. */
  update: Program;
  /** PASS 6 and 7: the quarters with a tube, and the blocks at work. */
  quarters: Program;
  blocks: Program;
  /** PASS 8, over the blocks (blocks.vert): the roots of the conductances. */
  links: Program;
  /** PASS 9: the levels of the pressure. */
  levels: Program;
  /** PASS 10 and 11, over the blocks: the first of two iterations writes only the pressure, the second also the flux. */
  half: Program;
  solve: Program;
}

/** The passes of the territory (territory.frag, owners.vert, ADR 0068), and the passes that read it. */
export interface TerritoryPrograms {
  /** PASS 0: the push. */
  push: Program;
  /** PASS 1: the open cells of a disc join the territory of a strain. */
  disc: Program;
  /** The points of the owners (owners.vert with PASS 2). */
  owners: Program;
  /** The claim points whose agents the flow brings to life only onto the territory (FLOW and TERRITORY). */
  points: Program;
  /**
   * PASS 2 of growth.frag with the flow and the territory (FLOW and TERRITORY in growth.frag), which also writes the
   * keys of the births that the flux pays into a second target (ADR 0071).
   */
  test: Program;
  /** PASS 5 of growth.frag: the rank of the births that the flux pays (ADR 0071). */
  rank: Program;
  /** PASS 6 of growth.frag: the parents of Jones' rule that the budget pays (ADR 0100). */
  jones: Program;
  /** PASS 4 of growth.frag with the territory: the births, which mark BORN for the counts (ADR 0100). */
  birth: Program;
  /** The counts of the births and deaths that the budget settles (paid.vert with points.frag, ADR 0071, ADR 0100). */
  paid: Program;
  /** The sum P of the rates of the agents with a key (paid.vert with SHARE, ADR 0100, part A). */
  share: Program;
}

/** The passes of the sinks (sinks.frag, ADR 0069), and the passes of the flow that take them (ADR 0070). */
export interface SinkPrograms {
  /** PASS 0: the sink rate of every cell. */
  sinks: Program;
  /** PASS 1: the first level of the pyramid of the sums, from the rates. */
  first: Program;
  /** PASS 2: a level of the pyramid above the first. */
  level: Program;
  /** PASS 3: the state of a strain. */
  state: Program;
  /** PASS 0 of flow.frag with TERRITORY: the update, which adapts while the front took flux (ADR 0070). */
  update: Program;
  /** PASS 1 of flow.frag with TERRITORY: the pressure, which takes the sinks and the sources (ADR 0070). */
  pressure: Program;
  /**
   * PASS 5 of flow.frag with TERRITORY: what the sensors read of the flow of a strain, its mean pressure and take / G
   * (ADR 0075).
   */
  drift: Program;
}

/** The passes of the picture of the tubes (tubes.frag, ADR 0034). The stream of the grains is apart (ADR 0095). */
export interface TubePrograms {
  /** PASS 0: per cell and strain the factor of the radius of its tube. */
  roots: Program;
  /** PASS 3: per tile column and row of cells, whether the row holds a disc and a cell of a wall in the window. */
  rows: Program;
  /** PASS 4: per tile of the picture, whether its window holds a disc and a cell of a wall. */
  tiles: Program;
  /** PASS 1: the trail that the view draws. */
  picture: Program;
}

/** The programs of growth and shrinkage (growth.frag, growth.vert, ADR 0025). */
export interface Growth {
  /** PASS 0 and 1: the row sums of the occupancy, then the window counts. */
  rows: Program;
  windows: Program;
  /** PASS 2: shrinkage and the choice of a parent's neighbour. */
  test: Program;
  /** PASS 3: one level of a pyramid of sums. */
  build: Program;
  /** PASS 4: the births. */
  birth: Program;
  /** The claims of the parents and the births of the winners. */
  points: Program;
}

export interface Programs {
  /** The programs that a step builds at their first use, as Lazy sets (ADR 0105). */
  later: Later;
  /** The agent pass without the wall check of the sensors, for an environment without walls. */
  agents: Program;
  /**
   * The programs for walls, compiled at their first use or by GlSim.prepare(): a simulation without walls never needs
   * them (Kernels.walled in sim.ts). Both, the agent pass whose sensors check for walls and the clearance passes.
   */
  walled: () => Walled;
  /** The clearance passes alone (walls.frag): both models measure the clearance, only the extended one senses walls. */
  clearance: () => Program;
  /** The agent passes that saturate the trail, compiled at their first use: most scenes never saturate. */
  saturated: () => Saturated;
  points: Program;
  /** The sort of the agents and of the points' order (order.frag). */
  order: Order;
  /** Its PASS 3, which moves the agents, compiled at its first use: only while agents share cells (ADR 0142). */
  moved: () => Program;
  counts: Program;
  fill: Program;
  init: Program;
  /** The start for a capacity above the start population (CAPACITY in init.frag), compiled at its first use. */
  capacity: () => Program;
  /** The programs of growth and shrinkage, compiled at their first use: every scene has growth off. */
  growth: () => Growth;
  /** The passes of the flow in the tubes, compiled at their first use: only scenes with the flow need them. */
  flow: () => FlowPrograms;
  /** PASS 0 and 1 of flow.frag over 4 neighbours and without the sinks, compiled at their first use. */
  flowPlain: () => PlainFlow;
  /** The passes with the joined rules (`rules`: supply.ts supplyRules()), compiled at their first use (ADR 0143). */
  flowJoined: (rules: readonly DoorRule[]) => JoinedFlow;
  /**
   * The passes of the picture of the tubes, compiled at their first use, with the numbers of tubes.ts. `joined`: the memory of
   * the flow holds the age of the wall beside the tube body (JOINED, ADR 0143).
   */
  tubes: (joined: boolean) => TubePrograms;
  /**
   * PASS 2 of tubes.frag, the stream of the grains, compiled at its first use. The view draws the grains with the
   * picture of the tubes or without it (ADR 0095): a start without the picture compiles this pass alone.
   */
  tubeStream: () => Program;
  /**
   * The pass of the stamps of the slime field (slime.frag, ADR 0055), compiled at its first use: a scene of the Jones
   * model never runs it.
   */
  slime: () => Program;
  /** The pass of the amounts of slime (PASS 1 of slime.frag, ADR 0057), compiled at its first use. */
  slimeAmount: () => Program;
  /** The pass of the front field (PASS 2 of slime.frag, ADR 0060), compiled at its first use. */
  slimeFront: () => Program;
  /** The pass of the repellent of slime (repel.frag, ADR 0134), compiled at its first use. */
  repel: () => Program;
  /**
   * The brush on the slime field (slime-paint.frag, ADR 0055, decision 7), compiled at its first use: a stroke of the
   * Slime tool, or an erase or a wall over a field with stamps.
   */
  slimeBrush: () => Program;
  /** The brush on the amounts of slime (PASS 1 of slime-paint.frag, ADR 0057), compiled at its first use. */
  slimeBrushAmount: () => Program;
  /** The brush on the front field (PASS 2 of slime-paint.frag, ADR 0060), compiled at its first use. */
  slimeBrushFront: () => Program;
  /**
   * PASS 2 of growth.frag in which an agent on a starved cell does not divide and no child is born onto one (FLOW in
   * growth.frag, ADR 0029 and ADR 0053), compiled at its first use: only a scene with growth and the flow needs it.
   */
  growthFlowing: () => Program;
  /**
   * The agent pass in which agents starve and come to life by the flow memory (FLOW in tools.glsl and agents.frag,
   * ADR 0029), by the wall check of the sensors and the trail saturation, compiled at its first use. `territory`: with
   * the rules of stage 4 too (TERRITORY, ADR 0068).
   */
  flowing: (senseWalls: boolean, saturate: boolean, territory?: boolean) => Program;
  /**
   * The agent pass with thick trail and uneven steps (THICK in agents.frag, params.ts thickOn()), by the wall check of
   * the sensors, the trail saturation and the flow, compiled at its first use. Only its mode 0 runs: agents share cells.
   */
  thick: (senseWalls: boolean, saturate: boolean, flow: boolean) => Program;
  /**
   * The agent pass with the rules of ADR 0132 (SHUT and SUPPLY in tools.glsl and agents.frag), the joined rules (TRAIL and
   * BACK, ADR 0133) and slime that repels (REPEL, ADR 0134; agent-rules.ts), and with the lines of every other rule that
   * runs beside them, compiled at its first use.
   */
  ruled: (...args: RuledKey) => Program;
  /** The claim points (points.vert) with the same rules: they find the spots of the agent pass. */
  ruledPoints: (rules: readonly DoorRule[], flow: boolean, territory: boolean) => Program;
  /** PASS 2 of growth.frag, and with the rules of stage 4 PASS 5, with the same rules. */
  ruledGrowth: (rules: readonly DoorRule[], flow: boolean, territory: boolean) => RuledGrowth;
  /** PASS 0 of flow.frag with the supply from the foods (`rules`: supply.ts supplyRules(), ADR 0132), by the sinks and the 8 neighbours. */
  flowSupply: (rules: readonly DoorRule[], sinks: boolean, eight: boolean) => Program;
  /** The passes of the territory (ADR 0068), compiled at their first use: one scene has them (ADR 0087). */
  territory: () => TerritoryPrograms;
  /**
   * The passes of the sinks (ADR 0069) and the passes of the flow that take them (ADR 0070), compiled at their first
   * use: one scene has them (ADR 0087).
   */
  sinks: () => SinkPrograms;
  /**
   * PASS 0 and 1 of flow.frag over 8 neighbours (EIGHT, ADR 0086), with the sinks of the rules of stage 4 (`sinks`,
   * TERRITORY) or without them, compiled at their first use: one scene has 8 neighbours (ADR 0087).
   */
  flowEight: (sinks: boolean) => PlainFlow;
  /** PASS 2 of tubes.frag over 8 neighbours (EIGHT, ADR 0086), compiled at its first use. */
  tubeStreamEight: () => Program;
  /** PASS 2 of tubes.frag from the stored flux of the joined rules (JOINED, ADR 0143), compiled at its first use. */
  tubeStreamJoined: () => Program;
  diffuse: Program;
  /** The diffusion pass with covered food (COVERED in diffuse.frag, ADR 0022), compiled at its first use. */
  covered: () => Program;
  /**
   * The diffusion pass that adds the sources, with the limit of a crowd (CROWD in diffuse.frag, params.ts crowdOn()),
   * without and with covered food, compiled at its first use.
   */
  crowd: (covered: boolean) => Program;
  /** The view's diffusion of a step that moves first (VIEW in diffuse.frag, ADR 0027), compiled at its first use. */
  view: () => Program;
  /**
   * The mean over a window above 3 × 3 (BOX in diffuse.frag, ADR 0046), with covered food and for the view of a step
   * that moves first, compiled at its first use: no scene of this app has that window.
   */
  box: (covered: boolean, view: boolean) => Program;
  paint: Program;
  shape: Program;
  /**
   * The outline pass on the outlines of the electrodes (POLES in shape.frag), compiled at its first use: a scene
   * without a pole never draws it.
   */
  poleShape: () => Program;
  /** Without (index 0) and with (1) the food, light and walls (ENV in view.glsl). */
  render: [Program, Program];
  /**
   * The programs of the maps of the scent view once they are built, else undefined. The first call starts their
   * build, and with KHR_parallel_shader_compile the driver builds them beside the frames, which draw without the view
   * until then. Most frames never draw it.
   */
  scent: () => ScentPrograms | undefined;
  /**
   * The programs of the film of the slime (ADR 0055, decision 8; ADR 0057) once they are built, else undefined. The
   * first call starts their build, as scent() does: the frames draw without the film until then. A scene of the
   * Jones model never draws it.
   */
  slimed: () => SlimePrograms | undefined;
  /**
   * The programs of the skirt of the growth front (ADR 0060) once they are built, else undefined, as `slimed`. A scene
   * without growth never builds them.
   */
  fronted: () => FrontPrograms | undefined;
  /**
   * The render pass with the scent view (SCENT in render.frag) over what lies below it: 0 the picture alone, 1 the
   * film of the slime, 2 the skirt of the growth front with the film (ADR 0060). Without (index 0) and with (1) the
   * food, light and walls, once it is built, else undefined, as `slimed`. A frame builds only the one that it draws.
   */
  viewed: (below: 0 | 1 | 2) => [Program, Program] | undefined;
  /**
   * The pass that fills the trail's coarse map for a view zoomed out (trail-down.frag), once it is built, else
   * undefined. The first call starts its build, without blocking (ADR 0105): a frame draws nothing zoomed out until
   * then, as on WebGPU.
   */
  trailDown: () => Program | undefined;
  height: [Program, Program];
  bloom: Program;
  sample: Program;
}

function wrap(gl: GL, p: WebGLProgram): Program {
  bindBlock(gl, p, 'Params', PARAMS_BINDING);
  bindBlock(gl, p, 'View', VIEW_BINDING);
  bindBlock(gl, p, 'Flow', FLOW_BINDING);
  bindBlock(gl, p, 'Light', LIGHT_BINDING);
  const cache = new Map<string, WebGLUniformLocation | null>();
  return {
    program: p,
    loc: (name) => {
      if (!cache.has(name)) cache.set(name, gl.getUniformLocation(p, name));
      return cache.get(name) ?? null;
    },
  };
}

/** The vertex and the fragment shader of a program. */
type Source = [vertex: string, fragment: string];

/** A simulation program: a full-screen pass with the shared prelude (common.glsl). */
const simSource = (frag: string): Source => [V + common + fullscreen, V + common + frag];

/** A program of the view: a full-screen pass without the prelude. */
const plainSource = (frag: string): Source => [V + 'precision highp float;\n' + fullscreen, V + frag];

/** The defines of the rules of agent-rules.ts. */
const defined = (rules: readonly AgentRule[]) => rules.map((name) => `#define ${name} 1\n`).join('');

/** Compiles and links a program, waits for it and checks it. */
const built = (gl: GL, [vertex, fragment]: Source) => wrap(gl, program(gl, vertex, fragment));

/**
 * The source of the agent pass from `frag` (agents.frag or a version of it), with the agent tools (tools.glsl).
 * `senseWalls`: the sensors check for walls (SENSE_WALLS); `saturate`: the sensors saturate the trail (SATURATE, ADR
 * 0022); `flow`: agents starve and come to life by the flow memory (FLOW, ADR 0029); `territory`: agents move and come
 * to life only onto the territory of their strain (TERRITORY, ADR 0068); `thick`: the sensors and the step follow the
 * trail of the strain, and steps are uneven (THICK, params.ts thickOn()); `rules`: with the lines of the rules of
 * agent-rules.ts.
 */
function agentsSource(
  frag: string,
  senseWalls: boolean,
  saturate = false,
  flow = false,
  territory = false,
  thick = false,
  rules: readonly AgentRule[] = [],
): Source {
  const defines =
    (senseWalls ? '#define SENSE_WALLS 1\n' : '') +
    (saturate ? '#define SATURATE 1\n' : '') +
    (flow ? '#define FLOW 1\n' : '') +
    (territory ? '#define TERRITORY 1\n' : '') +
    (thick ? '#define THICK 1\n' : '') +
    defined(rules);
  return simSource(defines + toolsGlsl + frag);
}

/** The agent pass from `frag` (agentsSource()). */
export function agentsProgram(
  gl: GL,
  frag: string,
  senseWalls: boolean,
  saturate = false,
  flow = false,
  territory = false,
  thick = false,
): Program {
  return built(gl, agentsSource(frag, senseWalls, saturate, flow, territory, thick));
}

/** The source of the start from `frag` (init.frag or a version of it); `capacity`: for a capacity above the start. */
const initSource = (frag: string, capacity: boolean) => simSource((capacity ? '#define CAPACITY 1\n' : '') + frag);

/** The start from `frag` (initSource(), ADR 0025). */
export function initProgram(gl: GL, frag: string, capacity: boolean): Program {
  return built(gl, initSource(frag, capacity));
}

/**
 * The source of the diffusion pass from `frag` (diffuse.frag or a version of it); `covered`: with covered food
 * (COVERED, ADR 0022); `view`: the view's diffusion of a step that moves first (VIEW, ADR 0027); `box`: the mean over a
 * window above 3 × 3 (BOX, ADR 0046); `crowd`: the deposit of a crowd has a limit (CROWD, params.ts crowdOn()).
 */
function diffuseSource(frag: string, covered: boolean, view = false, box = false, crowd = false): Source {
  const defines =
    (covered ? '#define COVERED 1\n' : '') +
    (view ? '#define VIEW 1\n' : '') +
    (box ? '#define BOX 1\n' : '') +
    (crowd ? '#define CROWD 1\n' : '');
  return simSource(defines + frag);
}

/** The diffusion pass from `frag` (diffuseSource()). */
export function diffuseProgram(
  gl: GL,
  frag: string,
  covered: boolean,
  view = false,
  box = false,
  crowd = false,
): Program {
  return built(gl, diffuseSource(frag, covered, view, box, crowd));
}

const plainProgram = (gl: GL, frag: string) => built(gl, plainSource(frag));

/**
 * A set of programs, each from its source, that is compiled at its first use (ADR 0020, ADR 0049) or started before it
 * (ADR 0105). Calling it gives the programs: it checks them, and waits for any that the driver still builds. start()
 * compiles and links every program of the set without asking for the result, so that a driver with
 * KHR_parallel_shader_compile builds them beside the frames; done() says whether they are built, and asks without
 * waiting. A set started as a whole is also checked as a whole: the driver builds its programs in parallel.
 */
export type Lazy<T> = (() => T) & { start: () => void; done: () => boolean };

function lazy<T>(gl: GL, sources: () => { [K in keyof T]: Source }): Lazy<T> {
  let value: T | undefined;
  let started: [string, ReturnType<typeof startProgram>][] | undefined;
  const start = () =>
    (started ??= Object.entries<Source>(sources()).map(([name, [vertex, fragment]]) => [
      name,
      startProgram(gl, vertex, fragment),
    ]));
  const get = (): T => {
    if (!value) {
      const programs = start();
      for (const [, p] of programs) p.check();
      value = Object.fromEntries(programs.map(([name, p]) => [name, wrap(gl, p.program)])) as T;
    }
    return value;
  };
  return Object.assign(get, {
    start: () => void start(),
    done: () => value !== undefined || start().every(([, p]) => p.done()),
  });
}

/** How often built() asks whether the driver has built the programs, in ms. */
const POLL_MS = 4;

/**
 * Starts the sets and resolves when the driver has built all of them, then checks them (ADR 0105). With
 * KHR_parallel_shader_compile it asks without waiting, every POLL_MS; without it the first ask waits. `gone`: the
 * caller no longer needs them, as a destroyed simulation: it resolves at once.
 */
export function whenBuilt(gl: GL, sets: readonly Lazy<unknown>[], gone = () => false): Promise<void> {
  for (const set of sets) set.start();
  return new Promise((resolve, reject) => {
    const poll = () => {
      // A lost context builds nothing: the programs then come at their first use, as before.
      if (gone() || gl.isContextLost()) {
        resolve();
        return;
      }
      if (!sets.every((set) => set.done())) {
        setTimeout(poll, POLL_MS);
        return;
      }
      try {
        // Built: the checks wait for nothing.
        for (const set of sets) set();
        resolve();
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
    poll();
  });
}

/** One program as a Lazy set. */
function lazyOne(gl: GL, source: () => Source): Lazy<Program> {
  const set = lazy<{ p: Program }>(gl, () => ({ p: source() }));
  return Object.assign(() => set().p, { start: set.start, done: set.done });
}

/** A Lazy set for each key, made at the first ask. */
function keyed<A extends unknown[], T>(make: (...args: A) => Lazy<T>): (...args: A) => Lazy<T> {
  const sets = new Map<string, Lazy<T>>();
  return (...args) => {
    const key = args.map(String).join();
    let set = sets.get(key);
    if (!set) {
      set = make(...args);
      sets.set(key, set);
    }
    return set;
  };
}

/**
 * A view pass from `frag` (render.frag, height.frag or a version of them, after view.glsl) without (index 0) and with
 * (1) the food, light and walls.
 */
export function viewPrograms(gl: GL, frag: string): [Program, Program] {
  return [plainProgram(gl, '#define ENV 0\n' + viewGlsl + frag), plainProgram(gl, '#define ENV 1\n' + viewGlsl + frag)];
}

/** The film of the slime (ADR 0057): each pair is without (index 0) and with (1) the food, light and walls. */
export interface SlimePrograms {
  /** The render pass with the film (SLIME in render.frag). */
  render: [Program, Program];
  /** Fills the map of the film (slime-film.frag). */
  film: [Program, Program];
  /** Fills the coarse map of the film (slime-down.frag). */
  down: Program;
}

/** The skirt of the growth front (ADR 0060): the render pass with the skirt and the film, and the pass of its map. */
export interface FrontPrograms {
  /** The render pass with the skirt and the film (FRONT and SLIME in render.frag), without and with food, light, walls. */
  render: [Program, Program];
  /** Fills the map of the growth front (front-map.frag). */
  map: Program;
}

/** What names an agent pass with the rules of ADR 0132: the rules, then what agentsSource() takes. */
type RuledKey = [
  rules: readonly AgentRule[],
  senseWalls: boolean,
  saturate: boolean,
  flow: boolean,
  territory: boolean,
  thick: boolean,
];

/** The test of growth with the rules of ADR 0132; `rank`: with the rules of stage 4 too. */
interface RuledGrowth {
  test: Program;
  rank?: Program;
}

/**
 * The programs that a step builds at their first use (Programs), as Lazy sets: GlSim.prepare() starts those of its
 * settings ahead of their use (ADR 0105).
 */
export interface Later {
  moved: Lazy<Program>;
  walled: Lazy<Program>;
  clearance: Lazy<Program>;
  saturated: Lazy<Saturated>;
  capacity: Lazy<Program>;
  growth: Lazy<Growth>;
  growthFlowing: Lazy<Program>;
  flow: Lazy<FlowPrograms>;
  flowPlain: Lazy<PlainFlow>;
  flowJoined: (rules: readonly DoorRule[]) => Lazy<JoinedFlow>;
  tubes: (joined: boolean) => Lazy<TubePrograms>;
  tubeStream: Lazy<Program>;
  tubeStreamEight: Lazy<Program>;
  tubeStreamJoined: Lazy<Program>;
  slime: Lazy<Program>;
  slimeAmount: Lazy<Program>;
  slimeFront: Lazy<Program>;
  repel: Lazy<Program>;
  slimeBrush: Lazy<Program>;
  slimeBrushAmount: Lazy<Program>;
  slimeBrushFront: Lazy<Program>;
  flowing: (senseWalls: boolean, saturate: boolean, territory: boolean) => Lazy<Program>;
  thick: (senseWalls: boolean, saturate: boolean, flow: boolean) => Lazy<Program>;
  ruled: (...args: RuledKey) => Lazy<Program>;
  ruledPoints: (rules: readonly DoorRule[], flow: boolean, territory: boolean) => Lazy<Program>;
  ruledGrowth: (rules: readonly DoorRule[], flow: boolean, territory: boolean) => Lazy<RuledGrowth>;
  flowSupply: (rules: readonly DoorRule[], sinks: boolean, eight: boolean) => Lazy<Program>;
  territory: Lazy<TerritoryPrograms>;
  sinks: Lazy<SinkPrograms>;
  flowEight: (sinks: boolean) => Lazy<PlainFlow>;
  covered: Lazy<Program>;
  crowd: (covered: boolean) => Lazy<Program>;
  view: Lazy<Program>;
  box: (covered: boolean, view: boolean) => Lazy<Program>;
  poleShape: Lazy<Program>;
  /** Not of a step: started by the first frame of the style (gl/backend.ts), as the film of the slime. */
  light: Lazy<LightPrograms>;
}

/**
 * Compiles every program once; simulation shaders get the shared prelude (common.glsl). The programs that every start
 * runs are compiled here, all started before the first is checked, so that the driver can build them in parallel. The
 * others at their first use or by GlSim.prepare() (Later).
 */
export function compile(gl: GL): Programs {
  let scentStarted: ReturnType<typeof startProgram>[] | undefined;
  let scent: ScentPrograms | undefined;
  let slimedStarted: ReturnType<typeof startProgram>[] | undefined;
  let slimed: SlimePrograms | undefined;
  let frontedStarted: ReturnType<typeof startProgram>[] | undefined;
  let fronted: FrontPrograms | undefined;
  const viewedStarted: (ReturnType<typeof startProgram>[] | undefined)[] = [undefined, undefined, undefined];
  const viewed: ([Program, Program] | undefined)[] = [undefined, undefined, undefined];
  let trailDownStarted: ReturnType<typeof startProgram> | undefined;
  let trailDown: Program | undefined;
  let walled: Walled | undefined;
  const sim = simSource;
  const growthPass = (pass: number) => sim(`#define PASS ${String(pass)}\n${growthGlsl}${growthFrag}`);
  const orderPass = (pass: number) =>
    sim(`#define PASS ${String(pass)}\n#define ORDER_TILE ${String(ORDER_TILE)}\n${orderFrag}`);
  /** A pass of the view without (0) and with (1) the food, light and walls (viewPrograms()). */
  const view = (env: 0 | 1, frag: string) => plainSource(`#define ENV ${String(env)}\n` + viewGlsl + frag);
  const now = lazy<Record<string, Program>>(gl, () => ({
    agents: agentsSource(agentsFrag, false),
    init: initSource(initFrag, false),
    diffuse: diffuseSource(diffuseFrag, false),
    paint: sim(brushGlsl + paintFrag),
    shape: sim(brushGlsl + shapeFrag),
    counts: sim(countsFrag),
    fill: plainSource(fillFrag),
    keys: orderPass(0),
    level: orderPass(1),
    gather: orderPass(2),
    points: [V + common + toolsGlsl + pointsVert, V + common + pointsFrag],
    render0: view(0, renderFrag),
    render1: view(1, renderFrag),
    height0: view(0, heightFrag),
    height1: view(1, heightFrag),
    bloom: plainSource(bloomFrag),
    sample: plainSource(sampleFrag),
  }));
  const later: Later = {
    moved: lazyOne(gl, () => orderPass(3)),
    walled: lazyOne(gl, () => agentsSource(agentsFrag, true)),
    clearance: lazyOne(gl, () => sim(wallsFrag)),
    saturated: lazy<Saturated>(gl, () => ({
      agents: agentsSource(agentsFrag, false, true),
      walled: agentsSource(agentsFrag, true, true),
    })),
    capacity: lazyOne(gl, () => initSource(initFrag, true)),
    growth: lazy<Growth>(gl, () => ({
      rows: growthPass(0),
      windows: growthPass(1),
      test: growthPass(2),
      build: growthPass(3),
      birth: growthPass(4),
      points: [V + common + growthGlsl + growthVert, V + common + pointsFrag],
    })),
    growthFlowing: lazyOne(gl, () => sim(`#define PASS 2\n#define FLOW 1\n${growthGlsl}${growthFrag}`)),
    flow: lazy<FlowPrograms>(gl, () => ({
      blocks: sim('#define PASS 2\n' + flowFrag),
      lanes: sim('#define PASS 3\n' + flowFrag),
      sites: sim('#define PASS 4\n' + flowFrag),
      points: [V + common + '#define FLOW 1\n' + toolsGlsl + pointsVert, V + common + pointsFrag],
    })),
    flowPlain: lazy<PlainFlow>(gl, () => ({
      update: sim('#define PASS 0\n' + flowFrag),
      pressure: sim('#define PASS 1\n' + flowFrag),
    })),
    flowJoined: keyed((rules) => {
      const pass = (k: number) => `#define PASS ${String(k)}\n${JOINED_LINES}${defined(rules)}${flowFrag}`;
      const overBlocks = (k: number): Source => [V + common + blocksVert, V + common + pass(k)];
      return lazy<JoinedFlow>(gl, () => ({
        smelling: sim(pass(12)),
        update: sim(pass(0)),
        quarters: sim(pass(6)),
        blocks: sim(pass(7)),
        links: overBlocks(8),
        levels: sim(pass(9)),
        half: overBlocks(10),
        solve: overBlocks(11),
      }));
    }),
    tubes: keyed((joined: boolean) =>
      lazy<TubePrograms>(gl, () => ({
        roots: sim(`#define PASS 0\n${joined ? JOINED_LINES : ''}${TUBE_DEFINES}${tubesFrag}`),
        rows: sim(`#define PASS 3\n${TUBE_DEFINES}${tubesFrag}`),
        tiles: sim(`#define PASS 4\n${TUBE_DEFINES}${tubesFrag}`),
        picture: sim(`#define PASS 1\n${TUBE_DEFINES}${tubesFrag}`),
      })),
    ),
    tubeStream: lazyOne(gl, () => sim(`#define PASS 2\n${TUBE_DEFINES}${tubesFrag}`)),
    tubeStreamEight: lazyOne(gl, () => sim(`#define PASS 2\n#define EIGHT 1\n${TUBE_DEFINES}${tubesFrag}`)),
    tubeStreamJoined: lazyOne(gl, () => sim(`#define PASS 2\n${JOINED_LINES}${TUBE_DEFINES}${tubesFrag}`)),
    slime: lazyOne(gl, () => sim(`#define PASS 0\n${slimeFrag}`)),
    slimeAmount: lazyOne(gl, () => sim(`#define PASS 1\n${amountGlsl}${slimeFrag}`)),
    slimeFront: lazyOne(gl, () => sim(`#define PASS 2\n${amountGlsl}${slimeFrag}`)),
    repel: lazyOne(gl, () => sim(amountGlsl + repelFrag)),
    slimeBrush: lazyOne(gl, () => sim(`#define PASS 0\n${brushGlsl}${slimePaintFrag}`)),
    slimeBrushAmount: lazyOne(gl, () => sim(`#define PASS 1\n${brushGlsl}${amountGlsl}${slimePaintFrag}`)),
    slimeBrushFront: lazyOne(gl, () => sim(`#define PASS 2\n${brushGlsl}${amountGlsl}${slimePaintFrag}`)),
    flowing: keyed((senseWalls: boolean, saturate: boolean, withTerritory: boolean) =>
      lazyOne(gl, () => agentsSource(agentsFrag, senseWalls, saturate, true, withTerritory)),
    ),
    thick: keyed((senseWalls: boolean, saturate: boolean, withFlow: boolean) =>
      lazyOne(gl, () => agentsSource(agentsFrag, senseWalls, saturate, withFlow, false, true)),
    ),
    ruled: keyed((rules, senseWalls, saturate, withFlow, withTerritory, withThick) =>
      lazyOne(gl, () => agentsSource(agentsFrag, senseWalls, saturate, withFlow, withTerritory, withThick, rules)),
    ),
    ruledPoints: keyed((rules, withFlow, withTerritory) =>
      lazyOne(gl, () => {
        const lines = `${withFlow ? '#define FLOW 1\n' : ''}${withTerritory ? '#define TERRITORY 1\n' : ''}`;
        return [V + common + lines + defined(rules) + toolsGlsl + pointsVert, V + common + pointsFrag];
      }),
    ),
    ruledGrowth: keyed((rules, withFlow, withTerritory) => {
      const lines = `${withFlow ? '#define FLOW 1\n' : ''}${withTerritory ? '#define TERRITORY 1\n' : ''}`;
      const pass = (k: number) => sim(`#define PASS ${String(k)}\n${lines}${defined(rules)}${growthGlsl}${growthFrag}`);
      return lazy<RuledGrowth>(gl, () => (withTerritory ? { test: pass(2), rank: pass(5) } : { test: pass(2) }));
    }),
    flowSupply: keyed((rules, withSinks, eight) =>
      lazyOne(gl, () => {
        const lines = `${withSinks ? '#define TERRITORY 1\n' : ''}${eight ? '#define EIGHT 1\n' : ''}`;
        return sim(`#define PASS 0\n${lines}${defined(rules)}${flowFrag}`);
      }),
    ),
    territory: lazy<TerritoryPrograms>(gl, () => ({
      push: sim('#define PASS 0\n' + territoryFrag),
      disc: sim('#define PASS 1\n' + territoryFrag),
      owners: [V + common + ownersVert, V + common + '#define PASS 2\n' + territoryFrag],
      points: [V + common + '#define FLOW 1\n#define TERRITORY 1\n' + toolsGlsl + pointsVert, V + common + pointsFrag],
      test: sim(`#define PASS 2\n#define FLOW 1\n#define TERRITORY 1\n${growthGlsl}${growthFrag}`),
      rank: sim(`#define PASS 5\n#define FLOW 1\n#define TERRITORY 1\n${growthGlsl}${growthFrag}`),
      jones: sim(`#define PASS 6\n#define FLOW 1\n#define TERRITORY 1\n${growthGlsl}${growthFrag}`),
      birth: sim(`#define PASS 4\n#define FLOW 1\n#define TERRITORY 1\n${growthGlsl}${growthFrag}`),
      paid: [V + common + growthGlsl + paidVert, V + common + pointsFrag],
      share: [V + common + growthGlsl + '#define SHARE 1\n' + paidVert, V + common + pointsFrag],
    })),
    sinks: lazy<SinkPrograms>(gl, () => ({
      sinks: sim('#define PASS 0\n' + sinksFrag),
      first: sim('#define PASS 1\n' + sinksFrag),
      level: sim('#define PASS 2\n' + sinksFrag),
      state: sim('#define PASS 3\n' + sinksFrag),
      update: sim('#define PASS 0\n#define TERRITORY 1\n' + flowFrag),
      pressure: sim('#define PASS 1\n#define TERRITORY 1\n' + flowFrag),
      drift: sim('#define PASS 5\n#define TERRITORY 1\n' + flowFrag),
    })),
    flowEight: keyed((withSinks: boolean) => {
      const defines = `#define EIGHT 1\n${withSinks ? '#define TERRITORY 1\n' : ''}`;
      return lazy<PlainFlow>(gl, () => ({
        update: sim(`#define PASS 0\n${defines}${flowFrag}`),
        pressure: sim(`#define PASS 1\n${defines}${flowFrag}`),
      }));
    }),
    covered: lazyOne(gl, () => diffuseSource(diffuseFrag, true)),
    crowd: keyed((withCovered: boolean) =>
      lazyOne(gl, () => diffuseSource(diffuseFrag, withCovered, false, false, true)),
    ),
    view: lazyOne(gl, () => diffuseSource(diffuseFrag, false, true)),
    box: keyed((withCovered: boolean, forView: boolean) =>
      lazyOne(gl, () => diffuseSource(diffuseFrag, withCovered, forView, true)),
    ),
    poleShape: lazyOne(gl, () => sim('#define POLES 1\n' + brushGlsl + shapeFrag)),
    light: lazy<LightPrograms>(gl, () => {
      const pass = (k: number) => `#define PASS ${String(k)}\n`;
      const screen = (k: number) => plainSource(pass(k) + agentLightFrag);
      const drawn = (k: number): Source => [V + pass(k) + agentLightVert, V + pass(k) + agentLightFrag];
      return { remember: screen(0), crowd: drawn(1), blur: screen(3), ground: screen(4), pieces: drawn(2) };
    }),
  };
  // Every program of the start at once, then the checks.
  now.start();
  const p = now();
  const one = (name: string) => {
    const program = p[name];
    if (!program) throw new Error(`No program ${name}.`);
    return program;
  };
  return {
    later,
    agents: one('agents'),
    walled: () => (walled ??= { agents: later.walled(), walls: later.clearance() }),
    clearance: () => later.clearance(),
    saturated: () => later.saturated(),
    init: one('init'),
    capacity: () => later.capacity(),
    growth: () => later.growth(),
    growthFlowing: () => later.growthFlowing(),
    flow: () => later.flow(),
    flowPlain: () => later.flowPlain(),
    flowJoined: (rules) => later.flowJoined(rules)(),
    tubes: (joined) => later.tubes(joined)(),
    tubeStream: () => later.tubeStream(),
    slime: () => later.slime(),
    slimeAmount: () => later.slimeAmount(),
    slimeBrush: () => later.slimeBrush(),
    slimeBrushAmount: () => later.slimeBrushAmount(),
    slimeFront: () => later.slimeFront(),
    repel: () => later.repel(),
    slimeBrushFront: () => later.slimeBrushFront(),
    flowing: (senseWalls, saturate, withTerritory = false) => later.flowing(senseWalls, saturate, withTerritory)(),
    thick: (senseWalls, saturate, withFlow) => later.thick(senseWalls, saturate, withFlow)(),
    ruled: (...args) => later.ruled(...args)(),
    ruledPoints: (rules, flow, territory) => later.ruledPoints(rules, flow, territory)(),
    ruledGrowth: (rules, flow, territory) => later.ruledGrowth(rules, flow, territory)(),
    flowSupply: (rules, sinks, eight) => later.flowSupply(rules, sinks, eight)(),
    territory: () => later.territory(),
    sinks: () => later.sinks(),
    flowEight: (withSinks) => later.flowEight(withSinks)(),
    tubeStreamEight: () => later.tubeStreamEight(),
    tubeStreamJoined: () => later.tubeStreamJoined(),
    diffuse: one('diffuse'),
    covered: () => later.covered(),
    crowd: (withCovered) => later.crowd(withCovered)(),
    view: () => later.view(),
    box: (withCovered, forView) => later.box(withCovered, forView)(),
    paint: one('paint'),
    shape: one('shape'),
    poleShape: () => later.poleShape(),
    counts: one('counts'),
    fill: one('fill'),
    order: { keys: one('keys'), level: one('level'), gather: one('gather') },
    moved: () => later.moved(),
    points: one('points'),
    render: [one('render0'), one('render1')],
    scent: () => {
      // A lost context builds nothing: the frames draw without the view, and the app reports the loss.
      if (scent || gl.isContextLost()) return scent;
      const vertex = V + 'precision highp float;\n' + fullscreen;
      scentStarted ??= [
        startProgram(gl, vertex, V + '#define ENV 0\n' + viewGlsl + scentDownFrag),
        startProgram(gl, vertex, V + '#define ENV 0\n#define SUM_ONLY 1\n' + viewGlsl + scentDownFrag),
      ];
      if (!scentStarted.every((p) => p.done())) return undefined;
      for (const p of scentStarted) p.check();
      const [down, sum] = scentStarted.map((p) => wrap(gl, p.program));
      if (!down || !sum) return undefined;
      return (scent = { down, sum });
    },
    slimed: () => {
      // A lost context builds nothing: the frames draw without the film, and the app reports the loss.
      if (slimed || gl.isContextLost()) return slimed;
      const vertex = V + 'precision highp float;\n' + fullscreen;
      slimedStarted ??= [
        startProgram(gl, vertex, V + '#define SLIME 1\n#define ENV 0\n' + viewGlsl + renderFrag),
        startProgram(gl, vertex, V + '#define SLIME 1\n#define ENV 1\n' + viewGlsl + renderFrag),
        startProgram(gl, vertex, V + '#define ENV 0\n' + viewGlsl + slimeFilmFrag),
        startProgram(gl, vertex, V + '#define ENV 1\n' + viewGlsl + slimeFilmFrag),
        startProgram(gl, vertex, V + '#define ENV 0\n' + viewGlsl + slimeDownFrag),
      ];
      if (!slimedStarted.every((p) => p.done())) return undefined;
      for (const p of slimedStarted) p.check();
      const [off, on, bare, walled, down] = slimedStarted.map((p) => wrap(gl, p.program));
      if (!off || !on || !bare || !walled || !down) return undefined;
      return (slimed = { render: [off, on], film: [bare, walled], down });
    },
    fronted: () => {
      // A lost context builds nothing: the frames draw without the skirt, and the app reports the loss.
      if (fronted || gl.isContextLost()) return fronted;
      const vertex = V + 'precision highp float;\n' + fullscreen;
      const parts = '#define SLIME 1\n#define FRONT 1\n';
      frontedStarted ??= [
        startProgram(gl, vertex, V + parts + '#define ENV 0\n' + viewGlsl + renderFrag),
        startProgram(gl, vertex, V + parts + '#define ENV 1\n' + viewGlsl + renderFrag),
        startProgram(gl, vertex, V + '#define ENV 0\n' + viewGlsl + frontMapFrag),
      ];
      if (!frontedStarted.every((p) => p.done())) return undefined;
      for (const p of frontedStarted) p.check();
      const [off, on, map] = frontedStarted.map((p) => wrap(gl, p.program));
      if (!off || !on || !map) return undefined;
      return (fronted = { render: [off, on], map });
    },
    viewed: (below) => {
      if (viewed[below] || gl.isContextLost()) return viewed[below];
      const vertex = V + 'precision highp float;\n' + fullscreen;
      const parts =
        '#define SCENT 1\n' + (below > 0 ? '#define SLIME 1\n' : '') + (below > 1 ? '#define FRONT 1\n' : '');
      const started = (viewedStarted[below] ??= [
        startProgram(gl, vertex, V + parts + '#define ENV 0\n' + viewGlsl + renderFrag),
        startProgram(gl, vertex, V + parts + '#define ENV 1\n' + viewGlsl + renderFrag),
      ]);
      if (!started.every((p) => p.done())) return undefined;
      for (const p of started) p.check();
      const [off, on] = started.map((p) => wrap(gl, p.program));
      if (!off || !on) return undefined;
      return (viewed[below] = [off, on]);
    },
    trailDown: () => {
      // A lost context builds nothing: the frames draw nothing zoomed out, and the app reports the loss.
      if (trailDown || gl.isContextLost()) return trailDown;
      const [vertex, fragment] = plainSource('#define ENV 0\n' + viewGlsl + trailDownFrag);
      trailDownStarted ??= startProgram(gl, vertex, fragment);
      if (!trailDownStarted.done()) return undefined;
      trailDownStarted.check();
      return (trailDown = wrap(gl, trailDownStarted.program));
    },
    height: [one('height0'), one('height1')],
    bloom: one('bloom'),
    sample: one('sample'),
  };
}
