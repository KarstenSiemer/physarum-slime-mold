# 0112: The scene Siege

- Status: accepted. The owner made the scene in the app from Closed rim and asked for it as a scene on 2026-12-22. An
  agent chose the grid, the number of agents, the Deposit, the Exposure and the texts under the owner's delegation of
  2026-11-12.
- Date: 2026-12-22
- Extends [ADR 0110](0110-the-scene-closed-rim.md): a second scene with the rules of shared cells, made from Closed rim.
- Extended by [ADR 0113](0113-looks-that-keep-the-detail-of-shared-cells.md): Balance strains 1 and Clear thin gel 1, for
  the gel and the glow.
- Extended by [ADR 0124](0124-full-power-the-wide-weave-and-a-test-of-the-computer.md) (2026-12-24): a notice
  when the app runs fewer agents than a scene asks for.
- The logs are in the research archive, `logs/engine/siege-0112/` ([research/flow/README.md](../../research/flow/README.md),
  The logs).

## Context

The owner sent a link of the app. It is the scene Closed rim with four strains in a dish, drawn in the style Agents
only. Each strain flees the trail of the other three (weight −2) and follows its own (+2). Red looks far (Sensor
distance 53.5, Sensor angle 35.5°) and keeps its trail (Decay 0.0907). Yellow, white and green look near (Sensor
distance 5.5, Sensor angle 72.5°) and lose 90 % of their trail in each step. Red builds thick tubes that cut the fine
lines of the other three into islands.

The link cannot be the scene as it is:

- **It asks for more agents than the engine runs.** It asks for 8 agents per cell on 2,048 × 2,048 cells, 33.5 million.
  WebGPU ran 2^24 = 16.8 million, without a notice. WebGL2 runs 4,194,304 at most, so there the run is another one.
- **Its grid has the shape of the screen.** The link has no lattice. On a square window it gets 2,048 × 2,048 cells; on
  a wide one the grid is as wide as the screen and the dish, which fits the short side, is smaller.
- **It is slow.** 16.8 million agents take 15.1 ms a step on WebGPU (M3 Pro), and WebGL2 cannot run them.

## Decision

1. **The scene** `siege` stands under Agents share cells, after Closed rim. Its texts say that it is a look, not a claim
   about the slime mold.
2. **The values of the link**: the extended model without One agent per cell, move first, Center spot, a dish, no
   slime, 960 steps per second, the style Agents only, the colours of the link. For every strain: Rotation angle 62°,
   Random turn 0.06, Step size 0.45, Extra step 4.7, Extra sensor distance 30, Thick trail 30, Look ahead 5, Uneven
   steps 0.7, Crowd limit 64. Red, and the other three, as in the Context.
3. **Agents per cell 1 on a lattice of 2,048 × 2,048 cells**: 4,194,304 agents, the most that WebGL2 runs. The
   lattice keeps the grid of the owner's run on every screen that has the memory (below).
4. **Deposit 10 in place of 5.** The owner's run had 4 agents per cell, and with the Crowd limit a crowd of 4 lays the
   deposit of √4 = 2. One agent with Deposit 10 lays the same. The trail of the whole map at step 1,000 is 4.8
   million against 5.1 million in the owner's run (seed 1).
5. **Exposure −1.** The style Agents only draws 0.4 / (agents per cell) for each agent (`frame()` in `webgpu.ts`,
   `encode()` in `gl/backend.ts`): 0.05 for each of about 4 agents in the owner's run, 0.4 for each single agent here, so a cell is
   twice as bright. Exposure −1 halves it. The mean of the lit pixels, owner's run against Siege at Exposure 0 and −1:
   136, 163 and 140 at step 1,000; 121, 148 and 125 at step 2,000 (seed 1, `research/front/siege.py tone`). At
   Exposure 0, 3 % of the lit pixels were white at step 1,000. By eye, Exposure −1 has the tone of the owner's
   pictures; at 0 the green and white lines blow out.

## How the grid was chosen

Eight candidates ran with seeds 1 and 2 to step 4,000 on WebGPU, in a window of 1,200 × 1,200 pixels. c4 is the
owner's run: 2,048 × 2,048 cells with 16.8 million agents (its numbers equal those of the owner's link, seed 1, to the
last digit). c1 to c3 keep the lengths of the link on 1,024 × 1,024 or 1,448 × 1,448 cells, with 4.2 to 16.8 million
agents, so the lengths are larger against the dish. c5 to c7 shrink the lengths with the grid, by 0.5 or 0.707, with
4.2 million agents; c6 and c7 also have Deposit 7 (`list-2.sh` in the logs). c8 is the decision. Only c8 fits the 4,194,304 agents of WebGL2, keeps the
lengths of the owner and keeps his grid.

The measure (`research/front/siege.py holes`, 300 × 300 pixels of each picture): the share of the dish that is red,
the share lit by the other three, and the holes of the red net, regions of the dish that red encloses. Seeds 1, 2:

| Step  | c4 red     | c4 holes | c8 red     | c8 holes |
| ----- | ---------- | -------- | ---------- | -------- |
| 1,000 | 0.13, 0.11 | 1, 2     | 0.09, 0.09 | 0, 1     |
| 2,000 | 0.11, 0.13 | 6, 6     | 0.10, 0.08 | 4, 1     |
| 4,000 | 0.13, 0.13 | 7, 7     | 0.08, 0.10 | 5, 2     |

The time of a step at step 1,000, 300 steps, on an M3 Pro: c8 7.05 ms on WebGPU (6.52 ms in a second run) and 20.8 ms on
WebGL2; c4 15.1 ms on WebGPU. On both backends c8 gives the same trail map to every digit of its sum, its largest value
and its share of cells with trail: seeds 1 and 2 at steps 500 and 1,500. The digest test gives one digest for both
backends at step 1,000.

## Consequences

- **The price.** The red tubes are grainier, a cloud of single agents in place of a smooth band, and red closes fewer
  loops: 4 and 1 holes at step 2,000 against 6 and 6 in the owner's run. Red covers 8 to 10 % of the dish in place of 11
  to 13 %.
- **The red sensors reach 64 cells at most.** The sensors lie at most 64 cells away (`thickAdds()`), so red's Extra
  sensor distance of 30 acts as 10.5 on top of its 53.5. The owner's run had the same limit. The scene keeps the 30 of
  the link.
- **Memory.** The lattice and the agents need 596 MiB on WebGPU, 684 MiB on WebGL2 and 764 MiB on WebGL2 without
  float blending. Only a browser with a memory hint of 8 GB (Chromium on a computer with 8 GB or more) holds them.
  Firefox and Safari give no hint, so they get the budget of 512 MiB (`sizing.ts`) and never hold the lattice. Without
  a hint, or with 4 GB or less, the scene runs on the largest grid shaped like the screen that fits, with 1 agent per
  cell. The dish is then smaller on every screen, a square one too: a window of 1,000 × 1,000 pixels gets 1,536 cells
  with 4 GB on WebGPU (`src/engine/engine-env.test.ts`, the memory fit of the scene Siege). So the gain "runs on WebGL2
  too" keeps the owner's grid only in Chromium with 8 GB and without WebGPU.
- No rule changes, and every other scene keeps its settings and so its bytes.

## Open

- The owner's word on the trade: c8 on both backends, or c4 with smooth red tubes on WebGPU only. Both keep the
  owner's grid only in Chromium with a memory hint of 8 GB (Consequences, Memory).
- How Siege looks on a grid shaped like a wide screen, where the dish is smaller. Not run.
- Not measured: a weak device, and runs past step 8,000.
