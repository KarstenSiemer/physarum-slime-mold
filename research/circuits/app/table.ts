// Makes counts.tsv, the runs right per row and step, from the logs of both studies.
// Unpack the archive of the logs first (AGENTS.md), then:
// node research/circuits/app/table.ts research/flow/logs/engine/gates-0121
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const folder = process.argv[2]!;
const WANT: Record<string, string> = { '00': '00', '01': '10', 10: '10', 11: '11' };
/** The agents on a food that make the output 1. */
const NEED = 10;
const counts = new Map<string, { right: number; runs: number }>();

function add(study: string, backend: string, row: string, step: number, foods: number[][]) {
  const got = foods.map((agents) => +(agents.reduce((a, b) => a + b, 0) >= NEED)).join('');
  const key = [study, backend, row, step].join('\t');
  const count = counts.get(key) ?? { right: 0, runs: 0 };
  counts.set(key, count);
  count.runs++;
  if (got === WANT[row]) count.right++;
}
const lines = (file: string) =>
  readFileSync(join(folder, file), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);

for (const file of ['01', '10', '11', 'webgl2'])
  for (const line of lines(`first/${file}.jsonl`)) {
    // The first line of a job compares the cells and holds no run.
    if (!line.res) continue;
    for (const [row, runs] of Object.entries(line.res as Record<string, { on: number[][] }[]>))
      for (const { on } of runs) add('first', line.kind as string, row, line.step as number, on);
  }
for (const file of ['00', '01', '10', '11', 'webgl2-1', 'webgl2-2'])
  for (const line of lines(`second/${file}.jsonl`)) {
    const { OR, AND } = line.on as Record<'OR' | 'AND', number[]>;
    add('second', line.kind as string, line.row as string, line.step as number, [OR, AND]);
  }

const rows = [...counts].map(([key, { right, runs }]) => `${key}\t${String(right)}\t${String(runs)}\n`);
writeFileSync(
  new URL('counts.tsv', import.meta.url),
  `study\tbackend\trow\tstep\tright\truns\n${rows.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).join('')}`,
);
