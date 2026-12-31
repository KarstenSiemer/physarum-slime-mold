import { describe, expect, it } from 'vitest';
import { colonyOf, detailOf, flicker, keptOf, type Rgba } from './measure';

/** A grey picture from a level per pixel. */
function grey(width: number, height: number, level: (x: number, y: number) => number): Rgba {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set([level(x, y), level(x, y), level(x, y), 255], (y * width + x) * 4);
  return { width, height, data };
}

describe('what a look keeps of the net', () => {
  it('counts the lines that show and the gaps that stay open', () => {
    // A strong and a weak line per 48 pixels.
    const net = (strong: number, weak: number, ground: number) =>
      grey(96, 64, (x) => (x % 48 < 4 ? strong : x % 48 >= 24 && x % 48 < 28 ? weak : ground));
    const agents = net(200, 200, 0);
    const both = keptOf(agents, net(200, 60, 10));
    expect(both.lines).toBeCloseTo(0.66, 1);
    expect(both.open).toBe(1);
    expect(keptOf(agents, net(200, 10, 10)).lines).toBeCloseTo(both.lines / 2, 1);
    // Ground as bright as the lines leaves no gap open.
    expect(
      keptOf(
        net(200, 200, 0),
        grey(96, 64, (x) => (x < 4 ? 0 : 80)),
      ).open,
    ).toBeLessThan(0.1);
  });
});

describe('the numbers of the looks', () => {
  // Lines 4 pixels wide, every 16 pixels, on black.
  const lines = (light: number, ground: number) => grey(96, 64, (x) => (x % 16 < 4 ? light : ground));

  it('gives a picture that is the agents a full agreement, and a veil on the ground a low share of dark ground', () => {
    const agents = lines(200, 0);
    const same = detailOf(agents, agents, agents);
    expect(same.dark).toBe(1);
    expect(same.ground).toBeCloseTo(0, 5);
    expect(same.fine).toBeCloseTo(1, 5);
    expect(same.tone).toBeCloseTo(1, 5);
    const veiled = detailOf(agents, agents, lines(200, 40));
    expect(veiled.dark).toBe(0);
    expect(veiled.ground).toBeCloseTo(40, 4);
    // Lines at other places do not agree.
    expect(
      detailOf(
        agents,
        agents,
        grey(96, 64, (x) => (x % 16 >= 8 && x % 16 < 12 ? 200 : 0)),
      ).fine,
    ).toBeLessThan(0);
  });

  it('counts a back and forth as jitter, and a steady change not', () => {
    const f = (v: number) => grey(4, 4, () => v).data;
    expect(flicker([f(10), f(20), f(30), f(40)])).toEqual({ jitter: 0, change: 10 });
    expect(flicker([f(10), f(20), f(10), f(20)])).toEqual({ jitter: 10, change: 10 });
  });

  it('finds the gaps of a colony of stripes', () => {
    const cells = new Float32Array(64 * 64);
    for (let c = 0; c < cells.length; c++) cells[c] = c % 8 < 4 ? 1 : 0;
    const { colony, held, gaps, full } = colonyOf(cells, 64, 64);
    expect(colony).toBeGreaterThan(0.9);
    expect(held).toBeCloseTo(0.5, 1);
    // The tent of the first cell beside a stripe is 0.2; the two cells in the middle of a gap hold none.
    expect(gaps).toBeCloseTo(0.25, 1);
    expect(full).toBeGreaterThan(0.45);
  });
});
