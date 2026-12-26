// The runs of the joined rules (ADR 0133) and of slime that repels (ADR 0134). Each list prints its jobs as JSON, one per
// line; run.sh gives them to run.gpu.test.ts. Every value is a setting of the app: no job changes a shader.
//   node --import ./research/flow/register.mjs research/joined-rules/jobs.ts <list> [seeds, as 1,2,3]
import { presetById, type EnvShape } from '../../src/model/presets.ts';
import { yMaze } from '../../src/model/y-maze.ts';
import type { Job } from './run.gpu.test.ts';

type Plan = Omit<Job, 'name' | 'seed'>;
const envOf = (id: string): EnvShape[] => presetById(id)?.env ?? [];

/** The scene as the app has it. */
const dish = (o: Partial<Plan> = {}): Plan => ({ until: 12000, every: 500, ...o });
/** The maze of the scene Maze with the settings of Living dish. It starts full. `dumps`: for the measure of the dead ends. */
const maze = (o: Partial<Plan> = {}): Plan => ({
  until: 14400,
  every: 500,
  env: envOf('maze'),
  dumps: [3000, 5000, 7500, 10000, 14400],
  ...o,
  patch: { lattice: [1024, 640], boundary: 'box', layout: 'mixed', capacity: 1.2, ...o.patch },
});
/** The Y-maze of Reid et al. 2012, 7 times as fine as in the app, until both foods are found or 1,000 steps after the first. */
const y = (env: EnvShape[], patch: Plan['patch'] = {}): Plan => ({
  until: 6000,
  every: 1000,
  env,
  reach: 1000,
  patch: { lattice: [903, 630], boundary: 'box', layout: 'food', ...patch },
});
const Y = yMaze();
const slimeRight: EnvShape[] = [Y.startShape, ...Y.shapes(['right']), ...Y.film(['right'])];

const foods = envOf('living-dish').map((e) => e.at);
const all = (step: number, kind: 'erase' | 'food', who = foods) =>
  who.map((at) => ({ step, kind, at, r: kind === 'erase' ? 0.02 : 0.012 }));
/** Foods taken away at step 6,000, and those of `back` given back at 9,000. */
const gone = (who: typeof foods, back = who) =>
  dish({ every: 100, tools: [...all(6000, 'erase', who), ...all(9000, 'food', back)] });
const time = (patch: Plan['patch'] = {}, kind: Plan['kind'] = 'webgpu') =>
  dish({ kind, until: 3400, every: 4000, times: [500, 1500, 3000], patch });

const upTo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const lists: Record<string, { seeds: number[]; jobs: Record<string, Plan> }> = {
  // The scene from the drop to the end of the watch text.
  dish: {
    seeds: [1, 2, 3],
    jobs: {
      dish: dish({ until: 24000, maps: [1500, 3000, 6000, 12000, 18000, 24000], pics: [500, 1500, 6000, 24000] }),
    },
  },
  // Both backends, the same numbers.
  both: {
    seeds: [1, 2],
    jobs: {
      'both-webgpu': dish({ until: 1500, every: 250 }),
      'both-webgl2': dish({ until: 1500, every: 250, kind: 'webgl2' }),
    },
  },
  maze: { seeds: [1, 2, 3], jobs: { maze: maze() } },
  // Slime on one arm: the left one (y1), then the right one (y1r).
  y: { seeds: upTo(101, 120), jobs: { y1: y(envOf('y-maze')), y1r: y(slimeRight) } },
  // Slime on both arms, and on none.
  yboth: { seeds: upTo(101, 180), jobs: { y2: y(envOf('y-maze-both')), y0: y(envOf('y-maze-blank')) } },
  // Slime on both arms with a stronger repellent.
  strong: {
    seeds: upTo(101, 120),
    jobs: Object.fromEntries([0.1, 0.3].map((r) => [`y2-${r}`, y(envOf('y-maze-both'), { slimeRepels: r })])),
  },
  // All nine foods taken away and given back, or only two of them given back; and one food left.
  gone: {
    seeds: [1, 2],
    jobs: { 'gone-9': gone(foods), 'back-2': gone(foods, foods.slice(3, 5)), 'gone-8': gone(foods.slice(1)) },
  },
  // The time of a step, alone on the graphics card.
  time: {
    seeds: [1, 2],
    jobs: Object.fromEntries(
      (['webgpu', 'webgl2'] as const).flatMap((kind) => [
        [`time-${kind}-all`, time({}, kind)],
        [`time-${kind}-noslime`, time({ slimeRepels: 0 }, kind)],
        [`time-${kind}-none`, time({ slimeRepels: 0, trailGrowth: 0 }, kind)],
      ]),
    ),
  },
};

const [name = '', which = ''] = process.argv.slice(2);
const list = lists[name];
if (!list) throw new Error(`no list ${name}: ${Object.keys(lists).join(', ')}`);
for (const seed of which ? which.split(',').map(Number) : list.seeds)
  for (const [job, plan] of Object.entries(list.jobs))
    console.log(JSON.stringify({ ...plan, name: `${job}-s${seed}`, seed }));
