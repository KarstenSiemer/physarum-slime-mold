// The table of ADR 0106 from the samples of lattice.gpu.test.ts: one line per seed, then the median and the spread.
//
//   node --import ./research/flow/register.mjs research/start-scene/summary.ts research/start-scene/out/<name>-s*.jsonl
//
// The columns:
// - meet: the first sample with cells where two strains hold trail (`contact` > 0): the meshes touch.
// - foods: the first sample at which every strain covers every food site.
// - full: the first sample with trail on 99 % of the cells of the dish or more.
// - peak: the most agents of all strains together, and its step.
// - thinned: the first sample after the peak with at most 1.1 times the agents of the late level: the median of the
//   samples from step 12,000 to step 16,000. The flow has thinned the meshes then. A run must reach step 16,000.
// - networks: the first sample after the peak at which the tubes of every strain lie in at most 2 parts of 30 cells or
//   more, and the largest part of each strain touches every food site: three networks on the foods. On a lattice of
//   384 × 384 cells a whole mesh is often such a part, so this column says more on a larger lattice.
// - agents: all strains together when thinned, and the late level.
// - ms: the median wall time of a step over the samples from step 1,000 on.
import { readFileSync } from 'node:fs';

interface Row {
  step: number;
  ms: number;
  alive: number[];
  covered: number[];
  sites: number;
  trail: number;
  contact: number;
  tubes: number[];
  nets: number[];
  fed: number[];
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? NaN) : ((s[m - 1] ?? NaN) + (s[m] ?? NaN)) / 2;
};
const text = (n: number | undefined) => (n === undefined ? '-' : n.toLocaleString('en-US'));

const columns = ['meet', 'foods', 'full', 'peak', 'thinned', 'networks'] as const;
const all: Record<(typeof columns)[number] | 'ms', number[]> = {
  meet: [],
  foods: [],
  full: [],
  peak: [],
  thinned: [],
  networks: [],
  ms: [],
};
console.log('file | meet | foods | full | peak (step) | thinned | networks | agents then, late | ms per step');
for (const file of process.argv.slice(2)) {
  const rows = readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Row)
    .filter((r) => r.step <= 16000);
  const first = (test: (r: Row) => boolean) => rows.find(test)?.step;
  const meet = first((r) => r.contact > 0);
  const foods = first((r) => r.covered.every((c) => c === r.sites));
  const full = first((r) => r.trail >= 0.99);
  const top = rows.reduce((best, r) => (sum(r.alive) > sum(best.alive) ? r : best));
  const net = rows.find(
    (r) => r.step > top.step && r.nets.every((n) => n >= 1 && n <= 2) && r.fed.every((f) => f === r.sites),
  );
  const late = median(rows.filter((r) => r.step >= 12000).map((r) => sum(r.alive)));
  const thinned = rows.find((r) => r.step > top.step && sum(r.alive) <= 1.1 * late);
  const ms = median(rows.filter((r) => r.step >= 1000).map((r) => r.ms));
  for (const [key, value] of [
    ['meet', meet],
    ['foods', foods],
    ['full', full],
    ['peak', sum(top.alive)],
    ['thinned', thinned?.step],
    ['networks', net?.step],
  ] as const)
    if (value !== undefined) all[key].push(value);
  all.ms.push(ms);
  console.log(
    [
      file.split('/').pop(),
      text(meet),
      text(foods),
      text(full),
      `${text(sum(top.alive))} (${text(top.step)})`,
      text(thinned?.step),
      text(net?.step),
      `${text(thinned && sum(thinned.alive))}, ${text(late)}`,
      ms.toFixed(1),
    ].join(' | '),
  );
}
for (const key of [...columns, 'ms'] as const) {
  const xs = all[key];
  if (xs.length === 0) continue;
  const show = (n: number) => (key === 'ms' ? n.toFixed(1) : text(n));
  console.log(
    `${key}: median ${show(median(xs))}, ${show(Math.min(...xs))} to ${show(Math.max(...xs))} (${String(xs.length)} seeds)`,
  );
}
