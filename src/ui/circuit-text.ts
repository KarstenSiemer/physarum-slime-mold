import type { Phase } from '../model/wire';

/** The words of a phase on the picture and on the card (ADR 0122). */
export const PHASES: Readonly<Record<Phase, string>> = {
  growing: 'Growing',
  switching: 'Switching',
  healing: 'Healing',
  right: '✓ Right',
  wrong: 'Wrong',
};

/** The halo of a lamp from its middle to its edge: the share of the radius and the color. */
export const HALO: readonly (readonly [number, string])[] = [
  [0, 'rgba(255, 224, 140, 0.95)'],
  [0.2, 'rgba(255, 206, 104, 0.72)'],
  [0.45, 'rgba(255, 178, 66, 0.3)'],
  [1, 'rgba(255, 160, 40, 0)'],
];
