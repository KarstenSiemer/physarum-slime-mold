import { describe, expect, it } from 'vitest';
import { constrain, defaultSettings, defaultStrain, type Settings } from '../model/params';
import { PRESETS } from '../model/presets';
import { agentRules } from './agent-rules';
import { FLOW, packFlow, STEPS_PER_MINUTE } from './flow';
import toolsGlsl from './gl/glsl/tools.glsl?raw';
import { JOINED, joinedOn } from './joined';
import { closedTo, starves, type JoinedGround } from './joined-reference';
import { packParams } from './pack';
import { territoryOn } from './territory';
import agentsWgsl from './shaders/agents.wgsl?raw';
import flowWgsl from './shaders/flow.wgsl?raw';

const on: Settings = {
  ...defaultSettings(),
  model: 'extended',
  flow: true,
  collisions: false,
  supplyReach: 2200,
  trailGrowth: 0.01,
  strains: [defaultStrain(0)],
};
const rt = { width: 64, height: 32, agents: 10, step: 0 };

describe('the joined rules (ADR 0133)', () => {
  it('are off by default, and need the flow, the supply, shared cells and the extended model', () => {
    expect(agentRules(defaultSettings())).toEqual([]);
    expect(agentRules(on)).toEqual(['SUPPLY', 'TRAIL', 'BACK']);
    for (const off of [
      { trailGrowth: 0 },
      { flow: false },
      { collisions: true },
      { model: 'jones' },
      { supplyReach: 0 },
    ] as Partial<Settings>[])
      expect(joinedOn({ ...on, ...off }), JSON.stringify(off)).toBe(false);
    // All of them run or none (ADR 0143).
    expect(joinedOn({ ...on, supplyReach: 1 })).toBe(true);
    expect(agentRules({ ...on, supplyReach: 0 })).toEqual([]);
    expect(agentRules({ ...on, lightShuts: true, slimeRepels: 0.08 })).toEqual([
      'SHUT',
      'SUPPLY',
      'TRAIL',
      'BACK',
      'REPEL',
    ]);
  });

  // ADR 0143: the memory of the joined flow has no room for the territory and the sinks, so the two never run together.
  it('never run with the rules of the growth front, whatever the switches say', () => {
    const switches: { [K in keyof Settings]?: Settings[K][] } = {
      model: ['extended', 'jones'],
      collisions: [false, true],
      growth: [false, true],
      flow: [false, true],
      territory: [false, true],
      coveredFood: [false, true],
      lightShuts: [false, true],
      trailGrowth: [0, 0.01],
      supplyReach: [0, 2200],
      strains: [[defaultStrain(0)], [defaultStrain(0), defaultStrain(1)]],
    };
    let all: Settings[] = [on];
    for (const [key, values] of Object.entries(switches))
      all = all.flatMap((s) => values.map((v) => ({ ...s, [key]: v })));
    expect(all.length).toBe(1024);
    const count = { joined: 0, territory: 0 };
    for (const raw of all)
      for (const s of [raw, constrain(raw)]) {
        const [joined, territory] = [joinedOn(s), territoryOn(s)];
        expect(joined && territory).toBe(false);
        count.joined += Number(joined);
        count.territory += Number(territory);
      }
    expect(Math.min(count.joined, count.territory)).toBeGreaterThan(0);
  });

  it('give the passes their chance and the slower starvation, and nothing while they are off', () => {
    const chance = (s: Settings) => new Float32Array(packParams(s, rt))[24 * 4 + 3];
    const death = (s: Settings) => new Float32Array(packFlow(s, { list: [], cells: new Uint32Array() }))[16];
    expect([chance(on), death(on)]).toEqual([Math.fround(0.01), Math.fround(JOINED.death)]);
    for (const off of [{ trailGrowth: 0 }, { collisions: true }] as Partial<Settings>[])
      expect([chance({ ...on, ...off }), death({ ...on, ...off })]).toEqual([0, Math.fround(FLOW.death)]);
    expect(JOINED.death).toBe(FLOW.death / 2);
  });

  it('let the flow memory follow the flux slowly, so that an unused tube closes after 4.2 h (ADR 0143)', () => {
    const rate = (s: Settings) => new Float32Array(packFlow(s, { list: [], cells: new Uint32Array() }))[2];
    expect(rate(on)).toBe(Math.fround(JOINED.rate));
    for (const off of [{ trailGrowth: 0 }, { collisions: true }, { model: 'jones' }] as Partial<Settings>[])
      expect(rate({ ...on, ...off }), JSON.stringify(off)).toBe(Math.fround(FLOW.rate));
    // From the memory of fresh ground to the level at which a tube closes, without a flux. It is the level of starved ground.
    expect(JOINED.closed).toBe(FLOW.half);
    const steps = Math.log(FLOW.fresh / JOINED.closed) / JOINED.rate;
    expect(steps).toBeCloseTo(7489, 0);
    expect(steps / STEPS_PER_MINUTE / 60).toBeCloseTo(4.2, 1);
  });

  it.each([
    ['agents.wgsl', agentsWgsl],
    ['tools.glsl', toolsGlsl],
  ])('have the same numbers in %s', (_name, source) => {
    const constant = (name: string) => Number(new RegExp(`\\b${name} = ([\\d.]+)u?;`).exec(source)?.[1]);
    expect(['TRAIL_LEAST', 'TRAIL_MOST', 'ALIVE_FROM', 'AHEAD', 'WAYS', 'CLOSED_BELOW'].map(constant)).toEqual([
      JOINED.least,
      JOINED.most,
      JOINED.alive,
      JOINED.ahead,
      JOINED.ways,
      JOINED.closed,
    ]);
  });

  it('have the same numbers in the solver of flow.wgsl (ADR 0143)', () => {
    const constant = (name: string) => Number(new RegExp(`\\bconst ${name} = ([\\d.]+);`).exec(flowWgsl)?.[1]);
    expect([constant('CARRY'), constant('RELAX')]).toEqual([JOINED.carry, JOINED.relax]);
  });

  it('are in no scene of before them', () => {
    for (const p of PRESETS) {
      const s = p.settings();
      if (s.trailGrowth > 0 || s.slimeRepels > 0) continue;
      expect(
        agentRules(s).filter((r) => r !== 'SHUT' && r !== 'SUPPLY'),
        p.id,
      ).toEqual([]);
    }
    expect(PRESETS.filter((p) => p.settings().trailGrowth === 0).length).toBeGreaterThan(50);
  });

  it('starve plasm in the CPU copy with the full chance only without supply or flow', () => {
    const s = { ...on, strains: [defaultStrain(0), defaultStrain(1)] };
    const [W, CELLS] = [64, 64 * 48];
    const grid = { width: W, height: 48, boundary: 'wrap' as const, env: new Uint8Array(CELLS * 4) };
    const deaths = (d: number, supply: number) => {
      const memory = [0, 1].map(() => {
        const m = new Float32Array(CELLS * 4);
        for (let c = 0; c < CELLS; c++) m.set([d, 1, 1, supply], c * 4);
        return m;
      });
      const g: JoinedGround = { grid, settings: s, step: 3, memory, trail: new Float32Array(CELLS * 4) };
      let n = 0;
      for (let id = 0; id < 20000; id++) if (starves(g, { x: 5.5, y: 5.5, heading: 0, bits: 4 }, id)) n++;
      return n / 20000;
    };
    expect(deaths(0.9, -1)).toBeCloseTo(JOINED.death, 2);
    expect(deaths(0.9, -1.5)).toBeLessThan(0.0005);
    expect(deaths(0, -1.5)).toBeCloseTo(JOINED.death, 2);
  });

  it('close a tube in the CPU copy only for plasm that comes from ground with flow', () => {
    const s = { ...on, strains: [defaultStrain(0), defaultStrain(1)] };
    const [W, H] = [8, 8];
    const grid = { width: W, height: H, boundary: 'box' as const, env: new Uint8Array(W * H * 4) };
    // The agent of strain B stands in column 3 and looks at column 4.
    const closes = (here: [number, number], there: [number, number], other: [number, number] = [0.5, 1]) => {
      const memory = [other, undefined].map((fixed) =>
        Float32Array.from({ length: W * H * 4 }, (_, i) => {
          const [d, body] = fixed ?? ((i >> 2) % W < 4 ? here : there);
          return [d, body, 1, -1.5][i % 4] ?? 0;
        }),
      );
      const g: JoinedGround = { grid, settings: s, step: 0, memory, trail: new Float32Array(W * H * 4) };
      return closedTo(g, { x: 3.5, y: 3.5, heading: 0, bits: 5 }, 4.5, 3.5);
    };
    expect(closes([0.2, 1], [0.0099, 1])).toBe(true);
    expect(closes([0.0101, 0], [0, 0.06])).toBe(true);
    expect(closes([0.2, 1], [0.0101, 1])).toBe(false);
    expect(closes([0.2, 1], [0, 0.04])).toBe(false);
    expect(closes([0.0099, 1], [0, 1])).toBe(false);
    expect(closes([0.2, 1], [0.2, 0], [0, 1])).toBe(false);
  });
});
