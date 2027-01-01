import type { Settings } from '../../src/model/params';
import { presetById } from '../../src/model/presets';

/** Four strains of Closed rim in one dish: they branch into a very fine net (the owner, 2026-12-31). */
export function rivals(): Partial<Settings> {
  const one = presetById('closed-rim')?.settings().strains[0];
  if (!one) throw new Error('no scene closed-rim');
  const colors = ['#ff5a36', '#35c4ff', '#ffc53d', '#7dff6a'];
  return {
    boundary: 'dish',
    layout: 'colonies',
    strains: colors.map((color, i) => ({ ...one, color, attraction: colors.map((_, j) => (i === j ? 1 : -1)) })),
  };
}
