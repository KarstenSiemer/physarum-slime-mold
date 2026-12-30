import { describe, expect, it } from 'vitest';
import { countOn } from './agents-on';

describe('the living agents on a disc (ADR 0121)', () => {
  // x, y, heading, bits: an agent counts by the centre of its cell.
  const agents = new Float32Array([4.9, 4.1, 0, 4, 5.2, 4.9, 0, 4, 4.5, 4.5, 0, 0, 7.01, 4.5, 0, 4, 0, 0, 0, 4]);
  const alive = (i: number) => agents[i * 4 + 3] === 4;

  it('are the living ones whose cell has its centre within the radius', () => {
    // The first agent lies in the cell (4, 4), the second in (5, 4), the third is dead, the fourth lies in (7, 4).
    expect(countOn(agents, alive, [{ x: 4.5, y: 4.5, r: 0 }])).toEqual([1]);
    expect(countOn(agents, alive, [{ x: 4.5, y: 4.5, r: 1 }])).toEqual([2]);
    expect(countOn(agents, alive, [{ x: 4.5, y: 4.5, r: 2.9 }])).toEqual([2]);
    expect(countOn(agents, alive, [{ x: 4.5, y: 4.5, r: 3 }])).toEqual([3]);
  });

  it('give one number per disc, and 0 without an agent', () => {
    const discs = [
      { x: 0.5, y: 0.5, r: 1 },
      { x: 20, y: 20, r: 3 },
      { x: 4, y: 4, r: 30 },
    ];
    expect(countOn(agents, alive, discs)).toEqual([1, 0, 4]);
    expect(countOn(agents, alive, [])).toEqual([]);
    expect(countOn(new Float32Array(), alive, discs)).toEqual([0, 0, 0]);
  });
});
