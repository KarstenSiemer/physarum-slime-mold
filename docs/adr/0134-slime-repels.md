# 0134: Slime repels

- Status: accepted. The owner decided on 2026-12-26 that the memory of the colony is its slime, and not a ban on starved
  ground: a model that differs from the organism gets the real mechanism. An agent chose the form and the values under the owner's
  delegation of 2026-11-12.
- Date: 2026-12-26
- Extends [ADR 0055](0055-the-slime-field.md) (the slime field; decision 1 said that no rule reads it),
  [ADR 0056](0056-the-avoidance-of-slime-waits-for-the-growth-front.md) (the avoidance waited for the growth front) and
  [ADR 0088](0088-the-scenes-of-reid-run-the-rules-and-the-avoidance-of-slime-is-a-setting.md) (the avoidance of the front).
- The rules of the body that it was measured with: [ADR 0133](0133-the-joined-rules-and-living-dish.md).

## Context

A real slime mold avoids ground with its slime, and it crosses it when it has no choice: with slime on one arm of a Y-maze, 39 of 40
took the other arm, and with slime on both they had no preference (Reid et al. 2012). The app has this for the growth front only
(ADR 0088), which needs one agent per cell. Agents that share cells did not notice slime. A colony that emptied a dead end grew into it again.

## Options

1. **A ban on starved ground** (shunning). It works, but it is no thing that the organism has. The owner decided against it.
2. **The sensors read the slime itself.** The field is a step: it turns an agent only at the edge, and inside it says nothing.
3. **Slime gives off a repellent that spreads.** The sensors know how to flee one, as from light.

## Decision

Option 3, one setting, **Slime repels** (`slimeRepels`, model.md 6.13), 0 by default.

1. **Every cell with slime gives it off, also under plasm.** If only bare slime does, the edge of each tube pushes its own agents.
   With all of it, the inside of a colony is even, and an even field turns nobody.
2. **0.08 per step, and a hundredth of it decays.** Up to 0.1 it costs little where slime lies everywhere: 7 % more steps to a food
   with 0.08, 10 % with 0.1, and 38 % with 0.3.
3. **Nothing is lost at walls or at the rim.** Else walls would pull the colony.
4. **A field and a pass of its own.** In the field of the light it would change Covered food, the decay of the light and the bytes of old scenes.
5. **Every strain flees it with the weight 1.** With the weight on light, a strain that seeks light would seek slime.
6. **A setting apart from Growth on the trail.** It does no harm to scenes with one agent per cell (Maze, Snail maze and Y-maze, 2 seeds
   each), so it may serve them later.

**Known from the organism:** it avoids its slime, and it crosses it without a choice. Some plasmodia turn away at a distance (Tröger et al.
2024). **Invented:** that a substance spreads from the slime, how far, and that slime under living plasm gives it off.

## The counts

The rules of Living dish in a Y-maze, new seeds that chose no value:

| Slime        | Runs | Result                                                                                   |
| ------------ | ---- | ---------------------------------------------------------------------------------------- |
| on one arm   | 40   | the blank arm first in 39, the arm with slime in 0, both at once in 1                    |
| on both arms | 40   | 18 right, 22 left. The first food comes after 1,440 steps, and after 1,350 without slime |
| on none      | 40   | 15 right, 20 left, 5 at once                                                             |

The last two rows are from the runs before the rule Rest of ADR 0133.

## Consequences

- 8 B more per cell and one more pass while it is on. In Living dish that is 4 to 9 % of a step on WebGPU, and 6 to 27 % on WebGL2.
- On WebGL2 the agent pass holds 16 textures with the rules of the growth front, the most that every device has. The pass of the
  paid births reads its counts through a sampler that it did not use.
- Weight on slime (ADR 0088) stays as it is. It is another rule, for the growth front.
- The picture does not show the repellent.
- Not tried: the U-shaped trap of Reid et al. 2012, and Slime repels in scenes that sense first over a long run.
