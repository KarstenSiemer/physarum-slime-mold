// Slime repels (ADR 0134) on both backends, in Chromium with real GPU APIs (ADR 0010): the field of the repellent, and the
// sensors that flee it. repel-reference.ts is the CPU copy that this file compares with.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { defaultSettings, defaultStrain, type Boundary, type Settings } from '../model/params';
import { WebGl2Backend } from './gl/backend';
import { AgentToolKind, type AgentTool } from './pack';
import { flowSites, type FoodStroke } from './sites';
import { REPEL, repelGrains } from './repel';
import { repelStep } from './repel-reference';
import { pointAhead, packLanes, steerDraws, turned } from './thick-reference';
import type { Backend, Sim, Stroke } from './types';
import { WebGpuBackend } from './webgpu';

const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};
const ALIVE = 4;
const [W, H] = [60, 44];
const CELLS = W * H;
const scene = (patch: Partial<Settings> = {}, strain: Partial<Settings['strains'][number]> = {}): Settings => ({
  ...defaultSettings(),
  model: 'extended',
  boundary: 'box',
  layout: 'empty',
  slimeLife: 144,
  slimeRepels: 0.08,
  seed: 7,
  strains: [{ ...defaultStrain(0), ...strain }],
  ...patch,
});
const slime = (x: number, y: number, radius: number): Stroke => ({ kind: 'slime', from: [x, y], to: [x, y], radius });
const sum = (a: Float32Array) => a.reduce((t, v) => t + v, 0);

describe.each(Object.entries(BACKENDS))('slime that repels on %s (ADR 0134)', (_kind, create) => {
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
  async function make(s: Settings, n = 100) {
    const sim = await backend.createSim(s, W, H, n);
    live.push(sim);
    return sim;
  }

  it.each(['wrap', 'box', 'dish'] as Boundary[])(
    'spreads and decays as the CPU copy (%s)',
    async (boundary) => {
      const s = scene({ boundary });
      const sim = await make(s);
      // Walls aslant and at the rim, so that cells with one to nine open cells around them are there.
      const env = Uint8Array.from({ length: CELLS * 4 }, (_, i) => {
        const [x, y] = [(i / 4) % W, Math.floor(i / 4 / W)];
        return i % 4 === 0 && ((x + 2 * y) % 37 === 0 || (x > 50 && x % 2 === 0) || (y === 20 && x % 3 > 0)) ? 255 : 0;
      });
      sim.writeEnv(env);
      sim.paint([slime(20, 14, 8), slime(1, 40, 5), slime(52, 20, 6)]);
      const grid = { width: W, height: H, boundary, env };
      const cut: AgentTool = { kind: AgentToolKind.cut, x: 24.5, y: 16.5, radius: 5, strain: 0, revive: 0 };
      let field: Float32Array = new Float32Array(CELLS);
      const stamps = await sim.readSlime();
      expect(stamps.some((v) => v > 0)).toBe(true);
      for (let k = 0; k < 24; k++) {
        // The cut is held in the middle steps.
        const held = k >= 10 && k < 14;
        field = repelStep(grid, s, sim.step, field, stamps, held ? cut : undefined);
        sim.run(1, held ? cut : undefined);
        if (k % 6 === 0 || held) expect(await sim.readRepellent(), `step ${String(k)}`).toEqual(field);
      }
      expect(await sim.readRepellent()).toEqual(field);
      expect(Math.max(...field)).toBeGreaterThan(0.5);
      sim.reset();
      expect(sum(await sim.readRepellent())).toBe(0);
    },
    240_000,
  );

  it('ends with the life time of the slime, and is the same with covered food, with light and with other passes', async () => {
    // A life time of 12 steps: a part of an hour, past sanitize().
    const s = scene({ slimeLife: 12 / 1800 });
    const env = new Uint8Array(CELLS * 4);
    for (let y = 18; y < 26; y++) for (let x = 26; x < 34; x++) env.set([0, 255, x > 30 ? 200 : 0, 0], (y * W + x) * 4);
    const grid = { width: W, height: H, boundary: s.boundary, env };
    for (const patch of [
      {},
      { coveredFood: true },
      { diffusion: 2, scentDecay: 0.3 },
      { stepOrder: 'move-first' },
    ] as Partial<Settings>[]) {
      const sim = await make({ ...s, ...patch });
      sim.writeEnv(env);
      sim.paint([slime(20, 14, 6)]);
      const stamps = await sim.readSlime();
      let field: Float32Array = new Float32Array(CELLS);
      const levels = [];
      for (let k = 0; k < 20; k++) {
        field = repelStep(grid, s, sim.step, field, stamps);
        sim.run(1);
        levels.push(sum(field));
      }
      expect(await sim.readRepellent(), JSON.stringify(patch)).toEqual(field);
      // It grows while there is slime, and then it only decays.
      expect(levels.indexOf(Math.max(...levels))).toBeGreaterThan(9);
      expect(levels.indexOf(Math.max(...levels))).toBeLessThan(13);
    }
  }, 240_000);

  it('fades out to the last grain when the slime is gone', async () => {
    // 41 grains per step for 12 steps, then more than enough steps for them to decay.
    const sim = await make(scene({ slimeLife: 12 / 1800, slimeRepels: 0.01 }));
    sim.paint([slime(20, 14, 8)]);
    sim.run(20);
    expect(Math.max(...(await sim.readRepellent()))).toBeGreaterThan(0.05);
    sim.run(380);
    expect(sum(await sim.readRepellent())).toBe(0);
  }, 240_000);

  it('turns no agent where the slime is even, so a colony keeps to its own thin trail there', async () => {
    const run = async (slimeRepels: number) => {
      const sim = await make(scene({ layout: 'center', collisions: false, slimeRepels }), 400);
      // Slime in every cell of the box, also in its corners.
      sim.paint([slime(30, 22, 60)]);
      sim.run(60);
      return { agents: await sim.readAgents(), field: await sim.readRepellent() };
    };
    const [none, even] = [await run(0), await run(0.3)];
    expect(new Set(even.field).size).toBe(1);
    expect(even.field[0]).toBeGreaterThan(10);
    expect(even.agents).toEqual(none.agents);
  }, 240_000);

  // The rules of stage 4 bind the most textures: with the repellent the agent pass of WebGL2 has 16 samplers.
  it('runs beside the rules of the growth front', async () => {
    const s = scene({
      collisions: true,
      growth: true,
      growthEvery: 0,
      shrinkEvery: 0,
      flow: true,
      territory: true,
      supplyReach: 200,
    });
    const errors: string[] = [];
    const heard = (e: GPUUncapturedErrorEvent) => errors.push(e.error.message);
    const device = backend instanceof WebGpuBackend ? backend.gpu.device : undefined;
    device?.addEventListener('uncapturederror', heard);
    const run = async (slimeRepels: number) => {
      const sim = await make({ ...s, slimeRepels }, 1500);
      // The territory of a start comes from the engine: here every cell lies in it, so that agents may move.
      sim.writeTerritory(new Uint8Array(CELLS).fill(1));
      // An agent on every second cell. The switch of one agent per cell builds the occupancy from them.
      for (let i = 0; i < CELLS / 2; i++)
        sim.writeAgent(i, { x: ((2 * i) % W) + 0.5, y: Math.floor((2 * i) / W) + 0.5, heading: i % 6, bits: ALIVE });
      sim.update({ ...s, slimeRepels, collisions: false });
      sim.update({ ...s, slimeRepels });
      const foods: FoodStroke[] = [18, 30].map((x) => [{ kind: 'food', from: [x, 22], to: [x, 22], radius: 4 }]);
      sim.foodSites(flowSites(foods, W, H, 'box'));
      sim.paint([...foods.flat(), slime(42, 22, 12)]);
      sim.run(30);
      const agents = (await sim.readAgents()).filter((a) => a.bits & ALIVE);
      expect(agents.length).toBeGreaterThan(200);
      return agents;
    };
    // The weakest repellent, one grain, needs no other pass than the strongest.
    expect(await run(0.3)).not.toEqual(await run(0.0001));
    device?.removeEventListener('uncapturederror', heard);
    expect(errors).toEqual([]);
  }, 240_000);

  it('comes from the slime of the steps before, also under plasm, and is even on even slime', async () => {
    const s = scene({ slimeRepels: 0.1 });
    const sim = await make(s);
    // Plasm everywhere: it leaves slime in each step, and from the second step on every cell gives off the repellent.
    sim.writeTrail(Float32Array.from({ length: CELLS * 4 }, (_, i) => (i % 4 ? 0 : 40)));
    sim.run(1);
    expect(sum(await sim.readRepellent())).toBe(0);
    sim.run(1);
    const first = await sim.readRepellent();
    expect(new Set(first)).toEqual(new Set([repelGrains(s) / REPEL.grain]));
    sim.run(30);
    // Also beside the rim: nothing leaves the arena, and no cell differs from another by a rounding.
    const later = await sim.readRepellent();
    expect(new Set(later).size).toBe(1);
    expect(later[0]).toBeGreaterThan(20 * (first[0] ?? 0));
    // Off: the field is gone, and it starts at zero when the rule comes back.
    sim.update({ ...s, slimeRepels: 0 });
    sim.run(1);
    expect((await sim.readRepellent()).length).toBe(0);
    sim.update({ ...s, slimeLife: 0 });
    sim.run(1);
    expect((await sim.readRepellent()).length).toBe(0);
    sim.update(s);
    sim.run(1);
    expect(new Set(await sim.readRepellent())).toEqual(new Set(first));
  }, 240_000);

  it.each([
    ['where agents share cells', { collisions: false }, {}],
    ['with one agent per cell', { collisions: true }, {}],
    ['with saturated trail', { collisions: false, trailSaturation: 5 }, {}],
    ['for a strain that seeks light', { collisions: false }, { light: -1 }],
    ['with two diffusion passes', { collisions: false, diffusion: 2 }, {}],
    ['beside a thin wall', { collisions: false }, {}, 35],
  ] as [string, Partial<Settings>, Partial<Settings['strains'][number]>, number?][])(
    'turns the agents away as the CPU copy, %s',
    async (_name, patch, strain, wall) => {
      const s = scene(patch, { sensorOffset: 5, randomTurn: 0, stepSize: 1, ...strain });
      const sim = await make(s, 300);
      // A wall one cell wide, in a column without agents.
      if (wall)
        sim.writeEnv(Uint8Array.from({ length: CELLS * 4 }, (_, i) => (i % 4 === 0 && (i / 4) % W === wall ? 255 : 0)));
      sim.paint([slime(30, 22, 7)]);
      sim.run(40);
      // A cut held for one step takes half of the repellent away: the sensors must read the field after it, not one before.
      sim.run(1, { kind: AgentToolKind.cut, x: 36, y: 22, radius: 6, strain: 0, revive: 0 });
      const field = await sim.readRepellent();
      const trail = Float32Array.from({ length: CELLS * 4 }, (_, i) => (i % 4 ? 0 : ((i / 4) % 7) * 0.02));
      sim.writeTrail(trail);
      // One agent on each third cell around the disc.
      const before = Array.from({ length: 300 }, (_, i) => ({
        x: 12.5 + (i % 20) * 2,
        y: 8.5 + Math.floor(i / 20) * 2,
        heading: Math.fround((i * 0.7) % 6.28),
        bits: ALIVE,
      }));
      for (const [i, a] of before.entries()) sim.writeAgent(i, a);
      if (s.collisions) {
        sim.update({ ...s, collisions: false });
        sim.update(s);
      }
      const step = sim.step;
      sim.run(1);
      const after = await sim.readAgents();
      const lanes = packLanes(s, 0);
      const sat = s.trailSaturation;
      const sense = (x: number, y: number) => {
        const c = Math.floor(y) * W + Math.floor(x);
        const t = trail[c * 4] ?? 0;
        return Math.fround(sat ? t / (1 + t / sat) : t);
      };
      const slimeAt = (x: number, y: number) => field[Math.floor(y) * W + Math.floor(x)] ?? 0;
      let [same, moved] = [0, 0];
      for (const [i, a] of before.entries()) {
        const at = [0, -1, 1].map((k) =>
          pointAhead(a.x, a.y, Math.fround(a.heading + k * lanes.sensorAngle), lanes.sensorOffset),
        );
        // A sensor in the wall or behind it reads neither trail nor slime.
        const side = (x: number) => Math.sign(Math.floor(x) - (wall ?? 0));
        const three = (blocked: number, read: (x: number, y: number) => number) =>
          at.map((p) => (wall && side(a.x) !== side(p[0]) ? blocked : read(...p))) as [number, number, number];
        const h = turned(lanes, a.heading, three(-1e30, sense), steerDraws(i, step, s.seed), three(0, slimeAt));
        const b = after[i];
        if (!b) throw new Error('no agent');
        // An agent whose cell was taken draws a new heading: only those that moved tell what they sensed.
        if (Math.hypot(b.x - a.x, b.y - a.y) < 0.5) continue;
        moved++;
        if (Math.abs(b.heading - h) < 0.001) same++;
      }
      expect(moved).toBeGreaterThan(200);
      expect(moved - same).toBeLessThanOrEqual(2);
    },
    240_000,
  );

  it('turns nothing where the setting is 0, whatever slime lies there', async () => {
    const run = async (patch: Partial<Settings>, painted: boolean) => {
      const sim = await make(scene({ layout: 'mixed', collisions: false, ...patch }), 400);
      if (painted) sim.paint([slime(30, 22, 12)]);
      sim.run(10);
      return sim.readAgents();
    };
    const bare = await run({ slimeRepels: 0 }, false);
    expect(await run({ slimeRepels: 0 }, true)).toEqual(bare);
    expect(await run({}, true)).not.toEqual(bare);
  }, 240_000);
});
