// Runs gates in the real engine. Not a test of the app. go.sh starts it with a list of jobs.
// Two ways: `tile` puts many gates side by side on one grid (the state is written into the buffers of the WebGPU
// simulation), and `scene` runs one gate on its own lattice through Engine.load(), exactly as a scene.
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../../src/engine/engine';
import { WebGl2Backend } from '../../../src/engine/gl/backend';
import { strainAgents } from '../../../src/engine/pack';
import type { Backend } from '../../../src/engine/types';
import { WebGpuBackend } from '../../../src/engine/webgpu';
import { cellsOf, type Geom } from './gate';
import { settingsOf, shapesOf, type Job } from './job';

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
  await disk.put(
    `${name}.png`,
    b64(new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())),
  );
}
function rng(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Reading {
  /** Per food: living agents of each strain on it. */
  on: number[][];
  /** Per food: whether cells with agents, or beside one, join a start to it. */
  tube: number[];
  alive: number[];
}
/** Reads one gate at (ox, oy) of the grid. `own` holds strain + 1 of the agent in each cell. */
function readGate(own: Uint8Array, W: number, ox: number, oy: number, g: Geom, n: number, bits: string): Reading {
  const [w, h] = g.size.map(Math.ceil) as [number, number];
  const near = new Uint8Array(w * h);
  const alive = Array.from({ length: n }, () => 0);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = own[(oy + y) * W + ox + x]!;
      if (!s) continue;
      alive[s - 1]!++;
      for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++)
        for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++) near[b * w + a] = 1;
    }
  const seen = new Uint8Array(w * h);
  const todo: number[] = [];
  g.starts.forEach(([sx, sy], k) => {
    if (bits[k] !== '1') return;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (Math.hypot(x + 0.5 - sx!, y + 0.5 - sy!) <= 5.65 && near[y * w + x] && !seen[y * w + x]) {
          seen[y * w + x] = 1;
          todo.push(y * w + x);
        }
  });
  while (todo.length) {
    const c = todo.pop()!;
    const [x, y] = [c % w, Math.floor(c / w)];
    for (const [a, b] of [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ] as const) {
      if (a < 0 || b < 0 || a >= w || b >= h) continue;
      const i = b * w + a;
      if (near[i] && !seen[i]) {
        seen[i] = 1;
        todo.push(i);
      }
    }
  }
  const on = g.foods.map(() => Array.from({ length: n }, () => 0));
  const tube = g.foods.map(() => 0);
  g.foods.forEach(([fx, fy, r], k) => {
    for (let y = Math.floor(fy! - r!); y <= fy! + r!; y++)
      for (let x = Math.floor(fx! - r!); x <= fx! + r!; x++) {
        if (Math.hypot(x + 0.5 - fx!, y + 0.5 - fy!) > r!) continue;
        const s = own[(oy + y) * W + ox + x]!;
        if (s) on[k]![s - 1]!++;
        if (seen[y * w + x]) tube[k] = 1;
      }
  });
  return { on, tube, alive };
}

const COLORS = [
  [0, 0, 0],
  [242, 193, 78],
  [63, 193, 201],
  [242, 95, 92],
  [155, 127, 230],
];
function paint(
  img: ImageData,
  px: number,
  py: number,
  own: Uint8Array,
  W: number,
  ox: number,
  oy: number,
  cells: Uint8Array,
  w: number,
  h: number,
) {
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = cells[y * w + x]!;
      const s = own[(oy + y) * W + ox + x]!;
      const c = s ? COLORS[s]! : k === 1 ? [90, 90, 90] : k >= 2 ? [200, 60, 200] : [16, 16, 20];
      img.data.set([...c, 255], ((py + y) * img.width + px + x) * 4);
    }
}

async function ownOf(sim: Engine['sim'], n: number) {
  const own = new Uint8Array(sim.width * sim.height);
  for (const a of await sim.readAgents())
    if (a.bits & 4 && (a.bits & 3) < n)
      own[Math.min(sim.height - 1, Math.floor(a.y)) * sim.width + Math.min(sim.width - 1, Math.floor(a.x))] =
        (a.bits & 3) + 1;
  return own;
}

async function make(kind: Job['kind'], canvas: HTMLCanvasElement) {
  return (kind === 'webgl2' ? WebGl2Backend.create(canvas) : await WebGpuBackend.create(canvas)) as Backend;
}

async function tiles(job: Job, g: Geom) {
  const [w, h] = g.size.map(Math.ceil) as [number, number];
  const rows = job.rows ?? Object.keys(g.want);
  const n = g.starts.length;
  const many = rows.length * (job.copies ?? 20);
  // As square as it goes.
  const cols = Math.max(1, Math.min(many, Math.round(Math.sqrt((many * h) / w))));
  const [W, H] = [cols * w, Math.ceil(many / cols) * h];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [64, 64];
  const backend = await make('webgpu', canvas);
  const s = { ...settingsOf(job, [W, H], n), layout: 'empty' as const };
  const engine = await Engine.create(canvas, s, undefined, backend);
  const sim = engine.sim as Engine['sim'] & {
    agentBuffer: GPUBuffer;
    writeEnv(b: Uint8Array): void;
    rebuildOccupancy(): void;
    countAlive(): void;
  };
  if (sim.width !== W || sim.height !== H) throw new Error(`grid ${sim.width} x ${sim.height}, wanted ${W} x ${H}`);
  const cells = cellsOf(g);
  const env = new Uint8Array(W * H * 4);
  const { device } = (backend as unknown as { gpu: { device: GPUDevice } }).gpu;
  const errors: string[] = [];
  device.addEventListener('uncapturederror', (e) => errors.push(e.error.message.slice(0, 200)));
  const R = rng((s.seed * 7919) | 0);
  const data = new ArrayBuffer(sim.agents * 16);
  const v = new DataView(data);
  const per = strainAgents(s.strains, sim.agents);
  const first = per.map((_, i) => per.slice(0, i).reduce((a, b) => a + b, 0));
  per.forEach((c, i) => {
    for (let k = first[i]!; k < first[i]! + c; k++) v.setUint32(k * 16 + 12, ((k << 3) | i) >>> 0, true);
  });
  const at = [...first];
  for (let t = 0; t < many; t++) {
    const [ox, oy] = [(t % cols) * w, Math.floor(t / cols) * h];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c = cells[y * w + x]!;
        if (c === 1) env[((oy + y) * W + ox + x) * 4] = 255;
        if (c >= 2) env[((oy + y) * W + ox + x) * 4 + 1] = 255;
      }
    const bits = rows[t % rows.length]!;
    g.starts.forEach(([sx, sy], i) => {
      if (bits[i] !== '1') return;
      const taken = new Set<number>();
      while (taken.size < (job.start ?? 50)) {
        const [q, a] = [5.64 * Math.sqrt(R()), R() * 2 * Math.PI];
        const [x, y] = [ox + sx! + q * Math.cos(a), oy + sy! + q * Math.sin(a)];
        const c = Math.floor(y) * W + Math.floor(x);
        if (taken.has(c)) continue;
        taken.add(c);
        const k = at[i]!++;
        v.setFloat32(k * 16, x, true);
        v.setFloat32(k * 16 + 4, y, true);
        v.setFloat32(k * 16 + 8, R() * 2 * Math.PI, true);
        v.setUint32(k * 16 + 12, ((k << 3) | 4 | i) >>> 0, true);
      }
    });
  }
  sim.writeEnv(env);
  device.queue.writeBuffer(sim.agentBuffer, 0, data);
  sim.rebuildOccupancy();
  sim.countAlive();
  const shown = Math.min(job.pics ?? 0, job.copies ?? 20);
  const img = shown ? new ImageData(rows.length * w, shown * h * job.steps.length) : undefined;
  const began = performance.now();
  for (const [i, target] of job.steps.entries()) {
    while (sim.step < target) {
      sim.run(Math.min(32, target - sim.step));
      await sim.finish();
    }
    const own = await ownOf(sim, n);
    const res: Record<string, Reading[]> = {};
    for (let t = 0; t < many; t++) {
      const bits = rows[t % rows.length]!;
      (res[bits] ??= []).push(readGate(own, W, (t % cols) * w, Math.floor(t / cols) * h, g, n, bits));
      const c = Math.floor(t / rows.length);
      if (img && c < shown)
        paint(
          img,
          (t % rows.length) * w,
          (c * job.steps.length + i) * h,
          own,
          W,
          (t % cols) * w,
          Math.floor(t / cols) * h,
          cells,
          w,
          h,
        );
    }
    if (job.probe) {
      const scent = await sim.readScent();
      for (const [t, bits] of rows.entries())
        await disk.row(
          JSON.stringify({
            name: job.name,
            step: target,
            bits,
            scent: job.probe.map(
              ([x, y]) => +(scent[((Math.floor(t / cols) * h + y!) * W + (t % cols) * w + x!) * 2] ?? 0).toPrecision(3),
            ),
          }),
        );
    }
    await disk.row(
      JSON.stringify({
        name: job.name,
        way: 'tile',
        step: target,
        want: g.want,
        res,
        full: (await sim.alive()).map((a, k) => +(a / per[k]!).toFixed(3)),
        ms: Math.round(performance.now() - began),
      }),
    );
  }
  if (img) await png(job.name, img);
  engine.destroy();
  backend.destroy();
  if (errors.length) throw new Error(errors.slice(0, 3).join(' | '));
}

async function scenes(job: Job, g: Geom) {
  const [w, h] = g.size;
  const n = g.starts.length;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1280, Math.round((1280 * h) / w)];
  const backend = await make(job.kind, canvas);
  const s0 = settingsOf(job, [w, h], n);
  const engine = await Engine.create(canvas, s0, undefined, backend);
  for (const [k, seed] of (job.seeds ?? [1]).entries())
    for (const bits of job.rows ?? Object.keys(g.want)) {
      await engine.load({ ...s0, seed }, shapesOf(g, bits));
      engine.fitView();
      const { sim } = engine;
      if (sim.width !== w || sim.height !== h) throw new Error(`grid ${sim.width} x ${sim.height}`);
      if (k === 0 && bits === (job.rows ?? Object.keys(g.want))[0]) {
        const [env, cells] = [await sim.readEnv(), cellsOf(g)];
        let odd = 0;
        for (let c = 0; c < w * h; c++)
          if (env[c * 4]! > 0 !== (cells[c] === 1) || (env[c * 4 + 1]! > 0 && env[c * 4] === 0) !== cells[c]! >= 2)
            odd++;
        await disk.row(
          JSON.stringify({ name: job.name, kind: job.kind ?? 'webgpu', check: 'cells unlike the tile', odd }),
        );
      }
      for (const target of job.steps) {
        while (sim.step < target) {
          sim.run(Math.min(32, target - sim.step));
          await sim.finish();
        }
        const own = await ownOf(sim, n);
        const r = readGate(own, w, 0, 0, g, n, bits);
        await disk.row(
          JSON.stringify({
            name: job.name,
            way: 'scene',
            kind: job.kind ?? 'webgpu',
            step: target,
            want: g.want,
            seed,
            res: { [bits]: [r] },
          }),
        );
        if (k < (job.pics ?? 0)) {
          const levels = await backend.settle(sim, engine.settings);
          await png(
            `${job.name}-${bits}-s${String(seed)}-${String(target)}`,
            await backend.capture(sim, engine.settings, engine.view, canvas.width, canvas.height, levels),
          );
        }
      }
    }
  engine.destroy();
  backend.destroy();
}

it('runs the jobs', async () => {
  for (const job of await disk.jobs()) {
    const g = job.geom;
    try {
      await (job.way === 'scene' ? scenes(job, g) : tiles(job, g));
    } catch (e) {
      await disk.row(JSON.stringify({ name: job.name, error: String(e).slice(0, 400) }));
    }
  }
}, 36_000_000);
