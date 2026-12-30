// The music of a film (ADR 0140): the tunes of the app, and files one after the other.
import { describe, expect, it } from 'vitest';
import { Composer, MOODS, OVERLAP, Playlist, RATE, type MoodId, type Stereo } from './music';

const moods = Object.keys(MOODS) as MoodId[];
const decibels = (v: Float32Array) => 10 * Math.log10(v.reduce((sum, x) => sum + x * x, 0) / v.length);

describe('a tune of the app', () => {
  it.each(moods)(
    '%s stays even: never silent, never too loud, and without a click',
    { timeout: 60_000 },
    async (mood) => {
      for (const tune of [1, 2]) {
        const [left, right] = await new Composer(mood, tune).read(40 * RATE);
        for (const side of [left, right]) {
          let [peak, jump] = [0, 0];
          for (let i = 1; i < side.length; i++) {
            peak = Math.max(peak, Math.abs(side[i] ?? 0));
            jump = Math.max(jump, Math.abs((side[i] ?? 0) - (side[i - 1] ?? 0)));
          }
          expect(peak, `${tune}`).toBeLessThan(0.7);
          expect(jump, `${tune}`).toBeLessThan(0.05);
          // It swells in the first seconds. No later part stands out: a room that answers one tone too loud did that.
          for (let s = 10; s < 40; s += 10) {
            const level = decibels(side.subarray(s * RATE, (s + 10) * RATE));
            expect(level, `${tune} at ${s} s`).toBeGreaterThan(-27);
            expect(level, `${tune} at ${s} s`).toBeLessThan(-15);
          }
        }
      }
    },
  );

  it('is the same piece in every film, however it is read, and another number is another piece', async () => {
    const whole = await new Composer('calm', 5).read(8 * RATE);
    const parts = new Composer('calm', 5);
    const again = new Float32Array(8 * RATE);
    for (let i = 0; i < again.length; i += 800) again.set((await parts.read(800))[0], i);
    // The parts of a sum come in another order at the joints only.
    for (let i = 0; i < again.length; i += 97) expect(again[i]).toBeCloseTo(whole[0][i] ?? NaN, 6);
    const other = await new Composer('calm', 6).read(8 * RATE);
    expect(other[0].some((v, i) => Math.abs(v - (whole[0][i] ?? 0)) > 0.05)).toBe(true);
  });
});

describe('files', () => {
  /** A file of one value at the left side and its negative at the right one. */
  const flat = (value: number, length: number): Stereo => [
    new Float32Array(length).fill(value),
    new Float32Array(length).fill(-value),
  ];

  it('play one after the other and begin again, and each is read only when it is due', async () => {
    const read: string[] = [];
    const long = 5 * RATE;
    const list = new Playlist([
      () => (read.push('a'), Promise.resolve(flat(0.25, long))),
      () => (read.push('b'), Promise.resolve(flat(0.5, long))),
    ]);
    const first = await list.read(long - OVERLAP);
    expect(read).toEqual(['a']);
    expect(new Set(first[0])).toEqual(new Set([0.25]));
    expect(new Set(first[1])).toEqual(new Set([-0.25]));
    // They go over into each other within 2 s, without a jump and without a hole.
    const over = (await list.read(OVERLAP))[0];
    expect(read).toEqual(['a', 'b']);
    expect(over[OVERLAP / 2]).toBeCloseTo((0.25 + 0.5) * Math.SQRT1_2, 3);
    for (let i = 1; i < over.length; i += 50) expect(Math.abs((over[i] ?? 0) - (over[i - 1] ?? 0))).toBeLessThan(1e-4);
    // The second one goes on behind the part that has sounded.
    const second = (await list.read(long - 2 * OVERLAP))[0];
    expect(new Set(second)).toEqual(new Set([0.5]));
    await list.read(OVERLAP);
    expect(read).toEqual(['a', 'b', 'a']);
  });

  it('play also when they are shorter than the time in which they go over, or when there is one only', async () => {
    let read = 0;
    const list = new Playlist([() => (read++, Promise.resolve(flat(0.5, 1000)))]);
    const out = (await list.read(10_000))[0];
    expect(out.every((v) => v >= 0.499 && v < 0.71)).toBe(true);
    expect(read).toBe(1);
  });

  it('end with an error where one is missing or empty', async () => {
    await expect(new Playlist([]).read(1)).rejects.toThrow('No music');
    await expect(new Playlist([() => Promise.resolve(flat(0, 0))]).read(1)).rejects.toThrow('empty');
  });
});
