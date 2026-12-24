# 0117: The agents style with one agent per cell as a long exposure

- Status: accepted. The owner said on 2026-12-23 that the style Agents only with one agent per cell still looks coarse
  and full of pixels. An agent chose the look and the values under the owner's delegation of 2026-11-12. The owner has
  not yet given his word on the pictures of the app.
- Date: 2026-12-24
- Extends [ADR 0114](0114-the-agents-style-with-one-agent-per-cell.md): its picture stays where the new one cannot run.
- The script for the times is `research/look/agents/time.gpu.test.ts`.

## Context

With one agent per cell the grid of a scene is small: 200 × 200 cells in Network, so a cell is 7.5 pixels wide in a
window of 2,400 × 1,500 pixels. ADR 0114 draws the share of the cells near a pixel that hold an agent. That shows no
squares when zoomed in far, but at the size of a normal window each agent is still a soft block as wide as its cell.

An agent holds more than its cell: a place between the cells, and a way that it has gone.

## Options

- **A finer filter over the cells.** It stays a picture of the cells.
- **A sharp dot per agent at its true place.** Fine, but a field of dots shows no strands.
- **A mean of the last frames.** It draws an afterimage (ADR 0113).
- **A long exposure of each agent**: a fine line over its last places, which fades with age, and a fine dot at its
  present place. Built.

## Decision

The rule stands in `src/engine/exposure-trace.ts` (`TRACE`), with a reference on the CPU that the tests compare with.
Both backends compute the same. It is display only: no pass of the simulation reads it, and no scene changes.

- **The places.** After each step a pass writes the place of each agent into a memory, by the id of the agent: the last
  16 places, fewer with many agents (8 of 262,144 slots, at least 5). A dead agent has none. A new agent starts anew. So
  does one that moved 3 cells or more in one step, as it died and was born elsewhere. On a periodic arena a line takes
  the short way over the edge.
- **The start of the memory.** The memory starts at a reset, at another scene, and when somebody chooses the style. It
  then knows only the present places. So an agent counts as one that rested there, but for no longer than its run
  lasts. At step 0 each agent is a dot, and both backends draw the same first pictures. On WebGPU the canvas keeps the
  picture before for the moment that the GPU needs to give the memory, so the old picture of the style does not flash
  between two scenes.
- **The light.** 22 % of the light of an agent lies in the dot, the rest along the line. The lines bend as a spline. Where
  many agents walk, a map of the crowd lifts the lines and adds a soft body below them, so a tube is one lit strand.
- **The color** is that of the strain of the agent. Before, a blocked agent had the color of the trail in its cell.
- **Brighter lines.** The lines have 2.4 and their lift by the crowd 200, against 1.7 and 130 in the study. Stripes
  was too dark. The mean of its picture rises from 33 to about 37 of 255.
- **Zoomed out.** Below 2 pixels per cell (`whole`) the light of an agent falls with the area of a cell. A line is never
  thinner than 0.6 pixels, so without this the strands of Three networks turned pale. With it their red is that of ADR
  0114: 192, 100, 96 against 190, 95, 90. Steps that together are shorter than 6 pixels share one straight part.
- **The limits.** Above 393,216 slots (alive and dead), or above 4,194,304 cells, the picture of ADR 0114 stays. Every
  scene of the app with one agent per cell lies below both at its own settings. With 524,288 slots a frame cost up to
  15.5 ms. The limit of cells is for few agents on a large grid. There the maps of the crowd cost the most: 32 bytes
  per cell, made anew after each step that a frame shows. At 3,072 × 1,920 cells they take 189 MB, and a step with its
  frame took 21.6 ms against 13.8 ms (WebGPU) and 25.0 ms against 19.9 ms (WebGL2). Every grid up to the resolution of
  2,048 keeps the look. The fit of the grid to the memory does not count the look: it would shrink the grid for it.
- **The cap of the quads** (`quads`, 2,097,152) cuts only how round a line is: zoomed in, a step has fewer straight
  parts when there are many agents. It never drops an agent or a place.
- **No memory.** When the GPU has no memory for the light, the style draws the picture of ADR 0114. The grid never
  shrinks for a look. A new simulation is made only after the light of the old one is gone. When a pass of the
  simulation finds no memory later, that run is lost in any case. The engine then first takes the memory of the light
  back, keeps the grid and starts the run anew, without the look until the style changes. Only without a light to take
  back does the grid shrink. While the look is off, nothing is allocated and no pass runs.

### Against the study

The study drew on the CPU (`final.py`, not in the repository) and cut each spot of light hard at 3 sigma. There a spot
still has 1.1 % of its peak. The GPU and the study put that hard edge on different pixels, so they differed by 0.4 of
255 at 7.5 pixels per cell, 1.2 at 16.5 and 1.9 at 30. With the cut at 6 sigma in both, the difference is 0.002. The
app now takes the light at 3 sigma off, so a spot ends at 0 and has no edge.

A GPU also moves the corners of a quad to a grid of its own. SwiftShader, the renderer of CI, moved light by up to 5 of
255 that way. The shaders now measure from the pixel itself, and a quad is 0.1 pixels larger on each side. The light
then agrees with the reference on Metal and on SwiftShader, within the limits of the test: 3 of 255, and 8 % of the
light. The rest comes from half floats: Metal rounds each sum down, so a dense crowd is up to 6 % too dark.

### The time of a frame

A window of 2,400 × 1,500 pixels on an M3 Pro (Metal). Milliseconds, the median of 5 rounds of 30 frames, the two
pictures in turns on one state, with nothing else on the GPU. "Draw" draws one state again, "step" runs one step and
draws. The first build of the look needed 14.8 ms (WebGPU) and 16.7 ms (WebGL2) to draw Three networks.

| Scene, step           | slots, alive     | backend | ADR 0114, draw / step | now, draw / step |
| --------------------- | ---------------- | ------- | --------------------- | ---------------- |
| Network, 1,500        | 6,000, 6,000     | WebGPU  | 3.0 / 3.0             | 1.7 / 2.0        |
| Network, 1,500        | 6,000, 6,000     | WebGL2  | 7.8 / 8.7             | 4.5 / 5.5        |
| Shrinking, 100        | 45,000, 39,553   | WebGPU  | 1.8 / 2.0             | 6.8 / 7.2        |
| Shrinking, 100        | 45,000, 39,553   | WebGL2  | 4.2 / 4.6             | 8.5 / 10.1       |
| Shrinking, 7,000      | 45,000, 7,054    | WebGPU  | 1.9 / 2.0             | 3.2 / 3.7        |
| Shrinking, 7,000      | 45,000, 7,054    | WebGL2  | 4.1 / 4.7             | 5.5 / 6.8        |
| Three networks, 3,000 | 262,144, 166,758 | WebGPU  | 2.8 / 32.9            | 7.1 / 38.3       |
| Three networks, 3,000 | 262,144, 167,542 | WebGL2  | 5.1 / 36.9            | 9.3 / 43.3       |

Four times closer than the fitted view, where a frame costs the most:

| Scene, step           | backend | ADR 0114, draw / step | now, draw / step |
| --------------------- | ------- | --------------------- | ---------------- |
| Shrinking, 100        | WebGPU  | 2.7 / 2.8             | 7.8 / 8.3        |
| Shrinking, 100        | WebGL2  | 4.9 / 5.6             | 9.8 / 10.9       |
| Three networks, 3,000 | WebGPU  | 4.1 / 34.4            | 8.2 / 40.5       |
| Three networks, 3,000 | WebGL2  | 6.7 / 37.9            | 11.3 / 44.2      |

The number of quads makes the cost, not their area. So three things made it cheaper: one straight part for several
steps when zoomed out, a periodic arena drawn once and repeated by the last pass, and quads outside the view that end
early.

## Consequences

- The scenes with one agent per cell show fine strands of single agents in the style Agents only. The look also works
  at a pause, a single step, a reset, a zoom and a new size of the window.
- When somebody chooses the style at a pause, the picture shows dots and the soft body, but no lines. The strands look
  looser than 16 steps later. The past of the agents is not known then: nobody recorded it, as the look costs nothing
  while it is off. Lines guessed from the headings would be false, as a blocked agent turns at random. While the scene
  runs, the lines are there after 16 steps, 0.13 s at 120 steps per second.
- WebGL2 needs 8.5 ms to 9.3 ms for the two largest scenes, a little over the aim of 8 ms, and up to 11.3 ms in a
  closer view. WebGPU needs up to 8.2 ms there.
- Thin lines hold less light than whole cells. The mean of the picture against that of ADR 0114 is 0.39 in Wound, 0.44
  in Stripes, 0.62 in Network and 0.95 in Three networks, but 0.48 there in a view 4 times closer.
- At 960 steps per second a frame runs 16 steps, so it shares no line with the frame before, and the picture flickers
  more. In Network a frame changes by 0.40 of its mean light against 0.21 before. At the default speed it changes less:
  0.12 against 0.17. Longer lines would cost more time, and a mean of frames is an afterimage.
- A cell of 1.6 pixels, as in the fitted view of Three networks, has no room for lines beside each other: the edges get
  smoother and the colors cleaner, but the strands stay grainy.
- Where agents fill nearly every cell, as in Electrotaxis at step 3,000, their light adds up to a flat body. Single
  lines show only at its edge.
- Three networks holds about 80 MB more while the look is on: 8 bytes per place, 32 bytes per cell for the maps, and
  8 bytes per pixel. It keeps them only in this style.
- An agent that dies and is born less than 3 cells away in the same step keeps its line. The false part is shorter than
  3 cells.
- In the picture of ADR 0114 a blocked agent still has the color of the trail in its cell, as the map of the cells holds
  no strains. That picture shows only above the limits and without memory.
- A periodic arena repeats at whole pixels, as its light lies in the texture once.
