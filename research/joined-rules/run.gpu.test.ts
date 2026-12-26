// Runs the scene Living dish, and mazes with its settings, in the real engine and counts what lives. Not a test of the app.
// run.sh starts it with one job of jobs.ts.
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../src/engine/engine';
import { FLOW } from '../../src/engine/flow';
import { WebGl2Backend } from '../../src/engine/gl/backend';
import type { FlowSites } from '../../src/engine/sites';
import type { Backend, Stroke } from '../../src/engine/types';
import { WebGpuBackend } from '../../src/engine/webgpu';
import { constrain, type Settings } from '../../src/model/params';
import { presetById, type EnvShape } from '../../src/model/presets';

export interface Job {
  name: string;
  seed: number;
  kind?: 'webgpu' | 'webgl2';
  until: number;
  /** Steps between two lines of the log. */
  every: number;
  patch?: Partial<Settings>;
  env?: EnvShape[];
  /** Strokes at a step. `at`: shares of the short side from the middle; `r`: a share of the short side. */
  tools?: { step: number; kind: Stroke['kind']; at: [number, number]; r: number }[];
  /** Watch in every 10th step which food holds a tube first, and stop so many steps after the first one. */
  reach?: number;
  /** Steps with a picture; with a map for measure.c; with a dump for measure-maze.ts of research/flow. */
  pics?: number[];
  maps?: number[];
  dumps?: number[];
  /** Steps from which 400 steps are timed. */
  times?: number[];
}

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const JOB = JSON.parse(env.VITE_JR_JOB ?? 'null') as Job | null;
const OUT = `${env.VITE_OUT ?? 'research/worlds/out/joined-rules'}/`;
const { save } = commands as unknown as { save: (path: string, text: string, binary: boolean) => Promise<void> };

const b64 = (bytes: Uint8Array) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

/** The cells with a tube, the foods that one covers, and the most foods in one connected piece. */
function network(flow: Float32Array, w: number, h: number, sites: FlowSites) {
  const tube = Uint8Array.from({ length: w * h }, (_, c) => Number(flow[c * 4 + 1]! >= FLOW.bodyLow));
  const cells = sites.list.map((s) => [...sites.cells.subarray(s.offset, s.offset + s.count)].filter((c) => tube[c]));
  const piece = new Int32Array(w * h);
  let joined = 0;
  for (const [i, own] of cells.entries()) {
    if (own.some((c) => piece[c]! > 0)) continue;
    const stack = [...own];
    for (const c of own) piece[c] = i + 1;
    for (let c = stack.pop(); c !== undefined; c = stack.pop())
      for (let v = Math.max(0, Math.floor(c / w) - 1); v <= Math.min(h - 1, Math.floor(c / w) + 1); v++)
        for (let u = Math.max(0, (c % w) - 1); u <= Math.min(w - 1, (c % w) + 1); u++) {
          const o = v * w + u;
          if (!tube[o] || piece[o]) continue;
          piece[o] = i + 1;
          stack.push(o);
        }
    joined = Math.max(joined, cells.filter((c) => c.some((o) => piece[o] === i + 1)).length);
  }
  return { tube: tube.reduce((a, b) => a + b, 0), covered: cells.filter((c) => c.length > 0).length, joined };
}

async function run(j: Job) {
  const preset = presetById('living-dish');
  if (!preset) throw new Error('no scene');
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1280, 800];
  const backend: Backend = j.kind === 'webgl2' ? WebGl2Backend.create(canvas) : await WebGpuBackend.create(canvas);
  const settings = constrain({ ...preset.settings(), seed: j.seed, ...j.patch });
  const engine = await Engine.create(canvas, settings, undefined, backend);
  await engine.load(settings, j.env ?? preset.env ?? []);
  const { sim } = engine;
  const [w, h] = [sim.width, sim.height];
  // The engine lowers a grid that does not fit its memory. Such a run would answer another question.
  if (settings.lattice?.[0] !== w) throw new Error(`the grid is ${w} x ${h}`);
  const sites = () => (sim as unknown as { sites: FlowSites }).sites;
  const log = [JSON.stringify({ name: j.name, w, h, agents: sim.agents })];
  const write = (row: object) => {
    log.push(JSON.stringify({ step: sim.step, ...row }));
    return save(`${OUT}runs/${j.name}.jsonl`, `${log.join('\n')}\n`, false);
  };

  const time = async () => {
    const all: number[] = [];
    for (let k = 0; k < 8; k++) {
      const t = performance.now();
      for (let i = 0; i < 5; i++) sim.run(10);
      await sim.finish();
      all.push((performance.now() - t) / 50);
    }
    return +all.sort((a, b) => a - b)[4]!.toFixed(2);
  };
  const count = async () => {
    let [alive, onWay] = [0, 0]; // onWay: starved agents on their way back
    for (const a of await sim.readAgents())
      if (a.bits & 4) alive++;
      else if (a.heading < 0) onWay++;
    return { alive, onWay, ...network(await sim.readFlow(), w, h, sites()) };
  };
  const picture = async () => {
    const view = { center: [w / 2, h / 2] as [number, number], scale: Math.max(w, h) / 1080 };
    const [pw, ph] = [Math.round(w / view.scale), Math.round(h / view.scale)];
    const levels = await backend.settle(sim, engine.settings);
    const img = await backend.capture(sim, engine.settings, view, pw, ph, levels);
    const c = new OffscreenCanvas(img.width, img.height);
    c.getContext('2d')?.putImageData(img, 0, 0);
    const jpg = await c.convertToBlob({ type: 'image/jpeg', quality: 0.93 });
    await save(`${OUT}pics/${j.name}-${sim.step}.jpg`, b64(new Uint8Array(await jpg.arrayBuffer())), true);
  };
  /** Four bytes per cell for measure.c: the flow memory and the supply (their logs from 1e-4 to 1), the trail, the food. */
  const map = async () => {
    const [flow, trail] = [await sim.readFlow(), await sim.readTrail()];
    const log4 = (v: number) => Math.min(255, Math.max(0, ((Math.log10(Math.max(1e-4, v)) + 4) / 4) * 255));
    const out = Uint8Array.from({ length: w * h * 4 }, (_, i) => {
      const c = i - (i % 4);
      const supply = flow[c + 3]!;
      return [log4(flow[c]!), supply > 0 ? 255 : log4(-supply), Math.min(255, trail[c]! * 8), 0][i % 4]!;
    });
    for (const [i, s] of sites().list.entries())
      for (const c of sites().cells.subarray(s.offset, s.offset + s.count)) if (c < w * h) out[c * 4 + 3] = i + 1;
    await save(`${OUT}tmp/${j.name}-${String(sim.step).padStart(5, '0')}.bin`, b64(out), true);
  };
  /** The trail and the flow memory of the tubes, two cells of the grid in one of the dump. */
  const dump = async () => {
    const [flow, trail] = [await sim.readFlow(), await sim.readTrail()];
    const [dw, dh] = [w / 2, h / 2];
    const [t, d] = [new Float32Array(dw * dh), new Float32Array(dw * dh)];
    for (let c = 0; c < w * h; c++) {
      const to = Math.floor(c / w / 2) * dw + ((c % w) >> 1);
      t[to]! += trail[c * 4]! / 4;
      if (flow[c * 4 + 1]! >= FLOW.bodyLow) d[to] = Math.max(d[to]!, flow[c * 4]!);
    }
    for (const [name, a] of [
      ['trail', t],
      ['D', d],
    ] as const)
      // prettier-ignore
      await save(`${OUT}tmp/${j.name}-${name}-${sim.step}.f32.b64`, b64(new Uint8Array(a.buffer)), false);
  };

  const stops = [...(j.pics ?? []), ...(j.maps ?? []), ...(j.dumps ?? []), ...(j.times ?? [])];
  stops.push(...(j.tools ?? []).map((t) => t.step), j.until);
  const touched = new Map<number, number>();
  while (sim.step < j.until) {
    const step = sim.step;
    const first = Math.min(...touched.values());
    if (touched.size === sites().list.length || (j.reach && step >= first + j.reach)) break;
    if (j.times?.includes(step)) {
      await write({ ms: await time() });
      continue;
    }
    for (const t of j.tools ?? []) {
      if (t.step !== step) continue;
      const at: [number, number] = [w * (0.5 + t.at[0]), h * (0.5 + t.at[1])];
      engine.paint({ kind: t.kind, from: at, to: at, radius: t.r * Math.min(w, h) });
      (engine as unknown as { flushEnv(): void }).flushEnv();
    }
    const gaps = stops.filter((s) => s > step).map((s) => s - step);
    sim.run(Math.min(j.reach ? 10 - (step % 10) : 16, j.every - (step % j.every), ...gaps));
    await sim.finish();
    if (j.reach) {
      const flow = await sim.readFlow();
      for (const [i, s] of sites().list.entries()) {
        const cells = sites().cells.subarray(s.offset, s.offset + s.count);
        if (touched.has(i) || !cells.some((c) => flow[c * 4 + 1]! >= FLOW.bodyLow)) continue;
        touched.set(i, sim.step);
        await write({ touched: i });
      }
    }
    if (sim.step % j.every === 0) await write(await count());
    if (j.pics?.includes(sim.step)) await picture();
    if (j.maps?.includes(sim.step)) await map();
    if (j.dumps?.includes(sim.step)) await dump();
  }
  engine.destroy();
  backend.destroy();
}

it('runs the job', async () => {
  if (JOB) await run(JOB);
}, 36_000_000);
