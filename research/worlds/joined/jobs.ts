// Prints a list of jobs for run.gpu.test.ts; go.sh runs and measures it. NOTES.md has the results.
// Usage: node --import ./research/flow/register.mjs research/worlds/joined/jobs.ts <list> [seeds, like 7,8,9]
//
// Shared cells alone, or with growth (rule G, births.ts):
//   forms     the Maze in the forms A to F (see FORMS), forms-noflow the same without the flow
//   grow      Foraging maze and Corn maze from one food, corn-fine the Corn maze on twice the cells
//   grow-app  the same mazes with the settings of the app
//   grow-back both mazes from the other food
//   corn-full the Corn maze with every corridor full at the start, with and without births
//   grow-off  without the flow, and without births
//   grow-values  each value of rule G, the death rate, the agents per cell and the Flow strength halved and doubled
//   webgl2    grow and form E on WebGL2
// Growth, flow and rim rules together (`on`), beside growth alone (`off`):
//   mazes, corn, back, block, dish, look   the criteria of NOTES.md
//   off-maze, off-dish, off-corn           one rule off at a time
//   values-maze, values-dish, values-corn  each value halved and doubled
//   noflow, flow24, full-flow, full-why, corner, time
// The rim rules in the scene Closed rim, to compare with ../room.c:
//   closed    with the rules and without; digests: the same bytes with and without the hooks (PLAIN=1)
import { CORN_MAZE, presetById, type EnvShape } from '../../../src/model/presets.ts';

interface Job {
  name: string;
  scene: string;
  seed: number;
  patch: Record<string, unknown>;
  rim?: object | undefined;
  birth?: object | undefined;
  rule?: object;
  [key: string]: unknown;
}
interface Over {
  rim?: object;
  birth?: object;
  patch?: object;
  rule?: object;
}

const [list = '', which = '7,8,9'] = process.argv.slice(2);
const SEEDS = which.split(',').map(Number);
const by = (from: number, to: number, d: number) => Array.from({ length: (to - from) / d + 1 }, (_, i) => from + i * d);

// ---- The settings

/** The strain of Closed rim. */
const strain = {
  ...{ sensorAngle: 37, rotationAngle: 35, randomTurn: 0.06, sensorOffset: 1, sensorAdd: 30, stepSize: 0.3 },
  ...{ stepAdd: 4.7, thickTrail: 30, lookAhead: 5, stepNoise: 0.7, crowdLimit: 64, decay: 0.3, deposit: 5 },
};
const base = { collisions: false, capacity: 2.4, flowStrength: 24, clearGel: 1, bloom: 0.3, growth: false };
/** The rim rules that differ from RIM (maps.ts) when they join with growth. */
const JOINED = { kk: 0.14, bb: 60, bf: 6 };
const rules = (on: boolean) => ({
  strain,
  rule: { death: 0.15 },
  birth: { chance: 0.01, lo: 0.15, hi: on ? 30 : 6 },
  ...(on ? { rim: JOINED } : {}),
});
const order = (on: boolean) => ({ stepOrder: on ? 'move-first' : 'sense-first' });
const tag = (on: boolean) => (on ? 'on' : 'off');

// ---- The scenes

/** The Maze, every corridor full at the start. No births. */
const full = (seed: number, on = true): Job => ({
  name: `full-${tag(on)}-s${seed}`,
  scene: 'maze',
  seed,
  steps: [500, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000, 15000],
  pics: [500, 15000],
  ...rules(on),
  birth: undefined,
  patch: { ...base, layout: 'mixed', density: 2.4, ...order(on) },
});
const foraging = (seed: number, on = true): Job => ({
  name: `fm-${tag(on)}-s${seed}`,
  scene: 'foraging-maze',
  seed,
  steps: [1000, 2000, 3000, 4000, 5000, 6000, 8000, 10000, 15000, 20000],
  pics: [1000, 4000, 20000],
  ...rules(on),
  patch: { ...base, ...order(on) },
});
/** The Corn maze, on twice the cells: corridors of 68 cells. */
const corn = (seed: number, on = true, to = 16000): Job => ({
  name: `corn-${tag(on)}-s${seed}`,
  scene: 'corn-maze',
  seed,
  steps: by(500, to, 500),
  pics: [3000, 6000, 9000, to],
  dump: [480, 320],
  ...rules(on),
  patch: { ...base, lattice: [960, 640], ...order(on) },
});
/** The Corn maze on its own cells. */
const cornOwn = (seed: number): Job => ({
  ...corn(seed, false),
  name: `corn34-off-s${seed}`,
  patch: { ...base, ...order(false) },
});
/**
 * The Corn maze with one more wall across the corridor of the shortest route (706 cells) at a place where another route
 * passes: the shortest is then 746 cells long. All six routes share the rest of the way, so most other walls close all.
 */
function cornBlocked(): EnvShape[] {
  const env = presetById('corn-maze')!.env!;
  const walls = env.slice(2);
  // The shapes are linear in the rooms: take the scale from two walls.
  const at = (axis: 0 | 1, v: number) => {
    const p = CORN_MAZE.walls.flatMap((w, i) => [
      [w[axis], walls[i]!.at[axis]],
      [w[axis + 2]!, walls[i]!.to![axis]],
    ]) as [number, number][];
    const [a, b] = [p[0]!, p.find((q) => q[0] !== p[0]![0])!];
    return a[1] + ((v - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
  };
  return [...env, { kind: 'wall', at: [at(0, 3), at(1, 7)], to: [at(0, 3), at(1, 8)], r: walls[0]!.r }];
}
const back = (j: Job): Job => ({ ...j, name: `back-${j.name}`, flip: true });
const block = (j: Job): Job => ({ ...j, name: `block-${j.name}`, env: cornBlocked() });

/** The open dish: about 50 agents on the food in the middle, five foods around it, no walls. */
const spot = (r: number, deg: number) => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];
const FOODS = [[0, 0], spot(0.36, 20), spot(0.4, 95), spot(0.34, 160), spot(0.42, 230), spot(0.37, 300)];
const dish = (seed: number, on = true, steps = [1500, 2500, 3500, 5000, 10000, 20000]): Job => ({
  name: `dish-${tag(on)}-s${seed}`,
  scene: 'food-ring',
  seed,
  steps,
  pics: steps,
  bins: true,
  ...rules(on),
  env: FOODS.map((at) => ({ kind: 'food', at, r: 0.006 })),
  shot: { size: [1200, 1200] },
  patch: {
    ...{ ...base, flowStrength: 90, lattice: [1536, 1536], slimeLife: 0, fineTraces: 1, relief: 1 },
    ...order(on),
  },
});
/** The dish on 1,024 cells a side, with 1,024 / 1,536 of the Flow strength. */
const small = (seed: number): Job => {
  const j = dish(seed, true, [1500, 6000]);
  return { ...j, name: `small-on-s${seed}`, patch: { ...j.patch, flowStrength: 60, lattice: [1024, 1024] } };
};
/** A run up to sizes of the colony, with pictures. */
const upTo = (j: Job, name: string, sizes: number[], until: number) => ({
  ...j,
  ...{ name, sizes, until, steps: undefined, pics: undefined },
  shot: { size: [1200, 1200], scale: 1 },
  zoom: { size: [900, 900], center: [1040, 500], scale: 0.4 },
});
const closed = (seed: number, on: boolean): Job => ({
  ...{ name: `closed-${tag(on)}-s${seed}`, scene: 'closed-rim', seed, patch: {} },
  ...(on ? { rim: {} } : {}),
});

// ---- The forms of the Maze (512 x 320 cells, 15,000 steps)

const FORMS: Record<string, Pick<Job, 'patch' | 'rule'> & { strain?: object }> = {
  A: { patch: {} }, // as in the app
  B: { patch: { collisions: false } }, // the agents share cells, nothing else
  C: { patch: { collisions: false, density: 1.2 }, strain }, // the strain of Closed rim
  D: { patch: { collisions: false, density: 2.4, flowStrength: 24 }, strain: { ...strain, stepAdd: 1 } },
  E: {
    patch: { collisions: false, density: 2.4, flowStrength: 24, layout: 'center' },
    strain,
    rule: { death: 0.15 },
  },
  F: { patch: { collisions: false, density: 2.4, flowStrength: 24 }, strain, rule: { death: 0.15 } }, // starts full
};
const form = (k: string, seed: number): Job => ({
  ...{ name: `${k}-s${seed}`, scene: 'maze', seed, steps: [500, 1500, 3000, 5000, 7500, 10000, 15000] },
  ...FORMS[k]!,
});

// ---- Changes

const change = (j: Job, name: string, over: Over): Job => ({
  ...j,
  name: `${name}-${j.name}`,
  rim: j.rim && { ...j.rim, ...over.rim },
  birth: j.birth && { ...j.birth, ...over.birth },
  patch: { ...j.patch, ...over.patch },
  rule: { ...j.rule, ...over.rule },
});
const vary = (j: Job, overs: Record<string, Over>) =>
  Object.entries(overs).map(([name, over]) => change(j, name, over));
const pick = (overs: Record<string, Over>, ...names: string[]) => Object.fromEntries(names.map((n) => [n, overs[n]!]));

const OFF: Record<string, Over> = {
  noturn: { rim: { tr: 0 } },
  nostarve: { rim: { da: 0 } },
  notension: { rim: { ts: 0 } },
  noground: { rim: { na: 0 } },
  noround: { rim: { kk: 1 / 9 } },
  nofront: { rim: { bb: 0 } },
  nobehind: { rim: { bf: 0 } },
  hi6: { birth: { hi: 6 } },
  sense: { patch: { stepOrder: 'sense-first' } },
  norim: { rim: { tr: 0, da: 0, ts: 0, na: 0 } },
};
// The corner weight can not be doubled: above 0.1667 (a quarter of the variance) a side cell gets a weight below 0.
const VALUES: Record<string, Over> = {
  'kk-half': { rim: { kk: 0.07 } },
  'kk-most': { rim: { kk: 0.1666 } },
  'chance-half': { birth: { chance: 0.005 } },
  'chance-double': { birth: { chance: 0.02 } },
  'hi-half': { birth: { hi: 15 } },
  'hi-double': { birth: { hi: 60 } },
  'bb-half': { rim: { bb: 30 } },
  'bb-double': { rim: { bb: 120 } },
  'bf-half': { rim: { bf: 3 } },
  'bf-double': { rim: { bf: 12 } },
};
const flow = (of: number): Record<string, Over> => ({
  'flow-half': { patch: { flowStrength: of / 2 } },
  'flow-double': { patch: { flowStrength: of * 2 } },
});
const GROW: Record<string, Over> = {
  'chance-half': { birth: { chance: 0.005 } },
  'chance-double': { birth: { chance: 0.02 } },
  'lo-half': { birth: { lo: 0.075 } },
  'lo-double': { birth: { lo: 0.3 } },
  'hi-half': { birth: { hi: 3 } },
  'hi-double': { birth: { hi: 12 } },
  'death-half': { rule: { death: 0.075 } },
  'death-double': { rule: { death: 0.3 } },
  'capacity-half': { patch: { capacity: 1.2 } },
  'capacity-double': { patch: { capacity: 4.8 } },
  ...flow(24),
};
const grown = (s: number) => [foraging(s, false), cornOwn(s)];
const inApp = ({ name, scene, seed, steps }: Job): Job => ({ name: `app-${name}`, scene, seed, steps, patch: {} });
const each = (make: (seed: number) => Job[]) => () => SEEDS.flatMap(make);

const lists: Record<string, () => object[]> = {
  forms: each((s) => Object.keys(FORMS).map((k) => form(k, s))),
  'forms-noflow': each((s) => ['A', 'D', 'E'].map((k) => change(form(k, s), 'noflow', { patch: { flow: false } }))),
  grow: each(grown),
  'corn-fine': each((s) => [corn(s, false)]),
  'grow-app': each((s) => grown(s).map(inApp)),
  'grow-back': each((s) => grown(s).map(back)),
  'corn-full': each((s) => {
    const j = change(cornOwn(s), 'full', { patch: { layout: 'mixed', density: 2.4 } });
    return [j, { ...j, name: `nobirth-${j.name}`, birth: undefined }];
  }),
  'grow-off': each((s) =>
    grown(s).flatMap((j) => [
      change(j, 'noflow', { patch: { flowStrength: 0 } }),
      { ...j, name: `nobirth-${j.name}`, birth: undefined },
    ]),
  ),
  'grow-values': each((s) => grown(s).flatMap((j) => vary(j, GROW))),
  webgl2: each((s) => [...grown(s), form('E', s)].map((j) => ({ ...j, name: `gl-${j.name}`, kind: 'webgl2' }))),

  mazes: each((s) => [full(s), full(s, false), foraging(s), foraging(s, false)]),
  corn: each((s) => [corn(s), corn(s, false)]),
  back: each((s) => [back(corn(s, true, 14000))]),
  block: each((s) => [block(corn(s)), block(back(corn(s)))]),
  dish: each((s) => [dish(s), dish(s, false)]),
  look: each((s) => [
    ...[true, false].map((on) => upTo(dish(s, on), `look-${tag(on)}-s${s}`, [430], 4000) as unknown as Job),
    ...[true, false].map((on) => upTo(closed(s, on), `look-closed-${tag(on)}-s${s}`, [430], 4000) as unknown as Job),
  ]),
  'off-maze': each((s) => vary(foraging(s), OFF)),
  'off-dish': each((s) => [small(s), ...vary(small(s), OFF)]),
  'off-corn': each((s) => vary(corn(s), pick(OFF, 'nobehind', 'norim', 'nofront'))),
  'values-maze': each((s) => vary(foraging(s), { ...VALUES, ...flow(24) })),
  'values-dish': each((s) => vary(small(s), { ...VALUES, ...flow(60) })),
  'values-corn': each((s) =>
    vary(corn(s, true, 12000), {
      ...pick(VALUES, 'bf-half', 'bf-double', 'chance-half', 'hi-half', 'bb-half'),
      ...flow(24),
    }),
  ),
  noflow: each((s) => [full(s), foraging(s), corn(s)].map((j) => change(j, 'noflow', { patch: { flowStrength: 0 } }))),
  // The open dish with the Flow strength of the mazes.
  flow24: each((s) => [change(dish(s, true, [2500, 5000, 10000]), 'flow24', { patch: { flowStrength: 24 } })]),
  'full-flow': each((s) => [full(s), full(s, false)].map((j) => change(j, 'flow12', { patch: { flowStrength: 12 } }))),
  // Why does the full Maze lose most of its agents by step 1,000?
  'full-why': each((s) =>
    [{ ...full(s), steps: by(100, 3000, 100), pics: [] }].flatMap((j) => [
      j,
      ...vary(j, { ...pick(OFF, 'noround', 'sense'), ...pick(GROW, 'death-half', 'death-double'), ...flow(24) }),
    ]),
  ),
  // The corner weight of the mean, at a radius of about 290 cells.
  corner: each((s) =>
    [1 / 9, 0.1225, 0.13, 0.135, 0.14].map((kk) => ({
      ...change(small(s), `corner${kk.toFixed(4)}`, { rim: { kk } }),
      steps: [1500],
      pics: [1500],
    })),
  ),
  time: () => [small(SEEDS[0]!)],

  closed: each((s) => [true, false].map((on) => ({ ...closed(s, on), sizes: [430, 600], until: 4600 }))),
  digests: each((s) => [
    { ...closed(s, false), name: `closed-s${s}`, steps: [300], sha: true },
    { ...foraging(s, false), name: `fm-s${s}`, steps: [1000], pics: [], sha: true },
  ]),
  // Under a minute: every part of the runner once.
  smoke: () => [
    { ...closed(7, true), steps: [50], bins: true },
    { ...foraging(7), steps: [100], pics: [100] },
    { ...foraging(7, false), name: 'gl-fm-off-s7', kind: 'webgl2', steps: [100], pics: [] },
  ],
};
const jobs = lists[list];
if (!jobs) throw new Error(`no list ${list}; there are ${Object.keys(lists).join(', ')}`);
console.log(JSON.stringify(jobs()));
