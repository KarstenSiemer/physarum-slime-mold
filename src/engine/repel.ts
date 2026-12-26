// Slime repels (ADR 0134): every cell with slime (slime.ts) gives off a repellent, the sensors of every strain flee it, and
// it spreads. So a colony turns to fresh ground first, as the real slime mold does (Reid et al. 2012). One field for all
// strains, as the slime itself. The pass is shaders/repel.wgsl and gl/glsl/repel.frag; repel-reference.ts mirrors it on
// the CPU for the tests. The field has a pass and textures of its own, so the scent, covered food and the light stay as they are.
import type { Settings } from '../model/params';
import { slimeSteps } from './slime';

/**
 * - `decay`: the share of the repellent that is lost in a step. With it the field reaches about sqrt(1 / (3 · decay)) = 6
 *   cells beyond an edge of the slime, and far inside the slime it holds the source over the decay.
 * - `grain`: every value of the field is a whole number of 1 / grain. So a field that is even stays even to the last bit.
 *   Without it the rounding of the sum of 9 cells leaves tiny slopes, and the sensors follow every slope, however small.
 */
export const REPEL = { decay: 0.01, grain: 4096 } as const;

/** Whether slime repels: the setting, while the model has slime (slimeSteps()), with one or several agents per cell. */
export const repelsOn = (s: Pick<Settings, 'slimeRepels' | 'slimeLife' | 'model'>) =>
  slimeSteps(s) > 0 && s.slimeRepels > 0;

/** What a cell with slime gives off in a step, in grains (P.slime.y): at least one while the rule is on, else 0. */
export const repelGrains = (s: Parameters<typeof repelsOn>[0]) =>
  repelsOn(s) ? Math.max(1, Math.round(s.slimeRepels * REPEL.grain)) : 0;
