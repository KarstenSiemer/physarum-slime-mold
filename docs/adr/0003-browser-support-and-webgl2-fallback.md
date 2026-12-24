# 0003: Browser support and a WebGL2 fallback

- Status: accepted (revised 2026-11-09: fences, readback without stalls, exact counts)
- Date: 2026-11-08
- Extended by [ADR 0120](0120-the-view-nebula.md) (2026-12-24): the view Nebula runs on WebGPU only.

## Context

Requirement: run in all state-of-the-art browsers. WebGPU status on 2026-11-08
([gpuweb Implementation-Status](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status),
browser sources, [web3dsurvey](https://web3dsurvey.com/webgpu)):

| Platform      | Chrome / Edge                                                          | Safari                          | Firefox (stable 159)                         |
| ------------- | ---------------------------------------------------------------------- | ------------------------------- | -------------------------------------------- |
| Windows x64   | yes (113)                                                              | –                               | yes (141)                                    |
| Windows ARM64 | flag only                                                              | –                               | yes (141)                                    |
| macOS         | yes (113)                                                              | yes from 26.0, macOS Tahoe only | Apple Silicon yes (147); Intel: Nightly only |
| Linux         | Intel Gen12+ (144), NVIDIA on Wayland (147); AMD and others: flag only | –                               | Nightly only                                 |
| Android       | most devices (121)                                                     | –                               | flag only                                    |
| iOS / iPadOS  | –                                                                      | yes from 26.0                   | –                                            |

Devices with a working WebGPU adapter: 82.6 %; with WebGL2: 98.2 % (web3dsurvey). About one
device in six, and most Linux desktops, have WebGL2 but no WebGPU.

## Options

1. WebGPU only, with an explanation page — excludes Firefox on Linux, Chrome on AMD Linux,
   Windows on ARM and macOS before Tahoe.
2. **WebGPU first, WebGL2 fallback** — a second backend that implements the same model with
   fragment shaders.
3. WebGL2 only — no compute shaders or atomics everywhere, gives up the better path.

## Decision

Option 2. The WebGL2 backend keeps the same parameters, presets, UI and tests:

- Agents live in `RGBA32F` textures, updated by a full-screen fragment pass (ping-pong).
- Deposit: agents are drawn as 1-pixel points into a counts texture with additive blending.
  Counts are integers, so blending order does not change the result (deterministic). With
  `EXT_float_blend` the texture is `RGBA32F`, exact to 2²⁴ agents per cell. Since ADR 0028 (decision 14 of
  2026-11-12) the points draw in an order sorted by 64 × 64 tiles, which a sort in fragment passes renews every 32
  steps. That costs 22 B more per agent (54 B).
- Without `EXT_float_blend` only half floats blend, and they count exactly to 2048 (11
  significant bits), while condensed networks gather more agents of one strain in a cell (in the
  default scene up to 29 083 at step 600, sampled every 50 steps on WebGPU; on WebGL2 5052 to
  15 296 at step 400 on grids from 768 × 480 to 1536 × 910). So each (cell, strain) gets its own
  pixel in four panels of the grid size, with an 8-bit stencil (`deposit()` in
  `src/engine/gl/sim.ts`). A point pass counts the agents modulo 256 in the stencil and adds a
  carry for every 256th. Eight full-screen passes, one per stencil bit, add 2^b to the color where
  bit b is set, which copies the remainder. A last full-screen pass writes 256 · carry + remainder
  into an `RGBA32F` texture. Exact up to 2048 · 256 = 524 288 agents per cell and strain; beyond
  that the carry stops growing. It costs 20 B more per cell (110 B instead of 90 B, the outline
  distances of ADR 0009 included; 118 B instead of 98 B since ADR 0028, amendment of 2026-11-12) and halves the largest grid side. Paired in one page on the
  M3 Pro (default scene, steps 330 to 400, four grids with 0.66 to 4.2 million agents), a step
  took 0.6 to 1.0 times as long as with the inexact half-float counts used before; a second point
  pass in place of the eight bit passes took 1.05 to 1.8 times as long.
- Diffusion, decay and scents: one fragment pass with two render targets.
- Collisions (ADR 0008): claims with `MAX` blending of unique float keys (< 2²⁴, exact in
  float32); needs `EXT_float_blend`, otherwise the switch is disabled.
- Needs `EXT_color_buffer_float`. Without WebGL2 and that extension, the page explains which
  browsers work.
- `finish()` puts a fence (`fenceSync`) into the command stream and polls it with
  `clientWaitSync(…, 0)` from timers; a fence cannot signal within the task that made it. So the
  frame budget (`src/engine/budget.ts`) sees on WebGL2 too when the GPU falls behind. Each poll's
  1 ms timer starts from a message task: timers that start each other are clamped to 4 ms after
  five levels. In the app's frame loop (M3 Pro, default scene on a 768 grid with 1 million
  agents, paired in one page) the old timer chain noticed the end of a frame's GPU work
  4.6–5.0 ms late (median), the new polls 1.3 ms late.
- Readback without stalls: `alive()` sums the alive agents per strain into a 128 × 128 target
  (agent _i_ into pixel _i_ mod 16 384, so at most 1024 per pixel for 2²⁴ agents, exact in half
  floats too), copies it into a pixel-pack buffer and reads that after a fence; the CPU adds the
  pixels. The auto-levels sample grid uses the same readback. Before, `alive()` drew every agent
  into one pixel and called a synchronous `readPixels`, which blocked the main thread for about
  87 ms twice per second at 1 million agents.

The engine picks WebGPU when `requestAdapter()` returns an adapter and the device starts;
otherwise WebGL2. `?backend=webgl2` forces the fallback for testing.

## Consequences

- Every model change needs a WGSL and a GLSL change. The GPU test suite runs the same
  invariant tests against both backends, so they cannot drift apart silently.
- The fallback has no GPU timestamps and no HDR output. Feature checks happen at runtime.
- Feature data in MDN is wrong for several WebGPU cells (per the research); the code detects
  features instead of trusting tables.
