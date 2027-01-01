# 0133: The joined rules of the body, and the scene Living dish

- Status: accepted. The owner asked on 2026-12-23 whether the two worlds of the app can be joined. On 2026-12-26 he saw pictures of
  the rules and set the line for the look: it stays that of Closed rim, or it is that of the real slime mold. An agent chose the
  rules, their values and the scene under the owner's delegation of 2026-11-12.
- Date: 2026-12-26
- Extends [ADR 0119](0119-the-two-worlds-are-joined-only-in-part.md) (what was still open),
  [ADR 0029](0029-flow-in-the-tubes.md) (the starvation), [ADR 0109](0109-rules-of-agents-that-share-cells.md) and
  [ADR 0110](0110-the-scene-closed-rim.md) (shared cells and their look), and
  [ADR 0132](0132-light-shuts-the-way.md) (the supply from the foods).
- Extended by [ADR 0137](0137-the-scenes-in-groups-by-theme.md) (2026-12-27): Living dish stands under Start here.
- Extended by [ADR 0143](0143-tubes-with-walls-and-the-smell-of-new-food.md) (2026-12-31): tubes have walls, empty ones close, starved plasm waits, and new
  food smells.
- The slime of these runs: [ADR 0134](0134-slime-repels.md). The story on one page, and how to repeat the numbers:
  [research/joined-rules](../../research/joined-rules/README.md).

## Context

With one agent per cell a colony grows, solves mazes and joins foods. With shared cells it has the look of Closed rim: thick
tubes, round holes, a closed film. ADR 0119 joined them only in part. Two faults were left. The dead ends of a maze did not
empty, or the whole net thinned to bare beams.

The cause is the way our plasm dies. In the organism the plasm of a dead end does not die. The wall of the tube contracts from
its end on, and the plasm flows through the tube into the net (Schenz 2019, doctoral thesis, p. 10 to 11; Marbach et al. 2023: a tube
takes 15 to 40 minutes). A net thins over 6 to 13 hours, which is 10,800 to 23,400 steps (Nakagaki et al. 2004). Ours did it
within 3,000.

## Options

1. **Starved plasm lives on near the end of a tube** (the rule of the first plan). The maze kept 0.195 of the trail of its route
   in the dead ends. The line was 0.10.
2. **No help for starved plasm.** The maze is clean, and the dish thins to bare beams with loose pieces.
3. **A starved agent turns round and walks home.** On the CPU it keeps the dead ends (0.18 to 0.29 of the route).
4. **It turns until it faces the food.** Clean, but the dish gets fat bars and bare holes.
5. **It streams back through its tube and lives again where flow passes.** The maze is clean, and the dish stays full.

## Decision

Option 5. One setting, **Growth on the trail** (`trailGrowth`, model.md 8.9), turns on four rules. They were measured as one set. It
is 0 by default, and it runs only with the flow and where agents share cells.

1. **Growth on the trail**, 0.01 per step: a dead agent comes to life where its strain has trail and the ground is not starved.
2. **The way back**: plasm that would starve goes up the supply through its tube, 6 cells per step. It lives again where the flow
   memory is 0.01 or more. It needs Supply reach.
3. **Starvation at half the speed**: 0.01 per step in place of 0.02. With 0.02 the dish is bare from step 3,000 on. With 0.005 it
   stops thinning at step 6,000, and the maze keeps up to 0.087 in its dead ends. With 0.002 the maze fails.
4. **Rest**: while the colony covers fewer than two foods, no flux runs, and each tube takes back the flow memory of fresh ground.
   Without it the memory stands still and weak tubes go on starving: a colony that lost all nine foods fell to a quarter in
   3,000 steps. The first form of this rule only stopped the starvation while no food was covered. A review found its fault:
   the weak memory stayed, and when two foods came back, half of the colony died within 150 steps. So we took it out.
5. **The scene Living dish**: the strain and the look of Closed rim, 896 × 896 cells, Flow strength 24, Supply reach 2,200,
   Capacity 1.68. Another grid gets the reach that fits it, as in ADR 0132. Its nine foods lie at uneven places. The first
   places were a tilted grid of 3 × 3, and the late net looked like the streets of a town (review of 2026-12-26).
6. **The scene opens without the film of the slime and without Draw the tubes by their flow.** The film turns the holes grey, and the
   drawn tubes hide the fine veins. Both switches belong to the user (ADR 0034, ADR 0055), so the user can turn them on, and the
   choice from before comes back with the next scene.
7. **Its picture takes the place of Food ring** in the dialog Scenes. Both join nine foods, and Food ring stays in the list.
8. **Not yet**: the show without end and Start here do not get the scene, and no other scene gets the rules.

| Copied from the organism                              | Invented by this app                                            |
| ----------------------------------------------------- | --------------------------------------------------------------- |
| A dead end empties from its tip, through its own tube | Growth on the trail, and its limits of 0.45 and 18              |
| Its plasm goes on living in the net                   | The way follows the nearest food. The real one follows pressure |
| The net thins over hours, not minutes                 | The chance 0.01, fitted to those hours                          |
|                                                       | 6 cells per step, 8 directions, life from a memory of 0.01 on   |
|                                                       | Rest: tubes recover while fewer than two foods are covered      |
|                                                       | Plasm that is cut off dies (ADR 0132); a real piece lives       |

## The counts

The code of the app, WebGPU. Living agents and tube cells in thousands. The numbers under Options and in decision 3 are from the
studies before the reviews.

| Dish (seeds 1, 2, 3)     | Step 1,500            | 6,000           | 12,000          | 24,000          |
| ------------------------ | --------------------- | --------------- | --------------- | --------------- |
| Living agents            | 1,248 / 1,248 / 1,248 | 964 / 905 / 921 | 730 / 660 / 650 | 551 / 423 / 452 |
| Cells that show a tube   | 417 / 422 / 415       | 347 / 329 / 342 | 292 / 270 / 262 | 234 / 196 / 205 |
| Loose pieces, share in % | 0.4 / 0.3 / 0.4       | 0.8 / 0.9 / 0.7 | 1.0 / 0.9 / 1.5 | 1.9 / 2.6 / 2.4 |

- All nine foods are in one net from step 1,000 or 1,250 on, in every run and at every count after it.
- **Maze**, start full, step 14,400, 3 seeds: joined, way 1.00 to 1.01 times the shortest, dead ends 0.042, 0.061 and 0.049 of the
  trail of the route (the measure of ADR 0029; the line was 0.10).
- **Foods taken away** at step 6,000 and given back at 9,000, 2 seeds, living agents in thousands:

  | Foods taken away, then given back | Step 6,000 | 9,000         | 9,200         | 10,000        | 10,500        | 12,000        |
  | --------------------------------- | ---------- | ------------- | ------------- | ------------- | ------------- | ------------- |
  | nine, nine                        | 964 / 905  | 1,347 / 1,347 | 1,348 / 1,347 | 1,348 / 1,348 | 1,284 / 1,280 | 1,133 / 1,098 |
  | eight, eight                      | 964 / 905  | 1,347 / 1,347 | 1,348 / 1,348 | 1,348 / 1,348 | 1,285 / 1,297 | 1,118 / 1,123 |
  | nine, two close together          | 964 / 905  | 1,347 / 1,347 | 1,348 / 1,347 | 1,347 / 1,347 | 801 / 706     | 373 / 374     |

- **Both backends** give the same number of agents and of tube cells to step 1,500, 2 seeds.

## Consequences

- **The price in time**, ms per step on an Apple graphics chip, at steps 500, 1,500 and 3,000 of the dish:

  | Rules                | WebGPU          | WebGL2             |
  | -------------------- | --------------- | ------------------ |
  | all                  | 9.5 / 9.9 / 9.8 | 14.2 / 18.4 / 17.0 |
  | without slime repels | 8.9 / 9.4 / 9.5 | 12.2 / 16.2 / 15.9 |
  | none of them         | 8.9 / 9.4 / 9.1 | 12.0 / 11.9 / 11.0 |

  WebGPU pays 5 to 7 %. **WebGL2 pays 18 to 55 %** and does not reach 60 steps per second there from step 1,500 on.

  Scenes without the rules: Maze, Tokyo, Closed rim and Three strains, the engine of before and of now in turns, 3 runs each.
  Seven of the eight medians differ by 3 % or less. Maze on WebGPU took 1.56 and then 1.64 ms, and in an earlier round 1.54 and
  1.63 ms. Its fastest batches are equal (1.48 ms), and runs of one build differ by 11 %, so we cannot tell a cost from the noise.

- **The living mass halves.** Of the agents of step 1,500, 52 to 59 % live at step 12,000, and 34 to 44 % at 24,000
  (3 seeds). The organism keeps its mass over an hour (Marbach et al. 2023). We think that our plasm dies in fine veins, where the supply ends
  after a few cells. Nobody measured it.
- **Without food the colony grows** to its Capacity and does not thin, with one food too. A real one would leave the place or
  shrink. The flow of this app needs two foods, so nothing chooses between the tubes then.
- **Two foods close together** in a full dish feed few tubes. The net stands for 1,000 steps, and then 41 and 48 %
  of the living agents die within 500. The organism takes hours for that.
- **Bristles** stand beside thick tubes from step 6,000 on. The owner accepts them for now (2026-12-26). Late crumbs lie
  in the holes. Both are in `TODO.md`.
- **No scene of before changes**, and old links do what they did: the digests are equal on both backends,
  of every scene after 500 steps and of the 32 scenes with the flow after 3,000 steps.
- 89 new wrong rules (JR1 to JR55 in `research/flow/engine/mutate.ts`, with ADR 0134) each fail a test.
- Not tried: Tokyo, and two strains over a whole scene with the final code. An early run of two rivals looked right.
