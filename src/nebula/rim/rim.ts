import { at } from '../../engine/at';
import { OutOfMemoryError } from '../../engine/gpu';
import { RimCamera, START, type Pose } from './camera';
import { DEFAULTS, type RimSettings } from './plans';
import agentsWgsl from './shaders/agents.wgsl?raw';
import cameraWgsl from './shaders/camera.wgsl?raw';
import commonWgsl from './shaders/common.wgsl?raw';
import flightWgsl from './shaders/flight.wgsl?raw';
import joinWgsl from './shaders/join.wgsl?raw';
import layWgsl from './shaders/lay.wgsl?raw';
import raysWgsl from './shaders/rays.wgsl?raw';
import showWgsl from './shaders/show.wgsl?raw';
import skyWgsl from './shaders/sky.wgsl?raw';
import sortWgsl from './shaders/sort.wgsl?raw';
import viewWgsl from './shaders/view.wgsl?raw';
import wideWgsl from './shaders/wide.wgsl?raw';

const HDR: GPUTextureFormat = 'rgba16float';
const STEP_BYTES = 176;
const VIEW_BYTES = 352;
const CAMERA_BYTES = 96;
const AGENT_BYTES = 16;
/** Widths of the glow. */
const LEVELS = 6;
/** Steps between two sorts of the agents. */
const SORT_EVERY = 24;
/** Halves of a step per live picture, at most: a slow machine shows a slower nebula, not a slower picture. */
const MOST_HALVES = 3;
const STARS = 2600;
/** Cells between two reads along a ray of a film picture: less than live, so that every edge is smooth. */
const FILM_STRIDE = 0.25;
/** Steps that a colony is old when it first shows. Before, there is no trail, and then a ball that changes its colour. */
export const FIRST = 6;
/** Steps in which the net comes out of the dark. */
const DAWN = 24;
/** Pixels of a part of a film picture that the graphics card draws at once: a long job could stop the whole screen. */
const PART = 700_000;
/** Where in its place a ray runs, picture after picture: four pictures fill all pixels at 2 pixels per ray. */
const PLACES = [
  [0.25, 0.25],
  [0.75, 0.75],
  [0.75, 0.25],
  [0.25, 0.75],
] as const;

/**
 * How much later the rays of the next live picture read, in steps along a ray. A pixel gets a ray of its own in every
 * fourth picture: four times this is the golden ratio, so also those rays read at even distances.
 */
const LEAD = 0.4045085;

type Pipelines = Awaited<ReturnType<typeof build>>;

/** Everything that depends on the size of the picture. */
interface Screen {
  width: number;
  height: number;
  /** Pixels per ray, along each side. */
  scale: number;
  live: boolean;
  rays: GPUTexture;
  depths: GPUTexture;
  /** Live: the last two pictures. In a film: the sum of its samples, twice the same. */
  kept: [GPUTexture, GPUTexture];
  scene: GPUTexture;
  glow: GPUTexture[];
  uniforms: GPUBuffer[];
  groups: {
    join: GPUBindGroup[];
    add: GPUBindGroup;
    copy: GPUBindGroup[];
    cloud: GPUBindGroup[];
    star: GPUBindGroup[];
    down: GPUBindGroup[];
    up: GPUBindGroup[];
    show: GPUBindGroup;
  };
}

/** Both of its parts bring TAU. */
export const flightCode = commonWgsl + cameraWgsl.replace(/^const TAU.*$/m, '') + flightWgsl;

async function build(device: GPUDevice, screenFormat: GPUTextureFormat) {
  const module = (label: string, code: string) => device.createShaderModule({ label, code });
  const agents = module('rim agents', commonWgsl + agentsWgsl);
  const sort = module('rim sort', commonWgsl + sortWgsl);
  const sky = module('rim sky', cameraWgsl + skyWgsl);
  const show = module('rim show', showWgsl);
  const compute = (m: GPUShaderModule, entryPoint: string) =>
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: m, entryPoint } });
  const one: GPUBlendComponent = { operation: 'add', srcFactor: 'one', dstFactor: 'one' };
  const render = (m: GPUShaderModule, vs: string, fs: string, formats = [HDR], add = false, strip = false) =>
    device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module: m, entryPoint: vs },
      primitive: { topology: strip ? 'triangle-strip' : 'triangle-list' },
      fragment: {
        module: m,
        entryPoint: fs,
        targets: formats.map((format) => ({ format, ...(add ? { blend: { color: one, alpha: one } } : {}) })),
      },
    });
  const [
    begin,
    go,
    count,
    rows,
    total,
    place,
    lay,
    wide,
    flight,
    look,
    rays,
    join,
    copy,
    add,
    cloud,
    star,
    down,
    up,
    end,
  ] = await Promise.all([
    compute(agents, 'begin'),
    compute(agents, 'go'),
    compute(sort, 'count'),
    compute(sort, 'rows'),
    compute(sort, 'total'),
    compute(sort, 'place'),
    compute(module('rim lay', commonWgsl + layWgsl), 'main'),
    compute(module('rim wide', wideWgsl), 'main'),
    compute(module('rim flight', flightCode), 'go'),
    compute(module('rim view', cameraWgsl + viewWgsl), 'look'),
    render(module('rim rays', cameraWgsl + raysWgsl), 'vs', 'fs', [HDR, 'r16float']),
    render(module('rim join', cameraWgsl + joinWgsl), 'vs', 'fs'),
    render(show, 'vs', 'copy'),
    render(show, 'vs', 'copy', [HDR], true),
    render(sky, 'all', 'cloud', [HDR], true),
    render(sky, 'star', 'shine', [HDR], true, true),
    render(show, 'vs', 'down'),
    render(show, 'vs', 'up', [HDR], true),
    render(show, 'vs', 'show', [screenFormat]),
  ]);
  return {
    begin,
    go,
    count,
    rows,
    total,
    place,
    lay,
    wide,
    flight,
    look,
    rays,
    join,
    copy,
    add,
    cloud,
    star,
    down,
    up,
    show: end,
  };
}

/**
 * The second kind of nebula: the rules of the scene Closed rim in a volume that repeats. Many agents share a cell. They
 * make a net of thick tubes and fine threads by themselves, and the picture is their trail as light. Art, no simulation
 * of a real nebula.
 *
 * Live: `frame()` with the time since the last picture. For a film: `advance()` by steps, then `picture()`. Both run the
 * same steps, so a film does not hang on the speed of the machine.
 */
export class RimNebula {
  /** The same for all seeds, so that its listeners stay. */
  readonly camera: RimCamera;
  readonly settings: RimSettings;
  /** The time in steps of the agents. The picture shows a blend of the two steps around it. */
  now = 0;
  /** Counts the seeds: a caller that waits can see that another run began. */
  runs = 0;
  /** After destroy(). Then nothing below does anything: a loop that waits for the graphics card may come too late. */
  gone = false;

  private readonly device: GPUDevice;
  private readonly format: GPUTextureFormat;
  private pipelines!: Pipelines;
  private readonly stepData = new ArrayBuffer(STEP_BYTES);
  private readonly viewData = new ArrayBuffer(VIEW_BYTES);
  private readonly stepBuffer: GPUBuffer;
  private readonly viewBuffer: GPUBuffer;
  private readonly cameraBuffer: GPUBuffer;
  private readonly agents: [GPUBuffer, GPUBuffer];
  private readonly marks: GPUBuffer;
  private readonly bins: GPUBuffer;
  private volume: [GPUTexture, GPUTexture] | undefined;
  private wide: [GPUTexture, GPUTexture] | undefined;
  private blocks: GPUTexture | undefined;
  private readonly wrap: GPUSampler;
  private readonly clamp: GPUSampler;
  private groups!: {
    begin: GPUBindGroup;
    /** First by the buffer that holds the agents, then by the volume that they read. */
    go: GPUBindGroup[][];
    sort: [GPUBindGroup, GPUBindGroup, GPUBindGroup, GPUBindGroup][];
    lay: GPUBindGroup[];
    wide: GPUBindGroup[];
    flight: GPUBindGroup[];
    look: GPUBindGroup;
    rays: GPUBindGroup[];
  };
  private live: Screen | undefined;
  private film: Screen | undefined;
  private seedNow = 0;
  /** Halves of steps that are done. A step has two: the agents go, then their trail spreads. */
  private halves = 0;
  /** The buffer that holds the agents. */
  private held = 0;
  private pictures = 0;
  /** Pixels of a part of a film picture. */
  private readonly part = PART;
  private fresh = true;
  private before: number[] | undefined;

  private constructor(device: GPUDevice, format: GPUTextureFormat, settings: RimSettings) {
    this.device = device;
    this.format = format;
    this.settings = settings;
    const n = settings.cells;
    if (n % 32 !== 0) throw new Error(`The passes cannot share out a volume of ${n} cells per side.`);
    this.camera = new RimCamera(n, 0);
    const { STORAGE, UNIFORM, COPY_DST } = GPUBufferUsage;
    const buffer = (label: string, size: number, usage: number) => device.createBuffer({ label, size, usage });
    this.stepBuffer = buffer('rim step', STEP_BYTES, UNIFORM | COPY_DST);
    this.viewBuffer = buffer('rim view', VIEW_BYTES, UNIFORM | COPY_DST);
    this.cameraBuffer = buffer('rim camera', CAMERA_BYTES, UNIFORM | STORAGE);
    this.agents = [
      buffer('rim agents 0', settings.agents * AGENT_BYTES, STORAGE),
      buffer('rim agents 1', settings.agents * AGENT_BYTES, STORAGE),
    ];
    this.marks = buffer('rim marks', n ** 3 * 2, STORAGE | COPY_DST);
    const blocks = (n / 8) ** 3;
    this.bins = buffer('rim bins', (blocks + Math.ceil(blocks / 128)) * 4, STORAGE | COPY_DST);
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

  /** Builds the passes and starts the colony of a seed. Throws OutOfMemoryError when the volume does not fit. */
  static async create(
    device: GPUDevice,
    format: GPUTextureFormat,
    seed: number,
    settings: RimSettings = DEFAULTS,
  ): Promise<RimNebula> {
    device.pushErrorScope('out-of-memory');
    const nebula = new RimNebula(device, format, settings);
    nebula.makeVolumes();
    const full = device.popErrorScope();
    try {
      nebula.pipelines = await build(device, format);
      const error = await full;
      if (error) throw new OutOfMemoryError(error.message);
      nebula.start(seed);
    } catch (err) {
      nebula.destroy();
      throw err;
    }
    return nebula;
  }

  /** Starts the colony of another seed. */
  seed(seed: number): void {
    if (this.gone) return;
    this.submit((enc) => {
      for (const t of [this.volume?.[0], this.wide?.[0]]) if (t) this.empty(enc, t);
    });
    this.start(seed);
  }

  private start(seed: number): void {
    this.seedNow = seed;
    this.runs++;
    this.camera.restart(seed);
    this.now = FIRST;
    this.halves = 0;
    this.held = 0;
    this.fresh = true;
    this.before = undefined;
    this.makeGroups();
    this.writeStep(0);
    this.submit((enc) => {
      this.compute(enc, 'begin', this.pipelines.begin, this.groups.begin, this.agentGroups);
    });
    this.advance(0);
  }

  /** Empties a volume. Only the first of two needs it: the first step reads it, and writes all of the other. */
  private empty(enc: GPUCommandEncoder, volume: GPUTexture): void {
    const view = volume.createView();
    for (let depthSlice = 0; depthSlice < volume.depthOrArrayLayers; depthSlice++)
      enc.beginRenderPass({ colorAttachments: [{ view, depthSlice, loadOp: 'clear', storeOp: 'store' }] }).end();
  }

  private makeVolumes(): void {
    const n = this.settings.cells;
    const volume = (label: string, size: number) =>
      this.device.createTexture({
        label,
        size: [size, size, size],
        dimension: '3d',
        format: HDR,
        // As a render target a volume can be emptied slice by slice. Else Chromium empties a new one through a buffer
        // of its whole size, and at 384 cells that is more than the default limit: the device is lost.
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
      });
    this.volume = [volume('rim volume 0', n), volume('rim volume 1', n)];
    this.wide = [volume('rim wide 0', n / 4), volume('rim wide 1', n / 4)];
    this.blocks = volume('rim blocks', n / 4);
  }

  private makeGroups(): void {
    const { pipelines: P } = this;
    if (!this.volume || !this.wide || !this.blocks) throw new Error('The nebula has no volume.');
    const step = { buffer: this.stepBuffer };
    const view = { buffer: this.viewBuffer };
    const camera = { buffer: this.cameraBuffer };
    const marks = { buffer: this.marks };
    const bins = { buffer: this.bins };
    const agents = this.agents.map((buffer) => ({ buffer }));
    const volume = this.volume.map((t) => t.createView());
    const wide = this.wide.map((t) => t.createView());
    const blocks = this.blocks.createView();
    this.groups = {
      begin: this.group(P.begin, { 0: step, 1: at(agents, 0) }),
      go: agents.map((a) => volume.map((v) => this.group(P.go, { 0: step, 1: a, 2: marks, 3: v }))),
      sort: agents.map((a, i) => [
        this.group(P.count, { 0: step, 1: a, 2: bins }),
        this.group(P.rows, { 0: step, 4: bins }),
        this.group(P.total, { 0: step, 4: bins }),
        this.group(P.place, { 0: step, 1: a, 2: bins, 3: at(agents, 1 - i) }),
      ]),
      lay: volume.map((v, i) => this.group(P.lay, { 0: step, 1: marks, 2: v, 3: at(volume, 1 - i), 4: blocks })),
      wide: wide.map((w, i) => this.group(P.wide, { 0: blocks, 1: w, 2: at(wide, 1 - i), 3: this.wrap })),
      flight: wide.map((w) => this.group(P.flight, { 0: step, 1: camera, 2: w, 3: this.wrap })),
      look: this.group(P.look, { 0: view, 1: camera }),
      rays: volume.map((v, i) => this.group(P.rays, { 0: view, 1: camera, 2: v, 3: at(wide, i), 4: this.wrap })),
    };
  }

  private group(pipeline: GPUPipelineBase, entries: Record<number, GPUBindingResource>): GPUBindGroup {
    return this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: Object.entries(entries).map(([binding, resource]) => ({ binding: Number(binding), resource })),
    });
  }

  private submit(job: (enc: GPUCommandEncoder) => void): void {
    const enc = this.device.createCommandEncoder();
    job(enc);
    this.device.queue.submit([enc.finish()]);
  }

  private compute(
    enc: GPUCommandEncoder,
    label: string,
    pipeline: GPUComputePipeline,
    group: GPUBindGroup,
    x: number,
    y = 1,
    z = 1,
  ): void {
    const pass = enc.beginComputePass({ label });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(x, y, z);
    pass.end();
  }

  private get agentGroups(): number {
    return Math.ceil(this.settings.agents / 256);
  }

  // The steps ------------------------------------------------------------------------------------------------------

  /** The uniforms of step `s`, counted from 0. */
  private writeStep(s: number): void {
    const { agents, cells: n, rules: r } = this.settings;
    const f = new Float32Array(this.stepData);
    const u = new Uint32Array(this.stepData);
    const angle = (degrees: number) => [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
    // A colony grows with few agents that fly out, which gives it big heads. Later more fly out, against flat sheets.
    // A larger volume takes longer to fill, as the camera knows too.
    const grown = (s * 224) / n;
    const share = ([from, to]: readonly [number, number]) => Math.min(1, Math.max(0, (grown - from) / (to - from)));
    const late = share(r.flyChange);
    const chance = r.flyChance[0] + (r.flyChance[1] - r.flyChance[0]) * late;
    const above = r.flyAbove[0] + (r.flyAbove[1] - r.flyAbove[0]) * late;
    const pose = this.camera.pose(s);
    const { forward } = RimCamera.axes(pose);
    const moving = pose.inside * this.camera.speed;
    // It leans away before it is in, so that it finds a gap on its way.
    const near = Math.sqrt(pose.inside) * this.camera.speed;
    u.set([n, agents, s, this.seedNow]);
    f.set([r.sensor, r.sensorAdd, r.step, r.stepAdd, r.thick, r.look, r.stepNoise, r.randomTurn], 4);
    f.set([...angle(r.sensorAngle), ...angle(r.turnAngle)], 12);
    f.set([r.deposit, 1 - r.decay, r.crowd, SLOW, above, chance, r.flight, SHOWN, r.start * n], 16);
    f.set(
      [pose.distance * n, SPEED * moving, DODGE * near, ...forward, SETTLE, ...forward, r.drift * share(r.driftChange)],
      25,
    );
    // Three turns that never meet again, so the stream never repeats.
    const phase = [1, 0.83, 0.71].map((v, i) => ((s / r.driftTurn) * v * 2 * Math.PI + 2 * i) % (2 * Math.PI));
    f.set([...phase, (2 * Math.PI * Math.max(1, Math.round(n / r.driftWave))) / n], 36);
    f[40] = ASIDE * pose.aside * this.camera.speed;
    this.device.queue.writeBuffer(this.stepBuffer, 0, this.stepData);
  }

  /** The next half of a step, in a submission of its own. */
  private half(): void {
    const { pipelines: P, groups: G } = this;
    const s = this.halves >> 1;
    const side = s & 1;
    this.writeStep(s);
    this.submit((enc) => {
      if (this.halves % 2 === 0) {
        if (s % SORT_EVERY === SORT_EVERY - 1) this.sort(enc);
        enc.clearBuffer(this.marks);
        this.compute(enc, 'go', P.go, at(at(G.go, this.held), side), this.agentGroups);
        this.compute(enc, 'flight', P.flight, at(G.flight, side), 1);
      } else {
        const n = this.settings.cells;
        this.compute(enc, 'lay', P.lay, at(G.lay, side), n / 8, n / 8, n / 4);
        this.compute(enc, 'wide', P.wide, at(G.wide, side), n / 16, n / 16, n / 16);
      }
    });
    this.halves++;
  }

  private sort(enc: GPUCommandEncoder): void {
    const { pipelines: P } = this;
    const G = at(this.groups.sort, this.held);
    enc.clearBuffer(this.bins);
    this.compute(enc, 'sort count', P.count, G[0], this.agentGroups);
    this.compute(enc, 'sort rows', P.rows, G[1], Math.ceil((this.settings.cells / 8) ** 3 / 128 / 16));
    this.compute(enc, 'sort total', P.total, G[2], 1);
    this.compute(enc, 'sort place', P.place, G[3], this.agentGroups);
    this.held = 1 - this.held;
  }

  /**
   * Halves of steps for a picture at the time `now`. It shows the steps n - 1 and n around `now`, and half a step more
   * is ready before the time comes: so every live picture has the same work. No rounding here: many small parts of a
   * step can add up to a hair less than a whole one, and then the camera would be a step ahead of the blend.
   */
  private get wanted(): number {
    return Math.floor(2 * this.now) + 3;
  }

  /** Moves the time on by a number of steps, also by a part of one, and runs all steps that it needs. */
  advance(steps: number): void {
    if (this.gone) return;
    this.now += Math.max(0, steps);
    while (this.halves < this.wanted) this.half();
  }

  /** Runs many steps without a picture. Waits for the graphics card now and then. Stops early when told so. */
  async run(steps: number, stop: () => boolean = () => false): Promise<void> {
    const mine = this.runs;
    for (let k = 0; k < steps && !this.gone && !stop() && mine === this.runs; k++) {
      this.advance(Math.min(1, steps - k));
      if (k % 8 === 7) await this.device.queue.onSubmittedWorkDone();
    }
    this.fresh = true;
  }

  // The picture ----------------------------------------------------------------------------------------------------

  /** Makes the textures of a live picture of this size. */
  resize(width: number, height: number): void {
    if (this.gone) return;
    [width, height] = [Math.max(1, width), Math.max(1, height)];
    if (this.live?.width === width && this.live.height === height && this.live.scale === this.settings.scale) return;
    this.free(this.live);
    this.live = this.makeScreen(width, height, this.settings.scale, true);
    this.fresh = true;
  }

  private makeScreen(width: number, height: number, scale: number, live: boolean): Screen {
    const { device, pipelines: P } = this;
    const uniforms: GPUBuffer[] = [];
    const texture = (label: string, w: number, h: number, format = HDR) =>
      device.createTexture({
        label,
        size: [w, h],
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
    const [rw, rh] = [Math.ceil(width / scale), Math.ceil(height / scale)];
    const rays = texture('rim rays', rw, rh);
    const depths = texture('rim depths', rw, rh, 'r16float');
    const first = texture('rim kept 0', width, height);
    const kept: [GPUTexture, GPUTexture] = [first, live ? texture('rim kept 1', width, height) : first];
    const scene = texture('rim scene', width, height);
    const glow = Array.from({ length: LEVELS }, (_, i) =>
      texture(`rim glow ${i}`, Math.max(1, width >> (i + 1)), Math.max(1, height >> (i + 1))),
    );
    const post = (p: GPURenderPipeline, from: GPUTexture, gain = 1, more: Record<number, GPUBindingResource> = {}) => {
      const buffer = device.createBuffer({
        label: 'rim level',
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      uniforms.push(buffer);
      device.queue.writeBuffer(buffer, 0, new Float32Array([1 / from.width, 1 / from.height, gain, 0]));
      const all = { 0: { buffer }, 1: from.createView(), 2: this.clamp, ...more };
      return this.group(p, all);
    };
    const view = { buffer: this.viewBuffer };
    const camera = { buffer: this.cameraBuffer };
    return {
      width,
      height,
      scale,
      live,
      rays,
      depths,
      kept,
      scene,
      glow,
      uniforms,
      groups: {
        join: kept.map((k) =>
          this.group(P.join, {
            0: view,
            1: camera,
            2: rays.createView(),
            3: depths.createView(),
            4: k.createView(),
            5: this.clamp,
          }),
        ),
        add: post(P.add, rays),
        copy: kept.map((k) => post(P.copy, k)),
        cloud: kept.map((k) => this.group(P.cloud, { 0: view, 1: k.createView() })),
        star: kept.map((k) => this.group(P.star, { 0: view, 1: k.createView(), 2: this.clamp })),
        down: glow.map((_, i) => post(P.down, i === 0 ? scene : at(glow, i - 1))),
        up: glow.slice(1).map((g) => post(P.up, g, 0.8)),
        show: post(P.show, scene, 0, { 3: at(glow, 0).createView() }),
      },
    };
  }

  private writeView(S: Screen, shift: readonly [number, number], lead: number, stride: number): void {
    const { cells: n, look: L, keep } = this.settings;
    const { width, height } = S;
    const pose: Pose = this.camera.pose(this.now);
    const { right, up, forward } = RimCamera.axes(pose);
    // A tall picture sees a wider angle across, else it shows a narrow slice of the net.
    const focal = ((0.5 * height) / Math.tan((L.fov * Math.PI) / 360)) * Math.min(1, (1.5 * width) / height);
    const now = [...right, focal, ...up, width, ...forward, height];
    // In a tall picture the eye begins farther away, so that the whole colony fits between the edges.
    const outside = 1 - pose.inside;
    const back = Math.max(1, (0.5 * Math.hypot(1, (2 * focal) / width)) / START) ** outside;
    // A film shows the colony in its middle, whatever covers the live picture.
    const aside = S.live ? this.camera.hand.aside(width, height, focal, pose.distance * back * n * outside) : [0, 0];
    const begin = Math.min(1, (this.now - FIRST) / DAWN);
    const f = new Float32Array(this.viewData);
    f.set(now, 0);
    f.set(this.before ?? now, 12);
    f.set([S.rays.width, S.rays.height, ...shift, this.now - Math.floor(this.now), pose.distance * back * n, n], 24);
    f.set([lead, L.near, L.open, pose.far * back * n, pose.fog, pose.ball * n, stride, L.dens], 31);
    f.set([L.least, L.warm, L.shade, L.dark, L.gain, keep, L.glow, L.stars, L.clouds * (1 - 0.8 * pose.inside)], 39);
    f.set(
      [this.seedNow % 1000, begin * begin * (3 - 2 * begin), this.fresh ? 1 : 0, L.edge, L.rim, L.wet, L.firm, L.skin],
      48,
    );
    L.colors.forEach((color, i) => {
      f.set(color, 56 + 4 * i);
    });
    f.set([...aside, pose.home], 84);
    this.before = now;
    // The last uniform is of the last pass. The glow may change from picture to picture.
    this.device.queue.writeBuffer(at(S.uniforms, S.uniforms.length - 1), 8, new Float32Array([L.glow / 2.5]));
    this.device.queue.writeBuffer(this.viewBuffer, 0, this.viewData);
  }

  /** The volume with the last step that the picture shows. */
  private get side(): number {
    return (Math.floor(this.now) + 1) & 1;
  }

  /** Moves on by dt seconds and draws a live picture into `target`, which has the size of the last resize(). */
  frame(dt: number, target: GPUTextureView, paused = false): void {
    if (this.gone) return;
    const S = this.live;
    if (!S) throw new Error('The nebula has no size yet.');
    this.camera.update(Math.min(dt, 0.1));
    if (!paused) {
      // A slow machine gets no more steps than it can do.
      this.advance(Math.min(Math.max(0, dt) * this.settings.pace, MOST_HALVES / 2));
    }
    this.pictures++;
    this.writeView(S, at(PLACES, this.pictures % 4), (LEAD * this.pictures) % 1, this.settings.look.stride);
    const now = this.pictures & 1;
    this.submit((enc) => {
      this.compute(enc, 'look', this.pipelines.look, this.groups.look, 1);
      this.drawRays(enc, S);
      this.draw(enc, 'join', [at(S.kept, now)], 'clear', [this.pipelines.join, at(S.groups.join, 1 - now)]);
      this.finish(enc, S, now, target);
    });
    this.fresh = false;
  }

  /**
   * Draws the time `now` for a film or a still: at any size, with a ray for each pixel and the mean of `samples`
   * pictures with other rays. Nothing of a live picture goes in. The way that a hand gave the camera does: a film that
   * must repeat needs a nebula of its own, which nobody turns.
   * `target` needs the format of create() and the use RENDER_ATTACHMENT; a canvas of that size gives such a view.
   */
  picture(target: GPUTextureView, width: number, height: number, samples = 4, stride = FILM_STRIDE): void {
    if (this.gone) return;
    if (this.film?.width !== width || this.film.height !== height) {
      this.free(this.film);
      this.film = this.makeScreen(width, height, 1, false);
    }
    const S = this.film;
    const { pipelines: P } = this;
    const { add } = S.groups;
    this.device.queue.writeBuffer(at(S.uniforms, 0), 8, new Float32Array([1 / samples]));
    const rows = Math.max(1, Math.min(height, Math.ceil(this.part / width)));
    for (let k = 0; k < samples; k++) {
      // Even places in a pixel, for every number of samples (Roberts 2018).
      this.writeView(S, [(0.5 + 0.7548776662 * k) % 1, (0.5 + 0.569840291 * k) % 1], k / samples, stride);
      for (let y = 0; y < height; y += rows)
        this.submit((enc) => {
          if (y === 0) this.compute(enc, 'look', P.look, this.groups.look, 1);
          this.drawRays(enc, S, y, Math.min(rows, height - y));
        });
      this.submit((enc) => {
        this.draw(enc, 'add', [at(S.kept, 0)], k === 0 ? 'clear' : 'load', [P.add, add]);
      });
    }
    this.fresh = true;
    this.before = undefined;
    this.submit((enc) => {
      this.finish(enc, S, 0, target);
    });
  }

  /** Frees the memory of the film pictures. */
  endFilm(): void {
    this.free(this.film);
    this.film = undefined;
  }

  private drawRays(enc: GPUCommandEncoder, S: Screen, from = 0, rows = S.rays.height): void {
    const pass = enc.beginRenderPass({
      label: 'rays',
      colorAttachments: [S.rays, S.depths].map((t) => ({
        view: t.createView(),
        loadOp: from === 0 ? 'clear' : 'load',
        storeOp: 'store',
      })),
    });
    pass.setPipeline(this.pipelines.rays);
    pass.setBindGroup(0, at(this.groups.rays, this.side));
    pass.setScissorRect(0, from, S.rays.width, rows);
    pass.draw(3);
    pass.end();
  }

  private draw(
    enc: GPUCommandEncoder,
    label: string,
    to: (GPUTexture | GPUTextureView)[],
    loadOp: GPULoadOp,
    ...jobs: [GPURenderPipeline, GPUBindGroup, number?, number?][]
  ): void {
    const pass = enc.beginRenderPass({
      label,
      colorAttachments: to.map((t) => ({ view: 'createView' in t ? t.createView() : t, loadOp, storeOp: 'store' })),
    });
    for (const [pipeline, group, vertices = 3, instances = 1] of jobs) {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(vertices, instances);
    }
    pass.end();
  }

  /** The sky behind the net, the glow and the curve of the screen. */
  private finish(enc: GPUCommandEncoder, S: Screen, now: number, target: GPUTextureView): void {
    const { pipelines: P } = this;
    const { stars, clouds } = this.settings.look;
    this.draw(
      enc,
      'scene',
      [S.scene],
      'clear',
      [P.copy, at(S.groups.copy, now)],
      ...(clouds > 0 ? [[P.cloud, at(S.groups.cloud, now)] as [GPURenderPipeline, GPUBindGroup]] : []),
      ...(stars > 0
        ? [[P.star, at(S.groups.star, now), 4, STARS] as [GPURenderPipeline, GPUBindGroup, number, number]]
        : []),
    );
    S.glow.forEach((g, i) => {
      this.draw(enc, 'down', [g], 'clear', [P.down, at(S.groups.down, i)]);
    });
    for (let i = LEVELS - 2; i >= 0; i--) this.draw(enc, 'up', [at(S.glow, i)], 'load', [P.up, at(S.groups.up, i)]);
    this.draw(enc, 'show', [target], 'clear', [P.show, S.groups.show]);
  }

  private free(S: Screen | undefined): void {
    if (!S) return;
    for (const r of [S.rays, S.depths, ...S.kept, S.scene, ...S.glow, ...S.uniforms]) r.destroy();
    if (S === this.live) this.live = undefined;
  }

  /** Frees everything on the graphics card. */
  destroy(): void {
    this.gone = true;
    this.runs++;
    this.free(this.live);
    this.endFilm();
    for (const r of [
      this.stepBuffer,
      this.viewBuffer,
      this.cameraBuffer,
      ...this.agents,
      this.marks,
      this.bins,
      ...(this.volume ?? []),
      ...(this.wide ?? []),
      this.blocks,
    ])
      r?.destroy();
    this.volume = this.wide = this.blocks = undefined;
  }
}

/** How fast the slow mean of the trail follows it, per step: what is over its own mean is young. */
const SLOW = 0.008;
/** How fast the shown trail follows the trail, per step: a short memory takes the grain of single agents away. */
const SHOWN = 0.5;
/** Of the flight: cells per step, cells per step to the side at most, and how fast both change. */
const SPEED = 0.55;
const DODGE = 1.3;
const SETTLE = 0.035;
/** On its way in: cells per step to the emptiest side. */
const ASIDE = 0.75;
