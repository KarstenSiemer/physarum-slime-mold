// One step of the engine with the rim rules against the same step on the CPU, agent by agent and cell by cell.
// Not a test of the app. Run: npx vitest run --config research/worlds/joined/vitest.config.ts research/worlds/joined/step.gpu.test.ts
// - `closed-rim` on 512 x 512 cells: every agent's place and heading, and the trail.
// - `foraging-maze` with shared cells, the flow and rule G (walls, senses first): the trail, from the moves that the
//   engine counted and the headings of the agents that moved.
import { expect, it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../../src/engine/engine';
import { FLOW } from '../../../src/engine/flow';
import type { Simulation } from '../../../src/engine/sim';
import { WebGpuBackend } from '../../../src/engine/webgpu';
import { constrain } from '../../../src/model/params';
import { presetById } from '../../../src/model/presets';
import { patchWgsl } from './births';
import { RIM } from './maps';
import { RimHooks, rimMaps, sumTrail } from './rim';

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const { save } = commands as unknown as { save: (path: string, text: string, binary: boolean) => Promise<void> };
const G = { chance: 0.01, lo: 0.15, hi: 6 };
let growing = false;
const hooks = new RimHooks(
  () => RIM,
  (code) => patchWgsl(code, growing ? G : undefined),
);
const TAU = 2 * Math.PI;
const pcg = (v: number) => {
  const s = (Math.imul(v, 747796405) + 2891336453) >>> 0;
  const w = Math.imul((s >>> ((s >>> 28) + 4)) ^ s, 277803737) >>> 0;
  return ((w >>> 22) ^ w) >>> 0;
};
const near = (a: number, b: number) => Math.abs(a - b);

async function check(scene: string, at: number) {
  growing = scene !== 'closed-rim';
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [640, 400];
  const preset = presetById(scene)!;
  const base = preset.settings();
  const thick = presetById('closed-rim')!.settings().strains[0]!;
  const settings = constrain({
    ...base,
    seed: 3,
    ...(growing
      ? {
          collisions: false,
          capacity: 2.4,
          flowStrength: 24,
          growth: false,
          strains: base.strains.map((s) => ({ ...s, ...thick, food: s.food })),
        }
      : { lattice: [512, 512] as [number, number] }),
  });
  if (growing) Object.assign(FLOW, { death: 0.15 });
  const backend = await WebGpuBackend.create(canvas);
  const engine = await Engine.create(canvas, settings, undefined, backend);
  await engine.load(settings, preset.env ?? []);
  const sim = engine.sim as unknown as Simulation;
  const [w, h] = [sim.width, sim.height];
  const maps = await rimMaps(engine, RIM);
  hooks.attach(sim);
  const one = new Float32Array(w * h);
  while (sim.step < at) {
    maps.update(sumTrail(await sim.readTrail(), 1, one));
    hooks.upload(maps);
    sim.run(10);
  }
  maps.update(sumTrail(await sim.readTrail(), 1, one));
  hooks.upload(maps);
  const [T, before, step] = [await sim.readTrail(), await sim.readAgents(), sim.step];
  const env = await sim.readEnv();
  sim.run(1);
  const [T2, after, counts] = [await sim.readTrail(), await sim.readAgents(), await sim.readCounts()];
  const s = engine.settings.strains[0]!;
  const first = engine.settings.stepOrder === 'sense-first';
  const wrap = engine.settings.boundary === 'wrap';
  const m = maps.out;
  const cell = (x: number, y: number) => ((Math.floor(y) + 4 * h) % h) * w + ((Math.floor(x) + 4 * w) % w);
  const t = (x: number, y: number) => T[cell(x, y) * 4]!;
  const [sa, ra] = [(s.sensorAngle * Math.PI) / 180, (s.rotationAngle * Math.PI) / 180];
  const thickness = (x: number, y: number, a: number) =>
    Math.min(1, t(x + s.lookAhead * Math.cos(a), y + s.lookAhead * Math.sin(a)) / s.thickTrail);
  const lost = new Float64Array(w * h);
  const n = new Float64Array(w * h);
  let [same, off, turned, slower, starved] = [0, 0, 0, 0, 0];
  for (let i = 0; i < before.length; i++) {
    const [a, b] = [before[i]!, after[i]!];
    if (!(a.bits & 4) || !(b.bits & 4)) continue;
    const c = cell(a.x, a.y);
    if (!growing) {
      let r = pcg((i ^ pcg((step ^ pcg((engine.settings.seed ^ 0) >>> 0)) >>> 0)) >>> 0);
      const rand = () => {
        r = pcg(r);
        return (r >>> 8) / 16777216;
      };
      let q = a.heading;
      const so = s.sensorOffset + s.sensorAdd * thickness(a.x, a.y, q) ** 3;
      const [f, l, g] = [0, -sa, sa].map((d) => t(a.x + so * Math.cos(q + d), a.y + so * Math.sin(q + d))) as [
        number,
        number,
        number,
      ];
      if (f > l && f > g) q += 0;
      else if (f < l && f < g) q += rand() < 0.5 ? ra : -ra;
      else if (l < g) q += ra;
      else if (g < l) q -= ra;
      if (rand() < s.randomTurn) q = rand() * TAU;
      const [ux, uy, d, pace] = [m[c * 4]!, m[c * 4 + 1]!, m[c * 4 + 2]!, m[c * 4 + 3]!];
      const full = T[c * 4]! > RIM.tm && d >= RIM.td ? Math.min(1, (d - RIM.td) / RIM.tw) : 0;
      if (full > 0 && Math.cos(q) * ux + Math.sin(q) * uy < 0 && rand() < RIM.tr * full) {
        q += Math.PI;
        turned++;
      }
      const long =
        Math.min((s.stepSize + s.stepAdd * thickness(a.x, a.y, q)) * (1 + s.stepNoise * (2 * rand() - 1)), 8) * pace;
      if (pace !== 1) slower++;
      const [x, y] = [a.x + long * Math.cos(q), a.y + long * Math.sin(q)];
      const [dx, dy] = [near((x + w) % w, b.x), near((y + h) % h, b.y)];
      if (Math.min(dx, w - dx) < 2e-3 && Math.min(dy, h - dy) < 2e-3) same++;
      else off++;
    }
    // Rule 2, from where the agent went. A blocked agent stays in its place and lays nothing.
    if (a.x === b.x && a.y === b.y) continue;
    const e = cell(b.x, b.y);
    n[e]!++;
    const out = Math.hypot(m[e * 4]!, m[e * 4 + 1]!);
    if (out > 0) {
      const along = Math.max(
        0,
        (RIM.ca - Math.abs(Math.cos(b.heading) * m[e * 4]! + Math.sin(b.heading) * m[e * 4 + 1]!)) / RIM.ca,
      );
      const v = along * Math.min(1, Math.max(0, (T[e * 4]! - RIM.dt) / (0.5 * RIM.dt)));
      lost[e]! += v;
      if (v > 0) starved++;
    }
  }
  // The deposits, then rule 4: moving first the mean and the decay come before them, sensing first after them.
  const keep = 1 - s.decay;
  const wall = (c: number) => env[c * 4]! >= 128;
  const laid = new Float64Array(w * h);
  let miscount = 0;
  for (let c = 0; c < w * h; c++) {
    if (n[c] !== counts[c * 4]) miscount++;
    if (n[c]! > 0)
      laid[c] =
        (n[c]! <= 1 ? n[c]! : Math.sqrt(Math.min(n[c]!, s.crowdLimit))) * s.deposit * (1 - (RIM.da * lost[c]!) / n[c]!);
  }
  const side = (RIM.kv - 4 * RIM.kk) / 2;
  let [worst, most, sum, want] = [0, 0, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = y * w + x;
      let v = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!wrap && (x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h)) continue;
          const e = cell(x + dx, y + dy);
          if (wall(e)) continue;
          v += (T[e * 4]! + (first ? laid[e]! : 0)) * (dx && dy ? RIM.kk : dx || dy ? side : 1 - 4 * (RIM.kk + side));
        }
      v = wall(c) ? 0 : v * keep + (first ? 0 : laid[c]!);
      // Cells whose count of moves differs from the CPU's (an agent born where another left) are apart.
      if (n[c] === counts[c * 4]) worst = Math.max(worst, near(v, T2[c * 4]!));
      most = Math.max(most, T2[c * 4]!);
      sum += T2[c * 4]!;
      want += v;
    }
  engine.destroy();
  backend.destroy();
  return {
    scene,
    step,
    first,
    wrap,
    agents: before.length,
    same,
    off,
    turned,
    slower,
    starved,
    miscount,
    worst,
    most,
    sum,
    want,
  };
}

it('makes the step of the CPU', async () => {
  const a = await check('closed-rim', 600);

  const b = await check('foraging-maze', 1500);
  await save(
    `${env.VITE_OUT ?? 'research/worlds/out/joined'}/step.jsonl`,
    [a, b].map((r) => JSON.stringify(r)).join('\n') + '\n',
    false,
  );
  expect(a.off / a.same).toBeLessThan(1e-3);
  expect(near(a.sum, a.want) / a.want).toBeLessThan(1e-4);
  expect(near(b.sum, b.want) / b.want).toBeLessThan(1e-3);
}, 600_000);
