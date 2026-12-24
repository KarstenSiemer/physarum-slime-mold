import { expect, it } from 'vitest';
import { at } from '../engine/at';
import { initGpu } from '../engine/gpu';
import { choose, dot, pcg3, unpackDirection, wrap, type Vec3 } from './agent-reference';
import { Nebula } from './nebula';
import agentsWgsl from './shaders/agents.wgsl?raw';
import commonWgsl from './shaders/common.wgsl?raw';
import { DEFAULTS, TINY } from './sizes';

const N = 32;
const AGENTS = 20_000;
const STEP = 4321;

/** The bits of a half float, for numbers from 2^-14 to 65504. */
function half(v: number): number {
  const e = Math.floor(Math.log2(v));
  return ((e + 15) << 10) + Math.round((v / 2 ** e - 1) * 1024);
}

/** Scent of a cell: a wave along each axis that fits the box, with a factor of about 7 from low to high. */
const cell = (x: number, y: number, z: number) =>
  Math.exp(
    0.4 * Math.sin((2 * Math.PI * 2 * x) / N) +
      0.4 * Math.sin((2 * Math.PI * y) / N) +
      0.3 * Math.sin((2 * Math.PI * z) / N),
  );

/** The scent between the cells, as the sampler reads it. */
function scent(place: Vec3): number {
  const p = wrap(place, N).map((v) => v - 0.5) as unknown as Vec3;
  const base = p.map(Math.floor) as unknown as Vec3;
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const o = [k & 1, (k >> 1) & 1, k >> 2];
    const w = o.reduce((s, v, c) => s * (v ? at(p, c) - at(base, c) : 1 - at(p, c) + at(base, c)), 1);
    const [x, y, z] = o.map((v, c) => (at(base, c) + v + N) % N) as [number, number, number];
    sum += w * cell(x, y, z);
  }
  return sum;
}

it('agents turn as often as the rule of the reference says', async () => {
  const { device } = await initGpu();
  const module = device.createShaderModule({ code: commonWgsl + agentsWgsl });
  const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'fly' } });

  const settings = { sense: 9, cone: 0.7, exponent: DEFAULTS.exponent };
  const frame = new ArrayBuffer(208);
  const f = new Float32Array(frame);
  f[33] = N;
  f[34] = AGENTS;
  new Uint32Array(frame)[35] = STEP;
  f.set([settings.sense, 0.35, settings.cone, settings.exponent], 37);

  const start = new ArrayBuffer(AGENTS * 16);
  const [places, words] = [new Float32Array(start), new Uint32Array(start)];
  for (let i = 0; i < AGENTS; i++) {
    const r = pcg3(i, 77, 1).map((v) => (v / 2 ** 32) * N);
    places.set(r, i * 4);
    words[i * 4 + 3] = pcg3(i, 78, 1)[0];
  }
  const texels = new Uint16Array(N ** 3 * 4);
  for (let i = 0; i < N ** 3; i++) texels[i * 4] = half(cell(i % N, Math.floor(i / N) % N, Math.floor(i / N ** 2)));

  const { UNIFORM, STORAGE, COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage;
  const uniforms = device.createBuffer({ size: 208, usage: UNIFORM | COPY_DST });
  const agents = device.createBuffer({ size: AGENTS * 16, usage: STORAGE | COPY_DST | COPY_SRC });
  const marks = device.createBuffer({ size: N ** 3 * 4, usage: STORAGE });
  const read = device.createBuffer({ size: AGENTS * 16, usage: COPY_DST | MAP_READ });
  const volume = device.createTexture({
    size: [N, N, N],
    dimension: '3d',
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeBuffer(uniforms, 0, frame);
  device.queue.writeBuffer(agents, 0, start);
  device.queue.writeTexture({ texture: volume }, texels, { bytesPerRow: N * 8, rowsPerImage: N }, [N, N, N]);
  const repeat = 'repeat' as const;
  const sampler = device.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    addressModeU: repeat,
    addressModeV: repeat,
    addressModeW: repeat,
  });
  const resources = [{ buffer: uniforms }, { buffer: agents }, { buffer: marks }, volume.createView(), sampler];
  const enc = device.createCommandEncoder();
  const pass = enc.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(
    0,
    device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: resources.map((resource, binding) => ({ binding, resource })),
    }),
  );
  pass.dispatchWorkgroups(Math.ceil(AGENTS / 64));
  pass.end();
  enc.copyBufferToBuffer(agents, 0, read, 0, AGENTS * 16);
  device.queue.submit([enc.finish()]);
  await read.mapAsync(GPUMapMode.READ);
  const after = Array.from(new Uint32Array(read.getMappedRange()));
  const [from, headings] = [Array.from(places), Array.from(words)];
  device.destroy();

  let [count, turned, wanted, loose, other] = [0, 0, 0, 0, 0];
  for (let i = 0; i < AGENTS; i++) {
    const o = i * 4;
    const p: Vec3 = [at(from, o), at(from, o + 1), at(from, o + 2)];
    const h = unpackDirection(at(headings, o + 3));
    const choice = choose(i, AGENTS, STEP, p, h, settings, scent);
    // A turn by less than half a degree cannot be told from the rounding of a heading.
    if (choice.begins || choice.angle < 0.02) continue;
    const turns = dot(h, unpackDirection(at(after, o + 3))) < Math.cos(choice.angle / 4);
    count++;
    turned += Number(turns);
    wanted += choice.chance;
    loose += Number(turns !== choose(i, AGENTS, STEP, p, h, { ...settings, exponent: 1 }, scent).turns);
    other += Number(turns !== choice.turns);
  }
  expect(count).toBeGreaterThan(0.9 * AGENTS);
  // Each agent decides as the reference does. The sampler rounds, so a few near the border may differ.
  expect(other / count).toBeLessThan(0.005);
  // The count fits the sum of the chances within four standard deviations (at most half a root of the count).
  expect(Math.abs(turned - wanted)).toBeLessThan(2 * Math.sqrt(count));
  // The field tells the rule from a wrong one: with s = 1 many agents would decide otherwise.
  expect(loose / count).toBeGreaterThan(0.05);
});

it('draws a tiny nebula without an error and frees all it made', async () => {
  const { device } = await initGpu();
  const errors: string[] = [];
  device.addEventListener('uncapturederror', (e) => errors.push(e.error.message));
  const live = new Set<GPUBuffer | GPUTexture>();
  const watch = <T extends GPUBuffer | GPUTexture>(r: T): T => {
    live.add(r);
    const destroy = r.destroy.bind(r);
    r.destroy = () => {
      live.delete(r);
      destroy();
    };
    return r;
  };
  const [buffer, texture] = [device.createBuffer.bind(device), device.createTexture.bind(device)];
  device.createBuffer = (d) => watch(buffer(d));
  device.createTexture = (d) => watch(texture(d));

  const nebula = await Nebula.create(device, 'rgba8unorm', 5, { ...TINY.settings, agents: 5000 });
  const [w, h] = [96, 64];
  nebula.resize(w, h);
  const target = texture({
    size: [w, h],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });
  await nebula.finish(20, () => false);
  for (let i = 0; i < 4; i++) nebula.frame(1 / 30, target.createView());
  const { time } = nebula;
  nebula.frame(1 / 30, target.createView(), true);
  expect(nebula.time).toBe(time); // paused
  const row = 512;
  const out = buffer({ size: row * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const enc = device.createCommandEncoder();
  enc.copyTextureToBuffer({ texture: target }, { buffer: out, bytesPerRow: row }, [w, h]);
  device.queue.submit([enc.finish()]);
  await out.mapAsync(GPUMapMode.READ);
  const pixels = Array.from(new Uint8Array(out.getMappedRange()));
  let [lit, dark] = [0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = y * row + x * 4;
      const most = Math.max(at(pixels, o), at(pixels, o + 1), at(pixels, o + 2));
      if (most > 40) lit++;
      if (most < 12) dark++;
    }
  // Light on a black sky.
  expect(lit).toBeGreaterThan(50);
  expect(dark).toBeGreaterThan(50);
  nebula.seed(6);
  nebula.resize(48, 32);
  expect(live.size).toBeGreaterThan(10);
  nebula.destroy();
  expect([...live].map((r) => r.label)).toEqual([]);
  expect(errors).toEqual([]);
  device.destroy();
});
