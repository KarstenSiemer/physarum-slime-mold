// The joined rules of the body (ADR 0133): agents share cells as in the scene Closed rim, and the colony grows and has
// flow in its tubes. The setting Growth on the trail (`trailGrowth`) turns on five rules together, because they were
// measured as one set. They run only with a Supply reach. This file holds when they run and their numbers; agent-rules.ts
// names their lines in the shaders.
//
// 1. Growth on the trail (`//#if TRAIL` in agents.wgsl; `TRAIL` in the GLSL): a dead agent draws a random cell in each
//    step, and it comes to life there where its strain has trail and the ground is not starved.
// 2. The way back (`//#if BACK`): plasm that starves streams up the supply through its tube (supply.ts), and it comes to
//    life again where flow passes.
// 3. Starvation with half the chance of before (flow.ts packFlow()).
// 4. Rest (`update` in flow.wgsl): while no flux runs between foods, a tube takes back the flow memory of fresh ground. So
//    a net without foods, or with one, does not starve, and it thins slowly when foods come back.
// 5. Empty tubes close (ADR 0143; `//#if BACK`): an agent does not step from ground that is not starved into a tube that is.
//    And the flow memory follows the flux at a slower rate (flow.ts packFlow()), also in rule 4.
// 6. A flux with inertia (ADR 0143; `//#if JOINED` in flow.wgsl): the solver keeps the flux of every edge from step to step,
//    always over 8 neighbours, and only the blocks near a tube work.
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
 * - `closed`: below this flow memory a tube is closed for agents from outside, the level at which its ground counts as
 *   starved (flow.ts FLOW.half).
 * - `rate`: the flow memory follows the flux at this rate per step, in place of FLOW.rate. A tube without flux falls from
 *   the memory of fresh ground to `closed` after 7,500 steps, 4.2 h. This app chose the value; no source gives it.
 * - `base`: the conductivity of a tube without flow memory, in place of the setting Base conductance. The setting keeps its
 *   value, so no link and no text changes. The value was fitted.
 * - `carry`: how slowly a flux follows the pressure. In an iteration the flux q of an edge with the conductance g goes to
 *   (r q + carry g Δp) / (r + carry), r the root of g. At rest q = g Δp, as in the other models. `relax`: the pressure of a
 *   cell moves by the flux that is missing in it, over relax · carry · the sum of r over its edges. Both are numerics.
 */
export const JOINED = {
  death: 0.01,
  least: 0.45,
  most: 18,
  alive: 0.01,
  ahead: 6,
  ways: 8,
  closed: 0.01,
  rate: 0.0004,
  base: 0.005,
  carry: 0.002,
  relax: 0.56,
} as const;

type Grows = Pick<Settings, 'trailGrowth' | 'flow' | 'model' | 'collisions'>;

/**
 * Whether settings ask for the joined rules: Growth on the trail, with the flow and where agents share cells (the extended
 * model only). params.ts constrain() gives such settings a Supply reach.
 */
export const growsOnTrail = (s: Grows) => s.flow && sharesCells(s) && s.trailGrowth > 0;

/** Whether the joined rules run. All of them need the supply from the foods (supply.ts supplyOn(), ADR 0143). */
export const joinedOn = (s: Grows & Pick<Settings, 'supplyReach'>) => growsOnTrail(s) && s.supplyReach >= 1;
