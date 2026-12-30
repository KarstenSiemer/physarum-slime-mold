// A job of the runner, and the settings of the app it stands for.
import { constrain, defaultSettings, defaultStrain, type Settings, type Strain } from '../../src/model/params';
import type { EnvShape } from '../../src/model/presets';
import { wallsOf, type Circuit } from './circuit';

export interface Job {
  name: string;
  way?: 'tile' | 'scene';
  kind?: 'webgpu' | 'webgl2';
  circuit: Circuit;
  /** From which step on which switches are lit: [[0, '0'], [1000, '1'], ...], the first one at step 0. */
  plan: [number, string][];
  /** tile: a plan for each copy, in turn, in place of `plan`. */
  plans?: [number, string][][];
  steps: number;
  every: number;
  copies?: number; // tile: copies on one grid
  seeds?: number[]; // scene: one run per seed; tile: the first one
  start?: number; // tile: agents at the battery
  levels?: number[]; // the thresholds of the reading, in shares of deposit / decay
  global?: Partial<Settings>;
  strain?: Partial<Strain>;
  /** scene: a second colony that starts on the lamp; both weigh the trail of the other so. The reading is of the first. */
  other?: number;
  /** Steps at which a picture is taken (tile: the first copy, plain; scene: the picture of the app). */
  pics?: number[];
  picCopies?: number;
  wide?: number; // scene: the width of a picture
}
/** The first level is the one that counts. The keys are texts, since a number as a key changes the order. */
export const LEVELS = [0.08, 0.04, 0.12];

export function settingsOf(job: Job, lattice: [number, number]): Settings {
  return constrain({
    ...defaultSettings(),
    model: 'extended',
    collisions: true,
    boundary: 'box',
    growth: true,
    layout: 'food',
    density: 0.01,
    capacity: 0.4,
    slimeLife: 0,
    style: 'gel',
    bloom: 0,
    lattice,
    ...job.global,
    strains: Array.from({ length: job.other === undefined ? 1 : 2 }, (_, i) => ({
      ...defaultStrain(i),
      ...job.strain,
      attraction: Array.from({ length: 4 }, (_, j) => (i === j ? 1 : (job.other ?? 1))),
    })),
  });
}

/** The shapes of the scene: the battery, the lamps, the walls. The switches are strokes that come and go. */
export function shapesOf(c: Circuit): EnvShape[] {
  const [w, h] = c.size;
  const long = Math.max(w, h);
  // The frame of the app lies on its long side: a scene on a high grid is turned (environment.ts, toFrame()).
  if (h > w) throw new Error('a circuit must be at least as wide as high');
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
  const at = (x: number, y: number): [number, number] => [r6((x - w / 2) / (long / 1.6)), r6((y - h / 2) / h)];
  return [
    ...[c.battery, ...c.lamps].map(([x, y, r]): EnvShape => ({ kind: 'food', at: at(x!, y!), r: r6(r! / h) })),
    ...wallsOf(c.open).map(([x0, y0, x1, y1]): EnvShape => ({
      kind: 'wall',
      at: at(x0!, y0!),
      to: at(x1!, y1!),
      r: r6(c.wall / h),
    })),
  ];
}
