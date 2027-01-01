# 0116: Fine traces, and light and shade in the gel

- Status: accepted. The owner asked for both on 2026-12-23. He said that the gel and the glow of Closed rim still
  swallow the finest lines and draw little balls in their place, and that the gel looks flat. He saw the pictures of a
  prototype and said to build both. An agent chose the rules, the values and the scenes under the owner's delegation of
  2026-11-12. The owner has not yet given his word on the pictures of the app.
- Date: 2026-12-23
- Extends [ADR 0113](0113-looks-that-keep-the-detail-of-shared-cells.md) by two display settings, and
  [ADR 0110](0110-the-scene-closed-rim.md): the scene Closed rim sets both. Its simulation keeps its bytes.
- Extends [ADR 0009](0009-rendering-pipeline.md): the light of the gel, and the glow, which can now read the height field.
- Extended by [ADR 0145](0145-the-gel-and-the-glow-draw-the-whole-net.md) (2027-01-01): while agents share cells Fine
  traces lifts the ridge of each line, and no line needs it to show.
- The scripts are in [research/look](../../research/look/README.md). The logs are in the research archive,
  `logs/engine/looks-0116/` ([research/flow/README.md](../../research/flow/README.md), The logs).

## Context

**The balls.** In the holes of Closed rim single agents walk along thin lines. Such a line holds far less trail than a
tube. With Clear thin gel the gel begins at a height of 0.06, and most of a line lies below that. Only the spots where
agents meet reach it, and they show as balls. In the glow the same lines are almost black.

**The flat gel.** The light of the gel took the slope at the pixel alone. A thick tube rises over 10 cells and more, so
its slope at each point is small, and it got almost the same light as the sheet beside it.

## Options

For the lines, on pictures of a prototype:

- **A tone curve**, which lifts all thin trail. It also lifts the ground of the holes, so small holes close.
- **The ratio to the mean of 5 × 5 cells.** It lifts the balls as much as the lines.
- **A filter for lines that only looks along the line.** It draws a double outline along every tube.
- **A filter that looks along the line and to both sides.** It lifts lines and leaves dots, tubes and the ground. This
  one is built.

The mean of the agents over many frames (Detail from agents) was not tried again: it draws an afterimage (ADR 0113).

For the light: a weaker and a stronger form of the rule below, each also with a broader highlight. The strong form
with the small highlight is built. The broader highlight looks wetter, but it breaks into grain on the uneven sheet.

## Decision

Two display settings, 0 to 1 in steps of 0.05, off at 0. They stay out of the model, and a link holds them only when
they are not 0, so an old link opens as it looked.

### Fine traces (`fineTraces`, gel and glow)

x is the trail of a cell above the black level times the exposure. The trail is drawn 1 + 8 · s · line / (1 + (x / 0.1)²)
times as high (gel) or as bright (glow), s is the setting. `line` is the best of four directions through the cell (two
axes, two diagonals), each the product of:

- **Beside the line:** x against the larger trail 4 cells to each side (3 on a diagonal). It begins at a ratio of 1.2
  and is whole at 2.2.
- **Along the line:** the mean of the trail 2 and 4 cells on (1 and 3 on a diagonal), the smaller of both ends, against
  x. It begins at 0.2 and is whole at 0.4. A dot has no trail along it, so it stays.

The gel computes this once per cell, in the pass that writes the height field. The glow needs no height, so with Fine
traces the same pass runs for the glow and writes the factor of each cell in the place of the height. So the setting
needs no memory and no sampler.

### Light and shade (`relief`, gel)

- **The slope over the form.** The light also takes 3.5 times the mean slope over two rings of 8 points, 6 and 13 cells
  from the pixel. The highlight takes 0.5 times: with more it broke into white spots.
- **Hollows.** Where the gel on the rings is higher than at the pixel, the pixel gets less light.
- **A shadow.** 12 points on the way to the light, up to 21 cells, look for higher gel. The shadow has a soft edge.
- **The small highlight** is 0.6 in place of 0.9.
- **Walls and the edge of the arena** hold no gel. Read as empty ground, they would light a flat sheet beside them as a
  slope, up to 13 cells wide. So a point there counts as thick as the pixel, and the gel in the 3 cells before a wall
  goes over to that without a step.

### The scenes

Closed rim sets both to 1. All others keep 0:

- **Siege, Dot grid, Dunes, Fine traces:** more lines show, but also crumbs beside the strands.
- **Siege, Dot grid, Dunes, Light and shade:** the tubes are narrow, so the picture hardly changes or loses shine.
- The scenes with one agent per cell were not looked at. They keep their pictures.

## What was measured

Closed rim at step 1,500, seed 1, with `research/look/`; "ADR 0113" is the scene without the two settings.

**Detail**, against Agents only at 1:1. The ground without agents stays dark: 100 % of it in the gel, 99.9 % in the
glow. The correlation of the fine structure falls a little, from 0.87 to 0.85 in the gel and from 0.91 to 0.89 in the
glow. Agents only draws each line as loose points, and the looks now draw it as a line. So this number does not show the
gain, and the pictures decided.

**Flicker** (jitter as in ADR 0113). It rises, because there is more to see that moves. It stays far below Agents only.

| Steps per frame | gel, ADR 0113 / now | glow, ADR 0113 / now | Agents only |
| --------------- | ------------------: | -------------------: | ----------: |
| 1               |         1.50 / 1.88 |          0.93 / 1.09 |        23.2 |
| 4               |         3.52 / 4.27 |          2.05 / 2.38 |        26.5 |

**The time to draw a frame**, in ms, the median of 7 rounds of 60 frames, the cases in turns. A CPU experiment ran beside
it. That falls on all cases alike, so the differences hold better than the times.

| Backend, window       | gel, ADR 0113 / now | glow, ADR 0113 / now |
| --------------------- | ------------------: | -------------------: |
| WebGPU, 1,200 × 1,200 |         2.04 / 2.65 |          1.90 / 2.42 |
| WebGPU, 2,400 × 2,400 |         3.58 / 5.76 |          2.17 / 3.05 |
| WebGL2, 1,200 × 1,200 |         3.85 / 4.96 |          3.89 / 4.79 |
| WebGL2, 2,400 × 2,400 |         5.07 / 7.45 |          3.86 / 5.09 |

So the settings cost 0.5 to 2.4 ms a frame. With both a step and its frame take 8 to 12 ms on WebGPU and 24 to 27 ms on
WebGL2. A pass that computes the light once per cell is not worth its memory. This is the Apple GPU of one machine; no
weak device was measured.

**Both backends** draw the same picture: at 1/4, 1 and 2 cells per pixel no channel differs by more than 3 of 255
(`looks.gpu.test.ts`). Each backend adds its own noise of 1 and rounds.

## Consequences

- The pictures of Closed rim change in the gel and the glow. No other scene changes, and no simulation does.
- The lines are still broken in places, because the agents leave gaps. Longer lines need more trail in the model.
- The tests: `look-reference.ts` holds the CPU reference of the lift of a line and of a whole pixel of the gel.
  `looks.gpu.test.ts` compares both backends with it and with each other, and finds no changed pixel at the defaults
  against the shaders without the code of the looks.
