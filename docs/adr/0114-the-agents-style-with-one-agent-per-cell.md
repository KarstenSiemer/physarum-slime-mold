# 0114: The agents style with one agent per cell

- Status: accepted. The owner asked on 2026-12-22 why the style Agents looks so much worse with one agent per cell. An
  agent chose the fix under the owner's delegation of 2026-11-12.
- Date: 2026-12-22
- Extends [ADR 0009](0009-rendering-pipeline.md), amendment of 2026-11-10, item 7 (the agents style in collision mode):
  with one agent per cell the style no longer draws the agents of the cell under a pixel alone.

## Context

The style Agents draws the agents of the cell under each pixel (`agentsAt()` in `render.wgsl` and `render.frag`). Its
exposure was `0.4 / density`, the same for both rules of the cells.

- Without the rule of one agent per cell a cell holds many agents, and their count reads like a trail.
- With the rule a cell holds 0 or 1 agent. One cell per pixel then drew a field of equal dots, and square blocks when
  zoomed in. At the 15 % of cells of Jones' scenes the exposure was 2.7 per agent, so every agent drew at full white, and
  the colours of the strains were lost (Three networks, Tokyo).

## Options

1. Keep the picture. It shows each agent, but it is noise at every zoom.
2. Draw the share of the cells near a pixel that hold an agent, with a fixed exposure per agent. The picture is smooth
   and keeps the colours. A single agent is no longer a sharp square when zoomed in.
3. Draw the mean of the agents over time (ADR 0113). It needs memory and lags behind the agents.

## Decision

Option 2. With one agent per cell, `agentsAt()` takes a tent filter over the cells near p: 1.5 cells on each side, as
wide as a pixel when that is wider, up to 4.5 cells. The exposure is `AGENT_CELL` = 3 per agent (`agentExposure()` in
`render.ts`), on both backends. The style without the rule stays as it was.

The value 3 was chosen by eye on Network, Three networks, Shrinking and Tokyo at step 1,500: a strand of agents shows at
the full colour of its strain, and a gap between strands stays dark. The sheet is in the pull request.

### Shrinking (review of 2026-12-22)

The reviewer saw Shrinking at step 1,500 as an almost even field of pale yellow. That is the state of the scene at that
step: its agents still lie as a dense sheet, and the network forms later. The share of the cells near a cell that hold
an agent (the tent of 1.5 cells), over the cells of the colony (where at least 15 % of the 17 × 17 cells around hold an
agent), seed 1:

| Scene, step           | cells of the colony with an agent | colony with a share below 0.2 (gaps) | colony with a share above 0.7 |
| --------------------- | --------------------------------: | -----------------------------------: | ----------------------------: |
| Network, 500          |                              31 % |                                 50 % |                          18 % |
| Network, 1,500        |                              35 % |                                 49 % |                          25 % |
| Three networks, 1,500 |                              26 % |                                 55 % |                          11 % |
| Tokyo, 1,500          |                              28 % |                                 52 % |                          12 % |
| Shrinking, 500        |                              71 % |                                  7 % |                          63 % |
| Shrinking, 1,500      |                              72 % |                                  8 % |                          65 % |

Shrinking has few gaps at that step, and those few stay dark: at 1:1 they show as dark threads in the sheet. A lower
level per agent would draw the sheet darker but the strands of the other scenes faint. The level stays.

### The time of a frame

The style reads the cells within the tent for each pixel: 3 × 3 cells zoomed in, up to 10 × 10 zoomed far out. The time
of a frame of the style Agents on the Apple GPU of this machine (Metal 3), with nothing else on the GPU, `main` before
and this build after. "Draw" draws the same step again; "step and draw" runs one step and the frame. The median of 5
rounds of 60 frames, in milliseconds:

| Scene, grid, window                     | backend | before, draw / step and draw | after, draw / step and draw |
| --------------------------------------- | ------- | ---------------------------- | --------------------------- |
| Network, 200², 1,200² (3 × 3 cells)     | WebGPU  | 0.68 / 0.78                  | 1.41 / 1.49                 |
| Network, 200², 1,200²                   | WebGL2  | 3.77 / 3.95                  | 4.72 / 5.10                 |
| Shrinking, 300², 1,200² (3 × 3 cells)   | WebGPU  | 0.72 / 0.86                  | 1.18 / 1.28                 |
| Shrinking, 300², 1,200²                 | WebGL2  | 3.75 / 4.05                  | 3.68 / 3.91                 |
| Shrinking, 2,048², 1,200² (5 × 5 cells) | WebGPU  | 1.81 / 10.62                 | 2.67 / 11.43                |
| Shrinking, 2,048², 1,200²               | WebGL2  | 4.03 / 26.59                 | 5.44 / 28.53                |
| Network, 200², 2,400² (3 × 3 cells)     | WebGPU  | 1.78 / 1.95                  | 4.94 / 5.06                 |
| Network, 200², 2,400²                   | WebGL2  | 3.84 / 4.16                  | 11.03 / 12.16               |

In a window of 1,200 × 1,200 pixels the style costs 0.5 to 0.9 ms more a frame on WebGPU and up to 1.4 ms more on
WebGL2. The radius is not capped lower: zoomed out the arena covers fewer pixels, so the larger tent costs less there
(Shrinking on 2,048² cells, 1.7 cells per pixel, 5 × 5 cells). The cost grows with the pixels of the window: in 2,400
× 2,400 pixels, about a 4K screen, zoomed in, it is 3.2 ms on WebGPU and 7.2 ms on WebGL2. A cap of the radius does
not help there, because the tent is at its least, 3 × 3 cells. A pass that filters the agents once per cell would; it
needs 8 B per cell more. That is open for the owner (`TODO.md`).

## Consequences

- The scenes with one agent per cell show their networks in the colours of their strains in the style Agents. Their
  simulation does not change.
- Zoomed in far, an agent is a soft spot, not a square.
- The style Agents without the rule (the scenes of shared cells) keeps its pictures.
