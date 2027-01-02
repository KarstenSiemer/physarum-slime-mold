# 0152: The wall of a tube reads only a settled flux, and the flow knows every food

- Status: accepted. On 2026-12-30 the owner put the speed of the app and then the open faults of the joined model first. The form of the change
  is a choice of an agent under the owner's delegation of 2026-11-12.
- Date: 2027-01-02
- Extends [ADR 0143](0143-tubes-with-walls-and-the-smell-of-new-food.md) (the wall of a tube) and
  [ADR 0151](0151-twelve-iterations-with-another-inertia.md) (the solver, and the finding that surplus tubes come from the numerics).

## Context

Nets between many foods kept too many tubes. ADR 0151 showed why: a run with 48 iterations is almost exact, and it has far fewer of them. But it
costs four times as much. So we looked for the source of the wrong flux, on recorded nets of Tokyo and of Living dish.

Each of the four lanes gives every food a role, gives or takes, for 300 steps. Then it draws new roles. The change sends a wave through the net. For
about 150 steps the flux of this lane is wrong: a share of 0.56 in the first 75 steps, 0.34 in the next 75, then 0.16 and 0.08. The wall read all of it. It follows the
square of the flux, so a wave always feeds it. Quiet tubes stayed alive on waves. The rounding, the limit of the foods and the change of the net add almost nothing.

## Decision

1. **The wall reads a lane only from the 150th step of its roles on** (`settledLanes()` in `src/engine/flow.ts`; `update` in `flow.wgsl` and `flow.frag`). The
   lanes change 75 steps apart, so two lanes count at every step, and the mean is over these two. The solver stays as it is, with 12 iterations.
2. **The flow knows up to 256 foods, before 64** (`FLOW_SITES`). Germany and the USA have 151, and 87 of them gave and took nothing. Their tubes lived
   on the waves alone. Without the waves 14 foods lost their tube in each of the two scenes, and all 28 were foods that the flow did not know.
   A small pass (`smelling`) now lists the foods that smell once in a step. Before, each cell of the grid went through all foods, and with 151 foods a
   step took a quarter longer.

Both are numerics. The organism has no roles that change at a stroke, so it has no such wave, and every food feeds it.

## Options

"Wrong live" is the share of tube cells that live on a wrong flux, on recorded nets of Tokyo at steps 40,000, 24,000 and 12,000 (`research/solver/playback.c`). The yardstick is the exact
flux of the lanes that the wall reads: two in the chosen row and one in the last, four in the others. Against the exact mean of all four lanes the chosen form has 3.2, 2.6 and 2.3 %, and
that is still less than 48 iterations have.

| Option                                    | Wrong live          | Cost               | Result                                  |
| ----------------------------------------- | ------------------- | ------------------ | --------------------------------------- |
| As before                                 | 17.8, 18.4, 13.5 %  |                    | Too many tubes                          |
| 48 iterations                             | 5.8, 5.7, 4.7 %     | 4 times the solver | Too slow                                |
| **The wall reads settled lanes**          | **1.3, 0.8, 1.1 %** | none to speak of   | Chosen                                  |
| A coarse grid, 8 iterations               | 5.5, 4.2, 2.3 %     | 38 small passes    | Exact, but much new code                |
| Even damping, and lanes that start mixed  | 7.3, 6.0, 3.0 %     | one pass more      | Most code, least gain                   |
| Settled lanes with 8 iterations, one lane | 1.7, 1.4, 1.4 %     | less than now      | Thick tubes get 15 % thinner; not built |

A second program, written apart from the first, gave the same numbers. In it the wall followed the flux over 1,000 to 1,600 steps on five nets. The
form that we chose ended within 1.4 % of the living cells of a nearly exact solver, and the form of before 6 to 14 % above it.

## Consequences

Runs of the engine on WebGPU with the settings of each scene. "Length" is that of the net over the shortest tree between its foods.

| Scene, step                  | Length before    | Length now       | With 48 iterations | Loops before | Loops now  | Foods on the net            |
| ---------------------------- | ---------------- | ---------------- | ------------------ | ------------ | ---------- | --------------------------- |
| Tokyo, 46,800                | 2.10 and 2.10    | 1.45 and 1.52    | 1.60               | 22 and 21    | 9 and 7    | 33 of 33                    |
| Food ring, 54,000            | 1.69 and 1.80    | 1.42 and 1.71    | 1.49               | 6 and 9      | 3 and 6    | 9 of 9                      |
| Steiner tree, 54,000         | 1.96 and 1.78    | 1.45 and 1.76    |                    | 4 and 3      | 2 and 3    | 4 of 4                      |
| Shrinking plasmodium, 48,000 | 2.05             | 1.82             |                    | 19           | 13         | 19 of 19                    |
| Fleeing light, 24,000        | 5.12, 4.63, 3.86 | 3.70, 3.70, 4.16 |                    | 40, 32, 23   | 25, 24, 28 | 6 of 6                      |
| Berlin, 46,800               | 2.94 and 2.86    | 2.01 and 2.04    | 2.18               | 85 and 87    | 40 and 41  | 61 of 61 (before 60 and 61) |
| Germany, 46,800              | 1.93             | 1.66 and 1.70    |                    | 69           | 53 and 53  | 151 of 151 (before 149)     |
| USA, 46,800                  | 1.79             | 1.68             |                    | 58           | 50         | 151 of 151 (before 151)     |

- **One of the three runs of Fleeing light got longer**, 3.86 to 4.16. At step 24,000 this net still changes.
- **Tokyo meets the organism in all three measures**: mean distance 0.84 and 0.84 (organism 0.85 ± 0.04), fault tolerance 0.82 and 0.78 (0.80 ± 0.13), and the
  length (1.75 ± 0.30, Tero et al. 2010, 21 runs). The shorter of our two nets lies at the lower edge of that spread.
- **Dead arms are gone** in Steiner tree, where they stood for 30 hours before. In Living dish they get fewer: at step 24,000 tube cells with almost no flow and
  more than 6 cells away from a tube with flow are 0.30 to 0.44 of all (6 seeds), before 0.41 to 0.53.
- **Scenes with two foods do not change.** Two foods keep their roles for ever, so every lane has the same flux. Shortest path (5 seeds), Maze and Foraging
  maze (1 seed each) gave the same numbers as before.
- **Living dish thins earlier**: 71.7 thousand visible tube cells at step 24,000 (6 seeds), before 85.5, and 77.0 with 48 iterations (3 seeds). So it now thins a little
  more than the exact rules. The owner puts the pace last.
- **The tubes of Food ring bend more.** Nobody has compared that with the organism.
- **The number 150 fits ways of the length that our scenes have.** A much larger net needs more steps to settle.
- **A food that the plasm covers for the first time, or loses, changes all four lanes at once.** About 10 % of the living cells then read a wrong flux for a
  while, 13 to 26 % before.
- **Scenes with more than 64 foods change on every model with flow**: seven cities (67 foods each; Seoul has 55) and the three countries. All others keep their bytes but for those on Slime mold with
  three foods or more.
- **The time of a step** stays as it was in Living dish on both backends (17 ms on WebGL2 and 10.5 ms on WebGPU at step 6,000, M3 Pro, in turns with
  the code of before). Germany, with 151 foods in place of 64 in the flow, takes 20.0 ms on WebGL2 (before 21.1) and 12.9 ms on WebGPU (before 12.0).
