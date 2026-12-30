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
2. **0.08 per step, and a hundredth of it decays, at least one grain of 1/4096.** Beyond the slime it falls to about a third every 6
   cells and ends after 36. Without the loss of a grain the rounding held a weak field for ever, and the agents followed its
   edge long after the slime was gone (review of 2026-12-26). 0.08 is the value of the first runs. A stronger one costs no time:
   see the counts.
3. **The agents compare the repellent apart from the trail.** The first form took it off the trail in one float32. On old slime the
   repellent is more than a million times as strong as the trail beside a colony. That trail was lost, and the agents at the rim ran
   straight on: on slime everywhere the colony went up to twice as far as on fresh ground (the same review). Now it goes as if
   there were none.
4. **Nothing is lost at walls or at the rim.** Else walls would pull the colony.
5. **A field and a pass of its own.** In the field of the light it would change Covered food, the decay of the light and the bytes of old scenes.
6. **Every strain flees it with the weight 1.** With the weight on light, a strain that seeks light would seek slime.
7. **A setting apart from Growth on the trail.** It does no harm to scenes with one agent per cell (Maze, Snail maze and Y-maze, 2 seeds
   each), so it may serve them later.

**Known from the organism:** it avoids its slime, and it crosses it without a choice. Some plasmodia turn away at a distance (Tröger et al.
2024). **Invented:** that a substance spreads from the slime, how far, and that slime under living plasm gives it off.

## The counts

The rules of Living dish in a Y-maze, new seeds that chose no value:

| Slime        | Runs | Result                                                                                    |
| ------------ | ---- | ----------------------------------------------------------------------------------------- |
| on one arm   | 40   | the blank arm first in 40, by 130 steps (median)                                          |
| on both arms | 80   | 42 right, 29 left, 9 at once. The first food comes after 1,430 steps, without slime 1,320 |
| on none      | 80   | 44 right, 32 left, 4 at once                                                              |

On none, the first 40 seeds gave 28 right and 11 left, so we ran 40 more: 16 right and 21 left. All 80 can be chance (p 0.21), but a weak
lean to the right is not ruled out. It cannot make the first row: there each arm had the slime in 20 runs.

With slime on both arms and Slime repels at 0.1 the first food comes after 1,400 steps, at 0.3 after 1,300, and at 0.08 after 1,440 (20 runs
each, the same seeds). An early count, with the first form of decision 3, said that 0.3 costs 38 %. It does not hold.

## Consequences

- 8 B more per cell and one more pass while it is on. In Living dish that is 3 to 7 % of a step on WebGPU, and 7 to 17 % on WebGL2.
- On WebGL2 the agent pass holds 16 textures with the rules of the growth front, the most that every device has. The pass of the
  paid births reads its counts through a sampler that it did not use.
- Weight on slime (ADR 0088) stays as it is. It is another rule, for the growth front.
- The picture does not show the repellent.
- Not tried: the U-shaped trap of Reid et al. 2012, and Slime repels in scenes that sense first over a long run.
