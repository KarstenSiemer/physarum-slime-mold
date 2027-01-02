import { describe, expect, it } from 'vitest';
import {
  attractionSpec,
  capacityOf,
  constrain,
  CROWN_LEVERS,
  crowdOn,
  crownLevers,
  decayForReach,
  defaultSettings,
  defaultStrain,
  fieldText,
  globalSpec,
  JONES_DENSITY,
  jonesFits,
  MAX_STRAINS,
  MEAN_WINDOW,
  meanWindowOf,
  runsAsJones,
  sanitize,
  scentReach,
  scentReachSpec,
  SHARED_CELL_KEYS,
  offJoined,
  ruleSet,
  sharesCells,
  snap,
  STEP_ORDERS,
  strainLike,
  strainSpec,
  thickAdds,
  thickOn,
  toJoined,
  toJones,
  withoutRule,
  withRule,
  type Settings,
  type Spec,
  type Strain,
} from './params';
import { SINK_WINDOW, SINKS } from '../engine/sinks';
import { beforeMove } from './before';
import { presetById, PRESETS, type Preset } from './presets';

/** Every scene of today, and every scene that moved to Slime mold as it was before (ADR 0147). */
const SCENES = PRESETS.flatMap((p) => (p.earlier ? [p, beforeMove(p.id)] : [p]));

const inRange = (v: number, s: Spec) => v >= s.min && v <= s.max;

describe('defaults', () => {
  it('are inside every spec range', () => {
    const d = defaultSettings();
    // Capacity 0 stands for as many as Agents per cell (capacityOf()), which is inside its range.
    expect(d.capacity).toBe(0);
    expect(inRange(capacityOf(d), globalSpec.capacity)).toBe(true);
    for (const [k, s] of Object.entries(globalSpec))
      if (k !== 'capacity') expect(inRange(d[k as keyof typeof globalSpec], s), k).toBe(true);
    for (const st of d.strains) {
      for (const [k, s] of Object.entries(strainSpec))
        expect(inRange(st[k as keyof typeof strainSpec], s), k).toBe(true);
      for (const a of st.attraction) expect(inRange(a, attractionSpec)).toBe(true);
    }
  });

  it('survive sanitize unchanged', () => {
    expect(sanitize(defaultSettings())).toEqual(defaultSettings());
  });
});

describe('sanitize (untrusted input)', () => {
  it('falls back to defaults for garbage', () => {
    for (const junk of [null, undefined, 42, 'x', [], [1, 2], { strains: 'no' }, { strains: [null, 7] }]) {
      const s = sanitize(junk);
      expect(s.strains.length).toBeGreaterThanOrEqual(1);
      expect(Number.isFinite(s.density)).toBe(true);
    }
  });

  it('clamps numbers and rejects non-finite values', () => {
    const s = sanitize({
      density: 1e12,
      speed: -5,
      shrink: Number.NaN,
      diffusion: 2.6,
      strains: [{ sensorAngle: Infinity, decay: -1, sensorOffset: 1e9 }],
    });
    expect(s.density).toBe(globalSpec.density.max);
    expect(s.speed).toBe(globalSpec.speed.min);
    expect(s.shrink).toBe(defaultSettings().shrink);
    expect(s.diffusion).toBe(3);
    expect(s.strains[0]?.sensorAngle).toBe(22.5);
    expect(s.strains[0]?.decay).toBe(strainSpec.decay.min);
    expect(s.strains[0]?.sensorOffset).toBe(strainSpec.sensorOffset.max);
  });

  it('accepts only known enum values, colors and resolutions', () => {
    const s = sanitize({
      layout: 'evil',
      boundary: 'dish',
      style: 'paper',
      resolution: 999,
      strains: [{ color: 'red' }, { color: '#ABCDEF' }],
    });
    expect(s.layout).toBe('mixed');
    expect(s.boundary).toBe('dish');
    expect(s.style).toBe('paper');
    expect(s.resolution).toBe(1536);
    expect(s.strains[0]?.color).toBe('#f2c14e');
    expect(s.strains[1]?.color).toBe('#abcdef');
  });

  // ADR 0026: a lattice is two whole numbers of cells from 16 to 4096, the sides gridSize() gives; anything else is a
  // grid shaped like the screen. A link made before lattices holds none and opens on such a grid, as it was made.
  it('accepts a lattice of two whole sides from 16 to 4096, else none', () => {
    expect(sanitize({ lattice: [200, 300] }).lattice).toEqual([200, 300]);
    expect(sanitize({ lattice: [16, 4096] }).lattice).toEqual([16, 4096]);
    expect(sanitize({}).lattice).toBeNull();
    for (const bad of [
      null,
      200,
      '200x200',
      [200],
      [200, 200, 1],
      [15, 200],
      [200, 4097],
      [200.5, 200],
      ['200', '200'],
      [NaN, 200],
      [Infinity, 200],
      [[200], 200],
      { 0: 200, 1: 200, length: 2 },
    ])
      expect(sanitize({ lattice: bad }).lattice, JSON.stringify(bad)).toBeNull();
    // A new array: the input cannot change the settings later.
    const raw = [300, 300];
    const s = sanitize({ lattice: raw });
    raw[0] = 16;
    expect(s.lattice).toEqual([300, 300]);
  });

  it('limits strains and matrix rows to MAX_STRAINS', () => {
    const s = sanitize({ strains: Array.from({ length: 9 }, () => ({ attraction: Array(9).fill(5) })) });
    expect(s.strains).toHaveLength(MAX_STRAINS);
    for (const st of s.strains) expect(st.attraction).toEqual(Array(MAX_STRAINS).fill(attractionSpec.max));
  });

  // The scent view is a setting of the look (ADR 0009, amendment 2026-11-11): only `true` turns it on.
  it('takes the scent view only as true', () => {
    expect(defaultSettings().showScent).toBe(false);
    expect(sanitize({ showScent: true }).showScent).toBe(true);
    for (const v of [1, 'true', {}, null, undefined]) expect(sanitize({ showScent: v }).showScent).toBe(false);
  });

  // The colour of the gel is a setting of the look (ADR 0009, amendment 2026-11-14). A link from before it holds
  // none: the gel is mild, as it was then.
  it('takes the colour of the gel, and the mild one for any other value', () => {
    expect(defaultSettings().gelColor).toBe('mild');
    expect(sanitize({}).gelColor).toBe('mild');
    expect(sanitize({ gelColor: 'strong' }).gelColor).toBe('strong');
    for (const v of ['Strong', 'none', 1, true, {}, null]) expect(sanitize({ gelColor: v }).gelColor).toBe('mild');
  });

  // The picture of the tubes is a setting of the look (ADR 0034). It is on for a new scene and for a link from before
  // it: only `false` turns it off.
  it('keeps the picture of the tubes on unless a link says false', () => {
    expect(defaultSettings().showTubes).toBe(true);
    expect(sanitize({}).showTubes).toBe(true);
    expect(sanitize({ showTubes: false }).showTubes).toBe(false);
    for (const v of [true, 0, 'false', {}, null, undefined]) expect(sanitize({ showTubes: v }).showTubes).toBe(true);
  });

  // So is the film of the slime (ADR 0055, decision 8): on for a new scene and for a link from before it, in both
  // models. The switch changes no other setting.
  it('keeps the film of the slime on unless a link says false', () => {
    expect(defaultSettings().showSlime).toBe(true);
    expect(sanitize({}).showSlime).toBe(true);
    expect(sanitize({ showSlime: false }).showSlime).toBe(false);
    for (const v of [true, 0, 'false', {}, null, undefined]) expect(sanitize({ showSlime: v }).showSlime).toBe(true);
    for (const model of ['jones', 'extended'] as const) {
      const on = sanitize({ model, collisions: true, slimeLife: 24 });
      expect(sanitize({ model, collisions: true, slimeLife: 24, showSlime: false })).toEqual({
        ...on,
        showSlime: false,
      });
      expect(constrain({ ...on, showSlime: false })).toEqual({ ...constrain(on), showSlime: false });
    }
  });

  it('takes the model, covered food and trail saturation', () => {
    const s = sanitize({ model: 'extended', coveredFood: true, trailSaturation: 40 });
    expect([s.model, s.coveredFood, s.trailSaturation]).toEqual(['extended', true, 40]);
    const bad = sanitize({ model: 'Extended', coveredFood: 'yes', trailSaturation: -3 });
    expect([bad.model, bad.coveredFood, bad.trailSaturation]).toEqual(['extended', false, 0]);
    expect(sanitize({ model: 'extended', trailSaturation: 1e9 }).trailSaturation).toBe(globalSpec.trailSaturation.max);
  });

  // K has steps of 1. A K of 1e-300 passed the clamp, picked the saturating passes and packed as 0 in f32, so
  // t / (1 + t / 0) gave NaN in every lane with t = 0 and no agent turned, while the panel showed K = 0.
  it('rounds trail saturation to its whole steps', () => {
    for (const [k, want] of [
      [1e-300, 0],
      [0.4, 0],
      [0.6, 1],
      [29.5, 30],
    ] as const)
      expect(sanitize({ model: 'extended', trailSaturation: k }).trailSaturation, `${k}`).toBe(want);
  });

  it('caps density at one agent per cell in collision mode', () => {
    expect(sanitize({ collisions: true, density: 4 }).density).toBe(1);
  });

  it('ignores prototype keys', () => {
    const s: Settings = sanitize(JSON.parse('{"__proto__": {"polluted": true}, "constructor": {"x": 1}}'));
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(s)).not.toContain('constructor');
  });

  // CPU-bound: the default 5 s limit fails on a heavily loaded machine.
  it('never throws on random input', { timeout: 30_000 }, () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32) * 2 - 0.5;
    const value = (depth: number): unknown => {
      const r = rnd();
      if (depth > 1 || r < 0.2) return [rnd() * 1e6, 'x', null, true, Number.NaN][Math.floor(Math.abs(r) * 5) % 5];
      if (r < 0.5) return Array.from({ length: 5 }, () => value(depth + 1));
      const keys = [
        ...Object.keys(globalSpec),
        ...Object.keys(strainSpec),
        ...['strains', 'attraction', 'color', 'seed', 'model', 'coveredFood'],
      ];
      return Object.fromEntries(keys.map((k) => [k, value(depth + 1)]));
    };
    for (let i = 0; i < 500; i++) expect(() => sanitize(value(0))).not.toThrow();
  });
});

describe('growth and shrinkage (Jones 2011, ADR 0025)', () => {
  it('defaults to off with the values of Jones 2011, Sec. 5.1', () => {
    const d = defaultSettings();
    expect(d.growth).toBe(false);
    expect([d.growthEvery, d.growthWindow, d.growthMin, d.growthMax]).toEqual([3, 9, 1, 10]);
    expect([d.shrinkEvery, d.shrinkWindow, d.shrinkMin, d.shrinkMax]).toEqual([3, 5, 0, 20]);
  });

  it('keeps growth off in the patterns, in the scenes where agents share cells and in a link without it', () => {
    // Most scenes run the rules of the organism, with growth (ADR 0064): each starts
    // as a small colony on a food and grows from it (ADR 0025, 0029, 0031). The Coarsening network and the Voronoi
    // diagram have the growth and shrinkage of their papers (ADR 0045, ADR 0048). The slime circuits grow too (ADR 0121, ADR 0122).
    // The Maze does not grow (ADR 0052). The scenes on Slime mold do not have this rule: they grow
    // by another one, on the trail (ADR 0133, ADR 0147). Those that moved there had it before, but for the Maze and
    // three scenes of Jones.
    const grows = [
      'three-networks',
      'two-networks',
      'light',
      'foraging-maze',
      'snail-maze',
      'corn-maze',
      'coarsening',
      'voronoi',
      'tokyo',
      'tokyo-light',
      'food-ring',
      'rival-networks',
      'tokyo-rivals',
      'y-maze',
      'y-maze-both',
      'y-maze-blank',
      'slime-everywhere',
      'crown',
      'gate-or-and',
      'stair-light',
      'two-of-three',
      'one-plus-one',
      'adds-0-to-3',
      'city-london',
      'city-paris',
      'city-berlin',
      'city-madrid',
      'city-rome',
      'city-moscow',
      'city-seoul',
      'city-beijing',
      'country-japan',
      'country-germany',
      'country-usa',
    ];
    for (const p of SCENES) {
      const s = p.settings();
      const joined = ruleSet(s) === 'joined';
      expect(s.growth, p.id).toBe(grows.includes(p.id) && !joined);
      if (!s.growth) expect(s.capacity, p.id).toBe(joined ? 1.68 : 0);
      expect(s.trailGrowth, p.id).toBe(joined ? 0.01 : 0);
      const old = Object.fromEntries(
        Object.entries(s).filter(([k]) => !k.startsWith('growth') && !k.startsWith('shrink') && k !== 'capacity'),
      );
      const link = sanitize(old);
      expect([link.growth, link.capacity], p.id).toEqual([false, 0]);
    }
  });

  it('takes growth from a link, with whole counts and intervals and windows of an odd side', () => {
    const s = sanitize({
      ...defaultSettings(),
      collisions: true,
      growth: true,
      growthEvery: 4.6,
      growthWindow: 8,
      growthMin: -3,
      growthMax: 15.4,
      shrinkEvery: 1e9,
      shrinkWindow: 10.2,
      shrinkMin: 0.4,
      shrinkMax: 79.6,
    });
    expect(s.growth).toBe(true);
    expect([s.growthEvery, s.growthWindow, s.growthMin, s.growthMax]).toEqual([5, 9, 0, 15]);
    expect([s.shrinkEvery, s.shrinkWindow, s.shrinkMin, s.shrinkMax]).toEqual([100, 11, 0, 80]);
    for (const w of [-5, 0, 2, 3, 4, 7.9, 14, 15, 99]) {
      const side = sanitize({ growthWindow: w, shrinkWindow: w });
      expect(side.growthWindow % 2, `${w}`).toBe(1);
      expect(side.shrinkWindow % 2, `${w}`).toBe(1);
      expect(side.growthWindow).toBeGreaterThanOrEqual(3);
      expect(side.growthWindow).toBeLessThanOrEqual(15);
    }
    expect(sanitize({ growth: 'yes', collisions: true }).growth).toBe(false);
  });

  it('runs only with one agent per cell: without the rule growth goes off (constrain)', () => {
    const on = { ...defaultSettings(), collisions: true, growth: true };
    expect(constrain(on)).toBe(on);
    expect(constrain({ ...on, collisions: false }).growth).toBe(false);
    expect(sanitize({ ...on, collisions: false }).growth).toBe(false);
    // In both models: Jones has growth as one of his rules, and Extended has all of Jones' rules.
    expect(constrain({ ...on, model: 'jones' }).growth).toBe(true);
    expect(toJones(on).growth).toBe(true);
  });

  // Review of 2026-11-11: a Capacity that Agents per cell passed, or that the rule capped, came back as 0 or 1, so
  // its value was lost. Capacity keeps the value set, and capacityOf() gives what the simulation holds.
  it('keeps the Capacity set; the simulation holds at least Agents per cell and at most 1 with the rule', () => {
    const d = { ...defaultSettings(), density: 0.2, capacity: 0.5 };
    expect(constrain(d)).toBe(d);
    expect(capacityOf(d)).toBe(0.5);
    const dense = constrain({ ...d, density: 0.8 });
    expect([dense.capacity, capacityOf(dense)]).toEqual([0.5, 0.8]);
    const thin = constrain({ ...dense, density: 0.005 });
    expect([thin.capacity, capacityOf(thin)]).toEqual([0.5, 0.5]);
    const ruled = constrain({ ...d, capacity: 6, collisions: true });
    expect([ruled.capacity, capacityOf(ruled)]).toEqual([6, 1]);
    expect(capacityOf(constrain({ ...ruled, collisions: false }))).toBe(6);
    expect(capacityOf({ ...d, capacity: 0 })).toBe(0.2);
    // A link: 0 and anything that is no positive number stay 0, the rest is clamped to the range.
    expect(sanitize({ ...d, capacity: 0 }).capacity).toBe(0);
    expect(sanitize({ ...d, capacity: -3 }).capacity).toBe(0);
    expect(sanitize({ ...d, capacity: 99 }).capacity).toBe(8);
    expect(sanitize({ ...d, capacity: 0.001 }).capacity).toBe(0.01);
    expect(sanitize({ ...d, capacity: Number.NaN }).capacity).toBe(0);
  });

  // Review of 2026-11-11: a minimum above its maximum, or a shrinkage maximum of 0, deleted every agent or stopped
  // growth without a word. constrain() keeps each maximum from 1 to the cells of its window, and each minimum at most
  // its maximum.
  it('keeps each minimum at most its maximum, and each maximum from 1 to the cells of its window', () => {
    const on = { ...defaultSettings(), collisions: true, growth: true };
    const fix = (patch: Partial<Settings>) => {
      const c = constrain({ ...on, ...patch });
      return [c.growthMin, c.growthMax, c.shrinkMin, c.shrinkMax];
    };
    expect(fix({})).toEqual([1, 10, 0, 20]);
    expect(fix({ shrinkMin: 30, shrinkMax: 20 })).toEqual([1, 10, 20, 20]);
    expect(fix({ shrinkMax: 0 })).toEqual([1, 10, 0, 1]);
    expect(fix({ growthMin: 12, growthMax: 10 })).toEqual([10, 10, 0, 20]);
    expect(fix({ growthMax: 0 })).toEqual([1, 1, 0, 20]);
    expect(fix({ shrinkWindow: 3, shrinkMax: 20, shrinkMin: 15 })).toEqual([1, 10, 9, 9]);
    expect(fix({ growthWindow: 3, growthMax: 200 })).toEqual([1, 9, 0, 20]);
    expect(sanitize({ ...on, shrinkMin: 50, shrinkMax: 0 }).shrinkMax).toBe(1);
    // Jones' sets keep their values.
    for (const set of [
      { growthMin: 0, growthMax: 15, shrinkMin: 0, shrinkMax: 24 },
      { growthEvery: 5, shrinkEvery: 10, shrinkWindow: 9, shrinkMax: 80 },
      { growthEvery: 10, shrinkEvery: 2, shrinkWindow: 9, shrinkMax: 79 },
    ]) {
      const s = { ...on, ...set };
      expect(constrain(s)).toBe(s);
    }
  });
});

describe('covered food (Adamatzky and Jones 2010, ADR 0022)', () => {
  it('multiplies the source of a covered food cell by Jones’ 0.001 unless a scene sets its paper’s factor', () => {
    expect(defaultSettings().coveredFoodFactor).toBe(0.001);
    expect(sanitize({ coveredFoodFactor: 0.01 }).coveredFoodFactor).toBe(0.01); // Jones and Adamatzky 2014
    expect(sanitize({ coveredFoodFactor: 0 }).coveredFoodFactor).toBe(globalSpec.coveredFoodFactor.min);
    expect(sanitize({ coveredFoodFactor: 'x' }).coveredFoodFactor).toBe(0.001);
  });
});

// Owner decision 2026-11-12 (ADR 0029): the flow is an option of the extended model, off by default.
describe('flow in the tubes (ADR 0029)', () => {
  it('is off by default, with a flux of 8 per food', () => {
    const d = defaultSettings();
    expect(d.flow).toBe(false);
    expect(d.flowStrength).toBe(8);
    // Tero et al. 2010 vary the flux from 0.2 to 7.19 (Fig. 3): a range over orders of magnitude.
    expect(globalSpec.flowStrength).toMatchObject({ min: 0.1, max: 32, log: true });
  });

  it('is on in every scene with the rules of the organism, in the Maze, in the light circuits and on Slime mold (ADR 0029, 0064, 0104, 0132, 0133, 0147)', () => {
    const flowing = [
      'three-networks',
      'two-networks',
      'light',
      'foraging-maze',
      'snail-maze',
      'corn-maze',
      'tokyo',
      'tokyo-light',
      'food-ring',
      'rival-networks',
      'tokyo-rivals',
      'y-maze',
      'y-maze-both',
      'y-maze-blank',
      'slime-everywhere',
      'crown',
      'stair-light',
      'two-of-three',
      'one-plus-one',
      'adds-0-to-3',
      'city-london',
      'city-paris',
      'city-berlin',
      'city-madrid',
      'city-rome',
      'city-moscow',
      'city-seoul',
      'city-beijing',
      'country-japan',
      'country-germany',
      'country-usa',
      'maze',
    ];
    const flows = (scenes: Preset[]) => scenes.filter((p) => p.settings().flow).map((p) => p.id);
    expect(flows(PRESETS.map((p) => beforeMove(p.id))).sort()).toEqual([...flowing, 'living-dish'].sort());
    // Three scenes of Jones moved to Slime mold, and there they have the flow too.
    expect(flows(PRESETS).sort()).toEqual([...flowing, 'living-dish', 'shortest-path', 'steiner', 'shrinking'].sort());
    for (const p of SCENES) if (p.settings().flow) expect(p.settings().model, p.id).toBe('extended');
  });

  it('takes the switch from a link only as true, and keeps the flux inside its range', () => {
    expect(sanitize({ model: 'extended', flow: true }).flow).toBe(true);
    for (const v of [1, 'true', 'on', null, undefined, {}])
      expect(sanitize({ model: 'extended', flow: v }).flow).toBe(false);
    expect(sanitize({ model: 'extended', flowStrength: 100 }).flowStrength).toBe(32);
    expect(sanitize({ model: 'extended', flowStrength: 0 }).flowStrength).toBe(0.1);
    expect(sanitize({ model: 'extended', flowStrength: 'x' }).flowStrength).toBe(8);
    expect(sanitize({ model: 'extended', flowStrength: 4.5 }).flowStrength).toBe(4.5);
  });

  it('stays off for a link from before the flow, in both models', () => {
    for (const p of SCENES) {
      const { flow: _, flowStrength: __, ...before } = p.settings();
      const s = sanitize(before);
      expect(s.flow, p.id).toBe(false);
      expect(s.flowStrength, p.id).toBe(8);
    }
  });

  it('never runs in the Jones model: the model binds the switch to off and the flux to its default', () => {
    const jones = { ...presetById('network')?.settings(), flow: true, flowStrength: 20 };
    const s = sanitize(jones);
    expect(s.model).toBe('jones');
    expect([s.flow, s.flowStrength]).toEqual([false, 8]);
    expect(constrain(s)).toBe(s);
    // The switch to Jones takes the flow off a scene that has it.
    const maze = beforeMove('maze').settings();
    expect(maze.flow).toBe(true);
    const t = toJones({ ...maze, flowStrength: 12 });
    expect([t.model, t.flow, t.flowStrength]).toEqual(['jones', false, 8]);
  });

  it('keeps the switch and the flux in the extended model through constrain()', () => {
    const s = sanitize({ model: 'extended', flow: true, flowStrength: 12 });
    expect([s.model, s.flow, s.flowStrength]).toEqual(['extended', true, 12]);
    expect(constrain(s)).toBe(s);
    // Without the rule and with several strains too: the flow needs neither.
    const free = sanitize({ ...presetById('three-strains')?.settings(), flow: true });
    expect([free.flow, free.collisions, free.strains.length]).toEqual([true, false, 3]);
  });
});

// ADR 0055: the slime field has one setting, its life time in hours of model time.
describe('Slime life time (ADR 0055)', () => {
  it('is 144 hours by default, the time of the mark of starved ground of ADR 0054, in whole hours up to 240', () => {
    expect(defaultSettings().slimeLife).toBe(144);
    expect(globalSpec.slimeLife).toMatchObject({ label: 'Slime life time', min: 0, max: 240, step: 1 });
    // The help says what 0 means, and what the time does with the flow.
    expect(globalSpec.slimeLife.help).toContain('At 0 the model has no slime.');
    // The picture draws the slime (decision 8). Two rules read it: slime that repels (ADR 0134) and those of the growth
    // front (ADR 0088).
    expect(globalSpec.slimeLife.help).toContain('as a wet film on the ground');
    expect(globalSpec.slimeLife.help).toContain('Two rules read the slime, and without them it changes no run.');
    expect(globalSpec.slimeLife.help).toContain('that front takes less flux on slime (Weight on slime)');
    expect(globalSpec.slimeLife.help).toContain('With Flow in the tubes');
  });

  it('is the default in every scene but Closed rim, Siege, Wide weave and the slime circuits, so a scene keeps the time of its starved ground', () => {
    // Closed rim has no slime: over a long run its film turns the holes of the net grey (ADR 0110). Siege was made
    // from it (ADR 0112). Wide weave has none for the same reason (ADR 0124).
    // The slime circuits were measured without the slime (ADR 0121, ADR 0122).
    const none = [
      'closed-rim',
      'siege',
      'wide-weave',
      'gate-or-and',
      'stair-light',
      'two-of-three',
      'one-plus-one',
      'adds-0-to-3',
    ];
    for (const p of SCENES) expect(p.settings().slimeLife, p.id).toBe(none.includes(p.id) ? 0 : 144);
  });

  it('is 0 for a link from before the slime field, in the extended model', () => {
    for (const p of SCENES) {
      const { slimeLife: _, ...before } = p.settings();
      const s = sanitize(before);
      // The Jones model has no slime: it holds the default, which acts on nothing there.
      expect(s.slimeLife, p.id).toBe(s.model === 'jones' ? 144 : 0);
    }
  });

  it('keeps a life time in the extended model through constrain(), also 0', () => {
    for (const slimeLife of [0, 1, 18, 144, 240]) {
      const s = sanitize({ model: 'extended', slimeLife });
      expect([s.model, s.slimeLife]).toEqual(['extended', slimeLife]);
      expect(constrain(s)).toBe(s);
    }
  });

  it('is no setting of the Jones model: the model binds it to its default', () => {
    const s = sanitize({ ...presetById('network')?.settings(), slimeLife: 18 });
    expect([s.model, s.slimeLife]).toEqual(['jones', 144]);
    expect(constrain(s)).toBe(s);
    // The switch to Jones takes the life time of a scene back to the default.
    const maze = beforeMove('maze').settings();
    const t = toJones({ ...maze, slimeLife: 0 });
    expect([t.model, t.slimeLife]).toEqual(['jones', 144]);
    // A Jones model that becomes the extended model keeps what it holds.
    const off = constrain({ ...s, collisions: false });
    expect([off.model, off.slimeLife]).toEqual(['extended', 144]);
  });
});

// Owner decision 2026-11-11 (ADR 0022): the Jones model holds only Jones' published rules.
describe('the Jones model', () => {
  const one = (patch: Partial<Strain> = {}) => [{ ...defaultStrain(0), ...patch }];
  const jonesLink = (patch: Record<string, unknown> = {}) =>
    sanitize({ model: 'jones', collisions: true, density: 0.15, strains: one(), ...patch });

  it('loads a link that fits Jones’ rules as Jones, and any other as extended', () => {
    expect(jonesLink().model).toBe('jones');
    expect(jonesLink({ strains: one({ attraction: [-1, 0, 0, 0] }) }).model).toBe('jones'); // chemorepulsion
    for (const [what, patch] of [
      ['two strains', { strains: [defaultStrain(0), defaultStrain(1)] }],
      ['no rule', { collisions: false }],
      ['two diffusion passes', { diffusion: 2 }],
      ['no diffusion', { diffusion: 0 }],
      ['own weight 0.5', { strains: one({ attraction: [0.5, 0, 0, 0] }) }],
    ] as const)
      expect(jonesLink(patch).model, what).toBe('extended');
  });

  it('opens a link from before the model switch as Jones when its values fit, else as extended', () => {
    const network = presetById('network')?.settings();
    if (!network) throw new Error('no preset network');
    const { model: _, ...old } = network;
    expect(sanitize(old).model).toBe('jones');
    const { model: __, ...defaults } = defaultSettings();
    expect(sanitize(defaults).model).toBe('extended');
  });

  it('drops the values that Jones does not have, and binds the scent to the trail', () => {
    const s = jonesLink({
      trailSaturation: 30,
      lightStrength: 0.3,
      scentDecay: 0.01,
      strains: one({ decay: 0.05, food: 0.4, light: 2, attraction: [-1, 0, 0, 0] }),
    });
    expect(s.model).toBe('jones');
    // The strength of the repellent stays the user's, and the strain weighs it as its own trail (ADR 0044).
    expect([s.trailSaturation, s.lightStrength, s.scentDecay]).toEqual([0, 0.3, 0.05]);
    expect([s.strains[0]?.food, s.strains[0]?.light]).toEqual([-1, -1]);
    // The extended model keeps them.
    const e = sanitize({ ...s, model: 'extended', trailSaturation: 30, scentDecay: 0.01 });
    expect([e.trailSaturation, e.scentDecay]).toEqual([30, 0.01]);
  });

  it('stays the same through constrain() once bound, so the panel and the link agree', () => {
    const s = jonesLink({ trailSaturation: 30 });
    expect(constrain(s)).toBe(s);
    for (const p of SCENES) {
      const t = p.settings();
      expect(constrain(t), p.id).toBe(t);
    }
  });

  it('switches to Jones with strain A, the rule and one diffusion pass (toJones)', () => {
    const three = presetById('three-strains')?.settings();
    if (!three) throw new Error('no preset three-strains');
    const s = toJones({ ...three, trailSaturation: 30, scentDecay: 0.01 });
    expect(jonesFits(s)).toBe(true);
    expect(s.model).toBe('jones');
    expect([s.strains.length, s.collisions, s.diffusion, s.trailSaturation]).toEqual([1, true, 1, 0]);
    // The scene holds 3 agents per cell without the rule: with the rule it gets Jones' population (withRule()).
    expect([three.collisions, three.density, s.density]).toEqual([false, 3, JONES_DENSITY]);
    expect(s.scentDecay).toBe(three.strains[0]?.decay);
    expect(s.strains[0]?.attraction[0]).toBe(1);
    expect(toJones({ ...three, strains: one({ attraction: [-0.7, 1, 0, 0] }) }).strains[0]?.attraction[0]).toBe(-1);
  });

  // With the rule, Agents per cell is the share of the cells that hold an agent (ADR 0063): at 1 every cell is full.
  it('gives settings with 1 agent per cell or more Jones’ population when the rule goes on (withRule)', () => {
    const d = defaultSettings();
    expect([d.collisions, d.density]).toEqual([false, 1]);
    for (const density of [1, 1.5, 3, 8]) {
      const s = withRule({ ...d, density });
      expect([s.collisions, s.density], String(density)).toEqual([true, 0.15]);
    }
    expect(JONES_DENSITY).toBe(0.15);
    // A value below 1 is a share of the cells with the rule too.
    for (const density of [0.01, 0.5, 0.99]) {
      const s = withRule({ ...d, density });
      expect([s.collisions, s.density], String(density)).toEqual([true, density]);
    }
    // The rule is on: the settings stay as they are, also with every cell full, as a link holds them.
    const full = { ...d, collisions: true, density: 1 };
    expect(withRule(full)).toBe(full);
    // The other settings stay.
    expect(withRule({ ...d, density: 3 })).toEqual({ ...d, collisions: true, density: 0.15 });
  });

  it('turns a Jones model without the rule into the extended model', () => {
    const s = jonesLink();
    expect(constrain({ ...s, collisions: false }).model).toBe('extended');
  });

  it('fits Jones only with one strain at +1 or −1 on its own trail, the rule and one diffusion pass (jonesFits)', () => {
    const s = jonesLink();
    expect(jonesFits(s)).toBe(true);
    for (const [w, fits] of [
      [1, true],
      [-1, true],
      [0.5, false],
      [-0.5, false],
      [0, false],
      [2, false],
    ] as const)
      expect(jonesFits({ ...s, strains: one({ attraction: [w, 0, 0, 0] }) }), `${w}`).toBe(fits);
    expect(jonesFits({ ...s, strains: [defaultStrain(0), defaultStrain(1)] })).toBe(false);
    expect(jonesFits({ ...s, collisions: false })).toBe(false);
    for (const diffusion of [0, 2, 4]) expect(jonesFits({ ...s, diffusion }), `${diffusion}`).toBe(false);
    // Jones published both orders of a step: 2010 moves first, 2011 senses first (ADR 0027).
    for (const stepOrder of STEP_ORDERS) expect(jonesFits({ ...s, stepOrder }), stepOrder).toBe(true);
    // Covered food, Shrinkage, the start layout and the edges are Jones' too.
    expect(jonesFits({ ...s, coveredFood: true, shrink: 0.001, layout: 'empty', boundary: 'dish' })).toBe(true);
  });

  // ADR 0027: links carry the order of a step; one without it, or with another value, gets the order it is given (its
  // scene's, url.ts), sense first by default. Both models keep the order, and so does the switch to the Jones model.
  it('reads the order of a step from a link, and keeps it in both models', () => {
    for (const stepOrder of STEP_ORDERS) {
      expect(sanitize({ ...defaultSettings(), stepOrder }).stepOrder).toBe(stepOrder);
      expect(sanitize({ ...jonesLink(), stepOrder }).stepOrder).toBe(stepOrder);
      expect(sanitize({ ...jonesLink(), stepOrder }).model).toBe('jones');
      expect(toJones({ ...defaultSettings(), stepOrder }).stepOrder).toBe(stepOrder);
    }
    const { stepOrder: _, ...old } = defaultSettings();
    expect(sanitize(old).stepOrder).toBe('sense-first');
    expect(sanitize(old, new Set(), 'move-first').stepOrder).toBe('move-first');
    expect(sanitize({ ...defaultSettings(), stepOrder: 'jones' }, new Set(), 'move-first').stepOrder).toBe(
      'move-first',
    );
    expect(defaultSettings().stepOrder).toBe('sense-first');
  });

  // decision 27: one strain has no share, and the panel shows none in the Jones model.
  it('binds the population share of its one strain to 1', () => {
    expect(jonesLink({ strains: one({ share: 0.5 }) }).strains[0]?.share).toBe(1);
    expect(sanitize({ ...jonesLink(), model: 'extended', strains: one({ share: 0.5 }) }).strains[0]?.share).toBe(0.5);
  });

  // Whatever the input, constrain() leaves a model labelled Jones with Jones' values only, and a second call changes
  // nothing, so App.svelte's settings effect writes once and the link holds what the engine runs.
  it('leaves only Jones’ values under the label Jones, and is stable (constrain)', () => {
    let seed = 11;
    const r = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const pick = <T>(list: readonly T[]) => list[Math.floor(r() * list.length)] as T;
    for (let i = 0; i < 2000; i++) {
      const strains = Array.from({ length: 1 + Math.floor(r() * 2) }, (_, j) => ({
        ...defaultStrain(j),
        decay: pick([0.0001, 0.0005, 0.05, 0.1, 0.6]),
        food: pick([-1, 0, 0.4, 1]),
        light: pick([0, 1, 2]),
        share: pick([0.5, 1]),
        sensorAdd: pick([0, 0, 20]),
        stepAdd: pick([0, 0, 4]),
        thickTrail: pick([40, 40, 90]),
        lookAhead: pick([0, 0, 4]),
        stepNoise: pick([0, 0, 0.5]),
        crowdLimit: pick([0, 0, 64]),
        attraction: [pick([-1, -0.5, 0, 0.5, 1]), 0, 0, 0],
      }));
      const s = constrain({
        ...defaultSettings(),
        model: pick(['jones', 'extended'] as const),
        collisions: r() < 0.7,
        density: pick([0.15, 1, 3]),
        diffusion: pick([0, 1, 1, 2]),
        scentDecay: pick([0.001, 0.01, 0.1]),
        lightStrength: pick([0, 0.05, 0.3]),
        trailSaturation: pick([0, 30]),
        strains,
      });
      expect(constrain(s)).toBe(s);
      if (s.model !== 'jones') continue;
      const st = s.strains[0];
      expect(jonesFits(s)).toBe(true);
      expect([s.scentDecay, s.trailSaturation, s.density <= 1]).toEqual([st?.decay, 0, true]);
      expect([st?.food, st?.light, st?.share]).toEqual([st?.attraction[0], st?.attraction[0], 1]);
      for (const k of SHARED_CELL_KEYS) expect(st?.[k], k).toBe(defaultStrain(0)[k]);
      expect(toJones(s)).toEqual(s);
    }
  });

  it('switches to Jones from any settings, and a second switch changes nothing (toJones)', () => {
    for (const p of SCENES) {
      const scene = p.settings();
      const s = toJones(scene);
      expect(s.model, p.id).toBe('jones');
      expect(jonesFits(s), p.id).toBe(true);
      expect(toJones(s), p.id).toEqual(s);
      // The Jones scenes are Jones already.
      if (scene.model === 'jones') expect(s, p.id).toEqual(scene);
    }
  });

  // The Jones model sets the scent decay to the strain's Decay, and the extended model keeps it (decision 26).
  it('has a scent decay range that holds every Decay of a strain', () => {
    const [a, b] = [globalSpec.scentDecay, strainSpec.decay];
    expect([a.min, a.max, a.step, a.log]).toEqual([b.min, b.max, b.step, b.log]);
  });
});

// An old link holds no model: the code before the switch ran it with this app's additions (decision 24).
describe('runsAsJones (links from before the model switch)', () => {
  const s = sanitize({ model: 'jones', collisions: true, density: 0.15 });
  const drawn = (...kinds: ('food' | 'light' | 'wall' | 'erase')[]) => new Set(kinds);
  const strain = (patch: Partial<Strain>) => ({ ...s, strains: [{ ...defaultStrain(0), ...patch }] });

  it('is true when the Jones model runs the link as it was made', () => {
    expect(runsAsJones(s)).toBe(true);
    expect(runsAsJones(s, drawn('food', 'erase'))).toBe(true);
    // Without food and light the scent is 0: its decay and the weights on it do not act.
    expect(runsAsJones({ ...s, scentDecay: 0.01 })).toBe(true);
    expect(runsAsJones(strain({ food: 0.4, light: 2, decay: 0.05 }))).toBe(true);
    // Food or light without a source, and light that the strain ignores.
    expect(runsAsJones({ ...s, foodStrength: 0, scentDecay: 0.01 }, drawn('food'))).toBe(true);
    expect(runsAsJones({ ...s, lightStrength: 0 }, drawn('light'))).toBe(true);
    expect(runsAsJones(strain({ light: 0 }), drawn('light'))).toBe(true);
  });

  it('is false when the Jones model would run the link otherwise', () => {
    expect(runsAsJones(s, drawn('wall'))).toBe(false);
    expect(runsAsJones(s, drawn('light'))).toBe(false);
    expect(runsAsJones({ ...s, scentDecay: 0.01 }, drawn('food'))).toBe(false);
    expect(runsAsJones(strain({ food: 0.4 }), drawn('food'))).toBe(false);
    expect(runsAsJones(strain({ attraction: [-1, 0, 0, 0] }), drawn('food'))).toBe(false); // food +1, trail −1
    expect(runsAsJones({ ...s, trailSaturation: 30 })).toBe(false);
    // The flow in the tubes is a rule of the extended model alone: the scene Food ring has it and no wall (ADR 0032).
    expect(runsAsJones({ ...s, flow: true })).toBe(false);
    expect(runsAsJones({ ...s, diffusion: 2 })).toBe(false);
    expect(runsAsJones({ ...s, collisions: false })).toBe(false);
  });
});

// The rules of agents that share cells: a longer reach and longer steps on thick trail, uneven steps and the limit of
// a crowd. They belong to the extended model without One agent per cell.
describe('the rules of shared cells', () => {
  const rules = { sensorAdd: 30, stepAdd: 4.55, thickTrail: 60, lookAhead: 4, stepNoise: 0.5, crowdLimit: 16 };
  const off = { sensorAdd: 0, stepAdd: 0, thickTrail: 40, lookAhead: 0, stepNoise: 0, crowdLimit: 0 };
  const base: Settings = { ...defaultSettings(), model: 'extended', collisions: false };
  const withRules = (patch: Partial<Strain>, s = base): Settings => ({
    ...s,
    strains: [{ ...defaultStrain(0), ...patch }],
  });
  const shared = (s: Settings, i = 0) => Object.fromEntries(SHARED_CELL_KEYS.map((k) => [k, s.strains[i]?.[k]]));

  it('are off by default, in every scene but those on Slime mold, Closed rim and Siege and for a link without them', () => {
    expect([...SHARED_CELL_KEYS].sort()).toEqual(Object.keys(rules).sort());
    expect(shared(defaultSettings())).toEqual(off);
    // Closed rim (ADR 0110), Siege (ADR 0112) and the scenes on Slime mold (ADR 0133, ADR 0147) are the scenes of these
    // rules; presets.test.ts holds their values.
    const rim = (p: Preset) => ['closed-rim', 'siege'].includes(p.id) || ruleSet(p.settings()) === 'joined';
    const ids = (of: (p: Preset) => boolean) => PRESETS.filter(of).map((p) => p.id);
    expect(ids((p) => thickOn(p.settings()) && crowdOn(p.settings()))).toEqual(ids(rim));
    expect(ids(rim)).toHaveLength(27);
    for (const p of SCENES.filter((x) => !rim(x)))
      for (const s of [p.settings(), sanitize(p.settings())]) {
        expect([thickOn(s), crowdOn(s)], p.id).toEqual([false, false]);
        s.strains.forEach((_, i) => {
          expect(shared(s, i), p.id).toEqual(off);
        });
      }
    expect(shared(sanitize({ model: 'extended', strains: [{ sensorOffset: 3 }] }))).toEqual(off);
  });

  it('come from a link inside their ranges, Thick trail and Crowd limit as whole numbers', () => {
    const read = (strain: Record<string, unknown>) => shared(sanitize({ model: 'extended', strains: [strain] }));
    expect(read(rules)).toEqual(rules);
    expect(read(Object.fromEntries(SHARED_CELL_KEYS.map((k) => [k, 1e9])))).toEqual({
      sensorAdd: 63,
      stepAdd: 7.9,
      thickTrail: 1000,
      lookAhead: 16,
      stepNoise: 1,
      crowdLimit: 1000,
    });
    expect(read(Object.fromEntries(SHARED_CELL_KEYS.map((k) => [k, -1e9])))).toEqual({ ...off, thickTrail: 1 });
    expect(read(Object.fromEntries(SHARED_CELL_KEYS.map((k) => [k, 'x'])))).toEqual(off);
    for (const [v, thick, crowd] of [
      [1e-300, 1, 0],
      [0.4, 1, 0],
      [0.6, 1, 1],
      [29.5, 30, 30],
    ] as const)
      expect(read({ thickTrail: v, crowdLimit: v }), `${v}`).toMatchObject({ thickTrail: thick, crowdLimit: crowd });
  });

  it('run only in the extended model without One agent per cell', () => {
    for (const model of ['jones', 'extended'] as const)
      for (const collisions of [false, true]) {
        const s = withRules(rules, { ...base, model, collisions });
        const on = model === 'extended' && !collisions;
        expect([sharesCells(s), thickOn(s), crowdOn(s)], `${model} ${collisions}`).toEqual([on, on, on]);
      }
  });

  // ADR 0138: the joined model is the extended one with shared cells, the flow and Growth on the trail.
  it('make the joined model with the flow and Growth on the trail', () => {
    const joined: Settings = {
      ...base,
      model: 'extended',
      collisions: false,
      flow: true,
      trailGrowth: 0.1,
      supplyReach: 50,
    };
    expect(ruleSet(joined)).toBe('joined');
    for (const patch of [{ collisions: true }, { flow: false }, { trailGrowth: 0 }, { supplyReach: 0 }])
      expect(ruleSet({ ...joined, ...patch }), JSON.stringify(patch)).toBe('extended');
    expect(ruleSet({ ...joined, model: 'jones' })).toBe('jones');
  });

  // The table is the source of the scene Living dish too, so these numbers are written out here once.
  it('have one table for the joined model, and toJoined() gives it to every scene', () => {
    const rules = {
      ...{ model: 'extended', collisions: false, growth: false, territory: false, stepOrder: 'move-first' },
      ...{ diffusion: 1, meanWindow: 3, trailSaturation: 0, shrink: 0, coveredFood: false, flow: true },
      ...{ flowEdges: 8, flowBase: 0.02, flowFull: 1, density: 1.2, capacity: 1.68, foodStrength: 0.03 },
      ...{ scentDecay: 0.1, flowStrength: 24, trailGrowth: 0.01, slimeLife: 144, slimeRepels: 0.08 },
    };
    const dish = PRESETS.find((p) => p.id === 'living-dish')?.settings();
    expect(dish).toMatchObject({ ...rules, supplyReach: 2200 });
    const { color: _, share: __, attraction: ___, ...agent } = dish?.strains[0] ?? defaultStrain(0);
    for (const p of SCENES) {
      const s = p.settings();
      const t = toJoined(s);
      expect([ruleSet(t), offJoined(t)], p.id).toEqual(['joined', []]);
      expect(t, p.id).toMatchObject(rules);
      expect(toJoined(t), p.id).toEqual(t);
      expect(sanitize(JSON.parse(JSON.stringify(t))), p.id).toEqual(t);
      expect([t.lattice, t.resolution, t.layout, t.boundary, t.style, t.lightShuts], p.id).toEqual(
        [s.lattice, s.resolution, s.layout, s.boundary, s.style, s.lightShuts], // the scene stays the scene
      );
      t.strains.forEach((st, i) => {
        const [was, others] = [s.strains[i], (a?: number[]) => a?.filter((_v, j) => j !== i)];
        expect(st, p.id).toMatchObject({ ...agent, color: was?.color, share: was?.share });
        expect([st.attraction[i], others(st.attraction)], p.id).toEqual([1, others(was?.attraction)]);
      });
    }
  });

  it('give the joined model a Supply reach that fits the grid', () => {
    const reach = (patch: Partial<Settings>) => toJoined({ ...base, ...patch }).supplyReach;
    expect(reach({ lattice: [896, 896] })).toBe(2200);
    expect(reach({ lattice: [200, 100] })).toBe(500);
    expect(reach({ lattice: null, resolution: 2048 })).toBe(5050);
    expect(reach({ lattice: [3072, 1728] })).toBe(6000);
  });

  // ADR 0143: the joined rules need the supply, and such a link would run on Extended without it.
  it('gives a link that grows on the trail without a Supply reach the one of the model for its grid', () => {
    const link = { ...toJoined({ ...base, lattice: [896, 400] }), supplyReach: 0 };
    expect(ruleSet(link)).toBe('extended');
    for (const [patch, reach] of [
      [{}, 2200],
      [{ supplyReach: 0.5 }, 2200],
      [{ lattice: [100, 448] }, 1100],
      [{ lattice: null, resolution: 1024 }, 2550],
    ] as [Partial<Settings>, number][]) {
      const s: Settings = { ...link, ...patch };
      expect(constrain(s), JSON.stringify(patch)).toEqual({ ...s, supplyReach: reach });
      expect(ruleSet(constrain(s))).toBe('joined');
    }
    // A model of Jones that holds what Jones does not have becomes Extended, and one call repairs that too.
    const mixed = constrain({ ...link, model: 'jones', strains: [defaultStrain(0), defaultStrain(1)] });
    expect([ruleSet(mixed), mixed.supplyReach, constrain(mixed)]).toEqual(['joined', 2200, mixed]);
    // Nothing else changes: where the growth rests, the reach stays 0, and a reach that is there stays.
    for (const patch of [
      { trailGrowth: 0 },
      { flow: false },
      { collisions: true, density: 0.15 },
      { supplyReach: 50 },
    ] as Partial<Settings>[]) {
      const s: Settings = { ...link, ...patch };
      expect(constrain(s), JSON.stringify(patch)).toBe(s);
    }
    for (const p of SCENES) expect(constrain(p.settings()).supplyReach, p.id).toBe(p.settings().supplyReach);
  });

  it('name what differs from the rules that the joined model fixes, and only there', () => {
    const joined = toJoined(base);
    const other: Partial<Settings> = { stepOrder: 'sense-first', diffusion: 2, trailSaturation: 30, shrink: 0.001 };
    expect(
      offJoined({
        ...joined,
        ...other,
        coveredFood: true,
        coveredFoodFactor: 0.5,
        flowEdges: 4,
        flowBase: 0.002,
        flowFull: 0.5,
      }),
    ).toEqual([
      ...['Step order', 'Diffusion passes', 'Trail saturation', 'Random shrinkage'],
      // Not the neighbours and the base conductance of the flow, and not the covered food: the joined rules have their own (ADR 0143,
      // ADR 0153).
      'Trail of a full tube',
    ]);
    // The values with a slider are free.
    expect(offJoined({ ...joined, density: 0.5, flowStrength: 90, supplyReach: 50, slimeRepels: 0 })).toEqual([]);
    expect(offJoined({ ...joined, ...other, trailGrowth: 0 })).toEqual([]);
  });

  it('turn on with their own settings, for any of the first four strains', () => {
    const on = (patch: Partial<Strain>) => [thickOn(withRules(patch)), crowdOn(withRules(patch))];
    expect(on({ sensorAdd: 0.5 })).toEqual([true, false]);
    expect(on({ stepAdd: 0.05 })).toEqual([true, false]);
    expect(on({ stepNoise: 0.05 })).toEqual([true, false]);
    expect(on({ crowdLimit: 1 })).toEqual([false, true]);
    // Thick trail and Look ahead do nothing alone, and a crowd limit below 1 is off.
    expect(on({ thickTrail: 7, lookAhead: 4, crowdLimit: 0.4 })).toEqual([false, false]);
    for (const at of [1, 3, 4]) {
      const s = { ...base, strains: Array.from({ length: 5 }, (_, i) => ({ ...defaultStrain(i), ...off })) };
      s.strains[at] = { ...defaultStrain(at), ...rules };
      expect([thickOn(s), crowdOn(s)], `${at}`).toEqual([at < MAX_STRAINS, at < MAX_STRAINS]);
    }
  });

  it('keep the values while One agent per cell is on', () => {
    const s = constrain(withRules(rules));
    const back = constrain({ ...constrain({ ...s, collisions: true }), collisions: false });
    expect(shared(constrain({ ...s, collisions: true }))).toEqual(rules);
    expect(shared(back)).toEqual(rules);
    // A strain added to such a scene takes them from strain A.
    expect(strainLike({ ...defaultStrain(0), ...rules }, 1)).toMatchObject(rules);
  });

  it('go with One agent per cell in a browser that cannot run it, and stay without it (withoutRule)', () => {
    const resting = constrain({ ...withRules(rules), collisions: true, density: 0.5 });
    resting.strains.push({ ...defaultStrain(1), ...rules });
    const s = withoutRule(resting);
    expect([s.collisions, s.density, thickOn(s), crowdOn(s)]).toEqual([false, 0.5, false, false]);
    expect([shared(s, 0), shared(s, 1)]).toEqual([off, off]);
    expect(shared(resting)).toEqual(rules);
    // Agents shared their cells for the sender too: the rules acted there and act here.
    const acting = constrain(withRules(rules));
    expect(withoutRule(acting)).toEqual(acting);
    // Growth needs the rule and goes with it (constrain()).
    expect(withoutRule({ ...resting, growth: true }).growth).toBe(false);
  });

  it('are no settings of the Jones model: the model binds them to their defaults', () => {
    const network = presetById('network')?.settings();
    if (!network) throw new Error('no preset network');
    const st = network.strains[0] ?? defaultStrain(0);
    for (const k of SHARED_CELL_KEYS) {
      const s = constrain({ ...network, strains: [{ ...st, [k]: rules[k] }] });
      expect(s, k).toEqual(network);
      expect(constrain(s), k).toBe(s);
    }
    expect(shared(toJones(withRules(rules)))).toEqual(off);
  });

  it('keep a link without a model extended when one of them acts (runsAsJones)', () => {
    const s = { ...base, collisions: true, density: 0.15 };
    expect(runsAsJones(withRules({ thickTrail: 7, lookAhead: 4 }, s))).toBe(true);
    for (const k of ['sensorAdd', 'stepAdd', 'stepNoise', 'crowdLimit'] as const)
      expect(runsAsJones(withRules({ [k]: rules[k] }, s)), k).toBe(false);
  });

  it('keep the sums inside the ranges of Sensor distance and Step size (thickAdds)', () => {
    const adds = (sensorOffset: number, sensorAdd: number, stepSize: number, stepAdd: number) => {
      const { sensor, step } = thickAdds({ sensorOffset, sensorAdd, stepSize, stepAdd });
      return [sensor, step];
    };
    expect(adds(1.5, 30, 0.45, 4.55)).toEqual([30, 4.55]);
    expect(adds(60, 60, 6, 6)).toEqual([4, 2]);
    expect(adds(64, 1, 8, 1)).toEqual([0, 0]);
    expect(adds(70, 1, 9, 1)).toEqual([0, 0]);
  });
});

describe('strainLike (Add strain)', () => {
  const first = (id: string) => {
    const a = presetById(id)?.settings().strains[0];
    if (!a) throw new Error(`no preset ${id}`);
    return a;
  };

  it('copies the numbers of strain A and takes the color of its slot', () => {
    const a = first('three-strains');
    const d = strainLike(a, 3);
    expect({ ...d, color: a.color, attraction: a.attraction }).toEqual(a);
    expect(d.color).toBe('#9b7fe6');
  });

  it('weighs the trails as strain A does, while the other strains keep their weight for its slot', () => {
    // A follows itself and flees the others with −0.7; the new strain does the same.
    expect(strainLike(first('three-strains'), 3).attraction).toEqual([-0.7, -0.7, -0.7, 1]);
    // Two strains: A ignores slot 2, so a third strain ignores A and B and follows itself.
    expect(strainLike(first('two-strains'), 2).attraction).toEqual([0, 0, 1, 0]);
    // Jones' single strain: A flees every other slot (−1), as a new strain then flees A.
    expect(strainLike(first('network'), 1).attraction).toEqual([-1, 1, -1, -1]);
    // Chemorepulsion: a new strain flees its own trail too and ignores A, as A ignores it.
    expect(strainLike(first('spots'), 1).attraction).toEqual([0, -1, 0, 0]);
    // Fogleman: each strain flees all others with its own factor. A third strain copies A's factor 1.45,
    // while B keeps fleeing it with its own 0.46.
    expect(strainLike(first('cyclones'), 2).attraction).toEqual([-1.4512, -1.4512, 1, -1.4512]);
    expect(presetById('cyclones')?.settings().strains[1]?.attraction[2]).toBe(-0.46232897);
  });
});

describe('snap and fieldText (sliders and their number fields)', () => {
  const { density, decay, speed } = { ...globalSpec, ...strainSpec };

  it('keep 3 significant digits on a log range, so small values stay what they are', () => {
    expect(snap(0.012, density)).toBe(0.012); // the step of 0.01 would give 0.01
    expect(fieldText(0.012, density)).toBe('0.012');
    expect(snap(0.012345, density)).toBe(0.0123);
    expect([3, 0.15, 8].map((v) => fieldText(v, density))).toEqual(['3', '0.15', '8']);
    expect(snap(0.00012345, decay)).toBe(0.000123);
    expect(fieldText(1 - 0.29681, decay)).toBe('0.703');
    expect(snap(123.4, speed)).toBe(123);
    // Clamped to the range.
    expect(snap(0.001, density)).toBe(density.min);
    expect(snap(20, density)).toBe(density.max);
  });

  // The windows of growth and shrinkage run from 3 to 15 cells in steps of 2: a snap counted from 0 would make them
  // even (ADR 0025).
  it('snap from the minimum where the minimum is off the steps, so that a window stays odd', () => {
    for (const v of [3, 3.9, 4, 5, 8.9, 9, 10, 14.99, 15, 40])
      expect(snap(v, globalSpec.growthWindow) % 2, `${v}`).toBe(1);
    expect([4, 6, 8.1].map((v) => snap(v, globalSpec.shrinkWindow))).toEqual([5, 7, 9]);
    expect(snap(0.37, globalSpec.bloom)).toBe(0.35);
    expect(snap(12.3, globalSpec.growthMax)).toBe(12);
  });

  it('snap to the step on a linear range', () => {
    expect(snap(1.234, strainSpec.stepSize)).toBe(1.25);
    expect(fieldText(1, strainSpec.stepSize)).toBe('1.00');
    expect(snap(22.4, strainSpec.sensorAngle)).toBe(22.5);
    expect(fieldText(22.5, strainSpec.sensorAngle)).toBe('22.5');
  });

  it('show every preset value on a log range within rounding to 3 digits', () => {
    for (const p of SCENES) {
      const s = p.settings();
      const pairs: [number, Spec][] = [
        [s.density, density],
        [s.scentDecay, globalSpec.scentDecay],
        [s.speed, speed],
        ...s.strains.map((st): [number, Spec] => [st.decay, decay]),
      ];
      for (const [v, spec] of pairs) {
        expect(Math.abs(Number(fieldText(v, spec)) - v) / v, `${p.id} ${spec.label}`).toBeLessThan(0.005);
        expect(snap(snap(v, spec), spec), `${p.id} ${spec.label}`).toBe(snap(v, spec));
      }
    }
  });
});

describe('the reach of the scent (ADR 0036)', () => {
  // ln(10) / κ beside a line of food, as measured on both backends (research/scent/README.md).
  it('gives the cells over which the scent beside a long food falls to a tenth', () => {
    expect(scentReach(0.1, 1)).toBeCloseTo(4.04, 2);
    expect(scentReach(0.003, 1)).toBeCloseTo(24.2, 1);
    expect(scentReach(0.01, 2)).toBeCloseTo(18.7, 1);
    expect(scentReach(0.001, 4)).toBeCloseTo(84.1, 1);
  });

  it('is 0 without diffusion, and longer with more passes and a lower decay', () => {
    expect(scentReach(0.1, 0)).toBe(0);
    expect(scentReach(0.1, 2)).toBeGreaterThan(scentReach(0.1, 1));
    expect(scentReach(0.01, 1)).toBeGreaterThan(scentReach(0.1, 1));
  });

  it('turns back into the decay that gave it', () => {
    for (const passes of [1, 2, 3, 4])
      for (const decay of [0.9, 0.3, 0.1, 0.01, 0.001, 0.0001])
        expect(decayForReach(scentReach(decay, passes), passes) / decay).toBeCloseTo(1, 9);
  });

  it('spans the range of Scent decay', () => {
    for (const passes of [1, 4]) {
      const spec = scentReachSpec(passes);
      expect(decayForReach(spec.min, passes)).toBeCloseTo(globalSpec.scentDecay.max, 9);
      expect(decayForReach(spec.max, passes)).toBeCloseTo(globalSpec.scentDecay.min, 9);
    }
    expect(scentReachSpec(1).max).toBeCloseTo(133, 0);
  });
});

// ADR 0046: the side of the mean window, a setting of the Jones model for the windows of Jones' later papers.
describe('the mean window (ADR 0046)', () => {
  const network = () => presetById('network')?.settings() ?? defaultSettings();

  it('is 3 × 3 by default and in every scene but Electrotaxis and the Voronoi diagram', () => {
    expect(defaultSettings().meanWindow).toBe(MEAN_WINDOW);
    // Electrotaxis has the 15 × 15 mean of its paper (Tsuda et al. 2011, p. 10; ADR 0047), the Voronoi diagram the
    // 5 × 5 mean of its paper (Jones and Adamatzky 2015, p. 7; ADR 0048).
    const wide: Record<string, number> = { electrotaxis: 15, voronoi: 5 };
    for (const p of SCENES) expect(p.settings().meanWindow, p.id).toBe(wide[p.id] ?? 3);
  });

  it('is 3 × 3 for a link from before the setting, and an odd side from 3 to 15 otherwise', () => {
    const { meanWindow: _, ...before } = network();
    expect(sanitize(before).meanWindow).toBe(3);
    expect(sanitize(before).model).toBe('jones');
    const side = (v: unknown) => sanitize({ ...network(), meanWindow: v }).meanWindow;
    expect([3, 5, 7, 9, 11, 13, 15].map(side)).toEqual([3, 5, 7, 9, 11, 13, 15]);
    expect([1, 4.2, 6.2, 13.6, 16, 99, -5].map(side)).toEqual([3, 5, 7, 13, 15, 15, 3]);
    expect(['5', null, NaN, Infinity].map(side)).toEqual([3, 3, 3, 3]);
  });

  it('is a setting of the Jones model: a Jones model with a wide window stays Jones', () => {
    const s = sanitize({ ...network(), meanWindow: 15 });
    expect([s.model, s.meanWindow, jonesFits(s)]).toEqual(['jones', 15, true]);
    expect(constrain(s)).toBe(s);
    expect(toJones({ ...defaultSettings(), meanWindow: 5 }).meanWindow).toBe(5);
  });

  it('returns to 3 × 3 in the extended model, also when a Jones model becomes extended', () => {
    expect(sanitize({ ...defaultSettings(), model: 'extended', meanWindow: 7 }).meanWindow).toBe(3);
    // Two diffusion passes do not fit Jones' model: it becomes extended, and the window goes with it.
    const s = constrain({ ...network(), meanWindow: 7, diffusion: 2 });
    expect([s.model, s.meanWindow]).toEqual(['extended', 3]);
    const ext = constrain({ ...defaultSettings(), model: 'extended' });
    expect(constrain(ext)).toBe(ext);
  });

  it('runs 3 × 3 in the extended model whatever the settings hold, and an odd side in the Jones model', () => {
    expect(meanWindowOf({ model: 'extended', meanWindow: 9 })).toBe(3);
    expect([3, 5, 15].map((meanWindow) => meanWindowOf({ model: 'jones', meanWindow }))).toEqual([3, 5, 15]);
    expect([0, 4, 6.4, 40].map((meanWindow) => meanWindowOf({ model: 'jones', meanWindow }))).toEqual([3, 3, 5, 15]);
  });
});

// ADR 0068: the rules of stage 4 are a setting of the extended model, off by default. The Crown of veins (ADR 0087)
// has them, and so had the scenes of Reid et al. 2012 (ADR 0088) before they moved to Slime mold (ADR 0147).
describe('the rules of stage 4 (ADR 0068)', () => {
  it('are off by default, in every scene but the Crown of veins and those of Reid before their move, and for a link without them', () => {
    expect(defaultSettings().territory).toBe(false);
    const rules = ['y-maze', 'y-maze-both', 'y-maze-blank', 'slime-everywhere', 'crown'];
    for (const p of PRESETS) {
      expect(beforeMove(p.id).settings().territory, p.id).toBe(rules.includes(p.id));
      expect(p.settings().territory, p.id).toBe(p.id === 'crown');
    }
    expect(sanitize({ model: 'extended', territory: true }).territory).toBe(true);
    for (const v of [undefined, 1, 'true', null])
      expect(sanitize({ model: 'extended', territory: v }).territory).toBe(false);
  });

  it('never run in the Jones model: the model binds the switch to off', () => {
    const jones = { ...presetById('network')?.settings(), territory: true };
    const s = sanitize(jones);
    expect(s.model).toBe('jones');
    expect(s.territory).toBe(false);
    expect(constrain(s)).toBe(s);
    const maze = beforeMove('maze').settings();
    expect(toJones({ ...maze, territory: true }).territory).toBe(false);
  });

  // ADR 0070: the drift is a setting of the rules, 1.5 (the crown of ADR 0065, decision 6); the Crown of veins has it
  // too (ADR 0087).
  it('have the drift 1.5 by default and in every scene, from 0 to 5, and its default in the Jones model', () => {
    expect(defaultSettings().drift).toBe(1.5);
    for (const p of SCENES) expect(p.settings().drift, p.id).toBe(1.5);
    expect(sanitize({ model: 'extended', drift: 7 }).drift).toBe(5);
    expect(sanitize({ model: 'extended', drift: -1 }).drift).toBe(0);
    expect(sanitize({ model: 'extended', drift: 'x' }).drift).toBe(1.5);
    expect(sanitize({ model: 'extended', territory: true, drift: 0.5 }).drift).toBe(0.5);
    const jones = presetById('network')?.settings();
    if (!jones) throw new Error('no Network');
    expect(jones.model).toBe('jones');
    expect(constrain({ ...jones, drift: 4 }).drift).toBe(1.5);
  });

  // ADR 0086: the flux to the front k is a setting of the rules: the sinks take 2 k · I0 together. 1 in every scene
  // but the Crown of veins, which has the k = 2 of the crown of ADR 0084 (ADR 0087).
  it('have the flux to the front 1 by default and in the scenes, from 0.25 to 16, and its default in Jones', () => {
    expect(defaultSettings().frontFlux).toBe(1);
    for (const p of SCENES) expect(p.settings().frontFlux, p.id).toBe(p.id === 'crown' ? 2 : 1);
    expect(sanitize({ model: 'extended', frontFlux: 40 }).frontFlux).toBe(16);
    expect(sanitize({ model: 'extended', frontFlux: 0 }).frontFlux).toBe(0.25);
    expect(sanitize({ model: 'extended', frontFlux: 'x' }).frontFlux).toBe(1);
    expect(sanitize({ model: 'extended', territory: true, frontFlux: 2 }).frontFlux).toBe(2);
    const jones = presetById('network')?.settings();
    if (!jones) throw new Error('no Network');
    const bound = constrain({ ...jones, frontFlux: 4 });
    expect([bound.model, bound.frontFlux]).toEqual(['jones', 1]);
    expect(constrain(bound)).toBe(bound);
  });

  // ADR 0088: the weight on slime and the reach to fresh ground are settings of the rules: 0.025 (the owner's decision
  // of 2026-11-19, ADR 0065, decision 5) and 6 (ADR 0067, decision 10), the constants of before, in every scene.
  it('have the weight on slime 0.025 and the reach to fresh ground 6 in the scenes, and their defaults in Jones', () => {
    const d = defaultSettings();
    expect([d.slimeWeight, d.freshReach]).toEqual([0.025, 6]);
    for (const p of SCENES) expect([p.settings().slimeWeight, p.settings().freshReach], p.id).toEqual([0.025, 6]);
    // A weight of 1 is the weight near fresh ground: the slime then changes no sink.
    expect(globalSpec.slimeWeight).toMatchObject({ label: 'Weight on slime', min: 0.001, max: 1, log: true });
    // Whole steps of a path, from the edge of the territory to the window of the passes (sinks.ts).
    expect(globalSpec.freshReach).toMatchObject({ label: 'Reach to fresh ground', min: SINKS.edge, step: 1 });
    expect(globalSpec.freshReach.max).toBe(SINK_WINDOW);
    expect(sanitize({ model: 'extended', slimeWeight: 5 }).slimeWeight).toBe(1);
    expect(sanitize({ model: 'extended', slimeWeight: 0 }).slimeWeight).toBe(0.001);
    expect(sanitize({ model: 'extended', slimeWeight: 'x' }).slimeWeight).toBe(0.025);
    expect(sanitize({ model: 'extended', territory: true, slimeWeight: 0.3 }).slimeWeight).toBe(0.3);
    expect(sanitize({ model: 'extended', freshReach: 9 }).freshReach).toBe(6);
    expect(sanitize({ model: 'extended', freshReach: 1 }).freshReach).toBe(2);
    expect(sanitize({ model: 'extended', freshReach: 3.6 }).freshReach).toBe(4);
    expect(sanitize({ model: 'extended', freshReach: null }).freshReach).toBe(6);
    const jones = presetById('network')?.settings();
    if (!jones) throw new Error('no Network');
    const bound = constrain({ ...jones, slimeWeight: 0.5, freshReach: 3 });
    expect([bound.model, bound.slimeWeight, bound.freshReach]).toEqual(['jones', 0.025, 6]);
    expect(constrain(bound)).toBe(bound);
  });
});

// ADR 0098: the switch of the rules in the panel sets the levers of the Crown of veins. They are the values of that
// scene, so the scene and the switch cannot drift apart.
describe('the levers that the switch of the rules sets (ADR 0098)', () => {
  it('are the levers of the Crown of veins', () => {
    const crown = presetById('crown')?.settings();
    if (!crown) throw new Error('no Crown of veins');
    const { flowEdges, flowBase, frontFlux, flowStrength } = crown;
    expect({ flowEdges, flowBase, frontFlux, flowStrength }).toEqual(CROWN_LEVERS);
  });

  it('raise a lower Flow strength to 8 and keep a higher one', () => {
    expect(crownLevers({ flowStrength: 2 })).toEqual({ flowEdges: 8, flowBase: 0.002, frontFlux: 2, flowStrength: 8 });
    expect(crownLevers({ flowStrength: 12 }).flowStrength).toBe(12);
  });
});

// ADR 0086: the neighbours of a cell in the flow and the base conductance of a tube are settings of the flow, in force
// in every scene with Flow in the tubes. The Crown has the 8 neighbours and 0.002 of the crown of ADR 0084 (ADR 0087), the
// scenes on Slime mold have the 8 and 0.02 of that model (ADR 0143), and every other scene has 4 and 0.02.
describe('the neighbours and the base conductance of the flow (ADR 0086)', () => {
  it('are 4 and 0.02 by default and in every scene but the Crown of veins and those on Slime mold', () => {
    const d = defaultSettings();
    expect([d.flowEdges, d.flowBase]).toEqual([4, 0.02]);
    for (const p of SCENES) {
      const s = p.settings();
      const expected = p.id === 'crown' ? [8, 0.002] : [ruleSet(s) === 'joined' ? 8 : 4, 0.02];
      expect([s.flowEdges, s.flowBase], p.id).toEqual(expected);
    }
  });

  it('read 4 or 8 neighbours and a base from 0.001 to 0.1 from a link, and the defaults otherwise', () => {
    expect(sanitize({ model: 'extended', flow: true, flowEdges: 8 }).flowEdges).toBe(8);
    for (const v of [4, 6, '8', 16, 0, null, true, [8]])
      expect(sanitize({ model: 'extended', flow: true, flowEdges: v }).flowEdges, JSON.stringify(v)).toBe(4);
    expect(sanitize({ model: 'extended', flowBase: 1 }).flowBase).toBe(0.1);
    expect(sanitize({ model: 'extended', flowBase: 0 }).flowBase).toBe(0.001);
    expect(sanitize({ model: 'extended', flowBase: 'x' }).flowBase).toBe(0.02);
    expect(sanitize({ model: 'extended', flow: true, flowBase: 0.002 }).flowBase).toBe(0.002);
    expect(globalSpec.flowBase).toMatchObject({ min: 0.001, max: 0.1, log: true });
  });

  it('have their defaults in the Jones model', () => {
    const jones = presetById('network')?.settings();
    if (!jones) throw new Error('no Network');
    const s = constrain({ ...jones, flowEdges: 8, flowBase: 0.002 });
    expect([s.model, s.flowEdges, s.flowBase]).toEqual(['jones', 4, 0.02]);
    expect(constrain(s)).toBe(s);
    const maze = beforeMove('maze').settings();
    expect(toJones({ ...maze, flowEdges: 8, flowBase: 0.002 })).toMatchObject({ flow: false, flowEdges: 4 });
    expect(toJones({ ...maze, flowEdges: 8, flowBase: 0.002 }).flowBase).toBe(0.02);
  });

  it('go with the rules of the light switches in a switch to Jones (ADR 0132)', () => {
    const stairs = presetById('stair-light')?.settings();
    if (!stairs) throw new Error('no Stair light');
    const off = { lightShuts: false, flowFull: 1, supplyReach: 0 };
    expect(toJones(stairs)).toMatchObject({ model: 'jones', ...off });
    expect(constrain({ ...toJones(stairs), lightShuts: true, flowFull: 0.5, supplyReach: 1800 })).toMatchObject(off);
    expect(defaultSettings()).toMatchObject(off);
  });
  it('go with the joined rules and slime that repels in a switch to Jones (ADR 0133, ADR 0134)', () => {
    const s = { ...defaultSettings(), flow: true, supplyReach: 2200, trailGrowth: 0.01, slimeRepels: 0.08 };
    const off = { trailGrowth: 0, slimeRepels: 0 };
    expect(constrain(s)).toBe(s);
    expect(toJones(s)).toMatchObject({ model: 'jones', ...off });
    for (const patch of [{ trailGrowth: 0.01 }, { slimeRepels: 0.08 }])
      expect(constrain({ ...toJones(s), ...patch })).toMatchObject(off);
    expect(defaultSettings()).toMatchObject(off);
  });
});
