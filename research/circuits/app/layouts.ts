// Layouts of gates in cells of the lattice. Each returns the data of gate.ts (Geom).
// Three layouts that failed (`side`, `turn`, `drop`: the plan of the paper and two changes of it) are not kept: NOTES.md.
import type { Geom } from './gate';

/** `plus`: x from the left, y from the right, OR below the crossing, AND above it (farther away). */
export function plus({
  m = 6,
  end = 22,
  w = 40,
  wo = w,
  wa = w,
  x = 260,
  y = 110,
  or = 60,
  and = 95,
  fr = 9,
  fa = fr,
  wall = 2.75,
}: {
  m?: number;
  end?: number;
  w?: number;
  wo?: number;
  wa?: number;
  x?: number;
  y?: number;
  or?: number;
  and?: number;
  fr?: number;
  fa?: number;
  wall?: number;
} = {}): Geom {
  const X = (v: number) => v + x + end + m,
    Y = (v: number) => v + and + end + m;
  return {
    size: [Math.ceil(X(y + end) + m), Math.ceil(Y(or + end) + m)],
    open: [
      [X(-x - end), Y(-w / 2), X(y + end), Y(w / 2)],
      [X(-wo / 2), Y(0), X(wo / 2), Y(or + end)],
      [X(-wa / 2), Y(-and - end), X(wa / 2), Y(0)],
    ],
    wall,
    foods: [
      [X(0), Y(or), fr],
      [X(0), Y(-and), fa],
    ],
    names: ['OR', 'AND'],
    starts: [
      [X(-x), Y(0)],
      [X(y), Y(0)],
    ],
    want: { '01': '10', 10: '10', 11: '11' },
  };
}
/** The gate G2 of the paper after its cell plan, `s` times as large: XOR (needs the constant colony z) and OR. */
export function g2({
  s = 2.6,
  m = 6,
  fr = 9,
  wall = 2.75,
}: { s?: number; m?: number; fr?: number; wall?: number } = {}): Geom {
  const P = (v: number, o: number) => Math.round((v - o) * s) + m;
  const X = (v: number) => P(v, 2),
    Y = (v: number) => P(v, 7);
  const box = (x: number, y: number) => [X(x) - 21, Y(y) - 21, X(x) + 21, Y(y) + 21];
  const starts: [number, number][] = [
      [12, 76],
      [49, 17],
      [95, 48],
    ],
    foods: [number, number][] = [
      [58, 152],
      [120, 76],
    ];
  return {
    size: [X(130) + m, Y(162) + m],
    open: (
      [
        [13, 69, 119, 83],
        [42, 17, 56, 83],
        [88, 47, 102, 83],
        [51, 69, 65, 150],
      ] as [number, number, number, number][]
    )
      .map(([a, b, c, d]) => [X(a), Y(b), X(c), Y(d)])
      .concat([...starts, ...foods].map(([x, y]) => box(x, y))),
    wall,
    foods: foods.map(([x, y]) => [X(x), Y(y), fr]),
    names: ['XOR', 'OR'],
    starts: starts.map(([x, y]) => [X(x), Y(y)]),
    want: { '001': '01', '011': '11', 101: '11', 111: '01' },
  };
}
/** A try at a half adder: the gate `plus` with a third, constant colony z behind x and a third food behind y. z should stand
 *  on SUM (the food above) when one input is on and on CARRY (the food behind y) when both are. Read z only. */
export function count({
  z = 700,
  x = 300,
  y = 120,
  or = 60,
  and = 100,
  t = 170,
  w = 40,
  fr = 9,
  end = 22,
  m = 6,
}: {
  z?: number;
  x?: number;
  y?: number;
  or?: number;
  and?: number;
  t?: number;
  w?: number;
  fr?: number;
  end?: number;
  m?: number;
} = {}): Geom {
  const X = (v: number) => v + z + end + m,
    Y = (v: number) => v + and + end + m;
  return {
    size: [X(t + end) + m, Y(or + end) + m],
    open: [
      [X(-z - end), Y(-w / 2), X(t + end), Y(w / 2)],
      [X(-w / 2), Y(-and - end), X(w / 2), Y(or + end)],
    ],
    wall: 2.75,
    foods: [
      [X(0), Y(or), fr],
      [X(0), Y(-and), fr],
      [X(t), Y(0), fr],
    ],
    names: ['ZERO', 'SUM', 'CARRY'],
    starts: [
      [X(-x), Y(0)],
      [X(y), Y(0)],
      [X(-z), Y(0)],
    ],
    want: { '001': '100', '011': '110', 101: '110', 111: '111' }, // by all colonies together; z alone is read apart
  };
}
