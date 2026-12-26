// The circuits with light as the switch (ADR 0122): their tables without slime, and the switches as light on the ground.
// research/light-circuits/circuits.test.ts holds their plans against the layouts that the study counted.
import { describe, expect, it } from 'vitest';
import { fromShape, strokeOn, type EnvEdit } from '../engine/environment';
import { paintReference } from '../engine/paint-reference';
import {
  CIRCUITS,
  circuitOf,
  circuitShapes,
  discsOf,
  flipped,
  isLit,
  keptAtStart,
  keptFor,
  litOn,
  onlySwitches,
  patchAt,
  patchText,
  planOf,
  rowOf,
  rowsOf,
  SIZE,
  startShapes,
  strokesFor,
  type CircuitId,
} from './circuits';
import { presetById, shapeRevision, shapesAt } from './presets';
import { groundOf, misfit } from './wire';

const IDS = Object.keys(CIRCUITS) as CircuitId[];

/** The ground of a circuit in a row, painted as the engine paints a scene. */
function ground(id: CircuitId, row: string) {
  const c = circuitOf(id);
  const [w, h] = planOf(c).lattice;
  const kept = keptFor(c, keptAtStart(c), row);
  const env = new Uint8Array(w * h * 4);
  circuitShapes(c).forEach((shape, i) => {
    const stroke = kept[i] && strokeOn(fromShape(shape, 'box'), w, h);
    if (stroke) paintReference(env, w, h, stroke, 'box');
  });
  return groundOf(env, w, h, discsOf(c, [w, h], 'box'), true);
}

describe.each(IDS)('%s', (id) => {
  const c = circuitOf(id);

  it('lets water reach the lamps of its table in every row', () => {
    for (const row of rowsOf(c)) {
      const g = ground(id, row);
      expect([g.reached, g.fed], row).toEqual([c.table(row), false]);
      expect(misfit(g, c.table(row)), row).toBeUndefined();
    }
  });

  it('starts with a row that lights a lamp, and with the shapes of its scene', () => {
    expect(c.table(c.start)).toContain(true);
    expect(rowOf(c, keptAtStart(c))).toEqual({ row: c.start, whole: true });
    expect(presetById(id)?.env).toEqual(startShapes(c));
    expect(presetById(id)?.settings().lattice).toEqual(planOf(c).lattice);
  });

  it('has one food, the battery, and keeps the old list with a food on every lamp for old links (ADR 0132)', () => {
    const p = presetById(id);
    if (!p) throw new Error('no scene');
    const foods = (list: readonly { kind: string }[] = []) => list.filter((e) => e.kind === 'food').length;
    expect([shapeRevision(p), foods(p.env), foods(shapesAt(p, 1))]).toEqual([1, 1, 1]);
    const [old, now] = [shapesAt(p, 0) ?? [], shapesAt(p, 1) ?? []];
    expect(foods(old)).toBe(1 + c.lamps.length);
    // All else is the same, in the same order: the switches read the light of the patches, which comes first.
    const lamps = old.filter((e) => e.kind === 'food').slice(1);
    expect(old.filter((e) => !lamps.includes(e))).toEqual(now);
    const kept = keptFor(
      c,
      old.map(() => true),
      c.start,
    );
    expect([rowOf(c, kept), onlySwitches(c, kept)]).toEqual([{ row: c.start, whole: true }, true]);
  });

  it('reads every row back from the light that it puts on', () => {
    for (const row of rowsOf(c)) {
      const kept = keptFor(c, keptAtStart(c), row);
      expect(rowOf(c, kept)).toEqual({ row, whole: true });
      expect(onlySwitches(c, kept)).toBe(true);
      // A wall that is gone is a change of the scene, a switch is none.
      expect(onlySwitches(c, kept.with(-1, false))).toBe(false);
    }
  });

  it('finds the light of every patch on the ground', () => {
    for (const row of rowsOf(c)) {
      const wanted = planOf(c).patches.map((p) => Number(isLit(p, row)));
      expect(litOn(c, ground(id, row), 'box'), row).toEqual(wanted);
    }
  });

  it('finds the switch of every patch, with room for a finger', () => {
    planOf(c).patches.forEach((p, i) => {
      expect(patchAt(c, p.at, 0)).toBe(i);
      const beside = p.stroke[1] === p.stroke[3] ? [p.at[0], p.at[1] + 14] : [p.at[0] + 14, p.at[1]];
      expect([patchAt(c, beside as [number, number], 0), patchAt(c, beside as [number, number], 6)]).toEqual([-1, i]);
    });
  });
});

describe('the switches of a circuit', () => {
  const c = circuitOf('stair-light');
  it('say on a patch what the way waits for', () => {
    const [a, notB] = planOf(c).patches;
    if (!a || !notB) throw new Error('no patches');
    expect([patchText(c, a, '10'), patchText(c, a, '00')]).toEqual(['A is on', 'needs A on']);
    expect([patchText(c, notB, '10'), patchText(c, notB, '11')]).toEqual(['B is off', 'needs B off']);
    expect([isLit(a, '10'), isLit(a, '00')]).toEqual([false, true]);
  });
  it('take the side of most patches when the user erased one', () => {
    const adder = circuitOf('adds-0-to-3');
    const kept = keptAtStart(adder);
    for (const position of ['0', '1']) {
      const lit = planOf(adder).patches.findIndex((p) => isLit(p, adder.start) && adder.start[p.input] === position);
      expect(rowOf(adder, kept.with(lit, false)), position).toEqual({ row: adder.start, whole: false });
    }
  });
  it('drop the erase and the light over their own patches, and nothing else', () => {
    const [w, h] = planOf(c).lattice;
    const at = (input: number) => planOf(c).patches.find((p) => p.input === input)?.at ?? [0, 0];
    const stroke = (kind: EnvEdit['kind'], [x, y]: [number, number]): EnvEdit => ({
      kind,
      from: [2 * x - 4, 2 * y],
      to: [2 * x + 4, 2 * y],
      radius: 20,
      grid: [2 * w, 2 * h],
      boundary: 'box',
    });
    const [onA, onB, battery] = [at(0), at(1), planOf(c).battery];
    const strokes = [stroke('erase', onA), stroke('light', onA), stroke('wall', onA), stroke('erase', onB)];
    strokes.push(stroke('erase', battery));
    expect(strokesFor(c, strokes, '10', '00')).toEqual(strokes.slice(2));
    expect(strokesFor(c, strokes, '10', '11')).toEqual(strokes.toSpliced(3, 1));
    expect(strokesFor(c, strokes, '10', '10')).toEqual(strokes);
  });
  it('turn over one at a time', () => {
    expect([flipped('0110', 0), flipped('0110', 3)]).toEqual(['1110', '0111']);
  });
  it('give the result in words', () => {
    const says = (id: CircuitId, row: string, lamps?: boolean[]) => circuitOf(id).says(row, lamps);
    expect(says('stair-light', '10', [true])).toBe('Lamp on');
    expect(says('stair-light', '11', [false])).toBe('Lamp off');
    expect(says('two-of-three', '101', [true])).toBe('2 of 3: go');
    expect(says('two-of-three', '100', [false])).toBe('1 of 3: stop');
    expect(says('one-plus-one', '11', [true, false])).toBe('1 + 1 = 2');
    expect(says('adds-0-to-3', '1111', [true, true, false])).toBe('3 + 3 = 6');
    expect(says('adds-0-to-3', '1111')).toBe('3 + 3 = ?');
    // The words come from the lamps, not from the table: a wrong lamp gives a wrong sum.
    expect(says('one-plus-one', '11', [false, false])).toBe('1 + 1 = 0');
  });
  it('have the sizes that were counted', () => {
    expect(SIZE).toEqual({ width: 22, patch: 44, wall: 2.75, food: 5, light: 13.75, margin: 4 });
  });
});
