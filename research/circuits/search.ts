// The search of the paper's plan from start to end without a look in between. node research/circuits/search.ts <compiled gate.c> <folder for raw lines>
// Writes counts.tsv beside this file. At most 4 processes. The rules for a tie are fixed here, before the first run:
// first the larger smallest ratio, then the larger sum of the three ratios, then the earlier place in the list.
import { execFile } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
const [bin, raw] = process.argv.slice(2) as [string, string];
const VAR = { P: 'win=7 passes=1 cov=9', A: 'win=3 passes=4 cov=3' };
interface Gate {
  rows: string[];
  want: Record<string, string>;
  /** The runs of 50 that the test asks for in each row: the counts of the paper. */
  bar: number[];
  steps: number;
}
const G: Record<'G1' | 'G2', Gate> = {
  G1: { rows: ['01', '10', '11'], want: { '01': '01', 10: '01', 11: '11' }, bar: [45, 45, 37], steps: 5000 },
  G2: {
    rows: ['001', '011', '101', '111'],
    want: { '001': '01', '011': '11', 101: '11', 111: '01' },
    bar: [45, 45, 45, 45],
    steps: 6000,
  },
};
const list: string[] = [];
for (const dep of [1, 1.5, 2, 2.5, 3])
  for (const n0 of [5, 20, 50])
    for (const gmin of [1, 2, 3]) for (const ss of [0.5, 1]) list.push(`dep=${dep} n0=${n0} gmin=${gmin} ss=${ss}`);
if (list.length !== 90) throw Error('not 90 settings');
const tsv = new URL('counts.tsv', import.meta.url).pathname;
writeFileSync(tsv, 'stage\tvariant\tgate\tsetting\tseeds\tright per row\toutputs per row\tmedian agents per row\n');
writeFileSync(`${raw}/raw.txt`, '');
let live = 0;
const wait: (() => void)[] = [];
const next = () => {
  while (live < 4 && wait.length) {
    live++;
    wait.shift()!();
  }
};
const call = (args: string[]) =>
  new Promise<string>((ok, no) => {
    wait.push(() =>
      execFile('nice', ['-n', '10', bin, ...args], { maxBuffer: 1e8 }, (e, out) => {
        live--;
        next();
        if (e) no(new Error(e.message));
        else ok(out);
      }),
    );
    next();
  });
async function job(stage: string, v: 'P' | 'A', gate: 'G1' | 'G2', i: number, seed0: number, seeds: number) {
  const g = G[gate],
    setting = list[i]!,
    set = `${VAR[v]} ${setting}`;
  // Parts of 10 seeds, so that the 4 processes stay busy.
  const parts: Promise<string>[] = [];
  for (let s = 0; s < seeds; s += 10)
    parts.push(
      call([
        `gate=${gate}`,
        `rows=${g.rows.join()}`,
        `steps=${g.steps}`,
        `seed0=${seed0 + s}`,
        `seeds=${Math.min(10, seeds - s)}`,
        'food=5100',
        ...set.split(' '),
      ]),
    );
  const lines = (await Promise.all(parts))
    .join('')
    .trim()
    .split('\n')
    .map((l) => l.split(' '));
  appendFileSync(`${raw}/raw.txt`, lines.map((l) => [stage, v, gate, i, ...l].join(' ') + '\n').join(''));
  const by = g.rows.map((r) => lines.filter((l) => l[0] === r));
  if (by.some((b) => b.length !== seeds)) throw Error('runs are missing');
  const right = by.map((b, q) => b.filter((l) => l[2] === g.want[g.rows[q]!]).length);
  const outs = by.map((b) => ['00', '01', '10', '11'].map((o) => b.filter((l) => l[2] === o).length).join('/'));
  const pop = by.map((b) => b.map((l) => +l[3]!).sort((x, y) => x - y)[seeds >> 1]);
  const ratio = right.map((c, q) => c / seeds / (g.bar[q]! / 50));
  appendFileSync(
    tsv,
    [stage, v, gate, setting, `${seed0}-${seed0 + seeds - 1}`, right.join('/'), outs.join(' '), pop.join('/')].join(
      '\t',
    ) + '\n',
  );
  return {
    i,
    right,
    min: Math.min(...ratio),
    sum: ratio.reduce((x, y) => x + y, 0),
    pass: right.every((c, q) => c / seeds >= g.bar[q]! / 50),
  };
}
type Result = Awaited<ReturnType<typeof job>>;
const rank = (a: Result[]) => a.sort((x, y) => y.min - x.min || y.sum - x.sum || x.i - y.i);
for (const v of ['P', 'A'] as const) {
  const one = rank(await Promise.all(list.map((_, i) => job('1 search', v, 'G1', i, 1, 10))));
  const two = rank(await Promise.all(one.slice(0, 5).map((r) => job('2 best five', v, 'G1', r.i, 101, 50))));
  const end = await job('3 final', v, 'G1', two[0]!.i, 1001, 50);
  console.log(v, 'G1', list[end.i], end.right.join('/'), end.pass ? 'PASS' : 'FAIL');
  if (!end.pass) continue;
  const g2 = await job('4 final G2', v, 'G2', two[0]!.i, 1001, 50);
  console.log(v, 'G2', list[g2.i], g2.right.join('/'), g2.pass ? 'PASS' : 'FAIL');
}
