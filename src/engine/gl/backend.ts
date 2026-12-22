import type { Settings } from '../../model/params';
import { at } from '../at';
import {
  levels,
  type Measured,
  measureSoon,
  smooth,
  strainGains,
  strainWhites,
  strandLevel,
  whiteFloor,
} from '../exposure';
import { GpuUnavailableError, OutOfMemoryError } from '../gpu';
import { agentExposure, balanced, detailed, FRONT_LEVEL, meanShare, packView, trailLevel, VIEW_BYTES } from '../render';
import { levelSize, scentLevel, scentLevelSize } from '../scent';
import { frontShown, slimeShown, slimeSteps } from '../slime';
import {
  BYTES_PER_AGENT_GL,
  BYTES_PER_CELL,
  BYTES_PER_CELL_HALF_FLOAT,
  COVERED_BYTES_PER_CELL_HALF_FLOAT,
  DRIFT_BYTES_PER_CELL_GL,
  equilibrium,
  SINK_BYTES_PER_CELL_GL,
  TUBE_MAP_BYTES_PER_CELL_GL,
} from '../sizing';
import type { Backend, Drawn, Levels, View } from '../types';
import {
  allOrNothing,
  clear,
  destroyTarget,
  readTargetAsync,
  target,
  textures,
  uniformBlock,
  type GL,
  type Target,
} from './gl';
import { compile, VIEW_BINDING, viewPrograms, whenBuilt, type Program, type Programs } from './programs';
import { GlSim } from './sim';

const BLOOM_LEVELS = 5;
const SAMPLES = 160; // auto-levels sample grid width
const BINS = 64;

/** What a map of the film of the slime holds (ADR 0057): it is filled again only when one of these changed. */
interface FilmState {
  sim: GlSim;
  stamps: WebGLTexture;
  step: number;
  revision: number;
  life: number;
  boundary: Settings['boundary'];
  variant: number;
}

/** Fallback backend for browsers without WebGPU (ADR 0003). */
export class WebGl2Backend implements Backend<GlSim> {
  readonly kind = 'webgl2';
  readonly description: string;
  readonly lost: Promise<string>;
  readonly supportsCollisions: boolean;
  readonly maxAgents: number;
  readonly maxBufferBytes: number;
  readonly maxGridSide: number;
  readonly bytesPerCell: number;
  readonly bytesPerAgent = BYTES_PER_AGENT_GL;
  readonly coveredBytesPerCell: number;
  /** The map of the tiles of the picture of the tubes and its rows (gl/sim.ts `tubes`), while the flow is on. */
  readonly tubeMapBytesPerCell = TUBE_MAP_BYTES_PER_CELL_GL;
  /** The sink rates in two targets and the pyramid of the sums (gl/sim.ts `sinks`), per strain. */
  readonly sinkBytesPerCell = SINK_BYTES_PER_CELL_GL;
  /** The mean pressures and what the sinks take, for the sensors, a lane per strain (gl/sim.ts `sinks`). */
  readonly driftBytesPerCell = DRIFT_BYTES_PER_CELL_GL;
  private readonly prog: Programs;
  /** For tests: the render programs of another version of render.frag that draw every frame (renderFrom()). */
  private fixed: [Program, Program] | undefined;
  /** For tests: the gel height pass of renderFrom(), or the shipped one. */
  private fixedHeight: [Program, Program] | undefined;
  private readonly viewUbo: WebGLBuffer;
  private readonly viewData = new ArrayBuffer(VIEW_BYTES);
  private bloomChain: Target[] = [];
  private sampleTarget: Target | undefined;
  /** Gel height field: one texel per cell plus a one-cell border (height.frag). */
  private heights: Target | undefined;
  /**
   * The mean of the agents per cell (count-mean.frag, Detail from agents, ADR 0113) and the target that its pass writes
   * next, while the setting is above 0: 16 B per cell (sizing.ts DETAIL_BYTES_PER_CELL). A frame with the setting at
   * 0 frees them.
   */
  private means: [Target, Target] | undefined;
  /** The state whose agents the mean took last, and the number of its updates (render.ts meanShare()). */
  private meanHolds: { sim: GlSim; step: number; updates: number } | undefined;
  /** The scent view's coarse map (scent-down.frag): half the grid's sides, rounded up. */
  private coarse: Target | undefined;
  /** What the coarse map holds: it is filled again only when the scent or the shape changed, or the level or arena. */
  private coarseHolds: { sim: GlSim; step: number; revision: number; level: number; boundary: string } | undefined;
  /** The trail's coarse map (trail-down.frag) for a view zoomed out: half the grid's sides, rounded up. */
  private trailCoarse: Target | undefined;
  /** The map of the film of the slime (slime-film.frag, ADR 0057): one texel per cell, 2 B. */
  private film: Target | undefined;
  /** What the map of the film holds: it is filled again only when one of these changed. */
  private filmHolds: FilmState | undefined;
  /** The map of the growth front (front-map.frag, ADR 0060), and what it holds. */
  private young: Target | undefined;
  private youngHolds: { sim: GlSim; stamps: WebGLTexture; step: number; revision: number; life: number } | undefined;
  /** The coarse map of the film (slime-down.frag) for a view zoomed out: half the grid's sides, rounded up. */
  private filmCoarse: Target | undefined;
  private filmCoarseHolds: (FilmState & { level: number }) | undefined;
  /** What it holds: it is filled again only when the trail changed, or the level (render.ts `trailHolds`). */
  private trailHolds: { sim: GlSim; trail: WebGLTexture; step: number; revision: number; level: number } | undefined;
  private frame = 0;
  private gain = 0;
  private black = 0;
  /** The trail of a strand (Levels.strand). */
  private strand = 0;
  /** The floor of the last measurement, and whether the trail under a new colony still builds up (exposure.ts Frames). */
  private floor = 0;
  private building = false;
  /** The white level of each strain (Levels.whites), while the measurements count them (`perStrain`). */
  private whites: readonly number[] | undefined;
  /** Whether a measurement also samples the trail of each strain, for Balance strains (ADR 0113). */
  private perStrain = false;
  /** The auto-levels measurement whose readback is still on its way. */
  private measuring: Promise<void> | undefined;
  /** Measure in the next frame, not only in every 15th one (exposure.ts measureSoon()). */
  private soon = true;
  /** A turn of every 15th frame has come, and no measurement has taken its share yet (exposure.ts smooth()). */
  private due = true;
  /** Counts forget() calls: a readback of a replaced simulation must not change the new levels. */
  private generation = 0;

  private constructor(
    private readonly gl: GL,
    private readonly floatBlend: boolean,
    canvas: HTMLCanvasElement,
  ) {
    this.prog = compile(gl);
    this.viewUbo = uniformBlock(gl, VIEW_BYTES, VIEW_BINDING);
    this.supportsCollisions = floatBlend;
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    // Claim keys must stay below 2^24 (exact in float32); memory stays moderate on weaker GPUs.
    this.maxAgents = Math.min(2 ** 22, 2048 * maxTex);
    // The gel height field has a one-cell border (heightsFor()), two texels more than the grid. Without
    // float blending the counting panels (gl/sim.ts deposit()) are twice the grid on each side.
    const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    const side = Math.min(
      maxTex,
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
      viewport[0] ?? 0,
      viewport[1] ?? 0,
    );
    this.maxGridSide = Math.min(maxTex - 2, floatBlend ? maxTex : Math.floor(side / 2));
    this.bytesPerCell = floatBlend ? BYTES_PER_CELL : BYTES_PER_CELL_HALF_FLOAT;
    this.coveredBytesPerCell = floatBlend ? 0 : COVERED_BYTES_PER_CELL_HALF_FLOAT;
    this.maxBufferBytes = maxTex * maxTex * 16;
    this.description = `WebGL2 · ${String(gl.getParameter(gl.RENDERER))}`;
    this.lost = new Promise((resolve) => {
      canvas.addEventListener('webglcontextlost', () => {
        resolve('WebGL context lost');
      });
    });
  }

  static create(canvas: HTMLCanvasElement): WebGl2Backend {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new GpuUnavailableError('This browser supports neither WebGPU nor WebGL2.');
    if (!gl.getExtension('EXT_color_buffer_float')) {
      throw new GpuUnavailableError('This browser cannot render to float textures (EXT_color_buffer_float).');
    }
    return new WebGl2Backend(gl, gl.getExtension('EXT_float_blend') !== null, canvas);
  }

  async createSim(settings: Settings, width: number, height: number, agents: number, start = agents): Promise<GlSim> {
    const gl = this.gl;
    // The start for a capacity above the start population, built beside the frames: the reset of the new simulation
    // runs it (ADR 0105).
    if (start < agents) await whenBuilt(gl, [this.prog.later.capacity]);
    while (gl.getError() !== gl.NO_ERROR); // clear stale errors
    let sim: GlSim;
    try {
      sim = new GlSim(gl, this.prog, settings, width, height, agents, this.floatBlend, Math.min(start, agents));
    } catch (err) {
      // GlSim frees what it allocated; only a real out-of-memory may trigger the step-down.
      if (gl.getError() === gl.OUT_OF_MEMORY) throw new OutOfMemoryError(String(err));
      throw err;
    }
    if (gl.getError() === gl.OUT_OF_MEMORY) {
      sim.destroy();
      throw new OutOfMemoryError('WebGL out of memory');
    }
    return sim;
  }

  /**
   * What lies below the scent view in a frame of `sim`: 2 the skirt of the growth front with the film of the slime, 1
   * the film, 0 the picture alone. The film and the skirt need the fields of the simulation (see the frame).
   */
  private below(sim: GlSim, s: Settings): 0 | 1 | 2 {
    const [filmy, fanned] = [slimeShown(s), frontShown(s)];
    if (this.fixed || !(filmy || fanned) || !sim.slimeTexture || !sim.slimeAmountTexture) return 0;
    return fanned && sim.slimeFrontTexture ? 2 : filmy ? 1 : 0;
  }

  draw(sim: GlSim, settings: Settings, view: View, measure: boolean): Drawn {
    const gl = this.gl;
    // Balance strains needs the white level of each strain (ADR 0113).
    this.perStrain = balanced(settings);
    if (measure) {
      // As on WebGPU (exposure.ts AutoExposure.update()): the frames start from the fixed gain until the first
      // measurement, and a measurement brightens them by a quarter of the way. A first measurement that jumped drew a
      // new colony, whose trail doubles from frame to frame, up to three times too bright (ADR 0090).
      if (this.gain === 0) this.gain = 0.4 / equilibrium(settings);
      if (this.frame % 15 === 0) this.due = true;
      if (!this.measuring && (this.due || this.soon)) {
        void this.measure(sim, this.due ? 0.25 : 0);
        this.due = false;
      }
    }
    const ready = this.encode(sim, settings, view, gl.drawingBufferWidth, gl.drawingBufferHeight);
    this.frame++;
    return ready;
  }

  async capture(
    sim: GlSim,
    settings: Settings,
    view: View,
    width: number,
    height: number,
    levels?: Levels,
  ): Promise<ImageData> {
    const gl = this.gl;
    // The engine changes its view in place (a zoom), so the export keeps a copy of it as asked: the wait and the frame
    // see the same view.
    const asked: View = { center: [view.center[0], view.center[1]], scale: view.scale };
    // An export shows the view as asked, with the scent view and the film of the slime: wait for their programs and,
    // zoomed out, for the one of the coarse map of the trail, unless the context is lost.
    const parts = () =>
      this.fixed !== undefined ||
      ((!slimeShown(settings) || this.prog.slimed()) &&
        (!frontShown(settings) || this.prog.fronted()) &&
        (!settings.showScent || (this.prog.scent() && this.prog.viewed(this.below(sim, settings)))));
    // And with Detail from agents for the program of the mean of the agents (ADR 0113).
    const built = () =>
      (trailLevel(asked.scale) === 0 || this.prog.trailDown()) &&
      (!detailed(settings) || this.prog.countMean() !== undefined) &&
      parts();
    while (!built() && !gl.isContextLost()) await new Promise((r) => setTimeout(r, 2));
    // A rebuild can destroy the simulation during that wait. Then nothing is left to draw, and the engine asks
    // again for the new one (Engine.ofRun()).
    if (sim.destroyed) return new ImageData(width, height);
    // As a frame does, and as a capture on WebGPU does: the next measurements count the white level of each strain.
    this.perStrain = balanced(settings);
    const t = target(gl, width, height, gl.RGBA8);
    this.encode(sim, settings, asked, width, height, t, levels);
    const pixels = new Uint8ClampedArray(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    destroyTarget(gl, t);
    // GL rows run bottom-up; ImageData rows top-down.
    const out = new Uint8ClampedArray(pixels.length);
    const row = width * 4;
    for (let y = 0; y < height; y++) out.set(pixels.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
    return new ImageData(out, width, height);
  }

  async settle(sim: GlSim): Promise<Levels> {
    await this.measure(sim, 1);
    return this.levels();
  }

  levels(): Levels {
    const { gain, black, strand, whites } = this;
    return { gain, black, strand, ...(whites ? { whites } : {}) };
  }

  async measured(sim: GlSim): Promise<Levels> {
    return (await this.read(sim)) ?? this.levels();
  }

  /**
   * For tests: draws every frame with another version of render.frag from now on, as the code before the scent view
   * did, or as shipped again when `frag` is undefined. `height`: another version of height.frag too, for the gel.
   */
  renderFrom(frag?: string, height?: string) {
    this.fixed = frag === undefined ? undefined : viewPrograms(this.gl, frag);
    this.fixedHeight = frag === undefined || height === undefined ? undefined : viewPrograms(this.gl, height);
  }

  /** For tests: the mean of the agents per cell (Detail from agents, ADR 0113), 4 lanes per cell, or none. */
  async readAgentMean(): Promise<Float32Array | undefined> {
    return this.means ? readTargetAsync(this.gl, this.means[0]) : undefined;
  }

  forget() {
    this.coarseHolds = undefined;
    this.trailHolds = undefined;
    [this.filmHolds, this.filmCoarseHolds] = [undefined, undefined];
    this.youngHolds = undefined;
    this.soon = true;
    this.due = true;
    this.gain = 0;
    this.black = 0;
    this.strand = 0;
    this.floor = 0;
    this.building = false;
    this.whites = undefined;
    this.meanHolds = undefined;
    this.generation++;
  }

  destroy() {
    this.freeMeans();
    for (const t of this.bloomChain) destroyTarget(this.gl, t);
    if (this.sampleTarget) destroyTarget(this.gl, this.sampleTarget);
    if (this.heights) destroyTarget(this.gl, this.heights);
    if (this.coarse) destroyTarget(this.gl, this.coarse);
    if (this.trailCoarse) destroyTarget(this.gl, this.trailCoarse);
    if (this.film) destroyTarget(this.gl, this.film);
    if (this.filmCoarse) destroyTarget(this.gl, this.filmCoarse);
    if (this.young) destroyTarget(this.gl, this.young);
    this.gl.deleteBuffer(this.viewUbo);
  }

  /**
   * Auto levels from a grid of trail samples (no compute shaders in WebGL2), read back without blocking.
   * Waits for a measurement that is still running, so `blend` 1 (settle) always gets its own.
   */
  private async measure(sim: GlSim, blend: number): Promise<void> {
    const l = await this.read(sim);
    this.soon = measureSoon(l);
    if (!l) return;
    const now = { ...this.levels(), floor: this.floor, building: this.building };
    ({
      gain: this.gain,
      black: this.black,
      strand: this.strand,
      floor: this.floor,
      building: this.building,
      whites: this.whites,
    } = smooth(now, l, blend));
  }

  /**
   * The levels measured now, without changing the levels that frames use: an export draws with them, and the line of
   * the scent view goes on from its smoothed strand (ADR 0009). Undefined for an (almost) empty field, a replaced
   * simulation or a lost context.
   */
  private async read(sim: GlSim): Promise<Measured | undefined> {
    while (this.measuring) await this.measuring;
    // A rebuild can destroy the simulation while this waits: then nothing asks it for its targets.
    if (sim.destroyed) return undefined;
    const run = this.sample(sim);
    this.measuring = run
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => (this.measuring = undefined));
    return run;
  }

  /**
   * The black level and the gain from the trail that the frame draws, and the strand from the trail of the model:
   * the frame draws another trail while it shows the picture of the tubes (ADR 0034). With one agent per cell, a
   * sample of the trail that the frame draws also says whether its cell holds an agent: the black level stays below
   * the plasm (exposure.ts levels(), ADR 0062). Both sets of samples are drawn before any wait: a target may be freed
   * while the readback is on its way.
   */
  private async sample(sim: GlSim): Promise<Measured | undefined> {
    const gl = this.gl;
    const generation = this.generation;
    const h = Math.max(1, Math.round((SAMPLES * sim.height) / sim.width));
    if (this.sampleTarget?.height !== h) {
      if (this.sampleTarget) destroyTarget(gl, this.sampleTarget);
      this.sampleTarget = target(gl, SAMPLES, h, gl.RGBA32F);
    }
    const t = this.sampleTarget;
    // Before the target is bound: the passes of the view and of the picture (gl/sim.ts) bind their own.
    const [drawn, model] = [sim.pictureTarget().texture, sim.viewTargets().trail.texture];
    const agentCells = sim.agentCells;
    // Without the rule: the cells that an agent moved into in the step (ADR 0090).
    const occ = agentCells ?? sim.movedCells;
    const p = this.prog.sample;
    const perStrain = this.perStrain;
    const read = (trail: WebGLTexture, strains = false) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.viewport(0, 0, t.width, t.height);
      gl.useProgram(p.program);
      // A sampler that the program does not read still needs a texture: the trail stands in for the agents per cell.
      textures(gl, p.program, { trail, occ: occ ?? trail });
      gl.uniform1i(p.loc('held'), agentCells ? 1 : occ ? 2 : 0);
      gl.uniform1i(p.loc('strains'), strains ? 1 : 0);
      gl.uniform2f(p.loc('outSize'), t.width, t.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // The pixels go to a buffer of their own now, so the next draw into the target does not change them.
      return readTargetAsync(gl, t);
    };
    const reads = drawn === model ? [read(drawn)] : [read(drawn), read(model)];
    // The trail of each strain of the trail that the frame draws (ADR 0113).
    const byStrain = perStrain ? read(drawn, true) : undefined;
    let px: Float32Array[];
    let strainPx: Float32Array | undefined;
    try {
      [px, strainPx] = await Promise.all([Promise.all(reads), byStrain]);
    } catch {
      return undefined; // context lost: nothing to measure
    }
    if (generation !== this.generation) return undefined;
    // `held`: the mean trail of the cells with an agent in the block of each sample (sample.frag), counted once for
    // each of those cells, and a mean without trail counts in the lowest bin, as in histogram.wgsl `held`.
    const binsOf = (samples: Float32Array, held = false) => {
      const bins = new Array<number>(BINS).fill(0);
      for (let i = 0; i < samples.length; i += 4) {
        const v = samples[i + (held ? 2 : 0)] ?? 0;
        if (held ? (samples[i + 1] ?? 0) < 0.5 : v <= 0) continue;
        const b = v > 0 ? Math.min(BINS - 1, Math.max(0, Math.floor((Math.log2(v) + 10) * 2))) : 0;
        bins[b] = (bins[b] ?? 0) + (held ? (samples[i + 1] ?? 0) : 1);
      }
      return bins;
    };
    const n = t.width * t.height;
    const bins = binsOf(at(px, 0));
    const held = occ && binsOf(at(px, 0), true);
    const l = levels(bins, n, held, agentCells !== undefined);
    const strand = strandLevel(px[1] ? binsOf(px[1]) : bins, n, whiteFloor(px[1] ? occ && binsOf(px[1], true) : held));
    // One histogram of each strain from its channel of the samples, as histogram.wgsl `strains` counts it.
    const strainBins = (samples: Float32Array) =>
      [0, 1, 2, 3].map((k) => {
        const b = new Array<number>(BINS).fill(0);
        for (let i = k; i < samples.length; i += 4) {
          const v = samples[i] ?? 0;
          if (v > 0) {
            const j = Math.min(BINS - 1, Math.max(0, Math.floor((Math.log2(v) + 10) * 2)));
            b[j] = (b[j] ?? 0) + 1;
          }
        }
        return b;
      });
    const whites = strainPx ? strainWhites(strainBins(strainPx), n) : undefined;
    return l && { ...l, strand, floor: whiteFloor(held), ...(whites ? { whites } : {}) };
  }

  /**
   * `given`: levels measured for this frame alone (an export), in place of those of the frames. Says what the frame
   * drew (Drawn): nothing while the view is zoomed out and the program of the coarse map of the trail is still being
   * built, a part while the frame draws without the scent view, the film or the skirt that it asks for, as their
   * programs are.
   */
  private encode(
    sim: GlSim,
    s: Settings,
    view: View,
    width: number,
    height: number,
    dst?: Target,
    given?: Levels,
  ): Drawn {
    const gl = this.gl;
    // Zoomed out, a pixel reads the trail from a coarser map (trail-down.frag). Its program is built beside the frames
    // (KHR_parallel_shader_compile, ADR 0105): until then the frame draws nothing, and the canvas keeps what it shows,
    // as on WebGPU while the pipeline of that map is built.
    const trailMap = trailLevel(view.scale);
    const fill = trailMap > 0 ? this.prog.trailDown() : undefined;
    if (trailMap > 0 && !fill) return 'none';
    sim.syncShape();
    // The map after the step's diffusion in either order of a step, trail and scent alike (ADR 0027), made before any
    // target is bound: the view's passes (gl/sim.ts viewTargets()) bind their own. The trail is the picture of the tubes
    // while the settings show it (ADR 0034): every map below is made from the trail that is drawn.
    const viewScent = sim.viewTargets().scent.texture;
    const trail = sim.pictureTarget().texture;
    const agents = s.style === 'agents';
    const fallback = 0.4 / equilibrium(s);
    const l = given ?? this.levels();
    const exposure = (agents ? agentExposure(s) : l.gain || fallback) * 2 ** s.exposure;
    const black = agents ? 0 : l.black;
    const gains = balanced(s) ? strainGains(l.whites, s.balance) : undefined;
    const bloom = this.runBloom(sim, s, exposure, black, trail, gains);
    // Collision mode keeps the occupancy up to date; without float blending there is none (and no collisions).
    const occ = s.collisions ? sim.occupancyTexture : undefined;
    // The stream of the plasm, while the view draws the grains: with the picture of the tubes or without it (ADR 0095).
    const stream = sim.streamTarget()?.texture;
    const streamStep = stream ? sim.step : undefined;
    // The factors of the radius of the tubes of the picture, for the veins (ADR 0099): after pictureTarget().
    const veins = sim.veinTarget()?.texture;
    // The film of the slime (ADR 0055, decision 8), while the settings show it and the simulation holds the field:
    // without a field no cell has a stamp, and the picture is the one without the film. Its programs are built from
    // the first frame that asks for them, as those of the scent view.
    const [filmy, fanned] = [slimeShown(s), frontShown(s)];
    const stamps = !this.fixed && (filmy || fanned) ? sim.slimeTexture : undefined;
    const amounts = stamps ? sim.slimeAmountTexture : undefined;
    const fronts = stamps && fanned ? sim.slimeFrontTexture : undefined;
    const wet = stamps && amounts && filmy ? this.prog.slimed() : undefined;
    // The skirt of the growth front (ADR 0060) has programs of its own, with the code of the film in them: a frame
    // without the skirt pays nothing for it. With the film it waits for the programs of the maps of the film.
    const frontReady = stamps && amounts && fronts ? this.prog.fronted() : undefined;
    const grown = frontReady && (!filmy || wet) ? frontReady : undefined;
    // Detail from agents (ADR 0113): the mean of the agents per cell takes the agents of each new step once, in a frame
    // that draws the detail. A new mean, and the mean of a new simulation, start as the plain mean of their frames
    // (render.ts meanShare()). The mean stays while the setting is above 0, also in a style without the detail.
    if (s.detail <= 0) this.freeMeans();
    const means = s.detail > 0 ? this.meansFor(sim) : undefined;
    const meanPass = means && detailed(s) ? this.prog.countMean() : undefined;
    const held = this.meanHolds;
    const meanDue = meanPass !== undefined && !(held?.sim === sim && held.step === sim.step);
    const updates = held?.sim === sim ? held.updates : 0;
    packView(
      this.viewData,
      width,
      height,
      view,
      exposure,
      black,
      s,
      this.frame,
      true,
      occ !== undefined,
      l.strand,
      streamStep,
      sim.hasElectrodes,
      (wet ?? grown) ? sim.step : undefined,
      veins !== undefined,
      gains,
      meanShare(updates),
    );
    gl.bindBufferBase(gl.UNIFORM_BUFFER, VIEW_BINDING, this.viewUbo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, new Uint8Array(this.viewData));
    const heights = this.heightsFor(sim);
    // Without food, light or walls the environment code would only cost time: the variant without it
    // draws the same pixels.
    const variant = sim.hasEnvironment ? 1 : 0;
    // A sampler that the program never reads still needs a texture: the counts stand in for the occupancy, and the
    // trail for the mean of the agents in a frame without Detail from agents.
    const cells = {
      trail,
      shape: sim.shapeTexture,
      occ: occ ?? sim.countsTexture,
      counts: sim.countsTexture,
      agentMean: trail,
    };
    // The mean of the agents per cell (count-mean.frag): it reads the mean of before and writes the other target,
    // which then holds the mean.
    if (meanDue && means) {
      this.meanHolds = { sim, step: sim.step, updates: updates + 1 };
      const [before, next] = means;
      gl.bindFramebuffer(gl.FRAMEBUFFER, next.fbo);
      gl.viewport(0, 0, next.width, next.height);
      gl.useProgram(meanPass.program);
      textures(gl, meanPass.program, { ...cells, agentMean: before.texture });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.means = [next, before];
    }
    if (this.means && means) cells.agentMean = this.means[0].texture;
    // The gel style samples its height field nine times per pixel: once per frame at grid
    // resolution here, instead of nine full trail filters per pixel.
    if (s.style === 'gel') {
      const h = (this.fixedHeight ?? this.prog.height)[variant];
      gl.bindFramebuffer(gl.FRAMEBUFFER, heights.fbo);
      gl.viewport(0, 0, heights.width, heights.height);
      gl.useProgram(h.program);
      textures(gl, h.program, cells);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // Zoomed out, the coarse map of the trail is filled when the trail or the level changed.
    const trailCoarse = fill ? this.trailCoarseFor(sim) : undefined;
    const kept = this.trailHolds;
    if (
      fill &&
      trailCoarse &&
      !(
        kept?.sim === sim &&
        kept.trail === trail &&
        kept.step === sim.step &&
        kept.revision === sim.revision &&
        kept.level === trailMap
      )
    ) {
      this.trailHolds = { sim, trail, step: sim.step, revision: sim.revision, level: trailMap };
      gl.bindFramebuffer(gl.FRAMEBUFFER, trailCoarse.fbo);
      gl.viewport(0, 0, levelSize(sim.width, trailMap), levelSize(sim.height, trailMap));
      gl.useProgram(fill.program);
      textures(gl, fill.program, { trail });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // The map of the film of the slime, filled once for each state of the slime that a frame draws (slime-film.frag):
    // after a step or a stroke, and when the life time, the arena or the walls are others. Zoomed out, the frame reads
    // a coarser map of it, filled from it (slime-down.frag).
    const film = wet ? this.filmFor(sim) : undefined;
    const filmCoarse = wet && trailMap > 0 ? this.filmCoarseFor(sim) : undefined;
    if (wet && film && stamps && amounts) {
      const now: FilmState = {
        sim,
        stamps,
        step: sim.step,
        revision: sim.revision,
        life: slimeSteps(s),
        boundary: s.boundary,
        variant,
      };
      const same = (held: FilmState | undefined) =>
        held !== undefined && (Object.keys(now) as (keyof FilmState)[]).every((k) => held[k] === now[k]);
      if (!same(this.filmHolds)) {
        this.filmHolds = now;
        const fill = wet.film[variant];
        gl.bindFramebuffer(gl.FRAMEBUFFER, film.fbo);
        gl.viewport(0, 0, film.width, film.height);
        gl.useProgram(fill.program);
        textures(gl, fill.program, { trail, shape: sim.shapeTexture, stamps, amounts });
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      if (filmCoarse && !(same(this.filmCoarseHolds) && this.filmCoarseHolds?.level === trailMap)) {
        this.filmCoarseHolds = { ...now, level: trailMap };
        gl.bindFramebuffer(gl.FRAMEBUFFER, filmCoarse.fbo);
        gl.viewport(0, 0, levelSize(sim.width, trailMap), levelSize(sim.height, trailMap));
        gl.useProgram(wet.down.program);
        textures(gl, wet.down.program, { trail, film: film.texture });
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    // The map of the growth front (front-map.frag, ADR 0060), filled once for each state that a frame draws.
    const young = grown && fronts ? this.youngFor(sim) : undefined;
    if (grown && young && stamps && fronts) {
      const now = { sim, stamps, step: sim.step, revision: sim.revision, life: slimeSteps(s) };
      const held = this.youngHolds;
      if (!(held && (Object.keys(now) as (keyof typeof now)[]).every((k) => held[k] === now[k]))) {
        this.youngHolds = now;
        gl.bindFramebuffer(gl.FRAMEBUFFER, young.fbo);
        gl.viewport(0, 0, young.width, young.height);
        gl.useProgram(grown.map.program);
        textures(gl, grown.map.program, { trail, stamps, fronts });
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    // The scent view once its programs are built; zoomed out it reads a coarser map, filled here.
    const scent = s.showScent && !this.fixed ? this.prog.scent() : undefined;
    // The render pass with the scent view is built for what lies below the view in this frame (ADR 0060).
    const below = this.below(sim, s);
    const over = s.showScent && !this.fixed ? this.prog.viewed(below) : undefined;
    const level = scentLevel(view.scale);
    const coarse = scent ? this.coarseFor(sim) : undefined;
    const holds = this.coarseHolds;
    // The share of a texel that holds scent changes only with the shape, the level or the arena; steps change only
    // the scent, and they leave none in walls or outside the dish (SUM_ONLY in scent-down.frag).
    const shaped =
      holds?.sim === sim && holds.revision === sim.revision && holds.level === level && holds.boundary === s.boundary;
    if (scent && coarse && level > 0 && !(shaped && holds.step === sim.step)) {
      this.coarseHolds = { sim, step: sim.step, revision: sim.revision, level, boundary: s.boundary };
      const fill = shaped ? scent.sum : scent.down;
      gl.bindFramebuffer(gl.FRAMEBUFFER, coarse.fbo);
      gl.viewport(0, 0, scentLevelSize(sim.width, level), scentLevelSize(sim.height, level));
      gl.useProgram(fill.program);
      textures(gl, fill.program, { trail, shape: sim.shapeTexture, scent: viewScent });
      if (shaped) gl.colorMask(true, true, false, false); // the share stays
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.colorMask(true, true, true, true);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst?.fbo ?? null);
    gl.viewport(0, 0, width, height);
    // The scent view lies over the film and the skirt (ADR 0060). The frame draws the view once its maps, its render
    // pass and the programs of what lies below it are built. Until then the frame draws without the view, and nothing
    // below it goes.
    const lies = below === 2 ? grown !== undefined : below === 1 ? wet !== undefined : true;
    const top = scent && lies ? over : undefined;
    const p = (this.fixed ?? top ?? grown?.render ?? wet?.render ?? this.prog.render)[variant];
    gl.useProgram(p.program);
    // A sampler that the frame does not read still needs a texture: the trail stands in for its coarse map.
    const trailLevels = trailCoarse?.texture ?? trail;
    const all = {
      ...cells,
      bloom: bloom.texture,
      heights: heights.texture,
      trailLevels,
      // Without the grains no frame reads the stream: the trail stands in.
      stream: stream ?? trail,
      // Without the picture of the tubes no frame reads the veins (ADR 0099): the trail stands in.
      veins: veins ?? trail,
      // The outline distances of the electrodes (ADR 0058): only the program with ENV reads them, and only while a
      // pole may be painted. Without a pole the simulation holds none: those of walls and food stand in.
      poles: sim.poleTexture ?? sim.shapeTexture,
    };
    const scentLevels = coarse?.texture ?? viewScent;
    // The maps of the film of the slime: up to 2 cells per pixel no frame reads the coarse one, and the map of the
    // cells stands in for it.
    // A sampler that the frame does not read still needs a texture: the trail stands in for a map that is not shown.
    const maps =
      wet || grown
        ? {
            film: film?.texture ?? trail,
            filmLevels: filmCoarse?.texture ?? film?.texture ?? trail,
            ...(grown ? { youngMap: young?.texture ?? trail } : {}),
          }
        : {};
    const more = { ...(top ? { scent: viewScent, scentLevels } : {}), ...maps };
    textures(gl, p.program, { ...all, ...more });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const whole = !(s.showScent && !this.fixed && !top) && !(stamps && filmy && !wet) && !(fronts && !grown);
    return whole ? 'whole' : 'part';
  }

  /** The scent view's coarse map for this grid size, made anew when the size changes. */
  private coarseFor(sim: GlSim): Target {
    const [w, h] = [scentLevelSize(sim.width, 1), scentLevelSize(sim.height, 1)];
    if (this.coarse?.width !== w || this.coarse.height !== h) {
      if (this.coarse) destroyTarget(this.gl, this.coarse);
      this.coarse = target(this.gl, w, h, this.gl.RGBA32F);
      this.coarseHolds = undefined;
    }
    return this.coarse;
  }

  /** The map of the growth front for this grid size (texels of 2^FRONT_LEVEL cells), made anew with the size. */
  private youngFor(sim: GlSim): Target {
    const [w, h] = [levelSize(sim.width, FRONT_LEVEL), levelSize(sim.height, FRONT_LEVEL)];
    if (this.young?.width !== w || this.young.height !== h) {
      if (this.young) destroyTarget(this.gl, this.young);
      this.young = target(this.gl, w, h, this.gl.RGBA8);
      this.youngHolds = undefined;
    }
    return this.young;
  }

  /** The trail's coarse map for this grid size, made anew when the size changes. */
  private trailCoarseFor(sim: GlSim): Target {
    const [w, h] = [levelSize(sim.width, 1), levelSize(sim.height, 1)];
    if (this.trailCoarse?.width !== w || this.trailCoarse.height !== h) {
      if (this.trailCoarse) destroyTarget(this.gl, this.trailCoarse);
      this.trailCoarse = target(this.gl, w, h, this.gl.RGBA32F);
      this.trailHolds = undefined;
    }
    return this.trailCoarse;
  }

  /** The map of the film of the slime for this grid size (one texel per cell), made anew when the size changes. */
  private filmFor(sim: GlSim): Target {
    if (this.film?.width !== sim.width || this.film.height !== sim.height) {
      if (this.film) destroyTarget(this.gl, this.film);
      this.film = target(this.gl, sim.width, sim.height, this.gl.R16F);
      [this.filmHolds, this.filmCoarseHolds] = [undefined, undefined];
      this.youngHolds = undefined;
    }
    return this.film;
  }

  /** The coarse map of the film for this grid size, made anew when the size changes. */
  private filmCoarseFor(sim: GlSim): Target {
    const [w, h] = [levelSize(sim.width, 1), levelSize(sim.height, 1)];
    if (this.filmCoarse?.width !== w || this.filmCoarse.height !== h) {
      if (this.filmCoarse) destroyTarget(this.gl, this.filmCoarse);
      this.filmCoarse = target(this.gl, w, h, this.gl.R16F);
      this.filmCoarseHolds = undefined;
    }
    return this.filmCoarse;
  }

  /** The mean of the agents per cell and the target of its pass for this grid size, made anew with the size. */
  private meansFor(sim: GlSim): [Target, Target] {
    if (this.means?.[0].width !== sim.width || this.means[0].height !== sim.height) {
      this.freeMeans();
      const gl = this.gl;
      this.means = allOrNothing<[Target, Target]>(gl, (keep) => [
        keep(target(gl, sim.width, sim.height, gl.RGBA16F)),
        keep(target(gl, sim.width, sim.height, gl.RGBA16F)),
      ]);
      for (const t of this.means) clear(gl, t);
    }
    return this.means;
  }

  /** Frees the mean of the agents per cell: a frame with Detail from agents at 0 needs no memory for it. */
  private freeMeans(): undefined {
    if (this.means) for (const t of this.means) destroyTarget(this.gl, t);
    this.means = undefined;
    this.meanHolds = undefined;
    return undefined;
  }

  /** The gel height field for this grid size, made anew when the size changes. */
  private heightsFor(sim: GlSim): Target {
    const [w, h] = [sim.width + 2, sim.height + 2];
    if (this.heights?.width !== w || this.heights.height !== h) {
      if (this.heights) destroyTarget(this.gl, this.heights);
      this.heights = target(this.gl, w, h, this.gl.R16F, true);
    }
    return this.heights;
  }

  /** Glow chain (bloom.frag); returns level 0, or an empty one when the glow is off. */
  private runBloom(
    sim: GlSim,
    s: Settings,
    gain: number,
    black: number,
    trail: WebGLTexture,
    gains?: readonly number[],
  ): Target {
    const gl = this.gl;
    const w = Math.ceil(sim.width / 2);
    const h = Math.ceil(sim.height / 2);
    if (this.bloomChain[0]?.width !== w || this.bloomChain[0].height !== h) {
      for (const t of this.bloomChain) destroyTarget(gl, t);
      this.bloomChain = []; // none of the old chain stays, also if the new one fails
      this.bloomChain = allOrNothing(gl, (keep) =>
        Array.from({ length: BLOOM_LEVELS }, (_, i) =>
          keep(target(gl, Math.max(1, Math.ceil(w / 2 ** i)), Math.max(1, Math.ceil(h / 2 ** i)), gl.RGBA16F, true)),
        ),
      );
    }
    const chain = this.bloomChain;
    const first = at(chain, 0);
    if (!(s.bloom > 0 && s.style === 'glow')) {
      clear(gl, first);
      return first;
    }
    const wrapMode = s.boundary === 'wrap' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    const p = this.prog.bloom;
    gl.useProgram(p.program);
    const draw = (mode: number, dst: Target, src: Target | undefined, add: boolean) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, dst.width, dst.height);
      if (src) {
        gl.bindTexture(gl.TEXTURE_2D, src.texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapMode);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapMode);
        gl.uniform2f(p.loc('texel'), 1 / src.width, 1 / src.height);
      }
      // A sampler may never read the texture being drawn into, even unused: give prefilter level 1.
      textures(gl, p.program, { src: (src ?? at(chain, 1)).texture, trail });
      gl.uniform2f(p.loc('outSize'), dst.width, dst.height);
      gl.uniform1i(p.loc('mode'), mode);
      if (add) {
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        gl.blendFunc(gl.ONE, gl.ONE);
      } else {
        gl.disable(gl.BLEND);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    gl.uniform1f(p.loc('gain'), gain);
    gl.uniform1f(p.loc('black'), black);
    gl.uniform4f(p.loc('gains'), gains?.[0] ?? 1, gains?.[1] ?? 1, gains?.[2] ?? 1, gains?.[3] ?? 1);
    draw(0, first, undefined, false);
    for (let i = 1; i < BLOOM_LEVELS; i++) draw(1, at(chain, i), at(chain, i - 1), false);
    for (let i = BLOOM_LEVELS - 2; i >= 0; i--) draw(2, at(chain, i), at(chain, i + 1), true);
    gl.disable(gl.BLEND);
    return first;
  }
}
