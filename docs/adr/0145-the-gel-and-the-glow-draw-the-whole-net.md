# 0145: The gel and the glow draw the whole net

- Status: accepted. The owner asked on 2026-12-31 for a way to draw the gel and the glow that loses no fine vein, and to
  build and merge it if the pictures are better than before. An agent chose the rule and its values under the owner's
  delegation of 2026-11-12. The owner has not seen the final pictures yet.
- Date: 2027-01-01
- Extends [ADR 0009](0009-rendering-pipeline.md) (the auto levels and the gel),
  [ADR 0113](0113-looks-that-keep-the-detail-of-shared-cells.md) and
  [ADR 0116](0116-fine-traces-and-light-and-shade.md) (Clear thin gel and Fine traces), and the aim of
  [ADR 0062](0062-the-black-level-stays-below-the-plasm.md) to the scenes where agents share cells.
- The script is `keep` in [research/look](../../research/look/README.md).

## Context

Agents only shows many fine veins that the gel and the glow leave out, so the gel looks full of holes. It is worst where
several strains of Closed rim branch in one dish (the hint of the owner; the scene `rivals` of the script).

The trail holds every line. The picture loses them in three steps:

1. One black level goes off everywhere: the 65th percentile of the **summed** trail of all strains. In `rivals` it is
   13.5, while one agent leaves about 0.5 in its cell. A fine vein of one strain lies below it.
2. The gain is linear up to the 99th percentile, so what is left of a thin line is close to 0.
3. The gel only begins at a height of 0.06.

## Options

1. **Lower the black level.** The diffusion spreads the trail beside each line, so the gaps fill and the net becomes one sheet.
2. **Draw the agents over the gel.** They jump in every step: the jitter of Agents only is about 10 times that of the gel.
   ADR 0113 dropped a mix with the agents because of its veil.
3. **A level from the model, for each strain alone, with the gaps cut by the shape of the trail.** Chosen. A second agent
   that reviewed the plan found no better way.

A first form cut the gaps by the ratio of a cell to a wide blur around it. It made beads of the lines. A curve that lifts
all low trail drew thin and thick tubes alike. Both are dropped.

## Decision

While agents share cells, the gel, the glow and paper draw the whole net (`netOn` in `src/engine/net.ts`). There is no
switch: a picture that leaves out plasm is a fault and no taste. For each cell and each strain:

1. **The mark** is the trail that one agent leaves in its cell in a step: deposit · (1 − decay) · the share that the
   diffusion leaves in the middle cell (1/9 for one and two passes). No cell that an agent moved into on open ground
   holds less.
2. **The gaps.** A cell below the mean of the 3 × 3 cells around it goes down by twice the difference. Fine traces lifts a
   cell above that mean by up to the difference once more.
3. **The height.** A line begins at 1 mark and is whole at 6. The thinnest has 0.1 of the height of white (0.05 in the
   glow and on paper), and the height grows with the trail from there. There is no black level.
4. **Strains that meet** show by their own shares, h² / Σh. The strongest gives the colour, and it does not turn to mud.
5. **The gel is always clear** (Clear thin gel at 1) and fades out between the heights 0.01 and 0.2, so a film of few agents is
   faint. The panel hides Clear thin gel and Gel color then, since they would do nothing.

The height pass works this out once per cell and keeps the four strains in one texture. The height, the colour and the
glow read the same field, so they agree. The bloom keeps its input of before.

**What stays.** With one agent per cell the black level already lies below the plasm (ADR 0062), and those pictures keep
their pixels up to a rounding of 1 of 255. The picture of the tubes shows the flow and not the trail, and stays too.
Agents only stays. The simulation does not change.

## Evidence

One pixel per cell, step 1,500 (`rivals` 3,000), seed 1, WebGPU. "Lines" is the share of the pixels at agents that stand
out from the ground, "gaps" the share of the pixels away from agents that stay ground (`keptOf` in `measure.ts`).

| Scene         | Gel, lines before | now   | Gel, gaps before | now   | Glow, lines before | now   |
| ------------- | ----------------- | ----- | ---------------- | ----- | ------------------ | ----- |
| `rivals`      | 0.508             | 0.999 | 1.000            | 0.998 | 0.561              | 1.000 |
| Living dish   | 0.643             | 0.992 | 1.000            | 0.998 | 0.860              | 1.000 |
| Wide weave    | 0.720             | 0.913 | 0.999            | 0.998 | 0.957              | 0.994 |
| Cyclones      | 0.537             | 0.784 | no measure       |       | 0.683              | 0.851 |
| Three strains | 0.848             | 0.920 | 0.932            | 0.927 | 0.861              | 0.904 |
| Siege         | 0.861             | 0.891 | 0.999            | 0.959 | 1.000              | 0.990 |
| Closed rim    | 0.970             | 0.994 | 0.999            | 0.996 | 1.000              | 1.000 |
| Two strains   | 0.969             | 0.997 | 0.979            | 0.974 | 0.998              | 1.000 |

What still does not show are mostly single agents that walk alone. The gaps of Cyclones have no number: the slime lights its
ground unevenly.

In the glow of `rivals` the few gaps are 1 to 2 cells wide, and the light of the lines beside them fills them (0.998 before,
0.03 now). An edge from 0.5 to 4 marks kept a little more of single agents, but it drew crumbs and fat lines.

The jitter while a scene runs, of 255 per channel, in the gel: Closed rim 1.9 before and 2.4 now, Living dish 2.8 and 3.2,
Three strains 2.3 and 2.6. Agents only has 13 to 26 (`flicker`).

The time of a frame at 1200 × 1200 on WebGPU (M3 Pro, in turns, beside other work on the GPU): the gel of Closed rim 5.4 ms
before and 4.8 now, Living dish 6.0 and 6.2; WebGL2 7.2 and 6.1, and 5.3 and 5.8 (`time`).

## Consequences

- Every scene and link where agents share cells gets the new picture, also old links. Clear thin gel and Gel color keep
  their values and act only with one agent per cell or with the picture of the tubes.
- In Closed rim the thin film between the finest veins shows now, as in Agents only. The veins stand out less from it than
  they did from black.
- In the first steps of a scene that starts with agents all over the ground, the gel is one sheet, as the agents are. It
  hides the slime below it until the net opens, in the small scene of the e2e tests after about 80 steps.
- Where the strains are so dense that agents walk in every cell, no gap can stay black. There "the whole net" means that each
  line shows in its colour.
- The height field takes 8 B per cell and not 2. The fit of the grid does not count the 6 more, so no grid shrinks for a
  look (as in ADR 0117).
- The tests: `net-reference.ts` is the CPU reference. `net.gpu.test.ts` compares the glow and the gel of both backends with it,
  shows a line below the old black level beside a tube at three zooms, checks the mark against a real step, and compares
  the backends with walls, food and four zooms. `net.test.ts` checks the numbers.
