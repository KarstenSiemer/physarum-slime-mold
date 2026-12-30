import { describe, expect, it } from 'vitest';
import { agentsTent, clearHides, gelSheet, thick } from './look-reference';
import { GEL_FX } from './render';

describe('the CPU references of the looks', () => {
  it('hides the ground by the thickness of clear gel, and leaves a very thin sheet bare', () => {
    expect([clearHides(0), clearHides(0.6), clearHides(1.2), clearHides(3)]).toEqual([0, 0.75, 1, 1]);
    const red = [1, 0, 0] as const;
    const black = [0, 0, 0] as const;
    const clear = { gelDepth: 1, clearGel: 1 };
    // Below the edge of clear gel nothing shows, where the gel of before draws a pale film.
    expect(gelSheet(0.055, red, black, GEL_FX.mild, clear)).toEqual([0, 0, 0]);
    expect(gelSheet(0.055, red, black, GEL_FX.mild, { gelDepth: 1, clearGel: 0 })[1]).toBeGreaterThan(40);
    // Clear gel holds no white: green and blue get only the highlight, less in thin gel.
    const sheet = (h: number) => gelSheet(h, red, black, GEL_FX.mild, clear);
    const [thin, full] = [sheet(0.3), sheet(3)];
    expect(thin[1]).toBeLessThan(full[1]);
    expect(thin[0]).toBeLessThan(full[0]);
    // Gel depth is a factor of the height.
    expect(gelSheet(0.3, red, black, GEL_FX.mild, { ...clear, gelDepth: 2 })).toEqual(
      gelSheet(0.6, red, black, GEL_FX.mild, clear),
    );
    expect(thick(4)).toBe(2);
  });

  it('gives 1 where every cell holds an agent, and less beside the edge of a box', () => {
    const [w, h] = [12, 10];
    const full = new Float32Array(w * h * 4);
    for (let c = 0; c < w * h; c++) full[c * 4] = 1;
    expect(agentsTent(full, w, h, [6.2, 4.7], 1)[0]).toBeCloseTo(1, 6);
    expect(agentsTent(full, w, h, [6.2, 4.7], 5)[0]).toBeCloseTo(1, 6);
    // At the first column the cell outside the box weighs 0.5 of the 2.5 of a row.
    expect(agentsTent(full, w, h, [0.5, 4.5], 1)[0]).toBeCloseTo(0.8, 6);
    // A single agent at the centre of the tent of 1.5 cells: its weight 1.5², of 2.5² in all.
    const one = new Float32Array(w * h * 4);
    one[(4 * w + 6) * 4] = 1;
    expect(agentsTent(one, w, h, [6.5, 4.5], 0.25)[0]).toBeCloseTo(2.25 / 6.25, 6);
  });
});
