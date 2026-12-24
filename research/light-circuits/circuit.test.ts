import { expect, it } from 'vitest';
import { envOf, eraser, away, lampsOn, lightsFor, wanted, wire } from './circuit';
import * as nets from './nets';

/** A small map: # holds slime, B and L are the discs of radius 1 around the battery and the lamps, with slime. */
const map = (...rows: string[]) => {
  const all = rows.join('');
  const w = rows[0]!.length;
  const discs = (c: string) =>
    Array.from(all).flatMap((v, i) => (v === c ? [[(i % w) + 0.5, Math.floor(i / w) + 0.5, 0.5]] : []));
  return lampsOn({ size: [w, rows.length], battery: discs('B')[0]!, lamps: discs('L') }, (k) => all[k] !== '.');
};

it('lights a lamp only over an unbroken path of slime', () => {
  expect(map('B###L')).toEqual([true]);
  expect(map('B#.#L')).toEqual([false]);
  expect(map('B#...', '.##.L', '..###')).toEqual([true]);
});
it('takes a touch at a corner as broken, and does not run around the edge of the map', () => {
  expect(map('B#...', '..##L')).toEqual([false]);
  expect(map('...B#', '#L...')).toEqual([false]);
});
it('reads each lamp on its own', () => {
  expect(map('L#B.L', '..#..', '..L..')).toEqual([true, false, true]);
});
it('gives the truth tables of the shapes', () => {
  const table = (n: ReturnType<typeof nets.row>, a: string, b: string) =>
    [0, 1, 2, 3].map((i) => Number(wanted(n.circuit, lightsFor(n.labels, { [a]: i > 1, [b]: i % 2 === 1 }))[0]));
  expect(table(nets.row(), 'p', 'q')).toEqual([0, 0, 0, 1]);
  expect(table(nets.ring(), 'p', 'q')).toEqual([0, 1, 1, 1]);
  expect(table(nets.xor(), 'x', 'y')).toEqual([0, 1, 1, 0]);
});
it('takes a light back with an eraser that reaches no wall and no food', () => {
  for (const c of [wire(), nets.corner().circuit, nets.branch().circuit, nets.xor().circuit]) {
    const lit = envOf(c, '1'.repeat(c.switches.length));
    const strokes = c.switches.flat().map(eraser);
    for (let k = 0; k < lit.length / 4; k++) {
      const [x, y] = [(k % c.size[0]) + 0.5, Math.floor(k / c.size[0]) + 0.5];
      const gone = strokes.some((s) => away(x, y, s) <= s[4]!);
      if (lit[k * 4] || lit[k * 4 + 1]) expect(gone).toBe(false);
      if (lit[k * 4 + 2]) expect(gone).toBe(true);
    }
  }
});
