import { BOUNDARIES, crowdOn, thickOn, type Boundary, type Settings } from '../model/params';
import { AgentTrace, type TraceScene } from './agent-light';
import { countOn, laneOf, type Disc } from './agents-on';
import { traceOn } from './exposure-trace';
import { at } from './at';
import { outlineBox, ownHeldEverywhere, paintBox, paintSegments, type Rect } from './brush';
import { FLOW, FLOW_BYTES, FLOW_ITERATIONS, FLOW_SITES, flowEight, flowOn, flowStrains, packFlow } from './flow';
import { FLUX_WORDS, packedCells, unpackedCells } from './flux';
import { JOINED, joinedOn } from './joined';
import {
  CLEAR_TILE,
  growthOn,
  growthTests,
  packParams,
  paintedWall,
  PARAMS_BYTES,
  pyramidLevels,
  startRounds,
  trailSaturation,
  type AgentTool,
  type PaintedWall,
} from './pack';
import { readBuffer, readPixels, readTexture } from './readback';
import { NO_SITES, SITE_BLOCK, type FlowSites } from './sites';
import { agentRules, type AgentRule } from './agent-rules';
import { repelsOn } from './repel';
import { slimeModel, slimeSteps } from './slime';
import agentsWgsl from './shaders/agents.wgsl?raw';
import brushWgsl from './shaders/brush.wgsl?raw';
import common from './shaders/common.wgsl?raw';
import diffuseWgsl from './shaders/diffuse.wgsl?raw';
import flowWgsl from './shaders/flow.wgsl?raw';
import fluxWgsl from './shaders/flux.wgsl?raw';
import growthWgsl from './shaders/growth.wgsl?raw';
import initWgsl from './shaders/init.wgsl?raw';
import paintWgsl from './shaders/paint.wgsl?raw';
import repelWgsl from './shaders/repel.wgsl?raw';
import amountWgsl from './shaders/amount.wgsl?raw';
import slimePaintWgsl from './shaders/slime-paint.wgsl?raw';
import slimeWgsl from './shaders/slime.wgsl?raw';
import sortWgsl from './shaders/sort.wgsl?raw';
import sinksWgsl from './shaders/sinks.wgsl?raw';
import territoryWgsl from './shaders/territory.wgsl?raw';
import tubesWgsl from './shaders/tubes.wgsl?raw';
import { variant } from './shaders/variant';
import wallsWgsl from './shaders/walls.wgsl?raw';
import { diffusePlanOf, viewTrailOn, type Diffuse } from './sizing';
import { PAID_COUNT_LANES, PAID_COUNTS_BYTE, PAID_COUNTS_BYTES, PAID_KEYS_BYTE } from './paid';
import { SINK_STATE_LANES, SINK_SUM_WORDS } from './sinks';
import { doorRules, lightShutsOn, supplyRules, type DoorRule } from './supply';
import { packTerritory, territoryOn } from './territory';
import { grainsShown, STREAM, TUBE_TILE, TUBE_WINDOW, TUBES, tubesShown } from './tubes';
import {
  changesSlime,
  EnvKind,
  isPole,
  paintsEnv,
  polesOutlined,
  releases,
  SHAPE_RANGE,
  type AgentState,
  type Sim,
  type Stroke,
} from './types';

const AGENT_BYTES = 16;
const GROUP = 256;
const TILE = 16;
/** Brush segments per submission (paint()): 4096 slots of 256 bytes. */
const BRUSH_CHUNK = 4096;
/**
 * One brush slot as brush.wgsl `Brush` reads it: the segment, its paint box, its outline box and the boundary of the
 * simulation.
 */
const BRUSH_BYTES = 56;
/** The narrowest eraser with a workgroup of 16 × 16 cells more than 4.05 cells inside it (paint.wgsl eraserCore). */
const CORE_RADIUS = 10.61 + SHAPE_RANGE + 0.05;
/** Steps between two spatial sorts of the agents. Measured: their locality halves about 150 steps after a sort. */
const SORT_INTERVAL = 32;
/** Cells per side of a sort tile (sort.wgsl SHIFT). */
const SORT_TILE = 8;
/** Cells per side of a workgroup of the flow passes (flow.wgsl). */
const FLOW_GROUP = 8;
/** Cells per side of a workgroup of the pass of the stamps (slime.wgsl) and of the repellent of slime (repel.wgsl). */
const SLIME_GROUP = 8;

type Pair<T> = [T, T];
type Bit = 0 | 1;
const flip = (b: Bit): Bit => (b === 0 ? 1 : 0);

/** The buffers of growth and shrinkage (growth.wgsl), allocated while growth is on. */
interface GrowthBuffers {
  rows: GPUBuffer;
  windows: GPUBuffer;
  claims: GPUBuffer;
  births: GPUBuffer;
  cellSums: GPUBuffer;
  dead: GPUBuffer;
  deadSums: GPUBuffer;
  /** One uniform per pyramid level that a build pass writes (growth.wgsl `level`). */
  levels: GPUBuffer[];
}
/**
 * The state of the flow in the tubes (flow.wgsl, ADR 0029), allocated while the flow is on: the memory of each cell
 * (flow memory, tube body, conductivity, roles) in two textures that the update pass writes in turn, the pressure of
 * the four lanes in three textures (the one in work, the one before as momentum, the one that an iteration writes), and
 * the uniform block of the passes. Every strain has a flow of its own (ADR 0031): each texture has a layer per strain,
 * and each strain has its uniform block. With the joined rules `solver` holds the pressure, and the three textures of it
 * do not exist (ADR 0143).
 */
interface FlowState {
  /** Whether the state is the one of the joined rules (joined.ts joinedOn()). */
  joined: boolean;
  /** The strains of the settings that the state was made for: the layers of every texture. */
  strains: number;
  memory: Pair<GPUTexture>;
  /** Every layer of each memory texture, for the agent passes and growth: an agent reads the layer of its strain. */
  memoryArrays: Pair<GPUTextureView>;
  /** Per strain: its layer of each memory texture, for the passes of the flow. */
  memoryViews: Pair<GPUTextureView>[];
  pressure: GPUTexture[];
  /** Every layer of each pressure texture, for the stream of the picture of the tubes (tubes.wgsl). */
  pressureArrays: GPUTextureView[];
  /** Per strain: its layer of each pressure texture. */
  pressureViews: GPUTextureView[][];
  /** Per strain: the uniform block of its passes (flow.ts packFlow()). */
  uniforms: GPUBuffer[];
  /**
   * The lists that `sites` writes: one per strain, and with the joined rules one of the sources of the smell (flow.wgsl sourceOf()).
   * With the joined rules `ports` holds one more, of the foods that smell (flow.wgsl `smelling`).
   */
  lists: number;
  /** Per list and site (FLOW_SITES per list): the port of this step and of the step before (flow.wgsl `ports`). */
  ports: GPUBuffer;
  /** The cells of the sites (flow.wgsl `siteCells`), made again when the list outgrows it (foodSites()). */
  cells: GPUBuffer;
  /** Per list and block of `cells`: the first entry that covers its site (flow.wgsl `blockHits`), with `cells`. */
  hits: GPUBuffer;
  /** Whether `cells` holds the cells of the sites of now. */
  cellsCurrent: boolean;
  solver?: SolverState;
}
/** The layer of a strain in a texture with a layer per strain. */
const layer = (t: GPUTexture, strain: number) =>
  t.createView({ dimension: '2d', baseArrayLayer: strain, arrayLayerCount: 1 });

/**
 * The state of the solver of the joined rules (flow.wgsl `//#if JOINED`, ADR 0143), JOINED_FLOW_BYTES_PER_CELL of
 * sizing.ts with the memory. Per strain two copies of the pressure and of the flux of every edge, and the roots of the
 * conductances. The first copy holds the state between two steps. Once for all strains: the marks and the lists of the
 * blocks at work. And two textures of the smell of new food and its signal, 2 values per cell and a layer per strain, that the
 * update writes in turn, as the memory.
 */
interface SolverState {
  smell: Pair<GPUTexture>;
  /** Per strain: its layer of each texture of the smell. */
  smellViews: Pair<GPUTextureView>[];
  pressure: Pair<GPUBuffer>[];
  flux: Pair<GPUBuffer>[];
  roots: GPUBuffer[];
  marks: GPUBuffer;
  order: GPUBuffer;
}
const solverBuffers = (s: SolverState) => [...s.pressure.flat(), ...s.flux.flat(), ...s.roots, s.marks, s.order];
/**
 * The territory of each strain and the owners (ADR 0068; territory.wgsl), while the rules of stage 4 run: two
 * textures of one byte per cell, 4 cells per texel, that the push writes in turn, and the owners, 4 cells to a word.
 */
interface TerritoryState {
  textures: Pair<GPUTexture>;
  views: Pair<GPUTextureView>;
  owners: GPUBuffer;
  /** The uniform of `addDisc`: the centre, the radius and the strain of a disc. */
  disc: GPUBuffer;
}
/**
 * The sinks of each strain (ADR 0069; sinks.wgsl), while the rules of stage 4 run: the sink rate of every cell and
 * strain, which the pass `sinks` updates in place; the sums of each strain, 4 words that its atomics add up in a step;
 * and the state of each strain, 2 vec4 that the pass `state` writes in place.
 */
interface SinkState {
  /** The strains of the settings that the state was made for. */
  strains: number;
  rates: GPUBuffer;
  sums: GPUBuffer;
  /**
   * The state of each strain, then the counts F and K of the paid births of each strain, then the key of every agent
   * (paid.ts PAID_COUNTS_BYTE and PAID_KEYS_BYTE; ADR 0067, decision 7).
   */
  state: GPUBuffer;
  /**
   * What the sink of each cell takes over the conductivity of the cell (flow.wgsl `takes`, ADR 0075), a layer per
   * strain that the pass writes at the start of a step, for the sensors of its agent passes.
   */
  takes: GPUTexture;
  /** Per strain: its layer of `takes`, for the pass. */
  takeViews: GPUTextureView[];
  /** Every layer of `takes`, for the agent passes: an agent reads the layer of its strain. */
  takeArray: GPUTextureView;
}
/**
 * The textures of the picture of the tubes (tubes.wgsl, ADR 0034), allocated while the settings show it: per cell and
 * strain the factor of the radius of its tube, and the trail that the view draws.
 */
interface TubeState {
  roots: GPUTexture;
  rootsView: GPUTextureView;
  picture: GPUTexture;
  pictureView: GPUTextureView;
}
/**
 * The texture of the stream of the plasm (tubes.wgsl `stream`), allocated while the view draws the grains (tubes.ts
 * grainsShown(), ADR 0095), with the picture of the tubes or without it.
 */
interface StreamState {
  stream: GPUTexture;
  streamView: GPUTextureView;
}
/** A trail and a scent texture with their views: the view's pairs (viewTextures). */
interface ViewPair {
  trail: GPUTexture;
  trailView: GPUTextureView;
  scent: GPUTexture;
  scentView: GPUTextureView;
}

/** All simulation state on the GPU for one grid size and agent count (WebGPU). */
export class Simulation implements Sim {
  step = 0;
  /** True from destroy() on: the textures and the buffers are gone, and nothing may ask for them. */
  destroyed = false;
  /**
   * Counts the changes of the trail, the scent and the shape outside steps (reset, strokes, clearing, writes, a new
   * hold of the shape); `step` counts the steps. Together they tell when a picture or a map made from them is old: the
   * frame on screen (Engine.frame), the scent view's coarse map and the trail's coarse map (render.ts).
   */
  revision = 0;
  private parity: Bit = 0;
  private occParity: Bit = 0;
  private settings: Settings;
  private readonly paramData = new ArrayBuffer(PARAMS_BYTES);
  private readonly params: GPUBuffer;
  /** The parameters once per boundary, for brush strokes (paint()): a stroke picks its boundary by offset. */
  private readonly paintParams: GPUBuffer;
  /** Brush segments, one per uniform offset step (paint()). */
  private readonly brushes: GPUBuffer;
  private readonly offsetStep: number;
  /** Two agent buffers: the sort writes into the other one (ping-pong, no copy back). */
  private readonly agentBuffers: Pair<GPUBuffer>;
  /** Which agent buffer is current. Every bind group that holds one has it in its cache key. */
  private agentParity: Bit = 0;
  /** Agents per sort tile, then offsets and cursors (sort.wgsl). */
  private readonly tiles: GPUBuffer;
  /** The new agent for writeAgent() (agents.wgsl `replace`). */
  private readonly replacement: GPUBuffer;
  /** Sort the agents by position every this many steps; 0 never (measurements and tests). */
  sortInterval = SORT_INTERVAL;
  /** The step whose sort has run already, ahead of it (sortNow()); −1: none. */
  private sortedFor = -1;
  readonly trail: Pair<GPUTexture>;
  readonly scent: Pair<GPUTexture>;
  private readonly trailViews: Pair<GPUTextureView>;
  private readonly scentViews: Pair<GPUTextureView>;
  /** The view's third trail and scent, for the view of a step that moves first with two diffusion passes or more. */
  private viewThird?: ViewPair | undefined;
  /** The textures that hold the view's map (viewTextures), and whether a change of the state since made it stale. */
  private viewOut?: { trail: GPUTexture; scent: GPUTexture } | undefined;
  private viewStale = true;
  /** The picture of the tubes (pictureTexture), and whether a change of the state since made it stale. */
  private tubes?: TubeState | undefined;
  private tubesStale = true;
  /** The stream of the grains (streamTexture), and whether a change of the state since made it stale. */
  private stream?: StreamState | undefined;
  private streamStale = true;
  /** The last places of the agents for the style Agents only, from the first frame that draws them (agentTrace()). */
  private trace?: AgentTrace | undefined;
  readonly counts: GPUBuffer;
  readonly env: GPUBuffer;
  /** Outline distances, light and the walls' shadow, for the renderer only (paint.wgsl `outline`). */
  private readonly shapeBuffer: GPUBuffer;
  /**
   * False until something other than the eraser is painted after the last clear; the renderer then skips the
   * environment.
   */
  hasEnvironment = false;
  /** An electrode was painted, or bytes written held one, since the last clear (ADR 0047). */
  hasElectrodes = false;
  /**
   * The outline distances of the electrodes, for the renderer only (paint.wgsl `outline` with POLES, ADR 0058): per
   * cell the distance to the outline of the cathodes and to the outline of the anodes, as `shape` holds those of walls
   * and food, 4 B each. Held while `hasElectrodes` says that a pole may lie in `env`: made at the first pole, and
   * freed by a clear. The fit of the grid counts it from the start (sizing.ts BYTES_PER_CELL), so a stroke never
   * changes the grid.
   */
  private poles?: GPUBuffer | undefined;
  /** The bind group of the outline pass on `poles`, in the layout of the paint pass. */
  private polesGroup?: GPUBindGroup | undefined;
  /**
   * The boundary under which every byte of `shape` and of `poles` is held to `env`. After a change of boundary, or
   * after strokes painted under another boundary (then undefined), syncShape() holds them again before their next use.
   */
  private shapeHeld: Boundary | undefined;
  readonly stats: GPUBuffer;
  private collision?: { occ: Pair<GPUBuffer>; claims: GPUBuffer };
  /** The buffers of growth and shrinkage, while growth is on (ADR 0025). */
  private growth?: GrowthBuffers | undefined;
  /** The state of the flow in the tubes, while it is on (ADR 0029). */
  private flow?: FlowState | undefined;
  /** The territory and the owners, while the rules of stage 4 run (ADR 0068); `territoryT` names the current copy. */
  private territory?: TerritoryState | undefined;
  private territoryT: Bit = 0;
  /** The sinks of each strain, while the rules of stage 4 run (ADR 0069). */
  private sinks?: SinkState | undefined;
  /** Which memory texture is current, and which pressure texture holds the pressure in work. */
  private flowM: Bit = 0;
  private flowP = 0;
  /** The food sites that give and take the flux, with their cells (foodSites()). */
  private sites: FlowSites = NO_SITES;
  private readonly flowData = new ArrayBuffer(FLOW_BYTES);
  /**
   * The slime field (slime.wgsl, ADR 0055): the stamp of every cell, 4 B each (slime.ts). Held while the model of the
   * settings has slime, with a life time above 0 or with 0 (slimeModel()); the fit of the grid counts it then
   * (sizing.ts slimeBytesPerCell()).
   */
  private slime?: GPUBuffer | undefined;
  /**
   * The amount of slime of every cell (ADR 0057; amount.wgsl), 4 B each: made and freed with the stamps (ensureSlime(),
   * dropSlime()), and counted with them. Only the picture reads it.
   */
  private amount?: GPUBuffer | undefined;
  /**
   * The front field (ADR 0060; slime.wgsl `front`), 4 B per cell: the step, plus 1, at which the growth front reached
   * the cell. It has a meaning only while the cell has slime. Made and freed with the stamps, and counted with them.
   */
  private front?: GPUBuffer | undefined;
  /**
   * A cell of the slime field may hold a stamp: the pass of the stamps ran, or the Slime tool painted, since the field
   * was last empty (a new field, a reset, a clear of the environment). Only then does an erase or a wall clear stamps
   * (brushSlime()): a scene that paints its walls before its first step runs no pass for them.
   */
  private stamped = false;
  /**
   * The repellent of slime (repel.wgsl, ADR 0134), 4 B per cell in two textures that the pass writes in turn; `now` is the
   * current one. Held only while slime repels (repelsOn()), and the fit of the grid counts it then.
   */
  private repel?: { textures: Pair<GPUTexture>; views: Pair<GPUTextureView>; now: Bit } | undefined;
  private paintGroup?: GPUBindGroup;
  /**
   * A wall was painted since the last clear: moves and sensors then check every cell they cross (agents.wgsl
   * clearPath, ADR 0020).
   */
  private walls = false;
  /**
   * The walls changed since the clearance was last measured (encodeClearance()). The next step measures it first: the
   * paint itself builds no pass for walls, and their passes come with prepare() (ADR 0105).
   */
  private clearanceDue = false;
  /**
   * The wall that was painted since the agents were last placed on open cells (reset()) or the environment was cleared.
   * Bytes or an agent that a test writes count as one. Only then may an alive agent stand on a wall cell, and the agent
   * pass reads the wall byte of each agent's cell (agents.wgsl underWall, ADR 0038, decision 8). Its age and its radius say
   * how far an agent under it looks for its colony (ADR 0131).
   */
  private painted: PaintedWall | undefined;
  /**
   * A food or a light may lie in `env`: a stroke painted one, or bytes written held one, since the last clear.
   */
  private sources = false;
  /**
   * The scent textures hold only zeros, and no step can change that: a reset cleared them while `env` held no food
   * and no light. The agent and diffusion passes then read the scent from a texture of one texel, `noScent`
   * (ADR 0028): 3 of an agent's 6 sensor reads and the scent of every cell came from a texture of zeros as large as the
   * grid. The passes and their arithmetic stay as they are, and they still write the scent of every cell: zeros, as
   * before. The passes read the texel of a cell, which lies outside a texture of one texel for every cell but (0, 0).
   * For such a read of a texture that is no depth texture, WGSL (`textureLoad`) gives the data of some texel inside
   * it, or (0, 0, 0, 0) or (0, 0, 0, 1). The scent is `rg32float`, and both readers take only `.xy`
   * (agents.wgsl `sense()`, diffuse.wgsl `diffuse`): the one texel holds 0 there, and so does each of the two vectors,
   * so every result that WGSL allows is 0. A reader of `.w` could get 1.
   */
  scentless = false;
  /** One texel of zeros: the scent while `scentless`. */
  private readonly noScent: GPUTexture;
  private readonly noScentView: GPUTextureView;
  /** Per clearance tile: whether it holds a wall cell, and how far the nearest wall lies at least (walls.wgsl). */
  private readonly walled: GPUBuffer;
  private readonly clearance: GPUBuffer;
  private readonly clearTiles: [number, number];
  private readonly groups: [number, number];
  private readonly bindCache = new Map<string, GPUBindGroup>();

  private constructor(
    readonly device: GPUDevice,
    private readonly kernels: Kernels,
    settings: Settings,
    readonly width: number,
    readonly height: number,
    readonly agents: number,
    /** Agents alive at the start: fewer than `agents` when the capacity holds more (ADR 0025). */
    readonly start: number,
  ) {
    this.settings = settings;
    this.shapeHeld = settings.boundary;
    const { STORAGE, COPY_SRC, COPY_DST, UNIFORM } = GPUBufferUsage;
    const cells = width * height;
    const buffer = (size: number, usage: number) => device.createBuffer({ size, usage });
    this.params = buffer(PARAMS_BYTES, UNIFORM | COPY_DST);
    this.offsetStep = device.limits.minUniformBufferOffsetAlignment;
    this.paintParams = buffer(BOUNDARIES.length * this.paramsStep, UNIFORM | COPY_DST);
    this.brushes = buffer(BRUSH_CHUNK * this.offsetStep, UNIFORM | COPY_DST);
    this.agentBuffers = [
      buffer(agents * AGENT_BYTES, STORAGE | COPY_SRC | COPY_DST),
      buffer(agents * AGENT_BYTES, STORAGE | COPY_SRC | COPY_DST),
    ];
    const tiles = Math.ceil(width / SORT_TILE) * Math.ceil(height / SORT_TILE);
    this.tiles = buffer(tiles * 4, STORAGE | COPY_DST);
    this.replacement = buffer(AGENT_BYTES, UNIFORM | COPY_DST);
    this.counts = buffer(cells * 16, STORAGE | COPY_SRC | COPY_DST);
    this.env = buffer(cells * 4, STORAGE | COPY_SRC | COPY_DST);
    this.shapeBuffer = buffer(cells * 4, STORAGE | COPY_SRC | COPY_DST);
    this.stats = buffer(16, STORAGE | COPY_SRC | COPY_DST);
    this.clearTiles = [Math.ceil(width / CLEAR_TILE), Math.ceil(height / CLEAR_TILE)];
    this.walled = buffer(this.clearTiles[0] * this.clearTiles[1] * 4, STORAGE);
    this.clearance = buffer(this.clearTiles[0] * this.clearTiles[1] * 4, STORAGE);
    const texture = (format: GPUTextureFormat) =>
      device.createTexture({
        size: [width, height],
        format,
        usage:
          GPUTextureUsage.TEXTURE_BINDING |
          GPUTextureUsage.STORAGE_BINDING |
          GPUTextureUsage.RENDER_ATTACHMENT |
          GPUTextureUsage.COPY_SRC |
          GPUTextureUsage.COPY_DST,
      });
    this.trail = [texture('rgba32float'), texture('rgba32float')];
    this.scent = [texture('rg32float'), texture('rg32float')];
    this.trailViews = [this.trail[0].createView(), this.trail[1].createView()];
    this.scentViews = [this.scent[0].createView(), this.scent[1].createView()];
    // A new texture holds zeros.
    this.noScent = device.createTexture({ size: [1, 1], format: 'rg32float', usage: GPUTextureUsage.TEXTURE_BINDING });
    this.noScentView = this.noScent.createView();
    const n = Math.ceil(agents / GROUP);
    const x = Math.min(n, device.limits.maxComputeWorkgroupsPerDimension);
    this.groups = [x, Math.ceil(n / x)];
    // Now, inside the caller's out-of-memory scope, even while collisions are off: the budget counts them.
    this.ensureCollision();
    // So with the slime field, while the model has it, and with the territory and the sinks while the rules of stage 4
    // run.
    if (slimeModel(settings)) this.ensureSlime();
    if (repelsOn(settings)) this.ensureRepel();
    if (territoryOn(settings)) {
      this.ensureTerritory();
      this.ensureSinks();
    }
  }

  /**
   * `agentsSource`, `diffuseSource` and `initSource` replace shaders/agents.wgsl, shaders/diffuse.wgsl and
   * shaders/init.wgsl, for tests that compare the passes with another version of them. `start`: the agents alive at the
   * start (ADR 0025).
   */
  static async create(
    device: GPUDevice,
    settings: Settings,
    width: number,
    height: number,
    agents: number,
    agentsSource = agentsWgsl,
    diffuseSource = diffuseWgsl,
    start = agents,
    initSource = initWgsl,
  ) {
    const kernels = await Kernels.get(device, agentsSource, diffuseSource, initSource);
    const alive = Math.min(start, agents);
    // The passes of the start and of a stroke, in parallel: every new simulation places its agents, and nearly every
    // scene paints. The passes of the steps come with prepare() or at their first use (ADR 0105).
    const starts = [kernels.startSet(alive < agents), kernels.censusSet(), kernels.paintSet()];
    // With one agent per cell the start counts the agents per cell after it placed them (rebuildOccupancy()).
    if (settings.collisions) starts.push(kernels.occupySet());
    await kernels.prepare(starts);
    const sim = new Simulation(device, kernels, settings, width, height, agents, alive);
    sim.reset();
    return sim;
  }

  get current(): { trail: GPUTexture; scent: GPUTexture } {
    return { trail: this.trail[this.parity], scent: this.scent[this.parity] };
  }

  /**
   * The trail and scent that the view draws (ADR 0027): the map after the step's diffusion. Sensing first the textures
   * hold it, and the view draws them. Moving first they hold the map as the agents sense it, before its diffusion; the
   * step's diffusion passes without its sources and its cut (diffuse.wgsl VIEW) then write the map after the diffusion,
   * trail and scent, into the free textures of the pair and, from a second pass on, into a third pair. The simulation
   * reads neither: its next step writes the free textures anew. Made once for each state, at the first frame or
   * readback that draws it. The scent view's coarse map keys on the step and on `revision`, which update() counts.
   */
  get viewTextures(): { trail: GPUTexture; scent: GPUTexture } {
    if (this.settings.stepOrder === 'sense-first') return this.current;
    if (this.viewStale || !this.viewOut) this.encodeView();
    return this.viewOut ?? this.current;
  }

  /** The trail of viewTextures. */
  get viewTexture(): GPUTexture {
    return this.viewTextures.trail;
  }

  /** The passes of viewTextures: the step's diffusion plan, the input the map as the agents sense it. */
  private encodeView() {
    this.writeParams();
    const p = this.parity;
    const free = flip(p);
    const occ = this.ensureCollision().occ[this.occParity];
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    const pair = (b: Bit): ViewPair => ({
      trail: this.trail[b],
      trailView: this.trailViews[b],
      scent: this.scent[b],
      scentView: this.scentViews[b],
    });
    let input = pair(p);
    diffusePlanOf(this.settings).forEach((v, i) => {
      // Even dispatches write the free pair, odd ones the third, so no dispatch reads what it writes.
      const out = i % 2 === 1 ? this.ensureViewThird() : pair(free);
      const pipeline = this.kernels.view(v);
      const key = `view${+v.first}${+v.last}${+v.blur}${i % 2}${p}${this.occParity}${+this.scentless}`;
      let group = this.bindCache.get(key);
      if (!group) {
        const resources = [
          this.params,
          input.trailView,
          this.scentless ? this.noScentView : input.scentView,
          out.trailView,
          out.scentView,
          this.env,
          this.counts,
          occ,
        ];
        group = this.device.createBindGroup({
          layout: this.kernels.diffuseLayout,
          entries: resources.map((r, binding) => entry(binding, r)),
        });
        this.bindCache.set(key, group);
      }
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(Math.ceil(this.width / TILE), Math.ceil(this.height / TILE));
      input = out;
    });
    pass.end();
    this.device.queue.submit([enc.finish()]);
    this.viewOut = { trail: input.trail, scent: input.scent };
    this.viewStale = false;
  }

  /** The view's third trail and scent, made at their first use (sizing.ts VIEW_BYTES_PER_CELL counts them). */
  private ensureViewThird(): ViewPair {
    if (!this.viewThird) {
      const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC;
      const size = [this.width, this.height];
      const trail = this.device.createTexture({ size, format: 'rgba32float', usage });
      const scent = this.device.createTexture({ size, format: 'rg32float', usage });
      this.viewThird = { trail, trailView: trail.createView(), scent, scentView: scent.createView() };
    }
    return this.viewThird;
  }

  /** A change of the state: the view's map, the picture of the tubes and the stream are made anew at their next use. */
  private changed() {
    this.viewStale = true;
    this.tubesStale = true;
    this.streamStale = true;
  }

  /**
   * The trail that the picture draws. Without the picture of the tubes that is the view's trail (viewTexture). While
   * the settings show the tubes (tubes.ts tubesShown()) and the flow holds a state, it is the trail with every tube as
   * wide and as bright as its flow memory says (tubes.wgsl, ADR 0034). Made once for each state, at the first frame or
   * readback that draws it. Display only: no pass of the simulation reads it.
   */
  get pictureTexture(): GPUTexture {
    if (!tubesShown(this.settings) || !this.flow) return this.viewTexture;
    if (this.tubesStale || !this.tubes) return this.encodeTubes(this.flow).picture;
    return this.tubes.picture;
  }

  /**
   * The factors of the radius of the tubes of the picture (tubes.wgsl `roots`), for the veins of the view (ADR 0099):
   * set after pictureTexture while it is the picture of the tubes, else undefined. Display only.
   */
  get veinTexture(): GPUTexture | undefined {
    if (!tubesShown(this.settings) || !this.flow || this.tubesStale) return undefined;
    return this.tubes?.roots;
  }

  /**
   * The stream of the plasm of the state that the view draws (tubes.ts, point 6): per cell the direction of the flow
   * times its speed, for the grains. Made once for each state while the view draws the grains (tubes.ts grainsShown()),
   * with the picture of the tubes or without it (ADR 0095). Undefined while the view draws no grains.
   */
  get streamTexture(): GPUTexture | undefined {
    if (!grainsShown(this.settings) || !this.flow) return undefined;
    if (this.streamStale || !this.stream) return this.encodeStream(this.flow).stream;
    return this.stream.stream;
  }

  /** The passes of pictureTexture: the factor of the radius of every tube, and the picture. */
  private encodeTubes(flow: FlowState): TubeState {
    this.syncShape();
    // Before the parameters of these passes: moving first the view's passes write theirs (encodeView()).
    const trail = this.viewTexture;
    this.writeParams();
    const tubes = this.ensureTubes();
    // The trail of the view: one of the pair, or the view's third.
    const from = trail === this.trail[0] ? 0 : trail === this.trail[1] ? 1 : 2;
    const trailView = from === 2 ? this.ensureViewThird().trailView : this.trailViews[from];
    const joined = flow.solver !== undefined;
    const k = this.kernels.tubes(joined);
    const groups = [Math.ceil(this.width / TUBE_TILE), Math.ceil(this.height / TUBE_TILE)] as const;
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(k.roots);
    pass.setBindGroup(
      0,
      this.bind(`tubeRoots${this.flowM}${joined ? '-joined' : ''}`, k.roots, [
        this.params,
        null,
        this.shapeBuffer,
        flow.memoryArrays[this.flowM],
        tubes.rootsView,
      ]),
    );
    pass.dispatchWorkgroups(...groups);
    pass.setPipeline(k.picture);
    pass.setBindGroup(
      0,
      this.bind(`tubePicture${from}${joined ? '-joined' : ''}`, k.picture, [
        this.params,
        trailView,
        this.shapeBuffer,
        null,
        null,
        tubes.rootsView,
        tubes.pictureView,
      ]),
    );
    pass.dispatchWorkgroups(...groups);
    pass.end();
    this.device.queue.submit([enc.finish()]);
    this.tubesStale = false;
    return tubes;
  }

  /** The pass of streamTexture. It reads the flow, and not the picture of the tubes. */
  private encodeStream(flow: FlowState): StreamState {
    this.syncShape();
    this.writeParams();
    const stream = this.ensureStream();
    // Over 8 neighbours the stream follows the 8 edges of the flow, and it reads the wall bytes (ADR 0086). With the joined
    // rules it reads the flux of the solver in place of the pressure (ADR 0143): a buffer per strain, and the one of the
    // first strain for a strain that is not there.
    const { solver } = flow;
    const eight = solver !== undefined || flowEight(this.settings);
    const pipeline = this.kernels.tubeStream(eight, solver !== undefined);
    const flux = solver ? [0, 1, 2, 3].map((s) => (solver.flux[s] ?? at(solver.flux, 0))[0]) : [];
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(
      0,
      this.bind(`tubeStream${this.flowM}${String(this.flowP)}${solver ? '-joined' : eight ? '-e8' : ''}`, pipeline, [
        this.params,
        null,
        eight ? this.shapeBuffer : null,
        flow.memoryArrays[this.flowM],
        null,
        null,
        null,
        solver ? null : at(flow.pressureArrays, this.flowP),
        stream.streamView,
        ...flux,
      ]),
    );
    pass.dispatchWorkgroups(Math.ceil(this.width / TUBE_TILE), Math.ceil(this.height / TUBE_TILE));
    pass.end();
    this.device.queue.submit([enc.finish()]);
    this.streamStale = false;
    return stream;
  }

  /** The textures of the picture of the tubes, made at their first use (sizing.ts TUBES_BYTES_PER_CELL counts them). */
  private ensureTubes(): TubeState {
    if (!this.tubes) {
      const [roots, picture] = [this.cellTexture(), this.cellTexture()];
      this.tubes = { roots, rootsView: roots.createView(), picture, pictureView: picture.createView() };
    }
    return this.tubes;
  }

  /** The texture of the stream, made at its first use (sizing.ts TUBES_BYTES_PER_CELL counts it with the picture). */
  private ensureStream(): StreamState {
    if (!this.stream) {
      const stream = this.cellTexture();
      this.stream = { stream, streamView: stream.createView() };
    }
    return this.stream;
  }

  /** A texture of 4 floats per cell, for the picture of the tubes and for the stream. */
  private cellTexture(): GPUTexture {
    const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC;
    return this.device.createTexture({ size: [this.width, this.height], format: 'rgba32float', usage });
  }

  /** Frees the textures of the picture of the tubes, and every bind group of the passes of the picture and the stream. */
  private dropTubes() {
    this.tubes?.roots.destroy();
    this.tubes?.picture.destroy();
    this.tubes = undefined;
    this.forgetTubes();
  }

  /** Frees the texture of the stream, and every bind group of the passes of the picture and the stream. */
  private dropStream() {
    this.stream?.stream.destroy();
    this.stream = undefined;
    this.forgetTubes();
  }

  /**
   * Drops the bind groups of the passes of the picture and of the stream: they hold the memory of the flow, the trail
   * of the view and the textures of both. Both are made anew at their next use.
   */
  private forgetTubes() {
    for (const key of [...this.bindCache.keys()]) if (key.startsWith('tube')) this.bindCache.delete(key);
    this.tubesStale = true;
    this.streamStale = true;
  }

  /** For tests: the trail that the picture draws (pictureTexture), 4 lanes per cell. */
  readPicture(): Promise<Float32Array> {
    return readTexture(this.device, this.pictureTexture, 4);
  }

  /** For tests: the stream of the plasm, 4 values per cell (x, y, 0, 0); empty while the view draws no grains. */
  async readStream(): Promise<Float32Array> {
    const stream = this.streamTexture;
    return stream ? readTexture(this.device, stream, 4) : new Float32Array(0);
  }

  /** For tests: the factor of the radius of the tube of every cell and strain, 4 values per cell; empty without it. */
  async readTubeRoots(): Promise<Float32Array> {
    if (!tubesShown(this.settings) || !this.flow) return new Float32Array(0);
    const tubes = this.tubesStale || !this.tubes ? this.encodeTubes(this.flow) : this.tubes;
    return readTexture(this.device, tubes.roots, 4);
  }

  /** For tests: the trail map that the view draws (viewTexture), 4 lanes per cell. */
  readView(): Promise<Float32Array> {
    return readTexture(this.device, this.viewTextures.trail, 4);
  }

  /** For tests: the scent that the view draws (viewTextures), 2 values per cell. */
  readViewScent(): Promise<Float32Array> {
    return readTexture(this.device, this.viewTextures.scent, 2);
  }

  /** The agent buffer that holds the current state, in sort order (ids in `bits`, ADR 0005). */
  get agentBuffer(): GPUBuffer {
    return this.agentBuffers[this.agentParity];
  }

  /**
   * Agents per cell after the last step. Kept up to date only in collision mode, where the renderer reads it, and
   * while covered food is on (diffuse.wgsl COVERED).
   */
  get occupancy(): GPUBuffer {
    return this.ensureCollision().occ[this.occParity];
  }

  /**
   * The agents per cell after the last step while the rule of one agent per cell runs: the agents are then the plasm,
   * and the auto levels keep the black level below their trail (exposure.ts levels(), ADR 0062). Nothing without the
   * rule: agents share cells then, and nobody keeps the buffer up to date.
   */
  get agentCells(): GPUBuffer | undefined {
    return this.settings.collisions ? this.occupancy : undefined;
  }

  /**
   * The agents that moved into each cell in the last step, per strain (`counts`), while agents share cells: the auto
   * levels keep the white level above their trail (exposure.ts levels(), ADR 0090). Nothing with the rule of one
   * agent per cell: agentCells is the plasm then.
   */
  get movedCells(): GPUBuffer | undefined {
    return this.settings.collisions ? undefined : this.counts;
  }

  /** Outline distances, light and the walls' shadow for the renderer; call syncShape() before reading it. */
  get shape(): GPUBuffer {
    return this.shapeBuffer;
  }

  /**
   * For the renderer: the outline distances of the electrodes (`poles`), or undefined while no pole may lie in `env`
   * (`hasElectrodes`). Call syncShape() before reading it.
   */
  get poleField(): GPUBuffer | undefined {
    return this.poles;
  }

  /** The outline distances of the electrodes, made at the first pole. A new buffer holds zeros: no pole is near. */
  private ensurePoles(): GPUBuffer {
    this.poles ??= this.device.createBuffer({
      size: this.width * this.height * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    return this.poles;
  }

  /** Frees the outline distances of the electrodes, and every bind group that holds them: `env` holds no pole. */
  private dropPoles() {
    if (!this.poles) return;
    this.poles.destroy();
    this.poles = undefined;
    this.polesGroup = undefined;
    this.bindCache.delete('refreshPoles');
  }

  /**
   * Holds `shape` to `env` under the current boundary (paint.wgsl `refresh`), once after the boundary changed or
   * after strokes under another boundary (ADR 0019 replays each edit under its own): a dish counts fewer cells than
   * the box or the periodic grid, and the periodic grid has neighbours across its edges. Called before every
   * readback and frame, and by paint() after a change of boundary; it does nothing while `shape` is held. The outline
   * distances of the electrodes follow in the same way, while the simulation holds them.
   */
  syncShape() {
    if (this.shapeHeld === this.settings.boundary) return;
    this.revision++;
    this.shapeHeld = this.settings.boundary;
    if (!this.hasEnvironment) return; // nothing painted: `shape` holds only zeros, under every boundary
    this.writeParams();
    const groups = [Math.ceil(this.width / TILE), Math.ceil(this.height / TILE)] as const;
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.kernels.refresh);
    pass.setBindGroup(0, this.bind('refresh', this.kernels.refresh, [this.params, this.env, null, this.shapeBuffer]));
    pass.dispatchWorkgroups(...groups);
    if (this.poles) {
      const refresh = this.kernels.refreshPoles();
      pass.setPipeline(refresh);
      pass.setBindGroup(0, this.bind('refreshPoles', refresh, [this.params, this.env, null, this.poles]));
      pass.dispatchWorkgroups(...groups);
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  /**
   * The last places of every agent, for a frame that draws the traces (exposure-trace.ts traceOn()). Made at the first
   * such frame: the agents then count as having rested (restedPlaces()). From then on every run() records its last steps, until
   * update() gets settings without the look. Display only: no pass of the simulation reads it. Nothing while the GPU
   * has not said whether it has the memory, and when it has none (traceFull).
   */
  agentTrace(enc: GPUCommandEncoder): AgentTrace | undefined {
    const trace = (this.trace ??= new AgentTrace(this.device, this.agents));
    if (!trace.fits) return undefined;
    if (!trace.holds(this.step)) trace.record(enc, this.agentBuffer, this.step, this.groups, this.traceScene);
    return trace;
  }

  /** Whether the GPU has the memory for the last places; undefined until it answers. */
  get traceFits(): boolean | undefined {
    return this.trace?.fits;
  }

  /** Makes the memory of agentTrace(), and resolves when the GPU has said whether it fits. */
  prepareTrace(): Promise<void> {
    return (this.trace ??= new AgentTrace(this.device, this.agents)).made;
  }

  private get traceScene(): TraceScene {
    const { strains, boundary } = this.settings;
    return { grid: [this.width, this.height], wrap: boundary === 'wrap', strains };
  }

  private dropTrace() {
    this.trace?.destroy();
    this.trace = undefined;
  }

  /** Applies new parameters. Grid size and agent count need a new Simulation instead. */
  update(settings: Settings) {
    const switchedOn = settings.collisions && !this.settings.collisions;
    // Moving first new settings make a new view of the same state, and the scent view's coarse map counts it as a change
    // of the scent (ADR 0027); the step after them changes the step count anyway.
    if (settings.stepOrder === 'move-first' || this.settings.stepOrder === 'move-first') this.revision++;
    // A trace across the edge of a periodic grid would cross the whole of a closed arena.
    if (settings.boundary !== this.settings.boundary) this.trace?.forget();
    if (!traceOn(settings, this.agents, this.width * this.height)) this.dropTrace();
    // Light may lie over agents when it begins to shut the way: they then look for their colony as under a new wall.
    if (lightShutsOn(settings) && !lightShutsOn(this.settings) && this.sources)
      this.painted = { step: this.step, radius: Math.max(this.width, this.height) };
    this.settings = settings;
    this.changed();
    if (switchedOn) this.rebuildOccupancy();
    // The memory fit counts the view's third texture only while a step moves first with two passes or more.
    if (!viewTrailOn(settings) && this.viewThird) {
      this.viewThird.trail.destroy();
      this.viewThird.scent.destroy();
      this.viewThird = undefined;
      this.viewOut = undefined;
      for (const key of [...this.bindCache.keys()]) if (key.startsWith('view')) this.bindCache.delete(key);
      this.forgetTubes();
    }
    // The picture of the tubes holds its textures only while the settings show it, and the stream only while the view
    // draws the grains (tubes.ts). The memory fit counts them with the flow, shown or not (sizing.ts
    // tubesBytesPerCell()).
    if (!tubesShown(settings)) this.dropTubes();
    if (!grainsShown(settings)) this.dropStream();
    // The memory fit counts the textures of the flow only while it is on (sizing.ts).
    if (!flowOn(settings)) this.dropFlow();
    // The memory fit counts the slime field only in the model that has it (sizing.ts): the Jones model has no slime.
    if (!slimeModel(settings)) this.dropSlime();
    // And the repellent only while slime repels.
    if (!repelsOn(settings)) this.dropRepel();
    // The memory fit counts the territory only while the rules of stage 4 run (sizing.ts territoryBytesPerCell()).
    if (!territoryOn(settings)) this.dropTerritory();
    // The memory fit counts the buffers of growth only while it is on (sizing.ts).
    if (!growthOn(settings) && this.growth) {
      const g = this.growth;
      for (const b of [g.rows, g.windows, g.claims, g.births, g.cellSums, g.dead, g.deadSums, ...g.levels]) b.destroy();
      this.growth = undefined;
      for (const key of [...this.bindCache.keys()]) if (key.startsWith('grow')) this.bindCache.delete(key);
    }
  }

  reset() {
    this.changed();
    this.revision++;
    // init.wgsl starts every alive agent on an open cell, after the walls (ADR 0038, decision 8).
    this.painted = undefined;
    // With Light shuts the way the light of the scene may lie over the start (ADR 0132).
    if (this.sources && lightShutsOn(this.settings))
      this.painted = { step: 0, radius: Math.max(this.width, this.height) };
    // The scent textures are cleared below, and without a food or a light no step adds scent.
    this.scentless = !this.sources;
    this.step = 0;
    this.trace?.forget();
    this.sortedFor = -1;
    this.parity = 0;
    this.agentParity = 0;
    this.writeParams();
    const enc = this.device.createCommandEncoder();
    for (const t of [...this.trail, ...this.scent]) {
      enc
        .beginRenderPass({
          colorAttachments: [{ view: t.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
        })
        .end();
    }
    enc.clearBuffer(this.counts);
    if (this.flow) this.clearFlow(enc, this.flow);
    // A reset clears every stamp (ADR 0055, decision 3).
    if (this.slime) enc.clearBuffer(this.slime);
    if (this.amount) enc.clearBuffer(this.amount);
    if (this.front) enc.clearBuffer(this.front);
    this.stamped = false;
    if (this.repel) this.clearRepel(enc, this.repel);
    // A reset clears the territory (ADR 0068): the engine writes the start territory after it (Engine.seedAtFood()).
    if (this.territory) this.clearTerritory(enc, this.territory);
    // And the sinks: no cell was a sink before (ADR 0069).
    if (this.sinks) for (const b of [this.sinks.rates, this.sinks.sums, this.sinks.state]) enc.clearBuffer(b);
    const pass = enc.beginComputePass();
    const init = this.starts().init;
    pass.setPipeline(init);
    pass.setBindGroup(
      0,
      this.bind(`init${this.agentParity}${this.start < this.agents ? 'c' : ''}`, init, [
        this.params,
        this.agentBuffer,
        null,
        null,
        this.env,
      ]),
    );
    pass.dispatchWorkgroups(...this.groups);
    pass.end();
    this.device.queue.submit([enc.finish()]);
    if (this.settings.collisions) {
      this.placeOnFreeCells();
      this.rebuildOccupancy();
    }
    this.countAlive();
  }

  /** The alive agents per strain into `stats`, which alive() reads, before the first step (init.wgsl census). */
  private countAlive() {
    const enc = this.device.createCommandEncoder();
    enc.clearBuffer(this.stats);
    const pass = enc.beginComputePass();
    pass.setPipeline(this.kernels.census);
    pass.setBindGroup(
      0,
      this.bind(`census${this.agentParity}`, this.kernels.census, [
        this.params,
        this.agentBuffer,
        null,
        null,
        null,
        null,
        this.stats,
      ]),
    );
    pass.dispatchWorkgroups(...this.groups);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  /**
   * One agent per cell from the first step (ADR 0008): claim rounds after init (init.wgsl, startRounds()). Each
   * round needs its number in the parameters, so it is a submission of its own.
   */
  private placeOnFreeCells() {
    const col = this.ensureCollision();
    const q = flip(this.occParity);
    const occ = col.occ[q];
    const k = this.starts();
    const c = this.start < this.agents ? 'c' : '';
    const resources = [this.params, this.agentBuffer, null, null, this.env, null, null, occ, col.claims];
    const claim = this.bind(`claimStart${this.agentParity}${q}${c}`, k.claimStart, resources);
    const settle = this.bind(`settleStart${this.agentParity}${q}${c}`, k.settleStart, resources);
    const rounds = startRounds(this.settings, this.walls);
    for (let round = 0; round < rounds; round++) {
      this.writeParams(undefined, round);
      const enc = this.device.createCommandEncoder();
      if (round === 0) enc.clearBuffer(occ);
      enc.clearBuffer(col.claims);
      const pass = enc.beginComputePass();
      pass.setPipeline(k.claimStart);
      pass.setBindGroup(0, claim);
      pass.dispatchWorkgroups(...this.groups);
      pass.setPipeline(k.settleStart);
      pass.setBindGroup(0, settle);
      pass.dispatchWorkgroups(...this.groups);
      pass.end();
      this.device.queue.submit([enc.finish()]);
    }
  }

  /**
   * The start passes: with a capacity above the start population the ones that start only the first agents of each
   * strain (init.wgsl CAPACITY), else the ones of the code before (ADR 0025).
   */
  private starts(): Starts {
    return this.kernels.starts(this.start < this.agents);
  }

  /**
   * The food sites of this grid with their cells (ADR 0029, decision 17; sites.ts): the sites that give and take the
   * flux of the flow in the tubes. The engine sets them after each paint; the next step with the flow takes their cells
   * to the GPU.
   */
  foodSites(sites: FlowSites) {
    this.sites = sites;
    if (this.flow) this.flow.cellsCurrent = false;
  }

  /**
   * The cells of the sites on the GPU, in a buffer that holds them (flow.wgsl `siteCells`), and the buffer of the hits
   * of their blocks for every strain (`blockHits`), both made again when the list outgrows them.
   */
  private siteCells(flow: FlowState) {
    const { cells } = this.sites;
    if (!flow.cellsCurrent) {
      const hits = (cells.length / SITE_BLOCK) * flow.lists * 4;
      if (flow.cells.size < cells.byteLength || flow.hits.size < hits) {
        flow.cells.destroy();
        flow.hits.destroy();
        const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
        flow.cells = this.device.createBuffer({ size: Math.max(4, cells.byteLength), usage });
        flow.hits = this.device.createBuffer({ size: Math.max(4, hits), usage });
        for (const key of [...this.bindCache.keys()]) if (key.startsWith('flowSites')) this.bindCache.delete(key);
      }
      if (cells.length > 0) this.device.queue.writeBuffer(flow.cells, 0, cells);
      flow.cellsCurrent = true;
    }
    return { cells: flow.cells, hits: flow.hits, blocks: cells.length / SITE_BLOCK };
  }

  /**
   * The textures and the uniform blocks of the flow, made at their first use (sizing.ts FLOW_BYTES_PER_CELL), with a
   * layer and a block per strain of the settings (ADR 0031). Settings with another number of strains get a new state, and
   * so do settings that turn the joined rules on or off: their solver has a state of its own (ADR 0143).
   */
  private ensureFlow(): FlowState {
    const strains = flowStrains(this.settings);
    const joined = joinedOn(this.settings);
    if (this.flow && (this.flow.strains !== strains || this.flow.joined !== joined)) this.dropFlow();
    if (!this.flow) {
      const usage =
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.STORAGE_BINDING |
        GPUTextureUsage.RENDER_ATTACHMENT |
        GPUTextureUsage.COPY_SRC |
        GPUTextureUsage.COPY_DST;
      const size = [this.width, this.height, strains];
      const make = () => this.device.createTexture({ size, format: 'rgba32float', usage });
      const whole = (t: GPUTexture) => t.createView({ dimension: '2d-array' });
      const each = <T>(of: (strain: number) => T) => Array.from({ length: strains }, (_, strain) => of(strain));
      const memory: Pair<GPUTexture> = [make(), make()];
      const pressure = joined ? [] : [make(), make(), make()];
      // The joined rules also look for the source of the smell of each food (flow.wgsl sourceOf()).
      const lists = strains + (joined ? 1 : 0);
      this.flow = {
        joined,
        strains,
        lists,
        memory,
        memoryArrays: [whole(memory[0]), whole(memory[1])],
        memoryViews: each((strain): Pair<GPUTextureView> => [layer(memory[0], strain), layer(memory[1], strain)]),
        pressure,
        pressureArrays: pressure.map(whole),
        pressureViews: each((strain) => pressure.map((t) => layer(t, strain))),
        uniforms: each(() =>
          this.device.createBuffer({ size: FLOW_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
        ),
        ports: this.device.createBuffer({
          size: FLOW_SITES * (lists + (joined ? 1 : 0)) * 8,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        }),
        cells: this.device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
        hits: this.device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
        cellsCurrent: false,
        ...(joined ? { solver: this.makeSolver(strains, usage) } : {}),
      };
      const enc = this.device.createCommandEncoder();
      this.clearFlow(enc, this.flow);
      this.device.queue.submit([enc.finish()]);
    }
    return this.flow;
  }

  /** `usage`: that of the textures of the flow. */
  private makeSolver(strains: number, usage: GPUTextureUsageFlags): SolverState {
    const cells = this.width * this.height;
    const blocks = Math.ceil(this.width / FLOW_GROUP) * Math.ceil(this.height / FLOW_GROUP);
    const make = (size: number, more = 0) => {
      const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC | more;
      return this.device.createBuffer({ size, usage });
    };
    const each = <T>(of: (strain: number) => T) => Array.from({ length: strains }, (_, strain) => of(strain));
    const size = [this.width, this.height, strains];
    const smell = [0, 1].map(() => this.device.createTexture({ size, format: 'rg32float', usage })) as Pair<GPUTexture>;
    return {
      smell,
      smellViews: each((strain): Pair<GPUTextureView> => [layer(smell[0], strain), layer(smell[1], strain)]),
      pressure: each((): Pair<GPUBuffer> => [make(cells * 16), make(cells * 16)]),
      flux: each((): Pair<GPUBuffer> => [make(cells * FLUX_WORDS * 4), make(cells * FLUX_WORDS * 4)]),
      roots: each(() => make(cells * 8)),
      marks: make(blocks * (1 + strains) * 4),
      // 8 words of sizes and counts, then the two lists (flow.wgsl LISTS).
      order: make((8 + 2 * blocks) * 4, GPUBufferUsage.INDIRECT),
    };
  }

  /** The start of the flow of every strain: every cell with the memory of fresh ground, no tube, pressure, flux or smell. */
  private clearFlow(enc: GPUCommandEncoder, flow: FlowState) {
    const clear = (view: GPUTextureView, clearValue: number[]) => {
      enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue }] }).end();
    };
    for (const view of flow.memoryViews.flat()) clear(view, [FLOW.fresh, 0, 0, 0]);
    for (const view of flow.pressureViews.flat()) clear(view, [0, 0, 0, 0]);
    if (flow.solver) {
      for (const b of solverBuffers(flow.solver)) enc.clearBuffer(b);
      for (const view of flow.solver.smellViews.flat()) clear(view, [0, 0, 0, 0]);
    }
    // No site has a port yet, nor had one in a step before.
    this.device.queue.writeBuffer(flow.ports, 0, new Int32Array(flow.ports.size / 4).fill(-1));
    this.flowM = 0;
    this.flowP = 0;
  }

  /** Frees the state of the flow, and every bind group that holds a part of it. */
  private dropFlow() {
    if (!this.flow) return;
    for (const t of [...this.flow.memory, ...this.flow.pressure]) t.destroy();
    for (const b of [...this.flow.uniforms, this.flow.ports, this.flow.cells, this.flow.hits]) b.destroy();
    if (this.flow.solver) for (const b of [...solverBuffers(this.flow.solver), ...this.flow.solver.smell]) b.destroy();
    this.flow = undefined;
    for (const key of [...this.bindCache.keys()]) if (key.includes('flow')) this.bindCache.delete(key);
    this.forgetTubes();
  }

  /** Whether the state of the flow holds this strain, and the settings hold it too (readFlow(), readPressure()). */
  private flowHolds(strain: number): boolean {
    return this.flow !== undefined && strain < Math.min(this.flow.strains, flowStrains(this.settings));
  }

  /**
   * For tests: the memory of the flow of a strain per cell (flow memory, tube body, conductivity, roles), 4 values
   * per cell; empty while the flow is off, and for a strain that the settings do not hold. The state follows a new
   * number of strains at the next step: until then it is empty for a strain that is new.
   */
  async readFlow(strain = 0): Promise<Float32Array> {
    if (!this.flow || !this.flowHolds(strain)) return new Float32Array(0);
    return readTexture(this.device, at(this.flow.memory, this.flowM), 4, strain);
  }

  /**
   * For tests: replaces the memory of the flow of a strain, 4 values per cell as readFlow() returns them. Only while
   * the flow is on, and for a strain of the settings.
   */
  writeFlow(data: Float32Array, strain = 0) {
    if (!flowOn(this.settings) || strain >= flowStrains(this.settings)) return;
    const texture = at(this.ensureFlow().memory, this.flowM);
    const size = [this.width, this.height];
    this.device.queue.writeTexture({ texture, origin: [0, 0, strain] }, data, { bytesPerRow: this.width * 16 }, size);
    // The picture of the tubes shows the memory (ADR 0034): a picture or a map made from the old one is old.
    this.changed();
    this.revision++;
  }

  /** For tests: replaces the pressure of the flow of a strain, as writeFlow() replaces its memory. */
  writePressure(data: Float32Array, strain = 0) {
    if (!flowOn(this.settings) || strain >= flowStrains(this.settings)) return;
    const { solver, pressure } = this.ensureFlow();
    if (solver) this.device.queue.writeBuffer(at(solver.pressure, strain)[0], 0, data);
    else {
      const texture = at(pressure, this.flowP);
      const size = [this.width, this.height];
      this.device.queue.writeTexture({ texture, origin: [0, 0, strain] }, data, { bytesPerRow: this.width * 16 }, size);
    }
    // The grains show the stream of the plasm (ADR 0034, ADR 0095).
    this.changed();
    this.revision++;
  }

  /** For tests: the pressure of the four lanes of the flow of a strain, 4 values per cell; empty as readFlow(). */
  async readPressure(strain = 0): Promise<Float32Array> {
    if (!this.flow || !this.flowHolds(strain)) return new Float32Array(0);
    const { solver, pressure } = this.flow;
    if (solver) return new Float32Array(await readBuffer(this.device, at(solver.pressure, strain)[0]));
    return readTexture(this.device, at(pressure, this.flowP), 4, strain);
  }

  /** For tests: the flux of the edges that the solver of the joined rules keeps (types.ts); empty without these rules. */
  async readFlux(strain = 0): Promise<Float32Array> {
    if (!this.flow?.solver || !this.flowHolds(strain)) return new Float32Array(0);
    return unpackedCells(new Uint32Array(await readBuffer(this.device, at(this.flow.solver.flux, strain)[0])));
  }

  /** For tests: replaces the flux of the edges of a strain, as writeFlow() replaces its memory. */
  writeFlux(data: Float32Array, strain = 0) {
    if (!joinedOn(this.settings) || strain >= flowStrains(this.settings)) return;
    const { solver } = this.ensureFlow();
    if (solver) this.device.queue.writeBuffer(at(solver.flux, strain)[0], 0, packedCells(data));
    this.changed();
    this.revision++;
  }

  /** For tests: the smell of new food and its signal (types.ts); empty without the joined rules. */
  async readSmell(strain = 0): Promise<Float32Array> {
    if (!this.flow?.solver || !this.flowHolds(strain)) return new Float32Array(0);
    return readTexture(this.device, this.flow.solver.smell[this.flowM], 2, strain);
  }

  /** For tests: replaces the smell and the signal of a strain, as writeFlow() replaces its memory. */
  writeSmell(data: Float32Array, strain = 0) {
    if (!joinedOn(this.settings) || strain >= flowStrains(this.settings)) return;
    const { solver } = this.ensureFlow();
    const size = [this.width, this.height];
    if (solver)
      this.device.queue.writeTexture(
        { texture: solver.smell[this.flowM], origin: [0, 0, strain] },
        data,
        { bytesPerRow: this.width * 8 },
        size,
      );
    this.changed();
    this.revision++;
  }

  /**
   * The slime field, made at its first use (sizing.ts SLIME_BYTES_PER_CELL counts it): the stamps, and the amounts
   * with them. New buffers hold zeros: no cell has a stamp, and no cell has slime.
   */
  private ensureSlime(): { stamps: GPUBuffer; amounts: GPUBuffer; fronts: GPUBuffer } {
    const make = () =>
      this.device.createBuffer({
        size: this.width * this.height * 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
      });
    this.slime ??= make();
    this.amount ??= make();
    this.front ??= make();
    return { stamps: this.slime, amounts: this.amount, fronts: this.front };
  }

  /**
   * For the renderer: the slime field, which the picture reads for the film of the slime (render.wgsl `stamps`), or
   * undefined while the simulation holds none: in the Jones model, and after a switch to the extended model until the
   * first step or stroke that writes a stamp. No cell has a stamp then.
   */
  get slimeField(): GPUBuffer | undefined {
    return this.slime;
  }

  /**
   * For the renderer: the amount of slime of every cell (ADR 0057), which the picture reads beside the stamps, or
   * undefined while the simulation holds no slime field.
   */
  get slimeAmount(): GPUBuffer | undefined {
    return this.amount;
  }

  /**
   * For the renderer: the front field (ADR 0060), which the picture reads for the skirt of the growth front, or
   * undefined while the simulation holds no slime field.
   */
  get slimeFront(): GPUBuffer | undefined {
    return this.front;
  }

  /** Frees the slime field, and every bind group that holds it. */
  private dropSlime() {
    if (!this.slime) return;
    this.slime.destroy();
    this.slime = undefined;
    this.amount?.destroy();
    this.amount = undefined;
    this.front?.destroy();
    this.front = undefined;
    this.stamped = false;
    for (const key of [...this.bindCache.keys()]) if (key.startsWith('slime')) this.bindCache.delete(key);
  }

  /** The textures of the repellent of slime, made at their first use. New textures hold zeros: no repellent. */
  private ensureRepel() {
    if (!this.repel) {
      const usage =
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.STORAGE_BINDING |
        GPUTextureUsage.RENDER_ATTACHMENT |
        GPUTextureUsage.COPY_SRC;
      const make = () => this.device.createTexture({ size: [this.width, this.height], format: 'r32float', usage });
      const textures: Pair<GPUTexture> = [make(), make()];
      this.repel = { textures, views: [textures[0].createView(), textures[1].createView()], now: 0 };
    }
    return this.repel;
  }

  private clearRepel(enc: GPUCommandEncoder, repel: NonNullable<Simulation['repel']>) {
    for (const view of repel.views)
      enc
        .beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] })
        .end();
    repel.now = 0;
  }

  /** Frees the repellent of slime, and every bind group that holds it. */
  private dropRepel() {
    if (!this.repel) return;
    for (const t of this.repel.textures) t.destroy();
    this.repel = undefined;
    for (const key of [...this.bindCache.keys()]) if (key.includes('repel')) this.bindCache.delete(key);
  }

  /** For tests and measurements: the repellent of slime of every cell (ADR 0134); empty while slime does not repel. */
  async readRepellent(): Promise<Float32Array> {
    return this.repel ? readTexture(this.device, this.repel.textures[this.repel.now], 1) : new Float32Array(0);
  }

  /**
   * For tests and measurements: the stamp of every cell as the field holds it (slime.ts), one value per cell, rows
   * from y = 0: 0 for a cell without a stamp, else the number of the step in which the cell last held plasm, plus 1.
   * Only zeros in the Jones model, which has no slime.
   */
  async readSlime(): Promise<Uint32Array> {
    if (!this.slime) return new Uint32Array(this.width * this.height);
    return new Uint32Array(await readBuffer(this.device, this.slime));
  }

  /**
   * For tests and measurements: the amount of slime of every cell as the field holds it (ADR 0057), one value per
   * cell, rows from y = 0: 0 to SLIME_FULL (slime.ts). Only zeros in the Jones model, which has no slime.
   */
  async readSlimeAmount(): Promise<Uint32Array> {
    if (!this.amount) return new Uint32Array(this.width * this.height);
    return new Uint32Array(await readBuffer(this.device, this.amount));
  }

  /**
   * For tests and measurements: the front stamp of every cell as the field holds it (ADR 0060), one value per cell,
   * rows from y = 0. It has a meaning only in a cell that has slime. Only zeros in the Jones model.
   */
  async readSlimeFront(): Promise<Uint32Array> {
    if (!this.front) return new Uint32Array(this.width * this.height);
    return new Uint32Array(await readBuffer(this.device, this.front));
  }

  /** Runs `steps` simulation steps. The agent tool acts on every one of them (ADR 0023). */
  run(steps: number, tool?: AgentTool) {
    if (steps > 0) this.changed();
    for (let k = 0; k < steps; k++) {
      this.writeParams(tool);
      const enc = this.device.createCommandEncoder();
      this.encodeStep(enc);
      // Only the places that the next frame shows.
      if (this.trace?.fits && k >= steps - this.trace.places)
        this.trace.record(enc, this.agentBuffer, this.step + 1, this.groups, this.traceScene);
      this.device.queue.submit([enc.finish()]);
      this.step++;
    }
  }

  /** The next step that sorts: the next multiple of the interval from the current step on. */
  private get sortStep() {
    return Math.ceil(this.step / this.sortInterval) * this.sortInterval;
  }

  sortDue(steps: number): boolean {
    if (this.sortInterval <= 0) return false;
    const next = this.sortStep;
    return next < this.step + steps && next !== this.sortedFor;
  }

  /**
   * The sort of the next step that sorts, now and in a submission of its own; that step then runs without it. The
   * agents may be a few steps away from that step: the sort only orders the buffer, and no result depends on the
   * order (ADR 0005).
   */
  sortNow() {
    if (this.sortInterval <= 0) return;
    this.writeParams();
    const enc = this.device.createCommandEncoder();
    enc.clearBuffer(this.tiles);
    const pass = enc.beginComputePass();
    this.encodeSort(pass);
    pass.end();
    this.device.queue.submit([enc.finish()]);
    this.sortedFor = this.sortStep;
  }

  /** Bytes per copy of the parameters in paintParams: PARAMS_BYTES rounded up to the offset step. */
  private get paramsStep() {
    return Math.ceil(PARAMS_BYTES / this.offsetStep) * this.offsetStep;
  }

  /**
   * The parameters once per boundary into `paintParams`, for the brush strokes of this call: a stroke picks its
   * boundary by offset, and the stamp of a stroke of the Slime tool is the one of the current step (`P.grid.w`).
   */
  private writePaintParams() {
    const params = new ArrayBuffer(BOUNDARIES.length * this.paramsStep);
    BOUNDARIES.forEach((boundary, i) => {
      const rt = { width: this.width, height: this.height, agents: this.agents, step: this.step };
      new Uint8Array(params, i * this.paramsStep, PARAMS_BYTES).set(
        new Uint8Array(packParams({ ...this.settings, boundary }, rt)),
      );
    });
    this.device.queue.writeBuffer(this.paintParams, 0, params);
  }

  /**
   * Writes the brush slots of some segments (brush.wgsl `Brush`), one per offset step: slot j holds segment j with
   * its paint box, its outline box (none for the brush on the slime field) and the boundary of the simulation.
   */
  private writeBrushes(chunk: readonly Stroke[], boxOf: (j: number) => Rect, reachOf?: (j: number) => Rect) {
    const step = this.offsetStep;
    const data = new ArrayBuffer(chunk.length * step);
    const f = new Float32Array(data);
    const i32 = new Int32Array(data);
    const u = new Uint32Array(data);
    const arena = BOUNDARIES.indexOf(this.settings.boundary);
    chunk.forEach(({ from, to, radius, kind }, j) => {
      const [x, y] = boxOf(j);
      const [rx, ry, rw, rh] = reachOf?.(j) ?? [0, 0, 0, 0];
      const o = (j * step) / 4;
      [f[o], f[o + 1], f[o + 2], f[o + 3]] = [from[0], from[1], to[0], to[1]];
      [i32[o + 4], i32[o + 5]] = [x, y];
      f[o + 6] = radius;
      u[o + 7] = EnvKind[kind];
      [i32[o + 8], i32[o + 9], u[o + 10], u[o + 11]] = [rx, ry, rw, rh];
      u[o + 12] = arena;
    });
    this.device.queue.writeBuffer(this.brushes, 0, data);
  }

  /**
   * Paints brush strokes in order, BRUSH_CHUNK segments per submission. Each dispatch picks its brush and its
   * boundary's parameters by dynamic offset, so a replay of 100 000 strokes is 25 submissions instead of 100 000.
   * Every segment's paint dispatch is followed by its outline dispatch over its outline box (brush.ts outlineBox),
   * in the same compute pass: each dispatch sees the writes of the one before, so the outline reads `env` as it is
   * after its segment (paint.wgsl `outline`), as one call per stroke does. A stroke of a pole has its outline in
   * `poles` in place of `shape`, and an erase and a wall have one in both while `poles` may hold a pole.
   *
   * A stroke of the Slime tool changes no byte of `env` or `shape`. What the strokes do with the slime field follows
   * after the environment of all of them (brushSlime()). That gives the field of one stroke after another: an erase or
   * a wall that changes whether a cell is a wall also clears the stamp of that cell, after every stroke before it.
   */
  paint(strokes: readonly Stroke[]) {
    const env = strokes.filter((s) => paintsEnv(s.kind));
    const slime = slimeModel(this.settings) && strokes.some((s) => changesSlime(s.kind));
    if (env.length === 0 && !slime) return;
    this.revision++;
    this.writePaintParams();
    if (env.length > 0) this.paintEnv(env);
    this.brushSlime(strokes);
  }

  /** The strokes of paint() that change the environment, with their outlines. */
  private paintEnv(strokes: readonly Stroke[]) {
    this.changed();
    // After a change of boundary `shape` is held to `env` under the new one first. Strokes under another boundary
    // leave that to the next readback or frame (below), so one call paints what one call per stroke paints.
    if (this.shapeHeld !== undefined) this.syncShape();
    const step = this.offsetStep;
    this.paintGroup ??= this.device.createBindGroup({
      layout: this.kernels.paintLayout,
      entries: [
        { binding: 0, resource: { buffer: this.paintParams, size: PARAMS_BYTES } },
        { binding: 1, resource: { buffer: this.env } },
        { binding: 2, resource: { buffer: this.brushes, size: BRUSH_BYTES } },
        { binding: 3, resource: { buffer: this.shapeBuffer } },
      ],
    });
    // Every stroke as segments the pass paints exactly, each with the box of cells it can reach and the box of
    // cells its outline updates (brush.ts).
    const segments: Stroke[] = [];
    const boxes: Rect[] = [];
    const reaches: Rect[] = [];
    const offsets: number[] = [];
    const own: boolean[] = [];
    /** Per segment: whether `poles` takes its outline (polesOutlined()), by the poles that the strokes before left. */
    const poled: boolean[] = [];
    let foreign = false;
    for (const stroke of strokes) {
      const boundary = stroke.boundary ?? this.settings.boundary;
      const wrap = boundary === 'wrap';
      if (stroke.kind === 'wall') {
        this.walls = true;
        this.painted = paintedWall(this.painted, this.step, stroke.radius);
      }
      if (stroke.kind !== 'erase') this.hasEnvironment = true;
      if (isPole(stroke.kind)) this.hasElectrodes = true;
      // With Light shuts the way an agent under new light looks for its colony as one under a new wall (ADR 0132).
      if (stroke.kind === 'light' && lightShutsOn(this.settings))
        this.painted = paintedWall(this.painted, this.step, stroke.radius);
      if (releases(stroke.kind)) [this.sources, this.scentless] = [true, false];
      if (boundary !== this.settings.boundary) foreign = true;
      for (const segment of paintSegments(stroke, this.width, this.height, wrap)) {
        const box = paintBox(segment, this.width, this.height, wrap);
        if (!box) continue;
        segments.push(segment);
        boxes.push(box);
        reaches.push(outlineBox(segment, this.width, this.height, wrap) ?? box);
        offsets.push(BOUNDARIES.indexOf(boundary) * this.paramsStep);
        own.push(!ownHeldEverywhere(segment, this.width, this.height, boundary));
        poled.push(polesOutlined(stroke.kind, this.hasElectrodes));
      }
    }
    // The outlines of the electrodes, from the first pole on: before it no cell holds one.
    let polesGroup: GPUBindGroup | undefined;
    if (this.hasElectrodes) {
      this.polesGroup ??= this.device.createBindGroup({
        layout: this.kernels.paintLayout,
        entries: [
          { binding: 0, resource: { buffer: this.paintParams, size: PARAMS_BYTES } },
          { binding: 1, resource: { buffer: this.env } },
          { binding: 2, resource: { buffer: this.brushes, size: BRUSH_BYTES } },
          { binding: 3, resource: { buffer: this.ensurePoles() } },
        ],
      });
      polesGroup = this.polesGroup;
    }
    for (let first = 0; first < segments.length; first += BRUSH_CHUNK) {
      const chunk = segments.slice(first, first + BRUSH_CHUNK);
      this.writeBrushes(
        chunk,
        (j) => boxes[first + j] ?? [0, 0, 0, 0],
        (j) => reaches[first + j] ?? [0, 0, 0, 0],
      );
      const enc = this.device.createCommandEncoder();
      const pass = enc.beginComputePass();
      chunk.forEach((_, j) => {
        const [, , w, h] = boxes[first + j] ?? [0, 0, 0, 0];
        const [, , rw, rh] = reaches[first + j] ?? [0, 0, 0, 0];
        const dynamic = [offsets[first + j] ?? 0, j * step];
        const searches = own[first + j] ?? true;
        pass.setPipeline(this.kernels.paint);
        pass.setBindGroup(0, this.paintGroup, dynamic);
        pass.dispatchWorkgroups(Math.ceil(w / TILE), Math.ceil(h / TILE));
        // Same layout: the bind group and its offsets stay. The eraser and walls load a tile of `env`; most segments
        // need no search of their own cells. A pole changes no byte of `shape`: its outline lies in `poles`.
        if (!isPole(chunk[j]?.kind ?? 'erase')) {
          pass.setPipeline(this.kernels.outline(outlineVariant(chunk[j], searches)));
          pass.dispatchWorkgroups(Math.ceil(rw / TILE), Math.ceil(rh / TILE));
        }
        // The same pass on the outlines of the electrodes: the group with `poles` in the place of `shape`.
        if (polesGroup && poled[first + j]) {
          pass.setPipeline(this.kernels.outline(outlineVariant(chunk[j], searches, true), true));
          pass.setBindGroup(0, polesGroup, dynamic);
          pass.dispatchWorkgroups(Math.ceil(rw / TILE), Math.ceil(rh / TILE));
        }
      });
      pass.end();
      this.device.queue.submit([enc.finish()]);
    }
    if (foreign) this.shapeHeld = undefined;
    // Without walls no pass reads the clearance: an erase then needs none, and builds no pass for walls.
    if (this.walls && strokes.some((s) => s.kind === 'wall' || s.kind === 'erase')) this.clearanceDue = true;
  }

  /**
   * Paints only what the strokes do with the slime field (Sim.paintSlime(), ADR 0055, decision 7): the engine paints
   * the slime of its edit list again after a reset, which clears every stamp. Nothing in the Jones model.
   */
  paintSlime(strokes: readonly Stroke[]) {
    if (!slimeModel(this.settings) || !strokes.some((s) => changesSlime(s.kind))) return;
    this.revision++;
    this.writePaintParams();
    this.brushSlime(strokes);
  }

  /**
   * What strokes do with the slime field (slime-paint.wgsl), in their order, against `env` as it is now; the
   * parameters of the call are in `paintParams` (writePaintParams()). A stroke of the Slime tool gives the open cells of
   * its footprint the stamp of the current step, and an erase and a wall clear the stamp of their cells. Every other
   * kind runs no pass, and so do an erase and a wall while no cell holds a stamp (`stamped`). BRUSH_CHUNK segments per
   * submission, each over its paint box, as paint() does. Nothing in the Jones model, which has no field.
   *
   * paint() calls this after the environment of all its strokes. The field is still the one of one stroke after
   * another. After the last stroke of the list that reaches a cell and changes the field there (slime, erase or wall),
   * no stroke changes whether the cell is a wall. So `env` as it is now says for that stroke what `env` said when the
   * stroke came, and an earlier stroke on that cell is written over.
   */
  private brushSlime(strokes: readonly Stroke[]) {
    if (!slimeModel(this.settings)) return;
    const segments: Stroke[] = [];
    const boxes: Rect[] = [];
    const offsets: number[] = [];
    for (const stroke of strokes) {
      if (stroke.kind === 'slime') this.stamped = true;
      if (!changesSlime(stroke.kind) || !this.stamped) continue;
      const boundary = stroke.boundary ?? this.settings.boundary;
      const wrap = boundary === 'wrap';
      for (const segment of paintSegments(stroke, this.width, this.height, wrap)) {
        const box = paintBox(segment, this.width, this.height, wrap);
        if (!box) continue;
        segments.push(segment);
        boxes.push(box);
        offsets.push(BOUNDARIES.indexOf(boundary) * this.paramsStep);
      }
    }
    if (segments.length === 0) return;
    const brush = this.kernels.slimeBrush();
    const group = this.bindCache.get('slimeBrush') ?? this.slimeBrushGroup(brush.layout);
    for (let first = 0; first < segments.length; first += BRUSH_CHUNK) {
      const chunk = segments.slice(first, first + BRUSH_CHUNK);
      this.writeBrushes(chunk, (j) => boxes[first + j] ?? [0, 0, 0, 0]);
      const enc = this.device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(brush.pipeline);
      chunk.forEach((_, j) => {
        const [, , w, h] = boxes[first + j] ?? [0, 0, 0, 0];
        pass.setBindGroup(0, group, [offsets[first + j] ?? 0, j * this.offsetStep]);
        pass.dispatchWorkgroups(Math.ceil(w / TILE), Math.ceil(h / TILE));
      });
      pass.end();
      this.device.queue.submit([enc.finish()]);
    }
  }

  /**
   * The bind group of the brush on the slime field, in the layout of the paint pass: the parameters of the stroke's
   * boundary and the brush slot by dynamic offset, `env` to read, and the field. dropSlime() frees it with the field.
   */
  private slimeBrushGroup(layout: GPUBindGroupLayout): GPUBindGroup {
    const field = this.ensureSlime();
    const group = this.device.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: { buffer: this.paintParams, size: PARAMS_BYTES } },
        { binding: 1, resource: { buffer: this.env } },
        { binding: 2, resource: { buffer: this.brushes, size: BRUSH_BYTES } },
        { binding: 3, resource: { buffer: field.stamps } },
        { binding: 4, resource: { buffer: field.amounts } },
        { binding: 5, resource: { buffer: field.fronts } },
      ],
    });
    this.bindCache.set('slimeBrush', group);
    return group;
  }

  /**
   * The clearance of every tile from the walls in `env` (walls.wgsl): the agent passes read it to skip walks that
   * cannot meet a wall. Needed again after every change of the walls. Without it, a new wall could lie inside the
   * clearance and be skipped; after an erase, walks would only run where they are not needed. A step measures it
   * before its agent passes, once after each change of the walls (`clearanceDue`).
   */
  private encodeClearance(enc: GPUCommandEncoder) {
    const k = this.kernels.clearance();
    const pass = enc.beginComputePass();
    const groups: [number, number] = [Math.ceil(this.clearTiles[0] / 8), Math.ceil(this.clearTiles[1] / 8)];
    pass.setPipeline(k.markWalls);
    pass.setBindGroup(0, this.bind('markWalls', k.markWalls, [this.params, this.env, this.walled]));
    pass.dispatchWorkgroups(...groups);
    pass.setPipeline(k.measureClearance);
    const measure = [this.params, null, this.walled, this.clearance];
    pass.setBindGroup(0, this.bind('measureClearance', k.measureClearance, measure));
    pass.dispatchWorkgroups(...groups);
    pass.end();
  }

  clearEnvironment() {
    this.changed();
    this.revision++;
    const enc = this.device.createCommandEncoder();
    enc.clearBuffer(this.env);
    enc.clearBuffer(this.shapeBuffer);
    // Clear clears every stamp, as an erase of the whole grid does (ADR 0055, decision 7).
    const stamps = this.slime;
    if (stamps) enc.clearBuffer(stamps);
    if (this.amount) enc.clearBuffer(this.amount);
    if (this.front) enc.clearBuffer(this.front);
    this.stamped = false;
    this.device.queue.submit([enc.finish()]);
    [this.walls, this.painted] = [false, undefined];
    this.hasEnvironment = false;
    this.hasElectrodes = false;
    // No pole is left: the simulation holds their outlines again from the next pole on.
    this.dropPoles();
    // The scent that the textures hold stays until the next reset.
    this.sources = false;
    this.shapeHeld = this.settings.boundary;
  }

  finish(): Promise<void> {
    return this.device.queue.onSubmittedWorkDone();
  }

  async alive(): Promise<number[]> {
    const counts = new Uint32Array(await readBuffer(this.device, this.stats));
    return Array.from(counts.slice(0, this.settings.strains.length));
  }

  async agentsOn(discs: readonly Disc[]): Promise<number[]> {
    const data = await readBuffer(this.device, this.agentBuffer);
    const bits = new Uint32Array(data);
    return countOn(new Float32Array(data), (i) => ((bits[i * 4 + 3] ?? 0) & 4) !== 0, discs);
  }

  async strainTrail(strain: number): Promise<Float32Array> {
    return laneOf(await readTexture(this.device, this.current.trail, 4), strain);
  }

  /** Agents in id order, whatever order the sort left them in; `bits` without the id. */
  async readAgents(): Promise<AgentState[]> {
    const v = new DataView(await readBuffer(this.device, this.agentBuffer));
    const out = new Array<AgentState | undefined>(this.agents);
    for (let k = 0; k < this.agents; k++) {
      const bits = v.getUint32(k * AGENT_BYTES + 12, true);
      const id = bits >>> 3;
      // The sort moves agents and must never lose or duplicate one.
      if (id >= this.agents || out[id]) throw new Error(`Agent ids are not a permutation (slot ${k}, id ${id}).`);
      out[id] = {
        x: v.getFloat32(k * AGENT_BYTES, true),
        y: v.getFloat32(k * AGENT_BYTES + 4, true),
        heading: v.getFloat32(k * AGENT_BYTES + 8, true),
        bits: bits & 7,
      };
    }
    return out as AgentState[];
  }

  readTrail(): Promise<Float32Array> {
    return readTexture(this.device, this.current.trail, 4);
  }

  readScent(): Promise<Float32Array> {
    return readTexture(this.device, this.current.scent, 2);
  }

  async readCounts(): Promise<Float32Array> {
    return Float32Array.from(new Uint32Array(await readBuffer(this.device, this.counts)));
  }

  async readEnv(): Promise<Uint8Array> {
    return new Uint8Array(await readBuffer(this.device, this.env));
  }

  async readShape(): Promise<Uint8Array> {
    this.syncShape();
    return new Uint8Array(await readBuffer(this.device, this.shapeBuffer));
  }

  async readPoles(): Promise<Uint8Array> {
    this.syncShape();
    if (!this.poles) return new Uint8Array(this.width * this.height * 4);
    return new Uint8Array(await readBuffer(this.device, this.poles));
  }

  /**
   * Replaces the agent with id `index` (as readAgents() orders them), wherever the sort has put it. The id
   * stays, so ids remain unique: `a.bits` sets only the strain and the alive bit.
   */
  writeAgent(index: number, a: AgentState) {
    if (!Number.isInteger(index) || index < 0 || index >= this.agents) throw new RangeError(`No agent ${index}.`);
    const b = new ArrayBuffer(AGENT_BYTES);
    const v = new DataView(b);
    v.setFloat32(0, a.x, true);
    v.setFloat32(4, a.y, true);
    v.setFloat32(8, a.heading, true);
    v.setUint32(12, ((a.bits & 7) | (index << 3)) >>> 0, true);
    // A test can put an agent anywhere, also on a wall or into light that shuts the way.
    if (this.walls || (this.sources && lightShutsOn(this.settings)))
      this.painted = { step: this.step, radius: Math.max(this.width, this.height) };
    this.trace?.forget();
    this.device.queue.writeBuffer(this.replacement, 0, b);
    const k = this.kernels;
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(k.replace);
    const resources = [this.params, this.agentBuffer, null, null, null, null, null, null, null, null, this.replacement];
    pass.setBindGroup(0, this.bind(`replace${this.agentParity}`, k.replace, resources));
    pass.dispatchWorkgroups(...this.groups);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  writeScent(data: Float32Array) {
    this.changed();
    this.revision++;
    this.scentless = false;
    this.device.queue.writeTexture({ texture: this.current.scent }, data, { bytesPerRow: this.width * 8 }, [
      this.width,
      this.height,
    ]);
  }

  writeTrail(data: Float32Array) {
    this.changed();
    this.revision++;
    this.device.queue.writeTexture({ texture: this.current.trail }, data, { bytesPerRow: this.width * 16 }, [
      this.width,
      this.height,
    ]);
  }

  /**
   * For tests. `shape` cannot know the distances of an environment written as bytes: it is cleared, and its next use
   * holds it to `env` (syncShape()), so the sign of every outline byte, the light and the shadow follow `env`. So with
   * the outline distances of the electrodes, which the simulation holds while the bytes hold a pole.
   */
  writeEnv(data: Uint8Array) {
    this.changed();
    this.revision++;
    this.device.queue.writeBuffer(this.env, 0, data);
    this.walls = data.some((v, i) => i % 4 === 0 && v > 0);
    this.hasEnvironment = data.some((v) => v > 0);
    this.hasElectrodes = data.some((v, i) => i % 4 === 3 && v > 0);
    if (!this.hasElectrodes) this.dropPoles();
    const enc = this.device.createCommandEncoder();
    enc.clearBuffer(this.shapeBuffer);
    if (this.hasElectrodes) enc.clearBuffer(this.ensurePoles());
    this.device.queue.submit([enc.finish()]);
    this.sources = data.some((v, i) => i % 4 !== 0 && v > 0);
    if (this.sources) this.scentless = false;
    this.painted =
      this.walls || (this.sources && lightShutsOn(this.settings))
        ? { step: this.step, radius: Math.max(this.width, this.height) }
        : undefined;
    this.shapeHeld = undefined;
    if (this.walls) this.clearanceDue = true;
  }

  destroy() {
    this.destroyed = true;
    this.dropTrace();
    for (const t of [...this.trail, ...this.scent, this.noScent]) t.destroy();
    for (const b of [this.params, this.paintParams, this.brushes, ...this.agentBuffers, this.tiles, this.replacement])
      b.destroy();
    for (const b of [this.counts, this.env, this.shapeBuffer, this.stats, this.walled, this.clearance]) b.destroy();
    this.dropPoles();
    this.viewThird?.trail.destroy();
    this.viewThird?.scent.destroy();
    this.dropFlow();
    this.dropTubes();
    this.dropStream();
    this.dropSlime();
    this.dropRepel();
    // The territory and the sinks of the rules of stage 4 (ADR 0068, ADR 0069).
    this.dropTerritory();
    const g = this.growth;
    if (g)
      for (const b of [g.rows, g.windows, g.claims, g.births, g.cellSums, g.dead, g.deadSums, ...g.levels]) b.destroy();
    this.collision?.occ.forEach((b) => {
      b.destroy();
    });
    this.collision?.claims.destroy();
  }

  /** The parameters of the next pass. A brush stroke gets its boundary by a dynamic offset instead (Stroke.boundary). */
  private writeParams(tool?: AgentTool, round = 0) {
    const rt = {
      width: this.width,
      height: this.height,
      agents: this.agents,
      step: this.step,
      tool,
      walls: this.walls,
      painted: this.painted,
      round,
      start: this.start,
    };
    this.device.queue.writeBuffer(this.params, 0, packParams(this.settings, rt, this.paramData));
  }

  /**
   * Builds, without blocking, every pass that the next steps run under the current settings, and the passes that a
   * frame of them draws from the state (the view of a step that moves first, the picture of the tubes, the stream of
   * the grains). Resolves when all are built (ADR 0105). The compiler builds them in parallel while frames still draw.
   * A step before that builds what it still lacks at its first use, as before, and the queue waits for it.
   */
  prepare(): Promise<void> {
    return this.kernels.prepare(this.stepSets());
  }

  /** The sets of pipelines of prepare(): the choices of encodeStep() and of the passes of the view, in their order. */
  private stepSets(): PipelineSet<unknown>[] {
    const k = this.kernels;
    const s = this.settings;
    const sets: PipelineSet<unknown>[] = [];
    if (this.sortInterval > 0) sets.push(k.sortSet());
    const col = s.collisions;
    const covered = s.coveredFood;
    const territory = col && territoryOn(s);
    const senseWalls = this.walls && s.model === 'extended';
    const saturate = trailSaturation(s) > 0;
    const flow = flowOn(s);
    // With walls a step measures their clearance first (encodeClearance()), in both models.
    if (this.walls) sets.push(k.clearanceSet());
    const rules = agentRules(s);
    if (rules.length > 0) sets.push(k.ruledSet(rules, senseWalls, saturate, flow, territory, thickOn(s)));
    else if (thickOn(s)) sets.push(k.thickSet(senseWalls, saturate, flow));
    else if (flow) sets.push(k.flowingSet(senseWalls, saturate, territory));
    else sets.push(saturate ? k.saturatedSet(senseWalls) : senseWalls ? k.walledSet() : k.steeringSet());
    if (col && !flow && rules.length === 0) sets.push(k.settleSet());
    if (!col && covered) sets.push(k.occupySet());
    if (growthOn(s)) sets.push(k.growthSet(flow, territory, doorRules(s)));
    if (territory) sets.push(k.territorySet(), k.sinkSet());
    if (territory && flow) sets.push(k.flowUpdateSet(true, false));
    const senseFirst = s.stepOrder === 'sense-first';
    for (const v of diffusePlanOf(s)) {
      const withSources = senseFirst ? v.first : v.last;
      sets.push(k.diffuseSet(v, senseFirst, covered && withSources, false, crowdOn(s) && withSources));
    }
    if (repelsOn(s)) sets.push(k.repelSet());
    if (slimeSteps(s) > 0) sets.push(k.slimeSet());
    const eight = flowEight(s);
    const joined = joinedOn(s);
    if (flow) sets.push(k.flowPortSet());
    if (joined) sets.push(k.flowJoinedSet(supplyRules(s)));
    else if (flow) sets.push(k.flowUpdateSet(territory, eight, supplyRules(s)));
    // What a frame draws from the state of a step.
    if (!senseFirst) for (const v of diffusePlanOf(s)) sets.push(k.diffuseSet(v, false, false, true));
    if (flow && tubesShown(s)) sets.push(k.tubeSet(joined));
    if (flow && grainsShown(s)) sets.push(k.streamSet(eight, joined));
    return sets;
  }

  private encodeStep(enc: GPUCommandEncoder) {
    const k = this.kernels;
    if (this.clearanceDue && this.walls) this.encodeClearance(enc);
    this.clearanceDue = false;
    const p = this.parity;
    const sort = this.sortInterval > 0 && this.step % this.sortInterval === 0 && this.sortedFor !== this.step;
    if (sort) enc.clearBuffer(this.tiles);
    enc.clearBuffer(this.counts);
    enc.clearBuffer(this.stats);
    const col = this.settings.collisions ? this.ensureCollision() : undefined;
    // Covered food reads the agents per cell after the moves (diffuse.wgsl COVERED): collision mode counts them
    // anyway, and without it `occupy` counts them into the same buffers.
    const covered = this.settings.coveredFood;
    const q = this.occParity;
    // The occupancy at the start of the step: the rule reads it (agents.wgsl openCell); `advance` binds it unread.
    const occ = this.ensureCollision().occ[q];
    if (col) enc.clearBuffer(col.claims);
    if (col || covered) enc.clearBuffer(this.ensureCollision().occ[flip(q)]);
    // Growth and shrinkage only with the rule, on the steps that test them (ADR 0025).
    const tests = growthTests(this.settings, this.step);
    const growth = col && (tests.grow || tests.shrink) ? this.ensureGrowth() : undefined;
    if (growth && tests.grow) {
      enc.clearBuffer(growth.claims);
      enc.clearBuffer(growth.births);
      // The marks of the paid parents of `rank` for `jones` (growth.wgsl, ADR 0100), before `win` writes it.
      if (territoryOn(this.settings)) enc.clearBuffer(growth.dead);
    }
    // The rules of stage 4 (ADR 0068): the agent passes and growth read the territory of the step before, the owners
    // pass fills the owners anew, and the push writes the next territory.
    const territory = col && territoryOn(this.settings) ? this.ensureTerritory() : undefined;
    if (territory) enc.clearBuffer(territory.owners);
    // The sinks of each strain (ADR 0069): the atomics of the step add their sums from 0, and so the counts of the paid
    // births (ADR 0071).
    const sinks = territory ? this.ensureSinks() : undefined;
    if (sinks) {
      enc.clearBuffer(sinks.sums);
      enc.clearBuffer(sinks.state, PAID_COUNTS_BYTE, PAID_COUNTS_BYTES);
    }
    let pass = enc.beginComputePass();
    if (sort) this.encodeSort(pass);
    const a = this.agentParity;
    // While the scent holds only zeros, the sensors read them from one texel (`scentless`).
    const [trail, scent] = [this.trailViews[p], this.scentless ? this.noScentView : this.scentViews[p]];
    // With walls in the extended model, the passes whose sensors check the cells on the way for walls (agents.wgsl
    // SENSE_WALLS, ADR 0020): Jones does not say what a sensor reads behind a wall, so his model reads the sensor's
    // cell only (ADR 0022). With a trail saturation K above 0, the passes that saturate the trail (SATURATE).
    const senseWalls = this.walls && this.settings.model === 'extended';
    const saturate = trailSaturation(this.settings) > 0;
    // Bind groups of 'auto' layouts belong to their pipeline: the key names the variant.
    // With the flow in the tubes, the passes in which agents starve and come to life by the flow memory (agents.wgsl
    // `//#if FLOW`, ADR 0029): they read the memory of the step before, each agent the layer of its strain (ADR 0031).
    const flow = flowOn(this.settings) ? this.ensureFlow() : undefined;
    // The block of each strain holds the constants of stage 4 after its sites (packTerritory(); ADR 0067, decision 9).
    flow?.uniforms.forEach((block, strain) => {
      const data = packTerritory(packFlow(this.settings, this.sites, this.flowData, strain), this.settings);
      this.device.queue.writeBuffer(block, 0, data);
    });
    // With the rules of stage 4, the passes of the flow with the lines of the territory (agents.wgsl `//#if TERRITORY`).
    // With a rule of thick trail or uneven steps, `advance` with the lines of THICK in place of every other, also with
    // the flow. These rules run only where agents share cells, so no `claim` has them (params.ts thickOn()).
    // With the rules of ADR 0132, the joined rules (ADR 0133) and slime that repels (ADR 0134) the passes with their lines,
    // and with those of every other rule of the settings.
    const rules = agentRules(this.settings);
    const ruled =
      rules.length > 0
        ? k.ruled(rules, senseWalls, saturate, flow !== undefined, territory !== undefined, thickOn(this.settings))
        : undefined;
    const thick = thickOn(this.settings) && !ruled;
    const flowing = ruled ?? (flow && !thick ? k.flowing(senseWalls, saturate, territory !== undefined) : undefined);
    const fm = this.flowM;
    const tt = this.territoryT;
    const held = flow ? `flow${fm}${territory ? `terr${tt}` : ''}` : '';
    // The sensors read the repellent of slime that the step before left (agents.wgsl `//#if REPEL`).
    const repel = repelsOn(this.settings) ? this.ensureRepel() : undefined;
    const repellent = repel ? repel.views[repel.now] : null;
    const repelKey = repel ? `repel${repel.now}` : '';
    const w = `${senseWalls ? 1 : 0}${saturate ? 1 : 0}${this.scentless ? 1 : 0}${thickOn(this.settings) ? 'thick' : ''}${held}${rules.join('')}${repelKey}`;
    const territoryView = territory ? territory.views[tt] : null;
    // With the rules of stage 4 the sensors of `claim` read the pressure of the flow of the step before, every layer
    // (agents.wgsl `//#if TERRITORY`, ADR 0070): the key names the texture that holds it. And what the sink of each
    // cell takes over its conductivity, which `takes` writes first from the flow of the step before (ADR 0075): the
    // group holds a texture of the sinks, which dropSinks() forgets with the key.
    const pressures = territory && flow ? at(flow.pressureArrays, this.flowP) : null;
    const takes = pressures && sinks ? sinks.takeArray : null;
    const pressureKey = pressures ? `p${String(this.flowP)}-sinks` : '';
    if (flow && sinks && takes) this.encodeTakes(pass, flow, sinks);
    const agentPasses = () => flowing ?? (saturate ? k.saturated(senseWalls) : senseWalls ? k.walled() : k.steering());
    // The agent passes read only the constants of the block, which every strain has: the block of the first strain.
    const [flowMemory, flowUniform] = flow ? [at(flow.memoryArrays, fm), at(flow.uniforms, 0)] : [null, null];
    if (!col) {
      const move = thick ? k.thick(senseWalls, saturate, flow !== undefined).move : agentPasses().move;
      pass.setPipeline(move);
      pass.setBindGroup(
        0,
        this.bind(`move${p}${q}${a}${w}`, move, [
          this.params,
          this.agentBuffer,
          trail,
          scent,
          this.env,
          this.counts,
          this.stats,
          occ,
          null,
          null,
          null,
          this.clearance,
          flowMemory,
          flowUniform,
          null,
          null,
          null,
          null,
          repellent,
        ]),
      );
      pass.dispatchWorkgroups(...this.groups);
      if (covered) {
        const next = this.ensureCollision().occ[flip(q)];
        pass.setPipeline(k.occupy);
        const resources = [this.params, this.agentBuffer, null, null, null, null, null, null, null, next];
        pass.setBindGroup(0, this.bind(`occupy${a}${q}`, k.occupy, resources));
        pass.dispatchWorkgroups(...this.groups);
        this.occParity = flip(q);
      }
    } else {
      const next = col.occ[flip(q)];
      const claim = agentPasses().claim;
      pass.setPipeline(claim);
      pass.setBindGroup(
        0,
        this.bind(`claim${p}${q}${a}${w}${pressureKey}`, claim, [
          this.params,
          this.agentBuffer,
          trail,
          scent,
          this.env,
          null,
          null,
          occ,
          col.claims,
          null,
          null,
          this.clearance,
          flowMemory,
          flowUniform,
          territoryView,
          pressures,
          takes,
          sinks ? sinks.state : null,
          repellent,
        ]),
      );
      pass.dispatchWorkgroups(...this.groups);
      // With the rules of stage 4 the respawns that `claim` counted claim their cells with the chance that the budget
      // gives (agents.wgsl `pay`, ADR 0100): the group holds the state of the sinks, which dropSinks() forgets with it.
      // Then those that came to life cost one each (`reborn`).
      if (flowing?.pay && flowing.reborn && sinks) {
        const resources = [this.params, this.agentBuffer, trail, null, this.env, null, null, occ, col.claims];
        const more = [null, null, null, flowMemory, flowUniform, territoryView, null, null, sinks.state];
        for (const [name, pipeline] of [
          ['pay', flowing.pay],
          ['reborn', flowing.reborn],
        ] as const) {
          pass.setPipeline(pipeline);
          pass.setBindGroup(
            0,
            this.bind(`${name}${p}${q}${a}${held}${rules.join('')}-sinks`, pipeline, [...resources, ...more]),
          );
          pass.dispatchWorkgroups(...this.groups);
        }
      }
      // Without the flow one `settle` serves every variant of the agent passes. With the flow each variant has its
      // own (Kernels.flowing()), so the key names the variant, as the keys of `move` and `claim` do. It reads the trail of
      // `claim`, so that both find the same spot for an agent of a cut (agents.wgsl placement(), ADR 0131).
      const settle = flowing?.settle ?? k.settle;
      const settleKey = flow || ruled ? `${held}${senseWalls ? 1 : 0}${saturate ? 1 : 0}${rules.join('')}` : '';
      pass.setPipeline(settle);
      pass.setBindGroup(
        0,
        this.bind(`settle${p}${q}${a}${settleKey}`, settle, [
          this.params,
          this.agentBuffer,
          trail,
          null,
          this.env,
          this.counts,
          this.stats,
          occ,
          col.claims,
          next,
          null,
          this.clearance,
          flowMemory,
          flowUniform,
          territoryView,
        ]),
      );
      pass.dispatchWorkgroups(...this.groups);
      this.occParity = flip(q);
      if (growth)
        pass = this.encodeGrowth(enc, pass, growth, tests.grow, flowMemory, flowUniform, territoryView, sinks);
      // The owners after the moves and the births of the step (territory.wgsl `fillOwners`).
      if (territory) this.encodeOwners(pass, territory);
    }
    let d = p;
    // The pass that adds the step's sources (diffuse.wgsl): the last moving first, the first sensing first (ADR 0027);
    // with covered food while it is on, and with the limit of a crowd while a strain has one.
    const senseFirst = this.settings.stepOrder === 'sense-first';
    const crowd = crowdOn(this.settings);
    // A mean window above 3 × 3 runs two dispatches per pass (ADR 0046): the map then ends in the pair it came from.
    for (const v of diffusePlanOf(this.settings)) {
      const withSources = senseFirst ? v.first : v.last;
      pass.setPipeline(k.diffuse(v, senseFirst, covered && withSources, crowd && withSources));
      pass.setBindGroup(0, this.diffuseBind(d, this.occParity));
      pass.dispatchWorkgroups(Math.ceil(this.width / TILE), Math.ceil(this.height / TILE));
      d = flip(d);
    }
    // The repellent of slime (ADR 0134) before the stamps: it reads the slime as the step before left it.
    if (repel) this.encodeRepel(pass, repel);
    // The stamps of the slime field, from the trail after the step's diffusion, while the slime has a life time.
    if (slimeSteps(this.settings) > 0) this.encodeSlime(pass, d);
    if (flow) this.encodeFlow(pass, flow, d, territory && sinks ? { territory, sinks } : undefined);
    // The push last (ADR 0067, decision 6): the territory of the next step.
    if (territory && flowUniform) this.encodePush(pass, territory, flowUniform);
    pass.end();
    this.parity = d;
  }

  /** The owners of every cell from the agents after the moves and the births (territory.wgsl `fillOwners`). */
  private encodeOwners(pass: GPUComputePassEncoder, territory: TerritoryState) {
    const fill = this.kernels.territoryPasses().fillOwners;
    pass.setPipeline(fill);
    const resources = [this.params, this.agentBuffer, null, territory.owners];
    pass.setBindGroup(0, this.bind(`terrOwners${this.agentParity}`, fill, resources));
    pass.dispatchWorkgroups(...this.groups);
  }

  /**
   * The push (territory.wgsl `push`): the next territory from the current one and the owners, with the chances in the
   * block of the flow. The next copy becomes the current one.
   */
  private encodePush(pass: GPUComputePassEncoder, territory: TerritoryState, flowUniform: GPUBuffer) {
    const push = this.kernels.territoryPasses().push;
    const t = this.territoryT;
    pass.setPipeline(push);
    const resources = [this.params, null, this.env, territory.owners, territory.views[t], territory.views[flip(t)]];
    // The group holds a block of the flow: dropFlow() forgets it with the other groups of the flow.
    pass.setBindGroup(0, this.bind(`terrPush${t}-flow`, push, [...resources, flowUniform]));
    pass.dispatchWorkgroups(...this.territoryGroups);
    this.territoryT = flip(t);
  }

  /** Workgroups of 8 × 8 over the texels of the territory, 4 cells to a texel (territory.wgsl). */
  private get territoryGroups(): [number, number] {
    return [Math.ceil(Math.ceil(this.width / 4) / 8), Math.ceil(this.height / 8)];
  }

  /**
   * The textures of the territory and the buffer of the owners, made at their first use while the rules of stage 4
   * run (sizing.ts TERRITORY_BYTES_PER_CELL). New textures and buffers hold zeros: no cell lies in a territory.
   */
  private ensureTerritory(): TerritoryState {
    if (!this.territory) {
      const usage =
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.STORAGE_BINDING |
        GPUTextureUsage.RENDER_ATTACHMENT |
        GPUTextureUsage.COPY_SRC |
        GPUTextureUsage.COPY_DST;
      const make = () =>
        this.device.createTexture({ size: [Math.ceil(this.width / 4), this.height], format: 'r32uint', usage });
      const textures: Pair<GPUTexture> = [make(), make()];
      this.territory = {
        textures,
        views: [textures[0].createView(), textures[1].createView()],
        owners: this.device.createBuffer({
          size: Math.ceil((this.width * this.height) / 4) * 4,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
        }),
        disc: this.device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      };
      this.territoryT = 0;
    }
    return this.territory;
  }

  /** Clears both copies of the territory and the owners: no cell lies in a territory, and none holds an owner. */
  private clearTerritory(enc: GPUCommandEncoder, territory: TerritoryState) {
    for (const view of territory.views) {
      const clearValue = [0, 0, 0, 0];
      enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue }] }).end();
    }
    enc.clearBuffer(territory.owners);
    this.territoryT = 0;
  }

  /** Frees the territory and the owners, and every bind group that holds them; with them the sinks. */
  private dropTerritory() {
    this.dropSinks();
    if (!this.territory) return;
    for (const t of this.territory.textures) t.destroy();
    this.territory.owners.destroy();
    this.territory.disc.destroy();
    this.territory = undefined;
    for (const key of [...this.bindCache.keys()]) if (key.includes('terr')) this.bindCache.delete(key);
  }

  /**
   * The buffers of the sinks, made at their first use while the rules of stage 4 run (sizing.ts SINK_BYTES_PER_CELL),
   * for the strains of the settings: settings with another number of strains get new buffers, as the flow gets a new
   * state (ensureFlow()). New buffers hold zeros: no cell was a sink.
   */
  private ensureSinks(): SinkState {
    const strains = flowStrains(this.settings);
    if (this.sinks && this.sinks.strains !== strains) this.dropSinks();
    if (!this.sinks) {
      const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
      const make = (size: number) => this.device.createBuffer({ size, usage });
      // What the sensors read of the sinks (ADR 0075): a pass writes every texel of it before a step reads it.
      const takes = this.device.createTexture({
        size: [this.width, this.height, strains],
        format: 'r32float',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
      });
      this.sinks = {
        strains,
        rates: make(this.width * this.height * strains * 4),
        sums: make(SINK_SUM_WORDS * strains * 4),
        // The state of every strain, the counts of the paid births and a key per agent (ADR 0071).
        state: make(PAID_KEYS_BYTE + this.agents * 4),
        takes,
        takeViews: Array.from({ length: strains }, (_, strain) =>
          takes.createView({ dimension: '2d', baseArrayLayer: strain, arrayLayerCount: 1 }),
        ),
        takeArray: takes.createView({ dimension: '2d-array' }),
      };
    }
    return this.sinks;
  }

  /** Frees the buffers and the texture of the sinks, and every bind group that holds them. */
  private dropSinks() {
    if (!this.sinks) return;
    for (const b of [this.sinks.rates, this.sinks.sums, this.sinks.state]) b.destroy();
    this.sinks.takes.destroy();
    this.sinks = undefined;
    for (const key of [...this.bindCache.keys()]) if (key.includes('sinks')) this.bindCache.delete(key);
  }

  /**
   * The sinks of a strain and its state (sinks.wgsl, ADR 0069), after the update of its flow and before its pressure:
   * `uniform` is the block of the strain, `memory` its memory after the update.
   */
  private encodeSinks(
    pass: GPUComputePassEncoder,
    stage4: { territory: TerritoryState; sinks: SinkState },
    strain: number,
    uniform: GPUBuffer,
    memory: GPUTextureView,
    ports: GPUBuffer,
    groups: readonly [number, number],
  ) {
    const passes = this.kernels.sinkPasses();
    const { territory, sinks } = stage4;
    const t = this.territoryT;
    const next = flip(this.flowM);
    pass.setPipeline(passes.sinks);
    // The group holds the slime field, the territory, a block and the ports of the flow: dropSlime(), dropTerritory()
    // and dropFlow() forget it, and dropSinks() too.
    pass.setBindGroup(
      0,
      this.bind(`slime-sinks${strain}-${next}-terr${t}-flow`, passes.sinks, [
        ...[this.params, uniform, this.env, territory.owners, territory.views[t], this.ensureSlime().stamps, memory],
        // The ports of the step: the test of the tube of a sink (ADR 0072).
        ...[sinks.rates, sinks.sums, ports],
      ]),
    );
    pass.dispatchWorkgroups(...groups);
    pass.setPipeline(passes.state);
    // The state reads the step and the test of growth in the parameters: the budget of the paid births (ADR 0071).
    const state = [this.params, uniform, null, null, null, null, null, null, sinks.sums, ports, sinks.state];
    pass.setBindGroup(0, this.bind(`sinks-state${strain}-flow`, passes.state, state));
    pass.dispatchWorkgroups(1);
  }

  /**
   * What the sink of each cell takes over the conductivity of the cell, for the sensors of the agent passes (flow.wgsl
   * `takes`, ADR 0075), at the start of a step: per strain, with its block, from its memory, the rates and the state as
   * the flow of the step before left them.
   */
  private encodeTakes(pass: GPUComputePassEncoder, flow: FlowState, sinks: SinkState) {
    const takes = this.kernels.takes();
    const groups = [Math.ceil(this.width / FLOW_GROUP), Math.ceil(this.height / FLOW_GROUP)] as const;
    const m = this.flowM;
    pass.setPipeline(takes);
    for (let strain = 0; strain < flow.strains; strain++) {
      const read = [this.params, at(flow.uniforms, strain), null, null, at(flow.memoryViews, strain)[m]];
      const between = [null, null, null, null, null, null, null, null];
      const resources = [...read, ...between, sinks.rates, sinks.state, at(sinks.takeViews, strain)];
      // The group holds a block and a memory of the flow and the buffers of the sinks: dropFlow() and dropSinks()
      // forget it.
      pass.setBindGroup(0, this.bind(`flowTakes${strain}-${m}-sinks`, takes, resources));
      pass.dispatchWorkgroups(...groups);
    }
  }

  /**
   * For tests: the sink rate of every cell for a strain (Sim.readSinks()), with a minus sign where the cell was a sink
   * in the last step. Only zeros while the rules of stage 4 do not run, and for a strain that the settings do not hold.
   */
  async readSinks(strain = 0): Promise<Float32Array> {
    const n = this.width * this.height;
    if (!this.sinks || strain >= this.sinks.strains) return new Float32Array(n);
    const all = new Float32Array(await readBuffer(this.device, this.sinks.rates));
    return all.slice(strain * n, (strain + 1) * n);
  }

  /** For tests: the sums of each strain of the last step, R low, R high, C and N (Sim.readSinkSums()). */
  async readSinkSums(): Promise<Uint32Array> {
    if (!this.sinks) return new Uint32Array(SINK_SUM_WORDS * flowStrains(this.settings));
    return new Uint32Array(await readBuffer(this.device, this.sinks.sums));
  }

  /** For tests: the state of each strain of the last step, SINK_STATE_LANES floats (Sim.readSinkState()). */
  async readSinkState(): Promise<Float32Array> {
    if (!this.sinks) return new Float32Array(SINK_STATE_LANES * flowStrains(this.settings));
    const all = new Float32Array(await readBuffer(this.device, this.sinks.state));
    return all.slice(0, SINK_STATE_LANES * this.sinks.strains);
  }

  /**
   * For tests: replaces the state of each strain, SINK_STATE_LANES floats per strain as readSinkState() returns them,
   * while the rules of stage 4 run (Sim.writeSinkState()).
   */
  writeSinkState(data: Float32Array) {
    if (!territoryOn(this.settings)) return;
    const sinks = this.ensureSinks();
    this.device.queue.writeBuffer(sinks.state, 0, data.subarray(0, SINK_STATE_LANES * sinks.strains));
  }

  /**
   * For tests: the keys of the births that the flux pays of the last growth step (Sim.readPaidKeys()), one float per
   * agent by its id, paid.ts NO_KEY for an agent without a key. Empty while the rules of stage 4 do not run.
   */
  async readPaidKeys(): Promise<Float32Array> {
    if (!this.sinks) return new Float32Array(0);
    const all = new Float32Array(await readBuffer(this.device, this.sinks.state));
    return all.slice(PAID_KEYS_BYTE / 4, PAID_KEYS_BYTE / 4 + this.agents);
  }

  /** For tests: the counts of the last step that settle the budget (Sim.readPaidCounts(); ADR 0100). */
  async readPaidCounts(): Promise<Uint32Array> {
    const strains = flowStrains(this.settings);
    if (!this.sinks) return new Uint32Array(PAID_COUNT_LANES * strains);
    const all = new Uint32Array(await readBuffer(this.device, this.sinks.state));
    return all.slice(PAID_COUNTS_BYTE / 4, PAID_COUNTS_BYTE / 4 + PAID_COUNT_LANES * this.sinks.strains);
  }

  /** For tests: replaces the sink rates of a strain, one float per cell (Sim.writeSinks()), while the rules run. */
  writeSinks(data: Float32Array, strain = 0) {
    if (!territoryOn(this.settings)) return;
    const sinks = this.ensureSinks();
    if (strain >= sinks.strains) return;
    this.device.queue.writeBuffer(sinks.rates, strain * this.width * this.height * 4, data);
  }

  /**
   * The start territory (Sim.addTerritory(); territory.wgsl `addDisc`): the open cells within `radius` cells of
   * (x, y) join the territory of `strain`. Nothing while the rules of stage 4 do not run.
   */
  addTerritory(strain: number, x: number, y: number, radius: number) {
    if (!territoryOn(this.settings)) return;
    const territory = this.ensureTerritory();
    const t = this.territoryT;
    this.writeParams();
    this.device.queue.writeBuffer(territory.disc, 0, new Float32Array([x, y, radius, strain]));
    const add = this.kernels.territoryPasses().addDisc;
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(add);
    const resources = [this.params, null, this.env, null, territory.views[t], territory.views[flip(t)]];
    pass.setBindGroup(0, this.bind(`terrDisc${t}`, add, [...resources, null, territory.disc]));
    pass.dispatchWorkgroups(...this.territoryGroups);
    pass.end();
    this.device.queue.submit([enc.finish()]);
    this.territoryT = flip(t);
  }

  /** For tests and measurements: the territory, one byte per cell (Sim.readTerritory()). */
  async readTerritory(): Promise<Uint8Array> {
    const cells = new Uint8Array(this.width * this.height);
    if (!this.territory) return cells;
    // A texel holds the bytes of its 4 cells in their order.
    const bytes = await readPixels(this.device, at(this.territory.textures, this.territoryT));
    const row = Math.ceil(this.width / 4) * 4;
    for (let y = 0; y < this.height; y++) cells.set(bytes.subarray(y * row, y * row + this.width), y * this.width);
    return cells;
  }

  /** For tests: the owners of the last step, one byte per cell (Sim.readOwners()). */
  async readOwners(): Promise<Uint8Array> {
    if (!this.territory) return new Uint8Array(this.width * this.height);
    const bytes = new Uint8Array(await readBuffer(this.device, this.territory.owners));
    return bytes.slice(0, this.width * this.height);
  }

  /** For tests: replaces the territory, one byte per cell (Sim.writeTerritory()), while the rules of stage 4 run. */
  writeTerritory(data: Uint8Array) {
    if (!territoryOn(this.settings)) return;
    const territory = this.ensureTerritory();
    const row = Math.ceil(this.width / 4) * 4;
    const padded = new Uint8Array(row * this.height);
    for (let y = 0; y < this.height; y++) padded.set(data.subarray(y * this.width, (y + 1) * this.width), y * row);
    const texture = at(territory.textures, this.territoryT);
    this.device.queue.writeTexture({ texture }, padded, { bytesPerRow: row }, [row / 4, this.height]);
  }

  /** The repellent of slime spreads, decays, and gets what every cell with slime gives off (repel.wgsl, ADR 0134). */
  private encodeRepel(pass: GPUComputePassEncoder, repel: NonNullable<Simulation['repel']>) {
    const { now, views } = repel;
    const next = flip(now);
    const pipeline = this.kernels.repel();
    pass.setPipeline(pipeline);
    const resources = [this.params, views[now], views[next], this.env, this.ensureSlime().stamps];
    pass.setBindGroup(0, this.bind(`repelPass${now}`, pipeline, resources));
    const groups = [this.width, this.height].map((n) => Math.ceil(n / SLIME_GROUP));
    pass.dispatchWorkgroups(groups[0] ?? 0, groups[1] ?? 0);
    repel.now = next;
  }

  /**
   * The pass of the stamps after the diffusion of a step (slime.wgsl, ADR 0055): a cell that holds plasm gets the
   * stamp of the step. `trail`: the texture that holds the trail after the step, as the flow reads it (encodeFlow()).
   */
  private encodeSlime(pass: GPUComputePassEncoder, trail: Bit) {
    this.stamped = true;
    const stamp = this.kernels.slime();
    pass.setPipeline(stamp);
    const field = this.ensureSlime();
    const resources = [this.params, this.trailViews[trail], field.stamps, field.amounts, field.fronts];
    pass.setBindGroup(0, this.bind(`slime${trail}`, stamp, resources));
    pass.dispatchWorkgroups(Math.ceil(this.width / SLIME_GROUP), Math.ceil(this.height / SLIME_GROUP));
  }

  /**
   * The flow in the tubes after the diffusion of a step (flow.wgsl, ADR 0029): the update of the memory from the
   * pressure and the trail of this step, then the pressure iterations on the new conductivity. `trail`: the texture
   * that holds the trail after the step. Once per strain, each with its own layers and its own block (ADR 0031): the
   * passes of a strain read no state of another strain.
   */
  private encodeFlow(
    pass: GPUComputePassEncoder,
    flow: FlowState,
    trail: Bit,
    stage4?: { territory: TerritoryState; sinks: SinkState },
  ) {
    // While the rules of stage 4 run, the update and the pressure that take the sinks (flow.wgsl `//#if TERRITORY`, ADR
    // 0070): they bind the state of the sinks, and the pressure their rates. Their groups hold buffers of the sinks:
    // dropSinks() forgets them. Over 8 neighbours (`//#if EIGHT`, ADR 0086), the update and the pressure of that
    // variant: the key of a group names it, since a group of an 'auto' layout belongs to its pipeline.
    const eight = flowEight(this.settings);
    // With a supply from the foods (`//#if SUPPLY`, ADR 0132) the update that writes it.
    const supply = supplyRules(this.settings);
    const { solver } = flow;
    const passes = this.kernels.flowPortSet().get();
    const solving = solver ? this.kernels.flowJoinedSet(supply).get() : undefined;
    const iterating = solving ? undefined : this.kernels.flowUpdateSet(stage4 !== undefined, eight, supply).get();
    const taking = stage4 ? [null, null, stage4.sinks.rates, stage4.sinks.state] : [];
    const taken = `${stage4 ? '-sinks' : ''}${solver ? '-joined' : eight ? '-e8' : ''}${supply.length > 0 ? `-${supply.join('-')}` : ''}`;
    const groups = [Math.ceil(this.width / FLOW_GROUP), Math.ceil(this.height / FLOW_GROUP)] as const;
    const [m, next] = [this.flowM, flip(this.flowM)];
    let p = this.flowP;
    // The port of every site and strain, from the memory before the step (flow.wgsl `blocks` and `sites`): one
    // invocation per block of the list of cells and strain, then a workgroup per site and strain. The block of the
    // first strain has the sites of all.
    const { cells, hits, blocks } = this.siteCells(flow);
    const uniform = at(flow.uniforms, 0);
    pass.setPipeline(passes.blocks);
    pass.setBindGroup(
      0,
      this.bind(`flowSitesBlocks${m}`, passes.blocks, [
        ...[this.params, uniform, null, this.env, null, null, null, null, null, cells],
        ...[null, at(flow.memoryArrays, m), hits],
      ]),
    );
    pass.dispatchWorkgroups(Math.ceil(blocks / 64), flow.lists);
    pass.setPipeline(passes.sites);
    pass.setBindGroup(
      0,
      this.bind('flowSitesPorts', passes.sites, [
        ...[null, uniform, null, null, null, null, null, null, null, cells],
        ...[flow.ports, null, hits],
      ]),
    );
    pass.dispatchWorkgroups(FLOW_SITES, flow.lists);
    for (let strain = 0; strain < flow.strains; strain++) {
      const [uniform, memory] = [at(flow.uniforms, strain), at(flow.memoryViews, strain)];
      if (solver && solving) {
        this.encodeSolver(pass, flow, solver, solving, strain, trail, taken);
        continue;
      }
      if (!iterating) continue;
      const pressure = at(flow.pressureViews, strain);
      p = this.flowP;
      pass.setPipeline(iterating.update);
      pass.setBindGroup(
        0,
        this.bind(`flowUpdate${strain}-${m}${p}${trail}${taken}`, iterating.update, [
          this.params,
          uniform,
          this.trailViews[trail],
          this.env,
          memory[m],
          memory[next],
          at(pressure, p),
          null,
          null,
          null,
          flow.ports,
          // The update reads only the state: whether the front took flux in the step before.
          ...(stage4 ? [null, null, null, stage4.sinks.state] : []),
        ]),
      );
      pass.dispatchWorkgroups(...groups);
      // While the rules of stage 4 run, the sinks of the strain from its memory after the update (ADR 0069).
      if (stage4) this.encodeSinks(pass, stage4, strain, uniform, memory[next], flow.ports, groups);
      for (let i = 0; i < FLOW_ITERATIONS; i++) {
        // The first two iterations take the pressure of the reference cell off (flow.wgsl RECENTRE).
        const pipeline = at(iterating.pressure, Math.min(i, 2) === 2 ? 0 : i + 1);
        const [before, out] = [(p + 2) % 3, (p + 1) % 3];
        pass.setPipeline(pipeline);
        pass.setBindGroup(
          0,
          this.bind(`flowPressure${strain}-${Math.min(i, 2)}${next}${p}${taken}`, pipeline, [
            this.params,
            uniform,
            null,
            this.env,
            memory[next],
            null,
            at(pressure, p),
            at(pressure, before),
            at(pressure, out),
            null,
            flow.ports,
            ...taking,
          ]),
        );
        pass.dispatchWorkgroups(...groups);
        p = out;
      }
    }
    this.flowM = next;
    this.flowP = p;
  }

  /**
   * The flow of a strain in a step with the joined rules (flow.wgsl `//#if JOINED`, ADR 0143): the update from the flux of
   * the step before, the blocks at work, the roots of the conductances, then the iterations, two in a pass. `rules` names
   * the variant in the keys of the groups.
   */
  private encodeSolver(
    pass: GPUComputePassEncoder,
    flow: FlowState,
    solver: SolverState,
    k: JoinedFlow,
    strain: number,
    trail: Bit,
    rules: string,
  ) {
    const { marks, order } = solver;
    const [m, next] = [this.flowM, flip(this.flowM)];
    const uniform = at(flow.uniforms, strain);
    const [memory, pressure, flux] = [
      at(flow.memoryViews, strain),
      at(solver.pressure, strain),
      at(solver.flux, strain),
    ];
    const [roots, smell] = [at(solver.roots, strain), at(solver.smellViews, strain)];
    const now = memory[next];
    /** Sets a pass and its parts by their binding. */
    const set = (name: string, pipeline: GPUComputePipeline, parts: Record<number, GPUBuffer | GPUTextureView>) => {
      const list = Array.from({ length: 25 }, (_, binding) => parts[binding] ?? null);
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, this.bind(`flow${name}${strain}-${m}${rules}`, pipeline, list));
    };
    const groups = [Math.ceil(this.width / FLOW_GROUP), Math.ceil(this.height / FLOW_GROUP)] as const;
    const trailView = this.trailViews[trail];
    const block = { 0: this.params, 1: uniform };
    const from = { 2: trailView, 3: this.env, 4: memory[m], 5: now, 10: flow.ports, 18: flux[0] };
    set('Smelling', k.smelling, { ...block, 10: flow.ports, 16: pressure[0] });
    pass.dispatchWorkgroups(1);
    set(`Update${trail}`, k.update, { ...block, ...from, 23: smell[m], 24: smell[next] });
    pass.dispatchWorkgroups(...groups);
    set('Reset', k.reset, { 22: order });
    pass.dispatchWorkgroups(1);
    set('Find', k.find, { 0: this.params, 4: now, 21: marks });
    pass.dispatchWorkgroups(...groups);
    set('Gather', k.gather, { ...block, 21: marks, 22: order });
    // One invocation per block.
    pass.dispatchWorkgroups(...(groups.map((n) => Math.ceil(n / FLOW_GROUP)) as [number, number]));
    const links = { 3: this.env, 4: now, 17: pressure[0], 19: flux[0], 20: roots, 21: marks, 22: order };
    set('Links', k.links, { ...block, ...links, 23: smell[next] });
    pass.dispatchWorkgroupsIndirect(order, 12);
    // The number of passes is even, so the first copy holds the state after the step.
    for (let i = 0; i < JOINED.iterations / 2; i++) {
      const [a, b] = i % 2 === 0 ? ([0, 1] as const) : ([1, 0] as const);
      const copies = { 16: pressure[a], 17: pressure[b], 18: flux[a], 19: flux[b] };
      const pipeline = i === 0 ? k.solveFirst : k.solve;
      const name = i === 0 ? 'SolveFirst' : i % 2 === 0 ? 'SolveThere' : 'SolveBack';
      set(name, pipeline, { ...block, 4: now, 10: flow.ports, ...copies, 20: roots, 22: order });
      pass.dispatchWorkgroupsIndirect(order, 0);
    }
  }

  /**
   * Growth and shrinkage after the moves of a test step (growth.wgsl, ADR 0025), in `pass`, which settle ended. The
   * occupancy after the moves (current, from settle) gives the window counts and the empty cells. The births need
   * the alive count and the occupancy anew: the pass ends for their clears, and a new one returns, for the diffusion.
   * The occupancy at the start of the step holds the one after this step then.
   */
  private encodeGrowth(
    enc: GPUCommandEncoder,
    pass: GPUComputePassEncoder,
    g: GrowthBuffers,
    grow: boolean,
    flowMemory: GPUTextureView | null,
    flowUniform: GPUBuffer | null,
    territory: GPUTextureView | null,
    sinks: SinkState | undefined,
  ) {
    // With the flow in the tubes, the passes in which an agent on a starved cell does not divide and no child is born
    // onto one (growth.wgsl `//#if FLOW`, ADR 0029 and ADR 0053): they read the flow memory that the agent passes of
    // the step read. With the rules of stage 4 also the territory that they read (`//#if TERRITORY`, ADR 0068), and the
    // sink rates and the state of the sinks for the births that the flux pays (ADR 0071): their groups hold buffers of
    // the sinks, which dropSinks() forgets with the key.
    const flow = flowMemory !== null;
    const paid = territory !== null && sinks !== undefined;
    // With the rules of ADR 0132 no child in the light, and none far from the supply.
    const rules = doorRules(this.settings);
    const k = this.kernels.growth(flow, territory !== null, rules);
    // What the pipelines and the resources depend on, for the keys of the groups: a group belongs to its pipeline.
    const flowKey = flow ? `flow${this.flowM}${territory ? `terr${this.territoryT}${paid ? '-sinks' : ''}` : ''}` : '';
    const f = `${flowKey}${rules.join('')}`;
    const a = this.agentParity;
    const moved = this.occParity;
    const after = this.ensureCollision().occ[moved];
    const next = this.ensureCollision().occ[flip(moved)];
    const cellGroups = this.cellGroups;
    const resources = [
      this.params,
      this.agentBuffer,
      this.env,
      after,
      this.counts,
      g.rows,
      g.windows,
      g.claims,
      g.births,
      g.cellSums,
      g.dead,
      g.deadSums,
      next,
      this.stats,
    ];
    // An 'auto' layout holds only the bindings that its entry point uses (GROWTH_BINDINGS).
    const used = (name: keyof GrowthKernels, extra: GPUBuffer | null = null) => {
      const bindings = [
        ...GROWTH_BINDINGS[name],
        ...(flow ? GROWTH_FLOW_BINDINGS[name] : []),
        ...(territory ? GROWTH_TERRITORY_BINDINGS[name] : []),
      ].filter((b) => !territory || !(GROWTH_TERRITORY_UNUSED[name] ?? []).includes(b));
      const stage4 = [flowMemory, flowUniform, territory, sinks?.rates ?? null, sinks?.state ?? null];
      return [...resources, extra, ...stage4].map((r, i) => (bindings.includes(i) ? r : null));
    };
    const run = (name: keyof GrowthKernels, groups: [number, number]) => {
      const pipeline = k[name];
      if (!pipeline) throw new Error(`No pass ${name} of growth`);
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, this.bind(`grow-${name}${a}${moved}${f}`, pipeline, used(name)));
      pass.dispatchWorkgroups(...groups);
    };
    run('rowSums', cellGroups);
    run('windowSums', cellGroups);
    run('test', this.groups);
    if (grow) {
      // The rank of the births that the flux pays, after the keys of `test` (ADR 0071); then the parents of Jones' rule
      // that the budget pays (ADR 0100).
      if (paid) run('rank', this.groups);
      if (paid) run('jones', this.groups);
      run('win', this.groups);
      const build = (name: 'buildCells' | 'buildDead', n: number) => {
        const pipeline = k[name];
        pass.setPipeline(pipeline);
        pyramidLevels(n).forEach((size, i) => {
          const level = g.levels[i + 1];
          if (!level) throw new Error(`No uniform for pyramid level ${i + 1}`);
          pass.setBindGroup(0, this.bind(`grow-${name}${i + 1}${f}`, pipeline, used(name, level)));
          pass.dispatchWorkgroups(...this.groupsFor(size));
        });
      };
      build('buildCells', this.width * this.height);
      build('buildDead', this.agents);
    }
    pass.end();
    enc.clearBuffer(this.stats);
    enc.clearBuffer(next);
    const after2 = enc.beginComputePass();
    after2.setPipeline(k.birth);
    after2.setBindGroup(0, this.bind(`grow-birth${a}${moved}${f}`, k.birth, used('birth')));
    after2.dispatchWorkgroups(...this.groups);
    this.occParity = flip(moved);
    return after2;
  }

  /** Workgroups of 256 for `n` invocations, in two dimensions beyond the limit of one (as `groups`). */
  private groupsFor(n: number): [number, number] {
    const groups = Math.max(1, Math.ceil(n / GROUP));
    const x = Math.min(groups, this.device.limits.maxComputeWorkgroupsPerDimension);
    return [x, Math.ceil(groups / x)];
  }

  /** Workgroups of 256 for one invocation per cell (growth.wgsl box sums). */
  private get cellGroups(): [number, number] {
    return this.groupsFor(this.width * this.height);
  }

  /** The buffers of growth and shrinkage, at their first use while growth is on (ADR 0025). */
  private ensureGrowth(): GrowthBuffers {
    if (!this.growth) {
      const { STORAGE, COPY_SRC, COPY_DST, UNIFORM } = GPUBufferUsage;
      const cells = this.width * this.height;
      const make = (size: number, usage = STORAGE | COPY_SRC | COPY_DST) =>
        this.device.createBuffer({ size: Math.max(16, size), usage });
      const sum = (n: number) => pyramidLevels(n).reduce((t, m) => t + m, 0);
      const top = Math.max(pyramidLevels(cells).length, pyramidLevels(this.agents).length);
      const levels = Array.from({ length: top + 1 }, (_, k) => {
        const b = make(16, UNIFORM | COPY_DST);
        this.device.queue.writeBuffer(b, 0, new Uint32Array([k, 0, 0, 0]));
        return b;
      });
      this.growth = {
        rows: make(cells * 8),
        windows: make(cells * 8),
        claims: make(cells * 4),
        births: make(cells * 8),
        cellSums: make(sum(cells) * 16),
        dead: make(this.agents * 4),
        deadSums: make(sum(this.agents) * 4),
        levels,
      };
    }
    return this.growth;
  }

  /**
   * For tests: the agents in the growth and the shrinkage window around each cell (2 per cell), as the last step
   * that tested growth or shrinkage counted them after its moves. Empty before such a step.
   */
  async readWindows(): Promise<Uint32Array> {
    return this.growth ? new Uint32Array(await readBuffer(this.device, this.growth.windows)) : new Uint32Array(0);
  }

  /**
   * Counting sort of the agents by 8 × 8 tile of their cell (sort.wgsl), from the current agent buffer into
   * the other one, which then becomes current. The tiles buffer must be cleared before the pass.
   */
  private encodeSort(pass: GPUComputePassEncoder) {
    const k = this.kernels.sort;
    const a = this.agentParity;
    const [from, to] = [this.agentBuffers[a], this.agentBuffers[flip(a)]];
    pass.setPipeline(k.countTiles);
    pass.setBindGroup(0, this.bind(`countTiles${a}`, k.countTiles, [this.params, from, null, this.tiles]));
    pass.dispatchWorkgroups(...this.groups);
    pass.setPipeline(k.scanTiles);
    pass.setBindGroup(0, this.bind('scanTiles', k.scanTiles, [this.params, null, null, this.tiles]));
    pass.dispatchWorkgroups(1);
    pass.setPipeline(k.scatter);
    pass.setBindGroup(0, this.bind(`scatter${a}`, k.scatter, [this.params, from, to, this.tiles]));
    pass.dispatchWorkgroups(...this.groups);
    this.agentParity = flip(a);
  }

  /** `q`: the occupancy buffer that holds the agents per cell after this step's moves (diffuse.wgsl COVERED). */
  private diffuseBind(p: Bit, q: Bit) {
    const key = `diffuse${p}${q}${+this.scentless}`;
    let g = this.bindCache.get(key);
    if (!g) {
      // While the scent holds only zeros, the pass reads them from one texel and writes zeros (`scentless`).
      const scentIn = this.scentless ? this.noScentView : this.scentViews[p];
      const views = [this.trailViews[p], scentIn, this.trailViews[flip(p)], this.scentViews[flip(p)]];
      const occ = this.ensureCollision().occ[q];
      g = this.device.createBindGroup({
        layout: this.kernels.diffuseLayout,
        entries: [this.params, ...views, this.env, this.counts, occ].map((r, binding) => entry(binding, r)),
      });
      this.bindCache.set(key, g);
    }
    return g;
  }

  /** Bind group from a list where index = binding; `null` skips a binding. Cached by key. */
  private bind(key: string, pipeline: GPUComputePipeline, resources: (GPUBuffer | GPUTextureView | null)[]) {
    let g = this.bindCache.get(key);
    if (!g) {
      const entries = resources.flatMap((r, binding) => (r ? [entry(binding, r)] : []));
      g = this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries });
      this.bindCache.set(key, g);
    }
    return g;
  }

  private ensureCollision() {
    if (!this.collision) {
      const size = this.width * this.height * 4;
      const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
      const make = () => this.device.createBuffer({ size, usage });
      this.collision = { occ: [make(), make()], claims: make() };
    }
    return this.collision;
  }

  private rebuildOccupancy() {
    const col = this.ensureCollision();
    const target = col.occ[flip(this.occParity)];
    this.writeParams();
    const enc = this.device.createCommandEncoder();
    enc.clearBuffer(target);
    const pass = enc.beginComputePass();
    pass.setPipeline(this.kernels.occupy);
    pass.setBindGroup(
      0,
      this.device.createBindGroup({
        layout: this.kernels.occupy.getBindGroupLayout(0),
        entries: [entry(0, this.params), entry(1, this.agentBuffer), entry(9, target)],
      }),
    );
    pass.dispatchWorkgroups(...this.groups);
    pass.end();
    this.device.queue.submit([enc.finish()]);
    this.occParity = flip(this.occParity);
  }
}

function entry(binding: number, r: GPUBuffer | GPUTextureView): GPUBindGroupEntry {
  return { binding, resource: r instanceof GPUBuffer ? { buffer: r } : r };
}

/**
 * The bindings that each pass of growth.wgsl uses: the 'auto' layout of its pipeline holds only these. `rank` runs
 * only with the rules of stage 4.
 */
export const GROWTH_BINDINGS: Record<keyof GrowthKernels, readonly number[]> = {
  rowSums: [0, 3, 5],
  windowSums: [0, 5, 6],
  test: [0, 1, 2, 3, 4, 6, 7],
  rank: [0, 1, 2, 3, 4, 6, 7, 10],
  jones: [0, 1, 2, 3, 4, 6, 7, 10],
  win: [0, 1, 2, 3, 4, 6, 7, 8, 10],
  buildCells: [0, 8, 9, 14],
  buildDead: [0, 10, 11, 14],
  birth: [0, 1, 8, 9, 10, 11, 12, 13],
};

/**
 * The bindings that a pass of growth.wgsl uses in addition with the flow in the tubes (`//#if FLOW`): the flow memory
 * and the uniform block of the flow, in the passes that decide who divides.
 */
export const GROWTH_FLOW_BINDINGS: Record<keyof GrowthKernels, readonly number[]> = {
  rowSums: [],
  windowSums: [],
  test: [15, 16],
  rank: [15, 16],
  jones: [15, 16],
  win: [15, 16],
  buildCells: [],
  buildDead: [],
  birth: [],
};

/**
 * The bindings that a pass of growth.wgsl uses in addition while the rules of stage 4 run (`//#if TERRITORY`): the
 * territory, in the passes that pick the cell of a child; the sink rates and the state of the sinks with the counts
 * and the keys of the paid births, in `test` and `rank` (ADR 0071), and the counts in `jones` and `birth` (ADR 0100).
 */
export const GROWTH_TERRITORY_BINDINGS: Record<keyof GrowthKernels, readonly number[]> = {
  rowSums: [],
  windowSums: [],
  test: [17, 18, 19],
  rank: [17, 19],
  jones: [17, 19],
  win: [17],
  buildCells: [],
  buildDead: [],
  birth: [19],
};

/**
 * The bindings that a pass of growth.wgsl no longer uses while the rules of stage 4 run: `test` claims no cell then,
 * because every parent of Jones' rule waits for the budget (ADR 0100).
 */
export const GROWTH_TERRITORY_UNUSED: Partial<Record<keyof GrowthKernels, readonly number[]>> = { test: [7] };

/** The passes of growth and shrinkage (growth.wgsl, ADR 0025). `rank`: only with the rules of stage 4 (ADR 0071). */
interface GrowthKernels {
  rowSums: GPUComputePipeline;
  windowSums: GPUComputePipeline;
  test: GPUComputePipeline;
  rank?: GPUComputePipeline;
  jones?: GPUComputePipeline;
  win: GPUComputePipeline;
  buildCells: GPUComputePipeline;
  buildDead: GPUComputePipeline;
  birth: GPUComputePipeline;
}

/** The passes of the territory (territory.wgsl, ADR 0068). */
interface TerritoryKernels {
  fillOwners: GPUComputePipeline;
  push: GPUComputePipeline;
  addDisc: GPUComputePipeline;
}

/** The passes of the sinks (sinks.wgsl, ADR 0069). */
interface SinkKernels {
  sinks: GPUComputePipeline;
  state: GPUComputePipeline;
}

/** `advance` (move) and `claim`, the agent passes that steer. */
interface Steering {
  move: GPUComputePipeline;
  claim: GPUComputePipeline;
}

/**
 * The agent passes with the flow in the tubes (Kernels.flowing()): `settle` places agents by the flow too. `pay`: with
 * the rules of stage 4, the respawns that the budget pays, and `reborn`, which counts those that came to life (ADR
 * 0100).
 */
interface Flowing extends Steering {
  settle: GPUComputePipeline;
  pay?: GPUComputePipeline;
  reborn?: GPUComputePipeline;
}

/** The passes of the ports of the flow in the tubes (flow.wgsl). */
interface FlowPorts {
  blocks: GPUComputePipeline;
  sites: GPUComputePipeline;
}

/** The passes of the picture of the tubes (tubes.wgsl, ADR 0034). The stream of the grains is apart (ADR 0095). */
interface TubeKernels {
  roots: GPUComputePipeline;
  picture: GPUComputePipeline;
}

/** The passes that measure the clearance of the tiles from the walls (walls.wgsl, Kernels.clearance()). */
interface Clearance {
  markWalls: GPUComputePipeline;
  measureClearance: GPUComputePipeline;
}

/** The descriptors of a set of compute pipelines, in the shape of the set: one pipeline by name, or a list of them. */
type Descriptors<T> = {
  [K in keyof T]: T[K] extends readonly GPUComputePipeline[]
    ? GPUComputePipelineDescriptor[]
    : GPUComputePipelineDescriptor;
};

/** One pipeline as a set: the passes that come alone. */
interface One {
  pipeline: GPUComputePipeline;
}

/**
 * A set of compute pipelines that a start, a step, a stroke or a frame runs (ADR 0105). get() gives the pipelines. If
 * nothing built them yet, it builds them now, without waiting: the queue, not the page, then waits for the compiler
 * before the first pass that uses them (ADR 0049), and the compiler builds them one after another. prepare() builds
 * them ahead of their use, with createComputePipelineAsync: the compiler builds all the sets that one prepare() of a
 * simulation asks for at once, and frames go on meanwhile. The pipelines are the same in both ways.
 */
export class PipelineSet<T> {
  private value: T | undefined;
  private building: Promise<void> | undefined;
  private described: Descriptors<T> | undefined;

  constructor(
    private readonly device: GPUDevice,
    private readonly describe: () => Descriptors<T>,
  ) {}

  /** Whether the pipelines are built. */
  get ready(): boolean {
    return this.value !== undefined;
  }

  /** The pipelines; built now if prepare() has not built them yet. */
  get(): T {
    this.value ??= build(this.descriptors(), (d) => this.device.createComputePipeline(d));
    return this.value;
  }

  /**
   * Builds the pipelines without blocking; resolves when they are built. A failed build rejects, and get() then builds
   * them in the old way, which reports the error to the device as before.
   */
  prepare(): Promise<void> {
    if (this.value) return Promise.resolve();
    this.building ??= buildAsync(this.descriptors(), (d) => this.device.createComputePipelineAsync(d)).then((v) => {
      this.value ??= v;
    });
    return this.building;
  }

  private descriptors(): Descriptors<T> {
    this.described ??= this.describe();
    return this.described;
  }
}

type Described = Record<string, GPUComputePipelineDescriptor | GPUComputePipelineDescriptor[]>;

/** The pipelines of a set from their descriptors, in the shape of the set. */
function build<T>(d: Descriptors<T>, make: (d: GPUComputePipelineDescriptor) => GPUComputePipeline): T {
  const entries = Object.entries(d as Described).map(([name, v]) => [name, Array.isArray(v) ? v.map(make) : make(v)]);
  return Object.fromEntries(entries) as T;
}

/** As build(), with the pipelines built in parallel. */
async function buildAsync<T>(
  d: Descriptors<T>,
  make: (d: GPUComputePipelineDescriptor) => Promise<GPUComputePipeline>,
): Promise<T> {
  const entries = await Promise.all(
    Object.entries(d as Described).map(async ([name, v]) => [
      name,
      Array.isArray(v) ? await Promise.all(v.map(make)) : await make(v),
    ]),
  );
  return Object.fromEntries(entries) as T;
}

/** The passes of the start (init.wgsl). */
interface Starts {
  init: GPUComputePipeline;
  claimStart: GPUComputePipeline;
  settleStart: GPUComputePipeline;
}

/** The passes of the counting sort of the agents by tile (sort.wgsl). */
type Sorting = Record<'countTiles' | 'scanTiles' | 'scatter', GPUComputePipeline>;

/** The passes of the flow with the joined rules (flow.wgsl `//#if JOINED`); `solveFirst` has RECENTRE = 1. */
type JoinedFlow = Record<
  'smelling' | 'update' | 'reset' | 'find' | 'gather' | 'links' | 'solveFirst' | 'solve',
  GPUComputePipeline
>;

/**
 * The update and the pressure iteration by RECENTRE (0, 1, 2) of a variant of the flow (flow.wgsl), and `takes` with the
 * sinks.
 */
interface FlowUpdate {
  update: GPUComputePipeline;
  pressure: GPUComputePipeline[];
  takes?: GPUComputePipeline;
}

/**
 * Compiled pipelines, shared by every Simulation on one device. Every pass is built at its first use, as a set of
 * PipelineSet, or ahead of it by prepare() (ADR 0049, ADR 0105): Simulation.create() waits for the passes of the start
 * and the brush, and Simulation.prepare() asks for the passes of the steps of its settings.
 */
class Kernels {
  /** Per device, by the sources of the agent and diffusion passes. */
  private static readonly cache = new WeakMap<GPUDevice, Map<string, Promise<Kernels>>>();
  /** Every set by its name and its variant: a set is built once, whoever asks for it first. */
  private readonly sets = new Map<string, PipelineSet<unknown>>();
  /** The modules with blocks of variant.ts, by the file and the names: the agents, growth, the diffusion, the flow … */
  private readonly modules = new Map<string, GPUShaderModule>();

  private constructor(
    readonly diffuseLayout: GPUBindGroupLayout,
    readonly paintLayout: GPUBindGroupLayout,
    private readonly device: GPUDevice,
    private readonly agents: GPUShaderModule,
    private readonly walls: GPUShaderModule,
    private readonly diffuseModule: GPUShaderModule,
    private readonly startModule: GPUShaderModule,
    private readonly brush: GPUShaderModule,
    private readonly sortModule: GPUShaderModule,
    private readonly agentsSource: string,
    private readonly diffuseSource: string,
  ) {}

  /** Builds the sets without blocking; resolves when all are built (PipelineSet.prepare()). */
  prepare(sets: readonly PipelineSet<unknown>[]): Promise<void> {
    return Promise.all(sets.map((s) => s.prepare())).then(() => undefined);
  }

  /** The set of this name, made at the first ask. */
  private set<T>(name: string, describe: () => Descriptors<T>): PipelineSet<T> {
    let s = this.sets.get(name) as PipelineSet<T> | undefined;
    if (!s) {
      s = new PipelineSet(this.device, describe);
      this.sets.set(name, s);
    }
    return s;
  }

  /** A compute pipeline of an entry point of `module` with the layout of its bindings ('auto'). */
  private auto(module: GPUShaderModule, entryPoint: string, constants: Record<string, number> = {}) {
    return { layout: 'auto' as const, compute: { module, entryPoint, constants } };
  }

  /**
   * The start passes (init.wgsl). `capacity`: for a capacity above the start population, the ones that start only the
   * first agents of each strain (CAPACITY, ADR 0025), else the ones of the code before. The scenes that grow start with
   * more capacity than agents, the start scene too.
   */
  startSet(capacity: boolean): PipelineSet<Starts> {
    return this.set<Starts>(`start${+capacity}`, () => {
      const constants = capacity ? { CAPACITY: 1 } : {};
      const d = (entryPoint: string) => this.auto(this.startModule, entryPoint, constants);
      return { init: d('init'), claimStart: d('claimStart'), settleStart: d('settleStart') };
    });
  }

  starts(capacity: boolean): Starts {
    return this.startSet(capacity).get();
  }

  /** The count of the alive agents of a start (init.wgsl `census`): every reset runs it. */
  censusSet(): PipelineSet<One> {
    return this.set<One>('census', () => ({ pipeline: this.auto(this.startModule, 'census') }));
  }

  get census(): GPUComputePipeline {
    return this.censusSet().get().pipeline;
  }

  /** The steering passes of the code before: without walls in the sensors, saturation and the flow (agents.wgsl). */
  steeringSet(): PipelineSet<Steering> {
    return this.set<Steering>('steering', () => ({
      move: this.auto(this.agents, 'advance'),
      claim: this.auto(this.agents, 'claim'),
    }));
  }

  steering(): Steering {
    return this.steeringSet().get();
  }

  /** The pass that settles the claims of collision mode without the flow (agents.wgsl `settle`), for every steering. */
  settleSet(): PipelineSet<One> {
    return this.set<One>('settle', () => ({ pipeline: this.auto(this.agents, 'settle') }));
  }

  get settle(): GPUComputePipeline {
    return this.settleSet().get().pipeline;
  }

  /** The count of the agents per cell after the moves without collisions, for covered food (agents.wgsl `occupy`). */
  occupySet(): PipelineSet<One> {
    return this.set<One>('occupy', () => ({ pipeline: this.auto(this.agents, 'occupy') }));
  }

  get occupy(): GPUComputePipeline {
    return this.occupySet().get().pipeline;
  }

  /** The pass that writes one agent (agents.wgsl `replace`): only tests write agents. */
  get replace(): GPUComputePipeline {
    return this.set<One>('replace', () => ({ pipeline: this.auto(this.agents, 'replace') })).get().pipeline;
  }

  /**
   * The paint pass of a brush stroke (paint.wgsl `paint`), with the layout that the outline pass shares: strokes pick
   * their brush and their boundary's parameters by dynamic offset (Simulation.paint).
   */
  paintSet(): PipelineSet<One> {
    return this.set<One>('paint', () => ({
      pipeline: {
        layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.paintLayout] }),
        compute: { module: this.brush, entryPoint: 'paint' },
      },
    }));
  }

  get paint(): GPUComputePipeline {
    return this.paintSet().get().pipeline;
  }

  /** The pass that holds the outlines to `env` after a change of boundary (paint.wgsl `refresh`). */
  get refresh(): GPUComputePipeline {
    return this.set<One>('refresh', () => ({ pipeline: this.auto(this.brush, 'refresh') })).get().pipeline;
  }

  /** The counting sort of the agents by tile (sort.wgsl). */
  sortSet(): PipelineSet<Sorting> {
    return this.set<Sorting>('sort', () => {
      const d = (entryPoint: string) => this.auto(this.sortModule, entryPoint);
      return { countTiles: d('countTiles'), scanTiles: d('scanTiles'), scatter: d('scatter') };
    });
  }

  get sort(): Sorting {
    return this.sortSet().get();
  }

  /**
   * The agent passes in which agents starve and come to life by the flow memory (agents.wgsl `//#if FLOW`, ADR 0029),
   * built at their first use: every scene but the ones with the flow runs without them. Their source holds the lines
   * of the flow; the source of every other agent pass is the one of the code before.
   */
  flowingSet(walls: boolean, saturate: boolean, territory = false): PipelineSet<Flowing> {
    return this.set<Flowing>(`flowing${+walls}${+saturate}${+territory}`, () => {
      // With the rules of stage 4, the source with the lines of the territory too (`//#if TERRITORY`, ADR 0068).
      const module = this.module(`agents ${territory ? 'FLOW TERRITORY' : 'FLOW'}`, () =>
        variant(this.agentsSource, territory ? ['FLOW', 'TERRITORY'] : ['FLOW']),
      );
      const constants = { ...(saturate ? { SATURATE: 1 } : {}), ...(walls ? { SENSE_WALLS: 1 } : {}) };
      const d = (entryPoint: string) => this.auto(module, entryPoint, constants);
      const passes = { move: d('advance'), claim: d('claim'), settle: d('settle') };
      return territory ? { ...passes, pay: d('pay'), reborn: d('reborn') } : passes;
    });
  }

  flowing(walls: boolean, saturate: boolean, territory = false): Flowing {
    return this.flowingSet(walls, saturate, territory).get();
  }

  /**
   * `advance` with thick trail and uneven steps (agents.wgsl `//#if THICK`, params.ts thickOn()), built at its first
   * use or by prepare(). `flow`: with the lines of the flow too. No `claim` and no `settle`: agents share cells there.
   */
  thickSet(walls: boolean, saturate: boolean, flow: boolean): PipelineSet<Pick<Steering, 'move'>> {
    return this.set<Pick<Steering, 'move'>>(`thick${+walls}${+saturate}${+flow}`, () => {
      const names = flow ? ['FLOW', 'THICK'] : ['THICK'];
      const module = this.module(`agents ${names.join(' ')}`, () => variant(this.agentsSource, names));
      const constants = { ...(saturate ? { SATURATE: 1 } : {}), ...(walls ? { SENSE_WALLS: 1 } : {}) };
      return { move: this.auto(module, 'advance', constants) };
    });
  }

  thick(walls: boolean, saturate: boolean, flow: boolean): Pick<Steering, 'move'> {
    return this.thickSet(walls, saturate, flow).get();
  }

  /**
   * The agent passes with the rules of ADR 0132 (agents.wgsl `//#if SHUT`, `//#if SUPPLY`), the joined rules (`//#if
   * TRAIL`, `//#if BACK`, ADR 0133) and slime that repels (`//#if REPEL`, ADR 0134; agent-rules.ts), and
   * with the lines of every other rule that runs beside them: the flow, the territory, or thick trail. Built at their
   * first use or by prepare(). Only `move` runs with thick trail, since agents share cells there.
   */
  ruledSet(
    rules: readonly AgentRule[],
    walls: boolean,
    saturate: boolean,
    flow: boolean,
    territory: boolean,
    thick: boolean,
  ): PipelineSet<Flowing> {
    const names = [
      ...(flow ? ['FLOW'] : []),
      ...(territory ? ['TERRITORY'] : []),
      ...(thick ? ['THICK'] : []),
      ...rules,
    ];
    return this.set<Flowing>(`ruled${+walls}${+saturate} ${names.join(' ')}`, () => {
      const module = this.module(`agents ${names.join(' ')}`, () => variant(this.agentsSource, names));
      const constants = { ...(saturate ? { SATURATE: 1 } : {}), ...(walls ? { SENSE_WALLS: 1 } : {}) };
      const d = (entryPoint: string) => this.auto(module, entryPoint, constants);
      const passes = { move: d('advance'), claim: d('claim'), settle: d('settle') };
      return territory ? { ...passes, pay: d('pay'), reborn: d('reborn') } : passes;
    });
  }

  ruled(...args: Parameters<Kernels['ruledSet']>): Flowing {
    return this.ruledSet(...args).get();
  }

  /** The passes of the ports of the flow (flow.wgsl `blocks` and `sites`): the same in every variant of the flow. */
  flowPortSet(): PipelineSet<FlowPorts> {
    return this.set<FlowPorts>('flowPorts', () => {
      const module = this.flowModule([]);
      return { blocks: this.auto(module, 'blocks'), sites: this.auto(module, 'sites') };
    });
  }

  /**
   * The update and the pressure of the flow (flow.wgsl). `sinks`: the ones that take the sinks of the rules of stage
   * 4 (`//#if TERRITORY`, ADR 0070), with `takes`: what the sink of each cell takes over its conductivity, for the
   * sensors of the next step (ADR 0075). `eight`: over 8 neighbours (`//#if EIGHT`, ADR 0086); `takes` reads no edge
   * and stays the one of the variant over 4. `supply`: the lines of the supply from the
   * foods (supply.ts supplyRules(), ADR 0132). Without the rules and over 4 neighbours the source is the one of the
   * code before, character for character.
   */
  flowUpdateSet(sinks: boolean, eight: boolean, supply: readonly DoorRule[] = []): PipelineSet<FlowUpdate> {
    return this.set<FlowUpdate>(`flowUpdate${+sinks}${+eight}${supply.join('')}`, () => {
      const module = this.flowModule([...(sinks ? ['TERRITORY'] : []), ...(eight ? ['EIGHT'] : []), ...supply]);
      const passes = {
        update: this.auto(module, 'update'),
        pressure: [0, 1, 2].map((RECENTRE) => this.auto(module, 'pressure', { RECENTRE })),
      };
      return sinks && !eight && supply.length === 0 ? { ...passes, takes: this.auto(module, 'takes') } : passes;
    });
  }

  /**
   * The update and the solver of the flow with the joined rules (flow.wgsl `//#if JOINED`, ADR 0143), always over 8
   * neighbours. `supply`: as in flowUpdateSet(). The rules of stage 4 never run with them.
   */
  flowJoinedSet(supply: readonly DoorRule[]): PipelineSet<JoinedFlow> {
    return this.set<JoinedFlow>(`flowJoined${supply.join('')}`, () => {
      const names = ['EIGHT', 'JOINED', ...supply];
      const module = this.module(`flow ${names.join(' ')}`, () => fluxWgsl + variant(flowWgsl, names));
      const d = (entryPoint: string) => this.auto(module, entryPoint);
      return {
        ...{
          smelling: d('smelling'),
          update: d('update'),
          reset: d('reset'),
          find: d('find'),
          gather: d('gather'),
          links: d('links'),
        },
        ...{ solveFirst: this.auto(module, 'solve', { RECENTRE: 1 }), solve: d('solve') },
      };
    });
  }

  /** What the sensors read of the sinks (flowUpdateSet(true, false) `takes`, ADR 0075). */
  takes(): GPUComputePipeline {
    const { takes } = this.flowUpdateSet(true, false).get();
    if (!takes) throw new Error('The flow with the sinks has no pass `takes`.');
    return takes;
  }

  /** The module of the flow (flow.wgsl) with the blocks of `names` (variant.ts). */
  private flowModule(names: string[]): GPUShaderModule {
    return this.module(`flow ${names.join(' ')}`, () => variant(flowWgsl, names));
  }

  /** A module of `common` and a source, made once by its name. */
  private module(name: string, source: () => string): GPUShaderModule {
    let m = this.modules.get(name);
    if (!m) {
      m = this.device.createShaderModule({ code: common + source() });
      this.modules.set(name, m);
    }
    return m;
  }

  /**
   * The pass of the stamps of the slime field (slime.wgsl, ADR 0055), built at its first use: a scene of the Jones
   * model never runs it.
   */
  slimeSet(): PipelineSet<One> {
    return this.set<One>('slime', () => ({
      pipeline: this.auto(
        this.module('slime', () => amountWgsl + slimeWgsl),
        'stamp',
      ),
    }));
  }

  slime(): GPUComputePipeline {
    return this.slimeSet().get().pipeline;
  }

  /** The pass of the repellent of slime (repel.wgsl, ADR 0134), built at its first use. */
  repelSet(): PipelineSet<One> {
    return this.set<One>('repel', () => ({
      pipeline: this.auto(
        this.module('repel', () => amountWgsl + repelWgsl),
        'repel',
      ),
    }));
  }

  repel(): GPUComputePipeline {
    return this.repelSet().get().pipeline;
  }

  /**
   * The brush on the slime field (slime-paint.wgsl, ADR 0055, decision 7) with the layout of its bind group, built at
   * its first use: a stroke of the Slime tool, or an erase or a wall over a field with stamps. As in the paint pass, a
   * dispatch picks its brush and its boundary's parameters by dynamic offset; this pass only reads `env`, and it
   * writes the field in place of `shape`.
   */
  slimeBrush(): { pipeline: GPUComputePipeline; layout: GPUBindGroupLayout } {
    const layout = this.slimeBrushLayout();
    const { pipeline } = this.set<One>('slimeBrush', () => ({
      pipeline: {
        layout: this.device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        compute: {
          module: this.module('slimeBrush', () => brushWgsl + amountWgsl + slimePaintWgsl),
          entryPoint: 'paintSlime',
        },
      },
    })).get();
    return { pipeline, layout };
  }

  private slimeBrushGroupLayout: GPUBindGroupLayout | undefined;

  private slimeBrushLayout(): GPUBindGroupLayout {
    const C = GPUShaderStage.COMPUTE;
    this.slimeBrushGroupLayout ??= this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: C, buffer: { type: 'uniform', hasDynamicOffset: true } },
        { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: C, buffer: { type: 'uniform', hasDynamicOffset: true } },
        { binding: 3, visibility: C, buffer: { type: 'storage' } },
        { binding: 4, visibility: C, buffer: { type: 'storage' } },
        { binding: 5, visibility: C, buffer: { type: 'storage' } },
      ],
    });
    return this.slimeBrushGroupLayout;
  }

  /**
   * The passes of the picture of the tubes (tubes.wgsl), built at their first use, with the numbers of tubes.ts. The
   * source without the lines of EIGHT is the one of the code before, character for character. `joined`: the memory of the
   * flow holds the age of the wall beside the tube body (`//#if JOINED`, ADR 0143).
   */
  tubeSet(joined: boolean): PipelineSet<TubeKernels> {
    const names = joined ? ['EIGHT', 'JOINED'] : [];
    return this.set<TubeKernels>(`tubes${names.join('')}`, () => ({
      roots: this.tube(names, 'roots', ['SPAN', 'BODY_LOW', 'TILE']),
      picture: this.tube(names, 'picture', ['RADIUS', 'EDGE', 'SHEET', 'TILE', 'WINDOW']),
    }));
  }

  tubes(joined: boolean): TubeKernels {
    return this.tubeSet(joined).get();
  }

  /**
   * The stream of the grains (tubes.wgsl `stream`), built at its first use. The view draws the grains with the picture
   * of the tubes or without it (ADR 0095): a start without the picture builds this pass alone. `eight`: over 8
   * neighbours (tubes.wgsl `//#if EIGHT`, ADR 0086), as the flow then runs; it also binds the wall bytes (binding 2).
   * `joined`: from the flux of the solver of the joined rules in place of the pressure (`//#if JOINED`, ADR 0143).
   */
  streamSet(eight: boolean, joined: boolean): PipelineSet<One> {
    const names = [...(eight ? ['EIGHT'] : []), ...(joined ? ['JOINED'] : [])];
    return this.set<One>(`stream${names.join('')}`, () => ({
      pipeline: this.tube(names, 'stream', ['BODY_LOW', 'FAST', 'TILE']),
    }));
  }

  tubeStream(eight: boolean, joined: boolean): GPUComputePipeline {
    return this.streamSet(eight, joined).get().pipeline;
  }

  /** A pipeline of an entry point of tubes.wgsl with the blocks of `names` (variant.ts) and the numbers of tubes.ts. */
  private tube(names: string[], entryPoint: string, keys: (keyof typeof TUBE_CONSTANTS)[]) {
    const flux = names.includes('JOINED') ? fluxWgsl : '';
    const module = this.module(`tubes ${names.join(' ')}`, () => flux + variant(tubesWgsl, names));
    // A pipeline takes only the constants that its entry point uses.
    return this.auto(module, entryPoint, Object.fromEntries(keys.map((n) => [n, TUBE_CONSTANTS[n]])));
  }

  /**
   * The passes of growth and shrinkage (growth.wgsl), built at their first use: only a scene with growth needs them.
   * `flow`: with the lines of the flow in the tubes (`//#if FLOW`, ADR 0029); without them the source is the one of
   * the code before. `rules`: with the lines of the rules of ADR 0132.
   */
  growthSet(flow: boolean, territory = false, rules: readonly DoorRule[] = []): PipelineSet<GrowthKernels> {
    return this.set<GrowthKernels>(`growth${+flow}${+territory}${rules.join('')}`, () => {
      // The rules of stage 4 run only with the flow (territory.ts territoryOn()): their lines come with those of the
      // flow.
      const names = [...(territory ? ['FLOW', 'TERRITORY'] : flow ? ['FLOW'] : []), ...rules];
      const module = this.module(`growth ${names.join(' ')}`, () => variant(growthWgsl, names));
      const d = (entryPoint: string) => this.auto(module, entryPoint);
      const passes = {
        rowSums: d('rowSums'),
        windowSums: d('windowSums'),
        test: d('test'),
        win: d('win'),
        buildCells: d('buildCells'),
        buildDead: d('buildDead'),
        birth: d('birth'),
      };
      // The rank of the births that the flux pays (ADR 0071) and the parents of Jones' rule that the budget pays (ADR
      // 0100): their entry points are in the source only with the rules.
      return territory ? { ...passes, rank: d('rank'), jones: d('jones') } : passes;
    });
  }

  growth(flow: boolean, territory = false, rules: readonly DoorRule[] = []): GrowthKernels {
    return this.growthSet(flow, territory, rules).get();
  }

  /** The passes of the territory (territory.wgsl, ADR 0068), built at their first use: one scene has them (ADR 0087). */
  territorySet(): PipelineSet<TerritoryKernels> {
    return this.set<TerritoryKernels>('territory', () => {
      const module = this.module('territory', () => territoryWgsl);
      const d = (entryPoint: string) => this.auto(module, entryPoint);
      return { fillOwners: d('fillOwners'), push: d('push'), addDisc: d('addDisc') };
    });
  }

  territoryPasses(): TerritoryKernels {
    return this.territorySet().get();
  }

  /** The passes of the sinks (sinks.wgsl, ADR 0069), built at their first use: one scene has them (ADR 0087). */
  sinkSet(): PipelineSet<SinkKernels> {
    return this.set<SinkKernels>('sinks', () => {
      const module = this.module('sinks', () => sinksWgsl);
      return { sinks: this.auto(module, 'sinks'), state: this.auto(module, 'state') };
    });
  }

  sinkPasses(): SinkKernels {
    return this.sinkSet().get();
  }

  /**
   * The pipelines for walls, built at their first use or by prepare(): a simulation without walls never needs them,
   * and built at the start they made the first start of a page 2.6 s longer on SwiftShader (CI, ADR 0010). The
   * clearance passes run in both models; the steering passes whose sensors check for walls (agents.wgsl SENSE_WALLS)
   * only in the extended model (ADR 0022).
   */
  clearanceSet(): PipelineSet<Clearance> {
    return this.set<Clearance>('clearance', () => ({
      markWalls: this.auto(this.walls, 'markWalls'),
      measureClearance: this.auto(this.walls, 'measureClearance'),
    }));
  }

  clearance(): Clearance {
    return this.clearanceSet().get();
  }

  /** The steering passes whose sensors check for walls (agents.wgsl SENSE_WALLS): see clearanceSet(). */
  walledSet(): PipelineSet<Steering> {
    return this.set<Steering>('walled', () => {
      const sensing = { SENSE_WALLS: 1 };
      return { move: this.auto(this.agents, 'advance', sensing), claim: this.auto(this.agents, 'claim', sensing) };
    });
  }

  walled(): Steering {
    return this.walledSet().get();
  }

  /**
   * The steering passes with the saturating trail perception (agents.wgsl SATURATE), built at their first use as
   * walled() builds its passes: most scenes never saturate. `walls`: their sensors also check for walls.
   */
  saturatedSet(walls: boolean): PipelineSet<Steering> {
    return this.set<Steering>(`saturated${+walls}`, () => {
      const constants = { SATURATE: 1, ...(walls ? { SENSE_WALLS: 1 } : {}) };
      return { move: this.auto(this.agents, 'advance', constants), claim: this.auto(this.agents, 'claim', constants) };
    });
  }

  saturated(walls: boolean): Steering {
    return this.saturatedSet(walls).get();
  }

  /**
   * A diffusion pass (diffuse.wgsl), built at its first use (ADR 0049): a step runs one to three of the ten variants of
   * 0 to 4 passes in both orders. Built at the start, the ten took about 4 s each on SwiftShader in the image of CI,
   * most of every start of the app there. `covered`: the pass that adds the sources, with covered food (COVERED);
   * `view`: a pass of the view of a step that moves first (VIEW); `crowd`: the pass that adds the sources, with the
   * limit of a crowd (`//#if CROWD`). A mean window above 3 × 3 takes the passes of boxSet(): it belongs to the Jones
   * model, which has no limit of a crowd.
   */
  diffuseSet(v: Diffuse, senseFirst: boolean, covered = false, view = false, crowd = false): PipelineSet<One> {
    if (v.box) return this.boxSet(v, v.box, senseFirst, covered, view);
    const kind = `${covered ? 'covered' : view ? 'view' : ''}${crowd ? 'crowd' : ''}`;
    const name = `diffuse${variantKey(v, senseFirst)}${kind}`;
    return this.set<One>(name, () => {
      const constants = {
        ...variantConstants(v, senseFirst),
        ...(covered ? { COVERED: 1 } : {}),
        ...(view ? { VIEW: 1 } : {}),
      };
      return {
        pipeline: {
          layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.diffuseLayout] }),
          compute: {
            module: crowd
              ? this.module('diffuse CROWD', () => variant(this.diffuseSource, ['CROWD']))
              : this.diffuseModule,
            entryPoint: 'diffuse',
            constants,
          },
        },
      };
    });
  }

  diffuse(v: Diffuse, senseFirst: boolean, covered = false, crowd = false): GPUComputePipeline {
    return this.diffuseSet(v, senseFirst, covered, false, crowd).get().pipeline;
  }

  /** A diffusion pass of the view of a step that moves first (diffuse.wgsl VIEW). */
  view(v: Diffuse): GPUComputePipeline {
    return this.diffuseSet(v, false, false, true).get().pipeline;
  }

  /**
   * A dispatch of the mean over a window above 3 × 3 (diffuse.wgsl `box`, ADR 0046), built at its first use: no scene
   * of this app has that window. `covered`: with covered food; `view`: for the view of a step that moves first.
   */
  private boxSet(
    v: Diffuse,
    box: NonNullable<Diffuse['box']>,
    senseFirst: boolean,
    covered: boolean,
    view: boolean,
  ): PipelineSet<One> {
    // The constants that the entry point reads: it has no BLUR.
    const constants = {
      FIRST: Number(v.first),
      LAST: Number(v.last),
      SENSE_FIRST: Number(senseFirst),
      COVERED: Number(covered),
      VIEW: Number(view),
      RADIUS: box.radius,
      COLUMNS: Number(box.columns),
    };
    return this.set<One>(`box${Object.values(constants).join(',')}`, () => ({
      pipeline: {
        layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.diffuseLayout] }),
        compute: { module: this.diffuseModule, entryPoint: 'box', constants },
      },
    }));
  }

  /**
   * The outline pass of a segment (paint.wgsl `outline`, outlineVariant()), built at its first use (ADR 0049): food
   * and light take another variant than walls and the eraser, and a scene without shapes paints none at its start.
   * `poles`: the pass on the outlines of the electrodes (POLES), which a scene without a pole never builds.
   */
  outline(v: OutlineVariant, poles = false): GPUComputePipeline {
    return this.set<One>(`outline${v}${poles ? 'Poles' : ''}`, () => ({
      pipeline: {
        layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.paintLayout] }),
        compute: {
          module: this.brush,
          entryPoint: 'outline',
          constants: poles ? { ...OUTLINE_CONSTANTS[v], POLES: 1 } : OUTLINE_CONSTANTS[v],
        },
      },
    })).get().pipeline;
  }

  /**
   * The pass that holds the outlines of the electrodes to `env` (paint.wgsl `refresh` with POLES), built at its first
   * use: after a change of boundary in a scene with a pole.
   */
  refreshPoles(): GPUComputePipeline {
    return this.set<One>('refreshPoles', () => ({ pipeline: this.auto(this.brush, 'refresh', { POLES: 1 }) })).get()
      .pipeline;
  }

  static get(device: GPUDevice, agentsSource: string, diffuseSource: string, initSource: string): Promise<Kernels> {
    let built = Kernels.cache.get(device);
    if (!built) {
      built = new Map();
      Kernels.cache.set(device, built);
    }
    const key = `${agentsSource}\0${diffuseSource}\0${initSource}`;
    let k = built.get(key);
    if (!k) {
      k = Promise.resolve(Kernels.build(device, agentsSource, diffuseSource, initSource));
      built.set(key, k);
    }
    return k;
  }

  /** The modules and the explicit layouts. No pipeline: each is built at its first use or by prepare(). */
  private static build(device: GPUDevice, agentsSource: string, diffuseSource: string, initSource: string): Kernels {
    const module = (code: string) => device.createShaderModule({ code: common + code });
    const C = GPUShaderStage.COMPUTE;
    const diffuseLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: C, buffer: { type: 'uniform' } },
        { binding: 1, visibility: C, texture: { sampleType: 'unfilterable-float' } },
        { binding: 2, visibility: C, texture: { sampleType: 'unfilterable-float' } },
        { binding: 3, visibility: C, storageTexture: { access: 'write-only', format: 'rgba32float' } },
        { binding: 4, visibility: C, storageTexture: { access: 'write-only', format: 'rg32float' } },
        { binding: 5, visibility: C, buffer: { type: 'read-only-storage' } },
        { binding: 6, visibility: C, buffer: { type: 'read-only-storage' } },
        { binding: 7, visibility: C, buffer: { type: 'read-only-storage' } },
      ],
    });
    // Brush strokes pick their brush and their boundary's parameters by dynamic offset (Simulation.paint), in the
    // paint and the outline pass alike.
    const paintLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: C, buffer: { type: 'uniform', hasDynamicOffset: true } },
        { binding: 1, visibility: C, buffer: { type: 'storage' } },
        { binding: 2, visibility: C, buffer: { type: 'uniform', hasDynamicOffset: true } },
        { binding: 3, visibility: C, buffer: { type: 'storage' } },
      ],
    });
    return new Kernels(
      diffuseLayout,
      paintLayout,
      device,
      // Without the lines of the flow in the tubes (`//#if FLOW`, ADR 0029): the source of the code before.
      module(variant(agentsSource)),
      module(wallsWgsl),
      // Without the lines of the limit of a crowd (`//#if CROWD`): a marker is a comment to WGSL, so the raw source
      // would hold both branches and lay every deposit twice.
      module(variant(diffuseSource)),
      module(initSource),
      module(brushWgsl + paintWgsl),
      module(sortWgsl),
      agentsSource,
      diffuseSource,
    );
  }
}

/** The numbers of tubes.ts that the passes of tubes.wgsl take as constants. */
const TUBE_CONSTANTS = {
  RADIUS: TUBES.radius,
  EDGE: TUBES.edge,
  SHEET: TUBES.sheet,
  SPAN: TUBES.span,
  BODY_LOW: FLOW.bodyLow,
  FAST: STREAM.fast,
  TILE: TUBE_TILE,
  WINDOW: TUBE_WINDOW,
};

type OutlineVariant = `${'core' | 'tiled' | 'untiled'}${'Own' | 'Held'}`;

/** The pipeline constants of each variant of the outline pass (paint.wgsl CORE, TILED and OWN_SEARCH; 1 if left out). */
const OUTLINE_CONSTANTS: Readonly<Record<OutlineVariant, Record<string, number>>> = {
  coreOwn: {},
  coreHeld: { OWN_SEARCH: 0 },
  tiledOwn: { CORE: 0 },
  tiledHeld: { CORE: 0, OWN_SEARCH: 0 },
  untiledOwn: { TILED: 0, CORE: 0 },
  untiledHeld: { TILED: 0, CORE: 0, OWN_SEARCH: 0 },
};

/**
 * Which pipeline of the outline pass a segment takes (Kernels.outline): the eraser and walls with the tile of `env`
 * (paint.wgsl TILED), a wide eraser also with its core (CORE), food and light without the tile; each with the search
 * of the segment's own cells where some cell may need it (OWN_SEARCH, brush.ts ownHeldEverywhere()). `poles`: on the
 * outlines of the electrodes every stroke subtracts from a layer, so every stroke takes the tile.
 */
function outlineVariant(segment: Stroke | undefined, own: boolean, poles = false): OutlineVariant {
  const kind = segment?.kind ?? 'food';
  const base =
    kind === 'erase' && (segment?.radius ?? 0) >= CORE_RADIUS
      ? 'core'
      : poles || kind === 'erase' || kind === 'wall'
        ? 'tiled'
        : 'untiled';
  return `${base}${own ? 'Own' : 'Held'}`;
}

function variantKey(v: Diffuse, senseFirst: boolean) {
  return `${+v.first}${+v.last}${+v.blur}${+senseFirst}`;
}

/** The pipeline constants of a diffusion pass (diffuse.wgsl), in the order of a step that `senseFirst` names. */
function variantConstants(v: Diffuse, senseFirst: boolean) {
  return { FIRST: Number(v.first), LAST: Number(v.last), BLUR: Number(v.blur), SENSE_FIRST: Number(senseFirst) };
}
