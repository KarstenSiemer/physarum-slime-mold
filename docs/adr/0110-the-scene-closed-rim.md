# 0110: The scene Closed rim

- Status: accepted. The owner decided on 2026-12-21 that the scene is built, and asked for the look of the video with a
  closed wall around the whole colony. An agent chose the values, the texts and the tests under the owner's delegation
  of 2026-11-12. The owner saw the comparison pictures; there is no answer to them yet.
- Date: 2026-12-21
- Extends [ADR 0109](0109-rules-of-agents-that-share-cells.md): the first scene with the rules of shared cells.
- The study behind the rules is [ADR 0108](0108-rules-by-the-trail-for-a-closed-rim.md).

## Context

The owner showed a video of a simulation: a net of thick tubes with large round holes, filled heads at the ends of the
tubes, and a fine fringe that closes the rim between the heads. The video is not in the repository. Forms A and B of ADR
0108 came near it, but their branches were coarse twigs, and the rim was not closed.

## Decision

1. **The scene** `closed-rim` stands under Agents share cells, after the two weaves. Its texts say that it is a look, not
   a claim about the slime mold, and credit the ideas as ADR 0109 does.
2. **The values**, one strain, the extended model without One agent per cell:

   | Setting         | Value | Setting               | Value | Setting         | Value         |
   | --------------- | ----- | --------------------- | ----- | --------------- | ------------- |
   | Sensor angle    | 37°   | Extra sensor distance | 30    | Agents per cell | 1.2           |
   | Rotation angle  | 35°   | Extra step            | 4.7   | Grid            | 1,536 × 1,536 |
   | Sensor distance | 1     | Thick trail           | 30    | Diffusion       | 1             |
   | Step size       | 0.3   | Look ahead            | 4     | Start layout    | Center spot   |
   | Decay           | 0.3   | Uneven steps          | 0.7   | Edges           | Wrap around   |
   | Deposit         | 5     | Crowd limit           | 64    | Speed           | 60            |
   | Random turn     | 0.02  | Slime life time       | 0     | Step order      | Move first    |

3. **Move first**, because every run that led to the values had that order. Thick trail is in units of trail, and the
   order of a step changes how much trail a cell holds (ADR 0109).
4. **No slime.** Over a long run the film that the colony leaves turns the holes grey. A run drawn with
   the film and without it has dark holes only without it.
5. **60 steps per second**, half the default. The rim is then on the screen from about 7 to 25 seconds after the start.
   At the default speed that is 3 to 13 seconds.
6. **A lattice**, so the colony has the same room on every screen. It is the largest of all scenes. On a smaller grid
   the rim meets its own copy over the edge sooner.

## How the values were found

By eye, against frames of the video: four rounds with 62 kinds of settings and 2 seeds each, 126 runs (one kind ran
twice). A fifth round held the best kind and its neighbours: 3 Rotation angles, 2 densities and 6 seeds, 36 runs. No
measure ordered them: the score of ADR 0108 does not order good runs. What each change did, by eye:

- **More agents** give thick tubes and round holes: 0.8 to 1.2 per cell. Forms A and B have 0.6 and 0.4.
- **A Rotation angle just below the Sensor angle** gives round filled heads and a closed fringe. With 45°, above the
  Sensor angle of 37°, thin branched twigs stand there, and with 60° a few bare branches.
- **Too low a Rotation angle** lets one long arm shoot out over the edge. At step 700, over both densities:

  | Rotation angle | Runs with a long arm |
  | -------------- | -------------------- |
  | 34°            | 3 of 12              |
  | 35°            | 0 of 12              |
  | 36°            | 1 of 12              |

  At 27°, 30° and 33° one of 2 seeds each has such an arm. A second reading of the pictures gave the same counts. An arm
  counts when it reaches the edge of the grid. At 34° two more runs have an arm that stands out but does not reach it.
  With 12 runs each, the three angles do not differ for sure: 35° is the choice with the best count, not a proven
  optimum.

- **Look ahead** 5 and 6 slow the colony and thin its fringe. **Extra sensor distance** 40 gives fewer, larger holes, and
  20 a fine net. **Decay** 0.4 gives thinner tubes and many twigs.

The lists of the settings and the logs of all runs come with the archive of the logs (`research/flow/logs.tar.gz`) in a
later change, because the study changes the same file. The lists ran on an earlier form of `tests/pictures/rim.spec.ts`
that started from form A. So where a list names no Rotation angle or no Uneven steps, it means 45° and 0.5, not the
values of the scene.

## Results

- **Over time** (seed 1): the heads and the closed rim stand at steps 400 to about 1,500. At step 2,500 thin twigs reach
  the edges. From step 8,000 on an even net fills the grid.
- **Both backends agree.** The sum of the trail, its largest value and the share of the cells above 0.5 are equal to the
  last digit on WebGPU and WebGL2, for 6 seeds at steps 700 and 1,500 (M3 Pro).
- **The time of a step** (steps 300 to 850, seed 1, one run, M3 Pro): 2.67 ms on WebGPU and 8.03 ms on WebGL2. With 0.8
  agents per cell it is 2.28 and 5.73 ms. In the app the scene holds 60 frames and 58 steps per second on WebGPU.
- **Every other scene keeps its settings**, and no file of the engine changes but a test. So their bytes stay.

## Slow and small devices

- **Memory.** The scene needs 350 MiB on WebGPU, 409 MiB on WebGL2 and 454 MiB on WebGL2 without float blending. The
  budget is 512 MiB without a memory hint or with one of 4 GB, so the lattice fits there on every backend.
- **A hint of 2 GB or less** loses the lattice. The scene then runs on the largest grid shaped like the screen that fits
  (ADR 0026), with 1.2 agents per cell, and a notice says so. `Engine.fit()` gives up to 1,536 cells on the long side at
  2 GB (1,024 on a square window, and on WebGL2 without float blending on a window of 1,600 × 1,000), 1,024 at 1 GB and
  768 at 0.5 GB (768 and 512 on a square window). The scene keeps the resolution of 1,536 for that case: a larger grid
  leaves the rim more room.
- **The startup check** (`autoTune()` in `src/ui/state.svelte.ts`) never lowers a scene's own lattice (ADR 0026). A slow
  GPU then keeps its frames and makes fewer steps per second (`src/engine/budget.ts`), so the rim comes later, but it
  looks the same. On a grid shaped like the screen the check lowers the grid when it runs fewer than 45 steps per second,
  75 % of the speed. That is 22 ms per step, 8 times the time of the M3 Pro on WebGPU and 2.8 times on WebGL2, on the
  whole lattice. Each lowering starts the run again.
- Not measured: a weak device.

## Consequences

- The app has a scene for the rules of shared cells, and a viewer sees the six settings at work in the strain card.
- `presets.test.ts` pins the values. A change of one of them needs new pictures first (`tests/pictures/rim.spec.ts`).
- The grid fit of ADR 0058 holds 45 scenes and 4,968 cases now. Closed rim changes no grid there.
- The e2e tests get one row more in a test that is there, with a small memory budget, and no new test: a new one can tip
  the shards of CI (ADR 0049).

## Open

- The look is near the video, not equal to it. The heads of the video are wider fans, and ours are rounder knobs. Our
  fringe has some deep bays, so the rim is not closed at every point.
- The rim does not last beyond about step 1,500.
