// Runs the jobs of a list in the real engine, one after the other in one browser, and writes small pictures and the
// numbers of measure.ts (NOTES.md). Not a test of the app. Start it with research/strains/run.sh.
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../src/engine/engine';
import { readBuffer } from '../../src/engine/readback';
import type { Backend, Levels, View } from '../../src/engine/types';
import { WebGpuBackend } from '../../src/engine/webgpu';
import type { Settings } from '../../src/model/params';
import { presetById } from '../../src/model/presets';
import { settingsOf, stepsOf, type Job } from './job';
import { alike, packTrail, pairsOf, short, stateOf, tonesOf, type Field } from './measure';

interface Disk {
  jobs(): Promise<{ jobs: Job[]; minutes: number; keep: boolean; side: number; flat: boolean }>;
  put(name: string, base64: string): Promise<void>;
  row(text: string): Promise<void>;
}
const disk = commands as unknown as Disk;

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function savePicture(name: string, img: ImageData) {
  const canvas = new OffscreenCanvas(img.width, img.height);
  canvas.getContext('2d')?.putImageData(img, 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
  await disk.put(`pics/${name}.webp`, base64(new Uint8Array(await blob.arrayBuffer())));
}

/** The trail, and the living agents of each strain in each cell. */
async function read(engine: Engine, device: GPUDevice): Promise<Field> {
  const sim = engine.sim as unknown as { agentBuffer: GPUBuffer } & Engine['sim'];
  const [w, h, n] = [sim.width, sim.height, engine.settings.strains.length];
  const [trail, raw] = await Promise.all([sim.readTrail(), readBuffer(device, sim.agentBuffer)]);
  const [at, bits] = [new Float32Array(raw), new Uint32Array(raw)];
  const agents = Array.from({ length: n }, () => new Uint16Array(w * h));
  for (let k = 0; k < sim.agents; k++) {
    const b = bits[k * 4 + 3]!;
    if ((b & 4) === 0) continue;
    const c = Math.min(h - 1, Math.floor(at[k * 4 + 1]!)) * w + Math.min(w - 1, Math.floor(at[k * 4]!));
    const own = agents[b & 3];
    if (own) own[c]!++;
  }
  return { w, h, n, trail, agents };
}

/** Writes the trail of each strain as bytes, for remeasure.ts: it tries other measures without the GPU. */
async function keepTrail(name: string, f: Field) {
  for (let i = 0; i < f.n; i++) await disk.put(`fields/${name}-${'abcd'[i] ?? ''}.log`, base64(packTrail(f, i)));
}

async function run(job: Job, engine: Engine, backend: Backend, side: number, keep: boolean, flat: boolean) {
  const settings = settingsOf(job);
  const { device } = (backend as unknown as { gpu: { device: GPUDevice } }).gpu;
  const time = { steps: 0, read: 0, draw: 0, measure: 0 };
  let mark = performance.now();
  const lap = (k: keyof typeof time) => {
    const now = performance.now();
    time[k] += now - mark;
    mark = now;
  };
  // The foods and walls of the scene, as when the app opens it.
  await engine.load(settings, job.scene === undefined ? [] : (presetById(job.scene)?.env ?? []));
  engine.fitView();
  const { sim } = engine;
  const to = async (n: number) => {
    while (sim.step < n) {
      sim.run(Math.min(16, n - sim.step)); // short batches: other programs use the GPU too
      await sim.finish();
    }
  };
  const draw = async (name: string, patch: Partial<Settings>, view: View, levels: Levels) => {
    await savePicture(
      `${job.name}-${name}`,
      await backend.capture(sim, { ...engine.settings, ...patch }, view, side, side, levels),
    );
  };
  const [steps, shots] = [stepsOf(job), [] as { step: number; tones: { tone: Float32Array }[] }[]];
  const states: object[] = [];
  const { width: w, height: h } = sim;
  for (const [i, step] of steps.entries()) {
    await to(step);
    lap('steps');
    const field = await read(engine, device);
    lap('read');
    if (!flat) {
      const levels = await backend.settle(sim, { ...engine.settings, balance: 1 });
      const full: View = { center: [w / 2, h / 2], scale: Math.max(w, h) / side };
      const crop: View = { center: [w / 2, h / 2], scale: 1 };
      await draw(`gel-${String(i + 1)}`, { style: 'gel' }, full, levels);
      if (!settings.collisions) await draw(`agents-${String(i + 1)}`, { style: 'agents' }, full, levels);
      if (i === steps.length - 1) await draw('crop', { style: 'gel' }, crop, levels);
    }
    lap('draw');
    const tones = tonesOf(field);
    states.push({ step, ...stateOf(field, tones) });
    shots.push({ step, tones });
    if (keep) await keepTrail(`${job.name}-${String(i + 1)}`, field);
    lap('measure');
  }
  // How it moves: the next two steps show a flicker, 32 steps on the slow movement.
  const late = shots.at(-1)!;
  const next: { tone: Float32Array }[][] = [];
  for (const [i, plus] of [1, 2, 32].entries()) {
    await to(late.step + plus);
    lap('steps');
    const field = await read(engine, device);
    lap('read');
    next.push(tonesOf(field));
    if (keep) await keepTrail(`${job.name}-${String(steps.length + i + 1)}`, field);
    lap('measure');
  }
  const middle = shots.at(-2) ?? late;
  const row = {
    name: job.name,
    w,
    h,
    agents: sim.agents,
    states,
    // Likeness of each strain, late against 1, 2 and 32 steps later, and middle against late.
    after1: alike(late.tones, next[0]!),
    after2: alike(late.tones, next[1]!),
    after32: alike(late.tones, next[2]!),
    since: alike(middle.tones, late.tones),
    pairs: pairsOf(late.tones, next[2]!, w, h),
  };
  lap('measure');
  return { ...short(row), time: Object.fromEntries(Object.entries(time).map(([k, v]) => [k, Math.round(v)])), job };
}

it('runs the jobs', async () => {
  const { jobs, minutes, keep, side, flat } = await disk.jobs();
  const [first] = jobs;
  if (!first) return;
  const start = performance.now();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [side, side];
  const backend = await WebGpuBackend.create(canvas);
  const errors: string[] = [];
  const { device } = (backend as unknown as { gpu: { device: GPUDevice } }).gpu;
  device.addEventListener('uncapturederror', (e) => errors.push(e.error.message.slice(0, 300)));
  const engine = await Engine.create(canvas, settingsOf(first), undefined, backend);
  let done = 0;
  for (const job of jobs) {
    if (performance.now() - start > minutes * 60_000) break;
    const began = performance.now();
    let row: object;
    try {
      row = await run(job, engine, backend, side, keep, flat);
    } catch (e) {
      row = { name: job.name, error: String(e).slice(0, 400), job };
    }
    const lost = await Promise.race([backend.lost, Promise.resolve(undefined)]);
    if (lost !== undefined) throw new Error(`the GPU device is lost at ${job.name}: ${lost}`);
    const ms = Math.round(performance.now() - began);
    await disk.row(JSON.stringify({ ...row, ms, ...(errors.length > 0 ? { gpu: errors.splice(0) } : {}) }));
    done++;
  }
  console.log(`${String(done)} of ${String(jobs.length)} jobs in ${((performance.now() - start) / 1000).toFixed(1)} s`);
  engine.destroy();
  backend.destroy();
}, 36_000_000);
