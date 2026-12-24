// plans.ts <folder> [name]: writes the jobs of the counting runs of CIRCUITS.md.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bitsOf, made, MACHINES, rowsOf, type Machine } from './circuits';
import type { Job } from './job';
import { GLOBAL, STRAIN } from './jobs';
import { three } from './ladder';

/** Rows in an order that uses every change from one row to another one exactly once, there and back (Hierholzer). */
export function tour(rows: number): number[] {
  const left = Array.from({ length: rows }, (_, i) => Array.from({ length: rows }, (_, j) => j).filter((j) => j !== i));
  const [stack, out]: [number[], number[]] = [[0], []];
  while (stack.length) {
    const next = left[stack.at(-1)!]!.pop();
    if (next === undefined) out.push(stack.pop()!);
    else stack.push(next);
  }
  return out.reverse();
}
const cut = <T>(list: T[], n: number) =>
  Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

/** Every row on its own: growth in the dark, then the row. Rows and seeds share grids of at most 40 copies. */
export function rowJobs(m: Machine, seeds: number, seed: number, hold = 300): Job[] {
  const { circuit, lights } = made(m);
  const dark = '0'.repeat(circuit.switches.length);
  const [w, h] = circuit.size;
  const many = Math.min(40, Math.floor(3.2e6 / (w * h)));
  const all = Array.from({ length: seeds }, () => lights).flat();
  return cut(all, many).map((part, i) => ({
    name: `${m.name}: rows ${i}`,
    circuit,
    plan: [[0, dark]],
    plans: part.map((bits) => [
      [0, dark],
      [m.grow, bits],
    ]),
    steps: m.grow + hold,
    every: 20,
    copies: part.length,
    seeds: [seed + i],
    global: GLOBAL,
    strain: STRAIN,
  }));
}
/** All changes between two rows in one run without a new start. */
export function walkJob(m: Machine, copies: number, seed: number, hold = 200, every = 20, path?: number[]): Job {
  const { circuit, lights } = made(m);
  const order = path ?? tour(lights.length);
  return {
    name: `${m.name}: walk`,
    circuit,
    plan: [
      [0, '0'.repeat(circuit.switches.length)],
      ...order.map((r, i): [number, string] => [m.grow + i * hold, lights[r]!]),
    ],
    steps: m.grow + order.length * hold,
    every,
    copies,
    seeds: [seed],
    global: GLOBAL,
    strain: STRAIN,
  };
}

const [script, folder, only] = process.argv.slice(1);
if (folder && script?.endsWith('plans.ts'))
  MACHINES.forEach((m, i) => {
    if (only && m.name !== only) return;
    const key = m.name.replaceAll(' ', '-');
    const { circuit } = made(m);
    console.log(
      key,
      circuit.size.join(' x '),
      'patches',
      circuit.switches.flat().length,
      rowsOf(m).map(bitsOf).join(' '),
    );
    writeFileSync(join(folder, `${key}-rows.json`), JSON.stringify(rowJobs(m, 20, 11000 + 100 * i)));
    writeFileSync(
      join(folder, `${key}-walk.json`),
      JSON.stringify([walkJob(m, 10, 12000 + i, 200, m.net.wires.length > 20 ? 50 : 20)]),
    );
  });
if (folder && script?.endsWith('plans.ts') && (!only || only === three.name)) {
  const { circuit } = made(three);
  console.log(three.name, circuit.size.join(' x '), 'patches', circuit.switches.flat().length);
  writeFileSync(join(folder, 'three-rows.json'), JSON.stringify(rowJobs(three, 3, 16000)));
  // 100 changes: steps of 1 to 63 rows on, from a fixed list without a pattern.
  const path = [0];
  for (let i = 0; i < 100; i++) path.push((path.at(-1)! + 1 + ((i * i * 37 + i * 11) % 63)) % 64);
  writeFileSync(join(folder, 'three-walk.json'), JSON.stringify([walkJob(three, 4, 16500, 200, 50, path)]));
}
