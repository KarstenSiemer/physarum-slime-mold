// tally.ts <results.jsonl>...: the counts of CIRCUITS.md. Per row of a table: runs whose lamps are all right 100 steps after
// the change, and at every later reading. Times are to the first reading from which on all lamps stay right.
import { readFileSync } from 'node:fs';
import { bitsOf, made, MACHINES, rowsOf } from './circuits';
import type { Job } from './job';
import { three } from './ladder';

interface Row {
  name: string;
  error?: string;
  copy: number;
  odd?: number;
  times: number[];
  want: string[];
  track: Record<string, string[]>;
}
const WAIT = 100;
const file = process.argv[2]!;
const jobs = JSON.parse(readFileSync(process.argv[3]!, 'utf8')) as Job[];
const rows = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l) as Row);
for (const r of rows) if (r.error) console.log('ERROR', r.name, r.error);
const mid = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(q * v.length))];
for (const m of [...MACHINES, three]) {
  const { lights } = made(m);
  const table = rowsOf(m).map(bitsOf);
  // The parts of one count (rows 0, rows 1, ...) go together.
  const kinds = new Map<string, Row[]>();
  for (const r of rows)
    if (!r.error && r.name.startsWith(`${m.name}:`)) {
      const kind = r.name.replace(/(: rows) \d+$/, '$1');
      kinds.set(kind, [...(kinds.get(kind) ?? []), r]);
    }
  for (const [kind, mine, level] of [...kinds].flatMap(([k, v]) =>
    Object.keys(v[0]!.track).map((l) => [k, v, l] as const),
  )) {
    const at = new Map<string, [number, number, number, number]>(table.map((t) => [t, [0, 0, 0, 0]]));
    const [delay, grown, bad]: [number[], number[], string[]] = [[], [], []];
    let [never, flash, still] = [0, 0, 0];
    for (const r of mine) {
      const job = jobs.find((j) => j.name === r.name)!;
      const plan = job.plans?.[r.copy % job.plans.length] ?? job.plan;
      const got = r.track[level]!;
      // Growth in the dark: when every lamp is reached for good.
      let g = r.times.findLastIndex((t) => t <= plan[1]![0]);
      while (g >= 0 && got[g] === r.want[g]) g--;
      grown.push(r.times[g + 1]!);
      plan.slice(1).forEach(([from, bits], i, list) => {
        const to = list[i + 1]?.[0] ?? job.steps;
        if (to - from < WAIT) return;
        const row = table[lights.indexOf(bits)]!;
        const phase = r.times.flatMap((t, k) => (t > from && t <= to ? [k] : []));
        const ok = (k: number) => got[k] === r.want[k];
        const cell = at.get(row)!;
        const first = phase.find((k) => r.times[k]! - from === WAIT)!;
        const later = phase.filter((k) => r.times[k]! - from >= WAIT);
        cell[0] += Number(ok(first));
        cell[1]++;
        cell[2] += later.filter(ok).length;
        cell[3] += later.length;
        if (!ok(first))
          bad.push(`${r.name} copy ${r.copy} row ${row} step ${from}: ${got[first]} not ${r.want[first]}`);
        let k = phase.at(-1)!;
        if (!ok(k)) never++;
        else {
          while (k >= phase[0]! && ok(k)) k--;
          delay.push(r.times[k + 1]! - from);
        }
        // A lamp that keeps its state over the change but shows the other one for a while.
        const before = r.want[phase[0]! - 1]!;
        for (let lamp = 0; lamp < before.length; lamp++)
          if (i > 0 && before[lamp] === r.want[first]![lamp]) {
            still++;
            if (phase.some((q) => got[q]![lamp] !== before[lamp])) flash++;
          }
      });
    }
    const sum = [0, 1, 2, 3].map((i) => [...at.values()].reduce((a, c) => a + c[i]!, 0));
    const worst = [...at].filter(([, c]) => c[0] !== c[1]);
    console.log(
      `${kind} (${mine.length} runs) level ${level}: at ${WAIT}: ${sum[0]}/${sum[1]}; later ${sum[2]}/${sum[3]}; ` +
        `per row ${Math.min(...[...at.values()].map((c) => c[1]))}; not all right: ${worst.map(([t, c]) => `${t} ${c[0]}/${c[1]}`).join(', ') || 'none'}; ` +
        `steps ${mid(delay, 0.5)}, 95 % ${mid(delay, 0.95)}, most ${Math.max(...delay)}, never ${never}; ` +
        `grown ${mid(grown, 0.5)}, most ${Math.max(...grown)}; flashes ${flash}/${still}; odd cells ${mine[0]!.odd ?? '-'}`,
    );
    if (level === '0.08') for (const b of bad.slice(0, 6)) console.log('   ', b);
  }
}
