// score.ts <results.jsonl> [wait]: the counts against the bar. A row per job, level and lamp state.
import { readFileSync } from 'node:fs';

interface Row {
  name: string;
  error?: string;
  odd?: number;
  times: number[];
  want: string[];
  track: Record<string, string[]>;
}
const wait = Number(process.argv[3] ?? 100);
// The runner writes the first growth as the first phase, up to this step; every later phase starts at a change of the light.
const [grown, hold] = [700, 300];
const rows = readFileSync(process.argv[2]!, 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l) as Row);
const pct = ([right, all]: [number, number]) => `${right}/${all} (${((100 * right) / all).toFixed(1)} %)`;
for (const name of new Set(rows.map((r) => r.name))) {
  const mine = rows.filter((r) => r.name === name);
  const bad = mine.find((r) => r.error);
  if (bad) {
    console.log(name, 'ERROR', bad.error);
    continue;
  }
  console.log(`${name}: ${mine.length} runs, cells unlike the plan: ${mine[0]!.odd ?? '-'}`);
  for (const level of Object.keys(mine[0]!.track)) {
    const [at, after, first]: [number, number][] = [
      [0, 0],
      [0, 0],
      [0, 0],
    ];
    const cross: number[] = [];
    const delay: Record<string, number[]> = { '0': [], '1': [] };
    let never = 0;
    for (const r of mine) {
      const got = r.track[level]!;
      for (let lamp = 0; lamp < r.want[0]!.length; lamp++) {
        const ok = (i: number) => got[i]![lamp] === r.want[i]![lamp];
        const end = r.times.indexOf(grown);
        first![1]++;
        if (ok(end)) first![0]++;
        let k = end;
        while (k >= 0 && ok(k)) k--;
        cross.push(k === end ? Infinity : r.times[k + 1]!);
        for (let from = grown; from < r.times.at(-1)!; from += hold) {
          const phase = r.times.flatMap((t, i) => (t > from && t <= from + hold ? [i] : []));
          for (const i of phase) {
            const t = r.times[i]! - from;
            if (t === wait) [at![0], at![1]] = [at![0] + Number(ok(i)), at![1] + 1];
            if (t >= wait) [after![0], after![1]] = [after![0] + Number(ok(i)), after![1] + 1];
          }
          // The delay: from the change to the first of the readings that are right to the end of the phase.
          const last = phase.at(-1)!;
          if (r.want[last]![lamp] === r.want[phase[0]! - 1]![lamp]) continue;
          let q = last;
          while (q >= phase[0]! && ok(q)) q--;
          if (q === last) never++;
          else delay[r.want[last]![lamp]!]!.push(r.times[q + 1]! - from);
        }
      }
    }
    const spread = (v: number[]) => {
      const s = [...v].sort((a, b) => a - b);
      return s.length
        ? `${s[Math.floor(s.length / 2)]!} (95 %: ${s[Math.floor(0.95 * s.length)]!}, most ${s.at(-1)!})`
        : '-';
    };
    console.log(
      `  level ${level}: right after ${wait} steps ${pct(at!)}, from there on ${pct(after!)}; first growth right ${first!.join('/')}, ` +
        `after ${spread(cross)}; to off ${spread(delay['0']!)}; to on ${spread(delay['1']!)}; never ${never}`,
    );
  }
}
