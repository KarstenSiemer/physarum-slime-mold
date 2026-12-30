// A second reader of the gate: loads gate.json as a scene (Engine.load) and reads the engine's own food cells.
// It shares no code with ../run.gpu.test.ts, ../job.ts, ../gate.ts and ../count.ts.
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../../../src/engine/engine';
import { WebGl2Backend } from '../../../../src/engine/gl/backend';
import type { Backend } from '../../../../src/engine/types';
import { WebGpuBackend } from '../../../../src/engine/webgpu';
import type { Settings } from '../../../../src/model/params';
import type { EnvShape } from '../../../../src/model/presets';
import gate from '../gate.json';

interface Job {
  name: string;
  kind?: 'webgl2';
  rows: string[];
  seeds: number[];
  steps: number[];
  patch?: Partial<Settings>;
  /** Changes of each strain, on top of gate.json. */
  strains?: Record<string, unknown>[];
  /** Foods to leave out, by their place in the list (0 OR, 1 AND). */
  drop?: number[];
  /** Turn the layout: 'y' upside down, 'x' left to right. */
  flip?: 'x' | 'y';
  /** More shapes. */
  more?: EnvShape[];
  batch?: number;
  /** A new engine for every run. */
  fresh?: boolean;
  /** Pictures of the first n seeds. */
  pics?: number;
  look?: Partial<Settings>;
}
const disk = commands as unknown as {
  jobs(): Promise<Job[]>;
  put(name: string, text: string): Promise<void>;
  row(text: string): Promise<void>;
};
const ENV = gate.env as unknown as Record<string, EnvShape[]>;

function shapes(job: Job, row: string): EnvShape[] {
  // Row 00: both starts of the rows that lack them.
  const base = row === '00' ? [ENV['01']![0]!, ENV['10']![1]!, ...ENV['11']!.slice(2)] : ENV[row]!;
  let food = 0;
  const kept = base.filter((e) => e.kind !== 'food' || !job.drop?.includes(food++));
  const turn = ([x, y]: [number, number]): [number, number] =>
    x > 5 ? [x, y] : [job.flip === 'x' ? -x : x, job.flip === 'y' ? -y : y];
  return [...kept.map((e) => ({ ...e, at: turn(e.at), ...(e.to ? { to: turn(e.to) } : {}) })), ...(job.more ?? [])];
}

/** Components of the cells that `on` marks (8 neighbours): a label from 1 per cell. */
function label(on: Uint8Array, w: number, h: number) {
  const out = new Int32Array(w * h);
  let n = 0;
  for (let c = 0; c < w * h; c++) {
    if (!on[c] || out[c]) continue;
    out[c] = ++n;
    const queue = [c];
    for (const q of queue)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [x, y] = [(q % w) + dx, Math.floor(q / w) + dy];
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const i = y * w + x;
          if (on[i] && !out[i]) {
            out[i] = n;
            queue.push(i);
          }
        }
  }
  return { out, n };
}

async function picture(name: string, img: ImageData) {
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d')!.putImageData(img, 0, 0);
  const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 30000) s += String.fromCharCode(...bytes.subarray(i, i + 30000));
  await disk.put(`${name}.png`, btoa(s));
}

async function run(job: Job) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1728, 672];
  const base = gate.settings as unknown as Settings;
  const settings = {
    ...base,
    ...job.patch,
    ...job.look,
    strains: base.strains.map((s, i) => ({ ...s, ...job.strains?.[i] })),
  };
  let backend: Backend | undefined;
  let engine: Engine | undefined;
  const open = async () => {
    backend = job.kind === 'webgl2' ? WebGl2Backend.create(canvas) : await WebGpuBackend.create(canvas);
    engine = await Engine.create(canvas, settings, undefined, backend);
    engine.onAdjust = (why) => void disk.row(JSON.stringify({ name: job.name, adjust: why }));
  };
  const close = () => {
    engine?.destroy();
    backend?.destroy();
    engine = undefined;
  };
  for (const [k, seed] of job.seeds.entries())
    for (const row of job.rows) {
      if (!engine) await open();
      const e = engine!;
      await e.load({ ...settings, seed }, shapes(job, row));
      e.fitView();
      const { sim } = e;
      const [w, h] = [sim.width, sim.height];
      if (w !== gate.lattice[0] || h !== gate.lattice[1]) throw new Error(`grid ${w} ${h}`);
      const env = await sim.readEnv();
      const food = new Uint8Array(w * h);
      for (let c = 0; c < w * h; c++) food[c] = env[c * 4 + 1]! > 0 ? 1 : 0;
      const { out: foods, n } = label(food, w, h);
      // The name of each food by its place: AND is the farther one from the lane (middle row 136, or 88 upside down).
      const mid = job.flip === 'y' ? h - 136 : 136;
      const far = Array.from({ length: n }, () => 0);
      const cells = Array.from({ length: n }, () => 0);
      for (let c = 0; c < w * h; c++)
        if (foods[c]) {
          far[foods[c]! - 1]! += Math.abs(Math.floor(c / w) + 0.5 - mid);
          cells[foods[c]! - 1]!++;
        }
      const names = far.map((f, i) => (f / cells[i]! > 80 ? 'AND' : 'OR'));
      for (const target of job.steps) {
        while (sim.step < target) {
          sim.run(Math.min(job.batch ?? 32, target - sim.step));
          await sim.finish();
        }
        const on: Record<string, number[]> = { OR: [0, 0], AND: [0, 0] };
        const near = new Uint8Array(w * h);
        const alive = [0, 0];
        const arm = [0, 0]; // agents in the lane to AND, more than 6 cells past the crossing
        let hash = 0;
        for (const a of await sim.readAgents()) {
          if (!(a.bits & 4)) continue;
          const [x, y, s] = [Math.floor(a.x), Math.floor(a.y), a.bits & 3];
          alive[s]!++;
          hash = (hash + Math.imul(Math.round(a.x * 64) * 40503 + Math.round(a.y * 64) + s, 2654435761)) | 0;
          const c = Math.min(h - 1, y) * w + Math.min(w - 1, x);
          if (foods[c]) on[names[foods[c] - 1]!]![s]!++;
          if ((job.flip === 'y' ? h - y : y) < 110) arm[s]!++;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++)
              if (x + dx >= 0 && y + dy >= 0 && x + dx < w && y + dy < h) near[(y + dy) * w + x + dx] = 1;
        }
        // Joined: the piece of slime at a start spot also holds cells of the food.
        const { out: piece } = label(near, w, h);
        const starts = new Set<number>();
        for (const e2 of shapes(job, row))
          if (e2.kind === 'start' && e2.at[0] < 5) {
            const [sx, sy] = [(e2.at[0] / 1.6 + 0.5) * w, (e2.at[1] + 0.5) * h];
            for (let y = Math.round(sy) - 8; y < sy + 8; y++)
              for (let x = Math.round(sx) - 8; x < sx + 8; x++) if (piece[y * w + x]) starts.add(piece[y * w + x]!);
          }
        const joined: Record<string, boolean> = { OR: false, AND: false };
        for (let c = 0; c < w * h; c++) if (foods[c] && starts.has(piece[c]!)) joined[names[foods[c]! - 1]!] = true;
        let filled = 0;
        for (const v of near) filled += v;
        await disk.row(
          JSON.stringify({
            name: job.name,
            kind: job.kind ?? 'webgpu',
            row,
            seed,
            step: target,
            on,
            joined,
            alive,
            arm,
            hash,
            filled,
            names: names.join(),
          }),
        );
        if (k < (job.pics ?? 0)) {
          const levels = await backend!.settle(sim, e.settings);
          await picture(
            `${job.name}-${row}-${String(seed)}-${String(target).padStart(5, '0')}`,
            await backend!.capture(sim, e.settings, e.view, canvas.width, canvas.height, levels),
          );
        }
      }
      if (job.fresh) close();
    }
  close();
}

it('runs the jobs of the check', async () => {
  for (const job of await disk.jobs())
    try {
      await run(job);
    } catch (e) {
      await disk.row(JSON.stringify({ name: job.name, error: String(e).slice(0, 300) }));
    }
}, 36_000_000);
