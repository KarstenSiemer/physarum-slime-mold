// A job, the settings of the app it stands for, and the shapes of its scene.
import { constrain, defaultSettings, defaultStrain, type Settings, type Strain } from '../../../src/model/params';
import type { EnvShape } from '../../../src/model/presets';
import { outline, type Geom } from './gate';

export interface Job {
  name: string;
  way?: 'tile' | 'scene';
  kind?: 'webgpu' | 'webgl2';
  geom: Geom;
  rows?: string[];
  copies?: number; // tile: gates per row
  seeds?: number[]; // scene: one run per row and seed
  global?: Partial<Settings>;
  strain?: Partial<Strain>;
  strains?: Partial<Strain>[]; // on top of `strain`
  weights?: number[][];
  start?: number; // tile: agents of a colony
  steps: number[];
  probe?: number[][]; // tile: the food scent at these cells of the first gate of each row
  pics?: number; // tile: this many gates of each row; scene: this many seeds
}
/** The settings of a job, as the app holds them. */
export function settingsOf(job: Job, lattice: [number, number], n: number): Settings {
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
    coveredFood: true,
    style: 'gel',
    bloom: 0,
    lattice,
    ...job.global,
    strains: Array.from({ length: n }, (_, i) => ({
      ...defaultStrain(i),
      sensorAngle: 45,
      sensorOffset: 5,
      deposit: 1,
      ...job.strain,
      ...job.strains?.[i],
      attraction: Array.from({ length: 4 }, (_, j) => job.weights?.[i]?.[j] ?? 1),
    })),
  });
}

/** The shapes of the scene: the start spots of the inputs that are on, then the foods, then the walls. */
export function shapesOf(g: Geom, bits: string): EnvShape[] {
  const [w, h] = g.size;
  const long = Math.max(w, h);
  if (h > w) throw new Error('a gate is wider than high');
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
  const at = (x: number, y: number): [number, number] => [r6((x - w / 2) / (long / 1.6)), r6((y - h / 2) / h)];
  return [
    // A start spot far outside the lattice holds the place of an input that is off.
    ...g.starts.map(([x, y], i): EnvShape => ({ kind: 'start', at: bits[i] === '1' ? at(x!, y!) : [9, 9], r: 0 })),
    ...g.foods.map(([x, y, r]): EnvShape => ({ kind: 'food', at: at(x!, y!), r: r6(r! / h) })),
    ...outline(g.open).map(([a, b, c, d]): EnvShape => ({
      kind: 'wall',
      at: at(a!, b!),
      to: at(c!, d!),
      r: r6(g.wall / h),
    })),
  ];
}
