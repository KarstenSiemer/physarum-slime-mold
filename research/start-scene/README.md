# The start scene on a lattice of 1,024 × 1,024 cells

This folder belongs to [ADR 0106](../../docs/adr/0106-the-start-scene-on-1024-cells.md). The first part of this page
tells in plain words what was measured. The rest is a reference: one command for each check.

## The story in one page

**The question.** On 2026-12-20 the owner found the start scene Three strains too coarse: 384 × 384 cells are fine for a
test, but the start of the app looks cheap. He chose a lattice of 1,024 × 1,024 cells. Every length of an agent is in
cells: the sensor distance of 7, a tube of about 4 cells, the growth windows. So a larger lattice gives a finer network
in the same dish. The foods are in the frame of the dish and grow with it. The flow in the tubes thins the mesh with 16
steps of its solver per step of the model, and those reach no farther on a larger grid. Do the meshes still thin into
three networks on the foods? And what does a step cost?

**Step 1: the campaign.** `lattice.gpu.test.ts` runs the scene in the real engine on WebGPU, seeds 1 to 10, to step
16,000, on 384 × 384 cells and on 1,024 × 1,024 cells. Every 250 steps to step 4,000, then every 500 steps, it reads
the agents, the foods that each strain covers, the trail in the dish, the cells where two strains meet, and the tubes
of each strain. Seed 1 on 1,024 cells ran on to step 40,000.

**Step 2: what it shows.** Medians of 10 seeds, the spread in brackets (`summary.ts`; the parts: `networks.ts`):

| What                                             | 384 × 384               | 1,024 × 1,024           |
| ------------------------------------------------ | ----------------------- | ----------------------- |
| The meshes of two strains meet                   | 250 (250 to 500)        | 1,000 (750 to 1,250)    |
| Every strain covers all 12 foods                 | 1,000 (750 to 1,250)    | 2,375 (2,250 to 2,750)  |
| Trail on 99 % of the dish                        | 1,000 (750 to 1,250)    | 2,750 (2,500 to 3,000)  |
| The most agents                                  | 29,339                  | 199,860                 |
| Thinned: agents within 10 % of the late level    | 8,500 (6,500 to 10,000) | 9,000 (8,000 to 10,000) |
| Largest parts on all 12 foods from then on       | 1,000 (750 to 1,250)    | 5,750 (2,500 to 8,500)  |
| A strain in ≤ 2 parts, samples from 10,000       | 54 %                    | 60 %                    |
| All three in ≤ 2 parts, samples from 10,000      | 15 %                    | 26 %                    |
| Agents at the late level, steps 12,000 to 16,000 | 10,259                  | 25,814                  |
| Tube cells of all strains per cell of the dish   | 0.46                    | 0.16                    |

The meshes need more steps to cover the foods and fill the larger dish: 2.4 and 2.75 times as many, and the dish is 2.67
times as wide. The thinning does not: the agents fall to their late level in about the same number of steps on both
lattices.

The tubes are the cells where the memory of the flow of a strain holds a tube. A part is a set of such cells of one
strain that touch, with 30 cells or more. On 1,024 cells the largest part of each strain touches all 12 foods in every
sample from step 8,500 on, in all 10 seeds (from 2,500 to 8,500 by seed). But the networks do not settle into one or two
parts for good. Small parts break off and join again. From step 10,000 to step 16,000 a strain is in at most 2 parts in
233 of 390 samples (60 %), and all three strains at once in 34 of 130 (26 %). The most parts of a strain in that window
are 4 to 9, by seed. At step 16,000 only seeds 3, 4 and 9 have every strain in at most 2 parts; seed 7, for example, has
2, 4 and 7. On 384 cells the shares are 54 % and 15 %, and the most parts 5 to 8, so the larger lattice does not make
the networks fall apart more. Seed 1 ran on to step 40,000: from step 16,500 on the largest part of every strain touches
all 12 foods in all 48 samples, a strain is in at most 2 parts in 66 % of them, and at step 40,000 the strains are in
12, 5 and 6 parts. The late network of 1,024 cells covers a third as much of the dish: the finer network the owner asked
for.

**Step 3: the two backends.** WebGL2 ran seeds 1 to 6 to step 1,500. At step 1,500 the agents had a median of 30,649
on WebGPU (26,390 to 35,878) and 34,611 on WebGL2 (21,044 to 36,532), with means of 30,789 and 30,811. The tube cells
were 129,006 and 146,435 (102,605 to 164,969 over both), the trail lay on 0.33 and 0.32 of the dish. The spreads
overlap; no backend grows twice as fast.

**Step 4: the time of a step.** `bench.gpu.test.ts` in turns on the M3 Pro, step 4,053, seed 1: 23.6 ms per step on
1,024 cells and 2.24 ms on 384 cells on WebGPU (two rounds each), 24.7 ms and 2.95 ms on WebGL2. That is 10.5 times the
time for 7.1 times the cells. A first run of the bench, right after the WebGL2 campaign, gave 33.5 ms and 5.26 ms on
WebGPU (`bench-first.jsonl`). It did not repeat: the two rounds in turns agree with the 23.4 ms of the campaign. In the
built app (`app.spec.ts`, a window of 1,440 × 900 at 2 pixels per point) the scene runs at 31 to 33 steps per second
instead of 116. A visitor sees the full dish after 84 s (step 2,700) instead of 9 s (step 1,000 on 384 cells). The
agents are near their late level after 286 s (step 9,000, the median of `thinned`) instead of about 73 s (step 8,500);
by step 9,000 the largest part of each strain is on all 12 foods in every seed. The `watch` text of the scene names that
step. The engine exists after 0.2 s either way, with the shaders in the cache.

**Step 5: the memory.** The engine counts 443 B per cell and 38 B per agent on WebGPU, 443.56 B and 60 B on WebGL2
(`fit.ts`). On 1,024 × 1,024 cells that is 452.5 MiB on WebGPU and 458.6 MiB on WebGL2. A browser without a memory hint
has a budget of 512 MiB, so the lattice fits on both backends. A device with a hint of 2 GB or less has 256 MiB or less
and runs the scene on the largest grid shaped like the screen that fits, up to the resolution of the scene. The first
build of the branch left the resolution of 512 of `jones()`: every such device ran on 512 cells on the long side (256 on
some canvases at 0.5 GB), a dish of 302 cells across on 16:10. The scene now asks for 1024. On the six canvases of
`research/electrode/fit.ts` (16:10, 16:9 at two sizes, 16:9 small, a phone upright, a square) `fit.ts` gives:

| Memory hint | WebGPU                     | WebGL2                         | Dish on 16:10 |
| ----------- | -------------------------- | ------------------------------ | ------------- |
| none, 4 GB  | the lattice                | the lattice                    | 968           |
| 2 GB        | 1024; 768 on 16:10 and 1:1 | 1024; 768 on 16:10, 512 on 1:1 | 454           |
| 1 GB        | 512; 768 on the phone      | 512; 768 on the phone          | 302           |
| 0.5 GB      | 512; 256 on 16:10 and 1:1  | 512; 256 on 16:10 and 1:1      | 151           |

Before, on 384 × 384 cells, every one of these devices held the lattice, a dish of 363 cells, except WebGL2 with float
blending at 0.5 GB. WebGL2 without float blending gets the same grids as WebGPU. On a lattice the resolution sets
nothing else: the grid comes from the lattice (`gridOf()` in `src/engine/sizing.ts`), and `Engine.fit()` reads the
resolution only when the lattice does not fit.

Such a grid is a grid shaped like the screen for the startup check: `deviceAdjusted()` in `src/ui/state.svelte.ts` drops
the lattice from the scene's base, so the rule of ADR 0026 for a scene's own lattice does not spare it. The check lowers
a grid below 75 % of the steps it asks for, at most twice and not below 512 cells (`src/ui/tune.ts`), and each lowering
starts the run again. The 512 of before was never lowered. An estimate, not measured: a grid of 768 × 480 cells takes
22 to 33 ms per step on a GPU 4 times slower than the M3 Pro, 30 to 45 steps per second of the 90 the check asks for. So
a weak device with a hint of 2 GB will probably end on 512 cells after one or two restarts. ADR 0106, decision 4, keeps
the resolution of 1024: the scenes on a grid shaped like the screen at 1024 or 1536 cells pass the same check.

**Step 6: the bytes of the other scenes.** The digests of every scene after 500 steps on both backends, with the
state of the flow, on `main` and on the branch: 66 of 68 runs are equal. The two others are Three strains on WebGPU
and on WebGL2, whose lattice changed.

## Commands

The campaign, about 7 minutes per seed on 1,024 cells and 1 minute on 384 cells (WebGPU, M3 Pro). One GPU job at a
time:

```bash
VITE_SIDE=1024 VITE_SEEDS=1 VITE_STEPS=40000 VITE_SNAPS=1500,2500,6000,10000,40000 VITE_NAME=g1024 npx vitest run --config research/vitest.config.ts research/start-scene/lattice.gpu.test.ts
VITE_SIDE=1024 VITE_SEEDS=2-10 VITE_STEPS=16000 VITE_NAME=g1024 npx vitest run --config research/vitest.config.ts research/start-scene/lattice.gpu.test.ts
VITE_SIDE=384 VITE_SEEDS=1-10 VITE_STEPS=16000 VITE_SNAPS=2500,8000,16000 VITE_NAME=g384 npx vitest run --config research/vitest.config.ts research/start-scene/lattice.gpu.test.ts
VITE_SIDE=1024 VITE_KIND=webgl2 VITE_SEEDS=1-6 VITE_STEPS=1500 VITE_NAME=g1024-webgl2 npx vitest run --config research/vitest.config.ts research/start-scene/lattice.gpu.test.ts
node --import ./research/flow/register.mjs research/start-scene/summary.ts research/start-scene/out/g1024-s*.jsonl
node --import ./research/flow/register.mjs research/start-scene/networks.ts research/start-scene/out/g1024-s*.jsonl
node research/start-scene/pictures.mjs
```

The time of a step, in turns (`VITE_KINDS=webgl2` for the other backend):

```bash
VITE_KINDS=webgpu VITE_SCENES=three-networks VITE_FLOWS=on VITE_PATCH='{"lattice":[1024,1024]}' VITE_NAME=g106-turn-1024-r1 npx vitest run --config research/vitest.config.ts research/flow/engine/bench.gpu.test.ts
```

The wait of a visitor, after `npm run build` (SITE: the folder of another checkout, built, to compare):

```bash
STEPS=800,1000,2700,8000,9000 npx playwright test --config research/start-scene/playwright.config.ts
```

The memory and the grid by backend, memory hint and canvas:

```bash
node --import ./research/flow/register.mjs research/start-scene/fit.ts
```

The digests, on `main` and on the branch, as in part 27 of `research/flow/README.md`:

```bash
VITE_FLOW=1 VITE_NAME=g106-digest-branch npx vitest run --config research/vitest.config.ts research/flow/engine/digest.gpu.test.ts
node --import ./research/flow/register.mjs research/flow/summary.ts digests research/flow/out/engine/g106-digest-branch.jsonl research/flow/logs/engine/start-scene-0106/digest-main.jsonl
```

The logs of these runs are in `research/flow/logs.tar.gz`, under `engine/start-scene-0106/`
(`node --import ./research/flow/register.mjs research/flow/logs.ts` unpacks them).
