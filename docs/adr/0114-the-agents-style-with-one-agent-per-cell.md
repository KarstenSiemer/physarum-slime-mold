# 0114: The agents style with one agent per cell

- Status: accepted. The owner asked on 2026-12-22 why the style Agents looks so much worse with one agent per cell. An
  agent chose the fix under the owner's delegation of 2026-11-12.
- Date: 2026-12-22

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

## Consequences

- The scenes with one agent per cell show their networks in the colours of their strains in the style Agents. Their
  simulation does not change.
- Zoomed in far, an agent is a soft spot, not a square.
- The style Agents without the rule (the scenes of shared cells) keeps its pictures.
