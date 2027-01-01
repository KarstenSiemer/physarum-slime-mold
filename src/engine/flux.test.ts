// The store of the flux with the joined rules (flux.ts, ADR 0143) and the CPU copy of their solver (flow-reference.ts).
// joined.body.gpu.test.ts compares the passes with both.
import { describe, expect, it } from 'vitest';
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import { packFlow } from './flow';
import { blocksAtWork, flowCarry, type FlowGrid } from './flow-reference';
import { packedCells, packedFlux, roundFlux, unpackedCells, unpackedFlux } from './flux';
import { NO_SITES } from './sites';

const random = (seed: number) => {
  let r = seed;
  return () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
};

describe('the store of the flux (ADR 0143)', () => {
  it('gives every lane back to 2^-21 of the largest one, from 1e-12 to 1e6 and with both signs', () => {
    const rnd = random(3);
    let worst = 0;
    for (let i = 0; i < 10_000; i++) {
      const v = Float32Array.from({ length: 4 }, () => (rnd() < 0.5 ? -1 : 1) * 10 ** (18 * rnd() - 12));
      const back = unpackedFlux(packedFlux(v));
      const most = Math.max(...v.map(Math.abs));
      for (let k = 0; k < 4; k++) worst = Math.max(worst, Math.abs((back[k] ?? 0) - (v[k] ?? 0)) / most);
      // What is stored once stays as it is.
      expect(packedFlux(back)).toEqual(packedFlux(v));
      const at = Float32Array.of(9, ...v);
      roundFlux(at, 1);
      expect(at).toEqual(Float32Array.of(9, ...back));
    }
    // Half a unit, and a whole one at the end of the range. A store of 16 bits would be 32 times worse.
    expect(worst).toBeLessThanOrEqual(2 ** -21);
    expect(worst).toBeGreaterThan(2 ** -23);
  });

  it('gives 0 for 0 and for a flux below 2^-67, keeps the signs, and rounds to the even one of two', () => {
    expect([...packedFlux([0, 0, 0, 0])]).toEqual([0, 0, 0]);
    expect([...unpackedFlux([0, 0, 0])]).toEqual([0, 0, 0, 0]);
    expect([...packedFlux([2 ** -68, 0, 0, 0])]).toEqual([0, 0, 0]);
    expect([...unpackedFlux(packedFlux([2 ** -67, -(2 ** -67), 0, 0]))]).toEqual([2 ** -67, -(2 ** -67), 0, 0]);
    expect([...unpackedFlux(packedFlux([-1, 0.5, -0.25, 3]))]).toEqual([-1, 0.5, -0.25, 3]);
    // With the largest lane at 1 a unit is 2^-20.
    const unit = 2 ** -20;
    const halves = [1, 0.5 * unit, 1.5 * unit, -2.5 * unit];
    expect([...unpackedFlux(packedFlux(halves))]).toEqual([1, 0, 2 * unit, -2 * unit]);
  });

  it('holds 12 words per cell for the 16 values that the tests read and write', () => {
    const rnd = random(8);
    const lanes = Float32Array.from({ length: 5 * 16 }, () => rnd() - 0.5);
    const words = packedCells(lanes);
    expect(words.length).toBe(5 * 12);
    expect(unpackedCells(words).slice(16, 20)).toEqual(unpackedFlux(packedFlux(lanes.slice(16, 20))));
    expect(packedCells(unpackedCells(words))).toEqual(words);
  });
});

describe('the blocks at work', () => {
  /** The blocks that work for one cell with a tube, as `x,y`. */
  const blocks = (w: number, h: number, boundary: FlowGrid['boundary'], x: number, y: number) => {
    const memory = new Float32Array(w * h * 4);
    memory[(y * w + x) * 4 + 2] = 1;
    const wide = Math.ceil(w / 8);
    const work = blocksAtWork({ width: w, height: h, boundary, env: new Uint8Array(w * h * 4) }, memory);
    return [...work].flatMap((on, i) => (on ? [`${String(i % wide)},${String(Math.floor(i / wide))}`] : []));
  };

  it('are the block of a tube and the ones beside its quarter', () => {
    expect(blocks(40, 40, 'box', 16, 16)).toEqual(['1,1', '2,1', '1,2', '2,2']);
    expect(blocks(40, 40, 'box', 20, 19)).toEqual(['2,1', '3,1', '2,2', '3,2']);
    expect(blocks(40, 40, 'box', 19, 20)).toEqual(['1,2', '2,2', '1,3', '2,3']);
    expect(blocks(40, 40, 'box', 0, 39)).toEqual(['0,4']);
    expect(blocks(40, 40, 'dish', 39, 4)).toEqual(['4,0', '4,1']);
  });

  it('are all 9 around it on the periodic grid, whose last block may not be full', () => {
    // 36 cells are 5 blocks, and the last one holds 4 columns: the cell 2 lies 2 + 4 cells from the block before it.
    expect(blocks(36, 40, 'wrap', 2, 20)).toEqual(['0,1', '1,1', '4,1', '0,2', '1,2', '4,2', '0,3', '1,3', '4,3']);
  });
});

describe('the solver in the CPU copy', () => {
  it('gives a tube without foods no flux, and a cell without an edge no pressure', () => {
    const [w, h] = [24, 16];
    const s: Settings = {
      ...{ ...defaultSettings(), model: 'extended', flow: true, collisions: false, trailGrowth: 0.01 },
      ...{ supplyReach: 200, strains: [defaultStrain(0)] },
    };
    const env = new Uint8Array(w * h * 4);
    env[(5 * w + 6) * 4] = 255;
    const memory = new Float32Array(w * h * 4);
    for (let x = 2; x < 12; x++) memory[(4 * w + x) * 4 + 2] = 0.2;
    const u = new Float32Array(packFlow(s, NO_SITES));
    const ports = new Int32Array(128).fill(-1);
    const flat = new Float32Array(w * h * 4).fill(7);
    const out = flowCarry(
      { width: w, height: h, boundary: 'box', env },
      u,
      memory,
      flat,
      new Float32Array(w * h * 16),
      ports,
    );
    // The first cell of the grid is the reference cell: every pressure loses its 7.
    expect(Math.max(...out.pressure.map(Math.abs), ...out.flux.map(Math.abs))).toBe(0);
    // A pressure in a wall, and one in a block at rest, go.
    const high = new Float32Array(w * h * 4);
    high.fill(5, (5 * w + 6) * 4, (5 * w + 7) * 4);
    high.fill(5, (15 * w + 23) * 4);
    const late = new Float32Array(w * h * 16);
    late.fill(1, (15 * w + 23) * 16);
    const gone = flowCarry({ width: w, height: h, boundary: 'box', env }, u, memory, high, late, ports);
    expect(Math.max(...gone.pressure.map(Math.abs), ...gone.flux.map(Math.abs))).toBe(0);
  });
});
