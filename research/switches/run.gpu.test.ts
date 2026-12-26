// Runs the scenes with light switches in the real engine and counts what lives in the light and behind it. Not a test of
// the app. go.sh starts it with a list of jobs.ts.
//
// Every 10 steps it reads the agents and the trail. `lit`: living agents on lit cells of the channels. `behind`: living
// agents on dark cells of the channels that no dark way joins to the battery. `passed`: agents that went into a lit
// patch on one side and out on the other one, followed by their ids. The lamps are those of the app (model/wire.ts).
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../src/engine/engine';
import { FLOW } from '../../src/engine/flow';
import { AgentToolKind } from '../../src/engine/pack';
import { WebGl2Backend } from '../../src/engine/gl/backend';
import type { Backend } from '../../src/engine/types';
import { WebGpuBackend } from '../../src/engine/webgpu';
import {
  circuitOf,
  circuitShapes,
  discsOf,
  isLit,
  keptAtStart,
  keptFor,
  planOf,
  SIZE,
  type CircuitId,
} from '../../src/model/circuits';
import { constrain, type Settings, type Strain } from '../../src/model/params';
import { presetById, type EnvShape } from '../../src/model/presets';
import { EVERY, freshRun, groundOf, LEVEL, next, read, switched } from '../../src/model/wire';
import { glsl, wgsl, type Rules } from './rules';

export interface Job {
  name: string;
  scene: CircuitId;
  kind?: 'webgpu' | 'webgl2';
  seed: number;
  /** From which step on the switches are in which row. The first entry is step 0. */
  plan: [number, string][];
  until: number;
  pics?: number[];
  patch?: Partial<Settings>;
  strain?: Partial<Strain>;
  flow?: Record<string, number>;
  rules?: Rules;
  /** Walls in the place of the light. */
  walls?: boolean;
  /** The lamps are no food: the battery is the only one. */
  bare?: boolean;
  /** The tool Cut, held for 10 steps at a place of the plan from each of these steps on. */
  cuts?: { step: number; at: [number, number]; radius: number }[];
}

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const JOBS = JSON.parse(env.VITE_SW_JOBS ?? '[]') as Job[];
const OUT = `${env.VITE_OUT ?? 'research/worlds/out/switches'}/`;
const APP = { ...FLOW };
const { save } = commands as unknown as { save: (path: string, text: string, binary: boolean) => Promise<void> };

let rules: Rules = {};
// eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own `this` below
const make = GPUDevice.prototype.createShaderModule;
GPUDevice.prototype.createShaderModule = function (d) {
  return make.call(this, { ...d, code: wgsl(d.code, rules) });
};
// eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own `this` below
const source = WebGL2RenderingContext.prototype.shaderSource;
WebGL2RenderingContext.prototype.shaderSource = function (shader, text) {
  source.call(this, shader, glsl(text, rules));
};

function b64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) parts.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  return btoa(parts.join(''));
}

async function run(j: Job) {
  const t0 = performance.now();
  rules = j.rules ?? {};
  Object.assign(FLOW, APP, j.flow ?? {});
  const c = circuitOf(j.scene);
  const plan = planOf(c);
  const preset = presetById(j.scene)!;
  const scale = Math.min(5, 1500 / plan.lattice[0]);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [Math.round(plan.lattice[0] * scale), Math.round(plan.lattice[1] * scale)];
  const backend: Backend = j.kind === 'webgl2' ? WebGl2Backend.create(canvas) : await WebGpuBackend.create(canvas);
  const errors: string[] = [];
  if (backend instanceof WebGpuBackend)
    backend.gpu.device.addEventListener('uncapturederror', (e) => errors.push(e.error.message.slice(0, 600)));
  const base = preset.settings();
  const settings = constrain({
    ...base,
    seed: j.seed,
    ...j.patch,
    strains: base.strains.map((st) => ({ ...st, ...j.strain })),
  });
  const engine = await Engine.create(canvas, settings, undefined, backend);
  const shapes = (row: string): EnvShape[] => {
    const kept = keptFor(c, keptAtStart(c), row);
    return (
      circuitShapes(c)
        // Since ADR 0132 the list holds no food on a lamp.
        .filter((e, i) => kept[i] && !(j.bare && i > plan.patches.length && e.kind === 'food'))
        .map((s, i) => (j.walls && i < plan.patches.filter((p) => isLit(p, row)).length ? { ...s, kind: 'wall' } : s))
    );
  };
  let row = j.plan[0]![1];
  await engine.load(settings, shapes(row));
  engine.fitView();
  const { sim } = engine;
  const [w, h] = [sim.width, sim.height];
  if (w !== plan.lattice[0] || h !== plan.lattice[1]) throw new Error(`grid ${w} x ${h}`);
  const st = settings.strains[0]!;
  const level = (LEVEL * st.deposit) / st.decay;
  const discs = discsOf(c, [w, h], 'box');

  // The places of a row: 0 outside, 1 dark and joined to the battery, 2 lit, 3 dark and cut off.
  const places = async () => {
    const bytes = await sim.readEnv();
    if (j.walls)
      // The ground as if light lay there: the walls of the patches count as lit channel.
      for (const p of plan.patches)
        if (isLit(p, row)) {
          const flat = p.stroke[1] === p.stroke[3];
          const [a, b] = flat ? [SIZE.patch / 2, 8] : [8, SIZE.patch / 2];
          for (let y = Math.ceil(p.at[1] - b); y < p.at[1] + b; y++)
            for (let x = Math.ceil(p.at[0] - a); x < p.at[0] + a; x++) {
              bytes[(y * w + x) * 4] = 0;
              bytes[(y * w + x) * 4 + 2] = 255;
            }
        }
    const ground = groundOf(bytes, w, h, discs, settings.lightShuts);
    const place = new Uint8Array(w * h);
    const size = [0, 0, 0, 0];
    for (let i = 0; i < place.length; i++) {
      place[i] = !ground.channel[i] ? 0 : ground.way[i] ? 1 : ground.light[i]! >= 128 ? 2 : 3;
      size[place[i]!]!++;
    }
    return { ground, place, size };
  };
  let { ground, place, size } = await places();
  const rows: string[] = [];
  const log = (o: object) => rows.push(JSON.stringify(o));
  log({ name: j.name, w, h, agents: sim.agents, size, job: j });

  const shoot = async (style: 'gel' | 'agents') => {
    const levels = await backend.settle(sim, engine.settings);
    const view = { center: [w / 2, h / 2] as [number, number], scale: 1 / scale };
    const img = await backend.capture(sim, { ...engine.settings, style }, view, canvas.width, canvas.height, levels);
    const o = new OffscreenCanvas(img.width, img.height);
    const g = o.getContext('2d')!;
    g.putImageData(img, 0, 0);
    // A frame around each patch, and the lamps: yellow while on in the app, grey while off.
    g.lineWidth = 3;
    for (const p of plan.patches) {
      const flat = p.stroke[1] === p.stroke[3];
      const [a, b] = flat ? [SIZE.patch / 2, SIZE.width / 2] : [SIZE.width / 2, SIZE.patch / 2];
      g.strokeStyle = isLit(p, row) ? '#5aa9ff' : '#3a4a3a';
      g.setLineDash(isLit(p, row) ? [] : [6, 8]);
      g.strokeRect((p.at[0] - a) * scale, (p.at[1] - b) * scale, 2 * a * scale, 2 * b * scale);
    }
    g.setLineDash([]);
    g.lineWidth = 5;
    for (const [i, [x, y]] of plan.lamps.entries()) {
      g.strokeStyle = app.lamps[i]!.on ? '#ffd23f' : '#8a8a8a';
      g.beginPath();
      g.arc(x * scale, y * scale, 8 * scale, 0, 7);
      g.stroke();
    }
    const jpg = await o.convertToBlob({ type: 'image/jpeg', quality: 0.93 });
    await save(
      `${OUT}pics/${j.name}-${String(sim.step).padStart(5, '0')}-${style}.jpg`,
      b64(new Uint8Array(await jpg.arrayBuffer())),
      true,
    );
  };

  let app = freshRun(c.lamps.length);
  /** Per agent id: the side of the patch where it went in, and its last place. */
  const walks = new Map<number, { patch: number; side: number }>();
  const last = new Map<number, [number, number]>();
  let passed = 0;
  const inPatch = (x: number, y: number): [number, number] | undefined => {
    for (const [i, p] of plan.patches.entries()) {
      if (!isLit(p, row)) continue;
      const flat = p.stroke[1] === p.stroke[3];
      const [u, v] = flat ? [x - p.at[0], y - p.at[1]] : [y - p.at[1], x - p.at[0]];
      if (Math.abs(u) < SIZE.patch / 2 && Math.abs(v) < SIZE.width / 2) return [i, Math.sign(u)];
    }
    return undefined;
  };
  let turn = 0;
  let n = [0, 0, 0, 0];
  while (sim.step < j.until) {
    const change = j.plan[turn + 1];
    if (change?.[0] === sim.step) {
      turn++;
      row = change[1];
      engine.swap(shapes(row), 'box', []);
      app = switched(app, sim.step);
      ({ ground, place, size } = await places());
      walks.clear();
      log({ step: sim.step, turn: row, size });
    }
    // The load has made some steps already.
    const cut = j.cuts?.find((o) => o.step === sim.step);
    sim.run(
      EVERY - (sim.step % EVERY),
      cut && { kind: AgentToolKind.cut, x: cut.at[0], y: cut.at[1], radius: cut.radius, strain: 0, revive: 0 },
    );
    await sim.finish();
    const since = sim.step - j.plan[turn]![0];
    // Long after a change every other reading is enough. An agent needs 44 steps through a patch.
    if (since > 300 && sim.step % (2 * EVERY) !== 0) continue;
    const [agents, trail] = await Promise.all([
      sim.step % (2 * EVERY) === 0 ? sim.readAgents() : undefined,
      sim.strainTrail(0),
    ]);
    if (agents) n = [0, 0, 0, 0];
    for (const [id, a] of (agents ?? []).entries()) {
      if (!(a.bits & 4)) {
        walks.delete(id);
        last.delete(id);
        continue;
      }
      n[place[Math.min(h - 1, Math.floor(a.y)) * w + Math.min(w - 1, Math.floor(a.x))]!]!++;
      const was = last.get(id);
      last.set(id, [a.x, a.y]);
      // An agent that died and was born again elsewhere starts anew.
      if (was && Math.hypot(was[0] - a.x, was[1] - a.y) > 2 * EVERY * st.stepSize + 1) walks.delete(id);
      const now = inPatch(a.x, a.y);
      const walk = walks.get(id);
      if (now && walk?.patch !== now[0]) walks.set(id, { patch: now[0], side: now[1] });
      else if (!now && walk) {
        const p = plan.patches[walk.patch]!;
        const u = p.stroke[1] === p.stroke[3] ? a.x - p.at[0] : a.y - p.at[1];
        if (Math.sign(u) !== walk.side) passed++;
        walks.delete(id);
      }
    }
    const seen = [0, 0, 0, 0];
    for (let i = 0; i < place.length; i++) if (trail[i]! >= level) seen[place[i]!]!++;
    const found = read(ground, trail, level);
    app = next(app, found, c.table(row), sim.step);
    log({
      step: sim.step,
      row,
      way: n[1],
      lit: n[2],
      behind: n[3],
      wall: n[0],
      passed,
      gel: seen.slice(1).map((v, i) => +(v / Math.max(1, size[i + 1]!)).toFixed(3)),
      raw: found.lamps.map(Number).join(''),
      on: app.lamps.map((l) => Number(l.on)).join(''),
      want: c.table(row).map(Number).join(''),
      phase: app.phase,
      filled: +found.filled.toFixed(2),
    });
    if (j.pics?.includes(sim.step)) for (const style of ['gel', 'agents'] as const) await shoot(style);
    if (errors.length > 0) break;
  }
  log({ seconds: Math.round((performance.now() - t0) / 1000), errors });
  await save(`${OUT}runs/${j.name}.jsonl`, rows.join('\n') + '\n', false);
  engine.destroy();
  backend.destroy();
  if (errors.length > 0) throw new Error(`GPU errors in ${j.name}: ${errors.slice(0, 2).join(' | ')}`);
}

it('runs the jobs', async () => {
  for (const j of JOBS)
    await run(j).catch((e: unknown) => {
      throw new Error(`${j.name}: ${String(e)}`);
    });
}, 36_000_000);
