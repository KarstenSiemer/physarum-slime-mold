// final.ts <folder>: writes the jobs of the counting runs, and switch.json.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lightsFor, wire, type Circuit } from './circuit';
import { settingsOf, shapesOf, LEVELS, type Job } from './job';
import { GLOBAL, plan, STRAIN } from './jobs';
import * as nets from './nets';

const out = process.argv[2]!;
const job = (name: string, circuit: Circuit, list: string[], more: Partial<Job> = {}): Job => ({
  name,
  circuit,
  plan: plan(list, 300, 700),
  steps: 700 + 300 * (list.length - 1),
  every: 10,
  copies: 20,
  global: GLOBAL,
  strain: STRAIN,
  ...more,
});
const turns = Array.from({ length: 11 }, (_, i) => `${i % 2}`);
const seeds = (from: number) => Array.from({ length: 20 }, (_, i) => from + i);
// Two switches: every way between two rows of the table that differ in one input, and two that differ in both.
const walk = [
  [1, 1],
  [0, 1],
  [0, 0],
  [1, 0],
  [1, 1],
  [1, 0],
  [0, 0],
  [0, 1],
  [1, 1],
  [0, 0],
  [1, 1],
];
const inputs = (labels: string[], names: [string, string]) =>
  walk.map(([a, b]) => lightsFor(labels, { [names[0]]: a === 1, [names[1]]: b === 1 }));
const two = (name: string, n: ReturnType<typeof nets.row>, names: [string, string], seed: number) =>
  job(name, n.circuit, inputs(n.labels, names), { seeds: [seed] });
const jobs = {
  scene: [job('switch', wire(), turns, { way: 'scene', seeds: seeds(8001), pics: [120, 690, 720, 990, 1010, 1040] })],
  gl2: [job('switch-webgl2', wire(), turns, { way: 'scene', kind: 'webgl2', seeds: seeds(8101) })],
  // The stair light as a scene: 5 seeds, and a picture of each row of its table.
  stair: [
    {
      ...two('stair light as a scene', nets.xor(), ['x', 'y'], 0),
      way: 'scene' as const,
      seeds: [8301, 8302, 8303, 8304, 8305],
      pics: [990, 1290, 1590, 1890],
    },
  ],
  shapes: [
    job('switch-tiles', wire(), turns, { seeds: [8201] }),
    job('corner', nets.corner().circuit, turns, { seeds: [8202] }),
    two('branch', nets.branch(), ['s', 't'], 8203),
    two('ring (OR)', nets.ring(), ['p', 'q'], 8204),
    two('row (AND)', nets.row(), ['p', 'q'], 8205),
    two('stair light (XOR)', nets.xor(), ['x', 'y'], 8206),
  ],
};
for (const [name, list] of Object.entries(jobs)) writeFileSync(join(out, `${name}.json`), JSON.stringify(list));

const one = jobs.scene[0]!;
const c = one.circuit;
writeFileSync(
  join(out, 'switch.json'),
  `${JSON.stringify(
    {
      about: 'One channel with a switch of light (SWITCH.md). Lengths in cells of the lattice; the y axis points down.',
      settings: settingsOf(one, c.size),
      circuit: c,
      circuitForm:
        'open [x0, y0, x1, y1]; battery and lamps [x, y, r]; switches: strokes of light [x0, y0, x1, y1, r, q]',
      env: shapesOf(c),
      reading: { level: LEVELS[0], of: 'deposit / decay', wait: 100, firstGrowth: 700 },
    },
    null,
    2,
  )}\n`,
);
