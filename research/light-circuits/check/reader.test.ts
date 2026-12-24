import { expect, it } from 'vitest';
import { hop, thinned, through } from './reader';

// 7 x 3: a bridge of 0.5 whose poorest cell is 0.2, a corner step, and a target nothing joins.
it('finds the poorest cell of the best path, over sides or over corners', () => {
  const f = Float32Array.from([1, 0.5, 0.2, 0.9, 0, 0, 1, 0, 0, 0, 0, 0.6, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  expect(through(f, 7, 3, [0], [[3], [11], [6]], false)).toEqual([0.2, 0, 0]);
  expect(through(f, 7, 3, [0], [[3], [11], [6]], true)).toEqual([0.2, 0.2, 0]);
});
it('takes a thin line for no band', () => {
  const [line, band] = [1, 3].map((n) => Float32Array.from({ length: 27 }, (_, k) => (k < 9 * n ? 1 : 0)));
  expect(thinned(band!, 9, 3, 1)[13]).toBe(1);
  expect(thinned(line!, 9, 3, 1)[13]).toBe(0);
});
it('finds the shortest hop of a chain of agents', () => {
  const there = new Uint8Array(12);
  for (const k of [0, 1, 4]) there[k] = 1;
  expect(hop(there, 12, 1, [0], [[1], [4], [11]])).toEqual([1.5, 3.2, 9]);
});
