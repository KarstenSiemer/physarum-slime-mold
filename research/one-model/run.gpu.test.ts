// Runs any scene in the real engine, with its model of today or with the joined model, and writes counts, dumps and pictures.
// Not a test of the app. run.sh starts it with one job (README.md). It is made from research/joined-rules/run.gpu.test.ts.
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../src/engine/engine';
import { fromShape, strokeOn } from '../../src/engine/environment';
import { FLOW } from '../../src/engine/flow';
import { WebGl2Backend } from '../../src/engine/gl/backend';
import { bodyOf } from '../../src/engine/joined';
import { AgentToolKind } from '../../src/engine/pack';
import type { FlowSites } from '../../src/engine/sites';
import { plasmLevels } from '../../src/engine/slime';
import type { Backend, Stroke } from '../../src/engine/types';
import { WebGpuBackend } from '../../src/engine/webgpu';
import { FOOD_START, type Settings } from '../../src/model/params';
import { joined, today } from './joined';

export interface Job {
  /** A scene of presets.ts or a layout of layouts.ts. */
  scene: string;
  model: 'today' | 'joined';
  seeds: number[];
  until: number;
  /** Steps between two lines of the log. */
  every: number;
  /** Steps with a dump for the measures, and with a picture. */
  dumps: number[];
  pics: number[];
  /** Watch which food is reached first, and stop so many steps after the first one or when all are reached. */
  touch?: number;
  /** A dump where a run with `touch` stops. */
  end?: boolean;
  /** A test of the model itself. A verdict on a scene has none. */
  patch?: Partial<Settings>;
  /** Added to the name of the run. */
  tag?: string;
  kind?: 'webgpu' | 'webgl2';
  /** More drops of the first strain at the start, on these foods of the scene. Each is a drop as the start on food makes it. */
  drops?: number[];
  /** Strokes at a step. `at`: shares of the short side from the middle; `r`: a share of the short side. */
  tools?: { step: number; kind: Stroke['kind']; at: [number, number]; to?: [number, number]; r: number }[];
}

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const JOB = JSON.parse(env.VITE_OM_JOB ?? 'null') as Job | null;
const OUT = `${env.VITE_OUT ?? 'research/one-model/out/base'}/`;
const { save } = commands as unknown as { save: (path: string, text: string, binary: boolean) => Promise<void> };

const b64 = (bytes: Uint8Array) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
const zip = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(
    await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
  );

/** The connected pieces (8 neighbours) of the cells of `mask`: a number from 1 for each cell, and the size of each. */
function pieces(mask: Uint8Array, w: number, h: number) {
  const piece = new Int32Array(w * h);
  const sizes = [0];
  const stack: number[] = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || piece[s]) continue;
    const id = sizes.length;
    let count = 0;
    piece[s] = id;
    stack.push(s);
    for (let c = stack.pop(); c !== undefined; c = stack.pop()) {
      count++;
      const [x, y] = [c % w, Math.floor(c / w)];
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++)
        for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
          const o = v * w + u;
          if (!mask[o] || piece[o]) continue;
          piece[o] = id;
          stack.push(o);
        }
    }
    sizes.push(count);
  }
  return { piece, sizes };
}

async function run(j: Job, seed: number) {
  const scene = (j.model === 'joined' ? joined : today)(j.scene, { ...j.patch, seed });
  const { settings } = scene;
  const name = `${j.scene}-${j.model}${j.tag ? `-${j.tag}` : ''}-s${String(seed)}`;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1280, 800];
  const backend: Backend = j.kind === 'webgl2' ? WebGl2Backend.create(canvas) : await WebGpuBackend.create(canvas);
  const engine = await Engine.create(canvas, settings, undefined, backend);
  await engine.load(settings, scene.env);
  const { sim } = engine;
  const [w, h] = [sim.width, sim.height];
  // The engine lowers a grid that does not fit its memory. Such a run would answer another question.
  if (settings.lattice && (settings.lattice[0] !== w || settings.lattice[1] !== h))
    throw new Error(`the grid is ${String(w)} x ${String(h)}, not ${settings.lattice.join(' x ')}`);
  for (const i of j.drops ?? []) {
    const at = strokeOn(fromShape(scene.env.filter((e) => e.kind === 'food')[i]!, settings.boundary), w, h);
    if (!at) throw new Error(`no food ${String(i)}`);
    const [x, y] = at.from;
    const radius = Math.sqrt((2 * FOOD_START) / Math.PI);
    sim.run(1, {
      kind: AgentToolKind.inoculate,
      x,
      y,
      radius,
      strain: 0,
      revive: Math.min(1, FOOD_START / sim.agents),
    });
  }
  const strains = settings.strains.length;
  const low = plasmLevels(settings);
  const start = performance.now();
  const log = [
    JSON.stringify({
      name,
      scene: j.scene,
      model: j.model,
      seed,
      backend: backend.kind,
      w,
      h,
      boundary: settings.boundary,
      flow: settings.flow,
      strains,
      low,
      capacity: sim.agents,
      supplyReach: settings.supplyReach,
      patch: j.patch ?? {},
    }),
  ];
  const write = (row: object) => {
    log.push(JSON.stringify({ step: sim.step, ...row }));
    return save(`${OUT}runs/${name}.jsonl`, `${log.join('\n')}\n`, false);
  };

  // The foods as the engine sees them (at most 256), and where the colony starts.
  const sites = () => (sim as unknown as { sites: FlowSites }).sites;
  const cellsOf = (i: number) => {
    const s = sites().list[i];
    return s ? sites().cells.subarray(s.offset, s.offset + s.count) : new Uint32Array();
  };
  const first = scene.env.find((e) => e.kind === 'start') ?? scene.env.find((e) => e.kind === 'food');
  const home = first ? strokeOn(fromShape(first, settings.boundary), w, h)?.from : undefined;

  /** Per strain the cells that hold a tube: the tube body of the engine, or without the flow the trail of its low level. */
  const tubes = async (): Promise<Uint8Array[]> => {
    const trail = settings.flow ? undefined : await sim.readTrail();
    const out: Uint8Array[] = [];
    for (let k = 0; k < strains; k++) {
      const mask = new Uint8Array(w * h);
      const flow = trail ? undefined : await sim.readFlow(k);
      if (trail) for (let c = 0; c < mask.length; c++) mask[c] = Number(trail[c * 4 + k]! >= low[k]!);
      if (flow?.length) for (let c = 0; c < mask.length; c++) mask[c] = Number(flow[c * 4 + 1]! >= FLOW.bodyLow);
      out.push(mask);
    }
    return out;
  };
  /** One entry per strain: living agents, tube cells, foods under a tube, the most foods in one piece, the share in other pieces. */
  const count = async () => {
    const alive = await sim.alive();
    const rows = (await tubes()).map((mask) => {
      const { piece, sizes } = pieces(mask, w, h);
      const at = new Map<number, number>();
      let covered = 0;
      for (let i = 0; i < sites().list.length; i++) {
        const own = new Set([...cellsOf(i)].map((c) => piece[c]!).filter((p) => p > 0));
        if (own.size > 0) covered++;
        for (const p of own) at.set(p, (at.get(p) ?? 0) + 1);
      }
      const [main = 0, joinedFoods = 0] = [...at].sort((a, b) => b[1] - a[1])[0] ?? [];
      const tube = sizes.reduce((a, b) => a + b, 0);
      const body = main > 0 ? sizes[main]! : Math.max(...sizes);
      return { tube, covered, joined: joinedFoods, loose: +(1 - body / Math.max(1, tube)).toFixed(4) };
    });
    const only = <K extends 'tube' | 'covered' | 'joined' | 'loose'>(k: K) =>
      strains === 1 ? rows[0]![k] : rows.map((r) => r[k]);
    return {
      alive: strains === 1 ? alive[0] : alive,
      tube: only('tube'),
      covered: only('covered'),
      joined: only('joined'),
      loose: only('loose'),
      s: Math.round((performance.now() - start) / 1000),
    };
  };
  const picture = async () => {
    // The look Gel relief for every run, so that the pictures of both models compare.
    const look: Settings = {
      ...engine.settings,
      ...({ style: 'gel', clearGel: 1, fineTraces: 1, relief: 1, bloom: 0.3 } as const),
      ...{ showTubes: false, showSlime: false, showScent: false, showFront: false },
    };
    const view = { center: [w / 2, h / 2] as [number, number], scale: Math.max(w, h) / 720 };
    const [pw, ph] = [Math.round(w / view.scale), Math.round(h / view.scale)];
    const levels = await backend.settle(sim, look);
    const img = await backend.capture(sim, look, view, pw, ph, levels);
    const c = new OffscreenCanvas(img.width, img.height);
    c.getContext('2d')?.putImageData(img, 0, 0);
    const jpg = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    await save(
      `${OUT}pics/${name}-${String(sim.step).padStart(6, '0')}.jpg`,
      b64(new Uint8Array(await jpg.arrayBuffer())),
      true,
    );
  };
  /**
   * The state for the measures, one byte per cell and plane, zipped (dump.ts reads it): per strain the trail (20 times its
   * root), the tube body (255 = 1; 13 and more is a tube), the flow memory (255 = 1), and the living agents.
   */
  const dump = async () => {
    const n = w * h;
    const trail = await sim.readTrail();
    const planes: Uint8Array[] = [];
    const agents = Array.from({ length: strains }, () => new Uint8Array(n));
    let onWay = 0;
    for (const a of await sim.readAgents()) {
      if (a.bits & 4) {
        const own = agents[a.bits & 3];
        const c = Math.min(h - 1, Math.floor(a.y)) * w + Math.min(w - 1, Math.floor(a.x));
        if (own && own[c]! < 255) own[c]!++;
      } else if (a.heading < 0 && settings.trailGrowth > 0) onWay++;
    }
    for (let k = 0; k < strains; k++) {
      const flow = settings.flow ? await sim.readFlow(k) : new Float32Array();
      const [t, b, d] = [new Uint8Array(n), new Uint8Array(n), new Uint8Array(n)];
      for (let c = 0; c < n; c++) {
        t[c] = Math.min(255, Math.round(20 * Math.sqrt(trail[c * 4 + k]!)));
        if (!flow.length) continue;
        // With the joined rules the lane holds the age of the wall too (ADR 0143).
        const body = bodyOf(flow[c * 4 + 1]!);
        b[c] =
          body >= FLOW.bodyLow
            ? Math.min(255, Math.max(13, Math.round(body * 255)))
            : Math.min(12, Math.round(body * 255));
        d[c] = Math.min(255, Math.max(0, Math.round(flow[c * 4]! * 255)));
      }
      planes.push(t, b, d, agents[k]!);
    }
    const head = new TextEncoder().encode(`${log[0]!.slice(0, -1)},"step":${String(sim.step)}}`);
    const out = new Uint8Array(4 + head.length + planes.length * n);
    new DataView(out.buffer).setUint32(0, head.length, true);
    out.set(head, 4);
    for (const [i, p] of planes.entries()) out.set(p, 4 + head.length + i * n);
    await save(`${OUT}dumps/${name}-${String(sim.step).padStart(6, '0')}.gz`, b64(await zip(out)), true);
    return onWay;
  };

  /**
   * The foods that a tube reaches which hangs together with the start (or, when the start is empty, with the largest piece),
   * and whether any tube is near a food that is not reached.
   */
  const reached = async (touched: Map<number, number>) => {
    const mask = (await tubes())[0]!;
    const { piece, sizes } = pieces(mask, w, h);
    let body = 0;
    if (home) {
      const at = new Map<number, number>();
      for (let y = Math.floor(home[1]) - 12; y <= home[1] + 12; y++)
        for (let x = Math.floor(home[0]) - 12; x <= home[0] + 12; x++) {
          const p = x >= 0 && y >= 0 && x < w && y < h ? piece[y * w + x]! : 0;
          if (p) at.set(p, (at.get(p) ?? 0) + 1);
        }
      body = [...at].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
    }
    if (!body) body = sizes.indexOf(Math.max(...sizes));
    const found: number[] = [];
    let near = false;
    for (const [i, s] of sites().list.entries()) {
      if (touched.has(i)) continue;
      const cells = cellsOf(i);
      if (body > 0 && cells.some((c) => piece[c] === body)) found.push(i);
      const r = Math.sqrt(cells.length / Math.PI) + 40;
      for (let y = Math.max(0, Math.floor(s.y - r)); y <= Math.min(h - 1, s.y + r) && !near; y += 2)
        for (let x = Math.max(0, Math.floor(s.x - r)); x <= Math.min(w - 1, s.x + r); x += 2)
          if (piece[y * w + x] === body && body > 0) {
            near = true;
            break;
          }
    }
    return { found, near };
  };

  const stops = [...j.pics, ...j.dumps, ...(j.tools ?? []).map((t) => t.step), j.until];
  const touched = new Map<number, number>();
  let near = false;
  while (sim.step < j.until) {
    const step = sim.step;
    const early = [...touched.values()].filter((t) => t > 0);
    if (j.touch !== undefined && (touched.size === sites().list.length || step >= Math.min(...early) + j.touch)) break;
    for (const t of j.tools ?? []) {
      if (t.step !== step) continue;
      const on = ([x, y]: [number, number]): [number, number] => [
        w / 2 + x * Math.min(w, h),
        h / 2 + y * Math.min(w, h),
      ];
      engine.paint({ kind: t.kind, from: on(t.at), to: on(t.to ?? t.at), radius: t.r * Math.min(w, h) });
      (engine as unknown as { flushEnv(): void }).flushEnv();
    }
    const gaps = stops.filter((s) => s > step).map((s) => s - step);
    const watch = j.touch === undefined ? 16 : near ? 1 : 10 - (step % 10);
    sim.run(Math.min(watch, j.every - (step % j.every), ...gaps));
    await sim.finish();
    if (j.touch !== undefined) {
      const look = await reached(touched);
      ({ near } = look);
      for (const i of look.found) {
        // The food that the colony starts on is no choice.
        touched.set(i, sim.step <= 10 ? 0 : sim.step);
        const s = sites().list[i]!;
        await write({ touched: i, at: [s.x, s.y], side: s.x < w / 2 ? 'left' : 'right' });
      }
    }
    if (sim.step % j.every === 0) await write(await count());
    if (j.pics.includes(sim.step)) await picture();
    if (j.dumps.includes(sim.step)) {
      const onWay = await dump();
      if (onWay) await write({ onWay });
    }
  }
  // A run that stopped early has a last picture too.
  if (j.touch !== undefined && !j.pics.includes(sim.step)) {
    await write(await count());
    await picture();
    if (j.end) await dump();
  }
  engine.destroy();
  backend.destroy();
}

it('runs the job', async () => {
  for (const seed of JOB?.seeds ?? []) if (JOB) await run(JOB, seed);
}, 36_000_000);
