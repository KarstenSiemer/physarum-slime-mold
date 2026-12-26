// The slime gate OR and AND (ADR 0121): the scene is the one that research/circuits measured, the start spots are the
// inputs, and a run is judged at step 8,000.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  foodDiscs,
  foodsLeft,
  gateShapes,
  inputsOf,
  MEASURED,
  ON_FOOD,
  onlyInputs,
  outputsOf,
  READY,
  ROWS,
  verdictOf,
  WANTED,
  withInputs,
  type Bits,
} from './gate';
import { packDrawing, unpackDrawing, type Drawing } from './link';
import type { Settings } from './params';
import { figureLead, presetById, PRESETS, sourceText, type EnvShape, type Preset } from './presets';

interface Study {
  settings: Settings;
  foods: { OR: number[]; AND: number[] };
  reading: { step: number; rule: string; want: Partial<Record<Bits, Bits>> };
  env: Record<'01' | '10' | '11', EnvShape[]>;
}
const study = JSON.parse(readFileSync('research/circuits/app/gate.json', 'utf8')) as Study;
const scene = (): Preset => {
  const p = presetById('gate-or-and');
  if (!p?.gate || !p.env) throw new Error('no gate');
  return p;
};
const all = gateShapes().map(() => true);
/** The start spots of the first `strains` strains as Engine.seedAtFood() takes them: the first ones of the list. */
const starts = (kept: readonly boolean[], strains = 2) =>
  gateShapes()
    .filter((e, i) => kept[i] && e.kind === 'start')
    .slice(0, strains);

describe('the scene of the slime gate', () => {
  it('has the settings and the shapes that the study measured', () => {
    const p = scene();
    // The settings of ADR 0132, ADR 0133 and ADR 0134 came later. They are at their defaults here.
    const later = { lightShuts: false, flowFull: 1, supplyReach: 0, trailGrowth: 0, slimeRepels: 0 };
    expect({ ...p.settings(), seed: study.settings.seed }).toEqual({ ...study.settings, ...later });
    expect(p.env).toEqual(gateShapes());
    for (const row of ['01', '10', '11'] as const)
      expect([...starts(withInputs(all, row)), ...gateShapes().filter((e) => e.kind !== 'start')], row).toEqual(
        study.env[row],
      );
    expect([READY, study.reading.rule]).toEqual([study.reading.step, expect.stringContaining(`at least ${ON_FOOD} `)]);
    expect(WANTED).toEqual({ '00': '00', ...study.reading.want });
    expect(
      foodDiscs([576, 224], 'box').map(({ x, y, r }) => [x, y, r].map((v) => Math.round(v * 1000) / 1000)),
    ).toEqual([study.foods.OR, study.foods.AND]);
  });

  it('gives the counts of the study in its texts', () => {
    const p = scene();
    // The table of the final runs: backend, row, step, right runs, runs. The study and its second count have new seeds.
    const rows = readFileSync('research/circuits/app/counts.tsv', 'utf8')
      .trim()
      .split('\n')
      .slice(1)
      .map((line) => line.split('\t'));
    const count = (backend: string, row: string, step: number) => {
      const of = rows.filter((r) => r[1] === backend && r[2] === row && Number(r[3]) === step);
      return [4, 5].map((k) => of.reduce((sum, r) => sum + Number(r[k]), 0));
    };
    for (const row of ['01', '10', '11']) {
      expect(count('webgpu', row, READY), row).toEqual([MEASURED.webgpu, MEASURED.webgpu]);
      expect(count('webgl2', row, READY), row).toEqual([MEASURED.webgl2, MEASURED.webgl2]);
    }
    for (const [step, right] of Object.entries(MEASURED.slow)) {
      const second = rows.find((r) => r[0] === 'second' && r[1] === 'webgpu' && r[2] === '11' && r[3] === step);
      expect(second?.slice(4, 6).map(Number), step).toEqual([right, MEASURED.of]);
    }
    for (const backend of ['webgpu', 'webgl2'] as const) {
      const [a, b] = [count(backend, '01', 16_000), count(backend, '10', 16_000)];
      const [right, of] = [0, 1].map((k) => (a[k] ?? 0) + (b[k] ?? 0));
      expect({ wrong: (of ?? 0) - (right ?? 0), of }, backend).toEqual(MEASURED.late[backend]);
    }
    expect(p.about).toContain(`${MEASURED.webgpu} of ${MEASURED.webgpu} runs on WebGPU`);
    expect(p.about).toContain(`${MEASURED.webgl2} of ${MEASURED.webgl2} on WebGL2`);
    expect(p.about).toContain(`about ${Math.round(READY / p.settings().speed)} seconds at Speed ${p.settings().speed}`);
    // It runs on a GPU: it does not claim to work without electricity.
    expect(p.about).toContain('the colonies of this simulation compute by growing');
    expect(p.why).toMatch(/^The layout and the weights are our own, tuned by hand/);
    expect(p.watch).toContain('up to about step 5,000 it often shows OR alone, which is wrong');
    expect(sourceText(p)).toContain('arXiv:1005.2303');
    expect(p.figure?.href).toBe('https://arxiv.org/pdf/1005.2303');
    // The figure shows another plan, so the card does not call it the result of the scene.
    expect(PRESETS.filter((x) => figureLead(x) !== 'The result in the paper')).toEqual([p]);
  });
});

describe('the inputs of the slime gate', () => {
  it('go to the start spots and back, and an input that is off keeps the place of its strain', () => {
    expect(inputsOf(all)).toBe('11');
    for (const row of ROWS) {
      const kept = withInputs(all, row);
      expect(inputsOf(kept), row).toBe(row);
      expect(onlyInputs(kept), row).toBe(true);
      // Strain A always has a spot, so strain B never moves to the spot of x (Engine.seedAtFood()).
      const [x, y] = starts(kept);
      expect([x?.at, y?.at], row).toEqual([
        row.startsWith('1') ? [-0.722222, 0.107143] : [9, 9],
        row.endsWith('1') ? [0.722222, 0.107143] : [9, 9],
      ]);
      // From any row to any other.
      for (const next of ROWS) expect(inputsOf(withInputs(kept, next)), `${row} to ${next}`).toBe(next);
    }
  });

  it('give a strain C or D that the user adds no spot of x or y', () => {
    // Before, strain C started as y in the row 10, while the card said y = 0 (review of 2026-12-24).
    for (const row of ROWS)
      for (const strains of [3, 4])
        expect(
          starts(withInputs(all, row), strains)
            .slice(2)
            .every((e) => e.at[0] === 9),
          `${row}, ${strains} strains`,
        ).toBe(true);
  });

  it('are in a link, with the bits of the shapes alone', () => {
    for (const row of ROWS) {
      const d: Drawing = {
        scene: scene().id,
        revision: 0,
        origins: [0, 1],
        shapes: withInputs(all, row),
        strokes: [],
      };
      const bytes = packDrawing(d);
      expect(bytes && unpackDrawing(bytes), row).toEqual(d);
    }
  });

  it('are off after a Clear, and a wall or a food that is gone is a change of the scene', () => {
    const none = all.map(() => false);
    expect([inputsOf(none), foodsLeft(none), onlyInputs(none)]).toEqual(['00', false, false]);
    // The switches bring the starts back, not the walls.
    expect(withInputs(none, '10').filter(Boolean)).toHaveLength(3);
    const without = (i: number) => all.map((_, k) => k !== i);
    const kinds = gateShapes().map((e) => e.kind);
    for (const [i, kind] of kinds.entries()) {
      if (kind === 'start') continue;
      expect(onlyInputs(without(i)), String(i)).toBe(false);
      expect(foodsLeft(without(i)), String(i)).toBe(kind === 'wall');
    }
    expect(kinds.slice(0, 8)).toEqual(['start', 'start', 'start', 'start', 'start', 'food', 'food', 'wall']);
  });
});

describe('the verdict of the slime gate', () => {
  it('reads an output as on from 10 living agents on', () => {
    expect(outputsOf([10, 9])).toBe('10');
    expect(outputsOf([9, 10])).toBe('01');
    expect(outputsOf([0, 0])).toBe('00');
    expect(outputsOf([177, 73])).toBe('11');
  });

  it('gives none before step 8,000, whatever the outputs show', () => {
    for (const row of ROWS)
      for (const onFood of [
        [0, 0],
        [100, 0],
        [100, 100],
      ])
        expect(verdictOf(row, READY - 1, onFood), row).toBe('growing');
  });

  it('compares the outputs with the row from step 8,000 on', () => {
    const right: Record<Bits, number[]> = { '00': [0, 0], '01': [100, 0], '10': [100, 0], '11': [100, 100] };
    for (const row of ROWS)
      for (const seen of ROWS)
        expect(verdictOf(row, READY, right[seen]), `${row} shows ${seen}`).toBe(
          outputsOf(right[seen]) === WANTED[row] ? 'right' : 'wrong',
        );
    // OR alone is the early answer of the row with both inputs: wrong there, right with one input.
    expect(verdictOf('11', READY, [100, 0])).toBe('wrong');
    expect(verdictOf('01', READY, [100, 0])).toBe('right');
    expect(verdictOf('10', READY, [0, 100])).toBe('wrong');
    expect(verdictOf('11', 2 * READY, [100, 100])).toBe('right');
  });
});
