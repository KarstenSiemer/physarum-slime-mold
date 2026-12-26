// The lists of jobs of go.sh: `node jobs.ts <list>` prints one as JSON.
import { circuitOf, discsOf, rowsOf, type CircuitId } from '../../src/model/circuits.ts';
import type { Job } from './run.gpu.test.ts';

/** The candidates. `today` is the app. */
export const WAYS: Record<string, Partial<Job>> = {
  today: {},
  // The scene as it is, for the count of the built rules (ADR 0132): new seeds.
  built: {},
  // The same with a full tube at 1, the value of the model.
  builtfull: { patch: { flowFull: 1 } },
  // The same with a longer Supply reach than the 900 of the scenes.
  built1200: { patch: { supplyReach: 1200 } },
  built1800: { patch: { supplyReach: 1800 } },
  // Settings of today. Light strength, light avoidance and Light stops growth are at the end of their sliders already.
  far: { patch: { scentDecay: 0.02 } },
  shy: { strain: { attraction: [0.3, 1, 1, 1] } },
  thin: { strain: { deposit: 0.3 } },
  lone: { patch: { shrinkMin: 3 } },
  // The flow and the slime of the Foraging maze.
  flow: { patch: { flow: true, slimeLife: 144 } },
  flow1: { patch: { flow: true, slimeLife: 1 } },
  // Light as a door.
  door: { rules: { door: 'open' } },
  blind: { rules: { door: 'blind' } },
  doorflow: { patch: { flow: true, slimeLife: 144 }, rules: { door: 'open' } },
  doorflow1: { patch: { flow: true, slimeLife: 1 }, rules: { door: 'open' } },
  doorfloor: { patch: { flow: true, slimeLife: 144 }, rules: { door: 'open', floor: 0.2 } },
  doorfloor1: { patch: { flow: true, slimeLife: 1 }, rules: { door: 'open', floor: 0.2 } },
  // Death in the light.
  harm100: { rules: { harm: 1 } },
  harm20: { rules: { harm: 0.2 } },
  harm05: { rules: { harm: 0.05 } },
  harmflow1: { patch: { flow: true, slimeLife: 1 }, rules: { harm: 0.2, floor: 0.2 } },
  // The flow with a battery that never starves, and with ground that opens again soon.
  batt: { patch: { flow: true, slimeLife: 1 }, rules: { door: 'open', battery: 0.2 } },
  battfast: { patch: { flow: true, slimeLife: 1 }, flow: { recover: 0.000162 }, rules: { door: 'open', battery: 0.2 } },
  // The same, and no new tube brings a memory of its own. `tubelow`: with a lower limit of the pressure.
  tube: {
    patch: { flow: true, slimeLife: 1 },
    flow: { recover: 0.000162 },
    rules: { door: 'open', battery: 0.2, inherit: true },
  },
  tubelow: {
    patch: { flow: true, slimeLife: 1 },
    flow: { recover: 0.000162, head: 100 },
    rules: { door: 'open', battery: 0.2, inherit: true },
  },
  // The supply: the plasm without a way to the battery starves.
  supply: {
    patch: { flow: true, slimeLife: 144 },
    bare: true,
    rules: { door: 'open', supply: { steps: 900, reopen: 300 } },
  },
  // The same without a mark on the ground that starved.
  supply0: {
    patch: { flow: true, slimeLife: 144 },
    bare: true,
    rules: { door: 'open', supply: { steps: 900, reopen: 1 } },
  },
  // The same with a faster growth.
  every2: {
    patch: { flow: true, slimeLife: 144, growthEvery: 2 },
    bare: true,
    rules: { door: 'open', supply: { steps: 900, reopen: 1 } },
  },
  every1: {
    patch: { flow: true, slimeLife: 144, growthEvery: 1 },
    bare: true,
    rules: { door: 'open', supply: { steps: 900, reopen: 1 } },
  },
  // The one supply rule of the switches and of the joined rules (one-rule.ts), with the reach in cells.
  ...Object.fromEntries(
    [900, 1350, 1800].map((reach): [string, Partial<Job>] => [
      `one${reach}`,
      {
        patch: { flow: true, slimeLife: 144, growthEvery: 1 },
        bare: true,
        rules: { door: 'open', one: { reach, deposit: 1 } },
      },
    ]),
  ),
  ...Object.fromEntries(
    [0, 0.2, 0.4, 0.6].map((thin): [string, Partial<Job>] => [
      `thin${thin}`,
      {
        patch: { flow: true, slimeLife: 144, growthEvery: 1 },
        bare: true,
        rules: { door: 'open', one: { reach: 1800, deposit: 1, thin } },
      },
    ]),
  ),
  // The form to build: no wait. `finalhalf`: with a Trail of a full tube of 0.5 in place of 1.
  ...Object.fromEntries(
    [1, 0.5].map((trailFull): [string, Partial<Job>] => [
      trailFull === 1 ? 'final' : 'finalhalf',
      {
        patch: { flow: true, slimeLife: 144, growthEvery: 1 },
        bare: true,
        flow: { trailFull },
        rules: { door: 'open', one: { reach: 1800, deposit: 1, levels: 0.4 } },
      },
    ]),
  ),
  // The form with a wait. `full05`: with a Trail of a full tube of 0.5 in place of 1. `common`: thin below 0.2 of a full tube.
  ...Object.fromEntries(
    [
      ['build1200', 1200, 1, 0.4],
      ['build1800', 1800, 1, 0.4],
      ['full05', 1800, 0.5, 0.4],
      ['common', 1800, 1, 0.2],
    ].map(([name, reach, trailFull, levels]): [string, Partial<Job>] => [
      String(name),
      {
        patch: { flow: true, slimeLife: 144, growthEvery: 1 },
        bare: true,
        flow: { trailFull: Number(trailFull) },
        rules: { door: 'open', one: { reach: Number(reach), deposit: 1, wait: 0.05, levels: Number(levels) } },
      },
    ]),
  ),
  // The same with the grace of the joined rules: g<reach>-<deposits of thin trail>.
  ...Object.fromEntries(
    [
      [600, 0.8],
      [900, 0.8],
      [900, 0.4],
      [1800, 0.8],
    ].map(([reach = 0, thin = 0]): [string, Partial<Job>] => [
      `g${reach}-${thin}`,
      {
        patch: { flow: true, slimeLife: 144, growthEvery: 1 },
        bare: true,
        rules: { door: 'open', one: { reach, deposit: 1, thin, grace: 0.05 } },
      },
    ]),
  ),
  // The flow of the app with the door and that faster growth: is the door alone enough then?
  flowfast: { patch: { flow: true, slimeLife: 144, growthEvery: 1 }, rules: { door: 'open' } },
  flowfast1: { patch: { flow: true, slimeLife: 1, growthEvery: 1 }, rules: { door: 'open' } },
  battfast1: {
    patch: { flow: true, slimeLife: 1, growthEvery: 1 },
    flow: { recover: 0.000162 },
    rules: { door: 'open', battery: 0.2 },
  },
  supplyharm: {
    patch: { flow: true, slimeLife: 144 },
    bare: true,
    rules: { harm: 0.2, supply: { steps: 900, reopen: 300 } },
  },
  // Walls in the place of the light.
  walls: { walls: true },
};

/** All rows held for 1,500 steps, then every change of one switch, 300 steps each. */
const STAIR: Job['plan'] = [
  [0, '10'],
  [1500, '11'],
  [3000, '01'],
  [4500, '00'],
  [6000, '10'],
  [7500, '00'],
  [7800, '01'],
  [8100, '11'],
  [8400, '10'],
  [8700, '11'],
  [9000, '01'],
  [9300, '00'],
  [9600, '10'],
];
const stair = (way: string, seed: number, more: Partial<Job> = {}): Job => ({
  name: `stair-${way}-${seed}`,
  scene: 'stair-light',
  seed,
  plan: STAIR,
  until: 9900,
  ...(seed === 1 ? { pics: [1500, 3000, 4500, 6000, 7500] } : {}),
  ...WAYS[way],
  ...more,
});

/** The same with 3,000 steps for each row, so that what is cut off can starve. */
const SLOW: Job['plan'] = STAIR.map(([step, row], i) => [
  i === 0 ? 0 : i < 5 ? 1500 + 3000 * (i - 1) : step + 6000,
  row,
]);
const slow = (way: string, seed: number, more: Partial<Job> = {}): Job =>
  stair(way, seed, {
    name: `slow-${way}-${seed}`,
    plan: SLOW,
    until: 15900,
    ...(seed === 1 ? { pics: [1500, 3000, 4500, 7500, 10500, 13500] } : {}),
    ...more,
  });

/** Rows held for about the time in which the cut-off plasm starves: the worst moment for a switch. */
const MID: Job['plan'] = ['10', '11', '01', '00', '10', '11', '10'].map((row, i) => [
  i === 0 ? 0 : 1500 + 1100 * (i - 1),
  row,
]);
const mid = (way: string, seed: number): Job =>
  stair(way, seed, { name: `mid-${way}-${seed}`, plan: MID, until: 8100, pics: [] });

/** The rows of a scene in an order of the seed, never the same one twice in a row. */
function order(rows: string[], before: string, seed: number): string[] {
  let a = seed * 7919;
  const out = [...rows];
  do {
    for (let i = out.length - 1; i > 0; i--) {
      a = (Math.imul(a, 1103515245) + 12345) >>> 0;
      const k = (a >>> 8) % (i + 1);
      [out[i], out[k]] = [out[k]!, out[i]!];
    }
  } while (out[0] === before);
  return out;
}
const walk = (scene: CircuitId, way: string, seed: number): Job => {
  const c = circuitOf(scene);
  const fast = order(rowsOf(c), c.start, seed);
  // The ways without hunger change nothing in a long hold: the small scenes show it, the large one saves the time.
  const late =
    scene === 'adds-0-to-3' &&
    ![
      'supply0',
      'every1',
      'one900',
      'one1350',
      'one1800',
      'final',
      'finalhalf',
      'built',
      'builtfull',
      'built1200',
      'built1800',
    ].includes(way)
      ? []
      : order(rowsOf(c), fast.at(-1)!, seed + 50);
  const plan: Job['plan'] = [[0, c.start]];
  let at = scene === 'adds-0-to-3' ? 2000 : 1500;
  const pics = [at];
  for (const [rows, hold] of [
    [fast, 300],
    [late, 1200],
  ] as const)
    for (const row of rows) {
      plan.push([at, row]);
      at += hold;
      if (hold === 1200 && pics.length < 5) pics.push(at);
    }
  return {
    name: `${scene}-${way}-${seed}`,
    scene,
    seed,
    plan,
    until: at,
    ...(seed === 1 ? { pics } : {}),
    ...WAYS[way],
  };
};

const LISTS: Record<string, () => Job[]> = {
  smoke: () => [stair('today', 1)],
  hunger: () => ['supply', 'supplyharm', 'batt', 'battfast'].map((w) => slow(w, 1)),
  supply: () => ['supply', 'supplyharm'].map((w) => slow(w, 1)),
  tube: () => ['tube', 'tubelow'].map((w) => slow(w, 1)),
  mark: () => [slow('supply0', 1), mid('supply0', 1), mid('supply', 1)],
  one: () => Object.keys(WAYS).map((w) => stair(w, 1)),
  two: () => [
    ...[
      'today',
      'far',
      'shy',
      'thin',
      'lone',
      'flow',
      'flow1',
      'door',
      'blind',
      'doorflow',
      'doorflow1',
      'harm100',
      'harm20',
      'harm05',
    ].map((w) => stair(w, 2)),
    ...['door', 'battfast', 'supply0'].map((w) => slow(w, 2)),
    slow('door', 1),
    mid('supply0', 2),
  ],
  // The last checks: WebGL2, a cut by hand (in the upper channel, the lamp is on), and the pictures of the large scene.
  last: () => [
    { ...slow('supply0', 1), name: 'gl-slow-supply0-1', kind: 'webgl2' as const },
    ...['today', 'supply0'].flatMap((way) =>
      [1, 2].map((seed): Job => ({
        name: `cut-${way}-${seed}`,
        scene: 'stair-light',
        seed,
        plan: [[0, '10']],
        until: 5500,
        ...WAYS[way],
        cuts: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ step: 1500 + 500 * k, at: [135, 15], radius: 20 })),
      })),
    ),
    ...['today', 'supply0'].map((way): Job => ({
      name: `adds-late-${way}-1`,
      scene: 'adds-0-to-3',
      seed: 1,
      plan: [
        [0, '0110'],
        [2000, '1101'],
      ],
      until: 3300,
      pics: [2000, 3300],
      ...WAYS[way],
    })),
  ],
  growth: () => ['every2', 'every1'].flatMap((w) => [slow(w, 1), walk('two-of-three', w, 2)]),
  // The proposal in every scene.
  proposal: () => [
    slow('every1', 2),
    mid('every1', 1),
    mid('every1', 2),
    walk('two-of-three', 'every1', 1),
    ...[1, 2].flatMap((seed) => [walk('one-plus-one', 'every1', seed), walk('adds-0-to-3', 'every1', seed)]),
    { ...walk('two-of-three', 'every1', 1), name: 'gl-two-of-three-every1-1', kind: 'webgl2' as const },
    { ...LISTS.last!().at(-1)!, ...WAYS.every1, name: 'adds-late-every1-1' },
  ],
  onetry: () => [mid('one1800', 1), mid('one900', 1)],
  onethin: () => [0, 0.2, 0.4, 0.6].flatMap((t) => [mid(`thin${t}`, 1), mid(`thin${t}`, 2)]),
  // The common rule in every scene, against the list `proposal`. `onegl`: WebGL2.
  ...Object.fromEntries(
    ['final', 'finalhalf'].map((way): [string, () => Job[]] => [
      `onefinal-${way}`,
      () => [
        ...[1, 2].flatMap((seed) => [slow(way, seed), mid(way, seed), walk('adds-0-to-3', way, seed)]),
        walk('two-of-three', way, 1),
        walk('one-plus-one', way, 1),
        { ...walk('two-of-three', way, 1), name: `gl-two-of-three-${way}-1`, kind: 'webgl2' as const },
      ],
    ]),
  ),
  // The built rules in the scenes of the app, with seeds that no study used (ADR 0132). `builtgl`: WebGL2.
  built: () =>
    [15, 16, 17, 18].flatMap((seed) => [
      slow('built', seed),
      mid('built', seed),
      ...(['two-of-three', 'one-plus-one', 'adds-0-to-3'] as const).map((scene) => walk(scene, 'built', seed)),
    ]),
  builtgl: () =>
    [23, 24]
      .flatMap((seed) => [
        slow('built', seed),
        mid('built', seed),
        ...(['two-of-three', 'one-plus-one', 'adds-0-to-3'] as const).map((scene) => walk(scene, 'built', seed)),
      ])
      .map((j) => ({ ...j, kind: 'webgl2' as const })),
  // Cuts by hand in the upper channel while the lamp is on, and one over the battery.
  builtcut: () => {
    const { x, y } = discsOf(circuitOf('stair-light'), [270, 100], 'box').battery;
    const battery: [number, number] = [x, y];
    return [
      ...[15, 16, 17, 18].map((seed): Job => ({
        name: `cut-built-${seed}`,
        scene: 'stair-light',
        seed,
        plan: [[0, '10']],
        until: 5500,
        cuts: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ step: 1500 + 500 * k, at: [135, 15], radius: 20 })),
      })),
      ...[15, 16].map((seed): Job => ({
        name: `cut-battery-built-${seed}`,
        scene: 'stair-light',
        seed,
        plan: [
          [0, '10'],
          [1500, '11'],
        ],
        until: 5000,
        cuts: [{ step: 3000, at: battery, radius: 24 }],
      })),
    ];
  },
  // A full tube at 1 in place of 0.5: the scenes where a lamp waits longest.
  // The scene with the longest ways, with the seeds of `built`: how long a lamp waits at a longer reach.
  builtreach: () => [15, 16].flatMap((seed) => ['built1200', 'built1800'].map((way) => walk('adds-0-to-3', way, seed))),
  builtfull: () => [15, 16].flatMap((seed) => [mid('builtfull', seed), walk('adds-0-to-3', 'builtfull', seed)]),
  onegrace: () => ['g600-0.8', 'g900-0.8', 'g900-0.4', 'g1800-0.8'].flatMap((w) => [mid(w, 1), slow(w, 2)]),
  onebuild: () => ['build1200', 'build1800', 'full05', 'common'].flatMap((w) => [mid(w, 1), slow(w, 2)]),
  large: () => [walk('adds-0-to-3', 'every1', 1), walk('adds-0-to-3', 'every1', 2)],
  fastflow: () => [1, 2].flatMap((seed) => ['flowfast', 'flowfast1', 'battfast1'].map((w) => slow(w, seed))),
  // The other scenes: every row for 300 steps, then every row for 1,200 steps, in an order of the seed.
  others: () =>
    [1, 2].flatMap((seed) =>
      (['two-of-three', 'one-plus-one', 'adds-0-to-3'] as const).flatMap((scene) =>
        ['today', 'door', 'supply0'].map((way) => walk(scene, way, seed)),
      ),
    ),
};
const list = LISTS[process.argv[2] ?? ''];
if (list) console.log(JSON.stringify(list()));
