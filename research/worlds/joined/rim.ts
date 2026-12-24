// The rim rules in the passes of the real engine (WebGPU), as changes of the shader text in memory. NOTES.md tells what
// each rule does. The maps come from maps.ts and lie in a second bind group, which the engine does not know: hooks on
// the WebGPU classes add it to the passes that read it. Without a rim no text changes and no hook does anything.
import type { Engine } from '../../../src/engine/engine';
import type { Simulation } from '../../../src/engine/sim';
import { meanWindowOf } from '../../../src/model/params';
import { f, swap } from './births';
import { openCells, RimMaps, type Rim } from './maps';

/** Shares of an agent in `rimHunger` are counted in steps of 1 / 4096. */
const UNIT = 4096;

/** `advance` of agents.wgsl: an agent turns round, steps by the tension, and counts how far it runs along the edge. */
function patchAgents(code: string, r: Rim): string {
  const births = r.bb > 0 && code.includes('  let near = textureLoad(trail, q, 0)[a.bits & 3u];');
  const map = r.tr > 0 || r.ts > 0 || r.da > 0 || births;
  if (!map) return code;
  let text = `${code}
@group(1) @binding(0) var rimMap: texture_2d<f32>; // x, y the way outward, z cells behind the edge, w the tension
fn rimAt(p: vec2f) -> vec4f { return textureLoad(rimMap, cellXY(vec2i(floor(p))), 0); }
`;
  if (births) {
    // Rule 6: the growing zone is the front. Behind it, and where no edge is left, rule G gives no births.
    // Rule 7: but it does on ground that the flow has reached: where the flow memory has left its value of fresh ground.
    const from = /near <= ([\d.]+) && rand\(&rng\) < /;
    if (!from.test(text)) throw new Error('rim: no birth to change');
    text = text.replace(from, 'rand(&rng) < rimBirth(q, near, m.x, $1) * ');
    text += `
fn rimBirth(q: vec2i, near: f32, d: f32, hi: f32) -> f32 {
  let front = 1.0 - clamp((textureLoad(rimMap, q, 0).z - ${f(r.bb)}) / ${f(0.5 * r.bb)}, 0.0, 1.0);
  let flows = abs(d - F.c.w) > 0.01 * F.c.w && near <= ${f(r.bf)};
  return max(select(0.0, front, near <= hi), select(0.0, 1.0, flows));
}
`;
  }
  if (r.tr > 0) {
    text += `
// Rule 1: an agent on thick trail that heads inward turns round.
fn rimTurn(p: vec2f, h: f32, s: u32, rng: ptr<function, u32>) -> f32 {
  let m = rimAt(p);
  if (textureLoad(trail, cellXY(vec2i(floor(p))), 0)[s] <= ${f(r.tm)} || m.z < ${f(r.td)}) { return h; }
  let full = min(1.0, (m.z - ${f(r.td)}) / ${f(r.tw)});
  if (full > 0.0 && dot(dir(h), m.xy) < 0.0 && rand(rng) < ${f(r.tr)} * full) {
    let back = h + PI;
    return back - TAU * floor(back / TAU);
  }
  return h;
}
`;
    text = swap(
      text,
      '      if (senses()) { h = steer(a, s, &rng, clear); }\n',
      '      if (senses()) { h = rimTurn(a.pos, steer(a, s, &rng, clear), s, &rng); }\n',
    );
  }
  if (r.ts > 0) {
    // Rule 3: the tension makes the step longer or shorter.
    const thick = 'let p = a.pos + min(base * uneven, STEP_MAX) * dir(h);';
    const thin = 'let p = a.pos + P.stepSize[s] * dir(h);';
    const from = text.includes(thick) ? thick : thin;
    text = swap(text, from, from.replace(' * dir(h);', ' * rimAt(a.pos).w * dir(h);'));
  }
  if (r.da > 0) {
    text += `
// Rule 2: how much of its deposit an agent loses that arrives at the cell c with the heading h: all of it along the
// edge, nothing on the way in or out. Only on trail above ${f(r.dt)}, as the map was at the start of the step.
@group(1) @binding(1) var<storage, read_write> rimHunger: array<atomic<u32>>;
fn rimStarve(c: u32, h: f32, s: u32) {
  let q = cellCoord(c);
  let out = textureLoad(rimMap, q, 0).xy;
  if (all(out == vec2f(0.0))) { return; }
  let along = max(0.0, (${f(r.ca)} - abs(dot(dir(h), out))) / ${f(r.ca)});
  let thick = clamp((textureLoad(trail, q, 0)[s] - ${f(r.dt)}) / ${f(0.5 * r.dt)}, 0.0, 1.0);
  let lost = u32(along * thick * ${f(UNIT)} + 0.5);
  if (lost > 0u) { atomicAdd(&rimHunger[c * 4u + s], lost); }
}
`;
    text = swap(
      text,
      '        a.heading = h;\n        atomicAdd(&counts[u32(c) * 4u + s], 1u);\n',
      '        a.heading = h;\n        atomicAdd(&counts[u32(c) * 4u + s], 1u);\n        rimStarve(u32(c), h, s);\n',
    );
  }
  return text;
}

/** `diffuse` of diffuse.wgsl: what a cell's agents lay without the starved share, and a rounder mean of the trail. */
function patchDiffuse(code: string, r: Rim): string {
  let text = code;
  if (r.da > 0) {
    text += `
@group(1) @binding(1) var<storage, read_write> rimHunger: array<atomic<u32>>;
fn rimFed(c: i32) -> vec4f {
  let k = u32(c) * 4u;
  let lost = vec4f(vec4u(atomicLoad(&rimHunger[k]), atomicLoad(&rimHunger[k + 1u]), atomicLoad(&rimHunger[k + 2u]),
                         atomicLoad(&rimHunger[k + 3u])));
  return 1.0 - ${f(r.da)} * lost / (${f(UNIT)} * max(vec4f(counts[c]), vec4f(1.0)));
}
`;
    const crowd = '  *t += laid(vec4f(counts[c])) * P.deposit;\n';
    const free = '  *t += vec4f(counts[c]) * P.deposit;\n';
    const from = text.includes(crowd) ? crowd : free;
    text = swap(text, from, from.replace(';\n', ' * rimFed(c);\n'));
  }
  // Rule 4: nine times the weight of a cell, as the sum is divided by nine later.
  const side = (r.kv - 4 * r.kk) / 2;
  const w = [1 - 4 * (r.kk + side), side, r.kk].map((v) => f(+(9 * v).toFixed(7)));
  if (Math.abs(r.kk - 1 / 9) > 1e-6)
    text = swap(
      text,
      '        sum += tileTrail[k];\n',
      `        sum += tileTrail[k] * select(select(${w[2]!}, ${w[1]!}, dx == 1u || dy == 1u), ${w[0]!}, dx == 1u && dy == 1u);\n`,
    );
  return text;
}

export function patchRim(code: string, rim?: Rim): string {
  if (!rim) return code;
  if (code.includes('fn steer(') && code.includes('fn advance(')) return patchAgents(code, rim);
  if (code.includes('fn sources(') && code.includes('fn diffuse(')) return patchDiffuse(code, rim);
  return code;
}

interface Group {
  layout: GPUBindGroupLayout;
  map: boolean;
  hunger: boolean;
  bound?: { state: State; group: GPUBindGroup };
}
interface State {
  map: GPUTexture;
  hunger: GPUBuffer;
}

/** The hooks, once per page. `rim` gives the rim of the job that runs, `code` other changes of the text. */
export class RimHooks {
  private readonly modules = new WeakMap<GPUShaderModule, string>();
  private readonly groups = new WeakMap<GPUComputePipeline, Group>();
  private readonly layouts = new WeakMap<GPUPipelineLayout, GPUBindGroupLayout[]>();
  private device: GPUDevice | undefined;
  private state: State | undefined;
  private counts: GPUBuffer | undefined;
  /** How often a pass ran with the maps. */
  bound = 0;

  constructor(rim: () => Rim | undefined, code: (text: string) => string) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the hooks have a `this` of their own
    const me = this;
    /* eslint-disable @typescript-eslint/unbound-method -- called with their own `this` below */
    const make = GPUDevice.prototype.createShaderModule;
    const layout = GPUDevice.prototype.createPipelineLayout;
    const build = GPUDevice.prototype.createComputePipeline;
    const buildAsync = GPUDevice.prototype.createComputePipelineAsync;
    const set = GPUComputePassEncoder.prototype.setPipeline;
    const clear = GPUCommandEncoder.prototype.clearBuffer;
    /* eslint-enable @typescript-eslint/unbound-method */
    GPUDevice.prototype.createShaderModule = function (d) {
      const text = patchRim(code(d.code), rim());
      const m = make.call(this, { ...d, code: text });
      if (text.includes('@group(1)') && rim()) me.modules.set(m, text);
      return m;
    };
    GPUDevice.prototype.createPipelineLayout = function (d) {
      const l = layout.call(this, d);
      me.layouts.set(l, [...d.bindGroupLayouts] as GPUBindGroupLayout[]);
      return l;
    };
    const describe = (device: GPUDevice, d: GPUComputePipelineDescriptor) => {
      const text = me.modules.get(d.compute.module);
      const entry = d.compute.entryPoint;
      if (!text || (entry !== 'advance' && entry !== 'diffuse')) return undefined;
      const g = {
        map: text.includes('var rimMap'),
        hunger: text.includes('var<storage, read_write> rimHunger'),
      };
      if (d.layout === 'auto') return { d, g };
      // The layout of the diffusion is written out: the second group joins it.
      const entries: GPUBindGroupLayoutEntry[] = [];
      if (g.map)
        entries.push({ binding: 0, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'unfilterable-float' } });
      if (g.hunger) entries.push({ binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } });
      const second = device.createBindGroupLayout({ entries });
      const bindGroupLayouts = [...me.layouts.get(d.layout)!, second];
      return { d: { ...d, layout: layout.call(device, { bindGroupLayouts }) }, g };
    };
    const keep = (device: GPUDevice, p: GPUComputePipeline, g: Omit<Group, 'layout'>) => {
      // A new device: the maps of the last job belong to the old one.
      if (me.device !== device) me.attach(undefined);
      me.device = device;
      me.groups.set(p, { ...g, layout: p.getBindGroupLayout(1) });
      return p;
    };
    GPUDevice.prototype.createComputePipeline = function (d) {
      const own = describe(this, d);
      return own ? keep(this, build.call(this, own.d), own.g) : build.call(this, d);
    };
    GPUDevice.prototype.createComputePipelineAsync = async function (d) {
      const own = describe(this, d);
      return own ? keep(this, await buildAsync.call(this, own.d), own.g) : buildAsync.call(this, d);
    };
    GPUComputePassEncoder.prototype.setPipeline = function (p) {
      set.call(this, p);
      const g = me.groups.get(p);
      if (!g) return;
      const state = me.now();
      if (g.bound?.state !== state) {
        const entries: GPUBindGroupEntry[] = [];
        if (g.map) entries.push({ binding: 0, resource: state.map.createView() });
        if (g.hunger) entries.push({ binding: 1, resource: { buffer: state.hunger } });
        g.bound = { state, group: me.device!.createBindGroup({ layout: g.layout, entries }) };
      }
      this.setBindGroup(1, g.bound.group);
      me.bound++;
    };
    GPUCommandEncoder.prototype.clearBuffer = function (b: GPUBuffer, offset?: number, size?: number) {
      clear.call(this, b, offset, size);
      // The engine clears its counts of the moves before every step: the shares of the starved deposit with them.
      if (b === me.counts && me.state) clear.call(this, me.state.hunger);
    };
  }

  /** The maps of a new job: `maps` of the size of `sim`, or none. */
  attach(sim: Simulation | undefined) {
    this.state?.map.destroy();
    this.state?.hunger.destroy();
    [this.state, this.counts, this.bound] = [undefined, undefined, 0];
    if (!sim) return;
    this.device = sim.device;
    this.state = this.make(sim.width, sim.height);
    this.counts = (sim as unknown as { counts: GPUBuffer }).counts;
  }

  upload(maps: RimMaps) {
    if (!this.state || !this.device) throw new Error('rim: no simulation');
    const [width, height] = [maps.w, maps.h];
    this.device.queue.writeTexture({ texture: this.state.map }, maps.out, { bytesPerRow: width * 16 }, [width, height]);
  }

  /** Before a simulation has its maps (the engine may build and draw it first), a map of one cell without any rule. */
  private now(): State {
    this.state ??= this.make(1, 1);
    return this.state;
  }

  private make(w: number, h: number): State {
    const { TEXTURE_BINDING, COPY_DST } = GPUTextureUsage;
    return {
      map: this.device!.createTexture({ size: [w, h], format: 'rgba32float', usage: TEXTURE_BINDING | COPY_DST }),
      hunger: this.device!.createBuffer({ size: w * h * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
    };
  }
}

/** The rim rules run where agents share cells, with the 3 x 3 mean, in both orders of a step. Else an error. */
export async function rimMaps(engine: Engine, rim: Rim): Promise<RimMaps> {
  const s = engine.settings;
  if (s.collisions) throw new Error('rim: one agent per cell');
  if (meanWindowOf(s) !== 3) throw new Error('rim: a mean window above 3 x 3');
  const { sim } = engine;
  const env = await sim.readEnv();
  const { open, walls } = openCells(sim.width, sim.height, env, s.boundary);
  return new RimMaps(sim.width, sim.height, open, s.boundary === 'wrap', walls, rim, s.seed);
}

/** The trail of all strains, one value per cell. */
export function sumTrail(trail: Float32Array, strains: number, out: Float32Array): Float32Array {
  for (let c = 0; c < out.length; c++) {
    let v = 0;
    for (let s = 0; s < strains; s++) v += trail[c * 4 + s]!;
    out[c] = v;
  }
  return out;
}
