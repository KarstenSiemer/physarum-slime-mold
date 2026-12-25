import { describe, expect, it } from 'vitest';
import { at } from '../../engine/at';
import { initGpu } from '../../engine/gpu';
import { pcg3, type Vec3 } from '../agent-reference';
import { RULES } from './plans';
import { dot, lay, move, packHeading, sphere, unpackHeading } from './reference';
import { flightCode } from './rim';
import agentsWgsl from './shaders/agents.wgsl?raw';
import commonWgsl from './shaders/common.wgsl?raw';
import layWgsl from './shaders/lay.wgsl?raw';
import wideWgsl from './shaders/wide.wgsl?raw';
import { half, number } from './test-device';

const N = 32;
const AGENTS = 20_000;
const STEP = 4321;
const STEP_BYTES = 176;
/** The slow stream of the test: two waves in the box, and some time. */
const WAVE = (2 * Math.PI * 2) / N;
const PHASE: Vec3 = [1.5, 4, 2.5];
const { UNIFORM, STORAGE, COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage;

/** Tubes along two axes: from empty cells to thick trail, and a crowd in the middle of a tube. */
const tubes = (x: number, y: number, z: number) => {
  const a = 60 * Math.exp(-((x - 9.5) ** 2 + (y - 12.5) ** 2) / 14);
  const b = 34 * Math.exp(-((y - 22.5) ** 2 + (z - 20.5) ** 2) / 10);
  const noise = 0.5 + (pcg3(x, y, z)[0] % 1024) / 1024;
  const v = (a + b) * noise;
  return v < 0.01 ? 0 : v;
};
const field = Float64Array.from({ length: N ** 3 }, (_, i) =>
  number(half(tubes(i % N, Math.floor(i / N) % N, Math.floor(i / N ** 2)))),
);
const cell = (x: number, y: number, z: number) => at(field as unknown as number[], (z * N + y) * N + x);

/** The uniforms of a step, as RimNebula.writeStep() lays them out. */
function uniforms(agents: number, above: number, chance: number): ArrayBuffer {
  const data = new ArrayBuffer(STEP_BYTES);
  const f = new Float32Array(data);
  const turn = (degrees: number) => [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const r = RULES;
  new Uint32Array(data).set([N, agents, STEP, 5]);
  f.set([r.sensor, r.sensorAdd, r.step, r.stepAdd, r.thick, r.look, r.stepNoise, r.randomTurn], 4);
  f.set([...turn(r.sensorAngle), ...turn(r.turnAngle)], 12);
  f.set([r.deposit, 1 - r.decay, r.crowd, 0.25, above, chance, r.flight, 0.5, 3], 16);
  f.set([r.drift, ...PHASE, WAVE], 35);
  return data;
}

/** A device with one compute pass, its inputs, and a way to read what it wrote. */
async function setup() {
  const { device } = await initGpu();
  const errors: string[] = [];
  device.addEventListener('uncapturederror', (e) => errors.push(e.error.message));
  const buffer = (size: number, usage: number, data?: ArrayBuffer | Uint32Array<ArrayBuffer>) => {
    const b = device.createBuffer({ size, usage: usage | COPY_DST | COPY_SRC });
    if (data) device.queue.writeBuffer(b, 0, data);
    return b;
  };
  const volume = (texels: (i: number) => number[], n = N) => {
    const values = new Uint16Array(n ** 3 * 4);
    for (let i = 0; i < n ** 3; i++) values.set(texels(i).map(half), i * 4);
    const t = device.createTexture({
      size: [n, n, n],
      dimension: '3d',
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture({ texture: t }, values, { bytesPerRow: n * 8, rowsPerImage: n }, [n, n, n]);
    return t;
  };
  const run = async (
    code: string,
    entryPoint: string,
    resources: GPUBindingResource[],
    size: [number, number, number],
    shared = commonWgsl,
  ) => {
    const module = device.createShaderModule({ code: shared + code });
    const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } });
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
    pass.dispatchWorkgroups(...size);
    pass.end();
    device.queue.submit([enc.finish()]);
  };
  const read = async (size: number, copy: (enc: GPUCommandEncoder, to: GPUBuffer) => void) => {
    const to = device.createBuffer({ size, usage: COPY_DST | MAP_READ });
    const enc = device.createCommandEncoder();
    copy(enc, to);
    device.queue.submit([enc.finish()]);
    await to.mapAsync(GPUMapMode.READ);
    // A copy: the end of the device takes the mapped bytes away.
    return to.getMappedRange().slice(0);
  };
  const sampler = device.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    addressModeU: 'repeat',
    addressModeV: 'repeat',
    addressModeW: 'repeat',
  });
  const readBuffer = (b: GPUBuffer) =>
    read(b.size, (enc, to) => {
      enc.copyBufferToBuffer(b, 0, to, 0, b.size);
    });
  return { device, errors, buffer, volume, sampler, run, read, readBuffer };
}

// The name of the backend puts these tests into a part of CI (ADR 0061).
describe('the passes of the growing net on webgpu', () => {
  it('a heading keeps its direction and its steps of flight in one word', () => {
    for (let i = 0; i < 500; i++) {
      const [a, b, c] = pcg3(i, 5, 6);
      const d = sphere(a / 2 ** 32, b / 2 ** 32);
      const back = unpackHeading(packHeading(d, c % 64));
      expect(dot(d, back.heading)).toBeGreaterThan(Math.cos(0.0006));
      expect(back.flight).toBe(c % 64);
    }
  });

  it('agents step as the reference says: they look, turn, fly out, move, wrap and are counted', async () => {
    const { device, errors, buffer, volume, run, readBuffer } = await setup();
    const [above, chance] = [15, 0.3];
    const start = new ArrayBuffer(AGENTS * 16);
    const [places, words] = [new Float32Array(start), new Uint32Array(start)];
    for (let i = 0; i < AGENTS; i++) {
      // Most agents in and around the tubes, some anywhere; every eighth flies.
      const u = pcg3(i, 77, 1).map((v) => v / 2 ** 32) as unknown as Vec3;
      const p = i % 3 === 0 ? [u[0] * N, u[1] * N, u[2] * N] : [4 + u[0] * 11, 7 + u[1] * 11, u[2] * N];
      places.set(p, i * 4);
      const [a, b, c] = pcg3(i, 78, 1).map((v) => v / 2 ** 32) as unknown as Vec3;
      words[i * 4 + 3] = packHeading(sphere(a, b), i % 8 === 0 ? 1 + Math.floor(c * 63) : 0);
    }
    const agents = buffer(AGENTS * 16, STORAGE, start);
    const marks = buffer(N ** 3 * 2, STORAGE);
    const step = buffer(STEP_BYTES, UNIFORM, uniforms(AGENTS, above, chance));
    const trail = volume((i) => [at(field as unknown as number[], i), 0, 0, 0]);
    await run(
      agentsWgsl,
      'go',
      [{ buffer: step }, { buffer: agents }, { buffer: marks }, trail.createView()],
      [Math.ceil(AGENTS / 256), 1, 1],
    );
    const after = await readBuffer(agents);
    const [moved, headings] = [Array.from(new Float32Array(after)), Array.from(new Uint32Array(after))];
    const counts = new Uint16Array(await readBuffer(marks));
    device.destroy();
    expect(errors).toEqual([]);

    const [from, bits] = [Array.from(places), Array.from(words)];
    const rules = { ...RULES, n: N, above, chance, wave: WAVE, phase: PHASE };
    const wanted = new Uint16Array(N ** 3);
    let [other, flies, leaves, turns, lost, crossed, long] = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < AGENTS; i++) {
      const o = i * 4;
      const p: Vec3 = [at(from, o), at(from, o + 1), at(from, o + 2)];
      const m = move(p, [at(bits, o), at(bits, o + 1), at(bits, o + 2)], at(bits, o + 3), STEP, rules, cell);
      const now = unpackHeading(at(headings, o + 3));
      const off = m.place.map((v, c) => Math.abs(((v - at(moved, o + c) + 1.5 * N) % N) - 0.5 * N));
      const same = Math.max(...off) < 0.01 && dot(m.heading, now.heading) > Math.cos(0.003) && now.flight === m.left;
      other += Number(!same);
      flies += Number(m.flies);
      leaves += Number(m.leaves);
      turns += Number(m.turns);
      lost += Number(m.lost);
      long += Number(m.far > 20);
      crossed += Number(m.place.some((v, c) => Math.abs(v - at(p, c)) > N / 2));
      const [x, y, z] = [0, 1, 2].map((c) => Math.floor(at(moved, o + c))) as [number, number, number];
      const k = (z * N + y) * N + x;
      wanted[k] = (wanted[k] ?? 0) + 1;
    }
    // Every rule had its turn in this field.
    for (const n of [flies, leaves, turns, lost, crossed, long]) expect(n).toBeGreaterThan(200);
    // Places are rounded, so a read at the border of two cells may differ now and then.
    expect(other / AGENTS).toBeLessThan(0.005);
    expect(counts).toEqual(wanted);
  });

  it('the trail is laid, spreads and fades as the reference says, and the coarse blocks sum it up', async () => {
    const { device, errors, buffer, volume, run, read } = await setup();
    const count = (i: number) => {
      const [a, b] = pcg3(i, 3, 9);
      return a % 11 === 0 ? b % (a % 7 === 0 ? 300 : 6) : 0;
    };
    const counts = Uint16Array.from({ length: N ** 3 }, (_, i) => count(i));
    const marks = buffer(N ** 3 * 2, STORAGE, new Uint32Array(counts.buffer));
    const step = buffer(STEP_BYTES, UNIFORM, uniforms(AGENTS, 15, 0.01));
    const shown = (i: number) => number(half((i % 37) / 4));
    const slow = (i: number) => number(half((i % 13) / 2));
    const old = volume((i) => [at(field as unknown as number[], i), shown(i), 1, slow(i)]);
    const result = (size: number) =>
      device.createTexture({
        size: [size, size, size],
        dimension: '3d',
        format: 'rgba16float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
      });
    const [next, blocks] = [result(N), result(N / 4)];
    await run(
      layWgsl,
      'main',
      [{ buffer: step }, { buffer: marks }, old.createView(), next.createView(), blocks.createView()],
      [N / 8, N / 8, N / 4],
    );
    const texels = async (texture: GPUTexture, size: number) =>
      Array.from(
        new Uint16Array(
          await read(256 * size * size, (enc, to) => {
            enc.copyTextureToBuffer({ texture }, { buffer: to, bytesPerRow: 256, rowsPerImage: size }, [
              size,
              size,
              size,
            ]);
          }),
        ),
        number,
      );
    const [fine, coarse] = [await texels(next, N), await texels(blocks, N / 4)];
    device.destroy();
    expect(errors).toEqual([]);

    const wanted = lay(field, counts, N, RULES);
    const [means, tops] = [new Float64Array((N / 4) ** 3), new Float64Array((N / 4) ** 3)];
    let [trail, show, before, mean] = [0, 0, 0, 0];
    /** The largest error against the size of the number; a half float has steps of about 0.001 of it. */
    const off = (a: number, b: number) => Math.abs(a - b) / (0.01 + Math.abs(b));
    for (let i = 0; i < N ** 3; i++) {
      const t = at(wanted as unknown as number[], i);
      const s = (shown(i) + t) / 2;
      trail = Math.max(trail, off(at(fine, 4 * i), t));
      show = Math.max(show, off(at(fine, 4 * i + 1), s));
      before = Math.max(before, off(at(fine, 4 * i + 2), shown(i)));
      mean = Math.max(mean, off(at(fine, 4 * i + 3), slow(i) + 0.25 * (t - slow(i))));
      const [x, y, z] = [i % N, Math.floor(i / N) % N, Math.floor(i / N ** 2)].map((v) => v >> 2) as [
        number,
        number,
        number,
      ];
      const b = (z * (N / 4) + y) * (N / 4) + x;
      means[b] = (means[b] ?? 0) + s / 64;
      tops[b] = Math.max(tops[b] ?? 0, s, shown(i));
    }
    expect(Math.max(trail, show, before, mean)).toBeLessThan(0.003);
    // The rows of the coarse texture are 256 bytes long too.
    const row = 128;
    for (let b = 0; b < (N / 4) ** 3; b++) {
      const [x, rest] = [b % (N / 4), Math.floor(b / (N / 4))];
      expect(at(coarse, rest * row + x * 4)).toBeCloseTo(means[b] ?? 0, 1);
      expect(off(at(coarse, rest * row + x * 4 + 1), tops[b] ?? 0)).toBeLessThan(0.003);
    }
  });

  it('a colony begins as an even ball in the middle, at other places for another seed', async () => {
    const { device, errors, buffer, run, readBuffer } = await setup();
    const ball = async (seed: number) => {
      const data = uniforms(AGENTS, 15, 0.01);
      new Uint32Array(data)[3] = seed;
      new Float32Array(data)[24] = 6;
      const agents = buffer(AGENTS * 16, STORAGE);
      const step = buffer(STEP_BYTES, UNIFORM, data);
      await run(agentsWgsl, 'begin', [{ buffer: step }, { buffer: agents }], [Math.ceil(AGENTS / 256), 1, 1]);
      return Array.from(new Float32Array(await readBuffer(agents)));
    };
    const [one, other] = [await ball(5), await ball(6)];
    device.destroy();
    expect(errors).toEqual([]);
    const sums = [0, 0, 0, 0];
    let most = 0;
    let same = 0;
    for (let i = 0; i < AGENTS; i++) {
      const p = [0, 1, 2].map((c) => at(one, i * 4 + c) - N / 2);
      const r = Math.hypot(...p);
      most = Math.max(most, r);
      [...p, r].forEach((v, c) => (sums[c] = (sums[c] ?? 0) + v / AGENTS));
      same += Number(at(one, i * 4) === at(other, i * 4));
    }
    expect(most).toBeLessThan(6.001);
    // The mean way to the middle of an even ball is three quarters of its radius.
    expect(sums[3]).toBeCloseTo(4.5, 1);
    for (const v of sums.slice(0, 3)) expect(Math.abs(v)).toBeLessThan(0.1);
    expect(same).toBeLessThan(AGENTS / 100);
  });

  it('the wide density spreads each block evenly, and the empty blocks say how far a ray may go', async () => {
    const { device, errors, volume, sampler, run, read } = await setup();
    const n = N / 4;
    const middle = (3 * n + 3) * n + 3;
    // The mean and the most of a block; before, a density of 7 everywhere.
    const blocks = volume((i) => (i === middle ? [64, 9, 0, 0] : [0, i === middle + 3 ? 0.1 : 0, 0, 0]), n);
    const old = volume(() => [7, 0, 0, 0], n);
    const next = device.createTexture({
      size: [n, n, n],
      dimension: '3d',
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    await run(wideWgsl, 'main', [blocks.createView(), old.createView(), next.createView(), sampler], [2, 2, 2], '');
    const all = Array.from(
      new Uint16Array(
        await read(256 * n * n, (enc, to) => {
          enc.copyTextureToBuffer({ texture: next }, { buffer: to, bytesPerRow: 256, rowsPerImage: n }, [n, n, n]);
        }),
      ),
      number,
    );
    device.destroy();
    expect(errors).toEqual([]);
    const block = (x: number, y: number, z: number, c: number) => at(all, (z * n + y) * 128 + x * 4 + c);
    let sum = 0;
    for (let i = 0; i < n ** 3; i++) {
      const [x, y, z] = [i % n, Math.floor(i / n) % n, Math.floor(i / n ** 2)] as [number, number, number];
      sum += block(x, y, z, 0);
      expect(block(x, y, z, 1)).toBe(7);
      // The block itself is not empty, its neighbours are, and the others have only empty ones around them.
      const far = Math.max(Math.abs(x - 3), Math.abs(y - 3), Math.abs(z - 3));
      expect(block(x, y, z, 2), `block ${x} ${y} ${z}`).toBe(Math.min(far, 2));
    }
    expect(sum).toBeGreaterThan(63);
    expect(sum).toBeLessThan(65);
    // 1 6 15 20 15 6 1 of 64 along each axis.
    const line = [20, 15, 6, 1].map((w) => (64 * w * 400) / 64 ** 3);
    line.forEach((v, i) => {
      expect(Math.abs(block(3 + i, 3, 3, 0) - v)).toBeLessThan(0.02 * at(line, 0));
      expect(Math.abs(block(3, 3 - i < 0 ? 3 - i + n : 3 - i, 3, 0) - v)).toBeLessThan(0.02 * at(line, 0));
    });
  });

  it('the camera leans away from dense places, goes in where the colony is thin, and moves by its speed', async () => {
    const { device, errors, buffer, volume, sampler, run, readBuffer } = await setup();
    const n = N / 4;
    /** One step of the flight along -z from `pivot`, in a volume that is dense where `dense` says so. */
    const fly = async (
      dense: (x: number, y: number, z: number) => boolean,
      { speed = 0, dodge = 0, aside = 0, pivot = [0, 0, 0], step = 9 },
    ) => {
      const data = uniforms(AGENTS, 15, 0.01);
      const f = new Float32Array(data);
      new Uint32Array(data)[2] = step;
      f.set([0, speed, dodge, 0, 0, -1, 0.5, 0, 0, -1], 25);
      f[40] = aside;
      const wide = volume((i) => {
        const [x, y, z] = [i % n, Math.floor(i / n) % n, Math.floor(i / n ** 2)].map((v) => v - (n - 1) / 2);
        return [dense(x ?? 0, y ?? 0, z ?? 0) ? 30 : 0, 0, 0, 0];
      }, n);
      const camera = buffer(80, STORAGE | UNIFORM, new Float32Array([...pivot, 0, ...pivot, 0]).buffer);
      const uniform = buffer(STEP_BYTES, UNIFORM, data);
      await run(flightCode, 'go', [{ buffer: uniform }, { buffer: camera }, wide.createView(), sampler], [1, 1, 1], '');
      const c = Array.from(new Float32Array(await readBuffer(camera)));
      return { pivot: c.slice(0, 3), before: c.slice(4, 7), velocity: c.slice(8, 11) };
    };
    const straight = await fly(() => false, { speed: 0.6, dodge: 1 });
    const right = await fly((x) => x > 0 && x < 2, { dodge: 1 });
    const above = await fly((_, y) => y > 0 && y < 2, { dodge: 1 });
    // Dense everywhere but to the left.
    const gap = await fly((x) => x > -1, { aside: 1 });
    const far = await fly(() => false, { speed: 0.6, pivot: [4 * N + 1, 0, -4 * N - 2] });
    const first = await fly(() => false, { speed: 0.6, pivot: [5, 6, 7], step: 0 });
    device.destroy();
    expect(errors).toEqual([]);
    const close = (a: number[], b: number[]) => {
      a.forEach((v, i) => {
        expect(v).toBeCloseTo(at(b, i), 4);
      });
    };
    close(straight.velocity, [0, 0, -0.3]);
    close(straight.pivot, [0, 0, -0.3]);
    expect(at(right.velocity, 0)).toBeLessThan(-0.1);
    expect(at(above.velocity, 1)).toBeLessThan(-0.1);
    expect(at(gap.velocity, 0)).toBeLessThan(-0.4);
    // Whole boxes go, and the way of one step stays.
    close(far.before, [1, 0, -2]);
    close(far.pivot, [1, 0, -2.3]);
    close(first.before, [0, 0, 0]);
  });
});
