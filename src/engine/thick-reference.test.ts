import { describe, expect, it } from 'vitest';
import { defaultSettings, defaultStrain, type Settings, type Strain } from '../model/params';
import {
  crowdDeposit,
  dirOf,
  laid,
  packLanes,
  pointAhead,
  steerDraws,
  thickMove,
  thicknessOf,
  thickOffset,
  thickShare,
  thickStep,
  trailAt,
  type TrailGrid,
} from './thick-reference';

const f = Math.fround;
const strain = (patch: Partial<Strain>, i = 0) => ({ ...defaultStrain(i), ...patch });
const settings = (...strains: Strain[]): Settings => ({ ...defaultSettings(), strains });

describe('the reference of thick trail', () => {
  const p = packLanes(
    settings(strain({ sensorOffset: 3, sensorAdd: 20, stepSize: 0.5, stepAdd: 4, thickTrail: 32 })),
    0,
  );

  it('takes k as the share of Thick trail, 1 at most', () => {
    expect([0, 8, 16, 32, 64].map((t) => thickShare(t, 32))).toEqual([0, 0.25, 0.5, 1, 1]);
  });

  it('moves the sensors by the cube of k and the step by k itself', () => {
    expect([0, 0.25, 0.5, 1].map((k) => thickOffset(p, k))).toEqual([3, 3.3125, 5.5, 23]);
    // A draw of 0.5 is the middle of the noise; without noise no draw changes the step.
    expect([0, 0.25, 0.5, 1].map((k) => thickStep(p, k, 0.5))).toEqual([0.5, 1.5, 2.5, 4.5]);
    expect([0, 0.3, 0.999].map((draw) => thickStep(p, 1, draw))).toEqual([4.5, 4.5, 4.5]);
  });

  it('takes the extra sensor distance above 15 cells away while the wall of a tube gets old (ADR 0143)', () => {
    expect([0, 0.5, 1].map((age) => thickOffset(p, 1, age))).toEqual([23, 20.5, 18]);
    // A strain that adds less keeps what it adds.
    expect([0, 0.5, 1].map((age) => thickOffset({ ...p, sensorAdd: 4 }, 1, age))).toEqual([7, 7, 7]);
  });

  it('makes a step shorter or longer by the share of the noise, 8 cells at most', () => {
    const uneven = { stepSize: 2, stepAdd: 4, stepNoise: 0.5 };
    expect([0, 0.25, 0.5, 0.75].map((draw) => thickStep(uneven, 0, draw))).toEqual([1, 1.5, 2, 2.5]);
    expect([0, 0.5, 0.75].map((draw) => thickStep(uneven, 1, draw))).toEqual([3, 6, 7.5]);
    expect(thickStep(uneven, 1, 0.99)).toBe(8);
    expect(thickStep({ ...uneven, stepNoise: 1 }, 1, 0)).toBe(0);
  });

  it('reads the strain’s own trail in the cell ahead: wrapped on the periodic grid, 0 outside a closed arena', () => {
    const [w, h] = [8, 8];
    const trail = Float32Array.from({ length: w * h * 4 }, (_, i) => i);
    const wrap: TrailGrid = { w, h, boundary: 'wrap', trail };
    expect(trailAt(wrap, 1.5, 2.5, 3)).toBe((2 * w + 1) * 4 + 3);
    expect(trailAt(wrap, -0.5, 8.5, 1)).toBe(7 * 4 + 1);
    expect(trailAt({ ...wrap, boundary: 'box' }, -0.5, 2.5, 1)).toBe(0);
    expect(trailAt({ ...wrap, boundary: 'dish' }, 0.5, 0.5, 1)).toBe(0);
    const ahead = { ...p, lookAhead: 4, thickTrail: 1000 };
    expect(thicknessOf(wrap, ahead, 2, 1.5, 2.5, 0)).toBe(f(((2 * w + 5) * 4 + 2) / 1000));
    expect(thicknessOf(wrap, { ...ahead, lookAhead: 0 }, 2, 1.5, 2.5, 0)).toBe(f(((2 * w + 1) * 4 + 2) / 1000));
  });

  it('gives the direction of any angle, and the point itself at a distance of 0', () => {
    for (const a of [0, 1, 3.2, 6.2, -4, 40]) {
      const [x, y] = dirOf(a);
      expect(Math.hypot(x - Math.cos(a), y - Math.sin(a)), `${a}`).toBeLessThan(1e-5);
    }
    expect(pointAhead(3.25, 4.75, 1.234, 0)).toEqual([3.25, 4.75]);
  });
});

describe('the reference of a crowd', () => {
  it('lays the root of the agents up to the limit, and every deposit without a limit', () => {
    expect([0, 1, 4, 9, 64, 100, 300].map((n) => laid(n, 64))).toEqual([0, 1, 2, 3, 8, 8, 8]);
    expect([0, 1, 9, 300].map((n) => laid(n, 1))).toEqual([0, 1, 1, 1]);
    expect([0, 1, 9, 300].map((n) => laid(n, 0))).toEqual([0, 1, 9, 300]);
    expect(laid(2, 64)).toBe(f(Math.SQRT2));
    expect(crowdDeposit({ deposit: 5, crowdLimit: 16 }, 100)).toBe(20);
  });
});

describe('the step of an agent in the reference', () => {
  const [w, h] = [32, 32];
  // Thick trail right of the column 16, none left of it.
  const trail = Float32Array.from({ length: w * h * 4 }, (_, i) => (i % 4 === 0 && (i >> 2) % w >= 16 ? 100 : 0));
  const g: TrailGrid = { w, h, boundary: 'wrap', trail };
  const lanes = (patch: Partial<Strain>) =>
    packLanes(
      settings(strain({ sensorOffset: 2, sensorAdd: 4, stepSize: 0.5, stepAdd: 2, thickTrail: 40, ...patch })),
      0,
    );

  it('reads k for the sensors at the old heading, and for the step at the new one', () => {
    // Heading 0 looks 3 cells ahead at thick trail. The left sensor wins, so the agent turns by RA = 180° and then
    // looks at bare ground.
    const p = lanes({ lookAhead: 3, sensorAngle: 90, rotationAngle: 180 });
    const seen: [number, number][] = [];
    const sense = (x: number, y: number) => (seen.push([x, y]), y < 10 ? 2 : 1);
    const m = thickMove(g, p, 0, { x: 14.5, y: 10.5, heading: 0 }, steerDraws(3, 1, 7), sense);
    expect(m.offset).toBe(6);
    expect(seen[0]).toEqual([20.5, 10.5]);
    expect(seen[1]?.[1]).toBeCloseTo(4.5, 5); // left: the heading less SA
    expect(seen[2]?.[1]).toBeCloseTo(16.5, 5);
    expect(m.heading).toBeCloseTo(Math.PI, 5);
    expect(m.step).toBe(0.5);
    expect(m.x).toBeCloseTo(14, 5);
  });

  it('keeps the start heading in a step that does not sense, and still takes the step of thick trail', () => {
    const m = thickMove(g, lanes({}), 0, { x: 20.5, y: 10.5, heading: 0 }, steerDraws(0, 0, 1), () => NaN, false);
    expect(m).toEqual({ offset: null, heading: 0, step: 2.5, x: 23, y: 10.5 });
  });

  it('draws the length of the step after the draws of the turn', () => {
    const p = lanes({ stepNoise: 0.5, randomTurn: 0.5 });
    const agent = { x: 5.5, y: 5.5, heading: 1 };
    let turns = 0;
    for (let id = 0; id < 50; id++) {
      const draws = Array.from({ length: 4 }, steerDraws(id, 9, 2));
      // The front sensor reads most: one draw decides the random turn, and a second one gives its heading.
      let reads = 0;
      const m = thickMove(g, p, 0, agent, steerDraws(id, 9, 2), () => (reads++ === 0 ? 1 : 0));
      const turn = (draws[0] ?? 0) < 0.5;
      if (turn) turns++;
      expect(m.step, `${id}`).toBe(f(0.5 * f(1 + f(0.5 * f(f(2 * (draws[turn ? 2 : 1] ?? 0)) - 1)))));
    }
    expect(turns).toBeGreaterThan(10);
    expect(turns).toBeLessThan(40);
  });

  // The stream of sim.gpu.test.ts `firstDraw`, which both backends match there.
  it('draws numbers in [0, 1) that depend on the agent, the step and the seed', () => {
    const first = (id: number, step: number, seed: number) => steerDraws(id, step, seed)();
    const all = [first(1, 1, 1), first(2, 1, 1), first(1, 2, 1), first(1, 1, 2)];
    expect(new Set(all).size).toBe(4);
    for (const v of all) expect(v >= 0 && v < 1).toBe(true);
    expect(first(1, 1, 1)).toBe(all[0]);
  });
});

describe('the lanes of the reference', () => {
  it('are those of the packed block: 0 with One agent per cell, and with the limits of the sums', () => {
    const s = settings(
      strain({ sensorOffset: 60, sensorAdd: 60, stepSize: 6, stepAdd: 6, crowdLimit: 9 }),
      strain({}, 1),
    );
    expect(packLanes(s, 0)).toMatchObject({ sensorAdd: 4, stepAdd: 2, thickTrail: 40, crowdLimit: 9 });
    expect(packLanes(s, 1)).toMatchObject({ sensorOffset: 9, sensorAdd: 0, stepAdd: 0, thickTrail: 40, crowdLimit: 0 });
    expect(packLanes({ ...s, collisions: true }, 0)).toMatchObject({ sensorAdd: 0, stepAdd: 0, thickTrail: 0 });
  });
});
