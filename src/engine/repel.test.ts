import { describe, expect, it } from 'vitest';
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import repelFrag from './gl/glsl/repel.frag?raw';
import { packParams } from './pack';
import { REPEL, repelGrains, repelsOn } from './repel';
import { repelStep } from './repel-reference';
import repelWgsl from './shaders/repel.wgsl?raw';
import { REPEL_BYTES_PER_CELL, repelBytesPerCell } from './sizing';

const on: Settings = {
  ...defaultSettings(),
  model: 'extended',
  slimeLife: 144,
  slimeRepels: 0.08,
  strains: [defaultStrain(0)],
};

describe('slime that repels (ADR 0134)', () => {
  it('is off by default, and needs slime', () => {
    expect(repelsOn(defaultSettings())).toBe(false);
    expect(repelsOn(on)).toBe(true);
    // One agent per cell and the flow make no difference.
    expect(repelsOn({ ...on, collisions: true, flow: true } as Settings)).toBe(true);
    for (const off of [{ slimeRepels: 0 }, { slimeLife: 0 }, { model: 'jones' }] as Partial<Settings>[]) {
      expect(repelsOn({ ...on, ...off }), JSON.stringify(off)).toBe(false);
      expect([repelGrains({ ...on, ...off }), repelBytesPerCell({ ...on, ...off })]).toEqual([0, 0]);
    }
    expect(repelBytesPerCell(on)).toBe(REPEL_BYTES_PER_CELL);
  });

  it('gives the passes whole grains, at least one', () => {
    const lane = (s: Settings) => new Uint32Array(packParams(s, { width: 64, height: 32, agents: 10, step: 0 }));
    const at = lane({ ...on, slimeRepels: 0.3 }).findIndex((v, i) => v === 1229 && lane(on)[i] === 328);
    expect(at).toBeGreaterThan(0);
    expect(lane({ ...on, slimeRepels: 0 })[at]).toBe(0);
    expect(repelGrains({ ...on, slimeRepels: 0.0001 })).toBe(1);
  });

  it.each([
    ['repel.wgsl', repelWgsl],
    ['repel.frag', repelFrag],
  ])('has the same numbers in %s', (_name, source) => {
    const constant = (name: string) => Number(new RegExp(`\\b${name} = ([\\d.]+)u?;`).exec(source)?.[1]);
    expect([constant('DECAY'), constant('GRAIN')]).toEqual([REPEL.decay, REPEL.grain]);
  });

  it('is even on even slime, also at walls and at the rim, and settles at the source over the decay', () => {
    const [w, h] = [24, 20];
    const env = Uint8Array.from({ length: w * h * 4 }, (_, i) => (i % 4 === 0 && (i / 4) % 7 === 3 ? 255 : 0));
    const grid = { width: w, height: h, boundary: 'dish' as const, env };
    const stamps = new Uint32Array(w * h).fill(1);
    let field = new Float32Array(w * h);
    for (let k = 0; k < 1500; k++) field = Float32Array.from(repelStep(grid, on, k, field, stamps));
    const levels = new Set([...field].filter((v) => v > 0));
    expect(levels.size).toBe(1);
    const level = [...levels][0] ?? 0;
    // The rounding to whole grains stops it a little below 0.08 / 0.01 = 8.
    expect(level).toBeGreaterThan(7.9);
    expect(level).toBeLessThan(8.1);
  });

  it('fades out to the last grain', () => {
    const [w, h] = [12, 9];
    const grid = { width: w, height: h, boundary: 'box' as const, env: new Uint8Array(w * h * 4) };
    const none = new Uint32Array(w * h);
    let field = new Float32Array(w * h).fill(8);
    let steps = 0;
    for (; field.some((v) => v > 0) && steps < 2000; steps++)
      field = Float32Array.from(repelStep(grid, on, steps, field, none));
    // Below 50 grains each step takes one grain.
    expect(steps).toBeGreaterThan(600);
    expect(steps).toBeLessThan(750);
  });

  it('decays by a hundredth and keeps the rest while it spreads', () => {
    const [w, h] = [31, 31];
    const grid = { width: w, height: h, boundary: 'box' as const, env: new Uint8Array(w * h * 4) };
    let field = new Float32Array(w * h);
    field[15 * w + 15] = 1000;
    const none = new Uint32Array(w * h);
    for (let k = 0; k < 10; k++) field = Float32Array.from(repelStep(grid, on, k, field, none));
    expect(field.reduce((a, b) => a + b, 0)).toBeCloseTo(1000 * 0.99 ** 10, 0);
  });
});
