# 0113: Looks that keep the detail of shared cells

- Status: accepted. The owner asked on 2026-12-22 for more settings of the look, tested for what looks best, so that
  the scenes of shared cells look good in the gel without losing detail. An agent chose the settings and their values
  under the owner's delegation of 2026-11-12. The coordinating agent decided under the same delegation the order of the
  black level, and that a scene gets a look only where its picture is clearly better than before in the full view and
  at 1:1. The owner has not seen the final pictures yet.
- Date: 2026-12-22. A first build of the same day had a fourth setting, Detail from agents. It is gone (below).
- Extends [ADR 0110](0110-the-scene-closed-rim.md) and [ADR 0112](0112-the-scene-siege.md): the scenes get display
  settings; their simulation keeps its bytes.
- Extended by [ADR 0116](0116-fine-traces-and-light-and-shade.md) (2026-12-23): Fine traces and Light and shade.
- Extended by [ADR 0145](0145-the-gel-and-the-glow-draw-the-whole-net.md) (2027-01-01): while agents share cells every line
  shows and the gel is always clear.
- Extends [ADR 0009](0009-rendering-pipeline.md) (the render pass, the gel and the bloom),
  [ADR 0107](0107-less-white-in-thin-gel.md) (how much of the ground thin gel hides) and
  [ADR 0090](0090-the-white-level-is-never-below-the-plasm.md) (the auto levels: a white level of each strain).
- The scripts are in [research/look](../../research/look/README.md). The logs are in the research archive,
  `logs/engine/looks-0113/` ([research/flow/README.md](../../research/flow/README.md), The logs).

## Context

The gel and the glow draw the trail. In the scenes where agents share cells (ADR 0109) they lose detail that the style
Agents only shows. What Closed rim loses at the steps 1,000 and 1,500, in the full view and at 1:1 alike:

- **The order of thick and thin.** Gel thicker than about 0.5 had one flat colour and hid the ground wholly. A thick
  tube, the sheet beside it and the heads of the crown looked the same. This is the largest loss.
- **The net in the holes.** Thin gel is pale (ADR 0107) and hides half of the ground, and it starts at a height of
  0.02. So the fine lines were wide and pale, and small holes closed.
- **Dark holes in the glow.** The bloom of the thick tubes fills them with a brown haze.

The mean over the pixels when the view is zoomed out is not the cause: both views lose the same.

In the scenes with several strains one white level holds for all of them. In Siege the trail of red is 73 times as
strong as that of the other three (white levels 210 and 2.9 at step 1,500), so the gel and the glow showed red alone.

## Options

Two numbers compare a picture at 1:1 (600 × 600 pixels, step 1,500, seed 1) with Agents only
(`research/look/measure.ts`). **Dark** is the share of the ground without agents, in and beside the colony, that stays
as dark as before. **Fine** is the correlation of the fine structure with that of Agents only, and **tone** the
correlation of the brightness. The pictures decided; the numbers only had to agree with them. The numbers of this table
come from a prototype of the shader (`prototype.txt` in the logs):

| Closed rim, gel                                        |  dark | fine | tone | The picture                                 |
| ------------------------------------------------------ | ----: | ---: | ---: | ------------------------------------------- |
| before                                                 | 1.000 | 0.65 | 0.79 | flat, pale net                              |
| Detail from agents 0.2, the first build                | 0.812 | 0.60 | 0.72 | worse: a pale veil in the holes             |
| the mean of the agents only where the trail makes gel  | 0.998 | 0.62 | 0.76 | jagged edges                                |
| the mean as a factor of the height                     | 1.000 | 0.67 | 0.80 | no gain                                     |
| the mean minus its own blur, as relief                 | 1.000 | 0.65 | 0.78 | a crinkled surface, no gain                 |
| clear gel with the mean mixed in                       | 0.900 | 0.74 | 0.85 | the veil again                              |
| clear gel, all of the ground hidden from thickness 1.0 | 1.000 | 0.86 | 0.95 | good                                        |
| **clear gel, all hidden from 1.2 (the build)**         | 1.000 | 0.87 | 0.96 | dark holes, a clear net, thick tubes bright |
| clear gel, all hidden from 1.5                         | 1.000 | 0.88 | 0.96 | the net and the sheet too dark              |
| clear gel and Gel depth 2                              | 1.000 | 0.75 | 0.87 | the sheet is flat again                     |

### Why Detail from agents drew a veil

The first build mixed a mean of the agents per cell over about 20 frames into the height of the gel and into the glow.
A test with the parts of the mix one by one gave the cause. The mean in the height alone draws the whole veil, and
without white in thin gel the veil is brown instead of pale.

The veil is an **afterimage**. `veil.gpu.test.ts` counts the cells that were bare and hold gel with the mean. On Closed
rim, 10,297 cells: the mean holds 2.2 agents per cell there, but only 0.01 agents are there now. The tubes moved, and
the mean still shows where they were. With the agents of the current step in place of the mean, 2 cells fill. A first
guess, that the mean lifts ground below the black level, is wrong: the black level of Closed rim is 0. On the Two-strain
weave the mean fills 94,836 cells (5.5 agents in the mean, 0.18 now), and 5 % of them lie below the black level. There
the agents of the current step fill 13,013 cells (14 %), so the afterimage is most of that veil, but not all of it.

A shorter mean leaves less of an afterimage but flickers, because every step moves the agents. So no value of the
setting is good, and what it was made for the other settings do better: Balance strains shows the dots of Dot grid
without a memory (fine 0.72 against 0.65 in the gel). The setting is gone, and with it a pass, 16 B per cell of GPU
memory, a sampler of the fullest WebGL2 program, and a notice for small devices.

## Decision

Three display settings. Each is off at its default, stays out of the model (`NOT_MODEL`), and is in a link only when it
is not at its default, so an old link opens as it looked.

- **Balance strains** (`balance`, 0 to 1): a white level per strain from a histogram per strain (`histogram.wgsl`
  `strains`; on WebGL2 a second read of the grid of samples). Each strain is scaled up to the highest white level, by
  the power `balance` of the ratio, at most 50 times. The white levels move as the summed level does (`smooth()`). The
  bloom takes the same factors.
- **Gel depth** (`gelDepth`, 0.5 to 3): the scale of the height of the gel.
- **Clear thin gel** (`clearGel`, 0 to 1). At 1:
  - gel of the thickness t hides u (2 − u) of the ground, with u = min(t / 1.2, 1), so the cover grows with the
    thickness over the whole range of the tubes;
  - thin gel holds no white;
  - the edge of the gel lies between the heights 0.06 and 0.2, not 0.02 and 0.14, so small holes stay open;
  - the highlight is as strong as the cover, so clear gel has no bright dots.

  A value between 0 and 1 mixes the two. In the first build the setting kept the white and the edge, and drew a grey
  veil.

### The order of the black level

Balance strains scales each strain by its factor first, and the black level goes off after, in every path that draws
the trail: the colour of the glow, the gel and paper (`levels()`), the height of the gel (`levelAt()`), the reach of
the skirt of the growth front, and the bloom (`bloom.wgsl`, `bloom.frag`). Reason: Balance strains exists to lift a weak
strain into view. With the black level off first in some paths, a weak strain got the relief of the gel but no colour.

### The white levels of an export and of a paused frame

A measurement counts the white level of each strain only while the picture needs it. At first only a drawn frame said
so. An export that came before the first frame with Balance strains then drew the picture without it, as the sheets of
the style Paper showed on 2026-12-22. Now `settle()` and `measured()` get the settings of the picture. A paused canvas
also draws again when a white level of a strain moves, as it does for the other levels (`Engine.frame()`).

### The values per scene

| Scene      | Values                              | Why                                                                        |
| ---------- | ----------------------------------- | -------------------------------------------------------------------------- |
| Closed rim | clear 1, Bloom 0.3 (was 1)          | tubes, sheet and crown stand apart, and the net in the dark holes is clear |
| Siege      | balance 1, clear 1                  | all four strains show; before, only red did. Its style stays Agents only   |
| Dot grid   | balance 0.5, Gel depth 1.5, clear 1 | the lattice of dots shows; at balance 1 crumbs of gel lie between the dots |
| Dunes      | balance 1, Gel depth 1.5, clear 1   | the ridges are fuller and in their own colour, without a pale fringe       |

The numbers of the build (`detail.jsonl`), before / now:

| Scene, step 1,500 | gel, fine    | gel, tone    | glow, fine  | glow, tone  |
| ----------------- | ------------ | ------------ | ----------- | ----------- |
| Closed rim        | 0.65 / 0.87  | 0.79 / 0.96  | 0.92 / 0.91 | 0.96 / 0.97 |
| Siege             | −0.02 / 0.96 | −0.20 / 0.97 | 0.90 / 0.96 | 0.18 / 0.97 |
| Dot grid          | 0.64 / 0.74  | 0.85 / 0.90  | 0.78 / 0.89 | 0.89 / 0.96 |
| Dunes             | 0.72 / 0.79  | 0.92 / 0.94  | 0.87 / 0.91 | 0.93 / 0.96 |

In the glow of Closed rim the ground in the holes has a mean luma of 17.8 instead of 28.5 (of 255). That is a small
gain: the glow kept its fine structure before too. All of the ground of Closed rim stays as dark as before in both
styles. In the glow of Siege 97 % does: the strains that show now have soft edges. The crops of Dot grid and of Dunes
hold too little ground without agents to measure it, so there only the pictures show that the ground stays dark.

These scenes stay at the defaults, because their pictures are not clearly better in both views:

- The **Two-strain weave** and the **Three-strain weave**. Clear 1 with Gel depth 2 takes the pale fringe off the thin
  strands and raises fine from 0.80 to 0.86 and from 0.79 to 0.84. But the full view shows hardly a difference, no
  strand more shows, and the thinnest strands get fainter.
- **Cyclones**. The pale fringe goes, but the thin links between the forms fade.

### The flicker

Measured while the scenes run (`flicker.jsonl`): jitter, the mean |f(t) − (f(t−1) + f(t+1)) / 2| over the RGB channels,
0 to 255, on 500 × 500 pixels at 1:1, before / now. The steps per frame are those of the speed of each scene at 60
frames per second, and 4 for Closed rim run fast. Agents only, which no look changes, is the comparison.

| Scene, steps per frame |         gel |        glow | Agents only |
| ---------------------- | ----------: | ----------: | ----------: |
| Closed rim, 1          | 1.64 / 1.50 | 0.87 / 0.93 |        23.2 |
| Closed rim, 4          | 3.88 / 3.52 | 1.89 / 2.05 |        26.5 |
| Siege, 16              | 2.35 / 9.23 | 1.28 / 6.31 |        20.4 |
| Dot grid, 2            | 3.33 / 4.47 | 1.58 / 2.68 |        23.6 |
| Dunes, 2               | 1.94 / 2.04 | 1.01 / 1.16 |        15.5 |

Siege and Dot grid flicker more than before because strains that were hidden show now. Siege runs 960 steps per second,
and its three fine strains lose 90 % of their trail in each step, so their lines move from frame to frame. That is still
less than half of the flicker of Agents only, the style in which the scene opens. How it looks while it runs is for the
owner (`TODO.md`).

### The time of a frame

In a window of 1,200 × 1,200 pixels at step 1,500, on the Apple GPU of this machine (Metal 3). "Draw" draws the same
step again; "step and draw" runs one step and the frame. The median of 7 rounds of 60 frames, in milliseconds, the
cases in turns on one state (`time-looks.jsonl`). The times are not clean: 4 CPU processes of another experiment ran
beside them. That falls on all cases alike, so the differences hold better than the times.

| Scene, backend     | gel before, draw / step and draw | gel now      | glow before  | glow now     |
| ------------------ | -------------------------------- | ------------ | ------------ | ------------ |
| Closed rim, WebGPU | 2.00 / 7.56                      | 2.02 / 7.27  | 1.80 / 6.74  | 1.75 / 7.43  |
| Siege, WebGPU      | 2.44 / 10.78                     | 2.53 / 11.01 | 2.40 / 10.53 | 2.57 / 10.47 |
| Dot grid, WebGPU   | 2.21 / 6.60                      | 2.17 / 6.59  | 1.80 / 5.95  | 1.73 / 5.93  |
| Dunes, WebGPU      | 2.14 / 6.19                      | 2.17 / 6.28  | 1.81 / 5.92  | 1.79 / 5.92  |
| Closed rim, WebGL2 | 3.86 / 21.68                     | 3.83 / 21.03 | 3.93 / 20.62 | 3.92 / 21.46 |
| Siege, WebGL2      | 4.07 / 29.24                     | 4.29 / 28.51 | 4.17 / 28.34 | 4.40 / 29.08 |
| Dot grid, WebGL2   | 4.09 / 19.02                     | 4.11 / 19.17 | 3.92 / 18.83 | 3.94 / 18.68 |
| Dunes, WebGL2      | 4.21 / 18.04                     | 4.14 / 17.71 | 3.95 / 17.32 | 3.90 / 17.69 |

The looks cost at most 0.23 ms a frame for the draw (Siege, WebGL2). A second run without a log gave up to 0.4 ms in
one case. For a step and the draw the differences lie between −0.7 and +0.8 ms, inside the spread of the rounds, 0.2 to
7 ms. So no cost shows there.

## Consequences

- The pictures of Closed rim, Siege, Dot grid and Dunes change in the gel and the glow. Balance strains also acts in the
  style Paper. Every other scene keeps its pictures, and no scene changes its simulation.
- The looks need no memory per cell and no more samplers.
- The tests: `look-reference.ts` holds the CPU reference of a flat sheet of gel with Gel depth and Clear thin gel.
  `looks.gpu.test.ts` compares both backends with it and with each other, checks a weak strain below the black level in
  the colour, the height and the bloom, and finds no changed pixel at the defaults against the shaders without the code
  of the looks.
