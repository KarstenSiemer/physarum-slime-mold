// The reading of the outputs of a slime circuit on both backends (Sim.agentsOn(), ADR 0121), in Chromium with real GPU
// APIs (ADR 0010): the counts are those of readAgents(), with dead agents among the living, and the run stays the same.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import { WebGl2Backend } from './gl/backend';
import type { Backend } from './types';
import { WebGpuBackend } from './webgpu';

const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};
const [W, H] = [96, 64];
const settings = (): Settings => ({
  ...defaultSettings(),
  model: 'extended',
  collisions: true,
  growth: true,
  // Dead agents among the living ones: each agent dies with this chance per step, and none is born.
  growthEvery: 0,
  shrinkEvery: 0,
  shrink: 0.02,
  flow: false,
  slimeLife: 0,
  layout: 'mixed',
  boundary: 'box',
  density: 0.3,
  capacity: 0.5,
  seed: 11,
  strains: [defaultStrain(0, 2), defaultStrain(1, 2)],
});
const DISCS = [
  { x: 30, y: 20, r: 9 },
  { x: 60.5, y: 40.5, r: 0 },
  // Over a corner of the grid, off the grid, and all of it.
  { x: 0, y: 0, r: 12 },
  { x: -50, y: 10, r: 9 },
  { x: 48, y: 32, r: 200 },
];

describe.each(Object.entries(BACKENDS))('the agents on a disc on %s (ADR 0121)', (_kind, create) => {
  let backend: Backend;
  beforeAll(async () => {
    backend = await create(document.createElement('canvas'));
  }, 240_000);
  afterAll(() => {
    backend.destroy();
  });

  it('are the living agents of readAgents(), and the reading changes nothing', async () => {
    const s = settings();
    const agents = Math.round(W * H * s.capacity) - 5;
    const [sim, twin] = [await backend.createSim(s, W, H, agents), await backend.createSim(s, W, H, agents)];
    for (const steps of [0, 40]) {
      sim.run(steps);
      twin.run(steps);
      const got = await sim.agentsOn(DISCS);
      const list = await sim.readAgents();
      const living = list.filter((a) => (a.bits & 4) !== 0);
      const want = DISCS.map(
        ({ x, y, r }) =>
          living.filter((a) => (Math.floor(a.x) + 0.5 - x) ** 2 + (Math.floor(a.y) + 0.5 - y) ** 2 <= r * r).length,
      );
      expect(got, `after ${steps} steps`).toEqual(want);
      expect(got[3]).toBe(0);
      expect(got[4]).toBe(living.length);
      expect(got[0]).toBeGreaterThan(10);
      // Some have died after the steps, and their places in the list stay.
      if (steps) expect(living.length).toBeLessThan(list.length);
      expect(sim.step).toBe(twin.step);
      expect(list).toEqual(await twin.readAgents());
    }
    // The next steps are those of a run without a reading.
    sim.run(10);
    twin.run(10);
    expect(await sim.readAgents()).toEqual(await twin.readAgents());
    sim.destroy();
    twin.destroy();
  }, 240_000);
});
