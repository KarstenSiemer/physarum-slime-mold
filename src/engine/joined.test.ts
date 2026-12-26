import { describe, expect, it } from 'vitest';
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import { PRESETS } from '../model/presets';
import { agentRules } from './agent-rules';
import { FLOW, packFlow } from './flow';
import toolsGlsl from './gl/glsl/tools.glsl?raw';
import { JOINED, joinedOn } from './joined';
import { starves, type JoinedGround } from './joined-reference';
import { packParams } from './pack';
import agentsWgsl from './shaders/agents.wgsl?raw';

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
  it('are off by default, and need the flow, shared cells and the extended model', () => {
    expect(agentRules(defaultSettings())).toEqual([]);
    expect(agentRules(on)).toEqual(['SUPPLY', 'TRAIL', 'BACK']);
    for (const off of [
      { trailGrowth: 0 },
      { flow: false },
      { collisions: true },
      { model: 'jones' },
    ] as Partial<Settings>[])
      expect(joinedOn({ ...on, ...off }), JSON.stringify(off)).toBe(false);
    // The way back follows the supply.
    expect(agentRules({ ...on, supplyReach: 0 })).toEqual(['TRAIL']);
    expect(agentRules({ ...on, lightShuts: true, slimeRepels: 0.08 })).toEqual([
      'SHUT',
      'SUPPLY',
      'TRAIL',
      'BACK',
      'REPEL',
    ]);
  });

  it('give the passes their chance and the slower starvation, and nothing while they are off', () => {
    const chance = (s: Settings) => new Float32Array(packParams(s, rt))[24 * 4 + 3];
    const death = (s: Settings) => new Float32Array(packFlow(s, { list: [], cells: new Uint32Array() }))[16];
    expect([chance(on), death(on)]).toEqual([Math.fround(0.01), Math.fround(JOINED.death)]);
    for (const off of [{ trailGrowth: 0 }, { collisions: true }] as Partial<Settings>[])
      expect([chance({ ...on, ...off }), death({ ...on, ...off })]).toEqual([0, Math.fround(FLOW.death)]);
    expect(JOINED.death).toBe(FLOW.death / 2);
  });

  it.each([
    ['agents.wgsl', agentsWgsl],
    ['tools.glsl', toolsGlsl],
  ])('have the same numbers in %s', (_name, source) => {
    const constant = (name: string) => Number(new RegExp(`\\b${name} = ([\\d.]+)u?;`).exec(source)?.[1]);
    expect(['TRAIL_LEAST', 'TRAIL_MOST', 'ALIVE_FROM', 'AHEAD', 'WAYS'].map(constant)).toEqual([
      JOINED.least,
      JOINED.most,
      JOINED.alive,
      JOINED.ahead,
      JOINED.ways,
    ]);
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
    // Rest: full supply off a food means that no food is covered.
    expect(deaths(0, -2)).toBe(0);
  });
});
