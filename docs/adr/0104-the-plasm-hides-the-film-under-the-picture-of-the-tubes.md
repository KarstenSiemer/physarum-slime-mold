# 0104: The plasm hides the film under the picture of the tubes

- Status: accepted. Decided 2026-12-20 by an agent under the owner's delegation of 2026-11-12, on the owner's report
  of 2026-12-20.
- Date: 2026-12-20
- Extends [ADR 0060](0060-the-growth-front-in-the-picture.md), decision 8 (the plasm hides the film), for the picture
  of the tubes of [ADR 0034](0034-the-picture-of-the-tubes.md).
- In short: the rule of the picture is in `docs/design.md`, section 5. The runner
  `research/front/plasm-cover.gpu.test.ts` makes the records and the pictures of this record again.

## Context

The owner, 2026-12-20: in the start scene the tubes turn very white at the start, as if the slime lay over the tubes.
ADR 0094 answered the same report of 2026-11-22 for the levels.

`plasmCover` in `render.wgsl` and `render.frag` decides how much of the film of the slime and of the skirt of the
growth front the plasm hides: all of it from the light 0.14 on (`FILM_HIDES`). It reads the trail that the frame draws.
While the picture of the tubes shows, that trail is the picture, and the picture draws a cell that no tube reaches at
`TUBES.sheet` = 0.25 of its trail (`tubes.wgsl`). So plasm of the model at the light 0.2 was drawn at 0.05, and 84 % of
the film showed through it.

The measure (WebGPU, the start scene, seeds 1 to 3, 2 steps per frame as in the app, lattices of 384 × 384 cells and
of 1024 × 1024 cells). Over the cells whose plasm in the model has a light of 0.02 or more:

| lattice | steps    | film that shows where the model hides it | mean cover before / after / ideal |
| ------- | -------- | ---------------------------------------- | --------------------------------- |
| 384     | 25–400   | 18–35 % of the cells                     | 0.63–0.74 / 0.78–0.85 / 0.76–0.85 |
| 384     | 800–1500 | 4–16 %                                   | 0.87–0.96 / 1.00 / 0.99           |
| 1024    | 25–1500  | 14–39 %                                  | 0.49–0.78 / 0.66–0.86 / 0.66–0.85 |

"Shows" is a cover of the model's trail at least 0.1 above the cover of the picture. Over the cells that hold an agent
the cover was 0.96 to 1 already: the film showed in the rim around the tubes, not in their middle.

## Options

1. **The light of the plasm takes the sheet back out.** Where the frame draws the picture (`V.gelFx.z`), the light of
   the raw trail over `TUBE_SHEET`, through the black level and the grains. On a cell that no tube reaches that is
   the light of the model's trail. On a cell that a tube reaches the picture holds more than a quarter of the trail,
   so the cover is at least that of the model. No new texture.
2. **Bind the model's trail in the render pass as well**, and take the larger cover of the picture and of the trail.
   Exact everywhere, but a texture more on both backends and, zoomed out, coarse maps of it as for the picture.
3. **Leave it.** The film keeps showing through the rim of the plasm.

## Decision

Option 1. The measure gives its cost against option 2: a cover at least 0.1 above the ideal in 0 to 7 % of the cells
with plasm, at the edge of the drawn tubes, and a mean cover at most 0.04 above it. That does not pay for a texture
and coarse maps on both backends.

`plasmLight` gives the light; `plasmCover` takes a light. The light of the dots of the agents style stays as it was.
The walk of the skirt to a wall (`skirtOpen`) still stops at plasm that the picture shows.

## Results

- The records of the model (levels, lights, roots) are the same before and after in all 6 runs: the change is display
  only. Scene digests: the digest runner draws no frame, and no pass of the simulation changed.
- The pictures change only in the rim of the plasm. Where the model holds plasm and the picture draws a thin sheet,
  the ground now shows in place of the pale film: on 384 cells at step 400 a dark line runs along the edge of each
  tube, with the film outside it. The share of the lit pixels that are pale (the smallest channel at least 0.55 of the
  largest) falls from 0.38 to 0.35 at step 100 and from 0.35 to 0.34 at step 400 (384, seed 1), and stays at 0.90 at
  step 1,500.
- The white look stays. It comes from the levels (TODO.md, open for the owner). Over the cells that hold an agent the
  share drawn below the light 1.08, where the gel is not yet of its full colour (`gel()`), is 17 to 62 % up to step
  400 on both lattices. On 384 cells at step 800 the 99th percentile (9.5) sets the white level and the black level
  rises to 2.6: then 89 to 98 % of these cells and 80 to 90 % of the tube cells are below 1.08, and the dish turns
  pastel. On 1024 cells the floor sets the white level up to step 800 (18 to 20 % below 1.08), and at step 1,500 the
  99th percentile (6.7) takes over: 73 %.

Tests: `src/engine/slime.gpu.test.ts` draws plasm without a tube under the picture of the tubes, at the light 0.2 and
0.08 in the model: the first hides all of the film, the second half of it, on both backends. `src/engine/render.test.ts`
checks `TUBE_SHEET` against `TUBES.sheet`. The wrong rules `GF27` and `GF28` of `research/flow/engine/mutate.ts` take
the light of the picture again; each fails the new test. `GF15` and `GF16` follow the new text.
