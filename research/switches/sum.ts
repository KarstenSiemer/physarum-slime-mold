// The counts of one way over all its runs, per scene: `node sum.ts <way> [prefix]`. A run counts once, WebGL2 apart.
import { readdirSync, readFileSync } from 'node:fs';
import type { Job } from './run.gpu.test.ts';

interface Line {
  step: number;
  row?: string;
  lit: number;
  behind: number;
  passed: number;
  raw: string;
  on: string;
  want: string;
}
const dir = 'research/worlds/out/switches/runs';
const way = process.argv[2] ?? '';
const sums = new Map<
  string,
  { runs: number; steps: number; lit: number; passed: number; short: number[]; long: number[]; ends: number[] }
>();
for (const file of readdirSync(dir)) {
  if (!file.includes(`-${way}-`) || file.startsWith('cut')) continue;
  const all = readFileSync(`${dir}/${file}`, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Line & { job?: Job });
  const job = all[0]!.job!;
  const lines = all.filter((l) => l.row !== undefined);
  const key = `${job.scene}${job.kind === 'webgl2' ? ' (WebGL2)' : ''}`;
  const s = sums.get(key) ?? { runs: 0, steps: 0, lit: 0, passed: 0, short: [], long: [], ends: [] };
  sums.set(key, s);
  s.runs++;
  s.steps += job.until;
  s.passed += lines.at(-1)!.passed;
  job.plan.forEach(([from], i) => {
    const to = job.plan[i + 1]?.[0] ?? job.until;
    const mine = lines.filter((l) => l.step > from && l.step <= to);
    s.lit = Math.max(s.lit, ...mine.filter((l) => l.step > from + 100).map((l) => l.lit));
    if (to - from >= 1000) s.ends.push(mine.at(-1)!.behind);
    if (i === 0) return;
    const wrong = mine.findLast((l) => l.on !== l.want)?.step;
    const time = wrong === undefined ? 0 : wrong >= to ? Infinity : wrong + 10 - from;
    // The time of a change depends on how long the row before it was held.
    (from - job.plan[i - 1]![0] >= 1000 ? s.long : s.short).push(time);
  });
}
const line = (v: number[]) => {
  const sorted = [...v].sort((a, b) => a - b);
  const right = v.filter((t) => t <= 150).length;
  // Infinity: the next switch came before the lamp was right.
  const late = v.filter((t) => t === Infinity).length;
  return `${v.length} changes: ${right} within 150, ${v.filter((t) => t <= 300).length} within 300, ${late} cut short by the next switch, middle ${sorted[Math.floor(v.length / 2)]}, longest of the others ${sorted.at(-1 - late)}`;
};
for (const [key, s] of sums)
  console.log(
    `${way} ${key}: ${s.runs} runs, ${s.steps} steps; most in the light ${s.lit}, passed ${s.passed}, behind at the end of a long hold ${Math.min(...s.ends)} to ${Math.max(...s.ends)}\n   after a short hold ${line(s.short)}\n   after a long hold ${line(s.long)}`,
  );
