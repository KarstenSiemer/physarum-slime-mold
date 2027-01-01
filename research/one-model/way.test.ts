// The scenes of Slime mold run what the runs measured (ADR 0147), and their Supply reach is longer than every way of their plan.
import { describe, expect, it } from 'vitest';
import { longSide, ruleSet } from '../../src/model/params';
import { PRESETS, versionOf, type Preset } from '../../src/model/presets';
import { buildWorld, geodesic } from '../flow/prototype/world.ts';
import { joined } from './joined.ts';

const scenes = PRESETS.filter((p) => ruleSet(p.settings()) === 'joined');
/** The longest way from the start of the colony to an open cell. A sheet over all has the same ways, counted from a food. */
function longestWay({ env = [], settings }: Preset) {
  const { lattice, boundary } = settings();
  if (!lattice) throw new Error('no lattice');
  const [w, h] = lattice;
  const start = env.find((e) => e.kind === 'start');
  const world = buildWorld(w, h, boundary, env);
  const from = start ? buildWorld(w, h, boundary, [{ ...start, kind: 'food' }]).sites[0] : world.sites[0];
  if (!from) throw new Error('no start');
  const dist = geodesic(world, [Math.floor(from.y) * w + Math.floor(from.x)]);
  return dist.reduce((most, v) => (Number.isFinite(v) && v > most ? v : most), 0);
}

describe('a scene on Slime mold', () => {
  it('is one of the 25 that ADR 0147 and ADR 0149 name', () => {
    expect(scenes.map((p) => p.id).sort()).toMatchInlineSnapshot(`
      [
        "city-beijing",
        "city-berlin",
        "city-london",
        "city-madrid",
        "city-moscow",
        "city-paris",
        "city-rome",
        "city-seoul",
        "corn-maze",
        "country-germany",
        "country-usa",
        "food-ring",
        "foraging-maze",
        "light",
        "living-dish",
        "maze",
        "shortest-path",
        "shrinking",
        "slime-everywhere",
        "snail-maze",
        "steiner",
        "tokyo",
        "y-maze",
        "y-maze-blank",
        "y-maze-both",
      ]
    `);
  });

  it.each(scenes)('$id runs the settings that were measured', (p) => {
    const { settings } = joined(p.id);
    expect({ ...p.settings(), seed: 0 }).toEqual({ ...settings, seed: 0, speed: p.settings().speed });
  });

  it.each(scenes)('$id has a Supply reach beyond its longest way', (p) => {
    const s = p.settings();
    expect(s.supplyReach).toBeGreaterThanOrEqual(1.35 * longestWay(p));
    expect(longSide(s)).toBeLessThanOrEqual(1183);
  });

  // The app makes the settings of the others for this model (ADR 0144). The rule for the reach needs the way of a plan by
  // hand (moved() in presets.ts), so a scene whose way is too long has to get one too.
  const made = PRESETS.filter((p) => !scenes.includes(p) && p.env?.some((e) => e.kind === 'food'));
  it.each(made)('$id has such a reach in the version that the app makes', (p) => {
    const version = versionOf(p, 'joined');
    expect(version.settings().supplyReach).toBeGreaterThanOrEqual(1.35 * longestWay(version));
  });
});
