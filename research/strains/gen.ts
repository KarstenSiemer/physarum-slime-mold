// Makes lists of jobs for the runner: random draws, changes of a set, crosses of two sets, strains put together, and
// the winners of a run (NOTES.md). Every value lies on a step of its slider in the app.
//
//   G="node --import ./research/flow/register.mjs research/strains/gen.ts"
//   $G random <out.json> --mode shared --count 200 [--strains 2] [--ranges my.json]
//   $G mutate <out.json> --from <jobs or results> --names a,b --count 50 [--amount 0.12]
//   $G cross  <out.json> --from <jobs or results> [--names a,b,c] --count 50
//   $G join   <out.json> --from <jobs or results> [--names a,b,c] --count 100 [--strains 2]
//   $G pick   <out.json> --from <results> --count 24
//   $G next   <out.json> --from <results> --count 200
// More options: --seed 1 (of the generator), --prefix r1 (of the names), --steps 1500, --side 768. `--from` takes
// several files, with a comma between them.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { attractionSpec, globalSpec, snap, strainSpec, type Strain, type StrainKey } from '../../src/model/params';
import { character, far, judge, region, type Row } from './judge';
import { louder, settingsOf, type Job } from './job';

/**
 * A range: a fixed value, [low, high], { log: [low, high] } with even odds per octave, { any: [...] } for a choice, or
 * { off: 0.4, in: range } for a value that is 0 with this chance.
 */
export type Range =
  number | [number, number] | { log: [number, number] } | { any: unknown[] } | { off: number; in: Range };
export interface Ranges {
  density: Range;
  global: Record<string, Range>;
  strain: Partial<Record<StrainKey, Range>>;
  /** The weight of a strain on its own trail and on the trail of another strain. */
  self: Range;
  other: Range;
}

/** Wide ranges of this search, set by hand from what the sliders do. No numbers of other programs are in them. */
export const RANGES: Record<Job['mode'], Ranges> = {
  one: {
    density: { log: [0.05, 0.5] },
    global: { layout: { any: ['mixed', 'mixed', 'mixed', 'center', 'colonies'] }, diffusion: { any: [1, 1, 1, 2] } },
    strain: {
      sensorAngle: [10, 130],
      rotationAngle: [10, 130],
      sensorOffset: { log: [2, 45] },
      stepSize: { log: [0.5, 3] },
      deposit: { log: [1, 20] },
      decay: { log: [0.01, 0.6] },
      randomTurn: { off: 0.6, in: [0, 0.2] },
    },
    self: { any: [1, 1, 1, -1] },
    other: { any: [-2, -1, -1, -0.5, 0, 0.5, 1] },
  },
  shared: {
    density: { log: [0.4, 3] },
    global: {
      layout: { any: ['mixed', 'mixed', 'center', 'center', 'colonies', 'ring'] },
      diffusion: { any: [1, 1, 1, 2] },
    },
    strain: {
      sensorAngle: [10, 110],
      rotationAngle: [10, 110],
      sensorOffset: { log: [1, 40] },
      sensorAdd: { off: 0.3, in: [2, 50] },
      stepSize: { log: [0.2, 3] },
      stepAdd: { off: 0.3, in: [0.5, 7] },
      thickTrail: { log: [5, 200] },
      lookAhead: { off: 0.4, in: [1, 12] },
      stepNoise: { off: 0.3, in: [0.1, 1] },
      crowdLimit: { off: 0.4, in: { log: [4, 250] } },
      deposit: { log: [2, 15] },
      decay: { log: [0.03, 0.9] },
      randomTurn: { off: 0.4, in: [0, 0.2] },
    },
    self: { any: [1, 1, 1, 2, -1] },
    other: { any: [-2, -1, -1, -0.5, 0, 0.5, 1] },
  },
};

let state = 1;
function random(): number {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
}
const oneOf = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

function draw(r: Range): unknown {
  if (typeof r === 'number') return r;
  if (Array.isArray(r)) return r[0] + random() * (r[1] - r[0]);
  if ('log' in r) return r.log[0] * (r.log[1] / r.log[0]) ** random();
  if ('any' in r) return oneOf(r.any);
  return random() < r.off ? 0 : draw(r.in);
}

/**
 * A value near `v`: a step of about `amount` of the width of its range. A value outside the range (a candidate of
 * candidates.ts, such as Deposit 45) may stay outside: the range grows to hold it, so that no change pulls it back.
 */
function shift(v: number, r: Range, amount: number): number {
  if (typeof r === 'number') return v;
  const keep = (x: number, low: number, high: number) => Math.min(Math.max(high, v), Math.max(Math.min(low, v), x));
  if (Array.isArray(r)) return keep(v + normal() * amount * (r[1] - r[0]), r[0], r[1]);
  if ('log' in r) return keep(v * (r.log[1] / r.log[0]) ** (normal() * amount), r.log[0], r.log[1]);
  if ('any' in r) return random() < amount ? (oneOf(r.any) as number) : v;
  // A setting that is off can come on, and the other way round.
  if (v === 0) return random() < amount ? (draw(r.in) as number) : 0;
  return random() < amount * r.off ? 0 : shift(v, r.in, amount);
}

const strainKeys = (r: Ranges) => Object.keys(r.strain) as StrainKey[];
const weightsOf = (j: Job): number[][] => {
  const n = j.strains?.length ?? 1;
  return settingsOf(j).strains.map((s) => s.attraction.slice(0, n));
};
/** The job with every value on a step of its slider, and its strains and weights written out. */
function tidy(j: Job): Job {
  const strains = (j.strains ?? []).map((s) => {
    const out: Partial<Strain> = { ...s };
    for (const k of Object.keys(strainSpec) as StrainKey[]) if (s[k] !== undefined) out[k] = snap(s[k], strainSpec[k]);
    return out;
  });
  const weights = j.weights?.map((row) => row.map((v) => snap(v, attractionSpec)));
  const max = j.mode === 'one' ? 0.9 : globalSpec.density.max;
  const density = snap(Math.min(max, j.density ?? 1), globalSpec.density);
  return { ...j, density, strains, ...(weights ? { weights } : {}) };
}

function fresh(mode: Job['mode'], n: number, r: Ranges): Job {
  const strains = Array.from({ length: n }, () =>
    Object.fromEntries(strainKeys(r).map((k) => [k, draw(r.strain[k]!)])),
  );
  const weights = strains.map((_, i) => strains.map((_, j) => draw(i === j ? r.self : r.other) as number));
  const global = Object.fromEntries(Object.entries(r.global).map(([k, v]) => [k, draw(v)]));
  return { name: '', mode, density: draw(r.density) as number, global, strains, weights, note: 'random' };
}

function mutate(j: Job, r: Ranges, amount: number): Job {
  const strains = j.strains!.map((s) => {
    const out: Partial<Strain> = { ...s };
    // About half of the settings move, so that a change can be read.
    for (const k of strainKeys(r)) if (s[k] !== undefined && random() < 0.5) out[k] = shift(s[k], r.strain[k]!, amount);
    return out;
  });
  const weights = weightsOf(j).map((row, i) =>
    row.map((v, k) => (i === k || random() < 0.5 ? v : v + normal() * 3 * amount)),
  );
  return { ...j, density: shift(j.density ?? 1, r.density, amount), strains, weights, note: `mutate ${j.name}` };
}

/** One strain: each setting from one of the parents. More strains: each strain whole, from either parent. */
function cross(a: Job, b: Job): Job {
  const [sa, sb] = [a.strains!, b.strains!];
  const frame = random() < 0.5 ? a : b;
  const note = `cross ${a.name} ${b.name}`;
  if (sa.length === 1 && sb.length === 1) {
    const keys = new Set([...Object.keys(sa[0]!), ...Object.keys(sb[0]!)]) as Set<StrainKey>;
    const strain: Partial<Strain> = {};
    for (const k of keys) {
      const v = random() < 0.5 ? (sa[0]![k] ?? sb[0]![k]) : (sb[0]![k] ?? sa[0]![k]);
      if (v !== undefined) strain[k] = v;
    }
    return { ...frame, strains: [strain], note };
  }
  const strains = frame.strains!.map((s, i) => (random() < 0.5 ? s : ((frame === a ? sb : sa)[i] ?? s)));
  return { ...frame, strains, weights: weightsOf(frame), note };
}

/** How the strains of a joined job weigh each other. */
const RELATIONS: Record<string, (i: number, j: number) => number> = {
  rivals: () => -1,
  enemies: () => -2,
  shy: () => -0.3,
  ignore: () => 0,
  friends: () => 0.5,
  // Each strain follows the next one and flees the one before it.
  chase: (i, j) => (j > i ? 1 : -1),
  // The first strain flees all others, and they ignore it.
  guest: (i) => (i === 0 ? -1 : 0),
};

/**
 * Strains of single jobs in one job. The number of agents is a setting of all strains together, so the joined job gets
 * the sum of the agents, and each strain keeps as many as it had alone (Population share). Where the runs of the single
 * jobs are known, every strain also gets the trail level of the first one, so that a weight means the same for each.
 */
function join(parts: Job[], levels: ReadonlyMap<string, number>): Job {
  const [relation, weigh] = oneOf(Object.entries(RELATIONS));
  const each = parts.map((p) => p.density ?? 1);
  const most = Math.max(...each);
  const first = levels.get(parts[0]!.name) ?? 0;
  const strains = parts.map((p, i) => {
    const own = levels.get(p.name) ?? 0;
    const st = i > 0 && first > 0 && own > 0 ? louder(p.strains![0]!, first / own) : p.strains![0]!;
    return { ...st, share: Math.max(0.05, each[i]! / most) };
  });
  const weights = parts.map((p, i) => parts.map((_, j) => (i === j ? weightsOf(p)[0]![0]! : weigh(i, j))));
  const layout = oneOf(['mixed', 'mixed', 'center', 'bands', 'sectors', 'colonies'] as const);
  return {
    ...parts[0]!,
    density: each.reduce((a, b) => a + b, 0),
    global: { ...parts[0]!.global, layout },
    strains,
    weights,
    note: `join ${parts.map((p) => p.name).join(' ')}, ${relation}, ${layout}`,
  };
}

/** The best job of each region, then at most `count` of them that lie far apart. */
export function pick(rows: Row[], count: number): Row[] {
  const best = new Map<string, Row>();
  for (const r of rows) {
    if (judge(r).fails.length > 0) continue;
    const at = `${r.job.mode} ${region(r)}`;
    const now = best.get(at);
    if (!now || judge(r).score > judge(now).score) best.set(at, r);
  }
  const left = [...best.values()].sort((a, b) => judge(b).score - judge(a).score);
  const out = left.splice(0, 1);
  while (out.length < count && left.length > 0) {
    const gain = left.map((r) => judge(r).score * Math.min(...out.map((o) => far(character(r), character(o)))));
    out.push(...left.splice(gain.indexOf(Math.max(...gain)), 1));
  }
  return out;
}

if (process.argv[1]?.endsWith('gen.ts')) {
  const { values: opt, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      mode: { type: 'string', default: 'shared' },
      count: { type: 'string', default: '100' },
      strains: { type: 'string' },
      ranges: { type: 'string' },
      from: { type: 'string' },
      names: { type: 'string' },
      amount: { type: 'string', default: '0.12' },
      seed: { type: 'string', default: '1' },
      prefix: { type: 'string' },
      steps: { type: 'string' },
      side: { type: 'string' },
    },
  });
  const [what, out] = positionals;
  if (!what || !out) throw new Error('usage: gen.ts random|mutate|cross|join|pick|next <out.json> [options]');
  state = Number(opt.seed);
  const count = Number(opt.count);

  const texts = (opt.from ?? '').split(',').filter(Boolean);
  const rows = texts
    .filter((f) => f.endsWith('.jsonl'))
    .flatMap((f) => readFileSync(f, 'utf8').split('\n').filter(Boolean))
    .map((l) => JSON.parse(l) as Row);
  let jobs = [
    ...rows.map((r) => r.job),
    ...texts.filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(f, 'utf8')) as Job[]),
  ];
  const names = opt.names?.split(',');
  if (names) jobs = names.map((n) => jobs.find((j) => j.name === n) ?? fail(`no job ${n}`));
  // A job of a scene without strains of its own has nothing to change.
  const parents = jobs
    .filter((j) => j.strains !== undefined && j.scene === undefined)
    .map((j) => ({ ...j, density: settingsOf(j).density }));

  function fail(text: string): never {
    throw new Error(text);
  }
  const need = (list: Job[]) => (list.length > 0 ? list : fail('no parents: set --from, and --names if you want'));
  const rangesOf = (mode: Job['mode']): Ranges =>
    opt.ranges ? (JSON.parse(readFileSync(opt.ranges, 'utf8')) as Ranges) : RANGES[mode];
  /** Two different jobs of one mode and one number of strains, when there are two. */
  const mates = (list: Job[]): [Job, Job] => {
    const a = oneOf(list);
    const like = list.filter((j) => j !== a && j.mode === a.mode && j.strains!.length === a.strains!.length);
    return [a, like.length > 0 ? oneOf(like) : a];
  };
  const many = (make: () => Job) => Array.from({ length: count }, make);

  let made: Job[];
  if (what === 'random') {
    const mode = opt.mode === 'one' ? 'one' : 'shared';
    made = many(() => fresh(mode, Number(opt.strains ?? 1), rangesOf(mode)));
  } else if (what === 'mutate') {
    made = many(() => {
      const a = oneOf(need(parents));
      return mutate(a, rangesOf(a.mode), Number(opt.amount));
    });
  } else if (what === 'cross') {
    made = many(() => cross(...mates(need(parents))));
  } else if (what === 'join') {
    const single = need(parents.filter((j) => j.strains!.length === 1));
    const levels = new Map(
      rows
        .filter((r) => r.error === undefined && r.job.strains?.length === 1)
        .map((r) => [r.name, r.states.at(-1)!.strains[0]!.level]),
    );
    made = many(() => {
      const first = oneOf(single);
      const like = single.filter((j) => j.mode === first.mode);
      return join([first, ...Array.from({ length: Number(opt.strains ?? 2) - 1 }, () => oneOf(like))], levels);
    });
  } else if (what === 'pick') {
    const won = pick(rows, count);
    for (const r of won) console.log(judge(r).score.toFixed(2), region(r), r.name, r.job.note ?? '');
    writeFileSync(
      out,
      JSON.stringify(
        won.map((r) => r.job),
        null,
        1,
      ),
    );
    process.exit(0);
  } else if (what === 'next') {
    const won = pick(rows, 1000)
      .map((r) => parents.find((j) => j.name === r.name))
      .filter((j) => j !== undefined);
    need(won);
    made = many(() => {
      const [a, b] = mates(won);
      const dice = random();
      if (dice < 0.5) return mutate(a, rangesOf(a.mode), Number(opt.amount));
      if (dice < 0.75) return cross(a, b);
      return a.strains!.length === 1 ? fresh(a.mode, 1, rangesOf(a.mode)) : mutate(a, rangesOf(a.mode), 0.3);
    });
  } else fail(`unknown: ${what}`);

  const prefix = opt.prefix ?? `${what}${opt.seed}`;
  const list = made.map((j, k) => {
    const job = tidy({
      ...j,
      name: `${prefix}-${String(k + 1).padStart(3, '0')}`,
      ...(opt.steps ? { steps: Number(opt.steps) } : {}),
      ...(opt.side ? { lattice: [Number(opt.side), Number(opt.side)] as [number, number] } : {}),
    });
    settingsOf(job); // throws when the app would not take it
    return job;
  });
  writeFileSync(out, JSON.stringify(list, null, 1));
  console.log(`${String(list.length)} jobs in ${out}`);
}
