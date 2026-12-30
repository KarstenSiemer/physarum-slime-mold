# A gate in the real engine: OR and AND

Date: 2026-12-24. Extended model, one agent per cell, no change of the engine. A computer run, no living organism.

## Result

| Right at step 8,000              | Row 01  | Row 10  | Row 11  | Bar                 |
| -------------------------------- | ------- | ------- | ------- | ------------------- |
| WebGPU, seeds 5001 to 5100       | 100/100 | 100/100 | 100/100 | 95 of 100, all pass |
| the same, stricter (with a tube) | 98/100  | 98/100  | 100/100 | no bar              |
| WebGL2, seeds 6001 to 6020       | 20/20   | 20/20   | 20/20   | 19 of 20, all pass  |
| WebGPU at step 16,000            | 100/100 | 99/100  | 100/100 | no bar              |
| WebGL2 at step 16,000            | 19/20   | 20/20   | 20/20   | no bar              |

0 of 100 wrong still allows a true error of up to about 4 % (95 %). Row 00: nothing grows, 5 of 5 (first layout).

**When it is ready** (WebGPU, right of 100 for 01 / 10 / 11): step 1,000: 95 / 52 / 0; 2,000: 100 / 94 / 0; 3,000: 100 / 96 / 29;
4,000: 100 / 99 / 69; 5,000: 100 / 100 / 89; 6,000: 100 / 100 / 95; 8,000: 100 / 100 / 100. So row 11 is the slow one: until then it shows
only OR, which is the wrong answer. A viewer waits for step 8,000, about 1 minute at the Speed of 120 steps a second.

**A second study** (`check/`, no code of the first, new seeds, own reading of the foods): WebGPU 60/60 in each of the rows 01, 10 and 11,
WebGL2 15/15 in each, row 00 3/3 with the final layout. Both studies together: 160 of 160 per row on WebGPU, 35 of 35 on WebGL2.
In row 11 it counts 0 of 60 right at step 2,000, 18 at 3,000, 46 at 4,000, 55 at 5,000, 58 at 6,000 and 7,000, and 60 at 8,000.
The layout upside down gives 20/20 per row. All counts per step: `counts.tsv`.

**Read at step 8,000, not much later.** At step 16,000 one run of row 10 of 100 (WebGPU) and one of row 01 of 20 (WebGL2) are wrong: the
one colony has gone on to AND.

## How it works

The layout is our own, a cross (`plus` in `layouts.ts`), not the plan of the paper. x comes from the left (350 cells), y from the right (170 cells).
OR lies 60 cells below the crossing, AND 108 cells above it. Channels 40 cells wide, lattice 576 × 224.

- One colony alone follows the stronger scent, that of the nearer food: OR. Then it covers the food, and it stops growing.
- With both, y reaches OR first and covers it. A covered food gives almost no scent. x flees the trail of y (weight −1). It stays
  thin and restless and spreads over the open ground. It takes over most of the ground of y, and OR too. Then it finds AND.
- At step 8,000 x holds nearly all of OR and all of AND: on average 149 agents of x and 14 of y on OR, 133 of x and none of y on
  AND (60 runs, second study). So look at which foods are covered, not at the colors.
- y does not notice x (weight 0).
- **An earlier version of this note was wrong.** It said that y keeps OR and x goes round it to AND. The second study counted
  the agents of each strain on each food and showed the opposite.

**The logic is built in by hand**: distances, weights and growth values were searched until the gate was right. It is no property that the
model shows by itself. "The nearest food goes to the first, the next food to the second" gives the same table, but it is not what
happens here: x also takes over OR.

Controls, set-up of the end, 30 new seeds (7001 to 7030), step 8,000:

| Change                         | Row 11 right              |
| ------------------------------ | ------------------------- |
| x follows y (+1)               | 9/30                      |
| x does not notice y (0)        | 1/30                      |
| x flees y with −0.5            | 29/30                     |
| x flees y with −2              | 30/30                     |
| Covered food releases less off | 1/30 (rows 01, 10: 30/30) |

The second study repeats three of them with 15 new seeds. Row 11: x does not notice y 1/15, the cover off 0/15. With y walled in
at its start, x stops at OR and never reaches AND: 0/15. Without a food at OR, one colony alone goes to AND: 15/15.

## Bars, as written before the runs

An output is 1 when at least 10 living agents, of both colonies together, stand on its food (a disc of radius 9). In the final runs
there are 73 to 177 agents on a reached food, and none on AND in the rows 01 and 10. Stricter: also a tube joins a start to the food (cells with an agent and the 8 cells around, joined over their
sides). Bars: 95 of 100 on WebGPU and 19 of 20 on WebGL2, in each row. The reading step was fixed before each round.

There were two rounds, each with new seeds. **Round 1** (lattice 512 × 224, x 328, y 128, reading at step 6,000): WebGPU 98 / 100 / 96
of 100 (seeds 1001 to 1100), WebGL2 18 / 20 / 20 of 20 (2001 to 2020). Row 01 on WebGL2 missed the bar. Cause, seen in the pictures of seed
1011: y reaches the crossing after about 250 steps, before the scent does, and turns the wrong way. So **round 2** has longer lanes
and reads at step 8,000. It is the result above.

## What failed on the way (6 to 16 seeds each)

- The shape of the paper, AND straight ahead and OR through a side channel (`turn`, `drop`), about 260 settings: rows 01 and 10 are often
  right. Row 11 was right only where both strains flee each other, with lanes full of slime, or where rows 01 and 10 broke. x goes to OR
  although y covers it: about 10 % of the scent stays, because some cells of the food have no agent beside them.
- Both strains flee each other (−1 and −0.5) on the cross: right 8 of 8 to 10 of 10 per row, but both fill every channel.
- Growth maximum 20 or more: the slime fills everything, both outputs always 1. Slower growth (test every 6 or 10 steps): no gain.
- Step size 0.5: the colony does not grow at all.
- AND at 92 to 96 cells: x alone reaches AND later on (at step 12,000 in 4 of 16 runs). AND at 114 to 116: row 11 gets slower.
- A low Capacity (0.028 to 0.035) keeps the picture clean but tears tubes. 0.12 never binds here: at most about 0.04 is used.

## Half adder: not solved

- G2 of the paper, 2.6 times as large, 3 strains, 6 sets of weights, 6 runs per row: at best 6 / 1 / 3 / 5 of 6 (z alone, y z, x z, all).
- A try of our own (`count` in `layouts.ts`): a third colony z runs in each row, comes last and flees x and y. The farthest food it reaches
  should count the inputs: nearest 0, next SUM, last CARRY. 12 runs per row at step 8,000: row 00 12/12, 10 10/12, 11 12/12, but
  **01 0/12**: z always goes on to CARRY, in the lane of y. A next try: keep CARRY out of that lane.
- With the gate alone a reader can count: one food covered means 1, two mean 2. That is no XOR food.

## For the builder

- All values: `gate.json`, every one on a step of its slider. `env` holds the shapes for each row, ready for a scene.
- **An input that is off** needs a start spot outside the lattice ([9, 9] in the frame of the box). Tested here. Do not leave the start spot out:
  the engine then starts that strain on food number k (`seedAtFood()` in `src/engine/engine.ts`), and x off, y on would move y to the spot of
  x. Population share 0 is not possible (minimum 0.05). Fewer strains would change color and weights.
- The walls are strokes around the open ground. The ground outside them is empty and stays empty.
- Flow in the tubes is off: a strain covers two foods at most here, and no start is a food. Flow on is not tested. Slime life time is 0
  (no slime layer); the default of 144 is not tested.
- Relief, fine traces and other looks do not touch the run. The pictures use the gel look with the defaults and no glow.

## Files

`go.sh jobs.json folder` runs jobs (`run.gpu.test.ts`, `job.ts`, `gate.ts`), `count.ts` counts, `export.ts` writes `gate.json` (then run
Prettier on it). `way: tile` puts many gates on one grid (search only); `way: scene` is the exact scene. All final runs are scenes.
`table.ts` makes `counts.tsv` from the raw results. These lie in the archive of the logs, `logs/engine/gates-0121/` (ADR 0121).
