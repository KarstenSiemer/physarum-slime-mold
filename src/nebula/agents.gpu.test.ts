import { expect, it } from 'vitest';
import { at } from '../engine/at';
import { initGpu } from '../engine/gpu';
import { choose, dot, GRAIN, pcg3, unpackDirection, wrap, type Vec3 } from './agent-reference';
import { Nebula } from './nebula';
import agentsWgsl from './shaders/agents.wgsl?raw';
import commonWgsl from './shaders/common.wgsl?raw';
import { DEFAULTS, TINY } from './sizes';
import { RECORD } from './web';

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

/** Agents in a cell: from empty to a crowd. */
const crowd = (x: number, y: number, z: number) => 200 * cell(y, z, x);

/** A field between the cells, as the sampler reads it. */
function between(field: typeof cell, place: Vec3): number {
  const p = wrap(place, N).map((v) => v - 0.5) as unknown as Vec3;
  const base = p.map(Math.floor) as unknown as Vec3;
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const o = [k & 1, (k >> 1) & 1, k >> 2];
    const w = o.reduce((s, v, c) => s * (v ? at(p, c) - at(base, c) : 1 - at(p, c) + at(base, c)), 1);
    const [x, y, z] = o.map((v, c) => (at(base, c) + v + N) % N) as [number, number, number];
    sum += w * field(x, y, z);
  }
  return sum;
}

const scent = (p: Vec3) => between(cell, p);
const density = (p: Vec3) => between(crowd, p);

it('agents step as the reference says: they turn, move, wrap and leave a crowd', async () => {
  const { device } = await initGpu();
  const module = device.createShaderModule({ code: commonWgsl + agentsWgsl });
  const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'fly' } });

  const settings = { sense: 9, stride: 0.35, cone: 0.7, exponent: DEFAULTS.exponent, n: N };
  const frame = new ArrayBuffer(224);
  const f = new Float32Array(frame);
  f[33] = N;
  f[34] = AGENTS;
  new Uint32Array(frame)[35] = STEP;
  f.set([settings.sense, settings.stride, settings.cone, settings.exponent], 37);

  const start = new ArrayBuffer(AGENTS * 16);
  const [places, words] = [new Float32Array(start), new Uint32Array(start)];
  for (let i = 0; i < AGENTS; i++) {
    const r = pcg3(i, 77, 1).map((v) => (v / 2 ** 32) * N);
    places.set(r, i * 4);
    words[i * 4 + 3] = pcg3(i, 78, 1)[0];
  }
  const texels = new Uint16Array(N ** 3 * 4);
  for (let i = 0; i < N ** 3; i++) {
    const c = [i % N, Math.floor(i / N) % N, Math.floor(i / N ** 2)] as const;
    texels.set([half(cell(...c)), half(crowd(...c))], i * 4);
  }

  const { UNIFORM, STORAGE, COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage;
  const uniforms = device.createBuffer({ size: 224, usage: UNIFORM | COPY_DST });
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
  const [after, moved] = [read.getMappedRange()]
    .flatMap((m) => [new Uint32Array(m), new Float32Array(m)])
    .map((v) => Array.from(v)) as [number[], number[]];
  const [from, headings] = [Array.from(places), Array.from(words)];
  device.destroy();

  let [count, turned, wanted, loose, other, elsewhere, crowded, wrapped, inside] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < AGENTS; i++) {
    const o = i * 4;
    const p: Vec3 = [at(from, o), at(from, o + 1), at(from, o + 2)];
    const h = unpackDirection(at(headings, o + 3));
    const choice = choose(i, AGENTS, STEP, p, h, settings, scent, density);
    inside += Number([0, 1, 2].every((c) => at(moved, o + c) >= 0 && at(moved, o + c) <= N));
    // Across a face of the box, 0 and N are the same place.
    const off = choice.place.map((v, c) => Math.abs(((v - at(moved, o + c) + 1.5 * N) % N) - 0.5 * N));
    elsewhere += Number(Math.max(...off) > 0.01);
    crowded += Number(choice.crowded);
    wrapped += Number(!choice.begins && choice.place.some((v, c) => Math.abs(v - at(p, c)) > N / 2));
    // A turn by less than half a degree cannot be told from the rounding of a heading.
    if (choice.begins || choice.angle < 0.02) continue;
    const heading = unpackDirection(at(after, o + 3));
    const turns = dot(h, heading) < Math.cos(choice.angle / 4);
    count++;
    turned += Number(turns);
    wanted += choice.chance;
    loose += Number(turns !== choose(i, AGENTS, STEP, p, h, { ...settings, exponent: 1 }, scent).turns);
    other += Number(turns !== choice.turns || dot(heading, choice.heading) < Math.cos(0.005));
  }
  expect(count).toBeGreaterThan(0.9 * AGENTS);
  // The field and the start cover both rules: some agents leave a crowd, some cross a face of the box.
  expect(crowded).toBeGreaterThan(100);
  expect(wrapped).toBeGreaterThan(100);
  expect(inside).toBe(AGENTS);
  expect(elsewhere / AGENTS).toBeLessThan(0.005);
  // Each agent decides and turns as the reference does. The sampler rounds, so a few near the border may differ.
  expect(other / count).toBeLessThan(0.005);
  // The count fits the sum of the chances within four standard deviations (at most half a root of the count).
  expect(Math.abs(turned - wanted)).toBeLessThan(2 * Math.sqrt(count));
  // The field tells the rule from a wrong one: with s = 1 many agents would decide otherwise.
  expect(loose / count).toBeGreaterThan(0.05);
});

/** What the tests read of the parts that a nebula keeps to itself. */
interface Inside {
  agents: GPUBuffer;
  volume: [GPUTexture, GPUTexture];
  region: [GPUTexture, GPUTexture];
  side: number;
  sort: (enc: GPUCommandEncoder) => void;
  scatter: (enc: GPUCommandEncoder) => void;
  writeFrame: () => void;
}

/** A device whose buffers and textures can be read, with the live ones of them. */
async function readable() {
  const { device } = await initGpu();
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
  device.createBuffer = (d) => watch(buffer({ ...d, usage: d.usage | GPUBufferUsage.COPY_SRC }));
  device.createTexture = (d) => watch(texture({ ...d, usage: d.usage | GPUTextureUsage.COPY_SRC }));
  const { COPY_DST, MAP_READ } = GPUBufferUsage;
  /** The bytes that `copy` writes into a buffer of this size. */
  const read = async (size: number, copy: (enc: GPUCommandEncoder, to: GPUBuffer) => void) => {
    const to = buffer({ size, usage: COPY_DST | MAP_READ });
    const enc = device.createCommandEncoder();
    copy(enc, to);
    device.queue.submit([enc.finish()]);
    await to.mapAsync(GPUMapMode.READ);
    return to.getMappedRange();
  };
  const readAgents = (n: Inside) =>
    read(n.agents.size, (enc, to) => {
      enc.copyBufferToBuffer(n.agents, 0, to, 0, n.agents.size);
    });
  return { device, live, texture, read, readAgents };
}

it('the sort keeps every agent and leaves the single points in their place', async () => {
  const { device, readAgents } = await readable();
  const count = 5000;
  const nebula = await Nebula.create(device, 'rgba8unorm', 5, { ...TINY.settings, agents: count });
  nebula.resize(16, 16);
  const inside = nebula as unknown as Inside;
  const run = (job: (enc: GPUCommandEncoder) => void) => {
    const enc = device.createCommandEncoder();
    job(enc);
    device.queue.submit([enc.finish()]);
  };
  const list = async () => {
    const f = new Float32Array(await readAgents(inside));
    return Array.from({ length: count }, (_, i) => Array.from(f.slice(i * 4, i * 4 + 3)));
  };
  inside.writeFrame();
  run((enc) => {
    inside.scatter(enc);
  });
  const before = await list();
  run((enc) => {
    inside.sort(enc);
  });
  const after = await list();
  const single = Math.floor(count / GRAIN);
  expect(after.slice(0, single)).toEqual(before.slice(0, single));
  const names = (l: number[][]) => l.map(String).sort();
  expect(names(after)).toEqual(names(before));
  // In the order of the blocks of 8 cells.
  const block = (p: number[]) =>
    [2, 1, 0].reduce((s, c) => s * (TINY.settings.cells / 8) + Math.floor(at(p, c) / 8), 0);
  const blocks = after.slice(single).map(block);
  expect(blocks).toEqual([...blocks].sort((a, b) => a - b));
  nebula.destroy();
  device.destroy();
});

it('agents gather at the points of the web, and their density has the mean 1', async () => {
  const { device, read, readAgents } = await readable();
  const { cells } = TINY.settings;
  const nebula = await Nebula.create(device, 'rgba8unorm', 5, TINY.settings);
  nebula.resize(16, 16);
  await nebula.finish(300, () => false);
  const inside = nebula as unknown as Inside;

  // The cells within 3 cells of a point, and the share of the agents there.
  const near = new Uint8Array(cells ** 3);
  const sources = Array.from(nebula.web.sources);
  for (let i = 0; i < nebula.web.sourceCount; i++) {
    const [x, y, z] = sources.slice(i * RECORD, i * RECORD + 3).map(Math.floor) as [number, number, number];
    for (let d = 0; d < 7 ** 3; d++) {
      const [a, b, c] = [x + (d % 7) - 3, y + (Math.floor(d / 7) % 7) - 3, z + Math.floor(d / 49) - 3];
      if (Math.min(a, b, c) >= 0 && Math.max(a, b, c) < cells) near[(c * cells + b) * cells + a] = 1;
    }
  }
  const agents = new Float32Array(await readAgents(inside));
  let there = 0;
  for (let i = 0; i < agents.length; i += 4) {
    const [x, y, z] = Array.from(agents.slice(i, i + 3)).map(Math.floor) as [number, number, number];
    there += near[(z * cells + y) * cells + x] ?? 0;
  }
  const chance = near.reduce((s, v) => s + v, 0) / near.length;
  expect(there / TINY.settings.agents).toBeGreaterThan(2 * chance);

  // The density of the volume that the agents and the picture read now.
  const row = Math.ceil((cells * 8) / 256) * 256;
  const texels = new Uint16Array(
    await read(row * cells ** 2, (enc, to) => {
      enc.copyTextureToBuffer(
        { texture: at(inside.volume, inside.side) },
        { buffer: to, bytesPerRow: row, rowsPerImage: cells },
        [cells, cells, cells],
      );
    }),
  );
  const number = (h: number) => (h < 1024 ? h / 2 ** 24 : (1 + (h & 1023) / 1024) * 2 ** ((h >> 10) - 15));
  let sum = 0;
  for (let i = 1; i < texels.length; i += 4) sum += number(texels[i] ?? 0);
  expect(sum / cells ** 3).toBeGreaterThan(0.85);
  expect(sum / cells ** 3).toBeLessThan(1.15);
  nebula.destroy();
  device.destroy();
});

it('the brightest stars light the gas near them, from their birth on', async () => {
  const { device, read } = await readable();
  const n = TINY.settings.cells;
  const nebula = await Nebula.create(device, 'rgba8unorm', 5, TINY.settings);
  nebula.resize(16, 16);
  const inside = nebula as unknown as Inside;
  const size = n / 4;
  /** The light of the stars in the cell of the coarse volume around each knot, from the brightest on. */
  const lamps = async () => {
    const texels = new Uint16Array(
      await read(256 * size ** 2, (enc, to) => {
        enc.copyTextureToBuffer(
          { texture: at(inside.region, inside.side) },
          { buffer: to, bytesPerRow: 256, rowsPerImage: size },
          [size, size, size],
        );
      }),
    );
    const number = (h: number) => (h < 1024 ? h / 2 ** 24 : (1 + (h & 1023) / 1024) * 2 ** ((h >> 10) - 15));
    const all = Array.from({ length: size ** 3 }, (_, i) =>
      number(texels[(Math.floor(i / size) * 256) / 2 + (i % size) * 4 + 3] ?? 0),
    );
    const near = nebula.web.knots
      .toSorted((a, b) => b.mass - a.mass)
      .map(({ p }) => {
        const [x, y, z] = p.map((v) => Math.floor(v / 4)) as [number, number, number];
        return at(all, (z * size + y) * size + x);
      });
    return { near, mean: all.reduce((a, b) => a + b, 0) / all.length };
  };
  await nebula.finish(2, () => false);
  const early = await lamps();
  await nebula.finish(240, () => false);
  const late = await lamps();
  expect(at(late.near, 0)).toBeGreaterThan(3 * late.mean);
  expect(at(late.near, 0)).toBeGreaterThan(0.3);
  expect(at(early.near, 0)).toBeLessThan(0.8 * at(late.near, 0));
  nebula.destroy();
  device.destroy();
});

it('draws threads, clouds, dust and stars without an error, and frees all it made', async () => {
  const { device, live, texture, read } = await readable();
  const errors: string[] = [];
  device.addEventListener('uncapturederror', (e) => errors.push(e.error.message));
  // Without the last picture and the glow, a picture holds only the parts that the test turns on.
  const settings = { ...TINY.settings, keep: 0, bloom: 0 };
  const nebula = await Nebula.create(device, 'rgba8unorm', 5, settings);
  const [w, h] = [96, 64];
  nebula.resize(w, h);
  const target = texture({
    size: [w, h],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });
  await nebula.finish(240, () => false);
  for (let i = 0; i < 4; i++) nebula.frame(1 / 30, target.createView());
  const { time } = nebula;

  /** The mean of the brightest channel, 0 to 255, with only these parts of the picture. */
  const light = async (parts: Partial<typeof settings>) => {
    Object.assign(settings, { exposure: 0, gas: 0, dust: 0, ...parts });
    nebula.frame(1 / 30, target.createView(), true);
    const row = 512;
    const bytes = new Uint8Array(
      await read(row * h, (enc, to) => {
        enc.copyTextureToBuffer({ texture: target }, { buffer: to, bytesPerRow: row }, [w, h]);
      }),
    );
    let [sum, dark] = [0, 0];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const o = y * row + x * 4;
        const most = Math.max(...bytes.slice(o, o + 3));
        sum += most;
        dark += Number(most < 12);
      }
    return { mean: sum / (w * h), dark };
  };
  const { exposure, gas } = TINY.settings;
  // Behind a finished web the dust is faint: more of it here.
  const stars = await light({});
  const { web } = nebula;
  nebula.web = { ...web, stars: web.stars.slice(0, web.knots.length * RECORD) };
  const knots = await light({});
  nebula.web = web;
  expect(knots.mean).toBeGreaterThan(2.5); // about 4.7, and 1 without the knots
  expect(stars.mean).toBeGreaterThan(knots.mean + 1); // the far stars
  expect(stars.dark).toBeGreaterThan(50); // a black sky
  for (const part of [{ exposure }, { gas }, { dust: 30 }])
    expect((await light(part)).mean, Object.keys(part)[0]).toBeGreaterThan(stars.mean + 1);
  expect(nebula.time).toBe(time); // paused

  nebula.seed(6);
  nebula.resize(48, 32);
  expect(live.size).toBeGreaterThan(10);
  nebula.destroy();
  expect([...live].map((r) => r.label)).toEqual([]);
  expect(errors).toEqual([]);
  device.destroy();
});
