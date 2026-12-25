import type { Settings } from '../model/params';
import { at } from './at';
import { Bloom } from './bloom';
import { AutoExposure, strainGains, type Trails } from './exposure';
import { initGpu, OutOfMemoryError, type Gpu } from './gpu';
import { agentExposure, balanced, Renderer, type Frame } from './render';
import { Simulation } from './sim';
import { BYTES_PER_AGENT, BYTES_PER_CELL, equilibrium, SINK_BYTES_PER_CELL } from './sizing';
import type { Backend, Drawn, Levels, View } from './types';

// The agent id has 24 bits (ADR 0005, shaders/common.wgsl).
const MAX_AGENTS = 2 ** 24;

/** The primary backend: compute shaders, integer atomics, GPU histogram (ADR 0002). */
export class WebGpuBackend implements Backend<Simulation> {
  readonly kind = 'webgpu';
  readonly supportsCollisions = true;
  readonly bytesPerCell = BYTES_PER_CELL;
  readonly bytesPerAgent = BYTES_PER_AGENT;
  readonly coveredBytesPerCell = 0; // covered food counts into the collision buffers
  readonly tubeMapBytesPerCell = 0; // the picture of the tubes holds its map in the memory of a workgroup
  readonly sinkBytesPerCell = SINK_BYTES_PER_CELL; // the sink rates and take / G, per strain (sim.ts `sinks`)
  readonly driftBytesPerCell = 0; // take / G is in sinkBytesPerCell; the sensors read the pressure of the flow

  readonly description: string;
  readonly lost: Promise<string>;
  onOutOfMemory: ((message: string) => void) | undefined;
  private renderer: Renderer;
  private readonly context: GPUCanvasContext;
  private readonly format: GPUTextureFormat;
  private readonly bloom: Bloom;
  private readonly auto: AutoExposure;
  /** destroy() was called: the end of the device that follows is no loss. */
  private ending = false;

  private constructor(
    readonly gpu: Gpu,
    context: GPUCanvasContext,
  ) {
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device: gpu.device, format, alphaMode: 'opaque' });
    [this.context, this.format] = [context, format];
    this.renderer = new Renderer(gpu.device, context, format);
    this.bloom = new Bloom(gpu.device);
    this.auto = new AutoExposure(gpu.device);
    const i = gpu.info;
    this.description = `WebGPU · ${[i.vendor, i.architecture, i.description].filter(Boolean).join(' ')}`;
    // A buffer or texture that a pass makes at its first use is outside the scopes of createSim(): its error goes here.
    gpu.device.addEventListener('uncapturederror', (e) => {
      if (e.error instanceof GPUOutOfMemoryError) this.onOutOfMemory?.(e.error.message);
    });
    // destroy() below ends the device on purpose; any other end of it is a loss, also a destroy() from elsewhere.
    this.lost = gpu.device.lost.then((info) =>
      this.ending ? new Promise<string>(() => undefined) : info.message || `device ${info.reason}`,
    );
  }

  /** Throws GpuUnavailableError before touching the canvas, so WebGL2 can still use it. */
  static async create(canvas: HTMLCanvasElement): Promise<WebGpuBackend> {
    const gpu = await initGpu();
    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('Could not create a WebGPU canvas context.');
    return new WebGpuBackend(gpu, context);
  }

  get maxBufferBytes() {
    const l = this.gpu.device.limits;
    return Math.min(l.maxStorageBufferBindingSize, l.maxBufferSize);
  }

  /** The gel height field has a one-cell border, two texels more than the grid (render.ts). */
  get maxGridSide() {
    return this.gpu.device.limits.maxTextureDimension2D - 2;
  }

  get maxAgents() {
    return Math.min(MAX_AGENTS, Math.floor(this.maxBufferBytes / 16)); // 16 B per agent
  }

  /** Allocation failures surface as OutOfMemoryError instead of a lost device. */
  async createSim(settings: Settings, width: number, height: number, agents: number, start = agents) {
    const device = this.gpu.device;
    device.pushErrorScope('out-of-memory');
    device.pushErrorScope('validation');
    let sim: Simulation | undefined;
    try {
      sim = await Simulation.create(device, settings, width, height, agents, undefined, undefined, start);
    } finally {
      // Always pop both scopes, or they would swallow later errors.
      const invalid = await device.popErrorScope();
      const oom = await device.popErrorScope();
      if (oom ?? invalid) {
        sim?.destroy();
        // eslint-disable-next-line no-unsafe-finally -- the allocation error replaces the result
        throw new OutOfMemoryError((oom ?? invalid)?.message ?? 'allocation failed');
      }
    }
    return sim;
  }

  draw(sim: Simulation, settings: Settings, view: View, measure: boolean): Drawn {
    // Until the passes of the bloom are built, the frame draws without it, and the engine draws it again.
    const bloomed = !glows(settings) || this.bloom.ready();
    const drawn = this.renderer.draw(this.frame(sim, settings, view, measure));
    return drawn === 'whole' && !bloomed ? 'part' : drawn;
  }

  /**
   * Starts the build of the base of the picture that a frame of `sim` with these settings and this view draws (ADR
   * 0105, Renderer.ready()), and of the passes of the bloom when the frame glows. Resolves when they are built.
   * `whole`: also the film, the skirt and the scent view.
   */
  async prepare(sim: Simulation, settings: Settings, view: View, whole = false) {
    const bloom = glows(settings) ? this.bloom.wait() : undefined;
    await Promise.all([this.renderer.ready(sim, settings, view, whole), bloom]);
  }

  async capture(sim: Simulation, settings: Settings, view: View, width: number, height: number, levels?: Levels) {
    // An export shows the view as asked: its pipelines are built first, the bloom before the render passes. The
    // renderer waits last, until no paint changed its variant meanwhile, and the frame follows without a wait. The
    // engine changes its view in place (a zoom), so the export keeps a copy of it as asked: the wait and the frame
    // see the same view. A rebuild can destroy the simulation in that time. Then nothing is left to draw, and the
    // engine asks again for the new one (Engine.ofRun()).
    const asked: View = { center: [view.center[0], view.center[1]], scale: view.scale };
    if (glows(settings)) await this.bloom.wait();
    await this.renderer.ready(sim, settings, asked);
    if (sim.destroyed) return new ImageData(width, height);
    return this.renderer.capture(this.frame(sim, settings, asked, false, levels), width, height);
  }

  /**
   * For a measurement of the levels: the trail that a frame of `sim` draws and the trail of its model, as they are
   * when the measurement asks. Nothing once the simulation is destroyed: a rebuild can do that while a measurement
   * waits for the one before it.
   */
  private trailsOf(sim: Simulation) {
    return (): Trails | undefined =>
      sim.destroyed ? undefined : [sim.pictureTexture, sim.viewTexture, sim.agentCells, sim.movedCells];
  }

  async settle(sim: Simulation, settings?: Settings): Promise<Levels> {
    if (settings) this.auto.perStrain = balanced(settings);
    await this.auto.measure(this.trailsOf(sim));
    return this.levels();
  }

  levels(): Levels {
    const { gain, black, strand, whites } = this.auto;
    return { gain, black, strand, ...(whites ? { whites } : {}) };
  }

  get measurement() {
    return this.auto.pending;
  }

  async measured(sim: Simulation, settings?: Settings): Promise<Levels> {
    if (settings) this.auto.perStrain = balanced(settings);
    return (await this.auto.read(this.trailsOf(sim))) ?? this.levels();
  }

  /**
   * For tests: draws every frame with another version of the render shader from now on, as the code before the scent
   * view did, or as shipped again when `code` is undefined. The new renderer counts its frames from 0, so its dither
   * matches another one's frame by frame.
   */
  renderFrom(code?: string) {
    this.renderer.destroy();
    this.renderer = new Renderer(this.gpu.device, this.context, this.format, code);
  }

  freeLook(refuse = false) {
    return this.renderer.freeLook(refuse);
  }

  forget() {
    this.renderer.forget();
    this.auto.reset();
  }

  destroy() {
    this.ending = true;
    this.renderer.destroy();
    this.bloom.destroy();
    this.auto.destroy();
    this.gpu.device.destroy();
  }

  /**
   * Exposure and bloom for the current state; `measure` runs the auto-levels histogram. `given`: levels measured for
   * this frame alone (an export), in place of those of the frames.
   */
  private frame(sim: Simulation, s: Settings, view: View, measure: boolean, given?: Levels): Frame {
    // The map after the step's diffusion in either order of a step (ADR 0027), or the picture of the tubes made from it
    // (ADR 0034): the levels and the bloom are those of the trail that the frame draws.
    const trail = sim.pictureTexture;
    const agents = s.style === 'agents';
    const fallback = 0.4 / equilibrium(s);
    // The agents style draws without levels, but the scent view's mark needs the strand in every style (ADR 0009). The
    // strand is a level of the trail of the model, with or without the picture of the tubes.
    // Balance strains needs the white level of each strain (ADR 0113).
    this.auto.perStrain = balanced(s);
    if (measure && (!agents || s.showScent)) this.auto.update(this.trailsOf(sim), fallback);
    const l = given ?? this.levels();
    const base = agents ? agentExposure(s) : l.gain || fallback;
    const exposure = base * 2 ** s.exposure;
    const black = agents ? 0 : l.black;
    const gains = balanced(s) ? strainGains(l.whites, s.balance) : undefined;
    const wrap = s.boundary === 'wrap';
    const bloom =
      glows(s) && this.bloom.ready() ? this.bloom.run(trail, exposure, black, wrap, gains) : this.bloom.view(trail);
    const sampler = at(this.bloom.samplers, wrap ? 1 : 0);
    return { sim, settings: s, view, exposure, black, strand: l.strand, gains, bloom, sampler };
  }
}

/** Whether a frame with these settings draws the bloom. */
function glows(s: Settings): boolean {
  return s.bloom > 0 && s.style === 'glow';
}
