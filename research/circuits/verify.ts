// The second check of the final runs. node research/circuits/verify.ts <compiled gate.c> <compiled verify.c> <out.txt>
// Fixed before the first run: the seeds 5001 to 5050 are the test against the counts of the paper; 5051 to 5200 only make the rates
// more exact. The controls run with the seeds 5001 to 5050 of verify.c. No setting is searched here. At most 4 processes.
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const [gate, ver, out] = process.argv.slice(2) as [string, string, string];
const P = 'win=7 passes=1 cov=9',
  A = 'win=3 passes=4 cov=3',
  SP = 'dep=1 n0=5 gmin=1 ss=0.5',
  SA = 'dep=1 n0=5 gmin=3 ss=0.5';
const R1 = ['01', '10', '11'],
  R2 = ['001', '011', '101', '111'];
const want: Record<string, string> = { '01': '01', 10: '01', 11: '11', '001': '01', '011': '11', 101: '11', 111: '01' };
const at = 'at=4000,5000';
const jobs: [name: string, program: 'c' | 'v', gate: 1 | 2, settings: string, seeds: number][] = [
  // name, program, gate, settings, number of seeds
  ['P first program', 'c', 1, `${P} ${SP}`, 200],
  ['A first program', 'c', 1, `${A} ${SA}`, 200],
  ['P second program', 'v', 1, `${P} ${SP} ${at}`, 200],
  ['A second program', 'v', 1, `${A} ${SA} ${at}`, 200],
  ['P G2 first program', 'c', 2, `${P} ${SP}`, 200],
  ['P G2 second program', 'v', 2, `${P} ${SP}`, 200],
  ['P late', 'v', 1, `${P} ${SP} at=5000,10000`, 50],
  ['A late', 'v', 1, `${A} ${SA} at=5000,10000`, 50],
  ['P cover does nothing', 'v', 1, `${P} ${SP} phi=1 ${at}`, 50],
  ['P no trail', 'v', 1, `${P} ${SP} dep=0 ${at}`, 50],
  ['P no scent', 'v', 1, `${P} ${SP} food=0 ${at}`, 50],
  ['P weak food at start, 1 % of a food cell', 'v', 1, `${P} ${SP} weak=51 ${at}`, 50],
  ['P weak food at start, 0.1 %', 'v', 1, `${P} ${SP} weak=5.1 ${at}`, 50],
  ['P all move at once', 'v', 1, `${P} ${SP} sync=1 ${at}`, 50],
  ['A all move at once', 'v', 1, `${A} ${SA} sync=1 ${at}`, 50],
  ['setting P, mean of A, cover of P', 'v', 1, `win=3 passes=4 cov=9 ${SP} ${at}`, 50],
  ['setting P, mean of P, cover of A', 'v', 1, `win=7 passes=1 cov=3 ${SP} ${at}`, 50],
  ['setting P, rules of A', 'v', 1, `${A} ${SP} ${at}`, 50],
  ['A no trail', 'v', 1, `${A} ${SA} dep=0 ${at}`, 50],
];
const tasks: (() => Promise<void>)[] = [];
/** Per job: step, then row, then [seed, output] of each run. */
type Reads = Record<string, Record<string, [number, string][]>>;
const res = jobs.map((): Reads => ({}));
jobs.forEach(([, prog, g, set, n], j) => {
  for (const row of g === 1 ? R1 : R2)
    for (let s = 5001; s <= 5000 + n; s += 10)
      tasks.push(async () => {
        const args =
          prog === 'c'
            ? [`gate=G${g}`, `rows=${row}`, `steps=${g === 1 ? 5000 : 6000}`, 'food=5100']
            : [`g=${g}`, `row=${row}`];
        const text = await new Promise<string>((ok, no) =>
          execFile(
            'nice',
            ['-n', '10', prog === 'c' ? gate : ver, ...args, ...set.split(' '), `seed0=${s}`, 'seeds=10'],
            (e, o) => {
              if (e) no(new Error(e.message));
              else ok(o);
            },
          ),
        );
        for (const l of text.trim().split('\n')) {
          const f = l.split(' '),
            seed = +f[1]!;
          const reads = (
            prog === 'c' ? [[g === 1 ? '5000' : '6000', f[2]]] : f.slice(2, -1).map((x) => x.split(':'))
          ) as [string, string][];
          for (const [t, o] of reads) ((res[j]![t] ??= {})[row] ??= []).push([seed, o]);
        }
      });
});
const worker = async () => {
  for (let t = tasks.shift(); t; t = tasks.shift()) await t();
};
await Promise.all([1, 2, 3, 4].map(worker));
let s = '';
jobs.forEach(([name, , g, , n], j) => {
  for (const [t, rows] of Object.entries(res[j]!))
    for (const m of n > 50 ? [50, n] : [n]) {
      const part = (g === 1 ? R1 : R2).map((r) => rows[r]!.filter(([q]) => q <= 5000 + m));
      if (part.some((p) => p.length !== m)) throw Error('runs are missing');
      const right = part.map((p, i) => p.filter(([, o]) => o === want[(g === 1 ? R1 : R2)[i]!]).length);
      const outs = part.map((p) => ['00', '01', '10', '11'].map((o) => p.filter((x) => x[1] === o).length).join('/'));
      s += `${name}\tG${g}\tstep ${t}\tof ${m}\t${right.join(' / ')}\t${outs.join('  ')}\n`;
    }
});
writeFileSync(out, s);
console.log(s);
