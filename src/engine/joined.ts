// The joined rules of the body (ADR 0133): agents share cells as in the scene Closed rim, and the colony grows and has
// flow in its tubes. The setting Growth on the trail (`trailGrowth`) turns on four rules together, because they were
// measured as one set. This file holds when they run and their numbers; agent-rules.ts names their lines in the shaders.
//
// 1. Growth on the trail (`//#if TRAIL` in agents.wgsl; `TRAIL` in the GLSL): a dead agent draws a random cell in each
//    step, and it comes to life there where its strain has trail and the ground is not starved.
// 2. The way back (`//#if BACK`): plasm that starves streams up the supply through its tube, and it comes to life again
//    where flow passes. It needs the supply from the foods (supply.ts).
// 3. Starvation with half the chance of before (flow.ts packFlow()).
// 4. Rest (`update` in flow.wgsl): while no flux runs between foods, a tube takes back the flow memory of fresh ground. So
//    a net without foods, or with one, does not starve, and it thins slowly when foods come back.
//
// flow.ts reads this file, so it imports nothing of the engine.
import { sharesCells, type Settings } from '../model/params';

/**
 * The numbers of the rules, the same in agents.wgsl and tools.glsl (joined.test.ts compares them).
 * - `death`: the chance per step that an agent on starved ground dies, in place of FLOW.death.
 * - `least`, `most`: the trail on which an agent comes to life, in low levels of a tube of its strain (flow.ts
 *   trailLevels()). Thinner trail is no plasm, and thicker trail has plasm enough.
 * - `alive`: an agent on its way back comes to life from this flow memory on.
 * - `ahead`, `ways`: a step of the way back is `ahead` cells long and goes in one of `ways` directions.
 */
export const JOINED = { death: 0.01, least: 0.45, most: 18, alive: 0.01, ahead: 6, ways: 8 } as const;

/** Whether the joined rules run: the setting, with the flow and where agents share cells (the extended model only). */
export const joinedOn = (s: Pick<Settings, 'trailGrowth' | 'flow' | 'model' | 'collisions'>) =>
  s.flow && sharesCells(s) && s.trailGrowth > 0;
