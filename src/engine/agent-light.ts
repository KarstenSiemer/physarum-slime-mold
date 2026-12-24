import {
  crowdGroup,
  LIGHT_BYTES,
  packLight,
  PLACE_BYTES,
  restedPlaces,
  traceLayers,
  tracePlaces,
  traceReach,
  traceTarget,
  TRACE,
  type LightInput,
} from './exposure-trace';
import lightWgsl from './shaders/agent-light.wgsl?raw';
import common from './shaders/common.wgsl?raw';

// The WebGPU passes of the style Agents only with one agent per cell (shaders/agent-light.wgsl). The simulation owns
// the memory of places (AgentTrace), the renderer the light (AgentLight).

const LIGHT_FORMAT: GPUTextureFormat = 'rgba16float'; // blends and filters on every device
const MEMORY_BYTES = 32;
const ADD: GPUBlendComponent = { operation: 'add', srcFactor: 'one', dstFactor: 'one' };

const modules = new WeakMap<GPUDevice, GPUShaderModule>();
function moduleOf(device: GPUDevice): GPUShaderModule {
  let m = modules.get(device);
  if (!m) modules.set(device, (m = device.createShaderModule({ code: common + lightWgsl })));
  return m;
}

/** The pass that remembers the places, once per device: the memory of a new simulation waits for no build. */
const remembers = new WeakMap<GPUDevice, Promise<GPUComputePipeline>>();
function rememberOf(device: GPUDevice): Promise<GPUComputePipeline> {
  let p = remembers.get(device);
  if (!p) {
    const compute = { module: moduleOf(device), entryPoint: 'remember' };
    remembers.set(device, (p = device.createComputePipelineAsync({ layout: 'auto', compute })));
  }
  return p;
}

/**
 * Makes something on the GPU, and whether there was memory for it. The error stays here: it must not reach
 * WebGpuBackend.onOutOfMemory, which would restart the scene on a smaller grid for a look.
 */
function allocate<T>(device: GPUDevice, make: () => T): [T, Promise<boolean>] {
  device.pushErrorScope('out-of-memory');
  let fits: Promise<boolean>;
  let made: T;
  try {
    made = make();
  } finally {
    // The end of the device rejects: then nothing more is drawn.
    fits = device.popErrorScope().then(
      (err) => err === null,
      () => true,
    );
  }
  return [made, fits];
}

/** What the memory needs to know of its simulation. */
export interface TraceScene {
  grid: readonly [number, number];
  wrap: boolean;
  strains: readonly { stepSize: number }[];
}

/** The last places of every agent, by its id. Made at the first frame that draws them, freed when the look goes. */
export class AgentTrace {
  /**
   * Whether the GPU had memory for it; undefined until it answers and the pass is built. Nothing may use the buffer
   * before it is true: a step that is encoded with it would be lost.
   */
  fits: boolean | undefined;
  /** Resolves when `fits` is known. */
  readonly made: Promise<void>;
  readonly places: number;
  readonly layers: number;
  readonly buffer: GPUBuffer;
  /** The layer of the present places. */
  head = 0;
  /** Counts the changes of the memory: the maps of the crowd are made anew when it changed. */
  revision = 0;
  /** The number of steps of the state that the memory holds last, if any. */
  private held: number | undefined;
  private readonly uniform: GPUBuffer;
  private pipeline: GPUComputePipeline | undefined;
  /** By agent buffer: the sort swaps two. */
  private readonly groups = new Map<GPUBuffer, GPUBindGroup>();

  constructor(
    private readonly device: GPUDevice,
    private readonly slots: number,
  ) {
    this.places = tracePlaces(slots);
    this.layers = traceLayers(this.places);
    const size = slots * this.layers * PLACE_BYTES;
    const [buffer, fits] = allocate(device, () => device.createBuffer({ size, usage: GPUBufferUsage.STORAGE }));
    this.buffer = buffer;
    this.made = Promise.all([fits, rememberOf(device)]).then(([yes, pipeline]) => {
      this.pipeline = pipeline;
      this.fits = yes;
      if (!yes) buffer.destroy();
    });
    // A build that failed shows in prepareTrace(); a frame goes on with the tent of ADR 0114.
    this.made.catch(() => (this.fits = false));
    this.uniform = device.createBuffer({
      size: MEMORY_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }

  /** The state changed other than by a step (a reset, writeAgent()): the next record() starts the memory anew. */
  forget() {
    this.held = undefined;
  }

  /** Whether the memory ends at the state after `step` steps. */
  holds(step: number): boolean {
    return this.held === step;
  }

  /**
   * Writes the places of the state after `step` steps, from `agents`, into the next layer. Where the state before is
   * not in the memory, every layer gets these places (restedPlaces()): after K more steps all of them are real. It
   * writes its uniform through the queue, so one submission takes one call.
   */
  record(enc: GPUCommandEncoder, agents: GPUBuffer, step: number, groups: readonly [number, number], s: TraceScene) {
    const { device } = this;
    const anew = this.held === undefined || this.held !== step - 1;
    this.head = (this.head + 1) % this.layers;
    this.held = step;
    this.revision++;
    const places = anew ? restedPlaces(this.places, step) : this.places;
    const data = new ArrayBuffer(MEMORY_BYTES);
    new Uint32Array(data).set([this.slots, this.layers, this.head, places], 0);
    new Float32Array(data).set([...s.grid, traceReach(s.strains)], 4);
    new Uint32Array(data)[7] = (anew ? 1 : 0) | (s.wrap ? 2 : 0);
    device.queue.writeBuffer(this.uniform, 0, data);
    if (!this.pipeline) throw new Error('The pass that remembers the places is not built.');
    let group = this.groups.get(agents);
    if (!group) {
      group = device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 1, resource: { buffer: agents } },
          { binding: 2, resource: { buffer: this.buffer } },
          { binding: 3, resource: { buffer: this.uniform } },
        ],
      });
      this.groups.set(agents, group);
    }
    const pass = enc.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(...groups);
    pass.end();
  }

  destroy() {
    this.buffer.destroy();
    this.uniform.destroy();
  }
}

interface Passes {
  crowd: GPURenderPipeline;
  /** To N along x and y, then to D. */
  blurs: [GPURenderPipeline, GPURenderPipeline, GPURenderPipeline, GPURenderPipeline];
  ground: GPURenderPipeline;
  pieces: GPURenderPipeline;
}

interface Maps {
  width: number;
  height: number;
  /** The crowd of each cell, the half of a blur, N and D. */
  textures: [GPUTexture, GPUTexture, GPUTexture, GPUTexture];
  views: [GPUTextureView, GPUTextureView, GPUTextureView, GPUTextureView];
}

/** Draws the light of the agents into a target as large as the canvas, or a little larger (traceTarget()). */
export class AgentLight {
  private passes: Passes | undefined;
  private build: Promise<void> | undefined;
  private error: Error | undefined;
  private maps: Maps | undefined;
  private light: { texture: GPUTexture; view: GPUTextureView } | undefined;
  private readonly uniform: GPUBuffer;
  private readonly data = new ArrayBuffer(LIGHT_BYTES);
  private readonly layouts: { crowd: GPUBindGroupLayout; blur: GPUBindGroupLayout; light: GPUBindGroupLayout };
  private readonly samplers: [GPUSampler, GPUSampler];
  /** What the maps of the crowd hold. */
  private mapped: { trace: AgentTrace; revision: number } | undefined;
  /** The GPU had no memory for the textures: the style draws the tent of ADR 0114 until drop(). */
  full = false;
  /** The answers of the GPU about the textures that it made last (settled()). */
  private asked = 0;
  private answer: Promise<void> = Promise.resolve();

  constructor(private readonly device: GPUDevice) {
    const [V, F] = [GPUShaderStage.VERTEX, GPUShaderStage.FRAGMENT];
    const uniform = { binding: 4, visibility: V | F, buffer: { type: 'uniform' } } as const;
    const places = { binding: 5, visibility: V, buffer: { type: 'read-only-storage' } } as const;
    const map = (binding: number) => ({ binding, visibility: F, texture: { sampleType: 'float' } }) as const;
    this.layouts = {
      crowd: device.createBindGroupLayout({ entries: [uniform, places] }),
      blur: device.createBindGroupLayout({ entries: [uniform, map(9)] }),
      light: device.createBindGroupLayout({
        entries: [uniform, places, map(6), map(7), { binding: 8, visibility: F, sampler: { type: 'filtering' } }],
      }),
    };
    this.samplers = (['clamp-to-edge', 'repeat'] as const).map((mode) =>
      device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: mode, addressModeV: mode }),
    ) as [GPUSampler, GPUSampler];
    this.uniform = device.createBuffer({ size: LIGHT_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  /** Whether the passes are built; the first call starts their build. A failed build throws here. */
  ready(): boolean {
    void this.wait().catch(() => undefined);
    if (this.error) throw this.error;
    return this.passes !== undefined;
  }

  /** Resolves when the passes are built (exports and tests); the first call starts their build. */
  wait(): Promise<void> {
    this.build ??= this.make().then(
      (passes) => {
        this.passes = passes;
      },
      (err: unknown) => {
        this.error = err instanceof Error ? err : new Error(String(err));
        throw this.error;
      },
    );
    return this.build;
  }

  private async make(): Promise<Passes> {
    const { device, layouts } = this;
    const module = moduleOf(device);
    const pipeline = (
      layout: GPUBindGroupLayout,
      vertex: string,
      fragment: string,
      topology: GPUPrimitiveTopology,
      add: boolean,
      constants: Record<string, number> = {},
    ) =>
      device.createRenderPipelineAsync({
        layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        vertex: { module, entryPoint: vertex },
        primitive: { topology },
        fragment: {
          module,
          entryPoint: fragment,
          constants,
          targets: [{ format: LIGHT_FORMAT, ...(add ? { blend: { color: ADD, alpha: ADD } } : {}) }],
        },
      });
    const blur = (AXIS: number, SIGMA: number) =>
      pipeline(layouts.blur, 'screenVs', 'blurFs', 'triangle-list', false, { AXIS, SIGMA });
    const [crowd, ground, pieces, ...blurs] = await Promise.all([
      pipeline(layouts.crowd, 'crowdVs', 'crowdFs', 'point-list', true),
      pipeline(layouts.light, 'screenVs', 'groundFs', 'triangle-list', false),
      pipeline(layouts.light, 'pieceVs', 'pieceFs', 'triangle-strip', true),
      blur(0, TRACE.fine),
      blur(1, TRACE.fine),
      blur(0, TRACE.near),
      blur(1, TRACE.near),
    ]);
    return { crowd, blurs, ground, pieces };
  }

  /**
   * Encodes the light of the state that `trace` holds and returns the target, a lane per strain, one texel per pixel.
   * Only once ready(). One call per submission: it writes its uniform through the queue.
   */
  run(enc: GPUCommandEncoder, trace: AgentTrace, f: Omit<LightInput, 'places' | 'head'>): GPUTextureView {
    const { device, passes, layouts } = this;
    if (!passes) throw new Error('The passes of the light of the agents are not built.');
    const { textures, views } = this.mapsFor(...f.grid);
    const input = { ...f, places: trace.places, head: trace.head };
    const target = this.lightFor(...traceTarget(input));
    const quads = packLight(this.data, input);
    device.queue.writeBuffer(this.uniform, 0, this.data);
    const uniform = { binding: 4, resource: { buffer: this.uniform } };
    const places = { binding: 5, resource: { buffer: trace.buffer } };
    const [crowd, half, fine, near] = views;
    const into = (view: GPUTextureView) =>
      enc.beginRenderPass({
        colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
      });
    if (this.mapped?.trace !== trace || this.mapped.revision !== trace.revision) {
      this.mapped = { trace, revision: trace.revision };
      const pass = into(crowd);
      pass.setPipeline(passes.crowd);
      pass.setBindGroup(0, device.createBindGroup({ layout: layouts.crowd, entries: [uniform, places] }));
      pass.draw(f.slots * Math.ceil(trace.places / crowdGroup(f.slots, trace.places)));
      pass.end();
      const steps = [
        [crowd, half],
        [half, fine],
        [crowd, half],
        [half, near],
      ] as const;
      steps.forEach(([from, to], i) => {
        const blur = into(to);
        const pipeline = passes.blurs[i];
        if (!pipeline) throw new Error('No blur pass.');
        blur.setPipeline(pipeline);
        const entries = [uniform, { binding: 9, resource: from }];
        blur.setBindGroup(0, device.createBindGroup({ layout: layouts.blur, entries }));
        blur.draw(3);
        blur.end();
      });
    }
    const group = device.createBindGroup({
      layout: layouts.light,
      entries: [
        uniform,
        places,
        { binding: 6, resource: textures[2].createView() },
        { binding: 7, resource: textures[3].createView() },
        { binding: 8, resource: this.samplers[f.wrap ? 1 : 0] },
      ],
    });
    const pass = into(target);
    pass.setBindGroup(0, group);
    pass.setPipeline(passes.ground);
    pass.draw(3);
    pass.setPipeline(passes.pieces);
    pass.draw(4, quads);
    pass.end();
    return target;
  }

  private texture(width: number, height: number): GPUTexture {
    return this.device.createTexture({
      size: [width, height],
      format: LIGHT_FORMAT,
      // COPY_SRC: the tests read the light.
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
  }

  private mapsFor(width: number, height: number): Maps {
    if (this.maps?.width === width && this.maps.height === height) return this.maps;
    for (const t of this.maps?.textures ?? []) t.destroy();
    const t = () => this.texture(width, height);
    const textures = this.guard((): Maps['textures'] => [t(), t(), t(), t()]);
    this.mapped = undefined;
    this.maps = { width, height, textures, views: textures.map((x) => x.createView()) as Maps['views'] };
    return this.maps;
  }

  private lightFor(width: number, height: number): GPUTextureView {
    if (this.light?.texture.width !== width || this.light.texture.height !== height) {
      this.light?.texture.destroy();
      const texture = this.guard(() => this.texture(width, height));
      this.light = { texture, view: texture.createView() };
    }
    return this.light.view;
  }

  /** Makes textures. A frame draws with them at once; when the GPU had no memory for them, it is drawn again. */
  private guard<T>(make: () => T): T {
    const [made, fits] = allocate(this.device, make);
    this.asked++;
    this.answer = Promise.all([this.answer, fits]).then(([, yes]) => {
      this.asked--;
      if (yes) return;
      this.drop();
      this.full = true;
    });
    return made;
  }

  /** Whether it holds textures. */
  get holds(): boolean {
    return this.maps !== undefined || this.light !== undefined;
  }

  /** Whether the GPU has answered about all textures. Until then the last frame may be blank. */
  get answered(): boolean {
    return this.asked === 0;
  }

  /** Resolves when the GPU has answered about all textures. */
  settled(): Promise<void> {
    return this.answer;
  }

  /** Frees the textures: the look is off, or its simulation is gone. */
  drop() {
    this.full = false;
    for (const t of this.maps?.textures ?? []) t.destroy();
    this.light?.texture.destroy();
    [this.maps, this.light, this.mapped] = [undefined, undefined, undefined];
  }

  destroy() {
    this.drop();
    this.uniform.destroy();
  }
}
