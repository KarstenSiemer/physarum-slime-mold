import { describe, expect, it } from 'vitest';
import { at } from '../../engine/at';
import { memoryBudget } from '../../engine/sizing';
import { RimCamera, type Pose } from './camera';
import { DEFAULTS, filmBytes, PLANS, rimBytes, rimChoicesFor, rimPlanFor, TINY } from './plans';
import { lay, stream } from './reference';

const GIB = 2 ** 30;
const MIB = 2 ** 20;

describe('the plans', () => {
  it('have a volume that the passes can share out, from the largest to the smallest', () => {
    for (const { settings } of [...PLANS, TINY]) expect(settings.cells % 32).toBe(0);
    const agents = PLANS.map((p) => p.settings.agents);
    expect(agents).toEqual([...agents].sort((a, b) => b - a));
    // Every device binds buffers of 128 MiB: the marks and one list of the agents.
    for (const { settings } of PLANS) {
      expect(settings.cells ** 3 * 2).toBeLessThan(128 * MIB);
      expect(settings.agents * 16).toBeLessThan(128 * MIB);
    }
  });

  it('need the memory of the notes', () => {
    const [large, , usual, , small] = PLANS.map((p) => rimBytes(p.settings, p.pixels) / MIB);
    expect(large).toBeCloseTo(1324, -1);
    expect(usual).toBeCloseTo(315, -1);
    expect(small).toBeCloseTo(73, -1);
    expect(filmBytes(1920 * 1080) / MIB).toBeCloseTo(57, -1);
  });

  it('go to the devices: small on a phone, usual without a choice, large only with full power', () => {
    expect(rimPlanFor(4 * GIB, true)).toBe(PLANS.at(-1));
    for (const memory of [undefined, 4, 8]) expect(rimPlanFor(memoryBudget(memory), false).settings).toBe(DEFAULTS);
    expect(rimPlanFor(memoryBudget(8, true), false, true)).toBe(PLANS[0]);
    expect(rimPlanFor(1, false)).toBe(PLANS.at(-1));
  });

  it('that a person can choose fit, and the running one is always among them', () => {
    expect(rimChoicesFor(DEFAULTS_PLAN, GIB).map((p) => p.settings.cells)).toEqual([128, 160, 224, 256]);
    expect(rimChoicesFor(TINY, 1)).toEqual([TINY]);
  });
});
const DEFAULTS_PLAN = at(PLANS, 2);

describe('the camera', () => {
  const values = (p: Pose) => [p.yaw, p.pitch, Math.log(p.distance), p.far, p.fog];

  it('never jumps: neither its place nor its speed changes much from picture to picture', () => {
    const c = new RimCamera(224, 7);
    for (let s = 0; s < 3000; s += 0.5) {
      const [a, b, d] = [s, s + 0.5, s + 1].map((t) => values(c.pose(t))) as [number[], number[], number[]];
      b.forEach((v, i) => {
        expect(Math.abs(v - at(a, i)), `value ${i} at step ${s}`).toBeLessThan(0.012);
        expect(Math.abs(at(d, i) - 2 * v + at(a, i)), `speed of value ${i} at step ${s}`).toBeLessThan(0.0004);
      });
    }
  });

  it('shows no copy of the colony while it is outside, and opens its window only when it is wider than the view', () => {
    const c = new RimCamera(224, 1);
    for (const s of [0, 60, 120, 170]) expect(c.pose(s).ball).toBe(0.5);
    // The window goes only when it is wider than the view.
    let last = c.pose(0);
    for (let s = 1; s < 400; s++) {
      const p = c.pose(s);
      if (p.ball === 0 && last.ball > 0) expect(last.ball).toBeGreaterThan(last.far + last.distance);
      last = p;
    }
    expect(last.ball).toBe(0);
  });

  it('gives a larger volume more time to grow', () => {
    const [a, b] = [new RimCamera(224, 1), new RimCamera(448, 1)];
    expect(b.pose(300).distance).toBe(a.pose(150).distance);
  });

  it('changes its speed without a jump', () => {
    const c = new RimCamera(224, 2);
    const before = c.pose(500);
    c.setSpeed(0, 500);
    expect(c.pose(500)).toEqual(before);
    expect(c.pose(900)).toEqual(before);
    c.setSpeed(1, 900);
    expect(c.pose(900)).toEqual(before);
    expect(c.pose(950)).not.toEqual(before);
  });

  it('adds what a hand did, and takes it back', () => {
    const c = new RimCamera(224, 2);
    const plan = c.pose(700);
    c.key('ArrowLeft');
    for (let i = 0; i < 400; i++) c.update(1 / 60);
    const by = c.pose(700);
    expect(by.yaw).not.toBeCloseTo(plan.yaw, 2);
    expect(c.pinned).toBe(false);
    c.reset();
    expect(c.pose(700)).toEqual(plan);
  });

  const wait = (c: RimCamera, seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) c.update(1 / 60);
  };

  it('a zoom on the flight pins it, and the wheel then goes out to the whole colony and close to a tube', () => {
    const c = new RimCamera(224, 2);
    const flight = c.pose(900);
    let said = 0;
    c.onpin = () => said++;
    c.key('-');
    expect([c.pinned, c.speed, said]).toEqual([true, 0, 1]);
    for (let i = 0; i < 40; i++) c.key('-');
    expect(said).toBe(1);
    wait(c, 8);
    const out = c.pose(1200);
    // The whole window fits into the view, and the eye looks at its middle.
    expect(out.distance).toBeGreaterThan(1.45);
    expect([out.ball, out.home, out.inside]).toEqual([0.5, 1, 0]);
    expect(out.far).toBeGreaterThan(out.distance + out.ball);
    for (let i = 0; i < 60; i++) c.key('+');
    wait(c, 8);
    const near = c.pose(1200);
    expect(near.distance).toBeLessThan(0.5 * flight.distance);
    expect([near.ball, near.home]).toEqual([0, 0]);
  });

  it('pins and lets go without a jump, at every part of the flight, and goes on with it', () => {
    for (const s of [60, 150, 200, 250, 320, 900]) {
      const c = new RimCamera(224, 7);
      const all = (p: Pose) => [...values(p), p.inside, p.home, p.ball || 2.2];
      let last = all(c.pose(s));
      const go = (seconds: number) => {
        for (let i = 0; i < seconds * 60; i++) {
          c.update(1 / 60);
          const next = all(c.pose(s));
          next.forEach((v, k) => {
            expect(Math.abs(v - at(last, k)), `value ${k}, pinned ${c.pinned} at step ${s}`).toBeLessThan(
              // How far one sees grows quickly with the distance, but the fog hides most of that.
              k === 3 ? 0.3 : 0.15,
            );
          });
          last = next;
        }
      };
      const flight = c.pose(s);
      c.pin(true);
      go(2);
      expect(c.pose(s).distance).toBeCloseTo(flight.distance, 3);
      c.key('ArrowLeft');
      for (let i = 0; i < 6; i++) c.key('-');
      go(4);
      c.pin(false);
      go(6);
      expect(c.moving, `at step ${s}`).toBe(false);
      const back = c.pose(s);
      expect(back.distance).toBeCloseTo(flight.distance, 3);
      expect(back.yaw).toBeCloseTo(flight.yaw, 3);
      expect(c.speed).toBe(1);
    }
  });

  it('keeps the pin for another seed, which it shows from outside', () => {
    const c = new RimCamera(224, 7);
    c.pose(900);
    c.pin(true);
    c.restart(8);
    const p = c.pose(40);
    expect([c.pinned, p.ball, p.home]).toEqual([true, 0.5, 1]);
    expect(p.distance).toBeCloseTo(1.02);
    expect(c.pose(500)).toEqual(p);
  });
});

it('the trail spreads evenly to all sides, wraps, and loses the share that fades', () => {
  const n = 8;
  const marks = new Uint16Array(n ** 3);
  marks[0] = 1;
  const { deposit, decay } = DEFAULTS.rules;
  const t = Array.from(lay(new Float64Array(n ** 3), marks, n, DEFAULTS.rules));
  const cell = (x: number, y: number, z: number) => at(t, (z * n + y) * n + x);
  expect(t.reduce((a, b) => a + b)).toBeCloseTo(deposit * (1 - decay), 6);
  expect(cell(1, 0, 0)).toBeCloseTo(cell(0, 0, n - 1), 9);
  expect(cell(1, 0, 0)).toBeCloseTo(cell(0, 0, 0) / 4, 9);
  expect(cell(1, 1, 1)).toBeCloseTo(cell(0, 0, 0) / 64, 9);
});

it('the slow stream repeats with the box, and as much flows in as out', () => {
  const n = 224;
  const r = { drift: DEFAULTS.rules.drift, wave: (2 * Math.PI * 2) / n, phase: [1, 2, 3] as const };
  const e = 1e-3;
  for (let i = 0; i < 50; i++) {
    const p = [i * 3.7, i * 11.3, i * 7.9] as const;
    const [a, b] = [stream(p, r), stream([p[0] + n, p[1] - n, p[2] + 2 * n], r)];
    a.forEach((v, c) => {
      expect(v).toBeCloseTo(at(b, c), 9);
      expect(Math.abs(v)).toBeLessThanOrEqual(2 * r.drift);
    });
    const out =
      stream([p[0] + e, p[1], p[2]], r)[0] +
      stream([p[0], p[1] + e, p[2]], r)[1] +
      stream([p[0], p[1], p[2] + e], r)[2];
    expect((out - a[0] - a[1] - a[2]) / e).toBeCloseTo(0, 6);
  }
});
