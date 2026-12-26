// The two rules of ADR 0132 on both backends, in Chromium with real GPU APIs (ADR 0010): light that shuts the way, and
// the supply from the foods. supply.test.ts tests the CPU copy of the supply that this file compares with.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import { FLOW, flowRoles, packFlow } from './flow';
import { flowStart, flowStep, type FlowGrid } from './flow-reference';
import { WebGl2Backend } from './gl/backend';
import { growthStep } from './growth-reference';
import { AgentToolKind } from './pack';
import { flowSites, type FoodStroke } from './sites';
import { supplyLoss } from './supply';
import type { AgentState, Backend, Sim, Stroke } from './types';
import { WebGpuBackend } from './webgpu';

const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};
const ALIVE = 4;
const [W, H] = [64, 48];
const living = (agents: readonly AgentState[]) => agents.filter((a) => (a.bits & ALIVE) !== 0);
const cell = (a: AgentState) => Math.floor(a.y) * W + Math.floor(a.x);

/** An extended scene with light as a door, in a box, with one agent per cell and no growth. */
const scene = (patch: Partial<Settings> = {}, strain: Partial<Settings['strains'][number]> = {}): Settings => ({
  ...defaultSettings(),
  model: 'extended',
  boundary: 'box',
  layout: 'empty',
  collisions: true,
  growth: false,
  lightShuts: true,
  lightGrowth: 0,
  seed: 7,
  strains: [{ ...defaultStrain(0), ...strain }],
  ...patch,
});
/** Growth that lets an agent divide beside others and never deletes one. */
const GROWS = { growth: true, growthEvery: 1, growthMin: 1, growthMax: 40, shrinkEvery: 0 };
const random = (seed: number) => {
  let r = seed;
  return () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
};

describe.each(Object.entries(BACKENDS))('the rules of the light switches on %s (ADR 0132)', (kind, create) => {
  let backend: Backend;
  const live: Sim[] = [];
  beforeAll(async () => {
    backend = await create(document.createElement('canvas'));
  }, 600_000);
  afterEach(() => {
    for (const s of live.splice(0)) s.destroy();
  });
  afterAll(() => {
    backend.destroy();
  });

  /** A simulation of `n` agents, all dead. */
  async function make(s: Settings, n = 1000) {
    const sim = await backend.createSim(s, W, H, n);
    live.push(sim);
    return sim;
  }
  /** Puts living agents onto a share of the cells that `where` allows, at most one on a cell; the rest stays dead. */
  function settle(sim: Sim, s: Settings, share: number, where: (x: number, y: number) => boolean, most = 900) {
    const rnd = random(11);
    let id = 0;
    for (let c = 0; c < W * H && id < most; c++) {
      const [x, y] = [c % W, Math.floor(c / W)];
      if (rnd() > share || !where(x, y)) continue;
      const [fx, fy] = [Math.fround(x + 0.05 + 0.9 * rnd()), Math.fround(y + 0.05 + 0.9 * rnd())];
      sim.writeAgent(id++, { x: fx, y: fy, heading: Math.fround(rnd() * 6.28), bits: ALIVE });
    }
    // The switch of the rule builds the occupancy from the agents that were written.
    if (s.collisions) {
      sim.update({ ...s, collisions: false });
      sim.update(s);
    }
    return id;
  }
  /** Whether each cell is lit at half brightness or more. */
  const shutCells = async (sim: Sim) => {
    const env = await sim.readEnv();
    return Uint8Array.from({ length: W * H }, (_, c) => ((env[c * 4 + 2] ?? 0) >= 128 ? 1 : 0));
  };

  // An agent that never turns by its sensors walks as straight at a wall as at the light, so both runs must agree.
  const straight = { rotationAngle: 0, randomTurn: 0, sensorOffset: 3 };
  // A band aslant over the grid, 3 cells wide, whose cells touch at corners too.
  const off = (x: number, y: number) => Math.abs((x - 12) * 36 - (y - 4) * 38) / Math.hypot(36, 38);
  const bytes = (lane: number) =>
    Uint8Array.from({ length: W * H * 4 }, (_, i) =>
      i % 4 === lane && off((i / 4 - lane / 4) % W, Math.floor(i / 4 / W)) < 1.5 ? 255 : 0,
    );
  it.each([
    ['with steps of a cell', {}, {}, false],
    ['with steps of 6 cells', {}, { stepSize: 6 }, false],
    ['where agents share cells', { collisions: false }, { stepSize: 3 }, false],
    ['with growth', GROWS, {}, false],
    ['with growth and steps of 6 cells', GROWS, { stepSize: 6 }, false],
    // A wall on the grid turns the clearance map on, and the map knows nothing of the light.
    ['with steps of 6 cells and a wall far away', {}, { stepSize: 6 }, true],
    ['where agents share cells, with a wall far away', { collisions: false }, { stepSize: 6 }, true],
  ])(
    'stops the agents as a wall does, %s',
    async (_name, patch, strain, corner) => {
      const s = scene(patch, { ...straight, ...strain });
      const [light, wall] = [await make(s, 1500), await make(s, 1500)];
      for (const sim of [light, wall]) settle(sim, s, 0.25, (x, y) => off(x, y) > 6, 700);
      for (const [sim, lane] of [
        [light, 2],
        [wall, 0],
      ] as const) {
        const env = bytes(lane);
        if (corner) env[(W - 1) * 4] = 255;
        sim.writeEnv(env);
      }
      const shut = await shutCells(light);
      expect(shut.reduce((sum, v) => sum + v)).toBeGreaterThan(100);
      light.run(40);
      wall.run(40);
      const [a, b] = [await light.readAgents(), await wall.readAgents()];
      expect(living(a).length).toBeGreaterThan(300);
      expect(a.map((v) => [v.bits & ALIVE, v.bits & ALIVE ? cell(v) : 0])).toEqual(
        b.map((v) => [v.bits & ALIVE, v.bits & ALIVE ? cell(v) : 0]),
      );
      expect(living(a).filter((v) => shut[cell(v)]).length).toBe(0);
    },
    240_000,
  );

  it('opens a cell whose light byte is 127 and shuts one of 128, also for a step that jumps over it', async () => {
    const s = scene({ collisions: false }, { ...straight, stepSize: 7 });
    for (const [byte, passed] of [
      [127, true],
      [128, false],
    ] as const) {
      const sim = await make(s, 400);
      // The light over a column of one cell, at the right of all agents.
      const env = new Uint8Array(W * H * 4);
      for (let y = 0; y < H; y++) env[(y * W + 32) * 4 + 2] = byte;
      settle(sim, s, 0.3, (x) => x < 30, 400);
      sim.writeEnv(env);
      let over = 0;
      for (let k = 0; k < 6; k++) {
        sim.run(4);
        over = Math.max(over, living(await sim.readAgents()).filter((a) => a.x >= 32).length);
      }
      expect(over > 0, `byte ${String(byte)}`).toBe(passed);
    }
  }, 240_000);

  it('holds an agent that finds no way out of the light still, and it leaves no trail', async () => {
    // Everything is lit, so no agent finds plasm in the dark. A step is so short that most agents stay in their cell.
    const s = scene({}, { ...straight, stepSize: 0.2 });
    const run = async (lit: boolean) => {
      const sim = await make(s);
      settle(sim, s, 0.2, () => true);
      if (lit) sim.writeEnv(Uint8Array.from({ length: W * H * 4 }, (_, i) => (i % 4 === 2 ? 255 : 0)));
      const before = living(await sim.readAgents());
      sim.run(1);
      const places = (agents: readonly AgentState[]) => agents.map(({ x, y }) => [x, y]);
      return { before: places(before), after: places(living(await sim.readAgents())), counts: await sim.readCounts() };
    };
    const lit = await run(true);
    expect(lit.before.length).toBeGreaterThan(400);
    expect(lit.after).toEqual(lit.before);
    expect(Math.max(...lit.counts)).toBe(0);
    const dark = await run(false);
    expect(dark.after).not.toEqual(dark.before);
    expect(Math.max(...dark.counts)).toBeGreaterThan(0);
  }, 240_000);

  it('keeps the rules of thick trail', async () => {
    const run = async (lightShuts: boolean, thick: Partial<Settings['strains'][number]>) => {
      const s = scene({ collisions: false, lightShuts }, { stepSize: 1, sensorOffset: 5, ...thick });
      const sim = await make(s);
      settle(sim, s, 0.3, () => true);
      sim.run(12);
      return living(await sim.readAgents());
    };
    const thick = { sensorAdd: 6, stepAdd: 2, stepNoise: 0.5 };
    // No cell is lit: the rule changes nothing.
    expect(await run(true, thick)).toEqual(await run(false, thick));
    expect(await run(true, thick)).not.toEqual(await run(true, {}));
  }, 240_000);

  // A user turns the settings in a running scene. A pass and its group of bindings must then fit together: on WebGPU a
  // group of the pass before makes the device refuse all steps of the frame.
  it('goes on when the rules, the growth and the flow go off and on in a run', async () => {
    const s = scene({ ...GROWS, flow: true, supplyReach: 300 }, { stepSize: 1 });
    const errors: string[] = [];
    const heard = (e: GPUUncapturedErrorEvent) => errors.push(e.error.message);
    const device = backend instanceof WebGpuBackend ? backend.gpu.device : undefined;
    device?.addEventListener('uncapturederror', heard);
    const sim = await make(s);
    settle(sim, s, 0.2, () => true, 600);
    // Two steps each, so that both halves of every pair of buffers have their groups.
    const go = async (name: string) => {
      for (let k = 0; k < 2; k++) {
        const [before, step] = [await sim.readAgents(), sim.step];
        sim.run(2);
        await sim.finish();
        expect([sim.step, errors], name).toEqual([step + 2, []]);
        expect(await sim.readAgents(), name).not.toEqual(before);
      }
    };
    await go('start');
    for (const [name, patch] of [
      ['no supply', { supplyReach: 0 }],
      ['open light', { lightShuts: false }],
      ['neither', { supplyReach: 0, lightShuts: false }],
      ['no flow', { flow: false }],
      ['no growth', { growth: false }],
      ['over 8 neighbours', { flowEdges: 8 as const }],
    ] as const) {
      sim.update({ ...s, ...patch });
      await go(name);
      sim.update(s);
      await go(`back from ${name}`);
    }
    device?.removeEventListener('uncapturederror', heard);
  }, 240_000);

  it('takes the agents under new light away with growth, and back into their colony without it', async () => {
    // Light over all but the left edge: from the right the colony lies 45 cells away. Only the search of a wide wall
    // reaches so far (ADR 0131). The edge of the light is soft: it shuts 0.65 of its radius.
    const disc: Stroke = { kind: 'light', from: [50, 24], to: [50, 24], radius: 60 };
    const inLight = (agents: readonly AgentState[], shut: Uint8Array) => living(agents).filter((a) => shut[cell(a)]);
    const under = async (patch: Partial<Settings>, late = false) => {
      const s = scene(patch);
      const sim = await make(s);
      const n = settle(sim, s, 0.1, () => true);
      // `late`: the light lies there before the setting is on.
      if (late) sim.update({ ...s, lightShuts: false });
      sim.run(20);
      sim.paint([disc]);
      if (late) sim.update(s);
      const shut = await shutCells(sim);
      expect([shut[63], shut[24 * W + 63], shut[24 * W + 8]]).toEqual([1, 1, 0]);
      const before = inLight(await sim.readAgents(), shut).length;
      expect(before).toBeGreaterThan(100);
      sim.run(1);
      const first = await sim.readAgents();
      sim.run(80);
      const last = await sim.readAgents();
      return { n, before, shut, first, last };
    };
    // A growth rule that never lets an agent divide.
    const wound = await under({ ...GROWS, growthMin: 200, growthMax: 200 });
    expect(inLight(wound.first, wound.shut)).toEqual([]);
    expect(living(wound.first).length).toBe(wound.n - wound.before);
    for (const late of [false, true]) {
      const moved = await under({}, late);
      expect([living(moved.first).length, living(moved.last).length]).toEqual([moved.n, moved.n]);
      // A search of 16 cells alone leaves more than half of them there.
      expect(inLight(moved.last, moved.shut).length, `late ${String(late)}`).toBeLessThan(moved.before / 4);
    }
    // The light of a scene may lie over the start of the agents.
    const sim = await backend.createSim(scene({ layout: 'mixed' }), W, H, 300);
    live.push(sim);
    sim.paint([disc]);
    sim.reset();
    const shut = await shutCells(sim);
    expect(inLight(await sim.readAgents(), shut).length).toBeGreaterThan(100);
    const start = inLight(await sim.readAgents(), shut).length;
    sim.run(80);
    expect(inLight(await sim.readAgents(), shut).length).toBeLessThan(start / 4);
  }, 240_000);

  it('lets the sensors read over the light as before, also beside a wall', async () => {
    const s = scene({ collisions: false }, { ...straight, rotationAngle: 45, sensorOffset: 9 });
    const run = async (lightShuts: boolean, wall = false) => {
      const sim = await make({ ...s, lightShuts });
      // The agents stand at least 5 cells from the light, a trail lies behind it, and a wall lies near the agents.
      const env = new Uint8Array(W * H * 4);
      for (let y = 0; y < H; y++) {
        env[(y * W + 30) * 4 + (wall ? 0 : 2)] = 255;
        env[(y * W + 14) * 4] = 255;
      }
      settle(sim, s, 0.3, (x) => x > 20 && x < 26);
      sim.writeEnv(env);
      sim.writeTrail(Float32Array.from({ length: W * H * 4 }, (_, i) => (i % 4 === 0 && (i / 4) % W > 30 ? 5 : 0)));
      sim.run(1);
      return (await sim.readAgents()).filter((a) => a.bits & ALIVE);
    };
    const shut = await run(true);
    expect(shut).toEqual(await run(false));
    // A wall in its place hides the trail: other agents turn.
    expect(shut).not.toEqual(await run(true, true));
  }, 240_000);

  it('keeps tools, births and respawns out of the light', async () => {
    // Births: every agent stands still beside the lit half, and its children come beside it.
    const s = scene({ flow: true });
    const sim = await make(s, 1200);
    const env = new Uint8Array(W * H * 4);
    for (let c = 0; c < W * H; c++) if (c % W >= 32) env[c * 4 + 2] = 255;
    sim.writeEnv(env);
    // Respawns: every cell holds a tube with a full flow memory.
    const memory = Float32Array.from({ length: W * H * 4 }, (_, i) => (i % 4 < 2 ? 1 : 0));
    for (let k = 0; k < 8; k++) {
      sim.writeFlow(memory);
      sim.run(1, { kind: AgentToolKind.inoculate, x: 32, y: 24, radius: 12, strain: 0, revive: 0.5 });
      const now = living(await sim.readAgents());
      expect(now.filter((a) => a.x >= 32).length).toBe(0);
    }
    expect(living(await sim.readAgents()).filter((a) => a.x < 32).length).toBeGreaterThan(100);
  }, 240_000);

  /** One step of growth against the CPU copy, on ground whose light and supply differ from cell to cell. */
  it('divides as the CPU copy says: no child in the light, and none far from the supply', async () => {
    const s = scene({ ...GROWS, flow: true, supplyReach: 300 });
    const [a, b] = [await make(s, 1500), await make({ ...s, growth: false }, 1500)];
    const rnd = random(3);
    const env = new Uint8Array(W * H * 4);
    // Blocks of 5 cells with supply or without it, and single lit cells.
    const block = Array.from({ length: 200 }, () => (rnd() < 0.6 ? -1 : -1.5));
    const memory = new Float32Array(W * H * 4);
    for (let c = 0; c < W * H; c++) {
      const [x, y] = [c % W, Math.floor(c / W)];
      env[c * 4 + 2] = rnd() < 0.3 ? 255 : 0;
      memory.set([FLOW.fresh, 0, 0, block[Math.floor(x / 5) + 13 * Math.floor(y / 5)] ?? 0], c * 4);
    }
    for (const sim of [a, b]) {
      settle(sim, sim === a ? s : { ...s, growth: false }, 0.15, (x, y) => !env[(y * W + x) * 4 + 2], 600);
      sim.writeEnv(env);
      sim.writeFlow(memory);
      sim.run(1);
    }
    const moved = await b.readAgents();
    const input = { kind: kind as 'webgpu' | 'webgl2', settings: s, w: W, h: H, env, step: 0, agents: moved };
    const step = { ...input, counts: await b.readCounts(), memory: [memory] };
    const [got, want] = [await a.readAgents(), growthStep(step).agents];
    expect(got).toEqual(want);
    const born = (agents: readonly AgentState[]) => living(agents).length - living(moved).length;
    expect(born(got)).toBeGreaterThan(30);
    // Both rules act on this ground: without the first one children come into the light.
    const inLight = (agents: readonly AgentState[]) => living(agents).filter((v) => env[cell(v) * 4 + 2]).length;
    expect(inLight(got)).toBe(0);
    expect(inLight(growthStep({ ...step, settings: { ...s, lightShuts: false } }).agents)).toBeGreaterThan(10);
    expect(born(growthStep({ ...step, settings: { ...s, supplyReach: 0 } }).agents)).toBeGreaterThan(born(got));
  }, 240_000);

  it('starves with the full chance without supply, and brings no agent to life there', async () => {
    const s = scene({ flow: true, supplyReach: 300, lightShuts: false });
    const sim = await make(s, 3000);
    // A full flow memory: by itself nothing starves there.
    const memory = (w: number) =>
      Float32Array.from({ length: W * H * 4 }, (_, i) => (i % 4 === 3 ? w : i % 4 < 2 ? 1 : 0));
    const n = settle(sim, s, 0.95, () => true, 2800);
    // 0: no pass of the rule wrote the cell yet. A supply that is left, however small, holds the agents.
    for (const w of [0, -1.001, -2]) {
      sim.writeFlow(memory(w));
      sim.run(1);
      expect(living(await sim.readAgents()).length).toBeGreaterThanOrEqual(n);
    }
    const before = living(await sim.readAgents()).length;
    let died = 0;
    for (let k = 0; k < 10; k++) {
      sim.writeFlow(memory(-1));
      sim.run(1);
      const now = living(await sim.readAgents()).length;
      // No respawn: the number of the living only falls.
      expect(now).toBeLessThanOrEqual(before - died);
      died = before - now;
    }
    const share = 1 - (1 - FLOW.death) ** 10;
    expect(Math.abs(died - share * before)).toBeLessThan(4 * Math.sqrt(before * share * (1 - share)));
  }, 240_000);

  it.each([4, 8] as const)(
    'leaves the flow of the tubes over %i neighbours as it is, bit for bit',
    async (flowEdges) => {
      // Three foods, and a seed with which one of them neither gives nor takes in the first steps: it has no role.
      const three = [true, true, true];
      const seed = Array.from({ length: 200 }, (_, i) => i).find((i) => flowRoles(three, 1, i).includes(0)) ?? -1;
      expect(seed).toBeGreaterThanOrEqual(0);
      const plain = scene({ flow: true, lightShuts: false, seed, flowEdges });
      const foods = [8, 30, 54].map((x): FoodStroke => [
        { kind: 'food', from: [x + 0.5, 10.5], to: [x + 0.5, 10.5], radius: 2.5 },
      ]);
      const [a, b] = [await make({ ...plain, supplyReach: 90 }, 10), await make(plain, 10)];
      const trail = Float32Array.from({ length: W * H * 4 }, (_, i) => (i % 4 ? 0 : 20));
      const roles = (m: Float32Array) => m.map((v, i) => (i % 4 === 3 ? Math.max(0, v) : v));
      for (const sim of [a, b]) {
        sim.paint(foods.flat());
        sim.foodSites(flowSites(foods, W, H, 'box'));
      }
      // From the start of a memory in which no site gave or took yet: then the tubes must not adapt in the first step.
      // From the second time on the sites have their ports already. Pressures up to twice the limit stand on the grid: the
      // limit of a site lies around the mean of the sites with a role.
      for (let round = 0; round < 6; round++) {
        const rnd = random(100 + round);
        const limit = FLOW.head * plain.flowStrength;
        const pressure = Float32Array.from({ length: W * H * 4 }, () => (4 * rnd() - 2) * limit);
        for (const [sim, w] of [
          [a, -2],
          [b, 0],
        ] as const) {
          sim.writeFlow(Float32Array.from({ length: W * H * 4 }, (_, i) => [0.3, 1, 0, w][i % 4] ?? 0));
          sim.writePressure(pressure);
        }
        for (const steps of [1, 2]) {
          for (const sim of [a, b]) {
            sim.writeTrail(trail);
            sim.run(steps);
          }
          const [got, want] = [await a.readFlow(), await b.readFlow()];
          expect(got.some((v, i) => i % 4 === 3 && v < 0)).toBe(true);
          expect(roles(got)).toEqual(want);
          expect(await a.readPressure()).toEqual(await b.readPressure());
        }
      }
    },
    240_000,
  );

  it('spreads the supply as the CPU copy says, around walls and only over plasm', async () => {
    const s = scene({ flow: true, supplyReach: 60, flowFull: 0.5 });
    const sim = await make(s, 10);
    // One covered food at the left, a wall of one cell with a gap, and a second food that no plasm covers.
    const foods: FoodStroke[] = [
      [{ kind: 'food', from: [5.5, 24.5], to: [5.5, 24.5], radius: 2.5 }],
      [{ kind: 'food', from: [60.5, 3.5], to: [60.5, 3.5], radius: 1.5 }],
    ];
    sim.paint(foods.flat());
    sim.paint([{ kind: 'wall', from: [30.5, 0], to: [30.5, 34], radius: 0.75 }]);
    // A line of light, one cell wide, over the upper half.
    sim.paint([{ kind: 'light', from: [15.5, 0], to: [15.5, 18], radius: 0.75 }]);
    const sites = flowSites(foods, W, H, 'box');
    sim.foodSites(sites);
    const env = await sim.readEnv();
    const grid: FlowGrid = { width: W, height: H, boundary: 'box', env };
    let fields = flowStart(grid, FLOW.fresh);
    // A full trail, a thin band, and bare ground from row 44 on. The trail is written again before each step.
    const level = (x: number, y: number) => (y >= 44 || x > 56 ? 0 : x >= 42 && x < 46 ? 1.1 : 20);
    const trail = Float32Array.from({ length: W * H * 4 }, (_, i) =>
      i % 4 ? 0 : level((i / 4) % W, Math.floor(i / 4 / W)),
    );
    for (let c = 0; c < W * H; c++) fields.memory[c * 4 + 1] = level(c % W, Math.floor(c / W)) > 0 ? 1 : 0;
    sim.writeFlow(fields.memory);
    const lane = (m: Float32Array) => m.filter((_, i) => i % 4 === 3);
    for (let step = 0; step < 30; step++) {
      sim.writeTrail(trail);
      sim.run(1);
      const held = await sim.readTrail();
      const u = new Float32Array(packFlow(s, sites));
      fields = flowStep(grid, u, fields, held, step, s.seed, sites.cells, undefined, supplyLoss(s), true);
      if (step % 6 !== 5) continue;
      const [got, want] = [lane(await sim.readFlow()), lane(fields.memory)];
      let worst = 0;
      for (let c = 0; c < got.length; c++) worst = Math.max(worst, Math.abs((got[c] ?? 9) - (want[c] ?? 0)));
      expect(worst, `step ${String(step)}`).toBeLessThan(1e-4);
    }
    const w = (x: number, y: number) => lane(fields.memory)[y * W + x] ?? 0;
    // Full at the food, less behind the gap, none on bare ground and in the wall.
    expect(w(5, 24)).toBe(-2);
    expect(w(20, 24)).toBeLessThan(w(29, 10));
    expect(w(34, 10)).toBeGreaterThan(w(29, 10));
    expect([w(20, 46), w(30, 10), w(15, 10)]).toEqual([-1, -1, -1]);
    // No tube on the food any more: all plasm has full supply in the next step, also behind the wall.
    const onFood = (c: number) => Math.hypot((c % W) - 5, Math.floor(c / W) - 24) < 5;
    for (let c = 0; c < W * H; c++) if (onFood(c)) [trail[c * 4], fields.memory[c * 4 + 1]] = [0, 0];
    expect(w(60, 20)).toBe(-1);
    sim.writeFlow(fields.memory);
    sim.writeTrail(trail);
    sim.run(2);
    const bare = lane(await sim.readFlow());
    expect([bare[20 * W + 40], bare[20 * W + 20], bare[24 * W + 5]]).toEqual([-2, -2, -1]);
  }, 240_000);
});
