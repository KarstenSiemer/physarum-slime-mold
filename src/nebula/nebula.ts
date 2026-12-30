import { at } from '../engine/at';
import { OutOfMemoryError } from '../engine/gpu';
import { OrbitCamera } from './camera';
import agentsWgsl from './shaders/agents.wgsl?raw';
import commonWgsl from './shaders/common.wgsl?raw';
import composeWgsl from './shaders/compose.wgsl?raw';
import dustWgsl from './shaders/dust.wgsl?raw';
import gasWgsl from './shaders/gas.wgsl?raw';
import lightWgsl from './shaders/light.wgsl?raw';
import resolveWgsl from './shaders/resolve.wgsl?raw';
import sortWgsl from './shaders/sort.wgsl?raw';
import starsWgsl from './shaders/stars.wgsl?raw';
import volumeWgsl from './shaders/volume.wgsl?raw';
import { DEFAULTS, GAS_SIDE, type NebulaSettings } from './sizes';
import { buildWeb, RECORD, type Web } from './web';

const HDR: GPUTextureFormat = 'rgba16float';
const LEVELS = 6;
const FRAME_BYTES = 224;
/** One agent in so many shows as a point of its own, as in common.wgsl. */
const GRAIN = 20;
/** Steps between two sorts of the agents. */
const SORT_EVERY = 30;
/** Parts of the volume, as in common.wgsl. */
const SLABS = 2;
const STEP = 1 / 60;
/** Steps per picture at most: a slow machine shows a slower nebula, not a slower picture. */
const MOST_STEPS = 2;

/** Everything that depends on the size of the picture. */
interface Screen {
  width: number;
  height: number;
  light: GPUBuffer;
  depths: GPUBuffer;
  depth: GPUTexture;
  gas: GPUTexture;
  /** Pixels along a side for one ray of the clouds. */
  side: number;
  history: [GPUTexture, GPUTexture];
  scene: GPUTexture;
  glow: GPUTexture[];
  groups: {
    light: GPUBindGroup[];
    depth: GPUBindGroup;
    gas: GPUBindGroup[];
    join: GPUBindGroup[];
    copy: GPUBindGroup[];
    down: GPUBindGroup[];
    up: GPUBindGroup[];
    compose: GPUBindGroup;
  };
  buffers: GPUBuffer[];
}

type Pipelines = Awaited<ReturnType<typeof build>>;

/** Builds every pass. */
async function build(device: GPUDevice, screenFormat: GPUTextureFormat) {
  const module = (label: string, code: string) => device.createShaderModule({ label, code });
  const agents = module('nebula agents', commonWgsl + agentsWgsl);
  const volume = module('nebula volume', commonWgsl + volumeWgsl);
  const light = module('nebula light', commonWgsl + lightWgsl);
  const resolve = module('nebula resolve', commonWgsl + resolveWgsl);
  const gas = module('nebula gas', commonWgsl + gasWgsl);
  const stars = module('nebula stars', commonWgsl + starsWgsl);
  const dust = module('nebula dust', commonWgsl + dustWgsl);
  const compose = module('nebula compose', composeWgsl);
  const compute = (m: GPUShaderModule, entryPoint: string) =>
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: m, entryPoint } });
  const one: GPUBlendComponent = { operation: 'add', srcFactor: 'one', dstFactor: 'one' };
  const render = (m: GPUShaderModule, vs: string, fs: string, format = HDR, add = false, strip = false) =>
    device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module: m, entryPoint: vs },
      primitive: { topology: strip ? 'triangle-strip' : 'triangle-list' },
      fragment: {
        module: m,
        entryPoint: fs,
        targets: [{ format, ...(add ? { blend: { color: one, alpha: one } } : {}) }],
      },
    });
  const sort = module('nebula sort', commonWgsl + sortWgsl);
  const [
    count,
    rows,
    total,
    place,
    scatter,
    move,
    feed,
    relax,
    region,
    lay,
    depth,
    cloud,
    join,
    star,
    grain,
    copy,
    down,
    up,
    show,
  ] = await Promise.all([
    compute(sort, 'count'),
    compute(sort, 'rows'),
    compute(sort, 'total'),
    compute(sort, 'place'),
    compute(agents, 'scatter'),
    compute(agents, 'fly'),
    compute(volume, 'feed'),
    compute(volume, 'relax'),
    compute(volume, 'region'),
    compute(light, 'main'),
    render(resolve, 'vs', 'depth_of', 'r16float'),
    render(gas, 'vs', 'fs'),
    render(resolve, 'vs', 'join'),
    render(stars, 'vs', 'fs', HDR, true, true),
    render(dust, 'vs', 'fs', HDR, true, true),
    render(compose, 'vs', 'copy'),
    render(compose, 'vs', 'down'),
    render(compose, 'vs', 'up', HDR, true),
    render(compose, 'vs', 'compose', screenFormat),
  ]);
  return {
    count,
    rows,
    total,
    place,
    scatter,
    move,
    feed,
    relax,
    region,
    light: lay,
    depth,
    gas: cloud,
    join,
    stars: star,
    dust: grain,
    copy,
    down,
    up,
    compose: show,
  };
}

/**
 * An artificial nebula: agents of a Monte Carlo Physarum machine (after Elek et al. 2022) run along a given web of
 * points in a 3D box, and the picture is the light of the agents. Art, no simulation of a real nebula.
 */
export class Nebula {
  readonly camera = new OrbitCamera();
  /** Seconds since the seed. */
  time = 0;
  /** How fast it runs; 1 is normal. A slow machine does not go above what it can do. */
  speed = 1;
  web!: Web;

  private pipelines!: Pipelines;
  private screen: Screen | undefined;
  private readonly frameBuffer: GPUBuffer;
  private readonly agents: GPUBuffer;
  private readonly marks: GPUBuffer;
  private readonly sorted: GPUBuffer;
  private readonly bins: GPUBuffer;
  private sources: GPUBuffer | undefined;
  private stars: GPUBuffer | undefined;
  private readonly volume: [GPUTexture, GPUTexture];
  private readonly region: [GPUTexture, GPUTexture];
  private readonly wrap: GPUSampler;
  private readonly clamp: GPUSampler;
  private groups!: {
    sort: [GPUBindGroup, GPUBindGroup, GPUBindGroup, GPUBindGroup];
    move: GPUBindGroup[];
    feed: GPUBindGroup;
    relax: GPUBindGroup[];
    region: GPUBindGroup[];
    dust: GPUBindGroup[];
  };
  private steps = 0;
  private frames = 0;
  private sinceSort = 0;
  private side = 0;
  /** The part of the volume that the next step moves on. */
  private slab = 0;
  private late = 0;
  private fresh = true;
  private scattered = false;
  private before: Float32Array | undefined;
  private readonly data = new ArrayBuffer(FRAME_BYTES);

  private readonly device: GPUDevice;
  private readonly format: GPUTextureFormat;
  readonly settings: NebulaSettings;

  private constructor(device: GPUDevice, format: GPUTextureFormat, settings: NebulaSettings) {
    this.device = device;
    this.format = format;
    this.settings = settings;
    const n = settings.cells;
    const buffer = (label: string, size: number, usage: number) => device.createBuffer({ label, size, usage });
    this.frameBuffer = buffer('nebula frame', FRAME_BYTES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    this.agents = buffer('nebula agents', settings.agents * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    this.sorted = buffer(
      'nebula sorted agents',
      settings.agents * 16,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    );
    this.bins = buffer(
      'nebula bins',
      ((n / 8) ** 3 + Math.ceil((n / 8) ** 3 / 128)) * 4,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    this.marks = buffer('nebula marks', n ** 3 * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const volume = (label: string, size: number) =>
      device.createTexture({
        label,
        size: [size, size, size],
        dimension: '3d',
        format: HDR,
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
      });
    this.volume = [volume('nebula volume 0', n), volume('nebula volume 1', n)];
    this.region = [volume('nebula region 0', n / 4), volume('nebula region 1', n / 4)];
    const sampler = (mode: GPUAddressMode) =>
      device.createSampler({
        magFilter: 'linear',
        minFilter: 'linear',
        addressModeU: mode,
        addressModeV: mode,
        addressModeW: mode,
      });
    this.wrap = sampler('repeat');
    this.clamp = sampler('clamp-to-edge');
  }

  /** Builds the passes and starts the web of a seed. Throws OutOfMemoryError when the volume does not fit. */
  static async create(
    device: GPUDevice,
    format: GPUTextureFormat,
    seed: number,
    settings: NebulaSettings = DEFAULTS,
  ): Promise<Nebula> {
    device.pushErrorScope('out-of-memory');
    const nebula = new Nebula(device, format, settings);
    const full = device.popErrorScope();
    try {
      nebula.pipelines = await build(device, format);
      const error = await full;
      if (error) throw new OutOfMemoryError(error.message);
      nebula.seed(seed);
    } catch (err) {
      nebula.destroy();
      throw err;
    }
    return nebula;
  }

  private group(pipeline: GPUPipelineBase, entries: Record<number, GPUBindingResource>): GPUBindGroup {
    return this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: Object.entries(entries).map(([binding, resource]) => ({ binding: Number(binding), resource })),
    });
  }

  /** Starts the web of another seed from scattered agents. */
  seed(seed: number): void {
    const { device, settings, pipelines: P } = this;
    this.web = buildWeb(seed, settings.cells, settings);
    this.sources?.destroy();
    this.stars?.destroy();
    const fill = (label: string, values: Float32Array<ArrayBuffer>) => {
      const b = device.createBuffer({
        label,
        size: values.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(b, 0, values);
      return b;
    };
    this.sources = fill('nebula sources', this.web.sources);
    this.stars = fill('nebula stars', this.web.stars);
    const frame = { buffer: this.frameBuffer };
    const [v0, v1] = this.volume.map((t) => t.createView()) as [GPUTextureView, GPUTextureView];
    const [r0, r1] = this.region.map((t) => t.createView()) as [GPUTextureView, GPUTextureView];
    const agents = { buffer: this.agents };
    const marks = { buffer: this.marks };
    const bins = { buffer: this.bins };
    this.groups = {
      sort: [
        this.group(P.count, { 0: frame, 1: agents, 2: bins }),
        this.group(P.rows, { 0: frame, 4: bins }),
        this.group(P.total, { 0: frame, 4: bins }),
        this.group(P.place, { 0: frame, 1: agents, 2: bins, 3: { buffer: this.sorted } }),
      ],
      move: [v0, v1].map((v) => this.group(P.move, { 0: frame, 1: agents, 2: marks, 3: v, 4: this.wrap })),
      feed: this.group(P.feed, { 0: frame, 1: { buffer: this.sources }, 2: marks }),
      relax: [
        this.group(P.relax, { 0: frame, 3: marks, 4: v0, 5: v1 }),
        this.group(P.relax, { 0: frame, 3: marks, 4: v1, 5: v0 }),
      ],
      // Region `side` reads the volume that the step of the same side has just written.
      region: [
        this.group(P.region, { 0: frame, 1: { buffer: this.stars }, 4: r0, 5: r1, 6: this.wrap, 7: v1 }),
        this.group(P.region, { 0: frame, 1: { buffer: this.stars }, 4: r1, 5: r0, 6: this.wrap, 7: v0 }),
      ],
      dust: [v0, v1].map((v) => this.group(P.dust, { 0: frame, 1: agents, 2: v, 3: this.wrap })),
    };
    this.camera.open(0.45, settings.growth);
    this.time = 0;
    this.late = 0;
    this.steps = (seed * 7919) >>> 0;
    this.scattered = false;
    this.fresh = true;
  }

  /** Makes the textures and buffers of a picture of this size, with a ray of the clouds for `side` × `side` pixels. */
  resize(width: number, height: number, side = GAS_SIDE): void {
    const old = this.screen;
    if (old?.width === width && old.height === height && old.side === side) return;
    this.free();
    const { device, pipelines: P } = this;
    const buffers: GPUBuffer[] = [];
    const buffer = (label: string, size: number, usage: number) => {
      const b = device.createBuffer({ label, size, usage });
      buffers.push(b);
      return b;
    };
    const texture = (label: string, w: number, h: number, format = HDR) =>
      device.createTexture({
        label,
        size: [w, h],
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
    const [qw, qh] = [Math.ceil(width / 4), Math.ceil(height / 4)];
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const light = buffer('nebula light', width * height * 12, storage);
    const depths = buffer('nebula depths', qw * qh * 8, storage);
    const depth = texture('nebula depth', qw, qh, 'r16float');
    const gas = texture('nebula gas', Math.ceil(width / side), Math.ceil(height / side));
    const history: [GPUTexture, GPUTexture] = [
      texture('nebula history 0', width, height),
      texture('nebula history 1', width, height),
    ];
    const scene = texture('nebula scene', width, height);
    const glow = Array.from({ length: LEVELS }, (_, i) =>
      texture(`nebula glow ${i}`, Math.max(1, width >> (i + 1)), Math.max(1, height >> (i + 1))),
    );
    const level = (from: GPUTexture, gain: number, first = 0) => {
      const b = buffer('nebula level', 16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      device.queue.writeBuffer(b, 0, new Float32Array([1 / from.width, 1 / from.height, gain, first]));
      return { buffer: b };
    };
    const frame = { buffer: this.frameBuffer };
    const post = (p: GPURenderPipeline, from: GPUTexture, gain = 1, first = 0) =>
      this.group(p, { ...(p === P.copy ? {} : { 0: level(from, gain, first) }), 1: from.createView(), 2: this.clamp });
    this.screen = {
      width,
      height,
      light,
      depths,
      depth,
      gas,
      side,
      history,
      scene,
      glow,
      buffers,
      groups: {
        light: this.volume.map((v, i) =>
          this.group(P.light, {
            0: frame,
            1: { buffer: this.agents },
            2: { buffer: light },
            3: { buffer: depths },
            4: v.createView(),
            5: at(this.region, i).createView(),
            6: this.wrap,
          }),
        ),
        depth: this.group(P.depth, { 0: frame, 2: { buffer: depths } }),
        gas: this.region.map((r) => this.group(P.gas, { 0: frame, 1: r.createView(), 2: this.wrap })),
        join: history.map((h) =>
          this.group(P.join, {
            0: frame,
            1: { buffer: light },
            3: depth.createView(),
            4: h.createView(),
            5: this.clamp,
            6: gas.createView(),
          }),
        ),
        copy: history.map((h) => post(P.copy, h)),
        down: glow.map((_, i) => post(P.down, i === 0 ? scene : at(glow, i - 1), 1, i === 0 ? 1 : 0)),
        // Level i + 1 goes up into level i. The wide levels count a little more: a soft glow around the clusters.
        up: glow.slice(1).map((g) => post(P.up, g, 1.05)),
        compose: this.group(P.compose, {
          0: level(scene, this.settings.bloom),
          1: scene.createView(),
          2: this.clamp,
          3: at(glow, 0).createView(),
        }),
      },
    };
    this.fresh = true;
  }

  /**
   * The uniforms of a step or of a picture. Only a picture (`keep` given) moves the last view on: two steps in one
   * picture must not make the last picture look as if the camera had stood still.
   */
  private writeFrame(keep?: number, still = false): void {
    const s = this.settings;
    const { width, height, side } = this.needScreen();
    const n = s.cells;
    const { eye, right, up, forward } = this.camera.frame();
    const focal = this.camera.focal(width, height);
    const focus = Math.max(0.2, this.camera.reach - 0.12) * n;
    const view = Float32Array.from([
      ...eye.map((v) => v * n),
      focal,
      ...right,
      width,
      ...up,
      height,
      ...forward,
      focus,
    ]);
    const old = this.before ?? view;
    const f = new Float32Array(this.data);
    const u = new Uint32Array(this.data);
    f.set(view, 0);
    f.set(old, 16);
    f.set([this.time, n, s.agents], 32);
    u[35] = this.steps;
    u[36] = this.frames;
    const fine = n / DEFAULTS.cells;
    f.set([s.sense * fine, s.stride * fine, (s.cone * Math.PI) / 180, s.exponent, s.deposit, s.streak * fine], 37);
    // The same light on the screen for every count of agents and every size of the picture. Few agents are in the
    // threads at first: the young web gets more light.
    const done = Math.min(1, this.time / s.growth);
    f[43] = s.exposure * (DEFAULTS.agents / s.agents) * (height / 1200) ** 2 * (1 + 2 * (1 - done));
    f[44] = (s.aperture * height) / 1200;
    // How far threads of different depth move against each other since the last picture, in pixels. The last picture
    // knows one depth per pixel, so a fast turn would smear: it keeps less and takes more points of light instead.
    const turned = Math.hypot(...view.subarray(12, 15).map((v, i) => v - (old[12 + i] ?? v)));
    const nearer = Math.abs(Math.hypot(...view.slice(0, 3)) / Math.hypot(...old.slice(0, 3)) - 1);
    const spread = (turned * 0.5 * focal + nearer * 0.3 * height) * (1200 / height);
    const t = Math.min(1, Math.max(0, (spread - 1) / 5));
    const calm = 1 - t * t * (3 - 2 * t);
    f[45] = (keep ?? 0) * calm;
    u[46] = Math.round(s.samples * (2 - calm));
    f[47] = s.warm;
    // The dust is bright while it is all there is, and steps back behind the finished web.
    f[48] = s.dust * (1 - 0.75 * done * done * (3 - 2 * done));
    u[49] = this.slab;
    f[50] = s.gas;
    // The kept picture is a mean over 1 / (1 - keep) steps.
    f[51] = still ? (s.stride * fine) / (1 - s.keep) : 0;
    f[52] = side;
    if (keep !== undefined) this.before = view;
    this.device.queue.writeBuffer(this.frameBuffer, 0, this.data);
  }

  private needScreen(): Screen {
    if (!this.screen) throw new Error('The nebula has no size yet.');
    return this.screen;
  }

  /** One step in a submission of its own. */
  private step(): void {
    this.time += STEP;
    this.steps = (this.steps + 1) >>> 0;
    this.writeFrame();
    const enc = this.device.createCommandEncoder();
    this.encodeStep(enc);
    this.device.queue.submit([enc.finish()]);
  }

  /** Runs steps of the finished web without a picture, for a start without the flight. Stops early when told so. */
  async finish(steps: number, stop: () => boolean): Promise<void> {
    this.time = this.settings.growth;
    this.camera.open(1, 1);
    for (let k = 1; k <= steps && !stop(); k++) {
      this.step();
      // The graphics card also has other work: wait for it now and then.
      if (k % 8 === 0) await this.device.queue.onSubmittedWorkDone();
    }
  }

  /** Moves on by dt seconds and draws into `target`, which has the size of the last resize(). Paused, only the camera moves. */
  frame(dt: number, target: GPUTextureView, paused = false): void {
    const { device, pipelines: P, groups: G, settings } = this;
    const S = this.needScreen();
    this.camera.update(Math.min(dt, 0.1), !paused);
    if (!paused) this.late = Math.min(this.late + (dt * this.speed) / STEP, MOST_STEPS + 0.5);
    const steps = paused ? 0 : Math.floor(this.late + 1e-6);
    this.late -= steps;
    for (let k = 0; k < steps; k++) this.step();
    this.frames = (this.frames + 1) >>> 0;
    this.writeFrame(this.fresh ? 0 : settings.keep, paused);
    this.fresh = false;

    const enc = device.createCommandEncoder();
    // Before the first step the buffers of the last web hold nothing of this one.
    if (!this.scattered) this.scatter(enc);
    enc.clearBuffer(S.light);
    enc.clearBuffer(S.depths);
    const light = enc.beginComputePass({ label: 'light' });
    light.setPipeline(P.light);
    light.setBindGroup(0, at(S.groups.light, this.side));
    light.dispatchWorkgroups(Math.ceil(settings.agents / 64));
    light.end();

    const draw = (
      label: string,
      to: GPUTextureView,
      load: boolean,
      ...jobs: [GPURenderPipeline, GPUBindGroup, number, number][]
    ) => {
      const pass = enc.beginRenderPass({
        label,
        colorAttachments: [
          { view: to, loadOp: load ? 'load' : 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } },
        ],
      });
      for (const [pipeline, group, vertices, instances] of jobs) {
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.draw(vertices, instances);
      }
      pass.end();
    };
    if (!this.stars) throw new Error('The nebula has no web yet.');
    // Made anew for every picture: it needs a buffer of the web and a texture of the screen, which change apart.
    const starGroup = this.group(P.stars, {
      0: { buffer: this.frameBuffer },
      1: { buffer: this.stars },
      2: S.gas.createView(),
      3: this.clamp,
    });
    const now = this.frames & 1;
    draw('depth', S.depth.createView(), false, [P.depth, S.groups.depth, 3, 1]);
    draw('gas', S.gas.createView(), false, [P.gas, at(S.groups.gas, this.side), 3, 1]);
    draw('join', at(S.history, now).createView(), false, [P.join, at(S.groups.join, 1 - now), 3, 1]);
    draw(
      'stars',
      S.scene.createView(),
      false,
      [P.copy, at(S.groups.copy, now), 3, 1],
      [P.dust, at(G.dust, this.side), 4, Math.floor(settings.agents / GRAIN)],
      [P.stars, starGroup, 4, this.web.stars.length / RECORD],
    );
    S.glow.forEach((g, i) => {
      draw('down', g.createView(), false, [P.down, at(S.groups.down, i), 3, 1]);
    });
    for (let i = LEVELS - 2; i >= 0; i--)
      draw('up', at(S.glow, i).createView(), true, [P.up, at(S.groups.up, i), 3, 1]);
    draw('compose', target, false, [P.compose, S.groups.compose, 3, 1]);
    device.queue.submit([enc.finish()]);
  }

  private run(
    enc: GPUCommandEncoder,
    label: string,
    pipeline: GPUComputePipeline,
    group: GPUBindGroup,
    x: number,
    y = 1,
    z = 1,
  ) {
    const pass = enc.beginComputePass({ label });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(x, y, z);
    pass.end();
  }

  /** Empties the volumes and scatters all agents. */
  private scatter(enc: GPUCommandEncoder): void {
    const P = this.pipelines;
    for (const t of [...this.volume, ...this.region]) this.clearVolume(enc, t);
    enc.clearBuffer(this.marks);
    const group = this.group(P.scatter, { 0: { buffer: this.frameBuffer }, 1: { buffer: this.agents } });
    this.run(enc, 'scatter', P.scatter, group, Math.ceil(this.settings.agents / 64));
    this.scattered = true;
    this.sinceSort = SORT_EVERY;
  }

  /** Puts the agents in the order of their place (sort.wgsl). */
  private sort(enc: GPUCommandEncoder): void {
    const { pipelines: P, groups: G, settings } = this;
    const agentGroups = Math.ceil(settings.agents / 64);
    this.sinceSort = 0;
    enc.clearBuffer(this.bins);
    this.run(enc, 'sort count', P.count, G.sort[0], agentGroups);
    this.run(enc, 'sort rows', P.rows, G.sort[1], Math.ceil((settings.cells / 8) ** 3 / 128 / 16));
    this.run(enc, 'sort total', P.total, G.sort[2], 1);
    this.run(enc, 'sort place', P.place, G.sort[3], agentGroups);
    enc.copyBufferToBuffer(this.sorted, 0, this.agents, 0, settings.agents * 16);
  }

  private encodeStep(enc: GPUCommandEncoder): void {
    const { pipelines: P, groups: G, settings } = this;
    const agentGroups = Math.ceil(settings.agents / 64);
    const wide = settings.cells / 8;
    if (!this.scattered) this.scatter(enc);
    if (this.sinceSort++ >= SORT_EVERY) this.sort(enc);
    const { side } = this;
    this.run(enc, 'move', P.move, at(G.move, side), agentGroups);
    this.run(enc, 'feed', P.feed, G.feed, Math.ceil(this.web.sourceCount / 64));
    this.run(enc, 'relax', P.relax, at(G.relax, side), wide, wide, (wide * 2) / SLABS);
    this.slab = (this.slab + 1) % SLABS;
    if (this.slab > 0) return;
    // The whole volume has moved on: from now on the agents read the new one.
    this.run(enc, 'region', P.region, at(G.region, side), wide / 2, wide / 2, wide / 2);
    this.side = 1 - side;
  }

  /** Empties a volume slice by slice. */
  private clearVolume(enc: GPUCommandEncoder, texture: GPUTexture): void {
    for (let z = 0; z < texture.depthOrArrayLayers; z++)
      enc
        .beginRenderPass({
          colorAttachments: [
            { view: texture.createView(), depthSlice: z, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] },
          ],
        })
        .end();
  }

  private free(): void {
    const S = this.screen;
    if (!S) return;
    for (const r of [...S.buffers, S.depth, S.gas, ...S.history, S.scene, ...S.glow]) r.destroy();
    this.screen = undefined;
  }

  /** Frees everything on the GPU. */
  destroy(): void {
    this.free();
    for (const r of [
      this.frameBuffer,
      this.agents,
      this.marks,
      this.sorted,
      this.bins,
      this.sources,
      this.stars,
      ...this.volume,
      ...this.region,
    ])
      r?.destroy();
  }
}
