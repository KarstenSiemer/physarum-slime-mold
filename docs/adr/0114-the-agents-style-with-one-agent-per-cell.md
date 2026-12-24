# 0114: The agents style with one agent per cell

- Status: accepted. The owner asked on 2026-12-22 why the style Agents looks so much worse with one agent per cell. An
  agent chose the fix under the owner's delegation of 2026-11-12.
- Date: 2026-12-22
- The scripts are in [research/look](../../research/look/README.md). The logs are in the research archive,
  `logs/engine/looks-0113/` ([research/flow/README.md](../../research/flow/README.md), The logs).
- Extends [ADR 0009](0009-rendering-pipeline.md), amendment of 2026-11-10, item 7 (the agents style in collision mode):
  with one agent per cell the style no longer draws the agents of the cell under a pixel alone.
- Extended by [ADR 0117](0117-the-agents-style-as-a-long-exposure.md) (2026-12-24): each agent is a fine line of its last
  places with a dot. The picture of this record stays for very many agents and without memory.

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
3. Draw the mean of the agents over time. It needs memory and lags behind the agents: ADR 0113 dropped a setting for
   that reason.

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
agent), seed 1 (`gaps.jsonl`):

| Scene, step           | cells of the colony with an agent | colony with a share below 0.2 (gaps) | colony with a share above 0.7 |
| --------------------- | --------------------------------: | -----------------------------------: | ----------------------------: |
| Network, 500          |                              31 % |                                 50 % |                          18 % |
| Network, 1,500        |                              35 % |                                 49 % |                          25 % |
| Three networks, 1,500 |                              27 % |                                 53 % |                          11 % |
| Tokyo, 1,500          |                              28 % |                                 51 % |                          12 % |
| Shrinking, 500        |                              71 % |                                  7 % |                          63 % |
| Shrinking, 1,500      |                              72 % |                                  8 % |                          66 % |

Shrinking has few gaps at that step, and those few stay dark: at 1:1 they show as dark threads in the sheet. A lower
level per agent would draw the sheet darker but the strands of the other scenes faint. The level stays.

### The time of a frame

The style reads the cells within the tent for each pixel: 3 × 3 cells zoomed in, up to 10 × 10 zoomed far out. The time
of a frame of the style Agents, with one cell per pixel as before and with the tent, on the Apple GPU of this machine
(Metal 3). "Draw" draws the same step again; "step and draw" runs one step and the frame. The median of 7 rounds of 60
frames, in milliseconds, the cases in turns on one state (`time-agents.jsonl`). The times are not clean: 4 CPU
processes of another experiment ran beside them. That falls on all cases alike, so the differences hold better than the
times.

| Scene, grid, window                     | backend | before, draw / step and draw | after, draw / step and draw |
| --------------------------------------- | ------- | ---------------------------- | --------------------------- |
| Network, 200², 1,200² (3 × 3 cells)     | WebGPU  | 0.63 / 0.73                  | 1.44 / 1.54                 |
| Network, 200², 1,200² (3 × 3 cells)     | WebGL2  | 3.74 / 3.96                  | 4.80 / 5.08                 |
| Shrinking, 300², 1,200² (3 × 3 cells)   | WebGPU  | 0.67 / 0.82                  | 1.20 / 1.34                 |
| Shrinking, 300², 1,200² (3 × 3 cells)   | WebGL2  | 3.82 / 4.12                  | 4.07 / 4.45                 |
| Shrinking, 2,048², 1,200² (5 × 5 cells) | WebGPU  | 1.71 / 9.61                  | 2.47 / 10.37                |
| Shrinking, 2,048², 1,200² (5 × 5 cells) | WebGL2  | 3.92 / 25.57                 | 5.24 / 26.60                |
| Network, 200², 2,400² (3 × 3 cells)     | WebGPU  | 1.59 / 1.69                  | 4.12 / 4.19                 |
| Network, 200², 2,400² (3 × 3 cells)     | WebGL2  | 3.76 / 3.88                  | 10.02 / 10.37               |

In a window of 1,200 × 1,200 pixels the style costs 0.5 to 0.8 ms more a frame on WebGPU, for the draw and for a step
and the draw alike. On WebGL2 it costs 0.3 to 1.3 ms more for the draw and 0.3 to 1.1 ms more for a step and the draw.
The radius is not capped lower: zoomed out the arena covers fewer pixels, so the larger tent costs no more there
(Shrinking on 2,048² cells, 1.7 cells per pixel, 5 × 5 cells). The cost grows with the pixels of the window. In 2,400 ×
2,400 pixels, about a 4K screen, zoomed in, it is 2.5 ms on WebGPU and 6.3 ms on WebGL2 for the draw, and 2.5 and 6.5
ms for a step and the draw. A cap of the radius does not help there, because the tent is at its least, 3 × 3 cells. A
pass that filters the agents once per cell would; it needs 8 B per cell more. That is open for the owner (`TODO.md`).

## Consequences

- The scenes with one agent per cell show their networks in the colours of their strains in the style Agents. Their
  simulation does not change.
- Zoomed in far, an agent is a soft spot, not a square.
- The style Agents without the rule (the scenes of shared cells) keeps its pictures.
