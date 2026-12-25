// The lists of jobs: node --import ./research/flow/register.mjs research/cut/jobs.ts <list> prints one as JSON.
import type { Job } from './run.gpu.test';
import type { Rule } from './rules';

export const RULES: Record<string, Rule> = {
  old: { kind: 'old' },
  area: { kind: 'area', draws: 8 },
  agent: { kind: 'agent', draws: 8, offset: 1 },
  edge: { kind: 'edge' },
  near: { kind: 'near', draws: 8 },
  die: { kind: 'die' },
};
const after = [0, 100, 500, 2000];
type Case = Omit<Job, 'name' | 'rule'>;

/** The cut of the owner: one stroke of a second straight through the colony. */
export const CASES: Record<string, Case> = {
  rim: {
    scene: 'closed-rim',
    seed: 1,
    at: 700,
    hold: 60,
    radius: 35,
    from: [0.2, 0.5],
    to: [0.8, 0.5],
    after,
    size: [800, 800],
  },
  three: {
    scene: 'three-strains',
    seed: 1,
    at: 300,
    hold: 60,
    radius: 45,
    from: [0.58, 0.1],
    to: [0.58, 0.95],
    after,
    size: [800, 500],
  },
  // One agent per cell in the extended model without growth: the scene Transport network from a spot in the middle.
  // No scene of the app is so but the Maze.
  single: {
    scene: 'network',
    seed: 1,
    patch: { model: 'extended', layout: 'center', lattice: [400, 400] },
    at: 1000,
    hold: 60,
    radius: 12,
    from: [0.2, 0.5],
    to: [0.8, 0.5],
    after,
    size: [800, 800],
    kind: 'webgl2',
  },
  maze: {
    scene: 'maze',
    seed: 1,
    at: 1500,
    hold: 60,
    radius: 14,
    from: [0.1, 0.5],
    to: [0.9, 0.5],
    after,
    size: [800, 500],
    kind: 'webgl2',
  },
  // Six colonies of one strain: a cut through one, and one over the whole of it.
  six: {
    scene: 'closed-rim',
    seed: 1,
    at: 400,
    hold: 60,
    radius: 35,
    from: [0.65, 0.5],
    to: [0.89, 0.5],
    after,
    size: [800, 800],
  },
  sixall: {
    scene: 'closed-rim',
    seed: 1,
    at: 400,
    hold: 60,
    radius: 190,
    from: [0.77, 0.5],
    to: [0.77, 0.5],
    after,
    size: [800, 800],
  },
  // The whole colony lies in the wound.
  whole: {
    scene: 'closed-rim',
    seed: 1,
    at: 300,
    hold: 60,
    radius: 330,
    from: [0.5, 0.5],
    to: [0.5, 0.5],
    after,
    size: [800, 800],
  },
  wall: {
    scene: 'closed-rim',
    seed: 1,
    at: 700,
    hold: 10,
    wall: true,
    radius: 35,
    from: [0.2, 0.5],
    to: [0.8, 0.5],
    after,
    size: [800, 800],
  },
  // The whole colony lies under the wall.
  wallall: {
    scene: 'closed-rim',
    seed: 1,
    at: 300,
    hold: 10,
    wall: true,
    radius: 260,
    from: [0.5, 0.5],
    to: [0.5, 0.5],
    after,
    size: [800, 800],
  },
  // Nearly the whole colony lies in the wound, or under the wall: only the ends of its arms stick out.
  most: {
    scene: 'closed-rim',
    seed: 1,
    at: 300,
    hold: 60,
    radius: 170,
    from: [0.5, 0.5],
    to: [0.5, 0.5],
    after,
    size: [800, 800],
  },
  wallmost: {
    scene: 'closed-rim',
    seed: 1,
    at: 300,
    hold: 10,
    wall: true,
    radius: 170,
    from: [0.5, 0.5],
    to: [0.5, 0.5],
    after,
    size: [800, 800],
  },
};

/** Every rule on one case, and the case without a tool (`none`). The rule `agent` needs slot = id, so no sort. */
function every(name: string, names = Object.keys(RULES), more: Partial<Job> = {}): Job[] {
  const c = CASES[name]!;
  return [
    { ...c, name: `${name}-none`, rule: { kind: 'old' }, radius: 0, mark: c.radius, ...more },
    ...names.map((r) => ({
      ...c,
      name: `${name}-${r}`,
      rule: RULES[r]!,
      ...(r === 'agent' ? { sort: 0 } : {}),
      ...more,
    })),
  ];
}

const six = (r: string): Partial<Job> => ({ rule: { ...RULES[r]!, spots: 6 } });
const LISTS: Record<string, (() => Job[]) | undefined> = {
  smoke: () => every('single', ['old', 'near'], { after: [0, 100] }),
  ...Object.fromEntries(Object.keys(CASES).map((c) => [c, () => every(c)])),
  wall: () => every('wall', ['near']).slice(1),
  wallmost: () => every('wallmost', ['near']).slice(1),
  most: () => every('most', ['near']).slice(1),
  wallall: () => every('wallall', ['near']).slice(1),
  seeds: () =>
    [2, 3].flatMap((seed) =>
      every('rim', ['old', 'agent', 'near'], { seed, after: [0, 100, 500], pics: [] }).map((j) => ({
        ...j,
        name: `seed${String(seed)}-${j.name}`,
      })),
    ),
  whole: () => every('whole', ['old', 'area', 'agent', 'near']),
  six: () =>
    every('six', ['old', 'area', 'agent', 'near']).map((j) => ({
      ...j,
      ...six(j.name.split('-')[1]!.replace('none', 'old')),
    })),
  sixall: () =>
    every('sixall', ['area', 'agent', 'near'])
      .slice(1)
      .map((j) => ({ ...j, ...six(j.name.split('-')[1]!) })),
};
/** Six colonies: which share of the agents the colony of the cut holds before and after it. */
LISTS.share = () =>
  LISTS.six!().map((j) => ({
    ...j,
    name: `share-${j.name}`,
    after: [0],
    pics: [],
    region: [1183, 768, 200] as [number, number, number],
  }));
/** Without a tool a rule must change no bit: the digests of the last lines, with and without the code of `near`. */
LISTS.free = () =>
  ['closed-rim', 'three-strains', 'siege', 'maze', 'network', 'wound', 'foraging-maze', 'dot-grid'].flatMap((scene) =>
    (['webgpu', 'webgl2'] as const).flatMap((kind) =>
      ['old', 'near'].map((r) => ({
        ...CASES.rim!,
        scene,
        kind,
        rule: RULES[r]!,
        radius: 0,
        at: 400,
        hold: 1,
        after: [100],
        pics: [],
        name: `free-${scene}-${kind}-${r}`,
      })),
    ),
  );
LISTS.free2 = () => LISTS.free!().filter((j) => /foraging|dot/.test(j.scene));
/** Both backends, and the same run twice: the rule `agent` reads agents that the same WebGPU pass writes. */
LISTS.both = () => [
  ...(['webgpu', 'webgl2'] as const).flatMap((kind) =>
    ['old', 'near'].map((r) => ({
      ...CASES.single!,
      kind,
      rule: RULES[r]!,
      at: 30,
      hold: 10,
      after: [0, 30],
      pics: [],
      name: `both-${kind}-${r}`,
    })),
  ),
  ...['near', 'agent'].flatMap((r) =>
    [1, 2, 3].map((k) => ({
      ...CASES.rim!,
      at: 200,
      hold: 30,
      from: [0.5, 0.5] as [number, number],
      to: [0.5, 0.5] as [number, number],
      after: [0, 30],
      sort: r === 'agent' ? 0 : 150,
      rule: RULES[r]!,
      pics: [],
      name: `twice-${r}-${String(k)}`,
    })),
  ),
];
const list = process.argv[2];
if (list) console.log(JSON.stringify(LISTS[list]!()));
