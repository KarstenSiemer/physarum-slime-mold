// Writes gate.json: node --import ./research/flow/register.mjs research/circuits/app/export.ts
import { writeFileSync } from 'node:fs';
import {
  attractionSpec,
  globalSpec,
  snap,
  strainSpec,
  type GlobalKey,
  type StrainKey,
} from '../../../src/model/params';
import { outline } from './gate';
import { settingsOf, shapesOf, type Job } from './job';
import { plus } from './layouts';

const geom = plus({ x: 350, y: 170, and: 108, w: 40, or: 60 });
const job: Job = {
  name: 'gate',
  geom,
  strain: { decay: 0.1, deposit: 1, food: 2, sensorOffset: 11, sensorAngle: 45 },
  global: {
    coveredFoodFactor: 0.0001,
    foodStrength: 0.5,
    scentDecay: 0.001,
    growthMin: 8,
    growthMax: 16,
    capacity: 0.12,
  },
  weights: [
    [1, -1],
    [0, 1],
  ],
  steps: [8000],
};
const settings = settingsOf(job, geom.size, 2);
const off: string[] = [];
for (const k of Object.keys(globalSpec) as GlobalKey[])
  if (snap(settings[k], globalSpec[k]) !== settings[k]) off.push(`${k} ${String(settings[k])}`);
for (const st of settings.strains) {
  for (const k of Object.keys(strainSpec) as StrainKey[])
    if (snap(st[k], strainSpec[k]) !== st[k]) off.push(`${k} ${String(st[k])}`);
  for (const w of st.attraction) if (snap(w, attractionSpec) !== w) off.push(`weight ${String(w)}`);
}
console.log('values off the slider steps:', off.length ? off.join(', ') : 'none');
const out = {
  about: 'The gate OR and AND (NOTES.md). Lengths in cells of the lattice; the y axis points down.',
  settings,
  weights:
    'row x: x 1, y -1 (x flees y); row y: x 0, y 1 (y does not notice x). The slots of absent strains hold 1 and are never read.',
  lattice: geom.size,
  foods: { OR: geom.foods[0], AND: geom.foods[1], form: '[x, y, radius]' },
  starts: { x: geom.starts[0], y: geom.starts[1] },
  walls: { radius: geom.wall, segments: outline(geom.open), form: '[x0, y0, x1, y1]' },
  open: geom.open,
  inputOff:
    'the start spot of that colony lies outside the lattice (at [9, 9] in the frame of the box), so its strain has no agent',
  reading: {
    step: 8000,
    rule: 'an output is 1 when at least 10 living agents of both strains together lie within the radius of its food',
    want: geom.want,
    wantForm: 'inputs x y -> outputs OR AND',
  },
  env: Object.fromEntries(['01', '10', '11'].map((b) => [b, shapesOf(geom, b)])),
};
writeFileSync(
  new URL('gate.json', import.meta.url),
  JSON.stringify(out, null, 1).replace(
    /\[\s+(-?[\d.]+(?:,\s+-?[\d.]+)*)\s+\]/g,
    (_, n: string) => `[${n.replace(/\s+/g, ' ')}]`,
  ) + '\n',
);
