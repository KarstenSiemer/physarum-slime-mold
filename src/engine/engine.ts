import {
  capacityOf,
  constrain,
  FOOD_START,
  RESOLUTIONS,
  sameLattice,
  type Boundary,
  type Lattice,
  type Settings,
} from '../model/params';
import { gridText, latticeText, type EnvShape } from '../model/presets';
import { FrameBudget, SLACK } from './budget';
import { paintsCell } from './brush';
import { fromShape, fromStroke, MIN_RADIUS, sameEdit, snap, strokeOn, type EnvEdit, type Painted } from './environment';
import { GpuUnavailableError, OutOfMemoryError } from './gpu';
import { flowOn } from './flow';
import { joinedOn } from './joined';
import { foodStrokes, NO_SITES, SiteCells } from './sites';
import { AgentToolKind, growthOn, stepChance, strainAgents, type AgentTool } from './pack';
import {
  agentCount,
  capacityCount,
  estimateBytes,
  fitLattice,
  fitResolution,
  fits,
  gridOf,
  gridSize,
  flowBytesPerCell,
  GROWTH_BYTES_PER_AGENT,
  GROWTH_BYTES_PER_CELL,
  memoryBudget,
  paidBytesPerAgent,
  repelBytesPerCell,
  slimeBytesPerCell,
  sinkBytesPerCell,
  driftBytesPerCell,
  territoryBytesPerCell,
  tubesBytesPerCell,
  VIEW_BYTES_PER_CELL,
  viewTrailOn,
  type Limits,
} from './sizing';
import { slimeModel } from './slime';
import { compact, Placement, sweeping } from './sweep';
import { TERRITORY, territoryOn } from './territory';
import { paints, paintsEnv, type Backend, type Levels, type Sim, type Stroke, type View } from './types';

/**
 * Most frames in flight at which the loop still starts a frame (ADR 0028): with two frames on the GPU a third would
 * only wait behind them, and its picture would show input that is older by a frame. Before, up to five frames queued
 * under a second GPU client, 67 ms from a frame's start to its picture at the median; with the limit, 19 ms.
 */
export const MAX_IN_FLIGHT = 2;

/**
 * Frames that still draw after the last change of what a frame shows (Engine.frame). The auto levels measure in drawn
 * frames, every 6th on WebGPU and every 15th on WebGL2, and a measurement comes back some frames later: the frames
 * after a change give them time to move, and each move starts the count again.
 */
export const SETTLE_FRAMES = 30;

/** Levels this close draw the same picture: a share of 1/1024 is below half a step of 8 bits. */
const LEVELS_NEAR = 1 / 1024;
const near = (a: number, b: number) => Math.abs(a - b) <= LEVELS_NEAR * Math.max(Math.abs(a), Math.abs(b));
/** The white levels of the strains (Balance strains, ADR 0113), none on both sides or each one near. */
const nearAll = (a: readonly number[] = [], b: readonly number[] = []) =>
  a.length === b.length && a.every((v, i) => near(v, b[i] ?? 0));

/** Everything a frame shows apart from the levels (Engine.frame). */
interface Shown {
  sim: Sim;
  step: number;
  revision: number;
  settings: Settings;
  x: number;
  y: number;
  scale: number;
  width: number;
  height: number;
  levels: Levels;
}
import { WebGpuBackend } from './webgpu';

/**
 * Sweep work (sweep.ts sweeping()) in the pointer handler, paint(), counted in rows, not time, so a stroke's sweep
 * pauses at the same place on every machine. Each frame then goes on for FRAME_MS. A step between two pauses runs to
 * its end, and some grow with the list: at 100,000 edits an erase of radius 300 took 0.7 to 1.2 ms in paint() and
 * frames of 2.5 to 3.5 ms, in Chromium on an M3 Pro (ADR 0019). A deletion changes no byte on screen, so the rest of
 * a long sweep can wait.
 */
const PAINT_ROWS = 256;
const FRAME_MS = 1;

/**
 * Steps per second of holding an agent tool while paused, at any frame rate: one per frame at 60 Hz, as before
 * (ADR 0023). One step per frame gave a 120 Hz display twice the steps, and with the rule twice the free cells that
 * agents leave in the brush: 22 % more agents after a second.
 */
const PAUSED_TOOL_STEPS = 60;

/**
 * The disc on the first food where the start layout 'food' places its colony (seedAtFood()): twice as many cells as
 * agents, so the colony starts at half the density of a full sheet. A sheet of one agent per cell has 25 agents in a
 * 5 × 5 window, above Jones' Shrinkage maximum of 20, and its first shrinkage test would trim it (ADR 0025).
 */
const FOOD_CELLS = 2 * FOOD_START;
const FOOD_RADIUS = Math.sqrt(FOOD_CELLS / Math.PI);
/**
 * Dead agents that try a random point of the disc. With the rule only one per cell takes it: K points hit
 * FOOD_CELLS · (1 − e^(−K / FOOD_CELLS)) cells, FOOD_START for K = FOOD_CELLS · ln 2.
 */
const FOOD_TRIES = FOOD_CELLS * Math.LN2;

// Changes that need a new population.
// Switching one agent per cell restarts it too: agents stacked without the rule would stay stacked for
// thousands of steps, and a collapsed network would carry over (ADR 0008).
const RESET_KEYS = ['seed', 'layout', 'boundary', 'collisions'] as const;

/**
 * An agent tool held on the canvas for one frame. `rate`: for inoculate, placements per dead agent of the strain and
 * second (pack.ts inoculateRate()); frame() turns it into a chance per step (stepChance()). `idle`: the tool can
 * change nothing, as inoculate while the app knows no dead agent of its strain (deadLeft() in ui/state.svelte.ts).
 * A paused hold of an idle tool runs no step (ADR 0023).
 */
export type HeldTool = Omit<AgentTool, 'revive'> & { rate: number; idle?: boolean };

/** The tool of one step that stands for `seconds` of holding. */
function stepTool({ kind, x, y, radius, strain, rate }: HeldTool, seconds: number): AgentTool {
  return { kind, x, y, radius, strain, revive: stepChance(rate, seconds) };
}

/** Picks WebGPU, or WebGL2 when WebGPU is missing or `?backend=webgl2` (ADR 0003). */
async function createBackend(canvas: HTMLCanvasElement): Promise<Backend> {
  const forced = new URLSearchParams(location.search).get('backend');
  if (forced !== 'webgl2') {
    try {
      return await WebGpuBackend.create(canvas);
    } catch (err) {
      if (!(err instanceof GpuUnavailableError)) throw err;
    }
  }
  const { WebGl2Backend } = await import('./gl/backend');
  return WebGl2Backend.create(canvas);
}

/**
 * The engine lowered the grid to `resolution` cells on the long side to fit the device. `lattice`: the lattice it
 * could not hold, so the grid is shaped like the screen now (ADR 0026), or it is `smaller`, a lattice of the same shape
 * (fitLattice(), ADR 0143).
 */
type Adjust = (message: string, resolution: number, lattice?: Lattice, smaller?: Lattice) => void;

/** The grid of these settings in a notice. */
const gridName = (s: Settings) => (s.lattice ? gridText(s) : `a grid of ${gridText(s)}`);

/** Backend-independent simulation control: settings, frame loop, view and tools. */
export class Engine {
  sim!: Sim;
  view: View = { center: [0, 0], scale: 1 };
  paused = false;
  /** Steps per second in place of the setting Speed: the frame of a film runs as fast as the film will (ADR 0123). */
  pace: number | undefined;
  /**
   * Frames since start whose picture was current: drawn, or with nothing new to show (frame()). The UI derives frames
   * per second from it, and the startup check reads it (ui/tune.ts). A frame that the loop did not start because the
   * GPU was behind (tick()) does not count.
   */
  frames = 0;
  /** Frames drawn since start. */
  draws = 0;
  /**
   * The sort of the agents takes the place of one step in its frame (ADR 0028): a frame whose steps hold the sort runs
   * the sort and one step less. A step with the sort took 7.5 to 7.9 ms against 4.3 ms in the start scene, and its
   * frame ended after the next refresh of a 120 Hz display. False: the sort runs inside its step (measurements).
   */
  sortOwnTurn = true;
  /** What the last drawn frame showed, `settling` frames that still draw after it, and a call for a new picture. */
  private shown: Shown | undefined;
  private settling = 0;
  private stale = true;
  /** Steps per frame from the speed and from what the GPU keeps up with (budget.ts). */
  readonly budget = new FrameBudget();
  /** How often the simulation started over (reset or rebuild); the UI restarts its measurements then. */
  restarts = 0;
  private pendingTool: HeldTool | undefined;
  /** Seconds of holding that no step has applied yet: a frame that runs no step passes its time on. */
  private heldFor = 0;
  /** Steps of a tool held while paused not run yet (PAUSED_TOOL_STEPS), as the budget counts steps. */
  private pausedSteps = 0;
  /**
   * Every food, light, wall, electrode, slime and erase edit since the last clear or preset load, less those the
   * sweep deleted (sweep.ts): each new simulation paints them.
   */
  private edits: EnvEdit[] = [];
  /** How many of `edits` the current simulation holds; the next frame paints the rest. */
  private painted = 0;
  /** The cells of each food stroke on the grid of the simulation, kept from one call of syncSites() to the next. */
  private readonly siteCells = new SiteCells();
  /** Every edit on the grid on screen, for the sweep: mapped once per grid and kept in step with `edits`. */
  private placement: Placement | undefined;
  /** The sweep that runs on `placement`, over several frames when it is long, and the clearing strokes after it. */
  private running: Generator<number, Set<number>, void> | undefined;
  private queue: EnvEdit[] = [];
  /** The view as fitView() last set it: refit() moves only a view that is still this one. */
  private fitted: View | undefined;
  /** The grid the view shows (fitView()): strokes from the canvas are in its cells, also during a rebuild. */
  private viewGrid: [number, number] | undefined;
  /** False from freeing a simulation until the next one exists. */
  private live = false;
  private raf = 0;
  private rebuilding: Promise<void> | undefined;
  /**
   * With `prepare` (Engine.create): the build of the passes that the next steps run, while it goes on (Sim.prepare(),
   * ADR 0105). The frames go on drawing, and only their steps wait. Undefined when nothing is being built.
   */
  private preparing: Promise<void> | undefined;
  /**
   * The colonies of the start layout Food of the last start of the simulation wait for its passes (seedAtFood()): the
   * first frame after the build places them, before any new stroke and any step.
   */
  private seedDue = false;
  /**
   * With `prepare`: a start of the simulation shows the dish before its first step (ADR 0105, decision 3). Its steps
   * wait, beyond the build, until a frame has drawn the dish (Backend.draw() drew more than nothing).
   */
  private shownDue = false;
  /**
   * The build of the passes of a new start begins at the next frame (startSteps()): the app loads its scene after the
   * engine exists, and the frame then asks for the pipelines of the picture first, for the variant with the food.
   */
  private prepareDue = false;
  /** What the current simulation was built for: its grid and agent count follow from these. */
  private built: { resolution: number; lattice: Lattice | null; density: number; capacity: number; dish: boolean } = {
    resolution: 0,
    lattice: null,
    density: 0,
    capacity: 0,
    dish: false,
  };

  private constructor(
    readonly backend: Backend,
    readonly canvas: HTMLCanvasElement,
    public settings: Settings,
    private readonly prepares: boolean,
    /** The larger memory budget (memoryBudget(), ADR 0124). The next apply(), load() or fit() counts with it. */
    public fullPower: boolean,
  ) {}

  /**
   * `onAdjust` hears about grids the device could not hold (also on the first allocation). `backend` replaces the
   * automatic choice (tests: WebGL2 in the browser, a CPU backend in Node). `prepare`: the steps of a new simulation,
   * the colonies of the start layout Food among them, wait for the build of their passes, which runs beside the frames
   * (ADR 0105); the app sets it. Without it every pass is built at its first use, and a step runs at once.
   * `onCut` hears when the backend runs fewer agents than the settings ask for.
   */
  static async create(
    canvas: HTMLCanvasElement,
    settings: Settings,
    onAdjust?: Adjust,
    backend?: Backend,
    {
      prepare = false,
      fullPower = false,
      onCut,
    }: { prepare?: boolean; fullPower?: boolean; onCut?: (message: string) => void } = {},
  ): Promise<Engine> {
    const engine = new Engine(backend ?? (await createBackend(canvas)), canvas, settings, prepare, fullPower);
    [engine.onAdjust, engine.onCut] = [onAdjust, onCut];
    engine.backend.onOutOfMemory = (message) => {
      engine.outOfMemory(new OutOfMemoryError(message));
    };
    engine.settings = engine.supported(settings);
    await engine.rebuild();
    return engine;
  }

  /** Applies new settings: live where possible, reset or reallocation where needed. */
  async apply(next: Settings) {
    const prev = this.settings;
    this.settings = this.supported(next);
    if (this.rebuilding || this.needsRebuild()) return this.rebuild();
    const shares = (s: Settings) => s.strains.map((st) => st.share).join();
    this.sim.update(this.settings);
    // The new settings can run passes that no step ran yet: the steps wait for them.
    this.prepareSteps();
    // Compare what runs, not what was asked: a backend without the rule keeps it off, which is no switch.
    const now = this.settings;
    // The flow was off, so nobody kept the food sites (syncSites()).
    if (flowOn(now) && !flowOn(prev)) this.syncSites();
    // The rules of stage 4 start with the start territory, which a reset writes (seedAtFood(), ADR 0068): a switch of
    // them restarts the population too, also when the flow or growth turns them on or off.
    const restart = RESET_KEYS.some((k) => now[k] !== prev[k]) || territoryOn(now) !== territoryOn(prev);
    // The Jones model has no slime field (ADR 0055, decision 10): a switch back gives the model a new field, which
    // starts with the painted slime only. A reset paints it too (reset()).
    if (restart || shares(now) !== shares(prev)) this.reset();
    else if (slimeModel(now) && !slimeModel(prev)) this.repaintSlime();
  }

  /**
   * Loads a preset: its settings, its food, light and walls in place of every earlier edit, then a fresh
   * population, placed after the walls so that no agent starts inside one. The shapes belong to `arena`, the
   * preset's own: they are in its canonical frame and painted in it. The simulation runs under the settings'
   * boundary, which can be another one (chosen while the engine started). `strokes` come after the shapes, each with
   * its own grid and arena: a shared link's edit list (model/link.ts).
   */
  async load(
    settings: Settings,
    env: readonly EnvShape[] = [],
    arena: Boundary = settings.boundary,
    strokes: readonly EnvEdit[] = [],
  ) {
    this.settings = this.supported(settings);
    this.edits = [...env.map((e) => fromShape(e, arena)), ...strokes.map((e) => ({ ...e }))];
    this.painted = 0;
    this.placement = undefined;
    [this.running, this.queue] = [undefined, []];
    this.onEdits?.();
    // A new simulation paints the edits itself, before it places the agents.
    if (this.needsRebuild()) return this.rebuild();
    this.sim.update(this.settings);
    this.sim.clearEnvironment();
    this.flushEnv();
    // Also without an edit to paint: the simulation still has the sites of the scene before.
    this.syncSites();
    this.reset();
    this.tellCut();
  }

  /** Called with the new grid when the engine had to lower it to fit the device. */
  onAdjust: Adjust | undefined;

  /** Called after the engine built a simulation with fewer agents than the settings ask for (Backend.maxAgents). */
  onCut: ((message: string) => void) | undefined;

  /** Called after every change of the edit list: a recorded stroke and the sweep after it, a Clear, a load. */
  onEdits: (() => void) | undefined;

  /**
   * The canvas pixels that the page covers at each edge, such as with an open panel at the right: fitView() fits the grid into the rest. Without it the grid takes the whole canvas.
   */
  covered: (() => { left: number; right: number; top: number; bottom: number }) | undefined;

  /** Ends the sweeps that wait for frames, so that the edit list holds no edit that a later one cleared. */
  finishSweep() {
    if (this.sweepFor()) this.onEdits?.();
  }

  /**
   * Replaces the edit list while the run goes on: a circuit turns the light of its switches on and off (ADR 0122). The
   * shapes and the strokes are those of load(). The list then holds only what lies on the ground, so it does not grow
   * with the switches, and a link of it starts with the same ground.
   *
   * The simulation gets an erase in place of each edit that goes, and then the whole new list in its order. That gives
   * the ground of a load of the list, byte for byte: outside the erases every cell held the old list, and the strokes
   * of the new one either write a cell anew or find what they wrote. Painted slime is not painted again: its stamp
   * would be a new one.
   */
  swap(env: readonly EnvShape[], arena: Boundary, strokes: readonly EnvEdit[]) {
    const old = this.edits;
    this.edits = [...env.map((e) => fromShape(e, arena)), ...strokes];
    this.placement = undefined;
    [this.running, this.queue] = [undefined, []];
    if (this.live) {
      const { width, height } = this.sim;
      const gone = old.slice(0, this.painted).filter((e) => !this.edits.some((now) => sameEdit(e, now)));
      const list = [
        ...gone.map((e): EnvEdit => ({ ...e, kind: 'erase' })),
        ...this.edits.filter((e) => paintsEnv(e.kind)),
      ];
      this.sim.paint(list.flatMap((e) => strokeOn(e, width, height) ?? []));
      this.painted = this.edits.length;
      this.syncSites();
      this.prepareSteps();
    }
    this.onEdits?.();
  }

  /** The edit list as it is now, for a shared link (model/link.ts). The engine changes it; read it at once. */
  envList(): readonly EnvEdit[] {
    return this.edits;
  }

  /**
   * Whether the edit list is exactly `env`, a scene's shapes in the canonical frame of `arena`, as load() makes it:
   * then the food, light and walls are the scene's own, also after a stroke and an erase that the sweep took back.
   */
  matches(env: readonly EnvShape[], arena: Boundary): boolean {
    return (
      this.edits.length === env.length &&
      env.every((shape, i) => {
        const e = this.edits[i];
        return e !== undefined && sameEdit(e, fromShape(shape, arena));
      })
    );
  }

  /**
   * Settings this device can hold: collisions need a backend feature, memory caps the grid. A lattice keeps its cells
   * (ADR 0026): it runs as it is, or the grid becomes one shaped like the screen that fits. With the joined rules it
   * becomes a smaller lattice of the same shape first (fitLattice(), ADR 0143): the scene keeps its picture. `fullPower`:
   * another memory budget than that of the engine.
   */
  fit(s: Settings, fullPower = this.fullPower): Settings {
    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const asked = this.withoutRule(s);
    const run = constrain(asked);
    const limits = this.limits(s, fullPower);
    if (s.lattice && fits(run, s.lattice[0], s.lattice[1], limits)) return run;
    // From the settings before constrain(): a Supply reach that it gives follows the grid (ADR 0143).
    const smaller = s.lattice && joinedOn(run) ? fitLattice(run, s.lattice, limits) : undefined;
    if (smaller) return constrain({ ...asked, lattice: smaller });
    return constrain({ ...asked, lattice: null, resolution: fitResolution(run, aspect, limits) });
  }

  /** The settings without one agent per cell where the backend does not have that rule. */
  private withoutRule(s: Settings): Settings {
    return { ...s, collisions: s.collisions && this.backend.supportsCollisions };
  }

  /**
   * The settings that this backend runs, for the memory. Without one agent per cell other rules run: a Jones model runs as
   * the extended one, a higher capacity counts, and Growth on the trail can wake, with the joined rules (ADR 0143).
   */
  private runsAs(s: Settings): Settings {
    return constrain(this.withoutRule(s));
  }

  /** The bytes that the simulation of these settings takes on the graphics card, as fit() counts them. */
  bytesOf(s: Settings): number {
    const run = this.runsAs(s);
    const [w, h] = gridOf(run, this.canvas.width / Math.max(1, this.canvas.height));
    const { maxAgents, bytesPerCell, bytesPerAgent } = this.limits(s);
    return estimateBytes(w, h, Math.min(maxAgents, capacityCount(run, w, h)), bytesPerCell, bytesPerAgent);
  }

  /** What this device can hold, and the bytes per cell and per agent of these settings. */
  private limits(s: Settings, fullPower = this.fullPower): Limits {
    const memory = (navigator as { deviceMemory?: number }).deviceMemory;
    const { maxAgents, maxBufferBytes, maxGridSide, coveredBytesPerCell, tubeMapBytesPerCell } = this.backend;
    const run = this.runsAs(s);
    // Covered food needs more memory only on some backends, and only while it is on; growth only while it is on.
    const growth = growthOn(run);
    // The view of a step that moves first needs a third trail texture from two diffusion passes on (ADR 0027), and
    // with a mean window above 3 × 3 (ADR 0046).
    const bytesPerCell =
      this.backend.bytesPerCell +
      (run.coveredFood ? coveredBytesPerCell : 0) +
      (growth ? GROWTH_BYTES_PER_CELL : 0) +
      flowBytesPerCell(run) +
      tubesBytesPerCell(run, tubeMapBytesPerCell) +
      slimeBytesPerCell(run) +
      repelBytesPerCell(run) +
      // The rules of stage 4 need growth (ADR 0068).
      territoryBytesPerCell(run) +
      sinkBytesPerCell(run, this.backend.sinkBytesPerCell) +
      // What the sensors read of the flow, on a backend that holds it apart from the strains (ADR 0075).
      driftBytesPerCell(run, this.backend.driftBytesPerCell) +
      (viewTrailOn(run) ? VIEW_BYTES_PER_CELL : 0);
    // The key of the births that the flux pays while the rules of stage 4 run (ADR 0071).
    const bytesPerAgent = this.backend.bytesPerAgent + (growth ? GROWTH_BYTES_PER_AGENT : 0) + paidBytesPerAgent(run);
    const budget = memoryBudget(memory, fullPower);
    return { maxAgents, maxBufferBytes, maxGridSide, bytesPerCell, bytesPerAgent, budget };
  }

  private supported(s: Settings): Settings {
    const f = this.fit(s);
    const holds = (g: Settings) => sameLattice(g.lattice, s.lattice) && g.resolution === s.resolution;
    // The smaller budget is the reason, and a person can change it (ADR 0124).
    const power = !holds(f) && !this.fullPower && holds(this.fit(s, true));
    if (s.lattice && !sameLattice(f.lattice, s.lattice)) {
      const [who, where] = power ? ['Without Full power the app', ' The switch is under Scene.'] : ['This device', ''];
      this.onAdjust?.(
        `${who} cannot hold a lattice of ${latticeText(s.lattice)}. The scene runs on ${gridName(f)}.${where}`,
        f.resolution,
        s.lattice,
        f.lattice ?? undefined,
      );
    } else if (f.resolution !== s.resolution) {
      const why = power ? ': without Full power, under Scene, the app cannot hold more.' : ' to fit this device.';
      this.onAdjust?.(`Lowered the grid to ${f.resolution} cells${why}`, f.resolution);
    }
    return f;
  }

  /**
   * The grid, the agent count or the capacity changes: a dish counts its agents over the short side's square
   * (agentCount()). On a lattice the resolution does not set the grid.
   */
  private needsRebuild() {
    const { resolution, lattice, density, boundary } = this.settings;
    const b = this.built;
    const grid = lattice ? !sameLattice(lattice, b.lattice) : b.lattice !== null || resolution !== b.resolution;
    const capacity = capacityOf(this.settings);
    return grid || density !== b.density || capacity !== b.capacity || (boundary === 'dish') !== b.dish;
  }

  /**
   * Resolves when no build of passes holds the steps back (prepareSteps(), ADR 0105): the next frame then places the
   * colonies of a start and runs its steps, once a frame has drawn the dish (shownDue). At once without `prepare`.
   */
  async prepared(): Promise<void> {
    for (;;) {
      if (this.rebuilding) await this.rebuilding;
      else if (this.prepareDue) this.prepareStart();
      else if (this.preparing) await this.preparing;
      else return;
    }
  }

  /** True while the simulation is being replaced; it cannot be used meanwhile. */
  get busy() {
    return this.rebuilding !== undefined;
  }

  /**
   * New buffers for the current resolution, density and canvas aspect ratio; repeats if settings moved meanwhile.
   * The old simulation is freed first, so memory never holds two (frame() waits meanwhile). The new one paints
   * every edit (ADR 0019), then places its agents.
   */
  rebuild(): Promise<void> {
    this.rebuilding ??= (async () => {
      let old = this.sim as Sim | undefined;
      do {
        const { resolution, lattice, density, boundary } = this.settings;
        const [w, h] = gridOf(this.settings, this.canvas.width / Math.max(1, this.canvas.height));
        // The buffer holds the capacity; the first agents of each strain, the start population, start alive.
        const agents = Math.max(1, Math.min(this.backend.maxAgents, capacityCount(this.settings, w, h)));
        const start = Math.min(agents, agentCount(this.settings, w, h));
        const capacity = capacityOf(this.settings);
        this.live = false;
        // The light of a look stands beside the simulation: the new one must not fail for want of its memory.
        this.backend.freeLook?.();
        old?.destroy();
        old = undefined;
        // Nothing is built until the new one exists.
        this.built = { resolution: 0, lattice: null, density: 0, capacity: 0, dish: false };
        try {
          this.sim = await this.backend.createSim(this.settings, w, h, agents, start);
        } catch (err) {
          // The estimate was too optimistic for this GPU: step the grid down and try again.
          if (!(err instanceof OutOfMemoryError) || !this.lowerGrid(w, h)) {
            this.stop(); // nothing is left to draw
            throw err;
          }
          continue;
        }
        old = this.sim;
        this.live = true;
        this.painted = 0; // a new simulation starts without food, light and walls
        this.built = { resolution, lattice, density, capacity, dish: boundary === 'dish' };
        this.fitView();
      } while (this.needsRebuild());
      // Settings may have changed during the allocation (seed, layout, shares): start from them.
      this.sim.update(this.settings);
      this.flushEnv();
      this.sim.reset();
      this.repaintSlime();
      this.startSteps();
      this.backend.forget();
      this.restarts++;
      this.tellCut();
    })().finally(() => (this.rebuilding = undefined));
    return this.rebuilding;
  }

  /** Tells of agents that the backend cannot hold: it runs its largest number of them (ADR 0124). */
  private tellCut() {
    const { width, height } = this.sim;
    const [wanted, most] = [capacityCount(this.settings, width, height), this.backend.maxAgents];
    if (wanted <= most) return;
    const million = (n: number) => `${(n / 1e6).toFixed(1)} million`;
    // With growth the settings ask for the capacity, and the colony may never fill it.
    const [room, has] = growthOn(this.settings) ? ['room for ', 'has room for'] : ['', 'runs'];
    const app =
      this.backend.kind === 'webgl2'
        ? `Without WebGPU the app ${has} at most ${million(most)}.`
        : `The app ${has} ${million(most)}, its largest number.`;
    this.onCut?.(`This scene asks for ${room}${million(wanted)} agents. ${app}`);
  }

  /**
   * After the GPU ran out of memory for a grid of w × h cells: the settings take the next grid with fewer cells, and
   * `onAdjust` says so. False if there is none. A lattice keeps its cells or goes: the next grid is the largest one
   * shaped like the screen with fewer cells (ADR 0026). With the joined rules a smaller lattice of the same shape comes
   * first (ADR 0143): the largest one that takes at most three quarters of the memory that failed. For a grid shaped like
   * the screen the next grid is the next resolution below.
   */
  private lowerGrid(w: number, h: number): boolean {
    const { lattice } = this.settings;
    if (lattice && joinedOn(this.settings)) {
      const limits = this.limits(this.settings);
      const budget = Math.min(limits.budget, 0.75 * this.bytesOf(this.settings));
      const smaller = fitLattice(this.settings, lattice, { ...limits, budget });
      if (smaller) {
        this.settings = { ...this.settings, lattice: smaller };
        const { resolution } = this.settings;
        this.onAdjust?.(
          `The GPU ran out of memory for a lattice of ${latticeText(lattice)}. The scene runs on ${gridName(this.settings)}.`,
          resolution,
          lattice,
          smaller,
        );
        return true;
      }
    }
    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const lower = [...RESOLUTIONS].reverse().find((r) => {
      const [gw, gh] = gridSize(r, aspect);
      return gw * gh < w * h;
    });
    if (lower === undefined) return false;
    this.settings = { ...this.settings, lattice: null, resolution: lower };
    if (lattice)
      this.onAdjust?.(
        `The GPU ran out of memory for a lattice of ${latticeText(lattice)}. The scene runs on ${gridName(this.settings)}.`,
        lower,
        lattice,
      );
    else this.onAdjust?.(`Lowered the grid to ${lower} cells: the GPU ran out of memory.`, lower);
    return true;
  }

  /**
   * The GPU ran out of memory after the simulation was built: a pass of the simulation or of the picture made a buffer
   * or texture at its first use (the flow, growth, the picture of the tubes, the view of a step that moves first, the
   * maps of the view), outside the scope of createSim(). The WebGPU backend hears of it from the device
   * (Backend.onOutOfMemory), the WebGL2 backend throws it from the step or the draw (frame()). The engine steps the
   * grid down and builds a new simulation, as for a failed createSim() (ADR 0028, amendment of 2026-11-14). A look
   * that is display only gives its memory back first, and then the grid stays (ADR 0117). While a new simulation is
   * built, nothing is done: it allocates afresh.
   */
  private outOfMemory(err: OutOfMemoryError) {
    if (this.rebuilding) return;
    if (!this.backend.freeLook?.(true) && !this.lowerGrid(this.sim.width, this.sim.height)) {
      this.stop(); // the smallest grid does not fit either: nothing is left to draw
      this.onError?.(err);
      return;
    }
    this.rebuild().catch((e: unknown) => this.onError?.(e));
  }

  reset() {
    if (this.rebuilding) return; // the new simulation starts fresh anyway
    this.sim.reset();
    this.repaintSlime();
    this.startSteps();
    this.backend.forget();
    this.restarts++;
  }

  /**
   * After a start of the simulation: the colonies of the start layout Food take their steps (seedAtFood()). With
   * `prepare` they wait for the build of the passes of the steps, and the first frame after it places them.
   */
  private startSteps() {
    if (this.prepares && this.sim.prepare) {
      this.prepareDue = true;
      this.seedDue = true;
      this.shownDue = true;
    } else {
      this.seedDue = false;
      this.shownDue = false;
      this.seedAtFood();
    }
  }

  /** The build that startSteps() put off (prepareSteps()). */
  private prepareStart() {
    if (!this.prepareDue) return;
    this.prepareDue = false;
    this.prepareSteps();
  }

  /**
   * With `prepare`: builds the base of the picture and the passes of the next steps beside the frames
   * (Backend.prepare(), Sim.prepare(), ADR 0105). The picture comes first, also when a paint asks before the first
   * frame: the compiler then takes it before the passes of the steps. Until both are built, frames run no step of
   * their own. After a start the steps also wait until a frame has drawn the dish (shownDue), so a frame shows the
   * dish before the first step, also when no frame drew it during the build. The rest of the picture (the film, the
   * skirt, the scent view) comes after the passes of the steps, and the steps do not wait for it. Forced steps run at
   * once and build what they lack. A failed build leaves the steps to their first use, which reports the error as
   * before.
   */
  private prepareSteps() {
    const { sim, settings, view } = this;
    if (!this.prepares || !sim.prepare) return;
    const picture = this.backend.prepare?.(sim, settings, view);
    const built = Promise.all([picture, sim.prepare()]);
    // The rest of the picture after the passes of the steps; the steps do not wait for it.
    this.backend.prepare?.(sim, settings, view, true).catch(() => undefined);
    const done: Promise<void> = built
      .catch(() => undefined)
      .then(() => {
        if (this.preparing === done) this.preparing = undefined;
        // The first frame after the build draws it: a frame skips the draw while nothing changed.
        if (this.sim === sim) this.invalidate();
      });
    this.preparing = done;
  }

  /**
   * Paints the slime of the edit list again (ADR 0055, decision 7): after a reset of the simulation, which clears
   * every stamp, and when a switch of the model gives the model its field again. The simulation gets the edits that it
   * holds from the first slime edit on, in their order: a stroke of the Slime tool stamps its open cells, and an erase
   * and a wall clear the stamp of theirs (Sim.paintSlime()). An erase or a wall before the first slime edit clears
   * nothing in a field without a stamp. The stamp is the one of the current step: 0 after a reset, before the colonies
   * of the start layout Food take their steps (seedAtFood()).
   *
   * The field is then the one that the strokes painted one after another, cell for cell. After the last stroke that
   * reaches a cell and changes the field there, no stroke changes whether the cell is a wall. So the walls of now say
   * for that stroke what the walls said when it was painted.
   */
  private repaintSlime() {
    if (!slimeModel(this.settings)) return;
    const held = this.edits.slice(0, this.painted);
    const first = held.findIndex((e) => e.kind === 'slime');
    if (first < 0) return;
    const { width, height } = this.sim;
    this.sim.paintSlime(held.slice(first).flatMap((e) => strokeOn(e, width, height) ?? []));
  }

  /**
   * The start layout 'food' (ADR 0025): every agent starts dead, and one step of the inoculate tool places about
   * FOOD_START agents of a strain in a disc of FOOD_CELLS cells on a food of the edit list, as Jones starts a foraging
   * run at a food source. Each strain has a food of its own (ADR 0032): strain A the first food stroke of the list,
   * strain B the second, and so on, one step for each, at the start of the stroke. A food stroke is a dab or every
   * segment of one drag, as a food site of the flow is (ADR 0029, decision 17; sites.ts foodStrokes()): so a dragged
   * line is one food here too. A start spot of a scene takes the place of a food (ADR 0066): strain A starts at the
   * first start spot of the list, if there is one, strain B at the second, and so on. A strain without either starts
   * without agents. About FOOD_TRIES dead agents try a random point of the disc; with the rule one agent takes each
   * cell they hit (about FOOD_START), and without it about FOOD_START agents try. The steps are the first steps of the
   * run, the same in every run of a seed. With one strain it is the one step on the first food that it was.
   *
   * While the rules of stage 4 run, the step of a strain comes after its start territory: the open cells within
   * TERRITORY.rim cells of the disc join the territory of the strain (ADR 0067, decision 4; ADR 0068). No agent of the
   * strain lives before its step, so the steps of the strains before change nothing of its territory.
   */
  private seedAtFood() {
    if (this.settings.layout !== 'food') return;
    const foods = foodStrokes(this.edits).map((stroke) => stroke[0]);
    const starts = this.edits.filter((e) => e.kind === 'start');
    const agents = strainAgents(this.settings.strains, this.sim.agents);
    this.settings.strains.forEach((_, strain) => {
      const food = starts[strain] ?? foods[strain];
      const at = food && strokeOn(food, this.sim.width, this.sim.height);
      if (!at) return;
      const dead = Math.max(1, agents[strain] ?? 0);
      const revive = Math.min(1, (this.settings.collisions ? FOOD_TRIES : FOOD_START) / dead);
      const [x, y] = at.from;
      if (territoryOn(this.settings)) this.sim.addTerritory(strain, x, y, FOOD_RADIUS + TERRITORY.rim);
      this.sim.run(1, { kind: AgentToolKind.inoculate, x, y, radius: FOOD_RADIUS, strain, revive });
    });
  }

  /**
   * Removes food, light, walls, electrodes and painted slime, also from simulations built later. Strokes not painted
   * yet go too. The simulation also clears the slime that the colony left (Sim.clearEnvironment()).
   */
  clearEnvironment() {
    this.edits = [];
    this.painted = 0;
    this.placement = undefined;
    [this.running, this.queue] = [undefined, []];
    if (this.live) {
      this.sim.clearEnvironment();
      this.sim.foodSites(NO_SITES);
    }
    this.onEdits?.();
  }

  /**
   * The next frame draws, whatever it shows: the canvas may have lost its picture. The page calls this after it set
   * the size of the canvas, which clears it, and when the tab shows again.
   */
  invalidate() {
    this.stale = true;
  }

  /** Whether the last frame drew its whole picture: a part of it can still be being built (Drawn). */
  get whole(): boolean {
    return !this.stale;
  }

  fitView() {
    // The page calls this after it set the size of the canvas, which clears the canvas.
    this.stale = true;
    const { width, height } = this.sim;
    // The sweeps that wait judge the grid on screen until now: they finish before it changes.
    if ((this.viewGrid?.[0] !== width || this.viewGrid[1] !== height) && this.sweepFor()) this.onEdits?.();
    this.viewGrid = [width, height];
    this.view = this.fittedView();
    this.fitted = { center: [...this.view.center], scale: this.view.scale };
  }

  /** The view that shows the whole grid in the free part of the canvas (`covered`). */
  fittedView(): View {
    const { width, height } = this.sim;
    const { left, right, top, bottom } = this.covered?.() ?? { left: 0, right: 0, top: 0, bottom: 0 };
    const free = [
      Math.max(1, this.canvas.width - left - right),
      Math.max(1, this.canvas.height - top - bottom),
    ] as const;
    const scale = Math.max(width / free[0], height / free[1]);
    return {
      center: [width / 2 + ((right - left) / 2) * scale, height / 2 + ((bottom - top) / 2) * scale],
      scale,
    };
  }

  /** Whether the view is the one that fitView() set: the user has not moved it since. */
  get untouched(): boolean {
    const { center, scale } = this.view;
    const { fitted } = this;
    return scale === fitted?.scale && center[0] === fitted.center[0] && center[1] === fitted.center[1];
  }

  /** Fits the view again after `covered` changed, unless the user moved it. A rebuild fits it by itself. */
  refit() {
    if (!this.rebuilding && this.untouched) this.fitView();
  }

  /**
   * The canvas has another size now; `oldW` × `oldH` is the size before. A view that the user moved keeps its middle and
   * the cells along the short side of the canvas, so that a new window size loses no zoom. A fitted view fits again.
   */
  resized(oldW: number, oldH: number) {
    this.stale = true;
    if (this.untouched) {
      this.fitView();
      return;
    }
    const short = Math.min(this.canvas.width, this.canvas.height);
    this.view.scale *= Math.min(oldW, oldH) / Math.max(1, short);
  }

  /** Grid position (cells) under a canvas pixel. */
  toGrid(px: number, py: number): [number, number] {
    const { center, scale } = this.view;
    return [(px - this.canvas.width / 2) * scale + center[0], (py - this.canvas.height / 2) * scale + center[1]];
  }

  /** The canvas pixel over a grid position (cells): the inverse of toGrid(). */
  toCanvas(x: number, y: number): [number, number] {
    const { center, scale } = this.view;
    return [(x - center[0]) / scale + this.canvas.width / 2, (y - center[1]) / scale + this.canvas.height / 2];
  }

  /** The grid the view shows (width, height): toGrid() gives its cells. Undefined before the first simulation. */
  get gridOnScreen(): readonly [number, number] | undefined {
    return this.viewGrid;
  }

  zoomAt(px: number, py: number, factor: number) {
    const before = this.toGrid(px, py);
    this.view.scale = Math.min(8, Math.max(0.02, this.view.scale / factor));
    const after = this.toGrid(px, py);
    this.view.center = [this.view.center[0] + before[0] - after[0], this.view.center[1] + before[1] - after[1]];
  }

  panBy(dxPx: number, dyPx: number) {
    this.view.center = [this.view.center[0] - dxPx * this.view.scale, this.view.center[1] - dyPx * this.view.scale];
  }

  /**
   * A brush stroke in cells of the grid on screen (toGrid()); the next frame paints it. It is kept with that grid:
   * during a rebuild the view still shows the old grid, and the new one gets the stroke where it was drawn. Before
   * the first simulation exists no grid is on screen, so the stroke is dropped. So is a stroke that does not clearly
   * paint a cell (paintsCell()), such as one beside a box, outside the dish or light that rounds to 0 there: it
   * changes nothing on screen, and on another grid or arena it must not either. Positions and radius go to the
   * nearest whole STEP first, and the stroke is painted and recorded so: a shared link then holds it exactly.
   */
  paint(stroke: Stroke) {
    if (![...stroke.from, ...stroke.to, stroke.radius].every(Number.isFinite) || !this.viewGrid) return;
    const s: Stroke = {
      ...stroke,
      from: [snap(stroke.from[0]), snap(stroke.from[1])],
      to: [snap(stroke.to[0]), snap(stroke.to[1])],
      radius: Math.max(MIN_RADIUS, snap(stroke.radius)),
    };
    if (!paintsCell(s, ...this.viewGrid, this.settings.boundary)) return;
    const edit = fromStroke(s, this.viewGrid, this.settings.boundary);
    this.edits.push(edit);
    this.placement?.push(edit);
    if (edit.kind === 'erase' || edit.kind === 'wall') this.queue.push(edit);
    this.sweepFor(PAINT_ROWS);
    this.onEdits?.();
  }

  /** False while a sweep waits for frames (sweepFor()). */
  get swept() {
    return !this.running && this.queue.length === 0;
  }

  /**
   * After a stroke that clears, the sweep deletes the edits that later strokes cleared completely on the grid on
   * screen and the erases that clear nothing there any more (sweep.ts). That changes no byte there, and an erased
   * food stays gone on every other grid. Runs the sweeps that wait for about `rows` rows of work or until
   * performance.now() reaches `until`, and deletes what they find; true if that was an edit. A long sweep goes on in
   * the next frame.
   */
  private sweepFor(rows = Infinity, until = Infinity): boolean {
    let [work, deleted] = [0, false];
    while (work < rows && (until === Infinity || performance.now() < until)) {
      if (!this.running) {
        const edit = this.queue.shift();
        if (!edit || !this.viewGrid) return deleted;
        const x = this.edits.lastIndexOf(edit);
        if (x < 0) continue; // an earlier sweep deleted it
        const [w, h] = this.viewGrid;
        let placement = this.placement;
        if (placement?.w !== w || placement.h !== h || placement.length !== this.edits.length)
          this.placement = placement = new Placement(w, h, this.edits);
        this.running = sweeping(placement, x);
      }
      const step = this.running.next();
      if (!step.done) work += step.value;
      else {
        this.running = undefined;
        deleted = this.delete(step.value) || deleted;
      }
    }
    return deleted;
  }

  /** Deletes the edits a sweep found: true if there was one. */
  private delete(gone: ReadonlySet<number>): boolean {
    if (gone.size === 0) return false;
    // The simulation holds the first `painted` edits. One of them that goes keeps its cells there until the strokes
    // that cleared them are painted, also when those go too: so the simulation gets every stroke recorded so far.
    // With a slime field it gets them in every case (ADR 0055, decision 7): an erase that clears no edit still clears
    // the slime that the colony left, and the sweep can delete it before a frame painted it.
    if (this.live && (slimeModel(this.settings) || [...gone].some((i) => i < this.painted))) this.flushEnv();
    this.painted -= [...gone].filter((i) => i < this.painted).length;
    compact(this.edits, gone);
    this.placement?.remove(gone);
    if (this.live) this.syncSites();
    return true;
  }

  /**
   * Whether the simulation holds every edit made so far. An edit waits for the next frame, and a turn of the loop runs
   * no frame while the GPU is behind (tick()). A read of the environment is complete only after this is true.
   */
  get allPainted(): boolean {
    return this.painted === this.edits.length;
  }

  /**
   * Paints the edits the current simulation does not hold yet, mapped to its grid, in one call. Each goes through the
   * canonical frame of the arena it was painted in (strokeOn()), whatever arena the simulation runs in. A start spot
   * paints nothing (ADR 0066): the simulation does not get it.
   */
  private flushEnv() {
    if (this.painted === this.edits.length) return;
    const { width, height } = this.sim;
    const strokes = this.edits.slice(this.painted).map((e) => strokeOn(e, width, height));
    // A new simulation maps every edit onto the grid on screen: the sweep keeps them instead of mapping them again. On
    // the same grid it keeps its placement, and with it what earlier sweeps found.
    const kept = this.placement;
    const same = kept?.w === width && kept.h === height && kept.length === this.edits.length;
    if (this.painted === 0 && this.viewGrid?.[0] === width && this.viewGrid[1] === height && !same) {
      this.placement = new Placement(width, height);
      for (const s of strokes) this.placement.add(s);
    }
    this.painted = this.edits.length;
    this.sim.paint(strokes.filter((s): s is Painted => s !== undefined && paints(s.kind)));
    this.syncSites();
    // A wall can call for the passes whose sensors check for walls.
    this.prepareSteps();
  }

  /**
   * The food sites of the flow in the tubes (ADR 0029, decision 17): each food stroke of the edits that the simulation
   * holds, a dab or the segments of one drag (sites.ts foodStrokes()), with the cells that it paints on the grid of the
   * simulation, in the order of the list. After each paint, after the sweep deleted edits, after a load and when the
   * flow turns on. Only the flow reads the sites: while it is off, a paint does not map the list again.
   */
  private syncSites() {
    if (!flowOn(this.settings)) return;
    const { width, height } = this.sim;
    const strokes = foodStrokes(this.edits.slice(0, this.painted)).map((stroke) =>
      stroke.flatMap((e) => strokeOn(e, width, height) ?? []),
    );
    this.sim.foodSites(this.siteCells.sites(strokes, width, height, this.settings.boundary));
  }

  /**
   * The agent tool held during the next frame. Call it every frame while the tool is held (App.svelte). A tool whose
   * brush reaches no cell of the arena, such as one held on the free space beside a closed lattice (ADR 0026), can
   * change nothing: it is idle, so a paused hold runs no step. On a periodic grid every brush reaches the grid.
   */
  agentTool(tool: HeldTool) {
    const { x, y, radius } = tool;
    const brush = { kind: 'erase' as const, from: [x, y] as [number, number], to: [x, y] as [number, number], radius };
    const reaches = this.live && paintsCell(brush, this.sim.width, this.sim.height, this.settings.boundary);
    this.pendingTool = reaches ? tool : { ...tool, idle: true };
  }

  /** Called when a frame throws; the loop stops instead of failing silently. */
  onError: ((err: unknown) => void) | undefined;

  /**
   * One turn of the frame loop at `now` (ms): a frame, unless MAX_IN_FLIGHT frames are in flight. Then the GPU is
   * behind, and the loop starts no new work for it: the budget hears of it (FrameBudget.held), and the next turn runs
   * the steps of the time since the last frame. Returns whether the frame ran.
   */
  tick(now: number): boolean {
    if (this.budget.pending >= MAX_IN_FLIGHT && !this.rebuilding) {
      this.budget.held();
      return false;
    }
    this.frame(now);
    return true;
  }

  start() {
    const loop = (now: number) => {
      try {
        this.tick(now);
      } catch (err) {
        this.onError?.(err);
        return;
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  /**
   * One frame: a slice of a long sweep, new strokes, as many steps as the speed asks for and the GPU keeps up with,
   * then one render. When the GPU falls behind, the steps per frame drop (budget.ts), so a slow GPU lowers the
   * simulation speed instead of the frame rate.
   *
   * The render runs only if the frame shows something new (ADR 0028): another state of the simulation (a step, a
   * reset, a stroke, a clear, a new simulation), other settings, another view or canvas size, other auto levels, a
   * part of the picture that the last frame could not draw yet, or a call of invalidate(). After the last change
   * SETTLE_FRAMES frames still draw. Then the canvas keeps its picture and the GPU stays idle, as while paused: before,
   * a paused scene drew the same picture in every frame.
   *
   * A held agent tool acts on every step of the frame. The frame stands for its interval (budget.ts, at most 100 ms),
   * and each step for its share of that time. So without the rule an inoculation places the same amount per second of
   * holding at any frame rate and speed (ADR 0023). With the rule, only the free cells of the brush take agents, and
   * a cell becomes free when its agent walks off: the amount then also goes up with the steps per second. The speed
   * sets these, at any frame rate. A frame without a step passes its time on to the next step. While paused, a held
   * tool runs PAUSED_TOOL_STEPS steps per second, so that it acts. An idle one (HeldTool) runs none and keeps no
   * time: its steps would only move the paused scene.
   */
  frame(now: number, forceSteps?: number) {
    try {
      this.frameOf(now, forceSteps);
    } catch (err) {
      if (!(err instanceof OutOfMemoryError)) throw err;
      this.outOfMemory(err);
    }
  }

  private frameOf(now: number, forceSteps?: number) {
    if (this.rebuilding) return;
    this.prepareStart();
    // While the passes of the steps are built (prepareSteps()), and after a start until a frame has drawn the dish,
    // the frame draws and runs no step of its own. Steps asked for by hand run at once. The colonies of a start come
    // first, before any new stroke.
    const waits = (this.preparing !== undefined || this.shownDue) && forceSteps === undefined;
    if (this.seedDue && !waits) {
      this.seedDue = false;
      this.seedAtFood();
    }
    if (!this.seedDue) {
      if (this.sweepFor(Infinity, performance.now() + FRAME_MS)) this.onEdits?.();
      this.flushEnv();
    }
    const planned = this.budget.next(
      now,
      this.paused || forceSteps !== undefined || waits ? 0 : (this.pace ?? this.settings.speed),
    );
    const pausedHold = this.paused && forceSteps === undefined;
    const held = this.pendingTool && !(pausedHold && this.pendingTool.idle) ? this.pendingTool : undefined;
    this.pendingTool = undefined;
    this.heldFor = held ? this.heldFor + this.budget.interval / 1000 : 0;
    let steps = forceSteps ?? planned;
    if (waits) steps = 0;
    else if (held && pausedHold) {
      this.pausedSteps += (this.budget.interval / 1000) * PAUSED_TOOL_STEPS;
      steps = Math.floor(this.pausedSteps + SLACK);
      this.pausedSteps -= steps;
    } else this.pausedSteps = 0;
    // Only for the steps that the budget gives. Steps asked for by hand run as asked, and a tool held while paused
    // keeps its 60 steps per second at any frame rate (ADR 0023): those frames are light.
    if (this.sortOwnTurn && forceSteps === undefined && !this.paused && steps > 0 && this.sim.sortDue?.(steps)) {
      this.sim.sortNow?.();
      steps--;
    }
    if (steps > 0) {
      this.sim.run(steps, held && stepTool(held, this.heldFor / steps));
      this.heldFor = 0;
    }
    this.frames++;
    const { center, scale } = this.view;
    const [x, y] = center;
    const { width, height } = this.canvas;
    const { sim, settings } = this;
    const levels = this.backend.levels();
    const s = this.shown;
    const same =
      s !== undefined &&
      !this.stale &&
      s.sim === sim &&
      s.step === sim.step &&
      s.revision === sim.revision &&
      s.settings === settings &&
      s.x === x &&
      s.y === y &&
      s.scale === scale &&
      s.width === width &&
      s.height === height &&
      near(s.levels.gain, levels.gain) &&
      near(s.levels.black, levels.black) &&
      near(s.levels.strand, levels.strand) &&
      nearAll(s.levels.whites, levels.whites);
    if (!same) this.settling = SETTLE_FRAMES;
    if (this.settling === 0) return; // the canvas shows this frame already
    this.settling--;
    this.shown = { sim, step: sim.step, revision: sim.revision, settings, x, y, scale, width, height, levels };
    // A picture that is still being built is not the one to keep.
    const drawn = this.backend.draw(sim, settings, this.view, true);
    this.stale = drawn !== 'whole';
    if (drawn !== 'none') this.shownDue = false;
    this.draws++;
    this.budget.submitted();
    const done = () => {
      this.budget.done(performance.now());
    };
    this.sim.finish().then(done, done);
  }

  /** The current frame as pixels, rendered offscreen at canvas size. */
  capture(): Promise<ImageData> {
    // The view and the size as they are at the call: a zoom or a resize during a wait changes neither (ADR 0105).
    const { width, height } = this.canvas;
    const view: View = { center: [this.view.center[0], this.view.center[1]], scale: this.view.scale };
    return this.ofRun((sim) => this.backend.capture(sim, this.settings, view, width, height));
  }

  /**
   * The auto levels frames use now; the scent view's legend reads the strand from them (Levels.strand). While a new
   * simulation is built no frame draws, and the backend still holds the strand of the old one until the new one starts
   * (forget()): the strand is 0 then, so the legend explains no line of the old run for the new scene.
   */
  levels(): Levels {
    const l = this.backend.levels();
    return this.rebuilding ? { ...l, strand: 0 } : l;
  }

  /**
   * Asks the backend for levels or for a picture of the run of the engine, and gives its answer. The backend can
   * wait: for a measurement that is still running, for the GPU, or for the programs of the scent view. A restart or
   * a rebuild in that time starts a new run: the backend then drops a measurement, or the simulation that it was
   * asked about is gone, and its answer is none of the new run. So the engine asks again, until an answer is for
   * the run that it holds. Without a simulation there is nothing to ask: a rebuild that failed leaves none.
   */
  private async ofRun<T>(ask: (sim: Sim) => Promise<T>): Promise<T> {
    for (;;) {
      while (this.rebuilding) await this.rebuilding;
      if (!this.live) throw new Error('No simulation runs: the last rebuild failed.');
      const run = this.restarts;
      const answer = await ask(this.sim);
      if (this.holds(run)) return answer;
    }
  }

  /**
   * Whether the engine still holds the run that had this count of restarts: every restart and every rebuild counts
   * as one, also a rebuild that has ended by now.
   */
  private holds(run: number): boolean {
    return this.live && !this.rebuilding && this.restarts === run;
  }

  /** Measures auto levels now instead of waiting for the smoothed per-frame measurement. */
  settle(): Promise<Levels> {
    return this.ofRun((sim) => this.backend.settle(sim, this.settings));
  }

  /**
   * PNG of the current frame, with levels measured for it. The levels of the frames stay as they are: the scent view's
   * line goes on from its smoothed strand instead of jumping after an export (ADR 0009). The agents style draws without
   * levels; only the scent view's mark needs them there.
   */
  async snapshot(): Promise<Blob> {
    // The levels and the picture are those of one run: a new run during either asks for both again. The view and the
    // size are those of the click: a zoom or a resize while the levels are measured changes neither (ADR 0105).
    const { width, height } = this.canvas;
    const view: View = { center: [this.view.center[0], this.view.center[1]], scale: this.view.scale };
    const img = await this.ofRun(async (sim) => {
      const measure = this.settings.style !== 'agents' || this.settings.showScent;
      const levels = measure ? await this.backend.measured(sim, this.settings) : undefined;
      return this.backend.capture(sim, this.settings, view, width, height, levels);
    });
    const canvas = new OffscreenCanvas(img.width, img.height);
    canvas.getContext('2d')?.putImageData(img, 0, 0);
    return canvas.convertToBlob({ type: 'image/png' });
  }

  destroy() {
    this.stop();
    this.sim.destroy();
    this.backend.destroy();
  }
}
