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
  built 14 pipelines and the render, bloom and exposure pipelines blocking too, 6 of the 14 for passes that the start
  scene does not run. The GPU process compiled one pipeline at a time, and a frame waited for all of them.
- On WebGL2 the start checked the link status of each program in turn, and each check waited for its compiler: 1.8 s.
- ADR 0049 keeps the start short in the e2e tests on SwiftShader: a pass that every start builds adds to every test.
  So the engine must not wait for more passes before it exists.

## Decision

1. WebGPU: the kernels are sets of pipelines (`PipelineSet` in `sim.ts`). `prepare()` builds the sets that the
   settings run with `createComputePipelineAsync`, all at once, with the same layouts. The sync build at the first
   use stays as the fallback. `Simulation.create` waits only for the start, the census, the paint and, with
   collisions, the occupancy pass.
2. WebGL2: `GlSim.prepare()` starts every program that the settings run and asks for the link status without waiting
   (`KHR_parallel_shader_compile`), every 4 ms. The start compiles its eager programs all at once before it checks
   any of them.
3. The engine (with the option `prepare`, which the app sets) starts the build at the first frame after a new
   simulation, a load or a change of the settings. Until it ends, the frames draw and the steps wait. The seed of the
   colonies at the food waits too, and the strokes after it. Steps asked for by hand (`frame(now, n)`) run at once and
   build what they lack. Tests without the option behave as before.
4. Render: the render, height, coarse-trail, bloom and exposure pipelines are built with
   `createRenderPipelineAsync` or `createComputePipelineAsync`. The variant that the scene draws (with or without the
   environment) comes first; the other only when a frame needs it. A frame without its pipelines draws nothing and
   the canvas keeps what it shows. The film, the skirt and the scent view start at the first frame, as before.
5. Only the passes that the settings run are built. A change of the settings or a wall that needs new passes starts
   their build again.

## Consequences

Measured as above, 6 first starts and 3 second starts each, medians (range):

| Start, backend | First frame, main → branch | Step 10, main → branch | Step 100, main → branch |
| -------------- | -------------------------- | ---------------------- | ----------------------- |
| first, WebGPU  | 3.73 s → 0.79 s            | 3.82 s → 0.80 s        | 4.60 s → 1.59 s         |
| first, WebGL2  | 1.95 s → 0.47 s            | 2.04 s → 0.74 s        | 2.91 s → 1.56 s         |
| second, WebGPU | 0.21 s → 0.16 s            | 0.30 s → 0.23 s        | 1.09 s → 1.02 s         |
| second, WebGL2 | 0.27 s → 0.15 s            | 0.37 s → 0.27 s        | 1.65 s → 1.12 s         |

- On WebGPU one pipeline is still built at its first use: the outline pass of a stroke (ADR 0049), which the paint of
  the scene's food needs before the engine runs any step.
- A GPU test (`src/engine/prepare.gpu.test.ts`) starts six scenes on a new device or context of each backend, waits
  for the build, then runs 40 steps with their frames, and expects no blocking build. It fails when `prepare()` builds
  nothing.
- The bytes of every scene stay: the digests of every scene after 500 steps on both backends equal those of `main`
  (68 of 68 runs, M3 Pro), also with the option `prepare` (a new switch `VITE_PREPARE=1` of
  `research/flow/engine/digest.gpu.test.ts`).
- After a load the colonies at the food come with the first frame after the build, not in the load itself. The e2e
  helper `colonyScene()` now waits for that first step. The e2e suite took 30.3 s against 34.2 s on `main` (86 tests,
  M3 Pro, one run each).
- To watch: a new pass needs its set in `stepSets()` of both backends, or the test above fails for a scene that runs
  it. The e2e tests on SwiftShader now build the passes of the scene at the start in parallel, also in a test that
  runs no step.
- The test `src/engine/prepare.gpu.test.ts` builds every pass of six scenes on a fresh device. On SwiftShader in CI
  this costs about 6.5 min on WebGPU and 3.3 min on WebGL2 (2026-12-20): the start scene took 112 s and the crown more
  than 120 s on WebGPU. Its limit per test is 300 s.
