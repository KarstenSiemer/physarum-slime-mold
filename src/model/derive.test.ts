import { describe, expect, it } from 'vitest';
import {
  BYTES_PER_AGENT,
  BYTES_PER_CELL,
  capacityCount,
  estimateBytes,
  flowBytesPerCell,
  slimeBytesPerCell,
} from '../engine/sizing';
import { derive } from './derive';
import {
  constrain,
  JOINED_MODEL,
  longSide,
  offJoined,
  RESOLUTIONS,
  ruleSet,
  RULE_SETS,
  runsAsJones,
  type Settings,
} from './params';
import {
  figureLattice,
  PRESETS,
  presetById,
  shapeRevision,
  shapesAt,
  sourceKind,
  versionFor,
  versionOf,
} from './presets';
import { decodeLink, encodeLink } from './url';

const noSeed = (s: Settings) => ({ ...s, seed: 0 });
const on = (id: string, to: (typeof RULE_SETS)[number]) => {
  const p = presetById(id);
  if (!p) throw new Error(id);
  return versionOf(p, to).settings();
};
/** The whole number of cells lets the shape of a grid move a little. */
const shape = ({ lattice }: Settings) => (lattice ? lattice[0] / lattice[1] : 0);

describe('the version of a scene on each model (ADR 0144)', () => {
  const all = PRESETS.flatMap((p) => RULE_SETS.map((m) => ({ p, m, s: versionOf(p, m).settings() })));

  it('runs on the model, and no rule changes it', () => {
    for (const { p, m, s } of all) {
      const at = `${p.id} on ${m}`;
      expect(ruleSet(s), at).toBe(m);
      expect(constrain(structuredClone(s)), at).toEqual(s);
      if (m === 'joined') expect(offJoined(s), at).toEqual([]);
      if (m === 'jones') expect(runsAsJones(s), at).toBe(true);
    }
  });

  it('keeps the experiment of the scene', () => {
    for (const { p, m, s } of all) {
      const [at, was] = [`${p.id} on ${m}`, p.settings()];
      expect([s.boundary, s.lattice === null], at).toEqual([was.boundary, was.lattice === null]);
      expect(Math.abs(shape(s) / (shape(was) || 1) - (shape(was) ? 1 : 0)), at).toBeLessThan(0.05);
      expect(
        s.strains.map((st) => st.color),
        at,
      ).toEqual(was.strains.slice(0, m === 'jones' ? 1 : undefined).map((st) => st.color));
      // A colony starts on a food. Jones' networks do not grow, so they do not start on a small place.
      const starts = [was.layout, ...(ruleSet(was) === 'joined' ? ['food'] : []), ...(m === 'jones' ? ['mixed'] : [])];
      expect(starts, at).toContain(s.layout);
    }
  });

  it('comes through a link with its name', async () => {
    for (const { p, m, s } of all) {
      const rules = versionFor(p, s, m);
      const revision = shapeRevision(p);
      const shapes = (shapesAt(p, revision) ?? []).map(() => true);
      const drawing = { scene: p.id, revision, origins: s.strains.map((_, i) => i), shapes, strokes: [] };
      const { hash } = await encodeLink(s, { ...drawing, ...(rules && { rules }) });
      const link = await decodeLink(hash);
      expect(link?.settings, `${p.id} on ${m}`).toEqual(s);
      expect(link?.drawing?.rules, `${p.id} on ${m}`).toBe(rules);
      expect(link && versionFor(p, link.settings, link.drawing?.rules), `${p.id} on ${m}`).toBe(
        m === ruleSet(p.settings()) ? undefined : m,
      );
    }
  }, 20_000);

  // A device that names no memory has a budget of 512 MiB (memoryBudget()).
  it('fits into 512 MiB when the app made it for Slime mold', () => {
    for (const { p, m, s } of all.filter((v) => v.m === 'joined' && ruleSet(v.p.settings()) !== 'joined')) {
      const [w, h] = s.lattice ?? [s.resolution, s.resolution];
      const bytes = BYTES_PER_CELL + flowBytesPerCell(s) + slimeBytesPerCell(s);
      const all = estimateBytes(w, h, capacityCount(s, w, h), bytes, BYTES_PER_AGENT);
      expect(all / 2 ** 20, `${p.id} on ${m}`).toBeLessThanOrEqual(512);
      expect(longSide(s), p.id).toBeGreaterThanOrEqual(704);
    }
  });

  it('has the agents, the values and the scale of the model', () => {
    const gate = on('gate-or-and', 'joined');
    expect(gate.strains).toHaveLength(2);
    for (const st of gate.strains) expect(st).toMatchObject(JOINED_MODEL.agent);
    expect(gate).toMatchObject({ ...JOINED_MODEL.fixed, density: 1.2, capacity: 1.68, foodStrength: 0.03 });
    // Twice the cells along each side, 768 at least, and not more than the strains allow.
    expect(['y-maze', 'food-ring', 'tokyo', 'siege'].map((id) => longSide(on(id, 'joined')))).toEqual([
      768,
      768,
      longSide(on('tokyo', 'joined')),
      704,
    ]);
  });

  it('on Extended runs a scene of Jones with the same values', () => {
    for (const id of ['network', 'spots', 'wound', 'shortest-path'])
      expect(noSeed(on(id, 'extended')), id).toEqual({ ...noSeed(on(id, 'jones')), model: 'extended' });
    // Only the Jones model has a larger mean window.
    expect([on('voronoi', 'jones').meanWindow, on('voronoi', 'extended').meanWindow]).toEqual([5, 3]);
  });

  // Steps of 0.3 cells and many agents in a cell give only small grains under the rule of one agent per cell.
  it('gives scenes of shared cells whole steps and one agent per cell on Jones', () => {
    for (const { p, m, s } of all.filter((v) => v.m !== 'joined')) {
      const was = p.settings();
      if (was.collisions || (m === 'extended' && ruleSet(was) === 'extended')) continue;
      expect([s.collisions, s.strains[0]?.stepSize], `${p.id} on ${m}`).toEqual([true, 1]);
    }
    // A colony grows where there is food. Without food the agents make a net: they need room for it from the start.
    expect(on('living-dish', 'jones')).toMatchObject({ growth: true, layout: 'food', lattice: [448, 448] });
    expect(on('living-dish', 'extended')).toMatchObject({ growth: true, flow: true, layout: 'food' });
    expect(on('closed-rim', 'jones')).toMatchObject({
      growth: false,
      density: 0.15,
      layout: 'mixed',
      lattice: [512, 512],
    });
  });

  // The panel and the links know only the sizes of RESOLUTIONS: a link with another one opens on 1,536 cells.
  it('takes a size of the panel for a grid shaped like the screen', () => {
    const maze = presetById('maze')?.settings();
    if (!maze) throw new Error('no Maze');
    for (const from of RULE_SETS)
      for (const resolution of RESOLUTIONS)
        for (const to of RULE_SETS)
          for (const food of [true, false]) {
            const s = derive({ ...derive(maze, from, true), resolution }, to, food);
            expect(RESOLUTIONS, `${from} ${resolution} to ${to}`).toContain(s.resolution);
          }
    expect(derive(derive(maze, 'joined', true), 'extended', true).resolution).toBe(512);
  });

  it('takes the settings of before a move first, and the nearest ones for the third model', () => {
    const [today, before] = ['living-dish', 'shortest-path'].map(presetById);
    if (!today || !before) throw new Error('a scene is gone');
    const moved = { ...today, earlier: { jones: before.settings } };
    expect(versionOf(moved, 'joined').derived).toBeUndefined();
    expect(versionOf(moved, 'jones').derived).toBeUndefined();
    expect(noSeed(versionOf(moved, 'jones').settings())).toEqual(noSeed(before.settings()));
    const third = versionOf(moved, 'extended');
    expect([third.derived, noSeed(third.settings())]).toEqual([
      true,
      { ...noSeed(before.settings()), model: 'extended' },
    ]);
  });

  it('is no figure of a paper when the app made it', () => {
    const p = presetById('network');
    if (!p) throw new Error('no scene');
    expect(sourceKind(p)).toBe('jones');
    expect([figureLattice(p), figureLattice(versionOf(p, 'joined'))]).toEqual([true, false]);
  });

  it('comes back as it is on its own model', () => {
    const s = on('maze', 'extended');
    expect(derive(s, 'extended', true)).toBe(s);
  });
});
