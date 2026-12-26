// When the plasm behind a lit switch is gone: `node gone.ts <run> ...`. Per row held 1,000 steps or more: the steps after the
// last change at which agents still lived behind it (0: there were none after 100 steps).
import { readFileSync } from 'node:fs';
import type { Job } from './run.gpu.test.ts';

for (const name of process.argv.slice(2)) {
  const all = readFileSync(`research/worlds/out/switches/runs/${name}.jsonl`, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as { job?: Job; step: number; row?: string; behind: number });
  const { plan, until } = all[0]!.job!;
  const times = plan.flatMap(([from], i) => {
    const to = plan[i + 1]?.[0] ?? until;
    if (i === 0 || to - from < 1000) return [];
    const last = all.findLast((l) => l.row !== undefined && l.step > from + 100 && l.step <= to && l.behind > 0);
    return [last ? (last.step >= to ? Infinity : last.step - from + 20) : 0];
  });
  console.log(`${name}: gone after ${times.join(' ')}; longest ${Math.max(...times)}`);
}
