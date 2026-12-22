# 0113: Looks that keep the detail of shared cells

- Status: accepted. The owner asked on 2026-12-22 for more settings of the look, tested for what looks best, so that
  the scenes of shared cells look good in the gel without losing detail. An agent chose the settings and their values
  under the owner's delegation of 2026-11-12. Revised the same day after a review: the order of the black level
  (decided by the coordinating agent under the same delegation), a share of 0.05 in the mean of the agents, and lower
  values per scene (chosen by an agent under the same delegation).
- Date: 2026-12-22
- Extends [ADR 0110](0110-the-scene-closed-rim.md): the scene gets display settings; its simulation keeps its bytes.
- Extends [ADR 0009](0009-rendering-pipeline.md) (the render pass, the gel and the bloom),
  [ADR 0107](0107-less-white-in-thin-gel.md) (how much of the ground thin gel hides) and
  [ADR 0090](0090-the-white-level-is-never-below-the-plasm.md) (the auto levels: a white level of each strain).

## Context

The gel and the glow draw the trail. In the scenes where agents share cells (ADR 0109) that loses detail:

- A strain whose trail decays fast lays a faint trail, so its lines vanish in the gel, even where many agents walk.
- One white level for all strains: a strain with little trail looks faint beside one with much.
- The gel of Closed rim covers the holes between its thick tubes, and the fringe of the rim is lost in it.

A prototype on 2026-12-22 tried several knobs on Closed rim and on the settings of the owner's video study. Paleness,
a saturation of thick gel and a hot core changed little in the pictures, and they were dropped. Four stayed.

The raw count of the agents per cell, drawn at once, flickers: each step moves the agents. The flicker was measured
before the build (jitter: the mean of |f_t − (f_t−1 + f_t+1)/2| over the RGB channels, 0 to 255, on a crop of 500 × 500
pixels at scale 1, frames as the app draws them). On Closed rim at 4 steps per frame the gel without the looks had a
jitter of 2.92, the gel with the raw count 4.91. A mean of the count over the frames flickers less than the gel without
it, because it smooths the trail too.

## Options

1. Change nothing. The detail stays lost.
2. A curve of the tone (log) on the trail. It lifts faint lines but also the noise of the ground, and it changes every
   scene.
3. Four display settings, all off by default, and values per scene:
   - **Balance strains** (`balance`, 0 to 1): a white level per strain from a histogram per strain (`histogram.wgsl`
     `strains`; on WebGL2 a second read of the grid of samples). Each strain is scaled up to the highest white level,
     by the power `balance` of the ratio, at most 50 times. The white levels move as the summed level does
     (`smooth()`). The bloom takes the same factors.
   - **Detail from agents** (`detail`, 0 to 1): a mean of the agents per cell over time (`countMean`, an `rgba16float`
     texture, a share of 0.05 of each new step, the plain mean of the frames until that share falls to 0.05). It is
     mixed into the height of the gel (through a 3 × 3 binomial filter) and into the glow. It needs 16 B per cell while
     it is above 0, also in the other styles.
   - **Gel depth** (`gelDepth`, 0.25 to 2): the scale of the height of the gel.
   - **Clear thin gel** (`clearGel`, 0 to 1): thin gel shows the ground below it, thick gel hides it.

## Decision

Option 3. Every setting is display only (`NOT_MODEL`), off at its default, and in a link only when it is not its
default, so an old link opens as it looked. A device that cannot hold the 16 B per cell of the mean on its grid turns
Detail from agents off and keeps the grid, with a notice.

### The order of the black level (review of 2026-12-22)

Balance strains scales each strain by its factor first, and the black level goes off after, in every path that draws
the trail: the colour of the glow, the gel and paper (`levels()`), the height of the gel (`levelAt()`), the reach of
the skirt of the growth front, and the bloom (`bloom.wgsl`, `bloom.frag`). Reason: Balance strains exists to lift a weak
strain into view. The first build took the black level off the unscaled sum in the colour and the bloom, but off the
scaled sum in the height: a weak strain below the black level got the relief of the gel but no colour. With every
factor 1 (Balance strains 0, or one strain) a factor changes no bit, and the pictures are those of before:
`looks.gpu.test.ts` compares them with the shaders without the code of the looks, on both backends, and finds no
difference.

### The share of the mean (review of 2026-12-22)

The reviewer saw the gel of Closed rim crinkled at Detail from agents 0.4. The count of the agents is noisy from cell to
cell, and the mean carries that noise into the height and so into the light of the gel. A lower share of each new step
smooths it in time; a wider filter smooths it in space. Measured on Closed rim at step 1,500 in a window of 1,200 ×
1,200 pixels, seed 1. Fine relief: the mean |luma − mean of its 3 × 3 pixels| over the pixels of bright gel (0 to 255;
the gel without the looks has 1.15). Jitter / mean change between frames as above, 4 steps per frame, detail 0.4:

| Mean                          | fine relief, detail 0.2 | fine relief, detail 0.4 | jitter / change, detail 0.4 |
| ----------------------------- | ----------------------: | ----------------------: | --------------------------: |
| share 0.25, 3 × 3 filter      |                    1.52 |                    1.90 |                 2.54 / 4.22 |
| share 0.1, 3 × 3 filter       |                    1.28 |                    1.48 |                 1.88 / 3.17 |
| share 0.1, 5 × 5 filter       |                    1.22 |                    1.33 |                 1.82 / 3.09 |
| share 0.05, 3 × 3 (the build) |                    1.14 |                    1.22 |                 1.59 / 2.59 |

On the Three-strain weave (2 steps per frame, detail 0.4) the jitter was 2.37, 1.90 and 1.81 at the shares 0.25, 0.1
and 0.05; the gel without the mean has 2.97. A share of 0.05 is a mean over about 20 frames, a third of a second at 60
frames per second. The filter of 5 × 5 cells cost 0.7 ms more a frame on WebGPU and 2.8 ms more on WebGL2 than 3 × 3
(Closed rim), and it smoothed less than the lower share, so the build keeps 3 × 3.

### The values per scene

Chosen by eye from 1:1 crops at step 1,500 in gel and glow, against the pictures of `main`:

| Scene              | Values     | Why                                                                                           |
| ------------------ | ---------- | --------------------------------------------------------------------------------------------- |
| Closed rim         | detail 0.2 | the tubes show stronger in the glow; the gel keeps its crisp heads and open holes             |
| Three-strain weave | detail 0.2 | the strands are whole lines, not rows of beads; at 0.4 a pale haze of thin gel lay among them |
| Two-strain weave   | detail 0.4 | the side branches show                                                                        |
| Dot grid           | detail 0.4 | the lattice of dots shows, which the gel drew faint                                           |
| Cyclones, Dunes    | none       | the detail fills the small holes of Cyclones; Dunes shows no gain                             |

A Gel depth of 0.5 on Closed rim, the first choice, drew a pale veil in the holes and soft heads at 1:1: less height
means less gel of the full colour, and thin gel holds white (ADR 0107). No scene sets it now. Clear thin gel at 1 drew a
flat grey veil over the thin gel of Closed rim; no scene sets it. Balance strains showed no gain in these scenes, whose
strains lay similar trails; no scene on `main` sets it.

The flicker of the values of the scenes in the build (jitter / mean change between frames, the measure above):

| Scene, steps per frame | gel without | gel, scene value | glow without | glow, scene value |
| ---------------------- | ----------: | ---------------: | -----------: | ----------------: |
| Closed rim, 1          | 1.28 / 1.93 |      1.08 / 1.66 |  0.82 / 1.20 |       0.74 / 1.08 |
| Closed rim, 4          | 2.92 / 4.54 |      2.10 / 3.36 |  1.56 / 2.82 |       1.28 / 2.32 |
| Three-strain weave, 2  | 2.97 / 4.24 |      2.28 / 3.54 |  1.49 / 2.50 |       1.17 / 1.95 |
| Two-strain weave, 2    | 0.95 / 1.57 |      0.67 / 1.13 |  0.63 / 1.10 |       0.54 / 0.91 |
| Dot grid, 2            | 3.38 / 4.39 |      2.59 / 3.41 |  1.66 / 2.26 |       1.03 / 1.39 |

A study must keep the mean while it draws a variant without the detail: a frame with Detail from agents at 0 frees the
mean, and the next frame with it starts a new one, which shows the agents of a single step.

The time of a frame of the gel, on the Apple GPU of this machine (Metal 3), a window of 1,200 × 1,200 pixels, at step
1,500, with nothing else on the GPU. "Draw" draws the same step again; "step and draw" runs one step, the mean and the
frame. Each value is the median of 5 rounds of 60 frames, in milliseconds:

| Scene, backend             | without the looks, draw / step and draw | scene value  | balance 1    | clear 1      |
| -------------------------- | --------------------------------------- | ------------ | ------------ | ------------ |
| Closed rim, WebGPU         | 2.81 / 9.03                             | 3.05 / 9.22  |              | 2.82 / 9.38  |
| Closed rim, WebGL2         | 5.11 / 25.09                            | 6.49 / 27.38 |              | 5.14 / 25.01 |
| Three-strain weave, WebGPU | 4.01 / 15.67                            | 4.74 / 14.96 | 4.16 / 16.08 |              |
| Three-strain weave, WebGL2 | 6.71 / 31.17                            | 8.94 / 34.36 | 7.04 / 32.86 |              |
| Two-strain weave, WebGPU   | 4.17 / 11.31                            | 4.69 / 11.31 |              |              |
| Two-strain weave, WebGL2   | 6.91 / 25.95                            | 9.00 / 28.95 |              |              |
| Dot grid, WebGPU           | 2.63 / 7.77                             | 2.86 / 8.01  |              |              |
| Dot grid, WebGL2           | 4.95 / 22.80                            | 5.62 / 23.92 |              |              |

Detail from agents costs 0.2 to 0.7 ms a frame on WebGPU and 0.7 to 3.2 ms on WebGL2: the mean pass, and the reads of
the mean in the gel and the glow. Balance strains and Clear thin gel cost at most about 1 ms, near the spread of the
rounds.

## Consequences

- The pictures of Closed rim, the Three-strain weave, the Two-strain weave and the Dot grid change in the gel and the
  glow. Every other scene keeps its pictures, and no scene changes its simulation.
- The scene Siege (ADR 0112) has strains with very different trails. It draws in the style Agents, which no look
  changes; for the gel and the glow it may set Balance strains 1 and Detail from agents about 0.4 (`TODO.md`).
- A new display setting must stay out of the fit of the grid: the fit turns the look off instead.
- The fullest render program of WebGL2 (the food, light and walls, the film of the slime, the skirt of the growth front
  and the scent view) now uses 16 samplers, the least that WebGL2 promises to a fragment shader. The mean of the agents
  is the 16th; `counts` moved into the samplers of every view pass with it. Binding the mean only where a frame draws
  the detail would need a program variant of its own, and the builds of the app would double (ADR 0049). The list of
  the 16 is in `view.glsl`. A new sampler in the render pass needs a variant without another one first.
- The tests: `looks.gpu.test.ts` holds the CPU references of `look-reference.ts` for the mean of the agents (within the
  rounding of `rgba16float`) and for the agents style of ADR 0114, compares the pictures of WebGPU and WebGL2 with the
  looks on, and checks a weak strain below the black level in the colour, the height and the bloom.
