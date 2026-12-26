# 0110: The scene Closed rim

- Status: accepted. The owner decided on 2026-12-21 that the scene is built, and asked for the look of the video with a
  closed wall around the whole colony. An agent chose the values, the texts and the tests under the owner's delegation
  of 2026-11-12, and later the same day a Random turn of 0.06 in place of 0.02. The owner saw the pictures of both;
  there is no answer to them yet.
- Date: 2026-12-21
- Extends [ADR 0109](0109-rules-of-agents-that-share-cells.md): the first scene with the rules of shared cells.
- Extended by [ADR 0111](0111-look-ahead-five-in-closed-rim.md): Look ahead 5 in place of 4, so the rim opens later.
- Extended by [ADR 0112](0112-the-scene-siege.md): the scene Siege, made from Closed rim with four strains.
- Extended by [ADR 0113](0113-looks-that-keep-the-detail-of-shared-cells.md): Clear thin gel 1 and Bloom 0.3.
- Extended by [ADR 0116](0116-fine-traces-and-light-and-shade.md): Fine traces 1 and Light and shade 1.
- Extended by [ADR 0127](0127-the-growing-net-in-the-view-nebula.md) (2026-12-25): its rules in 3D, in the view Nebula.
- Extended by [ADR 0133](0133-the-joined-rules-and-living-dish.md) (2026-12-26): the scene Living dish has its
  strain and its look.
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
   | Random turn     | 0.06  | Slime life time       | 0     | Step order      | Move first    |

3. **Move first**, because every run that led to the values had that order. Thick trail is in units of trail, and the
   order of a step changes how much trail a cell holds (ADR 0109).
4. **No slime.** Over a long run the film that the colony leaves turns the holes grey. A run drawn with
   the film and without it has dark holes only without it (Random turn 0.02).
5. **60 steps per second**, half the default. The rim is then on the screen from about 7 to 25 seconds after the start.
   At the default speed that is 3 to 13 seconds.
6. **A lattice**, so the colony has the same room on every screen. It is the largest of all scenes. On a smaller grid
   the rim meets its own copy over the edge sooner.

## How the values were found

All runs of this part had a Random turn of 0.02. The next part tells how it became 0.06.

By eye, against frames of the video: four rounds with 62 kinds of settings and 2 seeds each, 126 runs (one kind ran
twice). A fifth round held the best kind and its neighbours: 3 Rotation angles, 2 densities and 6 seeds, 36 runs. No
measure ordered them: the score of ADR 0108 does not order good runs. What each change did, by eye:

- **More agents** give thick tubes and round holes: 0.8 to 1.2 per cell. Forms A and B have 0.6 and 0.4.
- **A Rotation angle just below the Sensor angle** gives round filled heads and a fringe that closes most of the rim.
  With 45°, above the Sensor angle of 37°, thin branched twigs stand there, and with 60° a few bare branches.
- **Too low a Rotation angle** lets one long arm shoot out of the colony. At step 700, over both densities:

  | Rotation angle | Runs with a long arm |
  | -------------- | -------------------- |
  | 34°            | 3 of 12              |
  | 35°            | 0 of 12              |
  | 36°            | 1 of 12              |

  An arm counts when the colony reaches more than 500 cells from the middle of the grid, to the left, right, up or
  down. The counts come from the whole pictures (style Agents, 1,200 px for the 1,536 cells). The four arms reach 556,
  727 and 730 cells and, in one run at 34°, over the edge of the grid (768). The other 32 runs reach 360 to 439 cells,
  so the limit is not critical. At 27°, 30° and 33° one of 2 seeds each has such an arm (735, 764 and 635 cells); the
  other seeds reach 431 to 480. With 12 runs each, the three angles do not differ for sure: 35° is the choice with the
  best count, not a proven optimum.

- **Look ahead** 5 and 6 slow the colony and thin its fringe. **Extra sensor distance** 40 gives fewer, larger holes, and
  20 a fine net. **Decay** 0.4 gives thinner tubes and many twigs.

The lists of the settings and the logs of all runs are in the archive of the logs (`research/flow/logs.tar.gz`), in the
folder `logs/engine/closed-rim-0110`. The lists ran on an earlier form of `tests/pictures/rim.spec.ts` that started from
form A. So where a list names no Rotation angle or no Uneven steps, it means 45° and 0.5, not the values of the scene.

## Random turn 0.06 in place of 0.02

With 0.02 some deep bays stayed in the rim. Three more rounds started from the scene with 0.02: 86 runs.

- **Round 6**, 17 changes of the scene, most of them of one setting, 2 seeds each. By eye, two came nearer to a closed
  rim without a long arm: a Random turn of 0.06, and a Crowd limit of 8. The rest gave long arms, a small colony, a
  bare rim or no gain. A Random turn of 0.12 closes the rim more than 0.06 at step 500 (0.64 against 0.56, by the
  measure below), but no better at steps 700 and 1,000, and it draws a few straight, thick tubes. A
  Step size of 0.6 with an Extra step of 4.4 has the most closed rays (0.70 at step 700), but one of its 2 seeds has a
  long arm.
- **Round 7**, 6 seeds each: a Crowd limit of 8, a Random turn of 0.06, and three mixes. Only 0.06 has more closed
  rays at step 700 than the scene with 0.02 in all 6 seeds: 0.08 more in the mean (sign-flip test over the pairs of
  seeds, p = 0.03). Two of the mixes have 0.03 and 0.04 more, but not in every seed (p = 0.38 and 0.19), so their gain
  is not clear.
- **Round 8**: 0.04 and 0.08 with 6 seeds, 0.06 on WebGL2 with 6 seeds, and 0.06 to step 8,000 with 2 seeds.

**The measure** (`research/front/closed-rim.py`) casts 1,440 rays from the middle of a picture. The rim is the farthest
bright pixel of a ray. A ray counts as closed when its rim lies at most 6 % of the median radius below the farthest rim
within 5° to each side. The table has the share of closed rays, and the longest ray over the median radius: the mean of
6 seeds, and the lowest to the highest or the largest seed. The row of 0.02 comes from round 5, which ran the values of
the scene on the older picture script; at step 1,000 it has only the 2 seeds of round 6. Both rounds give the same sum,
maximum and share of held cells for seeds 1 and 2 at step 700.

| Random turn | Closed, step 700 | Step 1,000     | Step 1,500 | Longest ray, step 700 |
| ----------- | ---------------- | -------------- | ---------- | --------------------- |
| 0.02        | 0.52 (0.41-0.57) | 0.55 (2 seeds) | 0.69       | 1.35, at most 1.52    |
| 0.04        | 0.52 (0.46-0.55) | 0.58           | 0.66       | 1.50, at most 1.99    |
| **0.06**    | 0.60 (0.56-0.62) | 0.63           | 0.67       | 1.26, at most 1.38    |
| 0.08        | 0.58 (0.53-0.64) | 0.65           | 0.66       | 1.28, at most 1.38    |

- **The gain is early.** It is there at step 700 and gone at step 1,500.
- **0.06 and 0.08 are alike.** 0.06 is the smaller change, and only it ran on WebGL2 and to step 8,000.
- **0.04 gave long arms** in 2 of 6 runs. Seed 6 passes the limit of 500 cells above (541). Seed 3 counts by eye: its
  arm is diagonal, so it reaches only 476 cells to the side. With 0.06 no run has an arm, by eye or by the limit: the
  colonies reach 353 to 387 cells. How the Rotation angle acts at 0.06 is not measured.
- **The other kinds of round 7** at step 700: a Crowd limit of 8 gives 0.52. With a Random turn of 0.05 on top it is
  0.55, and with a Sensor angle of 45° and a Rotation angle of 42° on top it is 0.56. A Crowd limit of 12 with a Random
  turn of 0.03 gives 0.53.
- **Limits.** The measure means nothing once the colony reaches the edges of the picture, from about step 2,500. It does
  not see how wide the heads are. No round gave the wide fans of the video.

The lists, the logs and the lines of the measure are in the same folder of the archive. Rounds 6 to 8 ran on
`tests/pictures/rim.spec.ts` of the repository.

## Results

- **Over time** (seeds 1 and 2): the heads and the rim stand at steps 400 to about 1,500. At step 2,500 the rim is open,
  and thin loose twigs reach the edges. At step 4,000 the net itself reaches them, and at step 8,000 an even net fills
  the grid.
- **Both backends agree.** The sum of the trail, its largest value and the share of the cells above 0.5 are equal to the
  last digit on WebGPU and WebGL2, for 6 seeds at steps 700 and 1,500 (M3 Pro), with a Random turn of 0.02 and of 0.06.
- **The time of a step** (steps 300 to 850, seed 1, M3 Pro, the median of 3 runs in turns): 2.71 ms on WebGPU and 8.17 ms
  on WebGL2. With a Random turn of 0.02 it is 2.67 and 8.03 ms. Measured only with 0.02: 2.28 and 5.73 ms with 0.8
  agents per cell (one run on each backend), and 60 frames and 58 steps per second in the app on WebGPU.
- **Every other scene keeps its settings**, and no file of the engine changes but a test. So their bytes stay.

## Slow and small devices

- **Memory.** The scene needs 350 MiB on WebGPU, 409 MiB on WebGL2 and 454 MiB on WebGL2 without float blending. The
  budget is 512 MiB without a memory hint or with one of 4 GB, so the lattice fits there on every backend.
- **A hint of 2 GB or less** loses the lattice. The scene then runs on the largest grid shaped like the screen that fits
  (ADR 0026), with 1.2 agents per cell, and a notice says so. The scene keeps the resolution of 1,536 for that case: a
  larger grid leaves the rim more room. `Engine.fit()` gives these cells on the long side. Where a field has three
  values, they are for WebGPU, WebGL2 and WebGL2 without float blending:

  | Window         | 2 GB                | 1 GB            | 0.5 GB        |
  | -------------- | ------------------- | --------------- | ------------- |
  | 16:9           | 1,536               | 1,024           | 768           |
  | 16:10          | 1,536, 1,536, 1,024 | 1,024           | 768, 768, 512 |
  | 4:3            | 1,024               | 1,024, 768, 768 | 512           |
  | Square         | 1,024               | 768             | 512           |
  | Phone, 390:844 | 1,536               | 1,024           | 768           |

- **The startup check** (`autoTune()` in `src/ui/state.svelte.ts`) never lowers a scene's own lattice (ADR 0026). A slow
  GPU then runs fewer steps per second, so the rim comes later, but it looks the same. The frames drop with the steps:
  at 60 steps per second the scene asks for one step per frame on a display of 60 Hz, and the frame budget
  (`src/engine/budget.ts`) never goes below one. In a model of that budget with 3 ms for the picture, a step of 14 ms
  still gives 59 frames per second, 22 ms gives 40, 30 ms gives 30 and 60 ms gives 16. Pan and zoom lag as much, and no
  notice says why.
- **This is accepted** (2026-12-21, an agent under the delegation), as for the start scene (ADR 0106). The rule of ADR 0026
  was made for lattices of at most 300 × 300 cells, so its reason that they are small does not hold here. Its other
  reason does: the scene needs its lattice, because a smaller grid takes the room of the rim. A budget below one step
  would add only frames that show the same state, and a pan would still wait for each step. A user of a slow GPU can
  pick a smaller grid.
- **On a grid shaped like the screen** the check lowers the grid when it runs fewer than 45 steps per second, 75 % of the
  speed. A step and its picture then take more than 22 ms. Each lowering starts the run again.
- Not measured: a weak device.

## Consequences

- The app has a scene for the rules of shared cells, and a viewer sees the six settings at work in the strain card.
- `presets.test.ts` pins the values. A change of one of them needs new pictures first (`tests/pictures/rim.spec.ts`).
- The grid fit of ADR 0058 holds 45 scenes and 4,968 cases now. Closed rim changes no grid there.
- The e2e tests get one row more in a test that is there, with a small memory budget, and no new test: a new one can tip
  the shards of CI (ADR 0049).

## Open

- The look is near the video, not equal to it. The heads of the video are wider fans, and ours are rounder knobs. Our
  fringe still has some bays, so the rim is not closed at every point.
- The rim does not last beyond about step 1,500.
