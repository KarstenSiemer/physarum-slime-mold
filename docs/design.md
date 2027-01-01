# Design: Physarum simulator for the browser

Status: written as the plan on 2026-11-08, kept up to date since. The rules of the model are in [`model.md`](model.md),
and how close it comes to the organism is in [`fidelity.md`](fidelity.md). Decisions are recorded in
[`docs/adr/`](adr/). Facts and sources are in [`docs/knowledge-base/`](knowledge-base/). Progress is tracked in
[`TODO.md`](../TODO.md).

## 1. Goal

An interactive and informative web page that simulates the plasmodium of _Physarum
polycephalum_ with the Jones (2010) agent model, with millions of agents in real time on the
user's GPU. The user places several **strains** (species) side by side, picks their colors and
behaviour, adds food, light and walls, and sees transport networks form, compete, shrink and
heal. Short texts explain what happens and why.

Quality bar:

1. Performance: ≥ 60 frames/s with ≥ 2 M agents on a 2024 laptop GPU (Apple M-series,
   integrated Intel/AMD); scales to 16 M agents on discrete GPUs.
2. Fidelity: reproduces the paper's behaviours ([fidelity.md](fidelity.md) holds the status of each one).
3. Visual quality: crisp filaments, no banding, good exposure for every preset.
4. Interaction: every parameter changes live; tools work with mouse, touch and keyboard.
5. Runs in current Chrome, Edge, Safari and Firefox. Static hosting, no backend.

Non-goals: a 3-D simulation of the slime mold, server-side rendering, user accounts, analytics. The view Nebula is in
3D, but it is art (ADR 0120).

## 2. Architecture

```
index.html ── main.ts ── App.svelte ── ui/ (Svelte 5: Panel, StrainCard, Matrix, Toolbar, Learn, SceneCard)
                             │
                             └── engine/engine.ts   settings, frame loop, view, tools (backend-independent)
                                    ├── webgpu.ts   WebGPU backend: sim.ts, render.ts, bloom.ts, exposure.ts, shaders/*.wgsl
                                    ├── flow.ts, tubes.ts, scent.ts   constants and CPU code of the flow, the picture of the tubes, the scent view
                                    ├── *-reference.ts   CPU copies of GPU passes, for the tests
                                    └── gl/         WebGL2 fallback: sim.ts, backend.ts, glsl/*.{vert,frag} (ADR 0003)
                             ├── nebula/     the view Nebula: engine, web, camera, shaders and its own components, loaded when it opens (ADR 0120); rim/ is its growing net (ADR 0127)
                             model/ params.ts (schema = single source of truth), presets.ts, scene.ts, tokyo.ts, url.ts, link.ts, color.ts
```

- `model/params.ts` defines every parameter once: key, label, unit, range, default, help
  text, paper reference. UI controls, URL validation and GPU uniform packing all read it.
- `engine/types.ts` defines the `Backend` and `Sim` interfaces. Both backends pass the same GPU
  test suite (`src/engine/sim.gpu.test.ts`).
- Food, light and walls are a list of edits in the engine: preset shapes and painted strokes, each
  with the arena it was painted in. Every new simulation (new grid, density or arena) paints the
  whole list before it places its agents. On another grid an edit goes through the canonical frame
  of the arena it was painted in, whatever arena runs, turned on a portrait grid: a dish keeps its
  short side as the unit, a box or a periodic grid stretches with the grid. After every erase or
  wall, the edits that later strokes cleared completely on the grid on screen leave the list (the
  sweep, ADR 0019). A stroke on a copy of a periodic grid, which the view shows around the grid, is
  kept where the copy shows it, inside the grid. The scene card counts food, light and walls that
  differ from the scene's as a change. `Sim.paint` takes the edits that the simulation does not
  hold yet in one call and writes `env` and the renderer's outlines together: WebGPU outlines each
  segment right after its paint, WebGL2 a run of segments after the run's paint, with the bytes of
  one segment after another (ADR 0009, item 11).
- The page address is a link to the settings, the scene and the engine's edit list:
  `#s=<settings>&e=<drawing>` (`model/url.ts`, `model/link.ts`, ADR 0021). The engine paints and
  records every stroke on whole steps of 1/16 cell, so the link holds the list exactly and paints
  the sender's grid as the sender's list. It names the scene's shapes by the scene, the revision
  of its shapes and one bit each, so an old link paints the shapes it was made with after a scene's
  shapes change (ADR 0027). A drawing too large for a link stays out of it: the link then holds the
  settings and the scene as it loads, and the app says so.
- One rAF loop: paint new edits → run _k_ simulation steps → render one frame. A frame renders only
  when it shows something new (a step, an edit, other settings, another view or canvas size, other
  auto levels) and for 30 frames after; paused, the canvas keeps its picture and the stats line reads
  "paused" (ADR 0028). The loop starts no frame while two frames are still on the GPU: the next one
  runs the steps of the time since the last. The sort of the agents (every 32 steps) takes
  the place of one step in its frame. On WebGPU that frame stays inside a refresh interval. On WebGL2 a sort of
  4 million agents takes about 23 ms (ADR 0028), longer than one. _k_
  follows the speed, within a budget of steps per frame that the GPU keeps up with
  (`src/engine/budget.ts`): with two frames still on the GPU at the next frame it drops by a
  quarter (to at least 1), with the GPU idle for over a third of the last frame interval it rises
  by 1/8 (to at most 16). It starts at 1 and stays at most one step above the steps of the last
  frame, so it rises past the speed only while it is the limit. A slow GPU then lowers the
  simulation speed instead of the frame rate, until one step per frame is left. When that one step
  takes longer than a frame, the frame rate drops too. Steps it could not run are dropped, not caught up
  later: after a pause in rendering (a hidden tab) or a speed raise, a frame runs at most one
  step more than the frame before, and the steps follow a raise at 1/8 step per frame.
- A startup check (`src/ui/tune.ts`) lowers the grid one step, at most twice and not below 512
  cells, when over a window of at least 2 s the frame rate is below 40 fps or fewer than 3/4 of
  the steps the speed asked for ran. The requested steps are summed per frame (speed times frame
  interval, at most 16), so a speed change inside the window counts from when it happened; steps
  the budget held back while the GPU had time to spare (the budget still rising) do not count. A
  browser can give fewer than 40 fps whatever the grid (iOS Safari gives 30 in Low Power Mode,
  and Chrome's Energy Saver lowers the frame rate too). The frames that started with no frame on
  the GPU show that rate; when they are at least half of the window, 90 % of their rate is enough.
  It counts only active time (tab visible, not paused, no rebuild, no lattice), decides at 3, 6, 10
  and 15 s of it, restarts its window after a reset or rebuild, and never lowers a grid the user
  picked or a lattice.
- The scenes on Jones run on the lattice of their figure (ADR 0026), also the versions of before of scenes that moved: 200 × 200 cells for Fig. 4, 5,
  16, 18 and 19, 300 × 300 for Fig. 21 and 22, on every screen, because Jones' lengths are in cells.
  All other scenes but five of the group Looks have a lattice of their own too. These five use `resolution` cells on the
  long side of a grid shaped like the screen. The view fits a lattice into the canvas with free space
  beside it; around a periodic lattice its copies show dimmed. Below the grid choice, a scene on
  another grid says why its result differs from the paper and offers its lattice again. A lattice
  that the device cannot hold becomes a grid shaped like the screen, and a notice says so. With the joined
  rules it becomes the largest smaller lattice of the same shape, and the Supply reach follows (`fitLattice()`, ADR 0143).
- The memory for the grid is an eighth of the memory hint of the browser, at most 1 GiB. With the switch Full power it is
  half of the hint, at most 4 GiB, and the startup check is off (ADR 0124; `memoryBudget()`, `app.fullPower`). When a
  scene asks for more agents than the backend can hold, a notice says how many run (`Engine.onCut`).

## 3. Simulation on the GPU

Grid `W × H` cells (any size, not only powers of two): a lattice of fixed size, or `resolution`
cells on the long side in the canvas's aspect (`gridOf()` in `src/engine/sizing.ts`). Up to 4
strains (one `vec4` lane each).

### Buffers and textures

| Resource           | Format                                           | Size             | Use                                                   |
| ------------------ | ------------------------------------------------ | ---------------- | ----------------------------------------------------- |
| `agents[2]`        | storage, `{pos: vec2f, heading: f32, bits: u32}` | 16 B × N each    | `bits`: strain (2 bit), alive (1 bit), id (24 bit)    |
| `trail[2]`         | `rgba32float` texture, ping-pong                 | 16 B × W × H     | chemoattractant per strain                            |
| `scent[2]`         | `rg32float` texture, ping-pong                   | 8 B × W × H      | food attractant (r), light repellent (g)              |
| `counts`           | storage `atomic<u32>` × 4 per cell               | 16 B × W × H     | successful moves that ended in the cell, per strain   |
| `env`              | storage `u32` per cell                           | 4 B × W × H      | packed bytes: wall (from 128 on), food, light, pole   |
| `shape`            | storage `u32` per cell (WebGL2: `RGBA8` texture) | 4 B × W × H      | renderer only: outline distances, light, wall shadow  |
| `poles`            | storage `u32` per cell (WebGL2: `RGBA8` texture) | 4 B × W × H      | renderer only: the outlines of the poles (ADR 0058)   |
| `occ[2]`, `claims` | storage `u32` per cell                           | 4 B × W × H each | occupancy and move claims                             |
| `params`           | uniform                                          | < 1 KiB          | all parameters, packed from `params.ts`               |
| `clearance`        | storage `u32` per 8 × 8 tile (WebGL2: `R32F`)    | 2 × 4 B per tile | wall in the tile; distance to walls (ADR 0020)        |
| growth (while on)  | storage per cell and agent (WebGL2: targets)     | 34 B × W × H     | window counts, births, sums; 6 B per agent (ADR 0025) |
| view trail, scent  | `rgba32float`, `rg32float` (WebGL2: targets)     | 24 B × W × H     | moving first with 2+ passes only: the view (ADR 0027) |
| flow (while on)    | `rgba32float` textures: memory × 2, pressure × 3 | 80 B × W × H × S | per strain (S strains, ADR 0031), extended model only |
| flow (joined)      | the same; pressure, flux, smell × 2 each; roots  | 184 B × W·H × S  | in place of the row above (WebGL2: targets, ADR 0143) |
| tubes (with flow)  | `rgba32float` textures: radius, picture, stream  | 48 B × W × H     | the picture of the tubes, the view only (ADR 0034)    |
| slime (extended)   | storage `u32` per cell (WebGL2: `R32UI` texture) | 4 B × W × H      | the stamp of the slime of each cell (ADR 0055)        |
| slime amount       | storage `u32` per cell (WebGL2: `R16UI` × 2)     | 4 B × W × H      | how much slime each cell holds, the view only (0057)  |
| film of the slime  | `r16float` textures: a map and a coarse map      | 2.5 B × W × H    | renderer only: the thickness of the film (ADR 0057)   |
| front stamps       | storage `u32` per cell (WebGL2: `R32UI` texture) | 4 B × W × H      | the step at which the front reached a cell (ADR 0060) |
| map of the front   | `rgba32float` texture, texels of 8 × 8 cells     | 0.25 B × W × H   | renderer only: young plasm and its age (ADR 0060)     |
| `territory[2]`     | `r32uint`, 4 cells per texel (WebGL2: `R8UI`)    | 2 B × W × H      | the territory of each strain, bit s (ADR 0068)        |
| `owners`           | storage `u32` per 4 cells (WebGL2: `R8UI`)       | 1 B × W × H      | the strains of the agent of each cell (ADR 0068)      |

The table holds the main resources. `BYTES_PER_CELL` in `src/engine/sizing.ts` counts all of them for the fit of the grid
to the GPU, also the bloom chain, the gel height field, the two coarse maps of the view and, on WebGL2 without float
blending, the counting panels.

`occ[2]` and `claims` are allocated with the simulation, even with collisions off (WebGL2: only
with float blending). N is the capacity: the most agents the simulation holds, alive and dead
(ADR 0025). The first agents of each strain, as many as Agents per cell gives, start alive; the
others wait dead for growth and the inoculate tool. Without a Capacity above Agents per cell, N is the
start population, as before. `shape` is written by the brush next to `env`: the signed distances to the
wall and food outlines (±4 cells), the light and the drop shadow of the walls. Only the renderer
reads it, so outlines are smooth at any zoom while the model stays cell-exact (ADR 0009). Its
bytes are held to `env`: inside exactly where `env` holds the wall or food, and no outline nearer
than the cells of `env` allow, so nothing of an erased stroke stays. A stroke's distance counts
only as far as the cells it paints allow, so a stroke beside the edge of a box or the rim of the
dish changes no outline where it paints no cell. After a change of boundary,
and after a replay of edits painted under another boundary, they are held to `env` again under
the boundary on screen.

`poles` holds the same two distances for the electrodes: to the outline of the cathodes and to the outline of the
anodes (ADR 0058). The same pass writes it, for a stroke of a pole and, from the first pole on, for an erase and a
wall. A cell holds one pole, so a pole takes its cells from the other pole. The pole below a pole or a wall ends
where the rounded union of that stroke begins, so that no ground shows between the two; below an erase it ends at the
plain distance of the stroke. A simulation makes the buffer at its first pole and frees it at a Clear. The fit of
the grid counts its 4 B per cell from the start, so a stroke never changes the grid. A CPU copy of the pass, for
both buffers, is `outlineModel()` in `src/engine/outline-reference.ts`.

`rgba32float` and not `rgba16float`: with half floats `x · (1 − 0.0001)` rounds back to `x`,
so the small decay values from Jones Fig. 12 would stop working.

`clearance` (with `walled`, which marks the tiles that hold a wall cell) is measured again after
every paint with a wall, after a paint with the eraser while a wall was painted since the last
clear, and after `writeEnv` with walls. A walk of a move or a sensor whose cells all lie nearer to
its start than the clearance of the start's tile cannot meet a wall and is skipped. The passes
that measure it, and the agent passes that check for walls, are built at the first wall (ADR 0020).

### One step

The rules of a step, as mathematics, for both models and both orders: [model.md](model.md). The GPU runs a step in
these passes (`encodeStep` in `src/engine/sim.ts` and `src/engine/gl/sim.ts`):

1. `clearBuffer(counts)` (and `claims` in collision mode).
2. **Agent pass** (1 thread per agent, 256 per workgroup, 2-D dispatch above 65 535 groups): death, placement by a tool,
   by the flow or off a wall painted onto the agent, sense, turn and move (model.md, section 7). A successful move runs
   `atomicAdd(counts[cell][strain], 1)`; WebGL2 marks the agent and counts it with additive points. With covered food
   and without one agent per cell, an `occupy` pass then marks the cells that hold an agent (model.md, section 6.5).
   Thick trail and uneven steps (model.md, section 7.8; ADR 0109) are a variant of this pass, the lines between
   `//#if THICK` markers. A run without these rules compiles from the source without them.
3. **Claim pass** (collision mode only, Jones' one agent per cell): pass 2a sets the heading and calls
   `atomicMax(claims[target], key)` with a unique per-step key, pass 2b moves the winners (model.md, section 7.6).
   Integer atomics and unique keys make it deterministic.
4. **Growth passes**, on the steps of their intervals only (model.md, section 9; ADR 0025): a separable box sum of the
   occupancy, claims for the children, and two pyramids of sums with a fan-in of 4 that match births to dead agents by
   rank. A step without a test runs no pass.
5. **Diffuse pass** (16 × 16 tiles with a 1-cell halo in workgroup memory; on an M3 Pro the tile saves about 25 % of
   this pass, see
   [webgpu-platform.md](knowledge-base/webgpu-platform.md#swiftshader-and-the-tiled-diffuse-pass-measured-2026-11-09)),
   repeated `passes` times (model.md, section 6). WebGPU builds its variants with pipeline constants: the first and the
   last pass, the mean, the order of the step, covered food and the view. WebGL2 uses uniforms for the first and the
   last pass, the mean and the order (`P.model.w`), and separate programs for covered food and the view. The cut is a
   uniform on both. The limit of a crowd (model.md, section 6.12; ADR 0109) is a variant of the pass that adds the
   sources, the lines between `//#if CROWD` markers.
6. **Stamp pass of the slime**, only in the extended model while the Slime life time is above 0 (model.md,
   section 6.9; ADR 0055): a cell that holds plasm after the diffusion gets the stamp of the step. WebGPU writes
   the stamp into a storage buffer. WebGL2 draws into a target of unsigned integers and discards the fragment of
   every other cell, so that cell keeps its stamp. The same pass on WebGPU, and a pass before it on WebGL2, writes
   the front stamp of a cell that gets plasm on ground without slime (ADR 0060). While Slime repels is above 0 (ADR 0134),
   the pass of the repellent runs just before it (`repel.wgsl`, `repel.frag`): two textures of 4 B per cell that it writes
   in turn, held only then. The agents read the texture of the step before. The lines of their sensors stand between
   `//#if REPEL` markers, and those of the joined rules (ADR 0133) between `//#if TRAIL` and `//#if BACK`
   (`agent-rules.ts`).
7. **Flow passes**, only while Flow in the tubes is on (model.md, section 8; ADR 0029): `update`, then 16 `pressure`
   iterations, once per strain (ADR 0031). On WebGPU each texture of the flow has a layer per strain, and the agent and
   growth passes read the layer of the agent's strain from a `texture_2d_array`; on WebGL2 each strain has its own
   targets. On WebGPU each strain has its own uniform buffer; on WebGL2 one uniform buffer holds the block of one strain
   at a time, written before that strain's passes. The block names the strain (`f.z`, `packFlow()`). The agent and
   growth passes read only its constants, from the block of strain A. On WebGL2 the agent pass, the claim points and
   growth read the memory of every strain through the four samplers `flowMemory`, `flowMemory1` … `flowMemory3`
   (`flowMemoryOf()`); a strain that the settings do not hold gets the memory of strain A, which no agent reads. The
   lines of the flow in `agents.wgsl` and `growth.wgsl` stand between `//#if FLOW` markers; a pass without the flow
   compiles from the source without them (`shaders/variant.ts`), so it keeps its bytes.
   With the joined rules (model.md, section 8.9; ADR 0143) WebGPU runs another solver after `update`, per strain: `reset`, `find`
   and `gather` list the blocks of 8 × 8 cells at work, `links` writes the roots of the conductances, and 6 passes of `solve` run
   two iterations each. A group loads its block and a border of 2 cells. The last two passes are indirect, so a block at rest costs
   nothing. The lines stand between `//#if JOINED` markers. WebGL2 (`gl/sim.ts` `encodeSolver()`) draws PASS 6 to 11 of `flow.frag`:
   the quarters with a tube, the blocks at work, the roots, the levels of the pressure, and 6 pairs of iterations (ADR 0150, ADR 0151). The roots and the
   iterations draw one square per block (`blocks.vert`), and an empty one for a block at rest. The first iteration of a pair writes only its pressure, into the
   flow memory of the step before. The second works out the flux of both and writes the pressure and the three layers of the flux at once, 64 B per pixel, so the device needs 4 attachments, the least that WebGL2 allows.
8. **The territory passes**, only while the rules of stage 4 run (model.md, section 6.10; ADR 0068): after the growth
   passes the owners (WebGPU: `atomicOr` by each agent; WebGL2: one point per agent into an `R8UI` target, without
   blending), and after the flow the push into the other copy of the territory (WebGPU: one invocation per texel of 4
   cells; WebGL2: one fragment per cell). Its constants ride in the uniform block of the flow, after the sites. The
   lines of the territory in `agents.wgsl` and `growth.wgsl` stand between `//#if TERRITORY` markers and come only
   with those of the flow.

The whole step is deterministic on one GPU: integer atomics make the deposit order-independent. Every 32 steps a
counting sort by 8 × 8 tiles reorders the agents into the second buffer, so agents near each other on the grid run
together and hit the cache (ADR 0005). The model reads only the id, never the buffer slot. WebGL2 sorts by 64 × 64
tiles: agents that share cells move, and with one agent per cell only the order of the points changes (ADR 0142).

### Initial layouts

The layouts and their claim rounds: model.md, section 10. An agent whose cell is a wall or outside the arena draws
again in its layout's region. In collision mode claim rounds give every alive agent a cell of its own, in every layout
(ADR 0008, ADR 0019). A dish counts its agents over the square of its short side, as Jones counts %p; a box or a
periodic grid over all its cells.

## 4. Interaction

| Area                | Controls                                                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Playback            | play/pause, single step, reset (toolbar)                                                                                                |
| Top of the panel    | style (glow, gel relief, paper, agents), speed (steps per second)                                                                       |
| Scene               | presets, scene card, agent count, grid, layout, boundary, model, step order; not in Jones: scent decay and its reach in cells, K        |
| Strains (1–4 cards) | color, SA, SO, RA, SS, deposit, decay, random turn, sensor diagram; extended: presets (ADR 0118), share, weights, shared cells (below)  |
| Interactions        | strain × strain attraction matrix (−2 … +2) with quick presets (not in Jones, several strains)                                          |
| Environment         | food strength, light strength (Jones: repellent strength), covered food, random shrinkage; extended: diffusion passes                   |
| Growth              | growth and shrinkage (Jones 2011) with Gf, Gw, Gmin, Gmax, Sf, Sw, Smin, Smax; capacity                                                 |
| Flow                | flow in the tubes, flow strength, draw the tubes by their flow (extended model only)                                                    |
| Slime               | slime life time, show slime, show growth front (extended model only)                                                                    |
| Tools               | pan/zoom, inoculate (dead agents of a strain), food, light (Jones: repellent), wall, erase, cut, electrode, slime; brush; lines (Shift) |
| Look                | gel color (mild, strong), exposure (auto), bloom; scent view (toolbar, S)                                                               |
| Learn               | what Physarum is, Jones 2010 and the six sub-steps, parameter help, every scene with its source and settings                            |
| Share               | the page address as a link: settings, scene and the drawing (ADR 0021, ADR 0047); PNG export                                            |

**The three models** (ADR 0138). The table names the controls, and “extended” there means that Jones does not have
them. The choice Model decides which of them show:

- Slime mold: no switch for a rule. The section Growth has Growth on the trail, Light stops growth and Capacity. The section
  Flow has Flow strength, Supply reach and the picture of the tubes. Hidden: One agent per cell, step order, diffusion passes,
  K, covered food, random shrinkage, growth and shrinkage with its sliders, the rules of the growth front, the 8 neighbours,
  the base conductance and the trail of a full tube.
- Extended: all but Growth on the trail, since that rule makes the model Slime mold. One agent per cell is a switch only here.
- Jones: his settings only. It has the mean window in place of the diffusion passes.

The rules of shared cells (ADR 0109; Extra sensor distance, Extra step, Thick trail, Look ahead, Uneven steps, Crowd
limit) show under More settings of a strain while agents share cells: in Slime mold, and in Extended without One agent
per cell. Thick trail and Look ahead show only while one of the two extras is above 0.

The section Look also holds the looks of ADR 0113 and ADR 0116, each shown in the styles that it changes: Balance
strains (not in the agents style, and only with more than one strain), Gel depth, Clear thin gel and Light and shade
(gel), and Fine traces (gel and glow). While the picture draws the whole net (ADR 0145) the gel is always clear, so Gel
color and Clear thin gel do not show.

**The choice of a scene** (ADR 0125). The button Scenes, the button All scenes with pictures in the panel and the key G
open a dialog over the page (`src/ui/Scenes.svelte`). It shows twelve pictures, one of each kind first, and below them
every scene by its name in its group. The arrows go through all of them, Enter opens one and Escape closes the dialog. A
click on a button of the header closes the dialog and does what the button says. The scene on screen has a light frame and
the label On screen. The list of the pictures is `src/ui/scene-pictures.ts`. The files are WebP, 600 × 350 pixels, below 500 kB together, and the
browser loads them only when the dialog opens. `research/look/scene-pictures.mjs` makes them again: run it after a
change of the look. The list Preset in the panel stays.

**Back** (ADR 0125). Each scene that the user picks is an entry of the browser's history (`keepForBack()` in
`src/App.svelte`). The page keeps the settings and the drawing of the last 10 scenes that it left
(`src/ui/visits.ts`), and Back or Forward loads them as a new run. After a reload, and for an older entry, the page starts
again with the link of the entry, or with a newer one from `sessionStorage` when the scene went before its address was
written (`LateLinks`). A scene that goes within 2 s and unchanged gets no entry of its own: with the arrows
one passes many scenes in the list. When another scene takes the place of a drawing or of agents that the user placed, a
notice says what Back brings back: the drawing, not the agents.

A line of help stands under the scene name until the first stroke of a tool; a circuit has none. The chips of the
scene card (its source and its rules) lie in About this scene.

Every box over the picture closes (ADR 0139). A notice, the legend of the scent, the line of help and the message of a failure
have a cross (`src/ui/Close.svelte`). The text about a control is its `aria-description`. `src/ui/Tip.svelte` draws it
and takes it away, so no element has a `title`.

Scenes (each sets a preset, an environment, a text that says what to watch and, where a figure of its paper shows its
result, a link to that figure, ADR 0037): the list is `PRESETS` in
`src/model/presets.ts`, and the summary of [fidelity.md](fidelity.md) says how close each one comes to its source.

The scene Slime gate has more on its card (`src/ui/GateCard.svelte`, ADR 0121): two switches for its inputs, its two
outputs with a verdict from step 8,000 on, and a truth table with the runs of this visit. The picture shows the same
values and the state of the run (`src/ui/GateLabels.svelte`), also while the panel is closed. As in every scene with a
lattice, the picture takes the part of the canvas that the open panel leaves free (`Engine.covered`, ADR 0148). On a phone
the panel covers it.

The four circuits with light as the switch (ADR 0122) come as nodes and wires (`src/model/circuits.ts`), which give the
shapes, the switches and the tables. `src/model/wire.ts` holds the flood fill, the steady rule and the phases, and
`src/ui/circuit.svelte.ts` reads the run every 10 steps. The card (`src/ui/CircuitCard.svelte`) has the switches, the result and
the table with ticks. The layer over the picture (`src/ui/CircuitLayer.svelte`, `src/ui/tube-light.ts`) draws the joined
tube, the pulse to a lamp, the lamps, the battery, the names of the patches and, while the panel is closed, the switches.
Its state counts only for the scene and the row that were read (`shown()`). Save PNG draws it over the picture
(`src/ui/film/layers.ts`). With the tool Move, a tap on a patch turns its switch.

While the pointer is held, inoculate and cut act on every step. Inoculate uses only dead agents. It
places an amount per second of holding at any frame rate. With none left, a notice says so. A
Capacity above Agents per cell keeps dead agents in a full scene, so the tool works there too, and
growth brings dead agents to life as well (ADR 0025). While
paused, a held tool runs 60 steps per second; inoculate runs none while every agent of its strain
lives (ADR 0023), and no tool runs any beside a closed arena, where it reaches no cell. On a
periodic grid the tools act on the cells under the pointer, also on a copy of the grid and across
its edges (ADR 0026). Cut moves the agents of its wound to open cells outside it, and a wall
painted onto agents moves them off it (ADR 0038): in the extended model back into their colony, in
the Jones model anywhere on the grid (ADR 0131). While growth runs, both kill these agents
instead, and growth fills the wound from its margin (model.md, section 7.1; ADR 0039).

With Shift held, the brush tools Food, Light, Wall, Erase, Electrode and Slime draw straight lines (ADR 0035): a click sets the start,
and the next click paints the line from it as one stroke, as wide as the brush. The end of a line is the start of the
next while Shift is held. A preview over the canvas shows the line until the second click. Escape, letting go of
Shift, a click without Shift or another tool ends a start that waits. The agent tools ignore Shift.

Keyboard: Space pause, `.` step, R reset, 1–9 tools, `[`/`]` brush size, F fit view, S scent view, H hide controls, V
Video, P the show without end, G Scenes, L Learn, Shift and two clicks a straight line, Escape ends it.
A key is a shortcut unless the focused element uses it: a field takes every key, a button Space and Enter, a slider
the arrows. After a press of the mouse, a pen or a finger the picture has the keys (ADR 0125): a list that is closed
again, a button and a checkbox then give up theirs, but for Enter. A field for a number or a text keeps every key. Tab or
an arrow ends that. A letter without a shortcut then does nothing in the list.

The button Nebula beside Learn opens the view of ADR 0120 over the whole page (`src/nebula/`). Two buttons under its
title choose the kind: Growing net (ADR 0127, the default) or Star web. The address holds kind and seed:
`#nebula=growing,42` or `#nebula=stars,7`. `#nebula` alone opens the kind used last and then names it, and
`#nebula=42` the star web of seed 42. The slime mold rests until the view closes. The view has the glass groups of the
toolbar: Pause (Space), New nebula (N), the speed, the number of agents, the colors (growing net only), Save PNG, Hide
controls and What is this?, which opens the explanation. When pictures come late for some seconds, the picture gets
smaller once or twice, says so, and goes back when there is room again (ADR 0127). The explanation lies at the right
on a large screen and in the lower part on a phone. Drag, wheel, pinch, the arrow keys, `+` and `-` move the camera;
Escape or Back closes the view. `?nebula=tiny` makes it small for the tests.

**Films** (ADR 0123). H or the button Hide controls hides all controls, here and in the Nebula. The class of an element
says what goes: `ui` is a control and goes, `names` are names and results over the picture and go unless the user keeps
them, and everything else is the picture. The pointer hides while it rests. `src/ui/HiddenControls.svelte` brings the
controls back.

The button Video (key V) opens a card in place of the settings (`src/ui/film/VideoCard.svelte`). The canvas and its
layers lie in one box, the stage. While the card is open, the stage is the frame of the film, and the run has the speed
of the film (`Engine.pace`). The layers then lie on a page with a long side of 1,280 pixels, scaled to the frame
(`filmPage()`): a line has the same share of the film in every window. `makeFilm()` in `src/ui/film/film.ts` gives the
canvas the size of the film, runs the same number of steps between all pictures, and hands each picture to the H.264
encoder of the browser; `src/ui/film/mp4.ts` writes the file while it runs. Every layer over the canvas registers itself
in `src/ui/film/layers.ts`: Save PNG and a film draw them from there, and in a film they advance by its time, not by the
clock. `?film=tiny` makes a film of 12 small pictures for the tests.

**Length, speed and music of a film** (ADR 0140). `speeds()` in `src/ui/film/state.svelte.ts` gives the speeds in times of the
scene, each a whole number of steps per picture. `src/ui/film/music.ts` holds the music: `Composer` makes a tune from a number,
and `Playlist` plays the files of the user. Both give the next samples when asked. `makeFilm()` asks for 800 after each picture,
fades them (`loudOf()`) and hands them to the AAC encoder of the browser, and `Mp4Writer.addSound()` puts them into a second
track. `src/ui/film/music.svelte.ts` keeps the choice, which both cards share.

**Films of the Nebula** (ADR 0129). `makeFilm()` takes its pictures from a source (`FilmSource`): `engineSource()` for the
scenes, `nebulaSource()` in `src/nebula/film.ts` for both kinds of nebula. `exportTo()` in `src/ui/film/state.svelte.ts` asks
for the file and runs the export for both cards, and they share the parts `FilmFields`, `FilmProgress` and `FilmSaved`. The
card of the Nebula is `src/nebula/FilmCard.svelte`. `planFilm()` gives the step of every picture and its share of the work:
the clock on the card counts work, not pictures, since the first pictures cost a tenth of the later ones or less, and those
of the way in up to twice as much. While a film is made, the view, its keys and the address of the page rest.

**The show without end** (ADR 0126) is the last part of the card Video, the key P and the address `#show`.
`src/ui/show/show.ts` holds the program and the pure rules: order, clock, camera, switches, address and waiting times.
`src/ui/show/state.svelte.ts` loads the entries, and `src/ui/show/ShowLayer.svelte` lays the name and the black over the
picture. Its attributes `data-entry` and `data-phase` say what shows. While `show.on` is true, the page writes no link of
a scene into the address, takes no keys but those of the show, and hides every error. In a film and in the show the layers
over the picture have a page of a fixed size, which is scaled to the picture (`laid` in `src/App.svelte`). `showFailed()` loads the page again
after a loss. `?show=tiny` gives the tests small grids and short scenes.

**The growing net in the show** (ADR 0130). An entry of the program is a scene or the net. For the net `ShowLayer.svelte`
lays a canvas over the slime mold, which rests, and `src/nebula/stage.ts` draws on it: the net without the view, with a
graphics device of its own. `close()` gives all its memory back. Its code loads in the background when the show starts.
`thisDevice()` and `makeNebula()` in `src/nebula/kinds.ts` choose the size for the view and for the show, and
`nextTurn()` in `src/nebula/late.ts` finds the one of the next turn. `Faults` in `src/ui/show/show.ts` lets the net rest
after two faults in a row. `?show=net` puts a small net between two small scenes.

**Test this computer** (ADR 0124), shown with Full power on. `runBench()` in `src/ui/bench/bench.ts` runs four fixed
scenes and gives a text to copy. A package of steps takes at most about 100 ms. One step or one picture cannot be split:
a scene ends when one takes over 200 ms, and no 4K picture starts that would take over 800 ms. Meanwhile `app.testing`
stops the frame loop and all input, as a film does, and `src/ui/bench/BenchRun.svelte` shows how far it is. Then the
scene from before starts again.
`?bench=tiny` makes a short test for the tests.

A scene whose coast or lakes come from OpenStreetMap has `osmMap` in `src/model/presets.ts`. `creditOf()` in
`src/ui/rails.ts` gives the credit for the picture and for the text for YouTube.

## 5. Look

- The view fits the grid into the canvas, centred. Beside a closed arena the free space shows a
  dark background; around a periodic lattice its copies show at 0.15 of their light, so a tool
  on a copy paints where the copy shows it (ADR 0026). The light is that which the screen shows:
  a highlight of the gel ends at 1 first (ADR 0060). A grid shaped like the screen shows its
  copies as they are when zoomed out.
- Zoomed out, above 1 cell per pixel, a pixel shows the mean of the trail over its square: from the
  trail itself up to 2 cells per pixel, above from a coarser map of the mean over 2, 4, 8 or 16 cells
  per side, filled only when the trail changed (ADR 0009, amendment of 2026-11-12).
- The view draws the map after the step's diffusion in either order (ADR 0027). Sensing first
  the trail and scent are that map. Moving first they hold the map as the agents sense it; once
  per frame after a change, the step's diffusion passes without sources (`VIEW`) write the map
  after the diffusion, trail and scent, into the free pair and, from a second pass on, a third
  one. The render pass, height field, glow, auto levels, the scent view (its glow, line, coarse
  map and strand) and PNG read it; the simulation never does.
- Linear-light compositing: radiance `L = Σ trail_s · gain · color_s`, then tone mapping,
  then sRGB encoding. Overlaps turn white-hot instead of clipping.
- **Auto levels**: black at the 65th, white at the 99th percentile of a GPU histogram, smoothed
  (the GPU version of Fogleman's percentile levels; tuning evidence in ADR 0009). With one agent per cell the agents
  are the plasm, and the black level is at most half of the median trail of the cells that hold an agent: at the edge
  of a band of plasm the trail is half of the trail inside it, so a higher black level would draw plasm black
  (ADR 0062). Where the plasm covers more than 35 % of the grid, the 65th percentile alone tore it. The white level is
  never below the median trail of the cells that hold an agent, or without the rule of the cells that an agent moved
  into in the step, and the strand of the scent view stands on the same floor (ADR 0090). A colony on less than 1 % of
  the grid puts the 99th percentile on the faint trail that the diffusion spreads around it, and the picture drew its
  plasm as a blob. The frames reach the floor at once, not by the smoothing, and they measure in every frame while the
  floor sets the white level; such a measurement between two turns only holds the floor. While the trail under a new
  colony builds up, from a measurement without a floor to the first whose floor does not rise, the frames take each
  measurement as if its floor were the floor grown once more by its last rise: that trail grows by up to 2.6 times
  from frame to frame, and a measurement reaches the frames one frame late (ADR 0094). The fixed gain from the density
  is the gain of the frames until the first measurement, and no limit after it. WebGL2 reads the agents of the block of cells of each sample, so a small colony between its
  samples counts too, and its frames start from the fixed gain as those of WebGPU do.
- The whole net (ADR 0145, `src/engine/net.ts`): while agents share cells, the gel, the glow and paper have no black
  level. An agent leaves a known trail in its cell, its mark: the deposit, less the decay, times the share that the
  diffusion leaves there. A line of a strain begins at one mark and is whole at 6 marks. It then has at least a tenth
  of the height of white (a twentieth in the glow and on paper), and more trail makes it higher. A cell below the mean of
  the 3 × 3 cells around it goes down by twice the difference, so the gap between two lines stays open. Where strains
  meet, each shows by its own share, so the strongest one gives the colour. The height pass works this out once per cell
  for each strain, and the height, the colour and the glow all read it. Agents only, one agent per cell and the picture of
  the tubes keep the levels above.
- White levels per strain (ADR 0113): while Balance strains is above 0 and a scene has more than one strain, each
  measurement also takes a white level of each strain, the trail of that strain alone that 1 % of all cells exceed (a
  histogram of each strain, `histogram.wgsl` `strains`; on WebGL2 a second read of the samples). They move as the
  summed level does. Each strain is scaled up to the highest of them, by the power `balance` of the ratio, at most 50
  times, before the black level goes off, in the colour, the height of the gel and the bloom. So a weak strain below
  the black level shows. The black level and the summed white level stay as they were.
- Bloom: thresholded, normalised mip chain on a half-resolution `rgba16float` target.
- Gel relief style: the trail as a wet gel on dark agar. A thick tube is higher than a thin one, has the full colour
  of its strain and hides the ground. Thin gel is pale and clear, a little with the mild gel color and much with the
  strong one, a setting of the look (ADR 0009, amendments of 2026-11-14). A tube has its full colour from a thickness
  of 0.5 on, and the thinnest gel holds 0.2 of white with the mild color and 0.6 with the strong one (ADR 0107).
- Paper style: dark trails on white, like the figures in Jones 2010.
- Agents style: the agents of the cell under each pixel. With one agent per cell each agent is a long exposure: a fine
  line over its last places, up to 16, that fades with age, and a dot at its present place, in the color of its strain
  (ADR 0117, `src/engine/exposure-trace.ts`). Above 393,216 slots or 4,194,304 cells, or without memory for it, the
  style draws the share of the cells near a pixel that hold an agent, by a tent filter 1.5 to 4.5 cells wide on each
  side, at a fixed level per agent (ADR 0114).
- More of the gel (ADR 0113, off by default): Gel depth scales its height. Clear thin gel lets it hide the ground by its
  thickness, all of it from a thickness of 1.2 on, without white in thin gel and with an edge a little higher.
- Fine traces (ADR 0116, off by default), in the gel and the glow: a thin line of trail that stands out from the ground
  on both sides, and goes on along both ends, is drawn up to 9 times as high or as bright. Dots and tubes stay. The
  height pass finds the lines, one factor per cell; in the glow the height field holds that factor. With the whole net
  (ADR 0145) it lifts each cell that lies above the mean of the cells around it, by up to the difference once more.
- Light and shade (ADR 0116, off by default), in the gel: the light also takes the slope over 6 and 13 cells, the gel is
  darker where the gel around it is higher, and a tube throws a soft shadow of up to 21 cells away from the light.
- Food and walls (ADR 0009): outlines rebuilt from distances with a smooth spline, one pixel of
  anti-aliasing at any zoom, every cell centre on the side of the outline that `env` holds. Food
  is an oat flake below the trail (grain, a lit rim), which also shows through the gel style's
  trail; walls are bevelled ridges lit like the gel, with a soft drop shadow, and the trail goes
  on up to them. In collision mode, agents sitting on food are drawn as trail at a fixed level
  (a blocked agent deposits nothing, Jones 2010, p. 133), and the agents style also shows the agents that
  stayed put. Without anything painted the render pass runs without this code.
- Electrodes (ADR 0047, ADR 0058): a pole is a stud that lies over everything else, the cathode blue and the anode
  red in every style. Its outline is rebuilt from the distances in `poles` with the spline of food and walls, with
  one pixel of anti-aliasing at any zoom, and every cell centre lies on the side of the outline that `env` holds. A
  dome rises over the outer 1.5 cells to a flat top. It is lit like the walls, with a highlight, a dark line along the
  outline (1.5 pixels wide, at least 0.35 and at most 0.75 cells) and a shadow of 2 cells on the side away from the
  light, as dark as the shadow of a wall. A pole covers all of what lies below it. Where two poles meet, each covers
  its share of a pixel. A frame without a pole reads no byte of `poles` and draws the pixels of before. A CPU copy is
  `studAt()` and `electrodesOver()` in `src/engine/electrode-reference.ts`.
- Scent view (ADR 0009, amendment and revision of 2026-11-11): a switch of the look draws the food scent as a green
  glow and the repellent (light; in the Jones model a repellent source, ADR 0044) as a pink glow over the picture, below the oat flake and the
  walls. The glow rises with log10 of the scent from 0 at 0.01 to its top at 10,000, on a fixed scale, so scenes and
  models compare. One thin line marks where the food steers an agent across its left and right sensors as hard as a
  strand of trail holds it (the strand: the 99th percentile of the trail that the auto levels measure). A legend shows
  the scale, what the line means and what the scene holds. Zoomed out the view reads a coarser map of the scent, filled again only when the scent changed. It changes
  nothing in the simulation, goes into the link like the style, stays on when a scene loads, and without it the
  render pass draws the pixels of before at the same cost.
- Picture of the tubes (ADR 0034): while the flow in the tubes is on, the view draws every tube as wide and as bright
  as its flow memory says, with a switch below the flow strength that is on at the start. Two passes run once for each
  drawn state (`shaders/tubes.wgsl`, `gl/glsl/tubes.frag`; the rule and its numbers in `src/engine/tubes.ts`, a CPU
  copy in `tubes-reference.ts`). The first writes, per cell and strain, the fourth root of the strength across the
  tube: on a cell with a tube the sum of tube body times flow memory over the 3 × 3 cells around the cell, over 3, at
  most 1, and 0 on a cell without a tube and on a cell of a wall. A wall cell adds nothing to the sum, and neither
  does a cell at a corner with a wall cell on both sides of that corner. The second draws every cell with a tube as a disc of 3.5 cells times that
  factor, with an edge 1 cell wide, so a tube is at most 3 cells wider on each side than its band of cells. A cell of
  the picture takes the largest weight (factor times cover) of the discs that reach it, times the mean of the trails
  of their cells by weight, and at least a quarter of its own trail. A disc reaches another cell only if neither is a
  cell of a wall and no cell of a wall lies on the line between the two cells (`shape` says which cells are walls),
  so no tube is drawn across a wall. The render pass, the height field, the
  glow, the auto levels, the coarse map of the trail and PNG read the picture in place of the trail; the strand of
  the scent view stays a level of the trail of the model; the agents style has no picture of the tubes. A third pass
  writes the stream of the plasm per cell: the direction of the flux of the lane with the largest flux, times its
  speed, which is the flux over the root of the conductivity of the cell, over 2 and at most 1. The flux runs over the
  edges of the flow: with the flow over 8 neighbours also over the diagonal ones, with their weights, and only where
  both cells beside a diagonal edge are open (model.md, section 8.1; ADR 0086). The render pass
  draws round grains (ADR 0135) that go back and forth along the stream, 12 cells to each side in 60 steps where the speed is 1, and
  go on by 0.31 cells per step (ADR 0034, amendments of 2026-11-14). The switch changes only the tubes (ADR 0095): the
  third pass runs once for each drawn state while the flow is on and the style draws the trail, with the switch on or
  off (`grainsShown()` in `tubes.ts`), and without the picture the grains lie on the trail of the view. Then only the
  third pass is built and run, and the GPU holds only its texture. The fit of the grid to the memory of the GPU counts
  the three textures while the flow is on, with the switch on or off, so the switch never changes the grid. The
  simulation never reads the picture or the stream. With the picture the render pass also draws the veins (ADR 0099): it reads the factors of the
  first pass, takes the square root of the strength across the tube as a quadratic B-spline over the 3 × 3 cells
  around a pixel, and from 0.2 to 0.7 moves the colour c of the strain up to 0.8 of the way to 0.8 · c², a deeper
  shade; in the gel style a vein is also a low lit ridge. It needs no texture of its own.
- Film of the slime (ADR 0055, decision 8; ADR 0057): while the model has slime, the view draws the slime as a wet film
  on the ground, with a switch below the Slime life time that is on at the start. The flake of food, the trail, the
  tubes, the light, the walls and the electrodes lie on the film. The slime of a cell is as thick as
  amount / 4,095 · (1 − age / life time): the amount of slime of the cell, and the age of its stamp (model.md, section
  6.9). The amount is high where a tube stayed and low where the colony only passed, so the film keeps the shape of
  the tube that made it. The organism leaves the coat of slime of a tube behind in the same way, as its slime track
  (`docs/knowledge-base/slime-mazes-and-the-front.md`, "Slime").
  - **The map of the film** (`slimeFilm` in `render.wgsl`, `slime-film.frag`): a pass writes one texel per cell, the
    mean of the thickness of the open cells among the 3 × 3 around the cell, with the weights 1, 2, 1 along each axis.
    A cell is open when it lies inside the arena and holds no wall that the picture draws. So a wall and a cell
    outside the arena take the film of the open cells beside them: the film goes on up to a wall and to the rim of
    the dish, and it has no tooth for each cell along a slanted wall. A cell with no open cell among its 3 × 3 takes
    the mean over the 5 × 5 in the same way, with the weights 1, 2, 3, 2, 1, because the smooth outline of a wall
    runs through the cells of the wall. The pass runs once for each state of the slime
    that a frame draws: after a step or a stroke, and when the life time, the arena or the walls are others.
  - **The coarse map** (`slimeDown`, `slime-down.frag`): above 2 cells per pixel a second pass writes the mean of
    that map over 2, 4, 8 or 16 cells per side, the levels of the trail's coarse map.
  - **The surface** (`filmAt` and `slimed`): the render pass reads the 3 × 3 texels of the map of its level around a
    pixel as a quadratic B-spline, the spline of food and walls. That gives the thickness and its gradient with no
    crease, so the film has smooth edges at any zoom. The texels are fixed in the grid, so the film does not shimmer
    when the view moves.
  - **The look** (`SLIME_LOOK`, `SLIME_RELIEF` and `SLIME_BEAD` in `src/engine/render.ts`). The body: thin slime is
    clear and thick slime is milky, the share thickness^1.6 of the full body. On the dark grounds the body adds a
    pale colour to the ground: `#c4d7ce` with a share of 0.075 in the glow and agents styles, `#d7e1c8` with 0.1 in
    the gel style. On paper the film is a wet stain: it mixes `#8f8a78` into the paper with a share of 0.22, and its
    edge has a tide line. The light: the lamp of the walls and of the gel puts a small bright highlight and a wide
    weak light on the surface, which is the film with a relief of 2.5 cells for the full thickness.
  - **Two static patterns**, fixed in the grid. Waves: the thickness varies by 16 % in soft noise with a step of 12
    cells and a quarter of a noise of twice the frequency. Beads: small round drops on thick slime, 0.7 to 2.2 cells
    in radius, about one for 200 cells, which only catch the light. The lattice of each pattern has a whole number
    of steps along each side of the grid, counted in whole numbers so that both backends count the same, and the
    patterns repeat with a periodic grid. Detail that is smaller than a
    pixel fades out from 1 cell per pixel on and is gone at 1.5.

  The plasm lies on the film (ADR 0060; `plasmCover`): the film does not show through a tube, in any style. The
  plasm hides its ground from the light 0.02 on, and all of it from 0.14 on, the levels at which the gel begins. The
  light of the plasm is its summed trail above the black level times the exposure. So a dim tube hides the film too,
  and the film comes back only where the light of a tube fades out at its edge.

  The film has one colour for all strains. The scent view lies over the picture and hides nothing of it, so it shows
  the film too (ADR 0060, decision 11). The switch changes nothing in the
  simulation, goes into the link like the style and stays as it is when a scene loads. Without the film the render
  pass draws the pixels of before at the same cost: the code of the film is compiled in only for a frame that draws
  it. A CPU copy of the rules is in `src/engine/slime-reference.ts`.

- Fan of the growth front (ADR 0060): while the model has slime and growth is on, the view draws young ground as the growth front of
  a plasmodium, with the switch Show growth front below Show slime, on at the start. The front is the plasm that comes
  onto ground without slime; the front stamp of a cell holds the step of that (model.md, section 6.9). The organism
  has a sheet at its front, then fine veins in a sheet that gets thinner, then one main vein
  (`docs/knowledge-base/slime-mazes-and-the-front.md`, "The front"). The model grows arms of full plasm, so the
  picture adds a skirt around the young arms, a thin clear veil of slime; the tube of the model is drawn as before.
  - **The map of the front** (`frontMap` in `render.wgsl`, `front-map.frag`): one texel for 4 × 4 cells, filled once
    for each state. For each strain it holds the share of the texel that is young ground. A cell is young ground
    while it has slime and a front stamp, and it counts (1 − e^(−a / 8)) · e^(−a / 150) for the age a of its stamp in
    steps: it comes into the skirt over about 20 steps and leaves it with 150. So one cell changes the skirt by a
    small amount in a step, and the skirt does not jump. Slime without a front stamp is old ground.
  - **The young ground around a pixel** (`skirtAt`): the render pass takes the mean of the texels of the map within
    2 texels of the pixel, each with the weight (1 − r² / R²)³ for its distance r. The weight depends on the distance
    alone and ends without a step, so the young ground around a texel is a round, smooth hill at any zoom, and the
    skirt shows no texel. The skirt begins where that mean is 0.04 and is whole from 0.3 on. It depends on the
    stamps alone, not on the levels of the picture.
  - **The veil** (`skirtOn`): the skirt adds a little light in the colour of the slime and of its strain, with the
    waves of the film in its surface, a soft light and a small highlight. It only adds light, and on paper it is a
    faint stain, so it has no dark rim. It lies on the film and below the plasm: the plasm hides it as it hides the
    film, and the head of a tube is no thicker with it.
  - **Walls** (`skirtOpen`): the skirt reaches up to 8 cells from young ground, more than a wall is thick. So the
    pass walks from the pixel toward that ground, up its slope, cell by cell, and the skirt shows nothing where a
    wall lies on the way.
  - The skirt adds nothing to the trail and nothing to the gel. The agents style draws no skirt, and the scent view
    lies over it as over the film. The code of the skirt is compiled in only for a frame that draws it, in pipelines
    of its own that also hold the film: a frame without the skirt runs the shader without it. The switch changes
    nothing in the simulation, goes into the link like the style and stays as it is when a scene loads. The numbers
    are the constants `SKIRT_…` of `render.wgsl`, `render.frag` and `view.glsl`: choices made on pictures.
  - The picture draws no veins. The first build drew a net of veins from a pattern; the owner took it out on
    2026-11-18, because veins must come from the crown at the head of a tube, which the model does not grow yet
    (ADR 0060, decision 14; stage 4 in `TODO.md`).
- The gel reads its height as a quadratic B-spline of the cells while the view shows a cell on a pixel or more
  (`heightSmooth`, ADR 0060): four bilinear lookups in place of one. The line at which the gel ends has no tooth at
  the edge of a cell.
- Each strain has a colour of its own, a setting of its card; a new strain takes the next of the four colours of
  `PALETTE` (`src/model/params.ts`). Each style has a fixed background (`BACKGROUND` in `src/engine/render.ts`).
- Dither before 8-bit output against banding. An HDR canvas is not built (`TODO.md`).

## 6. Testing (the development loop)

| Layer               | Tool                                                                                                                | Runs where       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Types, lint, format | `tsc`, ESLint, Prettier, `svelte-check`                                                                             | pre-commit, CI   |
| Unit                | Vitest (Node): params, URL parsing (fuzz), presets, colors, RNG, CPU reference model, engine                        | pre-commit, CI   |
| GPU                 | Vitest browser mode, Chromium + `--enable-unsafe-webgpu` (Metal locally, SwiftShader in CI)                         | CI, local        |
| E2E                 | Playwright: boot, no console errors, non-blank canvas, tools, presets, URL round trip, axe a11y                     | CI, local        |
| Visual              | Playwright screenshots at fixed seed/steps, reviewed by eye; pattern metrics as asserts                             | local loop       |
| Performance         | the time of a step per scene, `research/flow/engine/bench.gpu.test.ts`; paired runs of production builds (ADR 0028) | local (real GPU) |

GPU tests compare against a small CPU reference model and check invariants:

- mass balance: `Σ trail' = (1 − decay) · Σ trail + deposit · Σ counts` with periodic
  boundary, moving first, and `Σ trail' = (1 − decay) · (Σ trail + deposit · Σ counts)` sensing
  first (ADR 0027);
- agent conservation; at most one agent per cell in collision mode;
- determinism: two runs with the same seed give identical buffers;
- behaviour: networks form (coefficient of variation rises), pattern wavelength grows with
  SO (Fig. 10).

## 7. Delivery

- GitHub Actions: lint, unit, GPU and e2e tests on every PR; build and deploy to GitHub
  Pages from `main`.
- Renovate PRs run the same checks and auto-merge when green.
- pre-commit hooks for fast checks; the full suite runs in CI.
- Security: strict CSP, no third-party code at runtime, validated URL state, pinned and
  hardened workflows. Details in the ADRs.
