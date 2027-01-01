// What the GPU tests of the joined rules share (joined.body.gpu.test.ts and joined.solver.gpu.test.ts).
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import { WebGl2Backend } from './gl/backend';
import type { Backend } from './types';
import { WebGpuBackend } from './webgpu';

export const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};
/** The settings of a simulation with the joined rules and two strains, with `patch` over them. */
export const scene = (patch: Partial<Settings> = {}): Settings => ({
  ...defaultSettings(),
  model: 'extended',
  boundary: 'wrap',
  layout: 'mixed',
  collisions: false,
  flow: true,
  supplyReach: 300,
  trailGrowth: 0.02,
  slimeLife: 0,
  seed: 7,
  // Half of the agents each. The second strain lays more trail, so its low level of a tube is another one.
  strains: [defaultStrain(0, 2), { ...defaultStrain(1, 2), deposit: 12 }],
  ...patch,
});

/** Random numbers from 0 to 1 that are the same in every run. */
export const random = (seed: number) => {
  let r = seed;
  return () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
};
