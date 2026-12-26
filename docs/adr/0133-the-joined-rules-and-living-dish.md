# 0133: The joined rules of the body, and the scene Living dish

- Status: accepted. The owner asked on 2026-12-23 whether the two worlds of the app can be joined. On 2026-12-26 he saw pictures of
  the rules and set the line for the look: it stays that of Closed rim, or it is that of the real slime mold. An agent chose the
  rules, their values and the scene under the owner's delegation of 2026-11-12.
- Date: 2026-12-26
- Extends [ADR 0119](0119-the-two-worlds-are-joined-only-in-part.md) (what was still open),
  [ADR 0029](0029-flow-in-the-tubes.md) (the starvation), [ADR 0109](0109-rules-of-agents-that-share-cells.md) and
  [ADR 0110](0110-the-scene-closed-rim.md) (shared cells and their look), and
  [ADR 0132](0132-light-shuts-the-way.md) (the supply from the foods).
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

Option 5. One setting, **Growth on the trail** (`trailGrowth`, model.md 8.9), turns on three rules. They were measured as one set. It
is 0 by default, and it runs only with the flow and where agents share cells.

1. **Growth on the trail**, 0.01 per step: a dead agent comes to life where its strain has trail and the ground is not starved.
2. **The way back**: plasm that would starve goes up the supply through its tube, 6 cells per step. It lives again where the flow
   memory is 0.01 or more. It needs Supply reach.
3. **Starvation at half the speed**: 0.01 per step in place of 0.02. With 0.02 the dish is bare from step 3,000 on. With 0.005 it
   stops thinning at step 6,000, and the maze keeps up to 0.087 in its dead ends. With 0.002 the maze fails.
4. **Rest**: with a supply, nothing starves while the colony covers no food. Without it a colony that lost all nine foods fell
   to a quarter in 3,000 steps, since the flow memory stands still then and weak tubes go on starving. With it the net stays.
5. **The scene Living dish**: the strain and the look of Closed rim, nine foods, 896 × 896 cells, Flow strength 24, Supply reach 2,200,
   Capacity 1.68. Another grid gets the reach that fits it, as in ADR 0132.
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
|                                                       | Rest. Plasm that is cut off dies (ADR 0132); a real piece lives |

## The counts

The code of the app, WebGPU. Living agents and tube cells in thousands.

| Dish (seeds 1, 2)        | Step 1,500    | 6,000     | 12,000    | 24,000    |
| ------------------------ | ------------- | --------- | --------- | --------- |
| Living agents            | 1,264 / 1,268 | 953 / 852 | 799 / 637 | 574 / 450 |
| Cells that show a tube   | 421 / 416     | 319 / 301 | 295 / 249 | 235 / 198 |
| Loose pieces, share in % | 0.3 / 0.3     | 0.9 / 1.0 | 1.3 / 1.5 | 1.6 / 2.4 |

- All nine foods are in one net from step 750 on, in every run and at every count.
- **Maze**, start full, step 14,400, 3 seeds: joined, way 1.00 to 1.01 times the shortest, dead ends 0.038, 0.046 and 0.048 of the
  trail of the route (the measure of ADR 0029).
- **Foods taken away** at step 6,000: with all nine gone 1,261 and 1,218 thousand agents live 3,000 steps later, more than before.
- **Both backends** give the same number of agents and of tube cells to step 1,500, 2 seeds with these rules and 3 without Rest.

## Consequences

- **The price in time**, ms per step on an Apple graphics chip, at steps 500, 1,500 and 3,000 of the dish:

  | Rules                | WebGPU           | WebGL2             |
  | -------------------- | ---------------- | ------------------ |
  | all                  | 9.6 / 10.1 / 9.9 | 15.6 / 19.0 / 16.9 |
  | without slime repels | 8.8 / 9.7 / 9.5  | 12.3 / 16.3 / 15.9 |
  | none of them         | 9.0 / 9.5 / 9.3  | 12.0 / 11.9 / 11.1 |

  WebGPU pays 6 to 7 %. **WebGL2 pays 30 to 60 %** and does not reach 60 steps per second there.

  Scenes without the rules: Maze, Tokyo, Closed rim and Three strains, the engine of before and of now in turns, 3 runs each.
  Seven of the eight medians differ by 1.5 % or less. Maze on WebGPU took 1.54 and then 1.63 ms, and runs of one build differ by 9 %
  there.

- **The living mass halves.** Of the agents of step 1,500, 50 to 63 % live at step 12,000 (3 seeds), and 35 to 45 % at 24,000
  (2 seeds). The organism keeps its mass over an hour (Marbach et al. 2023). We think that our plasm dies in fine veins, where the supply ends
  after a few cells. Nobody measured it.
- **Bristles** stand beside thick tubes from step 6,000 on. The owner accepts them for now (2026-12-26). Late crumbs lie
  in the holes. Both are in `TODO.md`.
- **No scene of before changes**, and old links do what they did: the digests are equal on both backends,
  of every scene after 500 steps and of the 32 scenes with the flow after 3,000 steps.
- 79 new wrong rules (JR1 to JR46 in `research/flow/engine/mutate.ts`, with ADR 0134) each fail a test.
- Not tried: Tokyo, and two strains over a whole scene with the final code. An early run of two rivals looked right.
