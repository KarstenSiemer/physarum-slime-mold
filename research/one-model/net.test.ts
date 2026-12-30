// The graph of thick tubes on drawn pictures whose answer is known.
import { describe, expect, it } from 'vitest';
import { measureNet, steinerLength, type Food } from './net';

const [W, H] = [400, 400];
const open = new Uint8Array(W * H).fill(1);
type P = [number, number];
/** Strokes of `width` cells between points, a wavy edge with `rough`. */
function draw(strokes: [P, P][], width: number, rough = 0) {
  const mask = new Uint8Array(W * H);
  for (const [[ax, ay], [bx, by]] of strokes)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const [dx, dy] = [bx - ax, by - ay];
        const t = Math.min(
          1,
          Math.max(0, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / Math.max(1, dx * dx + dy * dy)),
        );
        const r = width / 2 + rough * Math.sin(x * 0.7 + y * 1.3);
        if (Math.hypot(x + 0.5 - ax - t * dx, y + 0.5 - ay - t * dy) <= r) mask[y * W + x] = 1;
      }
  return mask;
}
const foods = (at: P[], r = 8): Food[] =>
  at.map(([x, y], i) => ({ name: `f${String(i)}`, x, y, discs: [{ x, y, r }] }));
const at = (mask: Uint8Array, list: Food[]) =>
  measureNet({ w: W, h: H, mask, open, foods: list, trail: Float32Array.from(mask) });
const SQUARE: P[] = [
  [100, 100],
  [300, 100],
  [300, 300],
  [100, 300],
];
const [a, b, c, d] = SQUARE as [P, P, P, P];
const ring: [P, P][] = [
  [a, b],
  [b, c],
  [c, d],
  [d, a],
];
const M: P = [200, 200];
const cross = SQUARE.map((p): [P, P] => [p, M]);

describe.each([4, 12, 30])('tubes of %i cells', (width) => {
  it('a line is a tree of the length 1', () => {
    const net = at(draw([[a, b]], width), foods([a, b]));
    expect(net).toMatchObject({ joined: 2, loops: 0, shape: 'tree', links: 1, ft: 0, pieces: 0 });
    expect(net.tl).toBeCloseTo(1, 1);
    expect(net.md).toBeCloseTo(1, 1);
    expect(Math.abs(net.width - width)).toBeLessThan(2.5);
    expect(net.outTube).toBeLessThan(0.03);
  });
  it('a ring through four foods has one loop, and no cut parts it', () => {
    const net = at(draw(ring, width), foods(SQUARE));
    expect(net).toMatchObject({ joined: 4, loops: 1, shape: 'ring', links: 4, ft: 1 });
    expect(net.tl).toBeGreaterThan(1.27);
    expect(net.tl).toBeLessThan(1.38);
    // The mean way on the ring is 4/3 sides, on the open square (three sides) 10/6.
    expect(net.md).toBeCloseTo(0.8, 1);
  });
  it('a cross is a tree: 4 links, and each is needed', () => {
    const net = at(draw(cross, width), foods(SQUARE));
    expect(net).toMatchObject({ joined: 4, loops: 0, shape: 'tree', ft: 0 });
    expect(net.tl).toBeCloseTo((4 * Math.SQRT1_2) / 3, 1);
    expect(net.steiner).toBeCloseTo((4 * Math.SQRT1_2 * 200) / (200 * (1 + Math.sqrt(3))), 1);
  });
  it('a ring with a cross in it is a mix with four loops', () => {
    const net = at(draw([...ring, ...cross], width), foods(SQUARE));
    expect(net).toMatchObject({ joined: 4, loops: 4, shape: 'mix', ft: 1 });
    expect(Math.abs(net.tl - (4 + 4 * Math.SQRT1_2) / 3)).toBeLessThan(0.12);
  });
  it('a dead end and a loose piece are outside the net', () => {
    const net = at(
      draw(
        [
          [a, b],
          [M, [200, 100]],
          [
            [100, 350],
            [180, 350],
          ],
        ],
        width,
      ),
      foods([a, b]),
    );
    expect(net).toMatchObject({ joined: 2, loops: 0, shape: 'tree', links: 1, pieces: 1 });
    expect(net.tl).toBeCloseTo(1, 1);
    expect(net.loose).toBeCloseTo(80 / 380, 1);
    expect(net.outTube).toBeCloseTo(180 / 380, 1);
    expect(net.twigs).toBeCloseTo(0.5, 1);
  });
  it('a food apart is missing', () => {
    const net = at(draw([[a, b]], width), foods([a, b, c]));
    expect(net).toMatchObject({ joined: 2, missing: ['f2'] });
  });
  it('a food beside the middle of a tube belongs to it', () => {
    // Its disc touches the edge of the tube, and the middle line runs past it.
    const y = 100 + width / 2 + 6;
    const net = at(draw([[a, b]], width), foods([a, b, [200, y]]));
    expect(net).toMatchObject({ joined: 3, loops: 0, shape: 'tree' });
  });
});

it('a rough edge adds no loop and little length', () => {
  const net = at(draw(ring, 14, 2.5), foods(SQUARE));
  expect(net).toMatchObject({ joined: 4, loops: 1, shape: 'ring' });
  expect(net.tl).toBeLessThan(1.42);
});
it('a small food inside a very thick tube is tied to its line', () => {
  const net = at(draw([[a, b]], 60), foods([a, b, [200, 118]], 4));
  expect(net.joined).toBe(3);
  // The tie of 18 cells counts, once.
  expect(net.length).toBeGreaterThan(205);
  expect(net.length).toBeLessThan(225);
});
it('a carpet with holes has a length far above the tree', () => {
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < mask.length; i++) mask[i] = Number((i % W) % 40 < 20 || Math.floor(i / W) % 40 < 20);
  const net = at(mask, foods(SQUARE));
  expect(net.joined).toBe(4);
  // Nine rows of nine holes: the last row and column lie open at the edge of the grid.
  expect(net.loops).toBe(81);
  expect(net.tl).toBeGreaterThan(8);
  expect(net.ft).toBeGreaterThan(0.95);
  expect(net.shape).toBe('sheet');
});
it('a sheet over all is a sheet, and joins its foods', () => {
  for (const r of [150, 151, 150.5]) {
    const mask = new Uint8Array(W * H);
    const round = new Uint8Array(W * H);
    for (let i = 0; i < mask.length; i++) {
      const far = Math.hypot((i % W) + 0.5 - 200, Math.floor(i / W) + 0.5 - 200);
      mask[i] = Number(far <= r);
      round[i] = Number(far <= 160);
    }
    const list = foods([
      [100, 200],
      [300, 200],
    ]);
    const net = measureNet({ w: W, h: H, mask, open: round, foods: list });
    expect(net).toMatchObject({ joined: 2, shape: 'sheet', loops: 0 });
  }
});
it('small holes close', () => {
  const mask = draw([[a, b]], 30);
  for (let y = 97; y < 103; y++) for (let x = 180; x < 190; x++) mask[y * W + x] = 0;
  expect(at(mask, foods([a, b])).loops).toBe(0);
});
it('the shortest trees with junctions', () => {
  const p = (list: P[]) => list.map(([x, y]) => ({ x, y }));
  expect(steinerLength(p([a, b]))).toBeCloseTo(200);
  expect(steinerLength(p(SQUARE))).toBeCloseTo(200 * (1 + Math.sqrt(3)), 1);
  const s = 200;
  expect(
    steinerLength(
      p([
        [0, 0],
        [s, 0],
        [s / 2, (s * Math.sqrt(3)) / 2],
      ]),
    ),
  ).toBeCloseTo(s * Math.sqrt(3), 1);
});
