// The reading of a slime circuit (ADR 0122) on small maps: the flood fill, the level, the steady rule and the phases.
import { describe, expect, it } from 'vitest';
import {
  DARK,
  distances,
  EVERY,
  flood,
  freshRun,
  groundOf,
  LEVEL,
  misfit,
  next,
  PATIENCE,
  read,
  regrounded,
  SETTLED,
  STEADY,
  steady,
  switched,
  type Ground,
  type Run,
} from './wire';

/** A map as cells: # is 1. */
const cells = (...rows: string[]) => Uint8Array.from(Array.from(rows.join('')), (c) => (c === '#' ? 1 : 0));

describe('the flood fill', () => {
  it('goes over the sides of the cells, not over their corners', () => {
    const map = cells('##..', '.#.#', '..#.', '####');
    expect(flood(4, 4, map, [0])).toEqual(cells('##..', '.#..', '....', '....'));
    expect(flood(4, 4, map, [15])).toEqual(cells('....', '....', '..#.', '####'));
  });
  it('does not go over the edge of a row', () => {
    expect(flood(3, 2, cells('..#', '#..'), [2])).toEqual(cells('..#', '...'));
  });
  it('starts on good cells only', () => {
    expect(flood(2, 1, cells('.#'), [0])).toEqual(cells('..'));
  });
});

describe('the distances', () => {
  it('run straight along a channel and around a corner, and only over good cells', () => {
    const map = cells('####', '####', '#..#', '#..#');
    const far = distances(4, 4, map, [12]);
    expect([far[12], far[8], far[13], far[14]]).toEqual([0, 1, -1, -1]);
    // The far end of the arch: up, across and down again.
    expect(far[15]).toBe(5);
    const open = distances(40, 9, new Uint8Array(360).fill(1), [4 * 40]);
    // A front that has gone 30 cells is straight over the width of the channel.
    expect(Array.from({ length: 9 }, (_, y) => open[y * 40 + 30])).toEqual(Array(9).fill(30));
  });
  it('do not go over a corner alone', () => {
    expect(Array.from(distances(2, 2, cells('#.', '.#'), [0]))).toEqual([0, -1, -1, -1]);
    expect(Array.from(distances(3, 2, cells('##.', '..#'), [0]))).toEqual([0, 1, -1, -1, -1, -1]);
    expect(Array.from(distances(3, 2, cells('###', '..#'), [0]))).toEqual([0, 1, 2, -1, -1, 2]);
  });
});

/** One channel of 20 × 3 cells with the battery left and one lamp right. `lit`: the cells with light. */
function channel(lit: (x: number) => boolean, { door = true, wall = -1, food = -1 } = {}) {
  const env = new Uint8Array(20 * 3 * 4);
  for (let i = 0; i < 60; i++) {
    if (Math.floor(i / 20) !== 1 || i % 20 === wall) env[i * 4] = 255;
    if (i % 20 === food) env[i * 4 + 1] = 255;
    if (lit(i % 20)) env[i * 4 + 2] = 255;
  }
  return groundOf(env, 20, 3, { battery: { x: 1.5, y: 1.5, r: 0.5 }, lamps: [{ x: 18.5, y: 1.5, r: 0.5 }] }, door);
}
const trail = (f: (x: number) => number) => Float32Array.from({ length: 60 }, (_, i) => f(i % 20));

describe('the reading', () => {
  it('knows the way without slime: the light closes it', () => {
    expect([channel(() => false).reached, channel(() => false).size]).toEqual([[true], 20]);
    const cut = channel((x) => x >= 8 && x < 12);
    expect([cut.reached, cut.size]).toEqual([[false], 8]);
    expect(cut.channel.reduce((a, b) => a + b)).toBe(20);
  });
  it('knows when the lamps cannot be right: the way is shut, or it is open to a lamp that should be off', () => {
    const lit = (x: number) => x >= 8 && x < 12;
    const both = (g: Ground) => [misfit(g, [true]), misfit(g, [false])];
    expect(both(channel(() => false))).toEqual([undefined, 'open']);
    expect(both(channel(lit))).toEqual(['shut', undefined]);
    // Without the rule Light shuts the way some slime gets through the light, but not through a wall.
    expect(both(channel(lit, { door: false }))).toEqual([undefined, undefined]);
    expect(both(channel(() => false, { door: false, wall: 10 }))).toEqual(['shut', undefined]);
  });
  it('finds a food besides the battery', () => {
    expect([-1, 1, 3, 18].map((food) => channel(() => false, { food }).fed)).toEqual([false, false, false, true]);
  });
  it('counts the slime that the light or a wall cut off, not that in the light', () => {
    const slime = trail(() => 9);
    const cut = channel((x) => x >= 8 && x < 12);
    expect([
      read(
        channel(() => false),
        slime,
        2,
      ).apart,
      read(cut, slime, 2).apart,
    ]).toEqual([0, 8]);
    expect(
      read(
        cut,
        trail((x) => (x < 12 ? 9 : 1)),
        2,
      ).apart,
    ).toBe(0);
    expect(
      read(
        channel(() => false, { wall: 10 }),
        slime,
        2,
      ).apart,
    ).toBe(9);
  });
  it('needs the level on every cell of the tube', () => {
    const g = channel(() => false);
    const level = (LEVEL * 1) / 0.05;
    expect(level).toBe(2);
    expect(
      read(
        g,
        trail(() => 2),
        level,
      ),
    ).toMatchObject({ lamps: [true], filled: 1 });
    const broken = read(
      g,
      trail((x) => (x === 10 ? 1.9 : 9)),
      level,
    );
    expect([broken.lamps, broken.filled]).toEqual([[false], 0.5]);
  });
  it('joins nothing without a trail, also when the level is 0', () => {
    expect(
      read(
        channel(() => false),
        new Float32Array(60),
        0,
      ),
    ).toMatchObject({ lamps: [false], filled: 0 });
  });
  it('asks the slime, not the light: a tube through the light still joins the lamp', () => {
    const lit = channel((x) => x >= 8 && x < 12);
    expect(
      read(
        lit,
        trail(() => 9),
        2,
      ).lamps,
    ).toEqual([true]);
  });
  it('never counts a trail on a wall', () => {
    const g = channel(() => false);
    expect(read(g, new Float32Array(60).fill(9), 2).joined.slice(0, 20)).toEqual(new Uint8Array(20));
  });
});

describe('the steady rule', () => {
  it('switches a lamp after its steady steps, and a flash changes nothing', () => {
    let lamp = DARK;
    const on: boolean[] = [];
    // On from step 10 with a break at step 40, then steady from step 50.
    for (let step = 0; step <= 110; step += EVERY) {
      lamp = steady(lamp, step >= 10 && step !== 40, step, STEADY);
      on.push(lamp.on);
    }
    expect(on.indexOf(true) * EVERY).toBe(100);
  });
});

/** A run through readings every EVERY steps: `at(step)` gives the lamp and the filled share. */
function through(run: Run, from: number, to: number, wanted: boolean[], at: (step: number) => [boolean, number]) {
  const phases: [number, string][] = [];
  for (let step = from; step <= to; step += EVERY) {
    const [lamp, filled] = at(step);
    run = next(run, { lamps: [lamp], filled }, wanted, step);
    if (phases.at(-1)?.[1] !== run.phase) phases.push([step, run.phase]);
  }
  return { run, phases };
}

describe('the phases of a run', () => {
  it('waits as long as the numbers of the decision say', () => {
    expect({ LEVEL, EVERY, STEADY, SETTLED, PATIENCE }).toEqual({
      ...{ LEVEL: 0.1, EVERY: 10, STEADY: 50 },
      ...{ SETTLED: 300, PATIENCE: 500 },
    });
    // The pulse to a lamp takes as long as the lamp waits: short on a wire at rest, long after a switch.
    const after = (run: Run) => next(run, { lamps: [false], filled: 1 }, [true], 410).wait;
    expect([after(grown()), after(switched(grown(), 400))]).toEqual([EVERY, STEADY]);
  });
  const grown = () => through(freshRun(1), 0, 400, [true], (s) => [s >= 300, s / 400]).run;

  it('says growing until the way is filled and the lamp is steady', () => {
    expect(through(freshRun(1), 0, 400, [true], (s) => [s >= 300, s / 400]).phases).toEqual([
      [0, 'growing'],
      [350, 'right'],
    ]);
    // A dark lamp is no answer while the slime has not yet come.
    expect(through(freshRun(1), 0, 400, [false], (s) => [false, s / 1000]).phases).toEqual([[0, 'growing']]);
  });
  it('says switching after a switch, and right once the lamp was steady', () => {
    const run = switched(grown(), 400);
    expect(run.phase).toBe('switching');
    const { phases } = through(run, 410, 600, [false], (s) => [s < 450, 1]);
    expect(phases).toEqual([
      [410, 'switching'],
      [500, 'right'],
    ]);
  });
  it('follows a cut by hand after two readings, but only on a wire at rest', () => {
    const rest = grown();
    const cut = (s: number): [boolean, number] => [s < 420 || s >= 450, 1];
    expect(through(rest, 410, 500, [true], cut).phases).toEqual([
      [410, 'right'],
      [430, 'healing'],
      [460, 'right'],
    ]);
    // Soon after a switch such a break is part of the change, and the lamp waits.
    const fresh = { ...rest, changed: 420 - SETTLED + 40 };
    expect(through(fresh, 410, 440, [true], cut).phases).toEqual([[410, 'right']]);
  });
  it('says wrong when the lamps stay wrong, and not while the slime still grows', () => {
    const run = switched(grown(), 400);
    const { phases } = through(run, 410, 1200, [false], () => [true, 1]);
    // The first reading fills the way of the new row, so the patience starts there.
    expect(phases).toEqual([
      [410, 'switching'],
      [910, 'wrong'],
    ]);
    expect(through(freshRun(1), 0, 3000, [true], (s) => [false, s / 3000]).phases).toEqual([[0, 'growing']]);
  });
  it('says wrong at once on a ground that cannot give the answer, once a lamp is not right', () => {
    const at = (run: Run, lamp: boolean, step: number, stuck: boolean) =>
      next(run, { lamps: [lamp], filled: 0.7 }, [true], step, stuck);
    // Light over the wire: the lamp shines until its tube breaks.
    let run = at(grown(), true, 410, true);
    expect(run.phase).toBe('right');
    run = at(at(run, false, 420, true), false, 430, true);
    expect(run.phase).toBe('wrong');
    // The light is gone again: the slime grows back.
    expect(at(regrounded(run, 440), false, 440, false).phase).toBe('growing');
  });
  it('starts its patience anew when the ground changes by hand: the way is another one', () => {
    // The lamp waits behind a wall for longer than the patience, with a well filled way.
    const wrong = through(grown(), 410, 1500, [true], () => [false, 0.74]).run;
    expect(wrong.phase).toBe('wrong');
    // The wall is gone. The way is longer now, so its filled share is far below the best one before.
    const back = (s: number): [boolean, number] => [s >= 2100, Math.min(0.7, 0.35 + (s - 1500) / 1800)];
    expect(through(regrounded(wrong, 1510), 1510, 2300, [true], back).phases).toEqual([
      [1510, 'growing'],
      [2150, 'right'],
    ]);
    // Without that the old best share would hold it at Wrong.
    expect(through(wrong, 1510, 1900, [true], back).phases).toEqual([[1510, 'wrong']]);
  });
  it('goes from wrong to right when the answer comes late', () => {
    const wrong = through(switched(grown(), 400), 410, 1200, [false], () => [true, 1]).run;
    expect(through(wrong, 1210, 1400, [false], () => [false, 1]).run.phase).toBe('right');
  });
});
