# 0107: Less white in thin gel

- Status: accepted. Decided 2026-12-21 by the coordinator, an agent under the owner's delegation of 2026-11-12, on
  the owner's report of 2026-12-20. The owner saw the pictures of all options and of the result on 2026-12-21 and
  accepted the look.
- Date: 2026-12-21
- Extends [ADR 0009](0009-rendering-pipeline.md), amendment of 2026-11-14, decision 4 (the colour by the thickness of
  the tube).
- Replaces pull request #198, which took this number first and was closed without a merge.
- Extended by ADR 0113 (2026-12-22): Gel depth scales the height of the gel, and Clear thin gel lets gel show the ground
  by its thickness and takes the white out of it.

## Context

The owner, 2026-12-20: in the start scene the tubes turn very white at the start, as if the slime lay over the tubes.

The gel style draws thin gel pale. `gel()` in `render.wgsl` (and its twin in `render.frag`) mixes white into the colour
of the strain: `pale · (1 − full)`. `full` goes from 0 to 1 while the thickness of the tube goes from 0.12 to 0.85, and
`pale` is 0.35 for the mild gel colour, the default (`GEL_FX` in `render.ts`). The thickness 0.85 is a light of 1.08.
The white level, the 99th percentile of the trail (ADR 0090), has the light 1.3 (`TARGET` in `exposure.ts`). So a cell
needs 83 % of the trail of the white level for the full colour, and most of a young colony is below it. On
1,024 × 1,024 cells, 73 % of the cells with an agent are below it at step 1,500 and 97 % at step
3,000. The dish turns pastel.

## The study

The start scene, seed 1, WebGPU, lattices of 1,024 × 1,024 and 384 × 384 cells, 2 steps per frame as in the app. A
patched shader drew each option; the runner read the picture, the agents and the levels at each step. "Below full"
counts the cells with an agent whose light is below the light of the full colour. "White mix" is `pale · (1 − full)`,
the mean over all cells with an agent; a cell at full colour counts 0. "Darker" counts the pixels of the frame that are more than 20 levels darker than on `main`.

| option | what it changes                                           | below full, 1,024 cells, steps 200 / 800 / 1,500 / 3,000 | white mix at 3,000 | darker than `main`, 1,024 cells |
| ------ | --------------------------------------------------------- | -------------------------------------------------------- | ------------------ | ------------------------------- |
| `main` | nothing                                                   | 33 / 19 / 73 / 97 %                                      | 18.8 %             | —                               |
| A      | pull request #198: the plasm hides the film by its light  | 33 / 19 / 73 / 97 %                                      | 18.8 %             | up to 1.87 %                    |
| A2     | the film fades under the drawn gel                        | 33 / 19 / 73 / 97 %                                      | 18.8 %             | 0 %                             |
| A3     | A and a clear skin of gel over the plasm                  | 33 / 19 / 73 / 97 %                                      | 18.8 %             | 0 %                             |
| B1     | `pale` 0.35 → 0.20, `full` over the thickness 0.05 to 0.5 | 5 / 1 / 3 / 58 %                                         | 4.1 %              | at most 0.07 %                  |
| B2     | the white level from the median trail of the agent cells  | 33 / 20 / 21 / 38 %                                      | 4.6 %              | up to 4.83 %                    |

- **A** (pull request #198) lightens nothing. Its only visible effect is a dark seam along every tube: up to 1.87 % of
  the frame is darker at step 3,000 on 1,024 cells, by up to 195 levels.
- **A2** removes the seam of A. Then the frame is the same as on `main` within 0.6 % of its pixels and 14 levels. So
  the film below the plasm does not make the tubes white.
- **A3** is much paler, and at 384 cells the edges of the skin are jagged.
- **B1** gives the full colour to young tubes. Thin tips stay lighter than old tubes. It adds no edge and no layer.
  Thin gel hides more of the ground, so less film shows through it. On 384 cells the share below full falls from 58 %
  to 9 % at step 400 and from 98 % to 74 % at step 1,500; 1.46 % of the frame at step 1,500 is darker than `main`.
- **B2** gives a similar colour, but it changes the exposure of every scene: 55 to 59 % of the pixels change.

The pictures of the study are not in the repository. The coordinating agent sent them to the owner on 2026-12-21:
the options side by side on 1,024 cells at the steps 1,500 and 3,000, and zooms of 3 times.

## Decision

B1. It removes the white look where it appears, it changes only the colour of the gel, and it keeps the exposure of
every scene. The mild gel colour holds 0.2 of white in its thinnest gel (`GEL_FX.mild[0]`), and `full` goes from 0 to
1 over the thickness 0.05 to 0.5 for both gel colours (`gel()` in `render.wgsl` and `render.frag`). The strong colour
keeps its 0.6 of white, so it stays the paler choice. A thickness of 0.5 is a light of 0.57: 44 % of the trail of the
white level.

Pull request #198 (option A) is rejected: it does not remove the white, and it adds a dark seam along every tube.

## Consequences

- Young tubes in the gel style have the colour of their strain. At step 3,000 on 1,024 cells, 58 % of the cells with an
  agent are still below the full colour, but they hold little white: the white mix over all cells with an agent is 4.1 % against 18.8 %, and over the cells
  below full about 7 % against 19 %.
- The thinnest gel hides more of the ground, so a flake of food or the film of the slime shows less through a thin
  tube.
- Display only: no pass of the simulation changes, and every scene keeps its bytes.
- The CPU reference of the gel colours in `sim.gpu.test.ts` takes the new range. The wrong rules GW1 to GW3 in
  `mutate.ts` put the old values back; each fails the tests of the reference colours of the gel. GW3 fails only by
  the check of `GEL_FX` in that test, because the reference reads `GEL_FX` as well.
- The colour now changes faster with the thickness, so a small error of the filtered height shows more. Metal filters
  the height field a little differently from the reference: in the test of the grains of the stream a few pixels of
  the gel are 4 of 255 from it (3 before, the same mean). That test allows 4 for the gel now. SwiftShader, the GPU of
  CI, gives 1 in these tests.
- The engine with this change gives the numbers of B1 again: 3.0 % and 57.9 % of the cells with an agent below the
  full colour at the steps 1,500 and 3,000 on 1,024 cells, and a white mix of 4.1 % at step 3,000.
- Not measured: other seeds and scenes, the strong gel colour, and WebGL2 (it runs the same formula, and the reference
  test holds both backends to it).
