// scenes.ts <folder>: jobs that run each circuit as a scene of the app: Engine.load(), Light tool, eraser. Also the pictures,
// rows that are held for long, and `circuits.json` with all circuits, which the second count (check/) reads.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eraser } from './circuit';
import { adder, bitsOf, full, half, made, MACHINES, rowsOf, stairs, vote, type Machine } from './circuits';
import { LEVELS, settingsOf, shapesOf, type Job } from './job';
import { GLOBAL, STRAIN } from './jobs';
import { three } from './ladder';
import { rowJobs, tour, walkJob } from './plans';

const folder = process.argv[2]!;
const put = (name: string, jobs: Job[]) => {
  writeFileSync(join(folder, `${name}.json`), JSON.stringify(jobs));
};
/** The first `changes` changes of the walk. */
const short = (job: Job, m: Machine, changes: number, hold = 200): Job => {
  const plan = job.plan.slice(0, changes + 1);
  return { ...job, plan, steps: m.grow + changes * hold };
};
for (const [i, kind] of (['webgpu', 'webgl2'] as const).entries())
  MACHINES.forEach((m, k) => {
    const seeds = Array.from({ length: 5 }, (_, s) => 13000 + 1000 * i + 100 * k + s);
    const job = { ...walkJob(m, 1, 0, 200, 20), way: 'scene' as const, kind, seeds, wide: 64 };
    put(`scene-${kind}-${k}`, [
      short({ ...job, name: `${m.name}: scene` }, m, Math.min(17, tour(2 ** m.inputs.length).length)),
    ]);
  });
// Each row held for 3,000 steps, then the row with all inputs the other way round for 300.
for (const [k, m] of MACHINES.entries()) {
  const { lights } = made(m);
  const [job] = rowJobs(m, 1, 15000 + 100 * k);
  const plans = lights.map((bits, r): [number, string][] => [
    [0, '0'.repeat(bits.length)],
    [m.grow, bits],
    [m.grow + 3000, lights[lights.length - 1 - r]!],
  ]);
  put(`hold-${k}`, [
    {
      ...job!,
      name: `${m.name}: hold`,
      plans,
      copies: Math.min(16, 2 * plans.length),
      steps: m.grow + 3300,
      every: 50,
    },
  ]);
}

// Two ways to be rough: the lights are on from step 0 (no growth in the dark) and all inputs turn over at step 1,500 or 2,500;
// or 20 changes to other rows, 30 steps apart, then rest.
const probe = (m: Machine, i: number): Job[] => {
  const { lights } = made(m);
  const [job] = rowJobs(m, 1, 18000 + i);
  const n = lights.length;
  const base = { ...job!, copies: 16, every: 10 };
  const lit = [0, 1000].map((later) => {
    const at = m.grow + later;
    const plans = lights.map((bits, r): [number, string][] => [
      [0, bits],
      [at, lights[n - 1 - r]!],
    ]);
    return { ...base, name: `${m.name}: lit from the start, turned over at ${at}`, plans, steps: at + 600 };
  });
  const quick = lights.map((_, r): [number, string][] => [
    [0, '0'.repeat(lights[0]!.length)],
    ...Array.from({ length: 20 }, (_, k): [number, string] => [
      m.grow + 30 * k,
      lights[(r + (k + 1) * 3 + (k % 2)) % n]!,
    ]),
  ]);
  return [...lit, { ...base, name: `${m.name}: 20 changes 30 steps apart`, plans: quick, steps: m.grow + 570 + 300 }];
};
put('probes', [half, full, adder].flatMap(probe));

// The pictures of the sheet: some rows of each circuit, 150 steps after the change.
const SHOW: [Machine, string[], number][] = [
  [stairs, ['00', '10', '11'], 1200],
  [vote, ['100', '101', '111'], 1200],
  [half, ['00', '10', '11'], 1200],
  [full, ['100', '110', '111'], 1200],
  [adder, ['0110', '1111'], 1860],
  [three, ['101110'], 2820],
];
put(
  'pictures',
  SHOW.map(([m, rows, wide], k) => {
    const { circuit, lights } = made(m);
    const table = rowsOf(m).map(bitsOf);
    const at = (i: number) => m.grow + 200 * i;
    return {
      name: `${m.name}: picture`,
      way: 'scene' as const,
      circuit,
      plan: [
        [0, '0'.repeat(circuit.switches.length)],
        ...rows.map((r, i): [number, string] => [at(i), lights[table.indexOf(r)]!]),
      ],
      steps: at(rows.length),
      every: 50,
      seeds: [17000 + k],
      pics: rows.map((_, i) => at(i) + 150),
      wide,
      global: GLOBAL,
      strain: STRAIN,
    };
  }),
);

const about = (m: Machine) => {
  const { circuit, labels, lights } = made(m);
  const job = rowJobs(m, 1, 0)[0]!;
  return {
    name: m.name,
    inputs: m.inputs,
    lamps: m.lamps,
    lattice: circuit.size,
    growInTheDark: m.grow,
    battery: circuit.battery,
    lampPlaces: circuit.lamps,
    switches: labels.map((label, i) => ({
      label,
      light: circuit.switches[i]!.map((l) => l.slice(0, 5)),
      eraser: circuit.switches[i]!.map(eraser),
    })),
    rows: rowsOf(m).map((v, r) => ({ inputs: bitsOf(v), light: lights[r], lamps: m.table(v).map(Number).join('') })),
    env: shapesOf(circuit),
    settings: {
      ...settingsOf(job, circuit.size),
      strains: undefined,
      strain: settingsOf(job, circuit.size).strains[0],
    },
  };
};
const all = [...MACHINES, three].map(about);
const { lattice: _, ...settings } = all[0]!.settings;
writeFileSync(
  join(folder, 'circuits.json'),
  `${JSON.stringify(
    {
      about:
        'The circuits of CIRCUITS.md. Lengths in cells of the lattice, the y axis points down. A switch `A` is lit while A is 0, ' +
        '`!A` while A is 1. light and eraser: strokes [x0, y0, x1, y1, radius] of the Light tool and of the eraser; env: the shapes of the scene.',
      settings,
      reading: { level: LEVELS[0], of: 'deposit / decay', wait: 100, sayRightAfter: 150 },
      circuits: all.map(({ settings: __, ...rest }) => rest),
    },
    (_key, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v),
    1,
  )}\n`,
);
