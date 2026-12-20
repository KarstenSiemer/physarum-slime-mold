# 0105: Build the passes before the first step, beside the frames

- Status: accepted. Decision of an agent under the owner's delegation of 2026-11-12, on the owner's report of
  2026-12-20.
- Date: 2026-12-20
- Extends [ADR 0049](0049-build-the-diffusion-and-outline-passes-at-their-first-use.md), which builds a pass at its
  first use.

## Context

- The owner, 2026-12-20: at the first start of the app the wait until the dish is drawn and the slime moves is too
  long.
- Measured on an M3 Pro (Metal), Chromium 1259, with every shader changed by a salt so that no cache of the browser
  helps (a first start), 6 runs: on `main` WebGPU reached step 10 at 3.8 s and showed its first frame at 3.7 s.
  WebGL2 reached step 10 at 2.0 s. A second start, with the caches, took 0.3 s.
- Where the time went on WebGPU: the first step built about 28 compute pipelines with the blocking
  `createComputePipeline`, one after the other (the passes of ADR 0049 and ADR 0020 at their first use). The start
  built 14 pipelines async (`Kernels.get` on `main`). 8 of them are for passes that the start scene does not run: it
  starts with the variants of `init`, `claimStart` and `settleStart` for a capacity, moves with the variants of
  `advance`, `claim` and `settle` for the flow, and runs no `replace` and no `refresh`. The render, bloom and exposure
  pipelines were built blocking. The GPU process compiled one pipeline at a time, and a frame waited for all of them.
- On WebGL2 the start checked the link status of each program in turn, and each check waited for its compiler: 1.8 s.
- ADR 0049 keeps the start short in the e2e tests on SwiftShader: a pass that every start builds adds to every test.
  So the engine must not wait for more passes before it exists.

## Decision

1. WebGPU: the kernels are sets of pipelines (`PipelineSet` in `sim.ts`). `prepare()` builds the sets that the
   settings run with `createComputePipelineAsync`, all at once, with the same layouts. The sync build at the first
   use stays as the fallback. `Simulation.create` waits only for the start, the census, the paint and, with
   collisions, the occupancy pass. With walls the sets hold the two clearance passes (`Kernels.clearanceSet()`, both
   models) and, in the extended model, the agent passes whose sensors check for walls (`walledSet()`). A paint of a
   wall builds nothing: the next step measures the clearance before its agent passes (`clearanceDue`).
2. WebGL2: `GlSim.prepare()` starts every program that the settings run and asks for the link status without waiting
   (`KHR_parallel_shader_compile`), every 4 ms. The start compiles its eager programs all at once before it checks
   any of them. The clearance program of the walls is a set of its own, as on WebGPU, and the next step runs it.
3. The engine (with the option `prepare`, which the app sets) starts the build after a new simulation, a load, a
   paint or a change of the settings, at the latest at the next frame (`Engine.prepareSteps()`). It asks first for the
   base of the picture (`Backend.prepare()`): the render pass of the variant that the scene draws, the height pass of
   the gel, the pass of the coarse map of the trail when the view is zoomed out, and the bloom. Then it asks for the
   passes of the steps, then for the rest of the picture: the film, the skirt and the scent view. The compiler takes
   them in this order. Until the base and the passes of the steps are built, the frames draw and the steps wait, so a
   frame shows the dish before the first step. The steps do not wait for the rest of the picture. The seed of the
   colonies at the food waits too, and the strokes after it. Steps asked for by hand (`frame(now, n)`) run at once and
   build what they lack. Tests without the option behave as before. WebGL2 compiles the base of the picture with its
   start and the rest at the first frame, so it has no `Backend.prepare()`.
4. Render: the render, height, coarse-trail, bloom and exposure pipelines are built with
   `createRenderPipelineAsync` or `createComputePipelineAsync`. The variant that the scene draws (with or without the
   environment) comes first; the other only when a frame needs it. A frame without its pipelines draws nothing and
   the canvas keeps what it shows. An export (`capture()`) waits for the bloom, then for the render passes, again
   until no paint changed what the frame draws during the wait. `Renderer.capture()` throws when a pipeline of the
   frame is still missing, so an export is never blank without an error. The capture of WebGL2 checks its programs
   and draws in one go, without a wait between them.
5. Only the passes that the settings run are built. A change of the settings or a wall that needs new passes starts
   their build again.
6. 2026-12-20, after a review: decisions 3 and 4 asked for the picture only at the first frame, after the paint of the
   scene had asked for the passes of the steps. So the render pass waited behind about 20 compute passes. The engine
   now asks for the base of the picture first, and the steps wait for it (decision 3). The paint of a wall built the
   passes for walls blocking; now the build before the steps holds them (decision 1).

## Consequences

Measured as above, 6 first starts and 3 second starts each, medians. The first version of this decision (commit
`1a5137c`, without decision 6), on a quiet machine:

| Start, backend | First frame, main → branch | Step 10, main → branch | Step 100, main → branch |
| -------------- | -------------------------- | ---------------------- | ----------------------- |
| first, WebGPU  | 3.73 s → 0.79 s            | 3.82 s → 0.80 s        | 4.60 s → 1.59 s         |
| first, WebGL2  | 1.95 s → 0.47 s            | 2.04 s → 0.74 s        | 2.91 s → 1.56 s         |
| second, WebGPU | 0.21 s → 0.16 s            | 0.30 s → 0.23 s        | 1.09 s → 1.02 s         |
| second, WebGL2 | 0.27 s → 0.15 s            | 0.37 s → 0.27 s        | 1.65 s → 1.12 s         |

Decision 6 against `1a5137c`, the two builds in turns, first starts (6 each) on a machine where another browser of
a test ran beside (a few % of the CPU). So all times are higher than above:

| Backend | First frame     | Step 1          | Step 10         | Step 100        | Whole picture   |
| ------- | --------------- | --------------- | --------------- | --------------- | --------------- |
| WebGPU  | 1.18 s → 0.86 s | 1.01 s → 1.06 s | 1.12 s → 1.18 s | 2.26 s → 2.60 s | 1.36 s → 1.36 s |
| WebGL2  | 0.59 s → 0.58 s | 0.89 s → 0.89 s | 1.02 s → 1.01 s | 2.43 s → 2.45 s | 1.11 s → 1.09 s |

- The dish shows 0.3 s sooner on WebGPU, and the slime starts to move 0.06 s later. "Whole picture" is the first
  frame with the film and the skirt; it did not move. Second starts did not change (WebGPU 0.24 s → 0.25 s to the
  first frame, WebGL2 0.19 s → 0.19 s).
- Step 100 comes 0.35 s later on WebGPU. With `1a5137c` the first steps ran behind a blank canvas: a frame that draws
  nothing leaves the GPU idle, and the frame budget (`budget.ts`) rose to 2 or 3 steps a frame. It fell back to about
  1.4 once the frames drew the picture. Now the frames draw the dish from the first step on, and the budget rises
  from 1 as slowly as it does once the picture shows. The second starts, where the picture is there at once, reach
  step 100 at the same time on both builds (1.74 s → 1.75 s).
- WebGL2 compiles the render passes with its start, as before, so decision 6 changes nothing there.
- Still built at their first use, and blocking, on WebGPU: the passes of a paint, which the paint of the scene needs
  before the engine runs any step. These are the outline pass of a stroke (ADR 0049) and, in a scene that paints
  slime, the brush of the slime (`paintSlime`). The pass `refresh` and the pass `refreshPoles` come at the first
  change of the boundary. On WebGL2 the programs of a paint (the brush of the slime, the shape of the poles) and the
  coarse map of the trail at the first frame zoomed out wait for the driver at their first use.
- A GPU test (`src/engine/prepare.gpu.test.ts`) starts six scenes on a new device or context of each backend, on a
  grid of 256 cells shaped like the screen (no lattice). It watches every build from before the engine on. It expects
  that a frame draws the dish before the first step, that no build comes in the 40 steps and their frames after the
  build, and on WebGPU that the render pass is asked for before the agent passes and that the start builds nothing
  blocking but the passes of the paint above. It fails when `prepare()` builds nothing, when the renderer never gets
  its render pass, when the steps are asked for before the picture, and when a paint of a wall builds the passes for
  walls (each tried, 2026-12-20).
- The bytes of every scene stay: the digests of every scene after 500 steps on both backends equal those of `main`
  (68 of 68 runs, M3 Pro), also with the option `prepare` (a new switch `VITE_PREPARE=1` of
  `research/flow/engine/digest.gpu.test.ts`). With decision 6 they stay too: 68 of 68 without and 68 of 68 with
  `prepare` (2026-12-20). The clearance of the walls now comes with the first step after the paint, and it is the
  same.
- After a load the colonies at the food come with the first frame after the build, not in the load itself. The e2e
  helper `colonyScene()` now waits for that first step. The e2e suite took 30.3 s against 34.2 s on `main` (86 tests,
  M3 Pro, one run each).
- To watch: a new pass needs its set in `stepSets()` of both backends, or the test above fails for a scene that runs
  it. The e2e tests on SwiftShader now build the passes of the scene at the start in parallel, also in a test that
  runs no step.
- The test `src/engine/prepare.gpu.test.ts` builds every pass of six scenes on a fresh device. On SwiftShader in CI
  this costs about 6.5 min on WebGPU and 3.3 min on WebGL2 (2026-12-20): the start scene took 112 s and the crown more
  than 120 s on WebGPU. Its limit per test is 300 s. The start scene then ran on its lattice of 384 × 384 cells; now
  every scene of the test runs on the small grid.
