// The light over a slime circuit (ADR 0122): what it shows on the tube, in a gap and beside the channels, and that it
// fades instead of jumping.
import { describe, expect, it } from 'vitest';
import { groundOf } from '../model/wire';
import { blur, enlarge, FADE, MOST, shrink, TubeLight } from './tube-light';

const [W, H] = [60, 24];
/** A channel 16 cells wide with light over its middle third. */
function ground(lit = true) {
  const env = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (y < 4 || y >= 20) env[(y * W + x) * 4] = 255;
      if (lit && x >= 20 && x < 40) env[(y * W + x) * 4 + 2] = 255;
    }
  return groundOf(env, W, H, { battery: { x: 4, y: 12, r: 3 }, lamps: [{ x: 56, y: 12, r: 3 }] }, true);
}
/** The color and the cover of the layer over a cell. */
const at = (l: TubeLight, x: number, y: number) =>
  Array.from(l.pixels.slice((y * l.up * l.width + x * l.up) * 4, (y * l.up * l.width + x * l.up) * 4 + 4));

describe('the maps', () => {
  it('blur to the mean and keep a flat map', () => {
    const flat = new Float32Array(48).fill(0.5);
    blur(flat, 8, 6, 2, 3);
    for (const v of flat) expect(v).toBeCloseTo(0.5, 5);
    const dot = new Float32Array(81);
    dot[40] = 1;
    blur(dot, 9, 9, 1, 1);
    expect([dot[40], dot[30], dot[29], dot[42]].map((v) => (v ?? 0).toFixed(4))).toEqual([
      '0.1111',
      '0.1111',
      '0.0000',
      '0.0000',
    ]);
  });
  it('enlarge each cell to a block', () => {
    expect(Array.from(enlarge([1, 2, 3, 4], 2, 2, 2))).toEqual([1, 1, 2, 2, 1, 1, 2, 2, 3, 3, 4, 4, 3, 3, 4, 4]);
  });
  it('shrink to the mean of a block, also at an edge that is no whole block', () => {
    expect(Array.from(shrink([1, 3, 4, 5, 7, 8], 3, 2, 2))).toEqual([4, 3]);
  });
});

describe('the light over a circuit', () => {
  const { open } = ground();
  const joinedTo = (end: number) => Uint8Array.from({ length: W * H }, (_, i) => (i % W < end ? (open[i] ?? 0) : 0));

  it('leaves the joined slime clear, darkens the cut-off part and shows the gap as light', () => {
    const l = new TubeLight(ground());
    l.join(joinedTo(20));
    for (let i = 0; i < 60; i++) l.tick(100);
    const [joined, gap, cut] = [at(l, 8, 12), at(l, 30, 12), at(l, 52, 12)];
    // Over the joined slime a thin warm veil; over the cut-off part a strong dark one; in the gap a bright cool one.
    expect(joined[3]).toBeLessThan(0.15 * 255);
    expect(joined[0]).toBeGreaterThan(200);
    expect(cut[3]).toBeGreaterThan(0.55 * 255);
    expect(Math.max(...cut.slice(0, 3))).toBeLessThan(40);
    expect(gap[3]).toBeGreaterThan(0.85 * 255);
    expect(Math.min(...gap.slice(0, 3))).toBeGreaterThan(150);
    // Over slime that still joins, the light is a veil: the tube shows through it.
    l.join(joinedTo(60));
    for (let i = 0; i < 60; i++) l.tick(100);
    const veil = at(l, 30, 12);
    expect(veil[3]).toBeGreaterThan(0.25 * 255);
    expect(veil[3]).toBeLessThan(0.6 * 255);
  });

  it('shows a light that goes on over the tube at once, and as a whole: its middle never turns blue', () => {
    const l = new TubeLight(ground(false));
    l.join(joinedTo(60));
    for (let i = 0; i < 60; i++) l.tick(100);
    const before = at(l, 30, 12)[3] ?? 0;
    l.lay(ground());
    const middle = Array.from({ length: 12 }, () => (l.tick(32), at(l, 30, 12)));
    expect((middle[2]?.[3] ?? 0) - before).toBeGreaterThan(0.08 * 255);
    for (const [r = 0, , b = 0] of middle.slice(1)) expect(b - r).toBeLessThan(40);
  });

  it('sends a pulse over the tube to a lamp, and none where no tube leads', () => {
    const l = new TubeLight(ground(false));
    l.join(joinedTo(60));
    for (let i = 0; i < 60; i++) l.tick(100);
    const calm = [10, 30, 50].map((x) => at(l, x, 12)[3] ?? 0);
    const bright = (goal: number | undefined, ms = 400) => {
      l.pulse(0, goal);
      for (let t = 0; t < ms; t += 20) l.tick(20);
      return [10, 30, 50].map((x, i) => (at(l, x, 12)[3] ?? 0) - (calm[i] ?? 0));
    };
    const [early, late] = [bright(0.15), bright(1)];
    expect(early[0]).toBeGreaterThan(60);
    expect(early[2]).toBe(0);
    expect(late[2]).toBeGreaterThan(60);
    // The lamp is on: the pulse fades, and the layer rests again.
    expect(Math.max(...bright(undefined, 1000).map(Math.abs))).toBeLessThan(2);
    expect(l.tick(100)).toBe(false);
    l.join(joinedTo(20));
    for (let i = 0; i < 60; i++) l.tick(100);
    l.pulse(0, 0.5);
    l.tick(100);
    expect(l.tick(100)).toBe(false);
  });

  it('leaves nothing behind where a wall comes back', () => {
    const wide = ground(false);
    const l = new TubeLight({ ...wide, open: wide.open.map(() => 1), channel: wide.channel.map(() => 1) });
    l.join(new Uint8Array(W * H));
    for (let i = 0; i < 60; i++) l.tick(100);
    expect(at(l, 30, 0)[3]).toBeGreaterThan(0.5 * 255);
    const right = Uint8Array.from({ length: W * H }, (_, i) => (i % W < 20 ? (wide.channel[i] ?? 0) : 0));
    l.lay({ ...wide, channel: right });
    for (let i = 0; i < 60; i++) l.tick(100);
    expect([at(l, 30, 0)[3], at(l, 50, 12)[3]]).toEqual([0, 0]);
  });

  it('keeps its size on a large grid, with the same picture', () => {
    const k = 20;
    const [w, h] = [W * k, H * k];
    const small = ground();
    const big = (map: Uint8Array) =>
      Uint8Array.from(
        { length: w * h },
        (_, i) => map[Math.floor(Math.floor(i / w) / k) * W + Math.floor((i % w) / k)] ?? 0,
      );
    const g = {
      ...small,
      width: w,
      height: h,
      open: big(small.open),
      channel: big(small.channel),
      light: big(small.light),
    };
    const l = new TubeLight(g);
    expect(l.width * l.height).toBeLessThanOrEqual(1.05 * MOST);
    expect(l.span.map((v) => Math.abs(v - 1) < 0.01)).toEqual([true, true]);
    l.join(big(joinedTo(20)));
    for (let i = 0; i < 60; i++) l.tick(100);
    const alpha = (x: number, y: number) =>
      (l.pixels[(Math.floor((y * k) / l.down) * l.width + Math.floor((x * k) / l.down)) * 4 + 3] ?? 0) / 255;
    expect(alpha(8, 12)).toBeLessThan(0.15);
    expect(alpha(30, 12)).toBeGreaterThan(0.85);
    expect(alpha(52, 12)).toBeGreaterThan(0.55);
  });

  it('has no hard edge: no change from clear to dark lies between two pixels', () => {
    const l = new TubeLight(ground());
    l.join(joinedTo(20));
    for (let i = 0; i < 60; i++) l.tick(100);
    const row = 12 * l.up * l.width;
    const steps = Array.from({ length: l.width - 1 }, (_, x) =>
      Math.abs((l.pixels[(row + x + 1) * 4 + 3] ?? 0) - (l.pixels[(row + x) * 4 + 3] ?? 0)),
    );
    expect(Math.max(...steps)).toBeLessThan(0.7 * 255);
  });

  it('fades over time, and rests when nothing moves', () => {
    const l = new TubeLight(ground(false));
    l.join(new Uint8Array(W * H));
    while (l.tick(100));
    const dark = at(l, 30, 12)[3] ?? 0;
    l.join(joinedTo(60));
    const cover: number[] = [];
    for (let ms = 0; ms < 5 * FADE; ms += 16) {
      l.tick(16);
      cover.push(at(l, 30, 12)[3] ?? 0);
    }
    const jumps = cover.map((v, i) => Math.abs(v - (cover[i - 1] ?? dark)));
    expect(Math.max(...jumps)).toBeLessThan(0.2 * 255);
    expect(cover.at(-1)).toBeLessThan(0.15 * 255);
    for (let i = 0; i < 60; i++) l.tick(100);
    expect(l.tick(100)).toBe(false);
  });
});
