// The candidates for the presets as lists of jobs for run.sh. No GPU:
//   node --import ./research/flow/register.mjs research/strains/candidates.ts <output folder> [options]
//
// It writes five lists into the folder:
//   one.json        the 16 candidates with one agent per cell, 2 seeds each, and run D7
//   shared.json     the 16 candidates in shared cells, 2 seeds each, and variants of the five without a Crowd limit
//   rim-today.json  why a second strain fails in Closed rim: the runs D0 to D6, and the test of the trail level
//   pairs-rim.json  Closed rim as strain A, and each other candidate as strain B with four relations
//   pairs-more.json the pairs without Closed rim, 2 seeds each
//
// --levels <results.jsonl>  the results of one.json and shared.json (files with a comma between them): the pairs then
//                           use the measured trail level of each strain and not the formula. Use a new output folder for
//                           such a run, because run.sh skips names that have a result.
// --with s02,s09b           only these candidates as strain B of pairs-rim.json (also variants)
//
// All numbers come from the papers of Jones, the scenes of this app and Fogleman's scenes in it (MIT), or are guesses.
// No number comes from 36 Points or from the programs of Bleuje.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Settings, Strain } from '../../src/model/params';
import { louder, settingsOf, stepsOf, type Job } from './job';
import { readRows } from './judge';

interface Candidate {
  id: string;
  mode: Job['mode'];
  agents: number;
  layout: Settings['layout'];
  strain: Partial<Strain>;
  self: number;
  global?: Job['global'];
}

type J = [id: string, sa: number, ra: number, so: number, ss: number, dec: number, dep: number, rt: number, n: number];
const one = ([id, sensorAngle, rotationAngle, sensorOffset, stepSize, decay, deposit, randomTurn, agents]: J) => ({
  id,
  mode: 'one' as const,
  agents,
  layout: 'mixed' as const,
  strain: { sensorAngle, rotationAngle, sensorOffset, stepSize, decay, deposit, randomTurn },
});
const follow = (rows: J[]): Candidate[] => rows.map((r) => ({ ...one(r), self: 1 }));
const flee = (rows: J[]): Candidate[] => rows.map((r) => ({ ...one(r), self: -1 }));

const ONE: Candidate[] = [
  ...follow([
    ['j01-living-net', 22.5, 45, 9, 1, 0.1, 5, 0, 0.15],
    ['j02-soap-film', 45, 45, 9, 1, 0.1, 5, 0, 0.15],
    ['j03-fine-net', 22.5, 45, 5, 1, 0.1, 5, 0, 0.15],
    ['j04-wide-net', 22.5, 45, 20, 1, 0.1, 5, 0, 0.15],
    ['j05-thick-veins', 45, 45, 13, 1, 0.05, 2.5, 0, 0.25],
    ['j06-film-with-holes', 45, 45, 15, 1, 0.1, 5, 0, 0.3],
    ['j07-fast-scouts', 15, 22.5, 12, 2, 0.2, 11.5, 0.01, 0.06],
    ['j08-labyrinth', 90, 45, 9, 1, 0.1, 5, 0, 0.2],
    ['j09-islands', 135, 67.5, 9, 1, 0.1, 5, 0, 0.15],
  ]),
  ...flee([
    ['j10-spots', 45, 45, 40, 1, 0.1, 5, 0, 0.2],
    ['j11-pearls', 45, 45, 16, 1, 0.1, 5, 0, 0.15],
    ['j12-stripes', 112.5, 67.5, 13, 1, 0.1, 5, 0, 0.2],
  ]),
  ...follow([
    ['j13-streams', 45, 20, 12, 1.4, 0.1, 5, 0.01, 0.12],
    ['j14-whirls', 100, 17.5, 17, 1.4, 0.15, 8, 0, 0.12],
    ['j15-comet-heads', 22.5, 22.5, 20, 2, 0.3, 19.5, 0.02, 0.05],
    ['j16-moss', 30, 60, 6, 1, 0.3, 19.5, 0.05, 0.2],
  ]),
];

/** Extra sensor distance, Extra step, Thick trail, Look ahead, Uneven steps. */
type Extra = [number, number, number, number, number];
type S = [...J, crowd: number, layout: 'center' | 'mixed', extra?: Extra];
const shared = ([id, sa, ra, so, ss, dec, dep, rt, n, crowdLimit, layout, extra]: S, self = 1): Candidate => {
  const [sensorAdd, stepAdd, thickTrail, lookAhead, stepNoise] = extra ?? [0, 0, 40, 0, 0];
  const { strain } = one([id, sa, ra, so, ss, dec, dep, rt, n]);
  const rules = { sensorAdd, stepAdd, thickTrail, lookAhead, stepNoise, crowdLimit };
  return { id, mode: 'shared', agents: n, layout, strain: { ...strain, ...rules }, self };
};

const SHARED: Candidate[] = [
  shared(['s01-closed-rim', 37, 35, 1, 0.3, 0.3, 15, 0.06, 0.87, 64, 'center', [30, 4.7, 90, 5, 0.7]]),
  shared(['s02-lace', 37, 35, 1, 0.3, 0.3, 15, 0.06, 0.8, 64, 'center', [20, 4.7, 90, 5, 0.7]]),
  shared(['s03-large-holes', 37, 35, 1, 0.3, 0.3, 15, 0.06, 0.87, 64, 'center', [40, 4.7, 90, 5, 0.7]]),
  shared(['s04-coral', 45, 45, 1.5, 0.45, 0.4, 20, 0.05, 0.6, 16, 'center', [30, 4.55, 160, 4, 0.5]]),
  shared(['s05-bare-branches', 37, 60, 1, 0.3, 0.3, 15, 0.02, 0.8, 64, 'center', [30, 4.7, 90, 4, 0.7]]),
  shared(['s06-slow-pudding', 37, 35, 1, 0.3, 0.3, 15, 0.06, 0.6, 32, 'center', [30, 4.7, 90, 8, 1]]),
  shared(['s07-red-tubes', 35.5, 62, 53.5, 0.45, 0.09, 4.5, 0.06, 0.3, 64, 'center', [10.5, 4.7, 14, 5, 0.7]]),
  shared(['s08-threads', 72.5, 62, 5.5, 0.45, 0.9, 45, 0.06, 0.4, 64, 'center', [30, 4.7, 135, 5, 0.7]]),
  shared(['s09-silk', 35, 40, 18, 1.4, 0.6, 30, 0, 1, 0, 'mixed']),
  shared(['s10-soft-net', 22.5, 45, 14, 1, 0.3, 15, 0, 1, 16, 'mixed']),
  shared(['s11-honeycomb', 50.4, 55.6, 43, 2.85, 0.7, 35, 0, 2, 0, 'mixed']),
  shared(['s12-cyclones', 99.4, 17.5, 17.4, 2.15, 0.72, 36, 0, 2, 0, 'mixed']),
  shared(['s13-dunes', 57.3, 112.9, 44.2, 1.4, 0.84, 42, 0, 1.5, 0, 'mixed']),
  shared(['s14-dot-lattice', 4.9, 107.9, 1.7, 2.3, 0.86, 43, 0, 1, 0, 'mixed']),
  shared(['s15-leopard', 45, 45, 30, 1, 0.2, 10, 0, 0.5, 16, 'mixed'], -1),
  shared(['s16-wild-scouts', 25, 25, 8, 0.8, 0.5, 25, 0.02, 0.3, 8, 'center', [10, 4, 90, 3, 0.5]]),
];
/**
 * Without a Crowd limit the trail of a tube grows with every agent in it: a strain of the Two-strain weave had a level
 * of 310 to 1,700 against 27 of Closed rim (first smoke runs). Such a strain drowns every other one, and no weight up to
 * 2 makes up for it. So each of the five also runs with a limit (b), and once as in its scene: two passes, sense first
 * (c), which tells whether its look stands alone at all.
 */
const NO_LIMIT = SHARED.filter((c) => c.strain.crowdLimit === 0);
const LIMITED = NO_LIMIT.map((c) => ({ ...c, id: c.id.replace('-', 'b-'), strain: { ...c.strain, crowdLimit: 16 } }));
const AS_SCENE = NO_LIMIT.map((c): Candidate => ({
  ...c,
  id: c.id.replace('-', 'c-'),
  strain: { ...c.strain, deposit: 5 },
  global: { diffusion: 2, stepOrder: 'sense-first' },
}));
const ALL = [...ONE, ...SHARED, ...LIMITED, ...AS_SCENE];
const find = (start: string) => {
  const c = ALL.find((x) => x.id.startsWith(`${start}-`));
  if (!c) throw new Error(`no candidate ${start}`);
  return c;
};
const short = (c: Candidate) => c.id.split('-')[0]!;

/** Weights: A on B, B on A. The name says what A is. */
const RELATIONS = {
  rivals: [-1, -1],
  neighbours: [-0.3, -0.3],
  hunter: [1.2, -1.5],
  hunted: [-1.5, 1.2],
  shadow: [0.7, 0],
  lodger: [-1.5, 0],
  host: [0, -1.5],
  swapped: [1.6, 1.6],
} as const;
type Relation = keyof typeof RELATIONS;

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: { levels: { type: 'string' }, with: { type: 'string' } },
});

/** The measured trail level of each candidate, the geometric mean of its runs. Empty: the formula gives 50 to all. */
const levels = new Map<string, number>();
if (opt.levels) {
  const all = new Map<string, number[]>();
  for (const r of readRows(...opt.levels.split(','))) {
    const level =
      r.error === undefined && r.states.at(-1)!.strains.length === 1 ? r.states.at(-1)!.strains[0]!.level : 0;
    const id = r.name.replace(/\.\d+$/, '');
    if (level > 0) all.set(id, [...(all.get(id) ?? []), Math.log(level)]);
  }
  for (const [id, v] of all) levels.set(id, Math.exp(v.reduce((a, b) => a + b, 0) / v.length));
}
const levelOf = (c: Candidate) => {
  const level = levels.get(c.id);
  if (opt.levels && level === undefined) console.log(`no measured level of ${c.id}: the formula stands in`);
  return level ?? 50;
};

/** WebGL2 runs 4,194,304 agents: 1.77 per cell on the grid of Closed rim. More would not fit into that scene. */
const MOST = 1.77;

function pair(a: Candidate, b: Candidate, relation: Relation, layout: Settings['layout'], name: string): Job {
  const sum = a.agents + b.agents;
  const most = Math.max(a.agents, b.agents);
  const [ofA, ofB] = RELATIONS[relation];
  // Strain A stays as it is, and B gets its trail level.
  const factor = levelOf(a) / levelOf(b);
  return {
    name,
    mode: a.mode,
    density: a.mode === 'one' ? Math.min(0.35, sum) : Math.min(MOST, sum),
    global: { layout },
    strains: [
      { ...a.strain, share: a.agents / most },
      { ...louder(b.strain, factor), share: b.agents / most },
    ],
    weights: [
      [a.self, ofA],
      [ofB, b.self],
    ],
    note: `${a.id} + ${b.id}, ${relation}, ${layout}, trail of B times ${factor.toFixed(2)}`,
  };
}

const SMALL = { one: [512, 512], shared: [1024, 1024] } as const;
const STEPS = { one: [500, 2000, 6000], shared: [500, 1500, 4000] } as const;
const frame = (mode: Job['mode']) => ({
  lattice: [...SMALL[mode]] as [number, number],
  steps: [...STEPS[mode]],
});
const seeds = (jobs: Job[], n = 2): Job[] =>
  Array.from({ length: n }, (_, k) =>
    jobs.map((j) => ({ ...j, name: `${j.name}.${String(k + 1)}`, seed: k + 1 })),
  ).flat();

const alone = (c: Candidate): Job => ({
  name: c.id,
  mode: c.mode,
  ...frame(c.mode),
  density: c.agents,
  global: { layout: c.layout, ...c.global },
  strains: [c.strain],
  weights: [[c.self]],
});

// One agent per cell, and run D7: what "Add strain" does in Transport network, today and with agents of its own.
const network = (name: string, density: number, n: number): Job => ({
  name,
  mode: 'one',
  scene: 'network',
  ...frame('one'),
  density,
  strains: Array.from({ length: n }, () => ({})),
});
const oneJobs = [
  ...seeds([network('d7-alone', 0.15, 1), network('d7-today', 0.15, 2), network('d7-own-agents', 0.3, 2)]),
  ...seeds(ONE.map(alone)),
];
const sharedJobs = [...seeds([...SHARED, ...LIMITED].map(alone)), ...seeds(AS_SCENE.map(alone), 1)];

// Closed rim as strain A, on the grid of its scene: why a copy looks bad (D0 to D6).
const rim = (
  name: string,
  density: number,
  layout: Settings['layout'],
  strains: Partial<Strain>[],
  weight = -1,
): Job => ({
  name,
  mode: 'shared',
  scene: 'closed-rim',
  steps: [500, 1500, 3000],
  density,
  global: { layout },
  strains,
  weights: strains.map((_, i) => strains.map((_, j) => (i === j ? 1 : weight))),
});
const diagnosis = [
  rim('d-scene', 1.2, 'center', [{}]),
  rim('d0-today', 1.2, 'center', [{}, {}]),
  rim('d1-half-alone', 0.6, 'center', [{}]),
  rim('d2-own-agents', 1.74, 'center', [{}, {}]),
  rim('d3-colonies', 1.2, 'colonies', [{}, {}]),
  rim('d4-own-agents-colonies', 1.74, 'colonies', [{}, {}]),
  rim('d5-ignore', 1.74, 'colonies', [{}, {}], 0),
  rim('d6-loud-b', 1.74, 'colonies', [{}, { deposit: 15, thickTrail: 90 }]),
];
// The trail level: times 4 must give the numbers of times 1 (level and trail times 4), times 3 the same look.
const level = [1, 4, 3].map((k): Job => ({
  ...rim(`level-times-${String(k)}`, 1.2, 'center', [{ deposit: 5 * k, thickTrail: 30 * k }]),
  lattice: [1024, 1024],
  steps: [300, 800, 1500],
}));

const s01 = find('s01');
const others = opt.with ? opt.with.split(',').map(find) : SHARED.filter((c) => c !== s01);
const rimPairs = others.flatMap((b) =>
  (['rivals', 'neighbours', 'hunted', 'host'] as const).map((relation) => {
    // A strain that needs a centre gets a colony of its own where the two fight, and the shared disc of Siege where one
    // only makes room. A strain that fills the grid from the start gets the layout Mixed.
    const split = relation === 'rivals' || relation === 'hunted' ? 'colonies' : 'center';
    const layout = b.layout === 'center' ? split : 'mixed';
    return { ...pair(s01, b, relation, layout, `rim-${short(b)}-${relation}`), ...frame('shared') };
  }),
);

const MORE: [a: string, b: string, relation: Relation, layout: Settings['layout']][] = [
  ['s08', 's07', 'lodger', 'center'],
  ['s14', 's11', 'lodger', 'mixed'],
  ['s09', 's03', 'shadow', 'mixed'],
  ['s12', 's10', 'neighbours', 'mixed'],
  ['j01', 'j02', 'neighbours', 'mixed'],
  ['j11', 'j04', 'lodger', 'mixed'],
  ['j07', 'j08', 'hunter', 'mixed'],
  ['j01', 'j01', 'swapped', 'mixed'],
];
const morePairs = seeds(
  MORE.map(([a, b, relation, layout]) => {
    const [ca, cb] = [find(a), find(b)];
    return { ...pair(ca, cb, relation, layout, `${a}-${b}-${relation}`), ...frame(ca.mode) };
  }),
);

/**
 * Seconds of a job, fitted by hand to the smoke runs (768 x 768 cells, M3 Pro, another campaign on the GPU). The
 * low number is their best state, the high one has the steps 2.2 times as slow, as in the second smoke run.
 */
function seconds(job: Job): [number, number] {
  const s = settingsOf(job);
  const [w, h] = s.lattice ?? [1536, 1536];
  const cells = (w * h) / 1e6;
  const perStep = 0.3 + (s.collisions ? 1.5 * cells : 0.7 * cells + 0.8 * cells * s.density);
  const steps = ((stepsOf(job).at(-1)! + 32) * perStep) / 1000;
  const rest = cells * (0.4 + 0.8 * s.strains.length);
  return [steps + rest, 2.2 * steps + rest];
}

const out = positionals[0];
if (!out) throw new Error('usage: candidates.ts <output folder> [options]');
mkdirSync(out, { recursive: true });
const lists: Record<string, Job[]> = {
  one: oneJobs,
  shared: sharedJobs,
  'rim-today': [...seeds(diagnosis), ...level],
  'pairs-rim': rimPairs,
  'pairs-more': morePairs,
};
for (const [name, jobs] of Object.entries(lists)) {
  const time = [0, 1].map((k) => jobs.reduce((a, j) => a + seconds(j)[k]!, 0) / 60);
  writeFileSync(join(out, `${name}.json`), `${JSON.stringify(jobs, null, 1)}\n`);
  console.log(`${name}.json: ${String(jobs.length)} jobs, about ${time.map((t) => t.toFixed(0)).join(' to ')} minutes`);
}
