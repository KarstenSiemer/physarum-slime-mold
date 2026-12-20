# The start scene on a lattice of 1,024 × 1,024 cells

This folder belongs to [ADR 0106](../../docs/adr/0106-the-start-scene-on-1024-cells.md). The first part of this page
tells in plain words what was measured. The rest is a reference: one command for each check.

## The story in one page

**The question.** On 2026-12-20 the owner found the start scene Three strains too coarse: 384 × 384 cells are fine
for a test, but the start of the app looks cheap. He chose a lattice of 1,024 × 1,024 cells. Every length of an agent
is in cells: the sensor distance of 7, a tube of about 4 cells, the growth windows. So a larger lattice gives a finer
network in the same dish. The foods are in the frame of the dish and grow with it. The flow in the tubes thins the
mesh with 16 steps of its solver per step of the model, and those reach no farther on a larger grid. Does the flow
still thin the meshes into three networks? And what does a step cost?

**Step 1: the campaign.** `lattice.gpu.test.ts` runs the scene in the real engine on WebGPU, seeds 1 to 10, to step
16,000, on 384 × 384 cells and on 1,024 × 1,024 cells. Every 250 steps to step 4,000, then every 500 steps, it reads
the agents, the foods that each strain covers, the trail in the dish, the cells where two strains meet, and the tubes
of each strain. Seed 1 on 1,024 cells ran on to step 40,000.

**Step 2: what it shows.** Medians of 10 seeds, the spread in brackets (`summary.ts`):

| What                                             | 384 × 384               | 1,024 × 1,024            |
| ------------------------------------------------ | ----------------------- | ------------------------ |
| The meshes of two strains meet                   | 250 (250 to 500)        | 1,000 (750 to 1,250)     |
| Every strain covers all 12 foods                 | 1,000 (750 to 1,250)    | 2,375 (2,250 to 2,750)   |
| Trail on 99 % of the dish                        | 1,000 (750 to 1,250)    | 2,750 (2,500 to 3,000)   |
| The most agents                                  | 29,339                  | 199,860                  |
| Thinned: agents within 10 % of the late level    | 8,500 (6,500 to 10,000) | 9,000 (8,000 to 10,000)  |
| Three networks: at most 2 parts, on every food   | (a whole mesh)          | 10,750 (9,000 to 14,500) |
| Agents at the late level, steps 12,000 to 16,000 | 10,259                  | 25,814                   |
| Tube cells of all strains per cell of the dish   | 0.46                    | 0.16                     |

The meshes need more steps to cover the foods and fill the larger dish: 2.4 and 2.75 times as many, and the dish
is 2.67 times as wide. The thinning
does not: the flow thins the meshes in about the same number of steps on both lattices. On 1,024 cells every seed
ends with three networks, each in one or two parts that touch all 12 foods, wound around each other. On 384 cells a
whole mesh is often one such part, so that measure says little there. The late network of 1,024 cells covers a
third as much of the dish: the finer network the owner asked for. Seed 1 keeps its three networks to step 40,000.

**Step 3: the two backends.** WebGL2 ran seeds 1 to 6 to step 1,500. At step 1,500 the agents had a median of 30,649
on WebGPU (26,390 to 35,878) and 34,611 on WebGL2 (21,044 to 36,532), with means of 30,789 and 30,811. The tube cells
were 129,006 and 146,435 (102,605 to 164,969 over both), the trail lay on 0.33 and 0.32 of the dish. The spreads
overlap; no backend grows twice as fast.

**Step 4: the time of a step.** `bench.gpu.test.ts` in turns on the M3 Pro, step 4,053, seed 1: 23.6 ms per step on
1,024 cells and 2.24 ms on 384 cells on WebGPU (two rounds each), 24.7 ms and 2.95 ms on WebGL2. That is 10.5 times
the time for 7.1 times the cells. A first run of the bench, right after the WebGL2 campaign, gave 33.5 ms and 5.26 ms
on WebGPU (`bench-first.jsonl`). It did not repeat: the two rounds in turns agree with the 23.4 ms of the campaign. In
the built app (`app.spec.ts`, a window of 1,440 × 900 at 2 pixels per point) the scene runs at 31 to 33 steps per
second instead of 116. A visitor sees the full dish after 84 s (step 2,700) instead of 9 s (step 1,000 on 384 cells),
and three networks after 286 s (step 9,000) instead of about 73 s (step 8,500). The engine exists after 0.2 s either
way, with the shaders in the cache.

**Step 5: the memory.** The engine counts 443 B per cell and 38 B per agent on WebGPU, 443.56 B and 60 B on WebGL2
(`fit.ts`). On 1,024 × 1,024 cells that is 452.5 MiB on WebGPU and 458.6 MiB on WebGL2. A browser without a memory
hint has a budget of 512 MiB, so the lattice fits on both backends. A device with a hint of 2 GB or less has 256 MiB
or less and runs the scene on a grid shaped like the screen of 512 cells on the long side (256 on a square canvas at
0.5 GB). Before, such a device held 384 × 384 cells, except on WebGL2 with float blending at 0.5 GB.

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
