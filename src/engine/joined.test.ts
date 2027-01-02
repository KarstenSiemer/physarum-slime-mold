import { describe, expect, it } from 'vitest';
import { constrain, defaultSettings, defaultStrain, type Settings } from '../model/params';
import { PRESETS } from '../model/presets';
import { agentRules } from './agent-rules';
import { FLOW, FLOW_HOLD, flowRoles, packFlow, settledLanes, STEPS_PER_MINUTE } from './flow';
import flowFrag from './gl/glsl/flow.frag?raw';
import toolsGlsl from './gl/glsl/tools.glsl?raw';
import { bodyOf, coversFood, JOINED, joinedOn, wallAge } from './joined';
import { closedTo, laysTrail, starves, stopped, wallAt, type JoinedGround } from './joined-reference';
import { packParams } from './pack';
import { shearOf, wallOf } from './flow-reference';
import { SUPPLY } from './supply';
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

  it('give covered food a thousandth of its scent, whatever its setting says, and leave the setting to the others (ADR 0153)', () => {
    const factor = (s: Settings) => new Float32Array(packParams(s, rt))[20 * 4 + 1];
    for (const set of [{}, { coveredFood: true, coveredFoodFactor: 0.5 }])
      expect([factor({ ...on, ...set }), coversFood({ ...on, ...set })]).toEqual([Math.fround(0.001), true]);
    for (const off of [{ trailGrowth: 0 }, { collisions: true }, { model: 'jones' }] as Partial<Settings>[]) {
      expect([factor({ ...on, ...off }), coversFood({ ...on, ...off })]).toEqual([1, false]);
      const set = { ...on, ...off, coveredFood: true, coveredFoodFactor: 0.5 };
      expect([factor(set), coversFood(set)]).toEqual([0.5, true]);
    }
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
    const names = [
      'TRAIL_LEAST',
      'TRAIL_MOST',
      'ALIVE_FROM',
      'AHEAD',
      'WAYS',
      'CLOSED_BELOW',
      'WALL_TICKS',
      'WALL_ADD',
      'HOLD_FROM',
      'HOLD_SHARE',
      'LEAVE',
      'HOP_CELLS',
      'SMELL',
      'ARM_TRAIL',
      'ARM_SHARE',
    ];
    expect(names.map(constant)).toEqual([
      JOINED.least,
      JOINED.most,
      JOINED.alive,
      JOINED.ahead,
      JOINED.ways,
      JOINED.closed,
      JOINED.wallTicks,
      JOINED.wallAdd,
      JOINED.holdFrom,
      JOINED.holdShare,
      JOINED.leave,
      SUPPLY.hop,
      JOINED.smell,
      JOINED.armTrail,
      JOINED.armShare,
    ]);
  });

  it.each([
    ['flow.wgsl', flowWgsl],
    ['flow.frag', flowFrag],
  ])('have the same numbers in the wall of a tube of %s (ADR 0143)', (_name, source) => {
    const constant = (name: string) => Number(new RegExp(`\\b${name} = ([\\d.]+)u?;`).exec(source)?.[1]);
    const names = ['SHEAR', 'SHEAR_MOST', 'THICK_TRAIL', 'THICK_LEAST', 'THICK_LAG', 'WALL_TICKS', 'WALL_EVERY'];
    const { shear, shearMost, thickTrail, thickLeast, thickLag, wallTicks, wallEvery } = JOINED;
    expect(names.map(constant)).toEqual([shear, shearMost, thickTrail, thickLeast, thickLag, wallTicks, wallEvery]);
    const smell = ['SMELL', 'SMELL_LOSS', 'SMELL_GROW', 'FRONT_TAKES', 'CLOSED_BELOW'];
    const { smellLoss, smellGrow, frontTakes, closed } = JOINED;
    expect(smell.map(constant)).toEqual([JOINED.smell, smellLoss, smellGrow, frontTakes, closed]);
    // The reach that the texts name: 300 cells.
    expect((JOINED.smell / smellLoss) * SUPPLY.hop).toBe(300);
  });

  it('let a tube come to rest where its flow memory goes with the flux to the power 4/3, up to 10 (ADR 0143)', () => {
    const rest = (q: number) => {
      let d: number = FLOW.fresh;
      for (let i = 0; i < 60_000; i++) d += JOINED.rate * (shearOf([q, -q, q, q], Math.max(d, FLOW.floor), i) - d);
      return d;
    };
    for (const q of [0.5, 2, 6]) expect(rest(q)).toBeCloseTo((q / JOINED.shear) ** (4 / 3), 4);
    expect(rest(24)).toBeCloseTo(JOINED.shearMost, 3);
    // The mean over the two lanes that it reads: one without flux counts.
    const [one = 0] = [0, 1, 2, 3].filter((k) => settledLanes(1)[k]);
    expect(shearOf([0, 0, 0, 0].with(one, 4), 1, 1)).toBe(2);
  });

  it('let the wall read a lane only when its roles are 150 steps old (ADR 0152)', () => {
    const covered = [true, true, true, true, true, true];
    const digit = (codes: number[], k: number) => codes.map((c) => Math.floor(c / 3 ** k) % 3).join('');
    const changed = [0, 0, 0, 0];
    let before = flowRoles(covered, 0, 7);
    for (let step = 1; step < 5 * FLOW_HOLD; step++) {
      // `update` of this step reads the flux that the roles of the step before made, and then it draws new roles.
      const settled = settledLanes(step);
      expect(settled.filter(Boolean).length, `lanes at step ${String(step)}`).toBe(2);
      for (let k = 0; k < 4; k++)
        if (settled[k] && step > FLOW_HOLD) expect(step - (changed[k] ?? 0)).toBeGreaterThan(FLOW_HOLD / 2);
      const now = flowRoles(covered, step, 7);
      for (let k = 0; k < 4; k++) if (digit(now, k) !== digit(before, k)) changed[k] = step;
      before = now;
    }
    // Every lane counts for half of the time, and it counts up to the last step of its roles.
    const turns = Array.from({ length: FLOW_HOLD }, (_, step) => settledLanes(step));
    for (let k = 0; k < 4; k++) expect(turns.filter((t) => t[k]).length).toBe(FLOW_HOLD / 2);
    expect(settledLanes(FLOW_HOLD)[0]).toBe(true);
    expect(settledLanes(FLOW_HOLD + 1)[0]).toBe(false);
  });

  it('make the wall of a tube old after 1,500 steps, and its thickness follow its plasm slowly (ADR 0143)', () => {
    const u = new Float32Array(packFlow(on, { list: [], cells: new Uint32Array() }));
    /** The cell after `steps` steps with this trail, whose tube stays full. */
    const after = (cell: number[], trail: number, steps: number, presence = 1) => {
      let now: [number, number, number] = [cell[0] ?? 0, cell[1] ?? 0, cell[2] ?? 0];
      for (let step = 0; step < steps; step++) now = wallOf(u, now, now[0], presence, trail, step, false);
      return { d: now[0], y: now[1], thick: now[2] / (bodyOf(now[1]) * (JOINED.base + now[0])) };
    };
    const thin = (h: number) => [0.2, 1, JOINED.base * h + 0.2 * h];
    expect([0, 750, 1497, 1500].map((n) => wallAge(after(thin(1), 30, n).y))).toEqual([
      0,
      0.5,
      expect.closeTo(0.998, 5),
      1,
    ]);
    expect(after(thin(1), 30, 6000).y).toBe(1 + 2 * JOINED.wallTicks);
    // From 1 to (15 / 30)² by 0.2 % per step, and never below 2 %.
    expect(after(thin(1), 15, 500).thick).toBeCloseTo(0.25 + 0.75 * (1 - JOINED.thickLag) ** 500, 4);
    expect(after(thin(1), 0, 6000).thick).toBeCloseTo(JOINED.thickLeast, 4);
    // A new tube has the thickness of its trail at once.
    expect(after([0.2, 0.049, 0], 15, 1).thick).toBeCloseTo(0.25, 6);
    // A tube that goes leaves the mark with any flow memory, and its wall is gone.
    expect(after([5, 0.0505 + 2 * JOINED.wallTicks, 0.1], 0, 1, 0)).toMatchObject({
      d: u[12],
      y: expect.closeTo(0.0495, 3) as number,
    });
  });

  it('have the same numbers in the solver of flow.wgsl (ADR 0143)', () => {
    const constant = (name: string) => Number(new RegExp(`\\bconst ${name} = ([\\d.]+);`).exec(flowWgsl)?.[1]);
    const held = [constant('CARRY'), constant('DAMP'), constant('RELAX')];
    expect(held).toEqual([JOINED.carry, JOINED.damp, JOINED.relax]);
    // A pass makes two iterations, and after an even number of passes the first copy holds the state.
    expect(JOINED.iterations % 4).toBe(0);
  });

  // A scene that moved to them (ADR 0147) keeps its settings of before as a version, and that version has none of them.
  it('are in no scene of before them, nor in the version of before of a scene that moved to them', () => {
    const off = PRESETS.flatMap((p) => [
      { id: p.id, s: p.settings() },
      ...Object.entries(p.earlier ?? {}).map(([model, s]) => ({ id: `${p.id}, ${model}`, s: s() })),
    ]).filter(({ s }) => s.trailGrowth === 0);
    for (const { id, s } of off) {
      if (s.slimeRepels > 0) continue;
      expect(
        agentRules(s).filter((r) => r !== 'SHUT' && r !== 'SUPPLY'),
        id,
      ).toEqual([]);
    }
    expect(new Set(off.map(({ id }) => id.split(',')[0])).size).toBeGreaterThan(50);
    // Every other scene is of Slime mold, and has the rules.
    const moved = PRESETS.filter((p) => p.settings().trailGrowth > 0);
    expect(moved).toHaveLength(25);
    for (const p of moved)
      expect(agentRules(p.settings()), p.id).toEqual(expect.arrayContaining(['SUPPLY', 'TRAIL', 'BACK']));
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

  it('let plasm into a starved tube, lay its trail there and let it out of a thick one with their chances (ADR 0143)', () => {
    const [W, H] = [8, 8];
    const grid = { width: W, height: H, boundary: 'box' as const, env: new Uint8Array(W * H * 4) };
    // An agent in column 3 looks at column 4. Each side: D, the thickness, and the lane of the body.
    const shares = (here: [number, number, number], there: [number, number, number]) => {
      const memory = Float32Array.from({ length: W * H * 4 }, (_, i) => {
        const [d, h, y] = (i >> 2) % W < 4 ? here : there;
        return [d, y, bodyOf(y) * (JOINED.base + d) * h, -1.5][i % 4] ?? 0;
      });
      const g: JoinedGround = { grid, settings: on, step: 5, memory: [memory], trail: new Float32Array(W * H * 4) };
      const a = { x: 3.5, y: 3.5, heading: 0, bits: 4 };
      const ids = Array.from({ length: 20000 }, (_, id) => id);
      const share = (of: (id: number) => boolean) => ids.filter(of).length / ids.length;
      return [
        share((id) => !stopped(g, a, id, 4.5, 3.5)),
        share((id) => laysTrail(g, a, id, 4.5, 3.5)),
        wallAt(g, a, 4.5, 3.5),
      ];
    };
    const near = (v: number) => expect.closeTo(v, 1.7) as number;
    for (const d of [0.0025, 0.005, 0.0075])
      expect(shares([0.2, 1, 1], [d, 1, 1])).toEqual([near(100 * d), near(100 * d), false]);
    expect(shares([0.2, 1, 1], [0, 1, 1])).toEqual([0, 0, false]);
    expect(shares([0.005, 1, 1], [0.005, 1, 1])).toEqual([1, near(0.5), false]);
    // The wall holds from a thickness of 0.1 on, against a tube less than a quarter as thick, whatever its age.
    for (const y of [1, 0.06, 1000.5]) {
      expect(shares([0.2, 1, y], [0.2, 0.24, 1])).toEqual([near(JOINED.leave), 1, true]);
      expect(shares([0.2, 1, y], [0.2, 0.26, 1])).toEqual([1, 1, false]);
      expect(shares([0.2, 0.09, y], [0.2, 0.02, 1])).toEqual([1, 1, false]);
    }
    expect(shares([0.2, 1, 1], [0.2, 0.02, 0])).toEqual([1, 1, false]);
    // A tube on food conducts 4 times its body: it holds no more than a tube of full thickness.
    const food = FLOW.food / (JOINED.base + 0.2);
    expect(shares([0.2, food, 1], [0.2, 0.26, 1])).toEqual([1, 1, false]);
    expect(shares([0.2, food, 1], [0.2, 0.24, 1])).toEqual([near(JOINED.leave), 1, true]);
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
