// What the joined rules would cost on the GPU, on 1,024 x 1,024 cells with 2.4 agents per cell. Run it with nothing
// else on the GPU: go.sh time (the list `time` of jobs.ts). Without a job only the maps run. The lines go to
// <out>/time.jsonl.
//   step: a step of the open dish from step 1,500 on, with and without the rules in the passes. The map is computed on
//         the CPU before and then stays, so this is the cost of the passes alone.
//   maps: a sketch of the map passes in WGSL, for their time only: jump flooding for the distance (no walls), box means
//         by plain reads for U (half width 20) and the tension (40), and one pass of a distance that runs along open cells.
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../../src/engine/engine';
import { FLOW } from '../../../src/engine/flow';
import type { Simulation } from '../../../src/engine/sim';
import { WebGpuBackend } from '../../../src/engine/webgpu';
import { constrain } from '../../../src/model/params';
import { presetById, type EnvShape } from '../../../src/model/presets';
import { patchWgsl, type Birth } from './births';
import { RIM, type Rim } from './maps';
import { RimHooks, rimMaps, sumTrail } from './rim';

const { save } = commands as unknown as { save: (path: string, text: string, binary: boolean) => Promise<void> };
const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const JOB = JSON.parse(env.VITE_WG_JOBS ?? '[]') as {
  patch: object;
  strain: object;
  birth: Birth;
  env: EnvShape[];
  rim: Partial<Rim>;
}[];
const SIDE = 1024;
let rim: Rim | undefined;
let birth: Birth | undefined;
const hooks = new RimHooks(
  () => rim,
  (code) => patchWgsl(code, birth),
);
const rows: string[] = [];
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;

async function step(on: boolean) {
  const j = JOB[0]!;
  [rim, birth] = [on ? { ...RIM, ...j.rim } : undefined, j.birth];
  Object.assign(FLOW, { death: 0.15 });
  const canvas = document.createElement('canvas');
  hooks.attach(undefined);
  const backend = await WebGpuBackend.create(canvas);
  const base = presetById('food-ring')!.settings();
  const settings = constrain({
    ...base,
    seed: 7,
    ...j.patch,
    strains: base.strains.map((s) => ({ ...s, ...j.strain })),
  });
  const engine = await Engine.create(canvas, settings, undefined, backend);
  await engine.load(settings, j.env);
  const sim = engine.sim as unknown as Simulation;
  const maps = rim ? await rimMaps(engine, rim) : undefined;
  if (maps) hooks.attach(sim);
  const renew = async () => {
    if (!maps) return 0;
    const trail = await sim.readTrail();
    const t = performance.now();
    maps.update(sumTrail(trail, 1, new Float32Array(SIDE * SIDE)));
    hooks.upload(maps);
    return performance.now() - t;
  };
  let cpu = 0;
  while (sim.step < 1500) {
    cpu = await renew();
    sim.run(10);
    await sim.finish();
  }
  const times: number[] = [];
  for (let k = 0; k < 8; k++) {
    const t = performance.now();
    for (let i = 0; i < 5; i++) sim.run(10);
    await sim.finish();
    times.push((performance.now() - t) / 50);
  }
  rows.push(
    JSON.stringify({
      part: 'step',
      on,
      side: sim.width,
      agents: sim.agents,
      ms: +median(times).toFixed(3),
      all: times.map((v) => +v.toFixed(3)),
      mapCpuMs: Math.round(cpu),
    }),
  );
  hooks.attach(undefined);
  engine.destroy();
  backend.destroy();
}

const HEAD = `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<FORMAT, write>;
override K: i32 = 1; override X: i32 = 1; override Y: i32 = 0;
fn at(p: vec2i) -> vec4f { let n = vec2i(textureDimensions(src)); return textureLoad(src, clamp(p, vec2i(0), n - 1), 0); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) { let p = vec2i(g.xy);
`;
const FLOOD = `${HEAD.replace('FORMAT', 'rg32float')}
  var best = at(p).xy; var d = distance(best, vec2f(p));
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let s = at(p + K * vec2i(x, y)).xy; let e = distance(s, vec2f(p)); if (e < d) { d = e; best = s; } } }
  textureStore(dst, p, vec4f(best, 0.0, 0.0)); }`;
const BOX = `${HEAD.replace('FORMAT', 'r32float')}
  var sum = 0.0; for (var i = -K; i <= K; i++) { sum += at(p + i * vec2i(X, Y)).x; }
  textureStore(dst, p, vec4f(sum / f32(2 * K + 1), 0.0, 0.0, 0.0)); }`;
const ALONG = `${HEAD.replace('FORMAT', 'r32float')}
  var d = at(p).x; for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { d = min(d, at(p + vec2i(x, y)).x + length(vec2f(vec2i(x, y)))); } }
  textureStore(dst, p, vec4f(d, 0.0, 0.0, 0.0)); }`;

async function sketch(side: number) {
  const device = await (await navigator.gpu.requestAdapter())!.requestDevice();
  const errors: string[] = [];
  device.addEventListener('uncapturederror', (e) => errors.push(e.error.message.slice(0, 300)));
  const pair = (format: GPUTextureFormat) =>
    [0, 1].map(() =>
      device.createTexture({
        size: [side, side],
        format,
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
      }),
    );
  const [two, one] = [pair('rg32float'), pair('r32float')];
  const entry = (format: GPUTextureFormat) =>
    device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'unfilterable-float' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, storageTexture: { format, access: 'write-only' } },
      ],
    });
  const [layout2, layout1] = [entry('rg32float'), entry('r32float')];
  const pipe = (code: string, layout: GPUBindGroupLayout, constants: Record<string, number>) =>
    device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      compute: { module: device.createShaderModule({ code }), constants },
    });
  const time = async (name: string, passes: [GPUComputePipeline, GPUTexture[], GPUBindGroupLayout][]) => {
    const groups = passes.map(([, t, layout], i) =>
      device.createBindGroup({
        layout,
        entries: [
          { binding: 0, resource: t[i % 2]!.createView() },
          { binding: 1, resource: t[1 - (i % 2)]!.createView() },
        ],
      }),
    );
    const all: number[] = [];
    for (let k = 0; k < 10; k++) {
      const t = performance.now();
      const enc = device.createCommandEncoder();
      for (let r = 0; r < 10; r++)
        for (const [i, [p]] of passes.entries()) {
          const pass = enc.beginComputePass();
          pass.setPipeline(p);
          pass.setBindGroup(0, groups[i]);
          pass.dispatchWorkgroups(side / 8, side / 8);
          pass.end();
        }
      device.queue.submit([enc.finish()]);
      await device.queue.onSubmittedWorkDone();
      all.push((performance.now() - t) / 10);
    }
    rows.push(JSON.stringify({ part: 'maps', side, name, passes: passes.length, ms: +median(all).toFixed(3) }));
  };
  const box = (r: number) =>
    Array.from({ length: 6 }, (_, i): [GPUComputePipeline, GPUTexture[], GPUBindGroupLayout] => [
      pipe(BOX, layout1, { K: r, X: i % 2, Y: 1 - (i % 2) }),
      one,
      layout1,
    ]);
  const jumps = Array.from({ length: Math.log2(side) }, (_, i) => side >> (i + 1));
  await time(
    'jump flooding',
    jumps.map((k) => [pipe(FLOOD, layout2, { K: k }), two, layout2]),
  );
  await time('box means, half width 20 (of 1,024)', box((20 * side) / 1024));
  await time('box means, half width 40 (of 1,024)', box((40 * side) / 1024));
  await time(
    'distance along open cells, 16 passes',
    Array.from({ length: 16 }, () => [pipe(ALONG, layout1, {}), one, layout1]),
  );
  device.destroy();
  if (errors.length > 0) throw new Error(errors[0]);
}

it('measures the time', async () => {
  if (JOB.length > 0) for (let k = 0; k < 3; k++) for (const on of [false, true]) await step(on);
  for (const side of [1024, 512, 256]) await sketch(side);
  await save(`${env.VITE_OUT ?? 'research/worlds/out/joined'}/time.jsonl`, rows.join('\n') + '\n', false);
}, 3_600_000);
