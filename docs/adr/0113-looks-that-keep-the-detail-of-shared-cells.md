# 0113: Looks that keep the detail of shared cells

- Status: accepted. The owner asked on 2026-12-22 for more settings of the look, tested for what looks best, so that
  the scenes of shared cells look good in the gel without losing detail. An agent chose the settings and their values
  under the owner's delegation of 2026-11-12.
- Date: 2026-12-22
- Extends [ADR 0110](0110-the-scene-closed-rim.md): the scene gets display settings; its simulation keeps its bytes.

## Context

The gel and the glow draw the trail. In the scenes where agents share cells (ADR 0109) that loses detail:

- A strain whose trail decays fast lays a faint trail, so its lines vanish in the gel, even where many agents walk.
- One white level for all strains: a strain with little trail looks faint beside one with much.
- The gel of Closed rim covers the holes between its thick tubes, and the fringe of the rim is lost in it.

A prototype on 2026-12-22 tried several knobs on Closed rim and on the settings of the owner's video study. Paleness,
a saturation of thick gel and a hot core changed little in the pictures, and they were dropped. Four stayed.

The raw count of the agents per cell, drawn at once, flickers: each step moves the agents. The flicker was measured
before the build (jitter: the mean of |f_t − (f_t−1 + f_t+1)/2| over the RGB channels, 0 to 255, on a crop of 500 × 500
pixels at scale 1, frames as the app draws them):

| Closed rim, 4 steps per frame | jitter |
| ----------------------------- | -----: |
| gel without the looks         |   2.92 |
| gel with the raw count        |   4.91 |
| gel with the mean, share 0.1  |   1.89 |
| gel with the mean, share 0.25 |  > 1.9 |

The mean flickers less than the gel without it, because it smooths the trail too. A share of 0.25 flickered more than
0.1 in every case.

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
     texture, a share of 0.1 of each new step, the plain mean of the frames until that share falls to 0.1). It is mixed
     into the height of the gel (through a 3 × 3 binomial filter) and into the glow. It needs 16 B per cell while it
     is above 0, also in the other styles.
   - **Gel depth** (`gelDepth`, 0.25 to 2): the scale of the height of the gel.
   - **Clear thin gel** (`clearGel`, 0 to 1): thin gel shows the ground below it, thick gel hides it.

## Decision

Option 3. Every setting is display only (`NOT_MODEL`), off at its default, and in a link only when it is not its
default, so an old link opens as it looked. A device that cannot hold the 16 B per cell of the mean on its grid turns
Detail from agents off and keeps the grid, with a notice.

The values per scene, chosen by eye from sheets at steps 700 and 1,500 in gel and glow:

| Scene              | Values                    | Why                                                                  |
| ------------------ | ------------------------- | -------------------------------------------------------------------- |
| Closed rim         | detail 0.4, gel depth 0.5 | the fringe and the heads show, the holes stay open between the tubes |
| Three-strain weave | detail 0.4                | the thin strands between the networks show                           |
| Two-strain weave   | detail 0.4                | the side branches show                                               |
| Dot grid           | detail 0.4                | the lattice of dots shows, which the gel drew faint                  |
| Cyclones, Dunes    | none                      | the detail fills the small holes of Cyclones; Dunes shows no gain    |

Clear thin gel at 1 drew a flat grey veil over the thin gel of Closed rim; no scene sets it. Balance strains showed no
gain in these scenes, whose strains lay similar trails; no scene on `main` sets it.

The flicker after the build (jitter / mean change between frames, same measure):

| Scene, steps per frame | gel without | gel, detail 0.4 | gel, detail 0.4, depth 0.5 | glow without | glow, detail 0.4 |
| ---------------------- | ----------: | --------------: | -------------------------: | -----------: | ---------------: |
| Closed rim, 1          | 1.28 / 1.93 |     1.06 / 1.69 |                0.92 / 1.53 |  0.82 / 1.20 |      0.73 / 1.13 |
| Closed rim, 4          | 2.92 / 4.54 |     1.88 / 3.17 |                1.74 / 3.14 |  1.56 / 2.82 |      1.16 / 2.20 |
| Three-strain weave, 2  | 2.98 / 4.25 |     1.90 / 3.17 |                1.51 / 2.46 |  1.49 / 2.50 |      1.04 / 1.83 |

The time of a frame of the gel, on the Apple GPU of this machine (Metal 3), a window of 1,200 × 1,200 pixels, at step 1,500,
with nothing else on the GPU. "Draw" draws the same step again; "step and draw" runs one step, the mean and the frame.
Each value is the median of 4 rounds of 60 frames, in milliseconds:

| Scene, backend             | without the looks, draw / step and draw |   detail 0.4 | detail 0.4, depth 0.5 |    balance 1 |      clear 1 |
| -------------------------- | --------------------------------------: | -----------: | --------------------: | -----------: | -----------: |
| Closed rim, WebGPU         |                             2.76 / 9.01 |  3.43 / 9.80 |           3.39 / 9.83 |              |  2.77 / 9.27 |
| Closed rim, WebGL2         |                            5.20 / 26.14 | 6.22 / 29.00 |          6.28 / 29.95 |              | 5.17 / 27.13 |
| Three-strain weave, WebGPU |                            4.11 / 14.63 | 4.97 / 15.23 |                       | 4.11 / 14.31 |              |
| Three-strain weave, WebGL2 |                            6.87 / 31.24 | 9.00 / 34.88 |                       | 6.99 / 31.95 |              |

Detail from agents costs about 0.7 to 0.9 ms a frame on WebGPU and 1 to 3.6 ms on WebGL2: the mean pass, and the
reads of the mean in the gel and the glow. Balance strains and Clear thin gel cost at most about 1 ms, near the spread of the rounds.

## Consequences

- The pictures of Closed rim, the Three-strain weave, the Two-strain weave and the Dot grid change in the gel and the
  glow. Every other scene keeps its pictures, and no scene changes its simulation.
- The scene Siege (pull request #213, not yet on `main`) has strains with very different trails. It should set
  Balance strains 1 and Detail from agents about 0.4 once it is on `main`.
- A new display setting must stay out of the fit of the grid: the fit turns the look off instead.
