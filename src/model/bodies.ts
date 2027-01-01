// The bodies that several scenes share (presets.ts), and those that a scene takes on another model (derive.ts).
import { defaultSettings, defaultStrain, strainLike, type Settings, type Strain } from './params';

export function strains(list: Partial<Strain>[]): Strain[] {
  return list.map((p, i) => ({ ...defaultStrain(i), ...p }));
}

export function settings(patch: Partial<Settings>): Settings {
  return { ...defaultSettings(), seed: (Math.random() * 2 ** 32) >>> 0, ...patch };
}

// Jones' model: Table 1 (p. 134), 15 % of cells with an agent as in Fig. 4 and 5, and his rule of one agent per
// cell (p. 133). Sensor offset and step size are in cells, so the grid sets the scale of the model. The scenes of
// Jones' papers run on the lattice of their figure (ADR 0026) and on the Jones model, which weighs food and a
// repellent as the strain's own trail (ADR 0022, ADR 0044). The app's scenes with these agents set the extended model and a grid of 512 cells on
// the long side, shaped like the screen; so does a scene of Jones on a device that cannot hold its lattice.
export const jones = (patch: Partial<Strain>, extra: Partial<Settings> = {}) =>
  settings({
    resolution: 512,
    density: 0.15,
    collisions: true,
    model: 'jones',
    strains: strains([{ food: patch.attraction?.[0] ?? 1, light: patch.attraction?.[0] ?? 1, ...patch }]),
    ...extra,
  });

// The scenes of Jones 2010 move first, as his scheduler does there (p. 133), and so do Closed rim, whose values were
// found in that order (ADR 0110), and Siege and Living dish, made from it (ADR 0112, ADR 0133). Every other scene and the
// default settings sense first, as Jones 2011 (p. 1350) and his later papers, Fogleman and the code before do (owner,
// 2026-11-12; ADR 0027).
export const jones2010 = (patch: Partial<Strain>, extra: Partial<Settings> = {}) =>
  jones(patch, { stepOrder: 'move-first', ...extra });

/**
 * A colony that forages with the flow in the tubes (ADR 0032): Jones' foraging agent of 2011 with growth and
 * shrinkage, a start on food, the Maze's sensor distance and food weight, and the flow. `rivals`: so many strains like
 * it, each with a colony on a food of its own; each strain flees the trail of the others.
 */
export const forager = (extra: Partial<Settings>, rivals = 1): Settings => {
  const s = jones(
    { sensorAngle: 22.5, rotationAngle: 45, sensorOffset: 7 },
    {
      model: 'extended',
      density: 0.01,
      capacity: 0.25,
      layout: 'food',
      boundary: 'dish',
      foodStrength: 0.03,
      growth: true,
      flow: true,
      ...extra,
    },
  );
  const [first] = s.strains;
  if (!first) return s;
  return { ...s, strains: Array.from({ length: rivals }, (_, i) => (i === 0 ? first : strainLike(first, i))) };
};
