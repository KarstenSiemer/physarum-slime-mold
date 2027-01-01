import { describe, expect, it } from 'vitest';
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import { FLOW, packFlow, trailLevels } from './flow';
import { flowPorts, flowStart, flowUpdate, type FlowGrid } from './flow-reference';
import flowFrag from './gl/glsl/flow.frag?raw';
import { packParams } from './pack';
import flowWgsl from './shaders/flow.wgsl?raw';
import { flowSites, type FoodStroke } from './sites';
import {
  doorRules,
  lightShutsOn,
  smellOf,
  SUPPLY,
  supplyIn,
  supplyLoss,
  supplyOf,
  supplyOn,
  supplyRules,
} from './supply';

const settings = (patch: Partial<Settings> = {}): Settings => ({
  ...defaultSettings(),
  model: 'extended',
  flow: true,
  boundary: 'box',
  supplyReach: 60,
  strains: [defaultStrain(0)],
  ...patch,
});

describe('the rules of the light switches (ADR 0132)', () => {
  it('are off by default and in the Jones model', () => {
    expect(doorRules(defaultSettings())).toEqual([]);
    const on = settings({ lightShuts: true });
    expect(doorRules(on)).toEqual(['SHUT', 'SUPPLY']);
    expect([lightShutsOn({ ...on, model: 'jones' }), supplyOn({ ...on, model: 'jones' })]).toEqual([false, false]);
    // The supply needs the flow, and light as a door does not.
    expect(doorRules({ ...on, flow: false })).toEqual(['SHUT']);
    expect(doorRules({ ...on, lightShuts: false, supplyReach: 0 })).toEqual([]);
    expect([supplyRules(on), supplyRules({ ...on, supplyReach: 0 })]).toEqual([['SHUT', 'SUPPLY'], []]);
  });

  it('gives the passes the loss of a hop, and 0 without the rule', () => {
    const rt = { width: 64, height: 32, agents: 10, step: 0 };
    const loss = (s: Settings) => new Float32Array(packParams(s, rt))[24 * 4 + 2];
    expect(loss(settings({ supplyReach: 1800 }))).toBe(Math.fround(3 / 1800));
    expect([loss(settings({ supplyReach: 0 })), loss(settings({ flow: false }))]).toEqual([0, 0]);
    expect([supplyOf(-1), supplyOf(-1.25), supplyOf(-2), supplyOf(0), supplyOf(41)]).toEqual([0, 0.25, 1, 1, 1]);
  });

  it.each([
    ['flow.wgsl', flowWgsl],
    ['flow.frag', flowFrag],
  ])('has the same numbers in %s', (_name, source) => {
    const constant = (name: string) => Number(new RegExp(`\\b${name} = ([\\d.]+);`).exec(source)?.[1]);
    expect(['HOP', 'THIN_LOSS', 'NO_PLASM', 'THIN'].map(constant)).toEqual(Object.values(SUPPLY));
  });

  // With the joined rules the lane holds the smell of new food too (ADR 0143).
  it.each([2200, 6000])('leads home beside the strongest smell with a reach of %i', (supplyReach) => {
    const f = Math.fround;
    const loss = f(supplyLoss(settings({ supplyReach })));
    const lane = (supply: number, smell: number) => f(f(-1 - supply) - 2 * smell);
    for (const smell of [0, 1, 999, 1000]) {
      expect([supplyIn(lane(0, smell)), supplyIn(lane(1, smell)), smellOf(lane(0, smell))]).toEqual([0, 1, smell]);
      let [supply, hops] = [1, 0];
      while (supply > 0) {
        const next = supplyIn(lane(Math.max(0, f(supply - loss)), smell));
        // Each hop away from the food holds less, so the way back goes up.
        expect(next, `hop ${String(hops)} beside a smell of ${String(smell)}`).toBeLessThan(supply);
        expect(smellOf(lane(next, smell))).toBe(smell);
        [supply, hops] = [next, hops + 1];
      }
      // The steps of the lane beside the smell change the reach by a tenth at most.
      expect(Math.abs((hops * SUPPLY.hop) / supplyReach - 1), `smell ${String(smell)}`).toBeLessThan(0.1);
    }
    expect([smellOf(0), smellOf(41), supplyIn(0), supplyIn(41)]).toEqual([0, 0, 1, 1]);
  });

  it('packs the full level of a tube from its setting, and with the default the level of before', () => {
    const strain = defaultStrain(0);
    const [low, full] = trailLevels(strain, 'sense-first');
    expect(trailLevels(strain, 'sense-first', 1)).toEqual([low, full]);
    expect(trailLevels(strain, 'sense-first', 0.5)).toEqual([low, full / 2]);
    const scale = (flowFull: number) =>
      new Float32Array(packFlow(settings({ flowFull }), { list: [], cells: new Uint32Array() }))[14];
    expect(scale(0.5)).toBe(Math.fround(1 / (full / 2 - low)));
  });
});

describe('the supply from the foods, the CPU copy (ADR 0132)', () => {
  const [w, h] = [96, 9];
  const food: FoodStroke = [{ kind: 'food', from: [3.5, 4.5], to: [3.5, 4.5], radius: 1.5 }];
  const [low, full] = trailLevels(defaultStrain(0), 'sense-first');
  /** A channel of plasm from the food at the left. `edit` changes the bytes and the trail before each step. */
  function channel(reach: number, shut = false) {
    const s = settings({ supplyReach: reach });
    const sites = flowSites([food], w, h, 'box');
    const env = new Uint8Array(w * h * 4);
    for (const c of sites.cells) if (c < w * h) env[c * 4 + 1] = 255;
    const grid: FlowGrid = { width: w, height: h, boundary: 'box', env };
    const trail = Float32Array.from({ length: w * h * 4 }, (_, i) => (i % 4 ? 0 : full));
    let fields = flowStart(grid, FLOW.fresh);
    // Every cell holds a tube, as after a first growth, and no supply.
    for (let c = 0; c < w * h; c++) fields.memory.set([FLOW.fresh, 1, 0, -1], c * 4);
    const u = new Float32Array(packFlow(s, sites));
    const run = (steps: number) => {
      for (let k = 0; k < steps; k++) {
        const ports = flowPorts(grid, u, sites.cells, fields);
        fields = {
          ...fields,
          ports,
          memory: flowUpdate(grid, u, fields, trail, k, 1, ports, false, supplyLoss(s), shut),
        };
      }
    };
    const at = (x: number, y = 4) => supplyOf(fields.memory[(y * w + x) * 4 + 3] ?? 0);
    const level = (x: number, value: number, y?: number) => {
      for (let j = 0; j < h; j++) if (y === undefined || j === y) trail[(j * w + x) * 4] = value;
    };
    /** Closes a column of cells: a wall, or light of half brightness. */
    const wall = (x: number) => {
      for (let j = 0; j < h; j++) env[(j * w + x) * 4] = 255;
    };
    const light = (x: number, byte = 128) => {
      for (let j = 0; j < h; j++) env[(j * w + x) * 4 + 2] = byte;
    };
    return { run, at, level, wall, light, fields: () => fields };
  }

  it('goes 3 cells far in a step and falls by 3 / reach with each hop', () => {
    const c = channel(300);
    c.run(1);
    expect([c.at(3), c.at(10)]).toEqual([1, 0]);
    c.run(5);
    // Cell 4 is food too, so cell 19 lies 5 hops from it.
    expect(c.at(19)).toBeCloseTo(1 - 5 / 100, 5);
    expect(c.at(22)).toBe(0);
    c.run(40);
    expect(c.at(94)).toBeCloseTo(1 - 30 / 100, 5);
  });

  it('ends at the reach', () => {
    const c = channel(60);
    c.run(60);
    expect(c.at(58)).toBeGreaterThan(0);
    expect(c.at(70)).toBe(0);
  });

  it('runs out behind a cut after a third of the reach, and not before', () => {
    const c = channel(150);
    c.run(60);
    const before = c.at(60);
    expect(before).toBeGreaterThan(0.5);
    for (let x = 30; x < 33; x++) c.level(x, 0);
    c.run(20);
    expect(c.at(60)).toBeGreaterThan(0);
    c.run(30);
    expect(c.at(60)).toBe(0);
    // The way comes back: the supply too, 3 cells in a step.
    for (let x = 30; x < 33; x++) c.level(x, full);
    c.run(22);
    expect(c.at(60)).toBeGreaterThan(0.5);
  });

  it('passes thin trail only over a hop or two', () => {
    const thin = channel(300);
    for (let x = 30; x < 45; x++) thin.level(x, 0.39 * full);
    thin.run(60);
    expect(thin.at(35)).toBeGreaterThan(0);
    expect([thin.at(44), thin.at(60)]).toEqual([0, 0]);
    // From 0.4 of the full level on it is thick.
    const thick = channel(300);
    for (let x = 30; x < 45; x++) thick.level(x, 0.41 * full);
    thick.run(60);
    expect(thick.at(60)).toBeGreaterThan(0.7);
    // Below 0.45 of the low level lies no plasm.
    const bare = channel(300);
    bare.level(20, 0.44 * low);
    bare.level(21, 0.46 * low);
    bare.run(1);
    bare.run(20);
    expect(bare.at(20)).toBe(0);
    expect(bare.at(21)).toBeGreaterThan(0);
  });

  it('passes no wall, also none of one cell between two hops', () => {
    for (const x of [30, 31, 32]) {
      const c = channel(300);
      c.wall(x);
      c.run(60);
      expect([c.at(x - 1) > 0, c.at(x), c.at(x + 1), c.at(60)], `wall ${String(x)}`).toEqual([true, 0, 0, 0]);
      // A closed cell holds the value of no supply, not that of a cell without a value.
      expect(c.fields().memory[(4 * w + x) * 4 + 3]).toBe(-1);
    }
  });

  it('passes no lit cell while light shuts the way, also no line of one cell', () => {
    for (const [shut, byte, passes] of [
      [true, 128, false],
      [true, 127, true],
      [false, 255, true],
    ] as const) {
      const c = channel(300, shut);
      c.light(31, byte);
      c.run(60);
      expect([c.at(30) > 0, c.at(31) > 0, c.at(32) > 0, c.at(60) > 0]).toEqual([true, passes, passes, passes]);
    }
  });

  it('is full everywhere while the strain covers no food', () => {
    const c = channel(60);
    c.run(60);
    expect(c.at(80)).toBe(0);
    // No tube on the food any more.
    for (let x = 0; x < 8; x++) c.level(x, 0);
    c.run(200);
    expect([c.at(80), c.at(20)]).toEqual([1, 1]);
    expect(c.at(5)).toBe(0);
  });
});
