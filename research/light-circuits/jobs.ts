// The base of every job: the settings of the switch, and helpers for plans.
import type { Settings, Strain } from '../../src/model/params';
import type { Job } from './job';

export const STRAIN: Partial<Strain> = {
  sensorAngle: 30,
  sensorOffset: 10,
  rotationAngle: 45,
  deposit: 1,
  decay: 0.05,
  food: 1,
  light: 2,
};
export const GLOBAL: Partial<Settings> = {
  scentDecay: 0.1,
  foodStrength: 0.2,
  lightStrength: 0.5,
  lightGrowth: 1,
  growthMin: 2,
  growthMax: 20,
  shrinkMin: 2,
  shrinkMax: 9,
  shrinkEvery: 2,
  shrink: 0.002,
};
/** Switch `bits` on after another: each for `hold` steps, the first one for `first` steps. */
export const plan = (list: string[], hold: number, first = hold): Job['plan'] =>
  list.map((b, i) => [i === 0 ? 0 : first + (i - 1) * hold, b]);
