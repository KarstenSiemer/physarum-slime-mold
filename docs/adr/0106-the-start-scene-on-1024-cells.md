# 0106: The start scene runs on a lattice of 1,024 × 1,024 cells

- Status: accepted. The owner chose the lattice on 2026-12-20. The campaign, the texts and the tests are the work of
  an agent under the owner's delegation of 2026-11-12.
- Date: 2026-12-20
- Extends [ADR 0032](0032-scenes-for-the-flow.md): its reason of cost for 384 × 384 cells no longer holds for the
  start scene. Extends [ADR 0064](0064-the-scenes-run-the-rules-of-the-organism.md), which made Three strains the
  start scene.
- Extended by [ADR 0148](0148-the-app-opens-with-living-dish.md) (2027-01-01): Living dish is the start scene.
- The measurements and their commands: [`research/start-scene/README.md`](../../research/start-scene/README.md).

## Context

- The owner on 2026-12-20: the default resolution is too low; 384 × 384 cells are fine for tests, but as the default
  it looks cheap.
- The start scene Three strains (`three-networks`) ran on the lattice `L384()`, as Food ring, Rival networks and
  Fleeing light do. ADR 0032 gave two reasons: the same picture on every screen, and 147,456 cells, "fewer than the
  512 × 320 of the Maze".
- Every length of an agent is in cells: the sensor distance of 7, a tube of about 4 cells, the growth windows
  (`docs/model.md`). So the lattice sets how fine the network is in the dish. The foods are in the frame of the dish
  and grow with it: a radius of 5.4 cells on 384 cells, 14.3 on 1,024.
- The research of 2026-12-20 measured 1,536 × 1,536 cells: 56 to 61 ms per step on an M3 Pro, about 1,018 MiB on
  WebGPU, and no fit on WebGL2. It estimated 1,024 × 1,024 cells at about 7 times the cells, within 512 MiB on both
  backends. It also warned that the flow solver (16 steps of its solver per step of the model) reaches no farther on a
  larger grid: by the formulas of ADR 0029, a chain of more than about 666 cells loses its tuned rate. The dish on
  1,024 cells is 968 cells wide.

## Options

1. **768 × 768 cells**: 4 times the cells, 254 to 258 MiB.
2. **1,024 × 1,024 cells**: 7.1 times the cells, 452.5 MiB on WebGPU and 458.6 MiB on WebGL2.
3. **1,536 × 1,536 cells**: only with a faster flow solver and on WebGPU with 8 GB.

## Decision

1. The owner chose option 2. Three strains runs on a lattice of 1,024 × 1,024 cells (`L1024()` in
   `src/model/presets.ts`). Food ring, Rival networks and Fleeing light keep `L384()` and their bytes.
2. Nothing else of the scene changes. The foods stay in the frame of the dish, and each strain starts with about 50
   agents, as before. So the dish shows the same layout with a network 2.67 times finer.
3. The campaign ran first (Results). On 1,024 cells the agents settle at about the same step as on 384 cells, and the
   tubes in the memory of the flow keep a part of each strain on all 12 foods. Had they not, the scene would have kept
   its lattice until the owner decided again. No run isolates the flow: there is no run without it on 1,024 cells, and
   its flux error there is not measured.
4. A device that cannot hold the lattice runs the scene on the largest grid shaped like the screen that fits (ADR 0026).
   The scene asks for a resolution of 1024, so that grid has up to 1024 cells on the long side; before, it had the 512
   of `jones()`. The resolution counts nowhere else: on a lattice the grid comes from the lattice (`gridOf()` in
   `src/engine/sizing.ts`), and `Engine.fit()` reads it only when the lattice does not fit. A device with a hint of 2 GB
   then gets 768 or 1024 cells on the long side (512 on WebGL2 on a square canvas), one with 1 GB 512 (768 on a phone
   upright), one with 0.5 GB 256 or 512 (`research/start-scene/fit.ts`). A second lattice for such a device is an open
   point of the owner (`TODO.md`). Decided by an agent under the owner's delegation, after a review of 2026-12-20.

   The startup check then treats that grid as a grid shaped like the screen. `deviceAdjusted()` in
   `src/ui/state.svelte.ts` sets the scene's base to no lattice and the new resolution, so `autoTune()` no longer sees
   the scene's own lattice, and the rule of ADR 0026 that spares it does not hold. The check lowers a grid that runs
   fewer than 75 % of the steps it asks for: one step of resolution at a time, at most twice in a session, never below
   512 cells (`MIN_SPEED_SHARE`, `MAX_LOWERINGS` and `MIN_GRID` in `src/ui/tune.ts`). Each lowering builds a new grid,
   starts the run again and shows the notice "Lowered the grid to … cells for smooth playback". The fallback of 512
   before was `MIN_GRID`, so the check never lowered it.

   An estimate, not measured on such a device: the time of a step grows at least with the cells. On the M3 Pro a step
   took 2.24 ms on 384 × 384 cells and 23.6 ms on 1,024 × 1,024 (Results). A grid of 768 × 480 cells (16:10) then
   takes about 5.6 to 8.3 ms on the M3 Pro, and 22 to 33 ms on a GPU 4 times slower: 30 to 45 steps per second, below
   the 90 that the check asks for (75 % of 120). So on a weak GPU with a hint of 2 GB the check will probably lower
   the grid once or twice, to 512 cells, in its first 15 s of active time, and the run starts again each time.

   The scene keeps the resolution of 1024 all the same. Five scenes on a grid shaped like the screen already ask for
   1024 or 1536 cells: Three-strain weave and Two-strain weave the default of 1536, Cyclones, Dunes and Dot grid 1024.
   They pass the same check, so a lowering on a weak device is the normal path of ADR 0026, not a defect of this
   scene. Decided by the coordinating agent under the owner's delegation, after a review of 2026-12-21.

5. The texts `watch` and `why` of the scene give the new steps and the new lattice. `watch` names step 9,000: by then
   the agents are near their late level in the median seed, and the largest part of each strain is on all 12 foods in
   every seed.
6. The e2e tests keep their scenes. Five e2e tests build the start scene: the test of its name in
   `tests/e2e/scenes.spec.ts` on two viewports, two tests there with a slow start of the GPU that then switch to the
   Maze, and the fresh start in `tests/e2e/app.spec.ts`. All of them set a memory hint of 0.25 GB, a budget of 32 MiB.
   On every canvas of `fit.ts` the scene then runs on 256 cells on the long side, on 384 or 1,024 cells and at a
   resolution of 512 or 1024. No e2e test holds the lattice of 1,024 cells. The test of the name checks the notice
   that names the lattice.

## Results

WebGPU on an M3 Pro, seeds 1 to 10 on each lattice, medians with the spread (`research/start-scene/`):

| What                                          | 384 × 384               | 1,024 × 1,024           |
| --------------------------------------------- | ----------------------- | ----------------------- |
| The meshes of two strains meet                | 250 (250 to 500)        | 1,000 (750 to 1,250)    |
| Trail on 99 % of the dish                     | 1,000 (750 to 1,250)    | 2,750 (2,500 to 3,000)  |
| Thinned: agents within 10 % of the late level | 8,500 (6,500 to 10,000) | 9,000 (8,000 to 10,000) |
| Largest parts on all 12 foods from then on    | 1,000 (750 to 1,250)    | 5,750 (2,500 to 8,500)  |
| A strain in ≤ 2 parts, samples from 10,000    | 54 %                    | 60 %                    |
| All three in ≤ 2 parts, samples from 10,000   | 15 %                    | 26 %                    |
| Tube cells per cell of the dish, late         | 0.46                    | 0.16                    |
| A step, `bench.gpu.test.ts`, WebGPU / WebGL2  | 2.24 / 2.95 ms          | 23.6 / 24.7 ms          |
| Steps per second in the built app             | 116                     | 31 to 33                |

- **The networks.** The meshes fill the larger dish 2.75 times later, but the agents fall to their late level in about
  the same steps. A part is a set of tube cells of one strain that touch, of 30 cells or more
  (`research/start-scene/networks.ts`). On 1,024 cells the largest part of each strain touches all 12 foods in every
  sample from step 8,500 on, in all 10 seeds. Small parts break off and join again: from step 10,000 to 16,000 a strain
  is in at most 2 parts in 60 % of the samples, all three at once in 26 %, and the most parts of a strain in a seed are
  4 to 9. At step 16,000 only seeds 3, 4 and 9 have every strain in at most 2 parts. On 384 cells the shares are 54 %
  and 15 %, and the most parts 5 to 8. Seed 1 ran to step 40,000: the largest parts stay on all foods in every sample,
  and at step 40,000 its strains are in 12, 5 and 6 parts. The late tubes cover a third as much of the dish.
- **The backends.** WebGL2 ran seeds 1 to 6 to step 1,500: agents with a mean of 30,811 against 30,789 on WebGPU, and
  spreads that overlap.
- **The memory.** A browser without a memory hint has 512 MiB: the lattice fits on both backends. A device with a hint
  of 2 GB or less runs on a grid shaped like the screen (decision 4, `research/start-scene/fit.ts`).
- **The bytes.** The digests of every scene after 500 steps on both backends: 66 of 68 runs are equal; the other two
  are Three strains.
- **The e2e tests.** `tests/e2e/scenes.spec.ts` took 37.5 s before and after on the M3 Pro; the test that opens the
  start scene and then the Maze took 6.7 and 6.6 s.

## Consequences

- The network of the start scene is finer, and its tubes keep their width in cells.
- A visitor waits longer. On the M3 Pro the dish is full after 84 s (step 2,700) instead of 9 s (step 1,000), and the
  agents are near their late level (thinned, the median seed) after 286 s (step 9,000) instead of about 73 s (step
  8,500). The `watch` text gives steps, not seconds.
- The scene asks for 120 steps per second, the default speed. On the M3 Pro it runs 31 to 33, 26 to 28 % of that. The
  startup check lowers a grid that runs fewer than 75 % of the steps it asks for (`MIN_SPEED_SHARE` in
  `src/ui/tune.ts`). Only the rule of ADR 0026 keeps it from lowering this scene: it never lowers a scene's own lattice
  and does not count its time. A GPU four times slower than the M3 Pro would run the scene at about 8 steps per second.
  Not measured on such a device. On a device that cannot hold the lattice the rule does not hold, and the check will
  probably lower the grid (decision 4).
- A device with a memory hint of 2 GB starts with a larger dish than before: 454 cells across on 16:10 instead of 363.
  On a weak GPU the startup check will probably lower it to 512 cells, a dish of 302 cells, and start the run again
  once or twice (decision 4, an estimate). One with a hint of 1 GB gets a smaller dish: 302 cells. One with a hint of 0.5 GB gets 151 cells; before, only WebGL2 with float
  blending lost the lattice there.
- Not measured: the e2e tests on SwiftShader in the image of CI, a run without the flow on 1,024 cells, the flux error
  of the flow against the exact solve on 1,024 cells (the method of ADR 0029, decision 6), and a weak device.
