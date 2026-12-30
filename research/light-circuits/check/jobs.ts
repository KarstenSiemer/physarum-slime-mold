// jobs.ts <folder>: writes the jobs of the second count.
//
// Bars, written before any run of this folder (2026-12-24):
// - Count: 12 copies per circuit, new seeds (31000 on). Each copy grows in the dark and then goes through every row of
//   the table once, in a random order of its own, 200 steps per row, without a new start: 12 readings per row and one
//   walk per copy. Also `fresh`: 12 copies per row that go from the dark to one row only (the first five circuits).
// - Claimed reading: a path over the sides of cells with at least 0.08 of deposit / decay, 100 steps after a change,
//   all lamps right. The claim stands if at least 95 % of all readings and at least 10 of 12 of every row are right.
// - Is it a tube? For a lamp that should be on: a band at least 5 cells wide at 0.08 and a chain of agents with no hop
//   over 2.3 cells, in 95 %. For a lamp that should be off: no path over corners at 0.04 and no such chain, in 95 %.
// - WebGL2: half adder, 4 seeds as a scene, the same bar of 95 %.
// - By hand: 90 % of the lamps right 100 steps after a change, and no wall lost.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Book } from './world';

export interface Hand {
  r: number;
  lines: number;
  long: number;
  off: number;
}
export interface CheckJob {
  name: string;
  way: 'tile' | 'scene';
  kind?: 'webgpu' | 'webgl2';
  plate: string;
  seed: number;
  grow: number;
  hold: number;
  /** Steps after a change at which the lamps are read, and those at which the agents are read too. */
  reads: number[];
  agents: number[];
  /** For each copy (tile) or seed (scene) the rows one after the other, as the digits of the inputs. */
  paths: string[][];
  hand?: { light: Hand; erase: Hand };
  pics?: number[];
}

/** Writes the lists of jobs to a folder. */
function write(folder: string) {
  const { circuits } = JSON.parse(readFileSync(join(folder, 'circuits.json'), 'utf8')) as Book;
  let a = 20261224;
  const rnd = () => (a = (a * 48271) % 2147483647) / 2147483647;
  const mixed = (n: number) => {
    const list = Array.from({ length: 2 ** n }, (_, i) => i.toString(2).padStart(n, '0'));
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [list[i], list[j]] = [list[j]!, list[i]!];
    }
    return list;
  };
  const put = (name: string, jobs: CheckJob[]) => {
    writeFileSync(join(folder, `${name}.json`), JSON.stringify(jobs));
  };
  const base = { hold: 200, reads: [50, 100, 150, 200], agents: [100] };
  circuits.forEach((c, i) => {
    const n = c.inputs.length;
    const common = { ...base, plate: c.name, grow: c.growInTheDark, way: 'tile' as const };
    const walks = Array.from({ length: 12 }, () => mixed(n));
    put(`walk-${i}`, [{ ...common, name: `${c.name} walk`, seed: 31000 + i, paths: walks }]);
    if (i > 4) return;
    const all = Array.from({ length: 12 }, () => mixed(n)).flatMap((list) => list.map((b) => [b]));
    const size = i === 4 ? 24 : 48;
    const jobs: CheckJob[] = [];
    for (let k = 0; k < all.length; k += size)
      jobs.push({ ...common, name: `${c.name} fresh`, seed: 32000 + 1000 * i + k, paths: all.slice(k, k + size) });
    put(`fresh-${i}`, jobs);
  });
  const half = circuits.find((c) => c.name === 'half adder')!;
  const scene = { ...base, plate: half.name, grow: half.growInTheDark, way: 'scene' as const };
  const path = ['00', '01', '11', '10', '00', '11', '01', '10', '11'];
  const four = Array.from({ length: 4 }, () => path);
  for (const kind of ['webgl2', 'webgpu'] as const)
    put(`scene-${kind}`, [{ ...scene, name: `half scene ${kind}`, kind, seed: 38000, paths: four, pics: [1, 3] }]);
  // The stair light by hand. The channel is open for 16 cells. In a picture 1,200 pixels wide for 270 cells the brush of 18
  // pixels that the app starts with has a radius of 4 cells; one of 62 pixels has a radius of 14.
  const stair = { ...scene, plate: 'stair light', kind: 'webgpu' as const, pics: [1, 2, 6] };
  const turns = ['10', '11', '01', '00', '10', '00', '11', '10'];
  const hand = (r: number, lines: number, long: number, off: number): Hand => ({ r, lines, long, off });
  const hands: [string, Hand, Hand][] = [
    ['first brush, one line each', hand(4, 1, 40, 2), hand(4, 1, 60, 2)],
    ['first brush, scribble', hand(4, 5, 40, 2), hand(4, 4, 66, 2)],
    ['brush 14, one dab each', hand(14, 1, 0, 3), hand(14, 1, 0, 3)],
    ['brush 14 line, eraser 14 line', hand(14, 1, 26, 3), hand(14, 1, 40, 3)],
    ['brush 14 line, eraser 8 line', hand(14, 1, 26, 2), hand(8, 1, 66, 2)],
  ];
  hands.forEach(([name, light, erase], i) => {
    const paths = Array.from({ length: 6 }, () => turns);
    put(`hand-${i}`, [{ ...stair, name: `hand ${name}`, seed: 39000 + 10 * i, hand: { light, erase }, paths }]);
  });
}
if (typeof process !== 'undefined' && process.argv[1]?.endsWith('check/jobs.ts')) write(process.argv[2]!);
