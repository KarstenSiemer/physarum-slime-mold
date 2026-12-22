import histogramWgsl from './shaders/histogram.wgsl?raw';
import type { Levels } from './types';

const BINS = 64;
/** Fraction of cells allowed above the white level. */
const WHITE = 0.01;
/**
 * Fraction of cells above the black level (65th percentile). Sparse networks have > 65 % empty
 * cells, so black stays 0; dense fields (Jones' lacunae cover ~60 %) get a dark background.
 */
const BLACK = 0.35;
/** Radiance the white level maps to (before tone mapping). */
const TARGET = 1.3;
/**
 * With one agent per cell the agents are the plasm, and the black level stays at or below this share of the median
 * trail of the cells that hold an agent (ADR 0062). The mean of the diffusion is symmetric, so at the edge of a wide
 * band of plasm the trail is half of the trail inside it: a black level above that half cuts into the plasm.
 */
export const PLASM_EDGE = 0.5;
/** The top of the lowest bin of the histograms: where the median of the agents lies below it, most hold no trail. */
const LOWEST = 2 ** -9.5;

/**
 * Trail level that a `fraction` of all cells exceed, from log₂ histogram bins (see histogram.wgsl).
 * Empty cells count as zero. Undefined if fewer cells than that fraction hold any trail.
 */
export function levelAbove(bins: ArrayLike<number>, cells: number, fraction: number): number | undefined {
  let above = 0;
  for (let b = BINS - 1; b >= 0; b--) {
    above += bins[b] ?? 0;
    if (above >= fraction * cells) return 2 ** ((b + 0.5) / 2 - 10);
  }
  return undefined;
}

/**
 * The trail level that a `fraction` of all cells exceed, read within its log₂ bin: levelAbove() gives the bin's centre,
 * steps of √2. The scent view's line (scent.ts) moves with it, so it must not jump between bins. Within the bin the
 * cells are taken to thin out (or gather) exponentially, at the rate of the bins below and above it: in the tail of the
 * trail fewer cells hold more, so most of a bin's cells lie at its low end. In 60 states of 15 scenes this read the
 * 99th percentile within 3.2 % of the exact one; a flat share within the bin read it up to 20 % high (review of
 * 2026-11-11, ADR 0009). 0 if fewer cells than that fraction hold any trail.
 */
export function levelWithin(bins: ArrayLike<number>, cells: number, fraction: number): number {
  let above = 0;
  for (let b = BINS - 1; b >= 0; b--) {
    const n = bins[b] ?? 0;
    if (n > 0 && above + n >= fraction * cells) {
      const need = fraction * cells - above; // cells of this bin above the level
      const rate = Math.min(8, Math.max(-8, 0.5 * Math.log(((bins[b + 1] ?? 0) + 1) / ((bins[b - 1] ?? 0) + 1))));
      // The share x of the bin below the level: the cells above x are need.
      const x = Math.abs(rate) < 1e-6 ? 1 - need / n : Math.log(Math.exp(rate) - (need * Math.expm1(rate)) / n) / rate;
      return 2 ** ((b + Math.min(1, Math.max(0, x))) / 2 - 10);
    }
    above += n;
  }
  return 0;
}

/**
 * The trail of a strand for the scent view's line: the white level's percentile, within its bin (Levels.strand), and
 * never below `floor`, the floor of the white level in the trail of the model (whiteFloor(), ADR 0090).
 */
export const strandLevel = (bins: ArrayLike<number>, cells: number, floor = 0) =>
  Math.max(levelWithin(bins, cells, WHITE), floor);

/** Share of a new measurement that the strand level takes: slower than the exposure, so the line does not jitter. */
export const STRAND_BLEND = 0.1;

/**
 * The median of the trail of the cells that hold an agent, from their histogram `held`, read within its bin
 * (levelWithin()). A cell with an agent and without trail counts in the lowest bin (histogram.wgsl `held`). Undefined
 * while no cell holds an agent.
 */
export function plasmLevel(held: ArrayLike<number>): number | undefined {
  let agents = 0;
  for (let b = 0; b < BINS; b++) agents += held[b] ?? 0;
  return agents > 0 ? levelWithin(held, agents, 0.5) : undefined;
}

/**
 * The floor of the white level (ADR 0090): the median trail of the cells that hold an agent (plasmLevel()). 0 while no
 * cell holds an agent, and while their median lies in the lowest bin: most of the agents hold no trail yet, as in the
 * step of an inoculation, and the floor would give a gain of a thousand.
 */
export function whiteFloor(held?: ArrayLike<number>): number {
  const plasm = held && plasmLevel(held);
  return plasm !== undefined && plasm > LOWEST ? plasm : 0;
}

/**
 * Auto levels: black at the 65th, white at the 99th percentile (like Fogleman's percentile levels). `held`: the
 * histogram of the same trail over the cells that hold an agent: with one agent per cell (`one`) the cells of the
 * agents, without the rule the cells that an agent moved into in the step.
 * - The white level is never below the median trail of those cells (whiteFloor(), ADR 0090). A colony on less than 1 %
 *   of the grid puts the 99th percentile on the faint trail that the diffusion spreads around it, and the picture drew
 *   its plasm as a blob. Where the agents cover more than about 2 % of the grid, the 99th percentile lies above it.
 * - With one agent per cell the black level stays at or below PLASM_EDGE times their median (ADR 0062): the 65th
 *   percentile takes 65 % of the grid for background, and where the plasm covers more than 35 % of it, it would draw
 *   the weaker part of the plasm black. Without the rule agents share cells, and the 65th percentile is the look of
 *   the dense scenes.
 * Undefined for an (almost) empty field: fewer than 1 % of the cells hold trail, and no agent holds trail.
 */
export function levels(
  bins: ArrayLike<number>,
  cells: number,
  held?: ArrayLike<number>,
  one = true,
): { black: number; gain: number; white: number } | undefined {
  const white = Math.max(levelAbove(bins, cells, WHITE) ?? 0, whiteFloor(held));
  if (white === 0) return undefined; // (almost) empty field: keep the old levels
  const plasm = one && held ? plasmLevel(held) : undefined;
  const edge = plasm === undefined ? Infinity : PLASM_EDGE * plasm;
  const black = Math.min(levelAbove(bins, cells, BLACK) ?? 0, 0.8 * white, edge);
  return { black, gain: TARGET / (white - black), white };
}

/**
 * The white level of each strain (ADR 0113): the trail of that strain that 1 % of all cells exceed, read within its bin
 * as the strand is (levelWithin()), from a histogram of each strain (histogram.wgsl `strains`). 0 for a strain on
 * fewer than 1 % of the cells.
 */
export const strainWhites = (bins: readonly ArrayLike<number>[], cells: number): number[] =>
  bins.map((b) => levelWithin(b, cells, WHITE));

/** The largest gain that Balance strains gives a strain: a strain with almost no trail must not turn to noise. */
export const BALANCE_MAX = 50;

/**
 * The factor of each of the 4 strains for Balance strains (ADR 0113): at `balance` 1 each strain is scaled so that its
 * white level meets the highest white level of the strains, at 0 none is scaled, and between the two by the power
 * `balance` of that ratio. A factor is never below 1 nor above BALANCE_MAX. A strain without a white level keeps 1,
 * and so does every strain without `whites`.
 */
export function strainGains(whites: readonly number[] | undefined, balance: number): [number, number, number, number] {
  const top = Math.max(0, ...(whites ?? []));
  const gain = (i: number) => {
    const w = whites?.[i] ?? 0;
    if (!(w > 0) || !(top > 0) || balance <= 0) return 1;
    return Math.min(BALANCE_MAX, Math.max(1, (top / w) ** balance));
  };
  return [gain(0), gain(1), gain(2), gain(3)];
}

/** The levels of a measurement, with its white level and the floor of it (levels(), whiteFloor()). */
export type Measured = Levels & { white: number; floor: number };

/**
 * The levels of the frames, the floor of their last measurement (0 before the first), and whether the trail under a
 * new colony still builds up (smooth(), ADR 0094).
 */
export type Frames = Levels & { floor: number; building: boolean };

/**
 * The levels of the frames after a measurement `l`: they take the share `blend` of it, so the picture changes slowly,
 * and the strand the share STRAND_BLEND (none with a `blend` of 0). But the floor of the white level holds at once
 * (ADR 0090): where the white level of the frames lies below it, they take the whole measurement.
 * The build-up of a new colony (ADR 0094): its floor sets the white level and rises at every measurement, from a
 * measurement without a floor to the first whose floor does not rise. Its trail grows by up to 2.6 times from one frame
 * to the next, and a measurement reaches the frames one frame late. So the frames take each measurement of the
 * build-up as if its floor were the floor grown once more by its last rise: the floor of the next frame. A `blend` of
 * 1 takes the measurement as it is.
 */
export function smooth(now: Frames, l: Measured, blend: number): Frames {
  const building = l.white <= l.floor && l.floor > now.floor && (now.floor === 0 || now.building);
  const ahead = building && now.floor > 0 && blend < 1 ? (l.floor * l.floor) / now.floor : l.floor;
  const gain = ahead === l.floor ? l.gain : TARGET / (ahead - l.black);
  const jump = blend === 1 || TARGET / now.gain + now.black < ahead;
  const share = jump ? 1 : blend;
  return {
    gain: now.gain + (gain - now.gain) * share,
    black: now.black + (l.black - now.black) * share,
    strand: now.strand + (l.strand - now.strand) * (jump || now.strand === 0 ? 1 : blend && STRAND_BLEND),
    // The white levels of the strains (ADR 0113) move as the gain does, and a strain without one takes it at once.
    ...(l.whites
      ? {
          whites: l.whites.map((w, i) => {
            const was = now.whites?.[i] ?? 0;
            return was > 0 ? was + (w - was) * share : w;
          }),
        }
      : now.whites
        ? { whites: now.whites }
        : {}),
    floor: l.floor,
    building,
  };
}

/**
 * Whether the frames measure again in the next frame, not after their usual pause (ADR 0090): while the floor sets
 * the white level, the colony is small, and its trail can double in two frames. While a measurement gives nothing,
 * a colony on an empty dish must not wait for the next turn either. Such a measurement only holds the floor: it has
 * a `blend` of 0 in smooth(), so the picture brightens at the pace of before.
 */
export const measureSoon = (l: Measured | undefined) => !l || l.white <= l.floor;

/**
 * The trail that a frame draws, the trail of the model (the same texture without the picture of the tubes), with one
 * agent per cell the agents per cell (Simulation.agentCells), and without the rule the agents that moved into each
 * cell in the step, four strains per cell (Simulation.movedCells). levels() reads the trail of those cells.
 */
export type Trails = [
  drawn: GPUTexture,
  model: GPUTexture,
  agentCells: GPUBuffer | undefined,
  movedCells: GPUBuffer | undefined,
];

/** The entry points of histogram.wgsl. */
type Histogram = 'histogram' | 'held' | 'moved' | 'strains';

/** Auto exposure: a GPU histogram every few frames, read back without stalling, smoothed over time. */
export class AutoExposure {
  private readonly module: GPUShaderModule;
  /**
   * The histogram (histogram.wgsl `histogram`), the one over the cells that hold an agent (`held`) and the one over
   * the cells that an agent moved into, without the rule (`moved`, ADR 0090), each built without blocking at the first
   * measurement that needs it (ADR 0049, ADR 0105). Until it is built, a measurement waits, and frames keep the levels.
   */
  private readonly pipelines: Partial<Record<Histogram, GPUComputePipeline>> = {};
  private readonly builds: Partial<Record<Histogram, Promise<void>>> = {};
  private readonly bins: GPUBuffer;
  /** The histograms of the 4 strains (histogram.wgsl `strains`), made anew at the first measurement that needs them. */
  private strainBins: GPUBuffer | undefined;
  private readonly readback: GPUBuffer;
  /** The measurement whose readback is still on its way. */
  private pending: Promise<void> | undefined;
  /** Counts reset() calls: a readback of a replaced simulation must not change the new levels. */
  private generation = 0;
  private frame = 0;
  /** Measure in the next frame, not only in every sixth one (measureSoon()). */
  private soon = true;
  /** A turn of every sixth frame has come, and no measurement has taken its share yet (smooth()). */
  private due = true;
  /** Linear gain from trail units to radiance, applied after subtracting `black`. */
  gain = 0;
  /** Summed trail level shown as black. */
  black = 0;
  /** The trail of a strand (Levels.strand). */
  strand = 0;
  /** The floor of the last measurement (Frames). */
  floor = 0;
  /** The trail under a new colony still builds up (Frames). */
  building = false;
  /** The white level of each strain (Levels.whites), while the measurements count them (`perStrain`). */
  whites: readonly number[] | undefined;
  /**
   * Whether a measurement also counts the trail of each strain, for Balance strains (ADR 0113). The frames set it from
   * their settings: only a frame with more than one strain and a balance above 0 needs it.
   */
  perStrain = false;

  constructor(private readonly device: GPUDevice) {
    this.module = device.createShaderModule({ code: histogramWgsl });
    this.bins = device.createBuffer({
      size: BINS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    // Four histograms: the trail that the frame draws, the trail of the model where that is another one, and the same
    // two over the cells that hold an agent. Then the 4 of the strains (ADR 0113).
    this.readback = device.createBuffer({ size: BINS * 32, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  }

  /**
   * Builds the pipeline of a histogram without blocking. A failed build falls back to the build that does not wait,
   * which reports its error to the device.
   */
  private build(entryPoint: Histogram): Promise<void> {
    const descriptor = { layout: 'auto' as const, compute: { module: this.module, entryPoint } };
    this.builds[entryPoint] ??= this.device.createComputePipelineAsync(descriptor).then(
      (p) => {
        this.pipelines[entryPoint] ??= p;
      },
      () => {
        this.pipelines[entryPoint] ??= this.device.createComputePipeline(descriptor);
      },
    );
    return this.builds[entryPoint];
  }

  /**
   * Call once per frame; `fallback` is the gain of the frames until the first measurement. `trails`: see read(). It is the source of
   * every measurement, so the frames, a PNG and a test measure the same textures and the same agents.
   */
  update(trails: () => Trails | undefined, fallback: number): number {
    if (this.gain === 0) this.gain = fallback;
    if (this.frame++ % 6 === 0) this.due = true;
    if (this.pending || !(this.due || this.soon)) return this.gain;
    // No measurement is running, so this one encodes at once, with the textures of this frame. Between two turns it
    // only holds the floor of the white level (measureSoon()).
    void this.measure(trails, this.due ? 0.25 : 0);
    this.due = false;
    return this.gain;
  }

  /**
   * Measures now; `blend` 1 jumps to the result (tests), smaller values smooth. Waits for a measurement that is still
   * running, so `blend` 1 always gets its own. `trails`: see read().
   */
  async measure(trails: () => Trails | undefined, blend = 1): Promise<void> {
    const l = await this.read(trails);
    if (l) this.apply(l, blend);
    this.soon = measureSoon(l);
  }

  /**
   * The levels measured now, without changing the levels that frames use: an export draws with them, and the line of
   * the scent view goes on from its smoothed strand (ADR 0009). Undefined for an (almost) empty field or a replaced
   * simulation. `trails` gives the trail that the frame draws, the trail of the model, where the frame draws another
   * one (the picture of the tubes, ADR 0034: the strand is a level of the model's trail), and with one agent per cell
   * the agents per cell (Trails). It is asked after the wait
   * for a measurement that is still running: new settings can free a texture meanwhile (the picture of the tubes, the
   * view of a step that moves first). It gives nothing if the simulation was destroyed in that time.
   */
  async read(trails: () => Trails | undefined): Promise<Measured | undefined> {
    let textures: Trails | undefined;
    for (;;) {
      while (this.pending) await this.pending;
      textures = trails();
      if (!textures) return undefined;
      // The pipelines that this measurement needs. Until they are built it waits as for a measurement before it, and
      // then asks for the textures again: they can be freed meanwhile.
      const [, , agentCells, movedCells] = textures;
      const kinds: Histogram[] = [
        'histogram',
        ...(agentCells ? ['held' as const] : movedCells ? ['moved' as const] : []),
        ...(this.perStrain ? ['strains' as const] : []),
      ];
      const missing = kinds.filter((k) => !this.pipelines[k]);
      if (missing.length === 0) break;
      this.pending = Promise.all(missing.map((k) => this.build(k)))
        .then(() => undefined)
        .finally(() => (this.pending = undefined));
    }
    const run = this.histogram(this.perStrain, ...textures);
    this.pending = run
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => (this.pending = undefined));
    return run;
  }

  private apply(l: Measured, blend: number) {
    ({
      gain: this.gain,
      black: this.black,
      strand: this.strand,
      floor: this.floor,
      building: this.building,
      whites: this.whites,
    } = smooth(this, l, blend));
  }

  /**
   * The black level and the gain from the trail that the frame draws, and the strand from the trail of the model. Two
   * more histograms count both trails over the cells that hold an agent (levels(), strandLevel()): with one agent per
   * cell over `agentCells`, without the rule over the cells that an agent moved into (`movedCells`). All histograms go
   * into one submission, before any wait: a texture may be freed while the readback is on its way.
   */
  private async histogram(
    perStrain: boolean,
    trail: GPUTexture,
    model: GPUTexture,
    agentCells?: GPUBuffer,
    movedCells?: GPUBuffer,
  ): Promise<Measured | undefined> {
    const generation = this.generation;
    const textures = model === trail ? [trail] : [trail, model];
    const cellsOf = agentCells ?? movedCells;
    const enc = this.device.createCommandEncoder();
    /** One histogram of `texture` into part `slot` of the readback; `occ`: over the cells that hold an agent. */
    const count = (texture: GPUTexture, slot: number, occ?: GPUBuffer) => {
      const kind = !occ ? 'histogram' : agentCells ? 'held' : 'moved';
      // read() waited for the build.
      const pipeline = this.pipelines[kind];
      if (!pipeline) throw new Error(`The histogram ${kind} is not built.`);
      enc.clearBuffer(this.bins);
      const pass = enc.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(
        0,
        this.device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: texture.createView() },
            { binding: 1, resource: { buffer: this.bins } },
            ...(occ ? [{ binding: 2, resource: { buffer: occ } }] : []),
          ],
        }),
      );
      pass.dispatchWorkgroups(Math.ceil(texture.width / 16), Math.ceil(texture.height / 16));
      pass.end();
      enc.copyBufferToBuffer(this.bins, 0, this.readback, slot * BINS * 4, BINS * 4);
    };
    textures.forEach((texture, i) => {
      count(texture, i);
      if (cellsOf) count(texture, 2 + i, cellsOf);
    });
    // The 4 strains of the trail that the frame draws (ADR 0113), after the 4 histograms above.
    const strains = perStrain ? this.pipelines.strains : undefined;
    if (perStrain && !strains) throw new Error('The histogram strains is not built.');
    if (strains) {
      this.strainBins ??= this.device.createBuffer({
        size: BINS * 16,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
      });
      enc.clearBuffer(this.strainBins);
      const pass = enc.beginComputePass();
      pass.setPipeline(strains);
      pass.setBindGroup(
        0,
        this.device.createBindGroup({
          layout: strains.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: trail.createView() },
            { binding: 4, resource: { buffer: this.strainBins } },
          ],
        }),
      );
      pass.dispatchWorkgroups(Math.ceil(trail.width / 16), Math.ceil(trail.height / 16));
      pass.end();
      enc.copyBufferToBuffer(this.strainBins, 0, this.readback, 4 * BINS * 4, BINS * 16);
    }
    this.device.queue.submit([enc.finish()]);
    const cells = trail.width * trail.height;
    try {
      await this.readback.mapAsync(GPUMapMode.READ);
      const all = new Uint32Array(this.readback.getMappedRange());
      const part = (k: number) => all.subarray(k * BINS, (k + 1) * BINS);
      const [drawn, held] = [part(0), cellsOf && part(2)];
      const l = levels(drawn, cells, held, agentCells !== undefined);
      const two = textures.length > 1;
      const strand = strandLevel(two ? part(1) : drawn, cells, whiteFloor(two ? cellsOf && part(3) : held));
      const floor = whiteFloor(held);
      const whites = perStrain ? strainWhites([4, 5, 6, 7].map(part), cells) : undefined;
      this.readback.unmap();
      return l && generation === this.generation ? { ...l, strand, floor, ...(whites ? { whites } : {}) } : undefined;
    } catch {
      return undefined; // device lost or buffer destroyed: nothing to measure
    }
  }

  reset() {
    this.soon = true;
    this.due = true;
    this.gain = 0;
    this.black = 0;
    this.strand = 0;
    this.floor = 0;
    this.building = false;
    this.whites = undefined;
    this.generation++;
  }

  destroy() {
    this.bins.destroy();
    this.strainBins?.destroy();
    this.readback.destroy();
  }
}
