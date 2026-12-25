// The log of a run (run.gpu.test.ts).
import { readFileSync } from 'node:fs';

export interface Line {
  label: string;
  alive: number[];
  mass: number;
  colonies: number;
  apart: number;
  outside: number;
  inWound: number;
  filled: number;
  living: number[];
}
export const aliveOf = (l: Line) => l.alive.reduce((a, v) => a + v, 0);
/** The lines of a run: before the tool, and after it. */
export const linesOf = (run: string) =>
  readFileSync(`research/worlds/out/cut/runs/${run}.jsonl`, 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((l) => JSON.parse(l) as Line);
