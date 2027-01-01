// The two rules of ADR 0132 for the scenes with light switches: Light shuts the way (`lightShuts`) and the supply from
// the foods (`supplyReach`). Both are inventions of this app, for the extended model, and off by default. This file
// holds when each one runs, the lines of the shaders that it needs, and the numbers of the supply.
//
// Light shuts the way: a cell whose light byte is at least 128 works as a wall for moves, births, respawns and tools
// (`//#if SHUT` in agents.wgsl and growth.wgsl; `SHUT` in the GLSL). The sensors read over it as before.
//
// The supply: every cell holds R, the part of the reach that is left, 0 to 1 (`//#if SUPPLY`). flow.wgsl `supply` writes
// it into the lane w of the flow memory, agents.wgsl and growth.wgsl read it. Plasm with R = 0 is cut off: it starves.
// A wall stops the supply, and with Light shuts the way a lit cell does too: without that a hop of 3 cells would jump
// over a line of light that is one or two cells wide.
import type { Settings } from '../model/params';
import { flowOn } from './flow';

/** Whether a lit cell shuts the way (ADR 0132): the setting, in the extended model only. */
export const lightShutsOn = (s: Pick<Settings, 'lightShuts' | 'model'>) => s.lightShuts && s.model === 'extended';

/** Whether the supply from the foods runs (ADR 0132): a reach of at least one cell, while the flow runs. */
export const supplyOn = (s: Pick<Settings, 'supplyReach' | 'flow' | 'model'>) => flowOn(s) && s.supplyReach >= 1;

/** The lines of the agent passes and of growth that the settings need for these rules (variant.ts), none by default. */
export const doorRules = (s: Pick<Settings, 'lightShuts' | 'supplyReach' | 'flow' | 'model'>): DoorRule[] => [
  ...(lightShutsOn(s) ? (['SHUT'] as const) : []),
  ...(supplyOn(s) ? (['SUPPLY'] as const) : []),
];
export type DoorRule = 'SHUT' | 'SUPPLY';

/** The lines of the update of the flow for the supply: with Light shuts the way a lit cell passes no supply on. */
export const supplyRules = (s: Parameters<typeof doorRules>[0]): DoorRule[] => (supplyOn(s) ? doorRules(s) : []);

/**
 * The numbers of the supply, the same in flow.wgsl and flow.frag (supply.test.ts compares them).
 * - `hop`: the supply goes this many cells far in a step. With 3 it goes through the plasm as fast as the slime grows.
 * - `thinLoss`: the part of the full supply that a hop onto thin trail costs. Three such hops end it. So a trail that
 *   fades, where no agent walks any more, passes nothing on.
 * - `noPlasm`: a cell with less trail than this part of the low level of a tube holds no plasm and no supply.
 * - `thin`: below this part of the full level of a tube the trail is thin.
 */
export const SUPPLY = { hop: 3, thinLoss: 0.37, noPlasm: 0.45, thin: 0.4 } as const;

/** The part of the full supply that a hop over thick trail costs (P.electrode.z); 0 while the rule is off. */
export const supplyLoss = (s: Pick<Settings, 'supplyReach' | 'flow' | 'model'>) =>
  supplyOn(s) ? SUPPLY.hop / s.supplyReach : 0;

/** The supply of a cell from the lane w of its flow memory (common.wgsl supplyOf()): 1 for a role and for no value yet. */
export const supplyOf = (w: number) => (w >= 0 ? 1 : -1 - w);
/**
 * With the joined rules (ADR 0143) the lane w below 0 is −1 − R − 2 S: R the supply, and S the smell of new food, a whole number
 * from 0 to 1,000. smellOf() gives S and supplyIn() gives R (flow.wgsl). A float32 holds both: R in steps of 2^-13 beside S = 1,000.
 */
export const smellOf = (w: number) => (w >= 0 ? 0 : Math.floor((-1 - w) / 2));
export const supplyIn = (w: number) => (w >= 0 ? 1 : -1 - w - 2 * smellOf(w));
