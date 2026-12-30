# 0142: WebGL2 moves its agents, and thin gel costs no light

- Status: accepted. An agent decided it under the owner's delegation of 2026-11-12. On 2026-12-30 the owner put
  performance before the pace of the model.
- Date: 2026-12-30
- Extends [ADR 0028](0028-performance.md) (option 2 of its amendment on the WebGL2 step),
  [ADR 0005](0005-simulation-data-layout.md) (the sort of the agents) and [ADR 0009](0009-rendering-pipeline.md) (the gel).

## Context

- A step of Living dish took 17 to 22 ms on WebGL2 and 11 to 12 ms on WebGPU. The pressure of the flow costs the same on
  both. The agent pass and the deposit cost 10.3 ms on WebGL2 and 2.35 ms on WebGPU (step 6,000).
- The cause is scattered memory. WebGPU sorts the agents themselves every 32 steps. WebGL2 sorted only the order of its
  points, so agents side by side in the texture read the maps far apart. The way back over 8 directions is not the cause.
- The picture of the gel read 9 heights and worked out the light for every pixel, also for open ground.

## Options

1. Leave both.
2. Move the agents on WebGL2 with their ids in two textures of their own, 8 B more per agent. On a device with a memory
   hint of 1, 2 or 4 GB the fit then lowers the grid of Wide weave, Closed rim, Dunes or Dot grid.
3. **Move the agents that share cells, with their ids in the texture of the order.** Nobody needs the order once the agents
   have moved. No memory.
4. Move the agents with one agent per cell too. The claims, growth, the paid births and the traces take the slot as the id,
   and there the agents cost only about 2 of the 32 ms of a step of Three networks.
5. **Draw the ground at once where the gel is too thin to show.**

## Decision

1. While agents share cells, the sort moves the agents and their ids (`order.frag` PASS 3), and point k draws the agent at
   place k. The agents lie in blocks of 32 × 32 texels, so neighbours in the order are neighbours in the texture. With one
   agent per cell the agents stay, as before.
2. The order texture holds the ids. While the sort writes both order textures, the free agent texture keeps them. So an
   agent still takes 54 B, and no scene gets a smaller grid.
3. `gel` returns the ground where the height is at or below the lower edge of its cover: the cover is exactly 0 there.

No result changes. Every random draw takes the id, and every point pass sums whole numbers or takes a maximum. The digests
of all scenes stay.

## Consequences

The build of the app on WebGL2, `main` (597c23ce) against this change in turns, M3 Pro, one seed, the median of 1,050 steps
without the picture. Six of eight rounds; in the other two `main` ran at half its speed, so they are left out.

| Scene, steps                | Before  | After   | Ratio |
| --------------------------- | ------- | ------- | ----- |
| Living dish, 6,000 to 7,050 | 16.8 ms | 13.2 ms | 0.79  |
| Closed rim, 3,000 to 4,050  | 16.7 ms | 7.4 ms  | 0.44  |

The prototype, with the ids in two textures of their own and on a commit whose joined rules differ (59d0f1a), 4 or 5 rounds in
turns, the frame at 2560 × 1600. Its Living dish was slower before and gained more.

| Scene, step         | WebGL2 step           | WebGL2 with its frame | WebGPU with its frame |
| ------------------- | --------------------- | --------------------- | --------------------- |
| Living dish, 1,000  | 22.7 > 15.9 ms (0.71) |                       |                       |
| Living dish, 6,000  | 22.2 > 14.8 ms (0.68) | 29.3 > 20.6 ms (0.70) | 17.7 > 15.5 ms (0.88) |
| Living dish, 18,000 | 17.4 > 13.8 ms (0.79) |                       | 16.1 > 14.1 ms (0.87) |
| Closed rim          | 17.8 > 7.8 ms (0.44)  |                       | 9.6 > 8.2 ms (0.86)   |

- Three networks: its agents do not share cells, so they do not move. On WebGPU thin gel gains nothing there (37.2 > 37.4 ms
  with its frame), probably because its net leaves little open ground. On WebGL2 nobody measured it. The pressure of the flow
  is 90 % of its step on WebGPU and 81 % on WebGL2.
- Not done: a sort every 16 steps on WebGL2. In the prototype it took a step of Living dish at step 6,000 from 14.15 to
  13.62 ms (4 rounds), together with two changes that are not in the app: a closed cell marked by −0 in the trail, and the
  repellent in the texture of the scent.
- `Sim.update()` with a switch of One agent per cell reads the agents back, puts them into the order of their ids and waits
  for the GPU. The app starts the population anew after such a switch.
- A new pass that reads an agent on WebGL2 must take its id from `order` while agents share cells, never from the slot.
