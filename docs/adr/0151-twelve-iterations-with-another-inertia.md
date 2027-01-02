# 0151: The solver of Slime mold makes 12 iterations in place of 16

- Status: accepted. On 2026-12-30 the owner put the speed of the app before the other open points. The form of the change is a
  choice of an agent under the owner's delegation of 2026-11-12.
- Date: 2027-01-01
- Extends [ADR 0143](0143-tubes-with-walls-and-the-smell-of-new-food.md) (the solver of the joined rules) and
  [ADR 0150](0150-webgl2-writes-the-flux-every-second-iteration.md) (the first part of the same work).
- Extended by [ADR 0152](0152-the-wall-reads-a-settled-flux.md) (2027-01-02): the wall skips the wrong flux after a change of roles, so the surplus tubes are gone at the same price.

## Context

The iterations of the solver take two thirds of a step on WebGL2. Every pair of them costs about 1.3 ms. Fewer iterations save time, but
the flux then follows the net less closely, and the walls of the tubes live from this flux. With the old constants 12 iterations
read the flux at the walls worse than 16 (error 0.127 in place of 0.101 at step 6,000).

## Decision

1. **12 iterations** per step (`JOINED.iterations`), on WebGPU, on WebGL2 and in the CPU copy. The solver of Extended keeps its 16.
2. **Another inertia.** With s the root of the conductance of an edge, c = 0.001 (`JOINED.carry`, before 0.002) and m = 1 (`JOINED.damp`, new):
   an iteration keeps the share s / (s + c (1 + m s)) of the flux, and a drop of the pressure adds to it in the measure s + m s². The flux at rest stays
   w s² (P_a − P_b) for every c and m. So the law of the flow does not change, only the way to it.

Both numbers are numerics. They copy nothing of the organism.

## Options

| Option                             | Error at the wall, step 6,000 and 18,000 | Result                                 |
| ---------------------------------- | ---------------------------------------- | -------------------------------------- |
| 16 iterations as before            | 0.101 and 0.046                          | Slow                                   |
| 12 iterations, old constants       | 0.127 and 0.063                          | Worse than before                      |
| **12 iterations, c 0.001 and m 1** | 0.095 and 0.039                          | Chosen                                 |
| 8 iterations, another inertia      |                                          | 27 % more living tube cells (ADR 0150) |

The error compares the mean flux that the walls read over 300 steps with the exact solution, on recorded nets of Living dish (`research/solver/playback.c`).
At step 18,000 the exact solution was worked out twice. The second time, with other sample steps, 16 and 12 iterations had 0.049 and 0.041.

## Consequences

**Time** of Living dish on an M3 Pro, medians of 9 rounds. A frame is one step and its picture (`research/solver/frame.gpu.test.ts`).

|                       | Step 6,000: step | frame   | Step 18,000: step | frame   |
| --------------------- | ---------------- | ------- | ----------------- | ------- |
| WebGPU, 16 iterations | 11.5 ms          | 15.5 ms | 9.4 ms            | 11.5 ms |
| WebGPU, 12 iterations | 10.0 ms          | 13.4 ms | 7.9 ms            | 10.1 ms |
| WebGL2, 12 iterations | 16.6 ms          | 20.7 ms | 14.2 ms           | 17.1 ms |

- In turns on one net, a step of WebGL2 takes 15.9 ms, and 21.2 before ADR 0150.
- **WebGL2 still misses 60 frames per second**, which need 16.7 ms: the picture costs 3 to 4 ms more. The size of the canvas does not matter,
  so this time goes into passes over the grid. `TODO.md`, point 9, keeps it open. WebGPU has the time.

**The dish** (Living dish, tube cells with flux in thousands, D from 0.01, and the loops that they form). The run with 48 iterations is the
yardstick, since more iterations come closer to the exact flux.

| Step   | 16 iterations (6 seeds) | 12 iterations (6 seeds) | 48 iterations (3 seeds) |
| ------ | ----------------------- | ----------------------- | ----------------------- |
| 6,000  | 73.5, 6 loops           | 77.9, 6 loops           | 80.9, 7 loops           |
| 12,000 | 47.9, 17 loops          | 51.7, 24 loops          | 50.2, 23 loops          |
| 18,000 | 29.6, 16 loops          | 31.3, 19 loops          | 28.6, 16 loops          |
| 24,000 | 20.5, 10 loops          | 20.5, 11 loops          | 17.9, 9 loops           |

- 12 iterations are about as far from the yardstick as 16: nearer up to step 12,000, farther at 18,000, and the same at the end. All 9 foods are
  joined in every run. The tubes that the eye sees differ by less than 2 % between 12 and 16.
- **Both keep more at the end than the yardstick**: 11 % more visible tube cells and 15 % more with flux. So a part of the surplus tubes
  (`TODO.md`, point 1) comes from the numerics and not from the rules. That was so before this change.
- **A small thick net comes to rest about twice as slowly.** The ring of the Kirchhoff test needs 600 steps in place of 240 for the same
  limit of 0.001. In a thin net the flux swings a little higher on its way.

**The other scenes** (WebGPU, the seeds of ADR 0147; the length of a net over that of the shortest tree). The yardstick has one seed.

| Scene, step                  | 16 iterations         | 12 iterations         | 48 iterations | Organism    |
| ---------------------------- | --------------------- | --------------------- | ------------- | ----------- |
| Tokyo, 46,800                | 2.42 to 2.48, 3 seeds | 2.10 and 2.10         | 1.60          | 1.75 ± 0.30 |
| Berlin, 46,800               | 3.53 and 3.68         | 2.86 and 2.94         | 2.18          |             |
| Food ring, 54,000            | 2.32 and 2.62         | 1.69 and 1.80         | 1.49          |             |
| Steiner tree, 54,000         | 2.06 to 3.33, 4 seeds | 1.78 and 1.96         |               |             |
| Shrinking plasmodium, 48,000 | 2.46 and 2.72         | 2.05, 1 seed          |               |             |
| Maze, 24,000                 | 1.38 to 2.45, 4 seeds | 1.80 to 2.17, 4 seeds |               |             |
| Shortest path, 55,000        | 1.09 to 1.13, 5 seeds | 1.07 to 1.27, 5 seeds |               |             |

- **Most of the surplus tubes come from the numerics.** With the exact flux Tokyo has a length of 1.60, a mean distance of 0.85 and a fault tolerance of 0.83. The
  organism has 1.75 ± 0.30, 0.85 ± 0.04 and 0.80 (Tero 2010). ADR 0143 and ADR 0147 blamed the rules. 12 iterations go 40 to 75 % of the way from 16
  to the yardstick. So the next work on the long nets is a solver that comes closer to the exact flux in the same time (`TODO.md`, point 1).
- **No task fails that passed before.** Every food that was joined is joined, but for one: Berlin misses one food in 1 of 2 runs with 12, in 1 of 2 with
  16 and in the run with 48. Germany joins 149 of 151 cities (149 and 150 before), the USA 151 of 151. In the Y-maze 40 of 40 colonies reach the food
  without slime first. No flux runs before the first food, so these runs are the same as before. The Snail maze fails with the same seed as before.
- **New food** is joined in 7 of 7 runs, and no old food is lost. New arms in Shortest path are 0.81 to 0.88 mm wide, as before (`TODO.md`, point 6).
- **Shortest path spreads more**: one way of five is 1.27 times the straight line, above our limit of 1.20. That belongs to the rules: with 48 iterations three
  seeds have 1.01, 1.18 and 1.25 at step 40,000. It keeps one tube in 5 of 5 runs, and no
  second way is left at step 40,000, where one of five runs with 16 had one.
- **Living dish thins faster after step 24,000**: at step 33,000, with two foods taken away at 24,600, it keeps 62 to 65 % of its tube cells of step
  24,000, and 71 to 77 % with 16. The exact flux thins it faster still: without a change of the foods (seed 101),
  92.8 thousand tube cells are left at step 33,000, 101.6 with 16 iterations and 68.5 with 48. So the pace of the dish is a matter of the rules, and
  `TODO.md` keeps it under "The pace of the slime mold".

**Bits.** Every scene on Slime mold gets new bits. WebGPU and WebGL2 give the same ones in all 25 scenes (3,000 steps). Jones and Extended keep
theirs in all 52 scenes and versions, on both backends (500 steps).

**Tests.** New: the flux at rest against the law on thin and thick tubes (`flux.test.ts`), and the wrong rules TW1 to TW5. SM25 and SN14 stopped the flux
and did not do what their names said. They now take half of the inertia away.
