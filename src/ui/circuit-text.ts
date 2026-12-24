import type { Phase } from '../model/wire';

/** The words of a phase on the picture and on the card (ADR 0122). */
export const PHASES: Readonly<Record<Phase, string>> = {
  growing: 'Growing',
  switching: 'Switching',
  healing: 'Healing',
  right: '✓ Right',
  wrong: 'Wrong',
};
