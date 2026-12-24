import { describe, expect, it } from 'vitest';
import {
  attractionSpec,
  defaultStrain,
  SHARED_CELL_KEYS,
  snap,
  strainSpec,
  type Settings,
  type StrainKey,
} from './params';
import { presetById } from './presets';
import {
  agentsOf,
  fitted,
  LEVEL,
  levelOf,
  MATRIX_RELATIONS,
  needsMixed,
  population,
  presetOf,
  presetsFor,
  relate,
  relationFor,
  RELATIONS,
  STRAIN_PRESETS,
  strainPreset,
  takePreset,
  withPreset,
} from './strain-presets';

const scene = (id: string, patch: Partial<Settings> = {}): Settings => {
  const p = presetById(id);
  if (!p) throw new Error(`no scene ${id}`);
  return { ...p.settings(), ...patch };
};
const preset = (id: string) => {
  const p = strainPreset(id);
  if (!p) throw new Error(`no preset ${id}`);
  return p;
};
/** A scene with one agent per cell and without growth: Transport network on the extended model. */
const network = () => scene('network', { model: 'extended' });

describe('the presets', () => {
  it('have ids of their own, and names of their own in each world', () => {
    expect(new Set(STRAIN_PRESETS.map((p) => p.id)).size).toBe(STRAIN_PRESETS.length);
    expect(new Set(STRAIN_PRESETS.map((p) => `${p.world} ${p.name}`)).size).toBe(STRAIN_PRESETS.length);
  });

  it('hold values on the steps of the sliders, and the settings of shared cells only for that world', () => {
    for (const p of STRAIN_PRESETS) {
      for (const [k, v] of Object.entries(p.values))
        expect(snap(v, strainSpec[k as StrainKey]), `${p.id} ${k}`).toBe(v);
      const shared = SHARED_CELL_KEYS.filter((k) => k in p.values).length;
      expect(shared, p.id).toBe(p.world === 'shared' ? SHARED_CELL_KEYS.length : 0);
    }
  });

  it('name only scenes that exist', () => {
    for (const p of STRAIN_PRESETS)
      for (const id of Object.keys(p.tested)) expect(presetById(id), `${p.id} ${id}`).toBeDefined();
  });
});

describe('the choice for a scene', () => {
  const ids = (s: Settings, alone = false) => presetsFor(s, alone).map((p) => p.id);

  it('has the presets of the world that runs, and none in the Jones model', () => {
    expect(ids(scene('closed-rim'))).toHaveLength(11);
    expect(presetsFor(scene('closed-rim'), false).every((p) => p.world === 'shared')).toBe(true);
    expect(ids(network())).toHaveLength(11);
    expect(presetsFor(network(), false).every((p) => p.world === 'one')).toBe(true);
    expect(ids(scene('network'))).toEqual([]);
  });

  it('leaves Thick star out for the only strain', () => {
    expect(ids(scene('closed-rim'))).toContain('thick-star');
    expect(ids(scene('closed-rim'), true)).not.toContain('thick-star');
  });

  it('has only what grows well while growth runs', () => {
    expect(ids(scene('rival-networks'))).toEqual(['living-net', 'fine-net', 'film-with-holes', 'labyrinth', 'islands']);
    // Growth needs one agent per cell: without it the scene has shared cells, and growth does not run.
    expect(ids(scene('rival-networks', { collisions: false }))).toHaveLength(11);
  });

  it('asks for the start Mixed only for Whirls as the only strain in one spot', () => {
    const spot = scene('closed-rim');
    expect(STRAIN_PRESETS.filter((p) => needsMixed(p, spot, true)).map((p) => p.id)).toEqual(['whirls']);
    expect(needsMixed(preset('whirls'), spot, false)).toBe(false);
    expect(needsMixed(preset('whirls'), { layout: 'mixed' }, true)).toBe(false);
  });
});

describe('the trail level', () => {
  it('is the stored one at LEVEL, in the stored order', () => {
    for (const p of STRAIN_PRESETS) {
      const st = fitted(p, LEVEL, p.world === 'shared' ? 'move-first' : 'sense-first');
      expect(st, p.id).toMatchObject({ ...p.values, food: 1, light: 1 });
    }
  });

  it('of the scene moves Deposit, Thick trail and the weights on food and light together', () => {
    // Closed rim: Deposit 5 at Decay 0.3 is a third of the preset, which holds 15.
    const s = scene('closed-rim');
    expect(levelOf(s, 0)).toBeCloseTo(50 / 3, 9);
    expect(fitted(preset('large-holes'), levelOf(s, 0), s.stepOrder)).toMatchObject({
      deposit: 5.5,
      thickTrail: 33, // 96 · 5.5 / 16: the factor that acts after the snap, not a third
      food: 0.35,
      light: 0.35,
    });
  });

  it('is LEVEL in shared cells without a Crowd limit, where the formula says nothing', () => {
    expect(levelOf(scene('dunes'), 0)).toBe(LEVEL);
    expect(levelOf(scene('siege'), 0)).toBeCloseTo(10 / 0.9, 9);
    expect(levelOf(network(), 0)).toBeCloseTo(50, 9);
    expect(levelOf(scene('closed-rim'), 1)).toBe(LEVEL); // no such strain
  });

  it('keeps every value on a slider step and above 0, also at the ends of the range', () => {
    for (const p of STRAIN_PRESETS)
      for (const order of ['move-first', 'sense-first'] as const)
        for (const level of [0.01, 11, 5000]) {
          const st = fitted(p, level, order);
          for (const [k, v] of Object.entries(st)) expect(snap(v, strainSpec[k as StrainKey]), `${p.id} ${k}`).toBe(v);
          expect(Math.min(st.deposit, st.food, st.light), p.id).toBeGreaterThan(0);
        }
  });

  it('gives a preset that senses first more Deposit when its own order moves first, and no other Thick trail', () => {
    const p = preset('coral'); // Decay 0.4: 0.9 / 0.6 times the Deposit
    expect(fitted(p, LEVEL, 'sense-first').deposit).toBe(34); // 22.5 · 1.5 = 33.75
    expect(fitted(p, LEVEL, 'sense-first').thickTrail).toBe(181); // 180 · 34 / 33.75
  });

  it('sets the settings of shared cells to their defaults for one agent per cell', () => {
    const plain = defaultStrain(0);
    const st = fitted(preset('living-net'), LEVEL, 'sense-first');
    for (const k of SHARED_CELL_KEYS) expect(st[k], k).toBe(plain[k]);
  });
});

describe('presetOf', () => {
  it('finds every preset again, alone and beside a strain, at any level and in both orders', () => {
    for (const p of STRAIN_PRESETS)
      for (const stepOrder of ['move-first', 'sense-first'] as const) {
        const s = p.world === 'shared' ? scene('closed-rim', { stepOrder }) : { ...network(), stepOrder };
        const alone = { ...s, strains: takePreset(s, 0, p) };
        expect(presetOf(alone, 0)?.id, p.id).toBe(p.id);
        const pair = { ...s, strains: withPreset(s, p, 'rivals', '#ffffff') };
        expect(presetOf(pair, 1)?.id, p.id).toBe(p.id);
      }
  });

  it('knows the strains of the scenes that are presets, and no other', () => {
    expect(presetOf(scene('closed-rim'), 0)?.id).toBe('closed-rim');
    expect(presetOf(network(), 0)?.id).toBe('living-net');
    expect(presetOf(scene('network'), 0)).toBeUndefined(); // the Jones model
    expect(presetOf(scene('dunes'), 0)).toBeUndefined();
    expect(presetOf(scene('spots', { model: 'extended' }), 0)?.id).toBe('cogwheels'); // Jones 2010, Fig. 16
  });

  it('forgets the name after a change of the behaviour, not of the color, the share or the food', () => {
    const s = scene('closed-rim');
    const st = s.strains[0];
    if (!st) throw new Error('no strain');
    Object.assign(st, { color: '#123456', share: 0.5, food: 0.2 });
    expect(presetOf(s, 0)?.id).toBe('closed-rim');
    for (const patch of [{ sensorAdd: 30.5 }, { deposit: 6 }, { thickTrail: 31 }, { crowdLimit: 63 }])
      expect(presetOf({ ...s, strains: [{ ...st, ...patch }] }, 0), JSON.stringify(patch)).toBeUndefined();
  });
});

describe('the amount', () => {
  it('adds the agents, and shrinks all by one factor above the limit', () => {
    expect(population([1.2, 0.3], 1.7777)).toEqual({ density: 1.5, shares: [1, 0.25], kept: 1 });
    const cut = population([1.2, 0.87], 1.7777);
    expect([cut.density, cut.shares]).toEqual([1.77, [1, 0.7]]); // down, so that it stays below the limit
    expect(cut.kept).toBeCloseTo(1.77 / 2.07, 9);
    expect(population([0.15, 0.3], 0.35)).toMatchObject({ density: 0.35, shares: [0.5, 1] });
  });

  it('reads back the agents of each strain', () => {
    const s = scene('dunes');
    expect(agentsOf(s)).toEqual([2, 2]);
  });
});

describe('a preset in a scene', () => {
  it('stands beside the strains with the relation to each, and leaves the weights between them', () => {
    const s = scene('dunes');
    const [a, b] = s.strains.map((st) => st.attraction);
    const next = withPreset(s, preset('honeycomb'), 'lodger', '#f25f5c');
    expect(next.map((st) => st.attraction.slice(0, 3))).toEqual([
      [a?.[0], a?.[1], 0],
      [b?.[0], b?.[1], 0],
      [-1.5, -1.5, -1], // it flees its own trail
    ]);
    expect(next[2]?.color).toBe('#f25f5c');
    expect(s.strains).toHaveLength(2);
  });

  it('takes the place of a strain, and keeps its color, its share and the weights to and from the others', () => {
    const s = scene('dunes');
    const next = takePreset(s, 1, preset('honeycomb'));
    const [was, now] = [s.strains[1], next[1]];
    expect(now).toMatchObject({ color: was?.color, share: was?.share, sensorOffset: 30, crowdLimit: 16 });
    expect(now?.attraction).toEqual([was?.attraction[0], -1, ...(was?.attraction.slice(2) ?? [])]);
    expect(next[0]).toEqual(s.strains[0]);
  });

  it('has the relation of the tested pair, else Lodger', () => {
    expect(relationFor(preset('soft-net'), 'closed-rim')).toBe('rivals');
    expect(relationFor(preset('coral'), 'closed-rim')).toBe('lodger');
    expect(relationFor(preset('fine-net'), 'network')).toBe('host');
    expect(relationFor(preset('soft-net'), 'siege')).toBe('lodger');
    expect(relationFor(preset('soft-net'), '')).toBe('lodger');
  });
});

describe('the buttons of the matrix', () => {
  const rows = [
    [1, 0.5, 0.25, 0.1],
    [0.5, -1, 0.25, 0.1],
    [0.5, 0.5, 0.7, 0.1],
  ];
  const press = (name: string, n: number) => {
    const r = MATRIX_RELATIONS.find((m) => m.name === name);
    if (!r) throw new Error(`no button ${name}`);
    return relate(rows.slice(0, n), r.weight);
  };

  // ADR 0118, decision 8: a strain that flees its own trail would lose its spots.
  it('change no own weight and no weight of a strain that does not exist', () => {
    for (const { name } of MATRIX_RELATIONS)
      for (const n of [2, 3])
        press(name, n).forEach((row, r) => {
          expect(row[r], `${name} ${n}`).toBe(rows[r]?.[r]);
          expect(row.slice(n), `${name} ${n}`).toEqual(rows[r]?.slice(n));
        });
  });

  it('let A hunt B in a Chase of two, which was the same as Merge', () => {
    const pair = (name: string) => press(name, 2).map((row, r) => row[1 - r]);
    expect(pair('Chase')).toEqual([1.2, -1.5]);
    expect(pair('Merge')).toEqual([1, 1]);
    expect(pair('Ignore')).toEqual([0, 0]);
    expect(pair('Rivals')).toEqual([-1, -1]);
    expect(pair('Neighbours')).toEqual([-0.3, -0.3]);
    // B is the lodger of A, as a new strain is by default.
    expect(pair('Lodger')).toEqual([RELATIONS.lodger.old, RELATIONS.lodger.own]);
  });

  it('let three strains chase in a ring', () => {
    expect(press('Chase', 3).map((row) => row.slice(0, 3))).toEqual([
      [1, 1, -1],
      [-1, -1, 1],
      [1, -1, 0.7],
    ]);
  });

  it('stay in the range of a weight', () => {
    for (const { weight } of MATRIX_RELATIONS)
      for (const row of relate(rows, weight))
        for (const v of row) expect(v >= attractionSpec.min && v <= attractionSpec.max).toBe(true);
  });
});
