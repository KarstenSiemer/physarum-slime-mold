// A slime circuit on both backends (ADR 0122), in Chromium with real GPU APIs (ADR 0010): the reading of the trail for
// the lamps changes nothing, and Engine.swap() gives the ground of a fresh load while the run goes on.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { circuitOf, circuitShapes, keptAtStart, keptFor } from '../model/circuits';
import { constrain, type Settings } from '../model/params';
import { presetById } from '../model/presets';
import { Engine } from './engine';
import { WebGl2Backend } from './gl/backend';
import type { Backend } from './types';
import { WebGpuBackend } from './webgpu';

const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};
const c = circuitOf('stair-light');
/** The shapes of the scene with the switches in a row. */
const shapesIn = (row: string) => {
  const kept = keptFor(c, keptAtStart(c), row);
  return circuitShapes(c).filter((_, i) => kept[i]);
};
const settings = (): Settings => {
  const scene = presetById('stair-light');
  if (!scene) throw new Error('no scene');
  return constrain({ ...scene.settings(), seed: 5 });
};
const canvas = () => Object.assign(document.createElement('canvas'), { width: 320, height: 200 });

describe.each(Object.entries(BACKENDS))('a slime circuit on %s (ADR 0122)', (_kind, create) => {
  let backend: Backend;
  beforeAll(async () => {
    backend = await create(document.createElement('canvas'));
  }, 240_000);
  afterAll(() => {
    backend.destroy();
  });

  it('gives the trail of one strain, and the reading changes nothing', async () => {
    const s: Settings = { ...settings(), density: 0.3, layout: 'mixed', growth: false, shrink: 0 };
    const base = s.strains[0];
    if (!base) throw new Error('no strain');
    s.strains = [base, { ...base, deposit: 3 }];
    const [W, H] = [96, 64];
    const [sim, twin] = [await backend.createSim(s, W, H, 1500), await backend.createSim(s, W, H, 1500)];
    sim.run(30);
    twin.run(30);
    const all = await twin.readTrail();
    for (const strain of [0, 1]) {
      const got = await sim.strainTrail(strain);
      expect(got).toHaveLength(W * H);
      expect(got).toEqual(Float32Array.from({ length: W * H }, (_, i) => all[i * 4 + strain] ?? 0));
      expect(Math.max(...got)).toBeGreaterThan(0);
    }
    sim.run(10);
    twin.run(10);
    expect(await sim.readAgents()).toEqual(await twin.readAgents());
    sim.destroy();
    twin.destroy();
  }, 240_000);

  const loaded = async (row: string) => {
    const screen = canvas();
    const engine = await Engine.create(screen, settings(), undefined, await create(screen));
    await engine.load(settings(), shapesIn(row));
    return engine;
  };
  it('gets the ground of a fresh load from a switch, in the middle of a run', async () => {
    const engine = await loaded('10');
    engine.sim.run(20);
    const [step, sim] = [engine.sim.step, engine.sim];
    for (const row of ['11', '00', '01', '10', '01']) engine.swap(shapesIn(row), 'box', []);
    expect([engine.sim.step, engine.sim === sim]).toEqual([step, true]);
    const fresh = await loaded('01');
    expect(await engine.sim.readEnv()).toEqual(await fresh.sim.readEnv());
    expect(await engine.sim.readShape()).toEqual(await fresh.sim.readShape());
    expect(engine.envList()).toEqual(fresh.envList());
    engine.destroy();
    fresh.destroy();
  }, 240_000);
});
