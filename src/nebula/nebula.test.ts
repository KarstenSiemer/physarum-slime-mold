import { describe, expect, it } from 'vitest';
import { at } from '../engine/at';
import { memoryBudget } from '../engine/sizing';
import { choose, pcg3, unpackDirection, wrap, type Vec3 } from './agent-reference';
import { OrbitCamera } from './camera';
import { EXPONENT, turnChance } from './rule';
import { choicesFor, DEFAULTS, nebulaBytes, pictureSize, planFor, PLANS, TINY } from './sizes';
import { buildWeb, RECORD } from './web';

describe('the web of a seed', () => {
  const options = { knots: 120, growth: 9 };
  const web = buildWeb(7, 128, options);

  it('is the same for the same seed and another for another seed', () => {
    expect(buildWeb(7, 128, options)).toEqual(web);
    expect(buildWeb(8, 128, options).sources).not.toEqual(web.sources);
  });

  it('has the knots that were asked for, joined by more filaments than a tree has', () => {
    expect(web.knots.length).toBe(options.knots);
    expect(web.filaments).toBeGreaterThan(options.knots);
    expect(web.sources.length).toBe(web.sourceCount * RECORD);
  });

  it('has the brightest knots first: they light the gas', () => {
    const masses = web.knots.map((_, i) => at(Array.from(web.stars), i * RECORD + 3));
    expect(masses).toEqual([...masses].sort((a, b) => b - a));
    expect(at(masses, 0)).toBeCloseTo(Math.max(...web.knots.map((k) => k.mass)), 4);
  });

  it('has the far stars behind the knots, as directions of length 1', () => {
    const stars = Array.from({ length: web.stars.length / RECORD }, (_, i) =>
      Array.from(web.stars.slice(i * RECORD, (i + 1) * RECORD)),
    );
    expect(stars.findIndex((s) => at(s, 6) === 1)).toBe(web.knots.length);
    const far = stars.slice(web.knots.length);
    expect(far.length).toBeGreaterThan(1000);
    for (const s of far) expect(Math.hypot(at(s, 0), at(s, 1), at(s, 2))).toBeCloseTo(1, 5);
  });

  it('ends in open space: no point needs the repeat of the box, though the shader wraps it', () => {
    const sources = Array.from(web.sources);
    for (let i = 0; i < web.sourceCount; i++)
      for (let c = 0; c < 3; c++) {
        const v = at(sources, i * RECORD + c);
        expect(v).toBeGreaterThan(0);
        expect(v).toBeLessThan(128);
      }
  });

  it('grows from a few knots to the last within the given time', () => {
    const births = web.knots.map((k) => k.birth);
    expect(births.filter((b) => b === 0).length).toBe(5);
    expect(Math.max(...births)).toBeCloseTo(options.growth, 5);
  });
});

describe('an agent', () => {
  it('turns by the chance side^s / (ahead^s + side^s)', () => {
    expect(turnChance(1, 2, 3)).toBeCloseTo(8 / 9, 12);
    expect(EXPONENT).toBe(5);
    // The example in the explanation of the view.
    expect(turnChance(1, 2)).toBeCloseTo(32 / 33, 12);
    expect(turnChance(3, 3)).toBe(0.5);
    expect(turnChance(1, 0)).toBe(0);
    expect(turnChance(0, 0)).toBe(0);
    // Large and small values do not overflow or vanish.
    expect(turnChance(6e4, 1.2e5)).toBeCloseTo(32 / 33, 12);
    expect(turnChance(1e-5, 2e-5)).toBeCloseTo(32 / 33, 12);
  });

  it('turns that often over many draws', () => {
    // Ahead (along x) the scent is 1; off the axis it is 2.
    const field = ([, y, z]: Vec3) => (Math.hypot(y, z) < 1e-9 ? 1 : 2);
    const settings = { sense: 9, stride: 0.35, cone: 0.3, exponent: 3, n: 32 };
    let turned = 0;
    for (let i = 0; i < 20_000; i++)
      turned += Number(choose(i, 20_000, 5, [0, 0, 0], [1, 0, 0], settings, field).turns);
    expect(turned / 20_000).toBeCloseTo(8 / 9, 2);
  });

  it('enters on the other side when it leaves the box', () => {
    expect(wrap([-1, 5, 33], 32)).toEqual([31, 5, 1]);
    expect(wrap([32, 0, 64.5], 32)).toEqual([0, 0, 0.5]);
  });

  it('has even random numbers and a heading of length 1', () => {
    const mean = Array.from({ length: 4000 }, (_, i) => pcg3(i, 3, 1)[0] / 2 ** 32).reduce((a, b) => a + b, 0) / 4000;
    expect(mean).toBeCloseTo(0.5, 1);
    for (const word of [0, 0x7fff, 0x80018001, 0x12345678]) expect(Math.hypot(...unpackDirection(word))).toBeCloseTo(1);
  });
});

describe('the camera', () => {
  it('shows the middle of the box beside a text, softly', () => {
    const camera = new OrbitCamera();
    camera.aim(-0.25, 0.1);
    expect(Math.hypot(...camera.aside(1000, 500, 400, 2))).toBe(0);
    expect(camera.moving).toBe(true);
    for (let i = 0; i < 300; i++) camera.update(1 / 60, false);
    // The eye goes the other way: the middle lies 250 pixels to the left and 50 up, two units away.
    const [right, up] = camera.aside(1000, 500, 400, 2);
    expect(right).toBeCloseTo((250 * 2) / 400, 3);
    expect(up).toBeCloseTo((-50 * 2) / 400, 3);
    camera.aim(0, 0, true);
    expect(Math.hypot(...camera.aside(1000, 500, 400, 2))).toBe(0);
  });

  const run = (camera: OrbitCamera, seconds: number, own = true) => {
    for (let i = 0; i < seconds * 60; i++) camera.update(1 / 60, own);
  };

  it('turns slowly by itself, and stands still when it may not', () => {
    const camera = new OrbitCamera();
    camera.update(0);
    const yaw = camera.yaw;
    run(camera, 10);
    expect(camera.yaw - yaw).toBeGreaterThan(0.2);
    expect(camera.yaw - yaw).toBeLessThan(0.4);
    run(camera, 5, false);
    const rest = camera.yaw;
    run(camera, 5, false);
    expect(camera.yaw).toBeCloseTo(rest, 6);
    expect(camera.moving).toBe(false);
  });

  it('follows the keys, keeps its limits and has three square axes', () => {
    const camera = new OrbitCamera();
    camera.turn = 0;
    const { yaw, distance } = camera;
    expect(camera.key('ArrowRight')).toBe(true);
    expect(camera.key('+')).toBe(true);
    expect(camera.key('x')).toBe(false);
    expect(camera.moving).toBe(true);
    run(camera, 5);
    expect(camera.yaw).toBeGreaterThan(yaw);
    expect(camera.distance).toBeLessThan(distance);
    for (const key of ['ArrowUp', '-']) for (let i = 0; i < 50; i++) camera.key(key);
    run(camera, 5);
    expect(camera.pitch).toBeLessThan(Math.PI / 2);
    expect(camera.distance).toBeCloseTo(1, 3);
    const { eye, right, up, forward } = camera.frame();
    const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * at(b, i), 0);
    for (const [a, b] of [
      [right, up],
      [up, forward],
      [forward, right],
    ] as const)
      expect(dot(a, b)).toBeCloseTo(0, 10);
    expect(Math.hypot(...eye)).toBeCloseTo(camera.reach, 10);
  });

  it('opens near the middle and moves back', () => {
    const camera = new OrbitCamera();
    camera.open(0.45, 9);
    expect(camera.reach).toBeCloseTo(0.45 * camera.distance);
    run(camera, 30);
    expect(camera.near).toBeCloseTo(1, 2);
  });

  it('sees a wider angle in a tall picture', () => {
    const camera = new OrbitCamera();
    expect(camera.focal(1920, 1200)).toBeCloseTo(600 / Math.tan(camera.fov / 2));
    expect(camera.focal(375, 812)).toBeCloseTo(((406 / Math.tan(camera.fov / 2)) * 1.5 * 375) / 812);
  });
});

describe('the size', () => {
  it('fits the memory of the device', () => {
    for (const gb of [undefined, 0.25, 1, 2, 4, 8]) {
      const budget = memoryBudget(gb);
      const plan = planFor(budget, false);
      if (plan !== PLANS.at(-1)) expect(nebulaBytes(plan.settings, plan.pixels)).toBeLessThanOrEqual(budget);
    }
    expect(planFor(memoryBudget(8), false).settings).toBe(DEFAULTS);
    expect(planFor(memoryBudget(), false).settings).toBe(DEFAULTS);
    expect(planFor(memoryBudget(2), false).settings.agents).toBe(750_000);
    expect(planFor(memoryBudget(1), false).settings.agents).toBe(350_000);
    expect(planFor(memoryBudget(8), true).settings.agents).toBe(350_000);
  });

  it('gets smaller from plan to plan, with volumes that the blocks of the passes divide', () => {
    const bytes = PLANS.map((p) => nebulaBytes(p.settings, p.pixels));
    expect(bytes).toEqual([...bytes].sort((a, b) => b - a));
    for (const { settings } of [...PLANS, TINY]) expect(settings.cells % 32).toBe(0);
  });

  it('offers only plans that fit, and always the one that runs', () => {
    const agents = (gb: number) =>
      choicesFor(planFor(memoryBudget(gb), false), memoryBudget(gb)).map((p) => p.settings.agents);
    expect(agents(8)).toEqual([350_000, 750_000, 1_500_000]);
    expect(agents(2)).toEqual([350_000, 750_000]);
    expect(agents(0.25)).toEqual([350_000]);
    expect(choicesFor(TINY, 2 ** 30)[0]).toBe(TINY);
  });

  it('draws at the ratio of the screen up to the most pixels', () => {
    expect(pictureSize(800, 600, 2, 2.6e6)).toEqual([1600, 1200]);
    const [w, h] = pictureSize(3000, 2000, 2, 2.6e6);
    expect(w * h).toBeLessThan(2.61e6);
    expect(w / h).toBeCloseTo(1.5, 2);
    // A part of it, also in a window that is small enough: for a slow graphics card.
    expect(pictureSize(800, 600, 2, 2.6e6, 0.8)).toEqual([1280, 960]);
    expect(pictureSize(0, 0, 2, 2.6e6)).toEqual([16, 16]);
    // No side is longer than a texture may be.
    expect(pictureSize(8000, 120, 2, 2.6e6)).toEqual([8192, 123]);
  });
});
