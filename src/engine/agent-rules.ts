// The lines of the agent passes that the settings need (shaders/variant.ts; `#define`s in the GLSL), beside those of the
// flow, the territory and thick trail.
import type { Settings } from '../model/params';
import { joinedOn } from './joined';
import { repelsOn } from './repel';
import { doorRules, supplyOn, type DoorRule } from './supply';

export type AgentRule = DoorRule | 'TRAIL' | 'BACK' | 'REPEL';

/**
 * None by default: the rules of the light switches (ADR 0132), the joined rules (ADR 0133), of which the way back needs the
 * supply, and the sensors that flee slime (ADR 0134). The other passes know only the rules of supply.ts.
 */
export const agentRules = (
  s: Pick<
    Settings,
    'lightShuts' | 'supplyReach' | 'trailGrowth' | 'slimeRepels' | 'slimeLife' | 'flow' | 'model' | 'collisions'
  >,
): AgentRule[] => [
  ...doorRules(s),
  ...(joinedOn(s) ? (['TRAIL'] as const) : []),
  ...(joinedOn(s) && supplyOn(s) ? (['BACK'] as const) : []),
  ...(repelsOn(s) ? (['REPEL'] as const) : []),
];
