// The joined rules of the body (ADR 0133): agents share cells as in the scene Closed rim, and the colony grows and has
// flow in its tubes. The setting Growth on the trail (`trailGrowth`) turns on nine rules together, because they were
// measured as one set. They run only with a Supply reach. This file holds when they run and their numbers; agent-rules.ts
// names their lines in the shaders.
//
// 1. Growth on the trail (`//#if TRAIL` in agents.wgsl; `TRAIL` in the GLSL): a dead agent draws a random cell in each
//    step, and it comes to life there where its strain has trail and the ground is not starved.
// 2. The way back (`//#if BACK`): plasm that starves streams up the supply through its tube (supply.ts), and it comes to
//    life again where flow passes, or on food. Where no way leads on, it waits (ADR 0143).
// 3. Starvation with half the chance of before (flow.ts packFlow()).
// 4. Rest (`update` in flow.wgsl): while no flux runs between foods, a tube takes back the flow memory of fresh ground. So
//    a net without foods, or with one, does not starve, and it thins slowly when foods come back.
// 5. Empty tubes close (ADR 0143; `//#if BACK`): the less flow memory a starved tube has left, the fewer agents step from ground
//    that is not starved into it, and the less trail they lay in it. And the flow memory follows the flux at a slower rate
//    (flow.ts packFlow()), also in rule 4.
// 6. A flux with inertia (ADR 0143; `//#if JOINED` in flow.wgsl): the solver keeps the flux of every edge from step to step,
//    always over 8 neighbours, and only the blocks near a tube work.
// 7. The wall of a tube (ADR 0143; `//#if JOINED` in `update` of flow.wgsl): it follows the shear of the flow, a thicker tube
//    conducts more, each tube that goes leaves the mark, and the wall gets older (wallAge()). Plasm in a tube with an old
//    wall looks less far ahead (`//#if BACK` in agents.wgsl). The wall of a thick tube holds its plasm (`//#if BACK`).
// 8. New food smells (ADR 0143; `smells` in flow.wgsl): a food that the strain does not hold smells through the open ground, and
//    the tubes pass the news on. Where plasm smells it best it is a front, which takes flux. So a new arm grows there. The
//    sensors read the smell, closed tubes let plasm in toward the food, and the arm has a wall from its first step on.
// 9. Covered food gives off less scent (ADR 0153; `COVERED` in diffuse.wgsl and diffuse.frag): a food cell with plasm beside it gives
//    off `covered` of its scent. So a food that the colony holds pulls in no more plasm.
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
 * - `closed`: below this flow memory D a tube starves and contracts, the level at which its ground counts as starved (flow.ts
 *   FLOW.half). An agent from outside enters it with the chance D / `closed`, and a step into it lays its trail with that
 *   chance. The straight line is a guess.
 * - `rate`: the flow memory follows the flux at this rate per step, in place of FLOW.rate. A tube without flux falls from
 *   the memory of fresh ground to `closed` after 7,500 steps, 4.2 h. This app chose the value; no source gives it.
 * - `base`: the conductivity of a tube without flow memory, in place of the setting Base conductance. The setting keeps its
 *   value, so no link and no text changes. The value was fitted.
 * - `carry`: how slowly a flux follows the pressure. In an iteration the flux q of an edge with the conductance g goes to
 *   (r q + c g Δp) / (r + c), r the root of g and c = carry · (1 + damp · r). At rest q = g Δp, as in the other models. `damp`
 *   lets the flux of a thick tube stop swinging soon (ADR 0151). `relax`: the pressure of a cell moves by the flux that is missing in
 *   it, over relax · carry · the sum of r + damp · r² over its edges. `iterations`: so many in a step, a multiple of 4, since a pass
 *   makes two and the first of the two copies holds the state after the step. All four are numerics.
 * - `shear`, `shearMost`: the flow memory D of a tube goes to Q² / (shear² √D), Q² the mean over two lanes (flow.ts settledLanes()), `shearMost` at
 *   most. A wall that grows with the square of the shear gives this form (Marbach et al. 2023, Eq. 1), and at rest D goes with
 *   Q^(4/3). The level `shear` was fitted. The limit is numerics: it keeps D in the range of the solver.
 * - `thickTrail`, `thickLeast`, `thickLag`: a tube conducts in proportion to its thickness h. h goes at `thickLag` per step to
 *   the square of trail / `thickTrail`, from `thickLeast` to 1. A tube with more plasm conducts more (Poiseuille). All three
 *   numbers were fitted.
 * - `wallTicks`, `wallEvery`: the wall is old after `wallTicks` ticks of `wallEvery` steps: 1,500 steps, 50 minutes (Schenz 2018).
 * - `wallAdd`: in a tube with an old wall Extra sensor distance is this at most. An invention, the number and the rule.
 * - `holdFrom`, `holdShare`, `leave`: from a tube of a thickness h above `holdFrom` an agent steps into a tube with less than
 *   `holdShare` times h only with the chance `leave`. A tube of the organism has a wall of gel around its stream. That it holds
 *   the plasm in this form, and the three numbers, are inventions.
 * - `smell`, `smellLoss`, `smellGrow`: a food that the strain does not hold smells with up to `smell` at its middle. The smell
 *   loses `smellLoss` per hop of the supply (3 cells), so it reaches 300 cells far, and it grows by `smellGrow` per step. That
 *   plasm senses food from afar is a guess. The reach, the form and the pace are inventions.
 * - `frontTakes`: a front takes this part of the flux of a food. That plasm streams to a front is known, the amount is an invention.
 * - `armTrail`, `armShare`: the wall of a new arm holds an agent on more trail than `armTrail` before a cell of the arm with less than
 *   `armShare` of it, with the chance `leave` to pass. It ends when the wall is old. An invention: it keeps the arm narrow.
 * - `covered`: a food cell with plasm in its 3 × 3 window gives off this part of its scent. The rule and the number are those of
 *   Adamatzky and Jones 2010.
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
  carry: 0.001,
  damp: 1,
  relax: 0.56,
  iterations: 12,
  shear: 2,
  shearMost: 10,
  thickTrail: 30,
  thickLeast: 0.02,
  thickLag: 0.002,
  wallTicks: 500,
  wallEvery: 3,
  wallAdd: 15,
  holdFrom: 0.1,
  holdShare: 0.25,
  leave: 0.05,
  smell: 1000,
  smellLoss: 10,
  smellGrow: 0.25,
  frontTakes: 0.3,
  armTrail: 9.5,
  armShare: 0.5,
  covered: 0.001,
} as const;

type Grows = Pick<Settings, 'trailGrowth' | 'flow' | 'model' | 'collisions'>;

/**
 * Whether settings ask for the joined rules: Growth on the trail, with the flow and where agents share cells (the extended
 * model only). params.ts constrain() gives such settings a Supply reach.
 */
export const growsOnTrail = (s: Grows) => s.flow && sharesCells(s) && s.trailGrowth > 0;

/** Whether the joined rules run. All of them need the supply from the foods (supply.ts supplyOn(), ADR 0143). */
export const joinedOn = (s: Grows & Pick<Settings, 'supplyReach'>) => growsOnTrail(s) && s.supplyReach >= 1;

type Covers = Parameters<typeof joinedOn>[0] & Pick<Settings, 'coveredFood'>;

/** Whether covered food gives off less scent: always with the joined rules, else by the setting (ADR 0153). */
export const coversFood = (s: Covers) => joinedOn(s) || s.coveredFood;

/** The part of its scent that a covered food cell gives off. */
export const coveredFactor = (s: Covers & Pick<Settings, 'coveredFoodFactor'>) =>
  joinedOn(s) ? JOINED.covered : s.coveredFood ? s.coveredFoodFactor : 1;

/**
 * With the joined rules the lane y of the flow memory holds the tube body and the age of the wall: body + 2 · ticks (ADR 0143).
 * The ticks are 0 on ground without a tube, so y is at the level of a tube where a tube is, as in the other models. The tube of
 * a new arm counts from `wallTicks` + 1 to 2 · `wallTicks` + 1.
 */
export const bodyOf = (y: number) => y - 2 * Math.floor(y / 2);
/** The age of the wall, from 0 for a new tube to 1. */
export const wallAge = (y: number) => Math.min(1, Math.fround(Math.floor(y / 2) * Math.fround(1 / JOINED.wallTicks)));
