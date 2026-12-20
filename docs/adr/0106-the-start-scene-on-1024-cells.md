# 0106: The start scene runs on a lattice of 1,024 × 1,024 cells

- Status: accepted. The owner chose the lattice on 2026-12-20. The campaign, the texts and the tests are the work of
  an agent under the owner's delegation of 2026-11-12.
- Date: 2026-12-20
- Extends [ADR 0032](0032-scenes-for-the-flow.md): its reason of cost for 384 × 384 cells no longer holds for the
  start scene. Extends [ADR 0064](0064-the-scenes-run-the-rules-of-the-organism.md), which made Three strains the
  start scene.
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
3. The campaign ran first, and the flow thins the meshes as before (Results). Had it not, the scene would have kept its
   lattice until the owner decided again.
4. A device that cannot hold the lattice runs the scene on a grid shaped like the screen, of at most 512 cells on the
   long side (ADR 0026). This record keeps that rule; a second lattice for such a device is an open point of the owner
   (`TODO.md`).
5. The texts `watch` and `why` of the scene give the new steps and the new lattice.
6. The e2e tests keep their scenes. Two tests of `tests/e2e/scenes.spec.ts` open the start scene; one of them names
   the lattice in its notice.

## Results

WebGPU on an M3 Pro, seeds 1 to 10 on each lattice, medians with the spread (`research/start-scene/`):

| What                                          | 384 × 384               | 1,024 × 1,024            |
| --------------------------------------------- | ----------------------- | ------------------------ |
| The meshes of two strains meet                | 250 (250 to 500)        | 1,000 (750 to 1,250)     |
| Trail on 99 % of the dish                     | 1,000 (750 to 1,250)    | 2,750 (2,500 to 3,000)   |
| Thinned: agents within 10 % of the late level | 8,500 (6,500 to 10,000) | 9,000 (8,000 to 10,000)  |
| Three networks, each on all 12 foods          | -                       | 10,750 (9,000 to 14,500) |
| Tube cells per cell of the dish, late         | 0.46                    | 0.16                     |
| A step, `bench.gpu.test.ts`, WebGPU / WebGL2  | 2.24 / 2.95 ms          | 23.6 / 24.7 ms           |
| Steps per second in the built app             | 116                     | 31 to 33                 |

- **The flow.** The meshes fill the larger dish 2.75 times later, but the flow thins them in about the same steps.
  Every seed ends with three networks, each in one or two parts that touch all 12 foods. The late tubes cover a third
  as much of the dish. Seed 1 keeps its three networks to step 40,000.
- **The backends.** WebGL2 ran seeds 1 to 6 to step 1,500: agents with a mean of 30,811 against 30,789 on WebGPU, and
  spreads that overlap.
- **The memory.** A browser without a memory hint has 512 MiB: the lattice fits on both backends. A device with a hint
  of 2 GB or less runs on a grid of 512 cells shaped like the screen (`research/start-scene/fit.ts`).
- **The bytes.** The digests of every scene after 500 steps on both backends: 66 of 68 runs are equal; the other two
  are Three strains.
- **The e2e tests.** `tests/e2e/scenes.spec.ts` took 37.5 s before and after on the M3 Pro; the test that opens the
  start scene and then the Maze took 6.7 and 6.6 s.

## Consequences

- The network of the start scene is finer, and its tubes keep their width in cells.
- A visitor waits longer. On the M3 Pro the dish is full after 84 s instead of 9 s, and the three networks stand after
  about 290 s instead of about 73 s. The `watch` text gives steps, not seconds.
- The startup check never lowers a scene's own lattice (ADR 0026). A GPU four times slower than the M3 Pro would run
  the scene at about 8 steps per second. Not measured on such a device.
- A device with a memory hint of 2 GB or less gets a smaller dish than before: 302 cells across on 16:10 instead of 363.
- Not measured: the e2e tests on SwiftShader in the image of CI, the flux error of the flow against the exact solve
  on 1,024 cells (the method of ADR 0029, decision 6), and a weak device.
