import { describe, expect, it } from 'vitest';
import { defaultSettings, defaultStrain, STYLES, type Settings } from '../model/params';
import { markShare, netMarks, netOf, netOn } from './net';

// The whole net (ADR 0145): when it runs, and the numbers that the shaders take.
const make = (patch: Partial<Settings>): Settings => ({ ...defaultSettings(), ...patch });

describe('when the picture draws the whole net', () => {
  it('runs in every style but Agents only while agents share cells', () => {
    expect(STYLES.filter((style) => netOn(make({ style })))).toEqual(STYLES.filter((s) => s !== 'agents'));
    expect(STYLES.some((style) => netOn(make({ style, collisions: true })))).toBe(false);
    expect(STYLES.some((style) => netOn(make({ style, model: 'jones' })))).toBe(false);
  });

  it('leaves the picture of the tubes as it is', () => {
    expect(netOn(make({ style: 'gel', flow: true, showTubes: true }))).toBe(false);
    expect(netOn(make({ style: 'gel', flow: true, showTubes: false }))).toBe(true);
  });
});

describe('the mark of one agent', () => {
  it('is what the diffusion leaves in the middle cell', () => {
    // The means over 3 × 3 cells one after the other, on a single 1 in the middle of a grid.
    const n = 15;
    let grid = new Float64Array(n * n);
    grid[(n * n - 1) / 2] = 1;
    expect(markShare(0)).toBe(1);
    for (let pass = 1; pass <= 5; pass++) {
      grid = grid.map((_, c) => {
        let sum = 0;
        for (const dy of [-1, 0, 1])
          for (const dx of [-1, 0, 1]) {
            const [x, y] = [(c % n) + dx, Math.floor(c / n) + dy];
            if (x >= 0 && y >= 0 && x < n && y < n) sum += (grid[y * n + x] ?? 0) / 9;
          }
        return sum;
      });
      expect(markShare(pass)).toBeCloseTo(grid[(n * n - 1) / 2] ?? 0, 10);
    }
  });

  it('takes the deposit, the decay and the factor of its own strain, and is never 0', () => {
    const strains = [
      { ...defaultStrain(0), deposit: 9, decay: 0.5 },
      { ...defaultStrain(1), deposit: 18, decay: 0 },
      { ...defaultStrain(2), deposit: 0 },
    ];
    const marks = netMarks(make({ strains, diffusion: 1 }), [1, 3, 1, 1]);
    expect(marks[0]).toBeCloseTo(0.5);
    expect(marks[1]).toBeCloseTo(6);
    expect(marks[2]).toBeGreaterThan(0);
    expect(marks[3]).toBe(1);
  });
});

describe('the numbers of the whole net', () => {
  it('keeps the white level of the frame and has no black level', () => {
    // The levels of a frame: 10 is black and 110 is white, so the exposure is 1.3 / 100.
    const net = netOf(make({ style: 'gel', fineTraces: 0.5 }), 0.013, 10, [1, 1, 1, 1]);
    expect(net.white).toBeCloseTo(110);
    expect(net.exposure * net.white).toBeCloseTo(1.3);
    expect(net.ridge).toBe(0.5);
  });

  it('gets brighter by 2 for each step of Exposure, at the same white level', () => {
    const net = netOf(make({ style: 'glow', exposure: 1 }), 0.026, 10, [1, 1, 1, 1]);
    expect(net.white).toBeCloseTo(110);
    expect(net.exposure * net.white).toBeCloseTo(2.6);
  });

  it('draws nothing before the first measurement', () => {
    const net = netOf(make({}), 0, 0, [1, 1, 1, 1]);
    expect(net.exposure).toBe(0);
    expect(Number.isFinite(net.white) && net.white > 0).toBe(true);
  });
});
