// The counts of a list of runs: `node tally.ts <list.json>`. One line per run, over the rows that were held.
import { readFileSync } from 'node:fs';
import type { Job } from './run.gpu.test.ts';

interface Line {
  step: number;
  row?: string;
  way: number;
  lit: number;
  behind: number;
  passed: number;
  gel: number[];
  raw: string;
  on: string;
  want: string;
  phase: string;
  filled: number;
}
const mid = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? NaN;
const jobs = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as Job[];
const long = process.argv.includes('long');
for (const j of jobs) {
  const all = readFileSync(`research/worlds/out/switches/runs/${j.name}.jsonl`, 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((l) => JSON.parse(l) as Line)
    .filter((l) => l.row !== undefined);
  const parts = j.plan.map(([from, row], i) => {
    const to = j.plan[i + 1]?.[0] ?? j.until;
    const mine = all.filter((l) => l.step > from && l.step <= to);
    const wrong = (k: 'on' | 'raw') => mine.findLast((l) => l[k] !== l.want)?.step;
    const time = (k: 'on' | 'raw') => (wrong(k) === undefined ? 0 : wrong(k)! >= to ? Infinity : wrong(k)! + 10 - from);
    const end = mine.slice(-10);
    return {
      row,
      from,
      hold: to - from,
      lamp: time('on'),
      wire: time('raw'),
      lit: mid(end.map((l) => l.lit)),
      behind: mid(end.map((l) => l.behind)),
      way: mid(end.map((l) => l.way)),
      gel: end.at(-1)!.gel,
      passed: end.at(-1)!.passed - (mine[0]?.passed ?? 0),
      phase: end.at(-1)!.phase,
      // From 100 steps after the change on, the most agents in the light.
      most: Math.max(...mine.filter((l) => l.step >= from + 100).map((l) => l.lit)),
    };
  });
  const held = parts.filter((p) => p.hold >= 1000);
  const late = parts.slice(1);
  console.log(
    `${j.name.padEnd(26)} lit ${mid(held.map((p) => p.lit))} (most ${Math.max(...held.map((p) => p.most))})` +
      ` | behind ${held.map((p) => p.behind).join(' ')} | way ${held.map((p) => p.way).join(' ')}` +
      ` | passed ${parts.reduce((s, p) => s + p.passed, 0)} | lamp first ${parts[0]!.lamp}, after long ${held
        .slice(1)
        .map((p) => p.lamp)
        .join(' ')}` +
      `, after short ${late
        .filter((p) => p.hold < 1000)
        .map((p) => p.lamp)
        .join(' ')} | phase ${parts.map((p) => p.phase[0]).join('')}`,
  );
  const within = (list: typeof late, k: 'wire' | 'lamp', n: number) => list.filter((p) => p[k] <= n).length;
  const count = (list: typeof late) =>
    `${list.length}: wire right within 100 ${within(list, 'wire', 100)}, lamp within 150 ${within(list, 'lamp', 150)}, 300 ${within(list, 'lamp', 300)}` +
    `, longest ${Math.max(0, ...list.map((p) => p.lamp))}`;
  const [quick, slow] = [late.filter((p) => p.hold < 1000), late.filter((p) => p.hold >= 1000)];
  console.log(
    `   short holds ${count(quick)}; long holds ${count(slow)}; behind at the end of a long hold, most ${Math.max(0, ...slow.map((p) => p.behind))}`,
  );
  if (long) console.table(parts.map((p) => ({ ...p, gel: p.gel.join(' ') })));
}
