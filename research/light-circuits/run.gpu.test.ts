// Runs circuits in the real engine. Not a test of the app. go.sh starts it with a list of jobs.
// Two ways: `tile` puts many copies on one grid (the state is written into the buffers of the WebGPU simulation), and
// `scene` runs one circuit on its own lattice through Engine.load(), and switches with the Light tool and the eraser.
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../src/engine/engine';
import { WebGl2Backend } from '../../src/engine/gl/backend';
import type { Backend, Stroke } from '../../src/engine/types';
import { WebGpuBackend } from '../../src/engine/webgpu';
import { envOf, eraser, joined, lampsOn, wanted, type Circuit } from './circuit';
import { LEVELS, settingsOf, shapesOf, type Job } from './job';

interface Disk {
  jobs(): Promise<Job[]>;
  put(name: string, base64: string): Promise<void>;
  row(text: string): Promise<void>;
}
const disk = commands as unknown as Disk;

function b64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function png(name: string, img: ImageData) {
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d')!.putImageData(img, 0, 0);
  const blob = await c.convertToBlob({ type: 'image/png' });
  await disk.put(`${name}.png`, b64(new Uint8Array(await blob.arrayBuffer())));
}
function rng(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const planOf = (job: Job, copy: number) => job.plans?.[copy % job.plans.length] ?? job.plan;
const bitsAt = (job: Job, step: number, copy = 0) => planOf(job, copy).findLast(([s]) => s <= step)![1];
/** The next step at which something happens: a reading, a switch or a picture. */
const next = (job: Job, step: number) =>
  Math.min(
    (Math.floor(step / job.every) + 1) * job.every,
    job.steps,
    ...[job.plan, ...(job.plans ?? [])].flatMap((p) => p.map(([s]) => s).filter((s) => s > step)),
    ...(job.pics ?? []).filter((s) => s > step),
  );
async function go(sim: Engine['sim'], to: number) {
  while (sim.step < to) {
    sim.run(Math.min(32, to - sim.step));
    await sim.finish();
  }
}

/** Readings of one copy: per level a list of texts, one digit per lamp, one text per reading. */
type Track = Record<string, string[]>;
function read(track: Track, job: Job, trail: Float32Array, W: number, ox: number, oy: number, top: number) {
  const [w] = job.circuit.size;
  for (const level of job.levels ?? LEVELS) {
    const on = lampsOn(job.circuit, (k) => trail[((oy + Math.floor(k / w)) * W + ox + (k % w)) * 4]! >= level * top);
    (track[`${level}`] ??= []).push(on.map(Number).join(''));
  }
}
async function report(job: Job, copy: number, seed: number, times: number[], track: Track, more: object) {
  const want = times.map((t) => wantOf(job, t - 1, copy));
  await disk.row(
    JSON.stringify({ name: job.name, kind: job.kind ?? 'webgpu', copy, seed, times, want, track, ...more }),
  );
}
const wants = new Map<string, string>();
function wantOf(job: Job, step: number, copy: number) {
  const bits = bitsAt(job, Math.max(0, step), copy);
  const key = `${job.name} ${bits}`;
  if (!wants.has(key)) wants.set(key, wanted(job.circuit, bits).map(Number).join(''));
  return wants.get(key)!;
}

async function tiles(job: Job) {
  const c: Circuit = job.circuit;
  const [w, h] = c.size;
  const many = job.copies ?? 8;
  const cols = Math.max(1, Math.min(many, Math.round(Math.sqrt((many * h) / w))));
  const [W, H] = [cols * w, Math.ceil(many / cols) * h];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [64, 64];
  const backend = await WebGpuBackend.create(canvas);
  const seed = job.seeds?.[0] ?? 1;
  const s = { ...settingsOf(job, [W, H]), seed, layout: 'empty' as const };
  const engine = await Engine.create(canvas, s, undefined, backend);
  const sim = engine.sim as Engine['sim'] & {
    agentBuffer: GPUBuffer;
    writeEnv(b: Uint8Array): void;
    rebuildOccupancy(): void;
    countAlive(): void;
  };
  if (sim.width !== W || sim.height !== H) throw new Error(`grid ${sim.width} x ${sim.height}, wanted ${W} x ${H}`);
  const { device } = (backend as unknown as { gpu: { device: GPUDevice } }).gpu;
  const errors: string[] = [];
  device.addEventListener('uncapturederror', (e) => errors.push(e.error.message.slice(0, 200)));
  const at = (t: number) => [(t % cols) * w, Math.floor(t / cols) * h] as const;
  const envs = new Map<string, Uint8Array>();
  const envFor = (bits: string) => {
    if (!envs.has(bits)) envs.set(bits, envOf(c, bits));
    return envs.get(bits)!;
  };
  /** The switches of every copy at a step, as one text. */
  const allBits = (step: number) => Array.from({ length: many }, (_, t) => bitsAt(job, step, t)).join(' ');
  const light = (all: string) => {
    const each = all.split(' ');
    const env = new Uint8Array(W * H * 4);
    for (let t = 0; t < many; t++) {
      const [ox, oy] = at(t);
      const one = envFor(each[t]!);
      for (let y = 0; y < h; y++) env.set(one.subarray(y * w * 4, (y + 1) * w * 4), ((oy + y) * W + ox) * 4);
    }
    sim.writeEnv(env);
  };
  const R = rng(seed * 7919);
  const data = new ArrayBuffer(sim.agents * 16);
  const v = new DataView(data);
  for (let k = 0; k < sim.agents; k++) v.setUint32(k * 16 + 12, (k << 3) >>> 0, true);
  let k = 0;
  for (let t = 0; t < many; t++) {
    const [ox, oy] = at(t);
    const taken = new Set<number>();
    const [bx, by, br] = c.battery as [number, number, number];
    while (taken.size < (job.start ?? 40)) {
      const [q, a] = [br * Math.sqrt(R()), R() * 2 * Math.PI];
      const [x, y] = [ox + bx + q * Math.cos(a), oy + by + q * Math.sin(a)];
      const cell = Math.floor(y) * W + Math.floor(x);
      if (taken.has(cell)) continue;
      taken.add(cell);
      v.setFloat32(k * 16, x, true);
      v.setFloat32(k * 16 + 4, y, true);
      v.setFloat32(k * 16 + 8, R() * 2 * Math.PI, true);
      v.setUint32(k * 16 + 12, ((k << 3) | 4) >>> 0, true);
      k++;
    }
  }
  let bits = allBits(0);
  light(bits);
  device.queue.writeBuffer(sim.agentBuffer, 0, data);
  sim.rebuildOccupancy();
  sim.countAlive();
  const top = s.strains[0]!.deposit / s.strains[0]!.decay;
  const tracks = Array.from({ length: many }, (): Track => ({}));
  const times: number[] = [];
  const shots: ImageData[] = [];
  const began = performance.now();
  while (sim.step < job.steps) {
    await go(sim, next(job, sim.step));
    if (sim.step % job.every === 0 || job.pics?.includes(sim.step)) {
      const trail = await sim.readTrail();
      if (sim.step % job.every === 0) {
        times.push(sim.step);
        tracks.forEach((track, t) => {
          read(track, job, trail, W, ...at(t), top);
        });
      }
      if (job.pics?.includes(sim.step)) {
        const many2 = Math.min(many, job.picCopies ?? 1);
        const img = new ImageData(w * many2, h);
        for (let t = 0; t < many2; t++)
          for (let i = 0; i < w * h; i++) {
            const [ox, oy] = at(t);
            const [x, y] = [i % w, Math.floor(i / w)];
            const q = Math.min(1, trail[((oy + y) * W + ox + x) * 4]! / top / 0.6);
            const p = i * 4;
            const one = envFor(bits.split(' ')[t]!);
            const rgb = one[p]
              ? [90, 90, 90]
              : [20 + 235 * q, 20 + 180 * q + 50 * (one[p + 1]! / 255), 24 + (130 * one[p + 2]!) / 255];
            img.data.set([...rgb, 255], (y * w * many2 + t * w + x) * 4);
          }
        shots.push(img);
      }
    }
    const now = allBits(sim.step);
    if (now !== bits) light((bits = now));
  }
  const alive = (await sim.alive())[0]!;
  const more = { alive: Math.round(alive / many), full: +(alive / sim.agents).toFixed(3) };
  for (const [t, track] of tracks.entries())
    await report(job, t, seed, times, track, { ...more, ms: Math.round(performance.now() - began) });
  if (shots.length) {
    const all = new ImageData(shots[0]!.width, shots.length * h);
    shots.forEach((q, i) => {
      all.data.set(q.data, i * h * q.width * 4);
    });
    await png(job.name, all);
  }
  engine.destroy();
  backend.destroy();
  if (errors.length) throw new Error(errors.slice(0, 3).join(' | '));
}

async function scenes(job: Job) {
  const c = job.circuit;
  const [w, h] = c.size;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [job.wide ?? 1280, Math.round(((job.wide ?? 1280) * h) / w)];
  const backend = (
    job.kind === 'webgl2' ? WebGl2Backend.create(canvas) : await WebGpuBackend.create(canvas)
  ) as Backend;
  const s0 = settingsOf(job, [w, h]);
  const engine = await Engine.create(canvas, s0, undefined, backend);
  const top = s0.strains[0]!.deposit / s0.strains[0]!.decay;
  for (const [i, seed] of (job.seeds ?? [1]).entries()) {
    await engine.load({ ...s0, seed }, shapesOf(c));
    engine.fitView();
    const { sim } = engine;
    if (sim.width !== w || sim.height !== h) throw new Error(`grid ${sim.width} x ${sim.height}`);
    let bits = '0'.repeat(c.switches.length);
    let odd = 0;
    const turn = async (to: string) => {
      const strokes = c.switches.flatMap((lines, j) =>
        bits[j] === to[j]
          ? []
          : lines.map((l): Stroke => {
              const [x0, y0, x1, y1, radius] = to[j] === '1' ? l : eraser(l);
              return {
                kind: to[j] === '1' ? 'light' : 'erase',
                from: [x0!, y0!],
                to: [x1!, y1!],
                radius: radius!,
              };
            }),
      );
      if (strokes.length) sim.paint(strokes);
      bits = to;
      // The strokes must leave the same cells as the tile way: wall, food, light within 1. A light also leaves its byte
      // on the cells of a wall, where it does nothing.
      const [is, should] = [await sim.readEnv(), envOf(c, bits)];
      for (let q = 0; q < is.length; q++)
        if (Math.abs(is[q]! - should[q]!) > 1 && !(q % 4 === 2 && should[q - 2])) odd++;
    };
    await turn(bitsAt(job, 0));
    const track: Track = {};
    const times: number[] = [];
    while (sim.step < job.steps) {
      await go(sim, next(job, sim.step));
      if (sim.step % job.every === 0) {
        times.push(sim.step);
        read(track, job, await sim.readTrail(), w, 0, 0, top);
      }
      if (i < (job.picCopies ?? 1) && job.pics?.includes(sim.step)) {
        const levels = await backend.settle(sim, engine.settings);
        await png(
          `${job.name}-s${seed}-${String(sim.step).padStart(5, '0')}`,
          await backend.capture(sim, engine.settings, engine.view, canvas.width, canvas.height, levels),
        );
        // The slime that is joined to the battery (white), and the other slime (grey): the app can light up the first.
        const trail = await sim.readTrail();
        const good = (k: number) => trail[k * 4]! >= LEVELS[0]! * top;
        const live = joined(c, good);
        const mask = new ImageData(w, h);
        for (let k = 0; k < w * h; k++) mask.data.set([255, 255, 255, live[k] ? 255 : good(k) ? 100 : 0], k * 4);
        await png(`${job.name}-s${seed}-${String(sim.step).padStart(5, '0')}-mask`, mask);
      }
      if (bitsAt(job, sim.step) !== bits) await turn(bitsAt(job, sim.step));
    }
    await report(job, 0, seed, times, track, { way: 'scene', odd, alive: (await sim.alive())[0] });
  }
  engine.destroy();
  backend.destroy();
}

it('runs the jobs', async () => {
  for (const job of await disk.jobs())
    try {
      await (job.way === 'scene' ? scenes(job) : tiles(job));
    } catch (e) {
      await disk.row(JSON.stringify({ name: job.name, error: String(e).slice(0, 400) }));
    }
}, 36_000_000);
