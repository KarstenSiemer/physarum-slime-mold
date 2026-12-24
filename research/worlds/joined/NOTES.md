# Growth, flow and rim rules in the real engine

The details of [ADR 0119](../../../docs/adr/0119-the-worlds-can-be-joined-but-not-in-the-app-yet.md). Read
[JOINING.md](../JOINING.md) first: it tells the story. Here are the rules, the criteria with their numbers, and the
faults. Nothing of the app changes: the shader text is changed in memory. Runs of 2026-12-23 and 2026-12-24, M3 Pro.

## Files

| File                 | What                                                                      |
| -------------------- | ------------------------------------------------------------------------- |
| `jobs.ts`            | the lists of runs; its head names them                                    |
| `go.sh`              | runs a list and measures it                                               |
| `run.gpu.test.ts`    | the runner; its head tells the fields of a job                            |
| `births.ts`          | rule G, for WebGPU and WebGL2                                             |
| `maps.ts`            | the maps of the rim rules in JavaScript, and `RIM`, the values            |
| `rim.ts`             | the rim rules as changes of the shader text, and the hooks (WebGPU only)  |
| `mazes.ts`, `net.py` | the measures of the mazes, and of the tubes between the foods of the dish |
| `maps-check.ts`      | the maps against `../room.c`, and with walls                              |
| `step.gpu.test.ts`   | one step of the engine against the CPU                                    |
| `time.gpu.test.ts`   | the time of a step, and a sketch of the map passes                        |
| `vitest.config.ts`   | the configuration of the runs                                             |

## The rules

One set for every scene. Only the Flow strength is a value of the scene: 24 in the mazes, 90 in the dish of 1,536 cells.

- **Settings:** agents share cells, 2.4 agents per cell (alive and dead), move first, the strain of Closed rim. The
  colony starts on the first food with about 50 agents. The constant `FLOW.death` is 0.15 in place of 0.02. The growth of
  the app is off.
- **Rule G**, growth alone: a dead agent draws a random cell per step. With the chance 0.01 it comes to life there, if
  the trail is from 0.15 to 6 and the flow memory is at least 0.01.
- **Rule 1, turn round:** chance 0.0125 per step for an agent that heads inward on a trail above 10, from 20 cells behind
  the edge on, in full after 40 more.
- **Rule 2, starve:** an agent that runs along the edge lays no trail (|cos| below 0.7, trail above 20). The way outward
  is turned by an uneven ground (0.5 radians, 30 cells).
- **Rule 3, tension:** 0.6, over 40 cells, up to 50 cells behind the edge.
- **Rule 4, mean of the trail:** the weight of a corner cell is 0.14 (0.1225 in Closed rim, 1/9 in the app).
- **Rule 6, births at the front:** rule G up to a trail of 30, in full up to 60 cells behind the edge, none from 90 on.
- **Rule 7, births behind the front:** rule G up to a trail of 6, only where the flow memory is more than 1 % away from
  its value of fresh ground.

(Rule 5, sensors that read between cells, gave a square and is not kept.)

**The maps.** Every 10 steps the runner reads the trail, `maps.ts` computes four values per cell, and a texture takes
them. Ground counts as reached for good once a trail above 0.5 came within 15 cells. Only open ground never reached is an
edge; a wall is none. Distances run along open cells and never through a wall. With no edge left, rules 1 to 3 and rule 6
are off. When tubes starve later, the empty ground is no new edge.

## Is the code right?

- **Without rim rules the bytes stay.** SHA-256 of trail, agents and flow, with and without the hooks (`go.sh digests`):
  Closed rim to step 300, Foraging maze with rule G to step 1,000.
- **The maps** agree with `room.c` on a dump at radius 600: distance and tension exactly, the way outward to 0.0004.
- **One step** (`step.gpu.test.ts`): 314,568 of 314,573 agents land where the CPU puts them. The trail differs by at
  most 0.0012, with a peak of 117. In the Foraging maze the trail differs by at most 0.0003.
- **Whole runs** of Closed rim with the rim rules, seeds 7 / 8 / 9 (`go.sh closed`):

| Radius | Measure                         | Today              | `room.c`           | Engine             |
| ------ | ------------------------------- | ------------------ | ------------------ | ------------------ |
| 430    | Agents per cell, outer 40 cells | 2.7 / 2.4 / 2.4    | 4.7 / 4.6 / 5.0    | 4.8 / 4.3 / 4.7    |
| 430    | Longest arc, degrees            | 116 / 60 / 71      | 20 / 40 / 26       | 27 / 42 / 60       |
| 600    | Agents per cell, outer 40 cells | 1.3 / 1.2 / 1.2    | 3.0 / 2.8 / 3.0    | 3.0 / 3.0 / 3.2    |
| 600    | Agents per cell, middle         | 5.3 / 5.5 / 5.5    | 1.5 / 1.6 / 1.5    | 1.4 / 1.6 / 1.6    |
| 600    | Longest arc, degrees            | 22 / 29 / 18       | 25 / 21 / 23       | 17 / 17 / 22       |
| 600    | Longest straight piece, degrees | 46 / 78 / 74       | 38 / 38 / 39       | 39 / 42 / 37       |
| 600    | Steps                           | 2370 / 2470 / 2390 | 2880 / 2940 / 2880 | 2930 / 2960 / 2940 |

The engine needs about 1.4 % more steps in all three seeds. The cause is not known.

## The criteria, written before the first run

"On" is all rules, "off" the same run with growth alone. We chose the values on seeds 1 to 3 (criterion 4: seed 1), then
ran seeds 4 to 6 once. The check ran seeds 7 to 9.

1. **Maze from a full start:** foods joined at step 15,000, dead ends below 0.02 of the trail on the route, length at
   most 1.05 times the shortest way. No rule G here.
2. **Growth in the mazes:** Foraging maze (dead ends below 0.10 at step 20,000) and Corn maze on 960 × 640 cells (only
   the shortest route holds a tube over the last 10,000 steps). On is joined at most 1.25 times later than off.
3. **Look** in the open dish at a radius of 430: outer 40 cells at least 1.5 times off and no less than the middle, arc
   at most 60 degrees, straight piece at most 54, net at least 0.75 times off. The eye decides where it differs.
4. **After the foods**, step 20,000: all foods joined, ground and length of the tubes at most 1.25 times off.

### 1 and 2: the mazes, passed

Seeds 1 / 2 / 3 | 4 / 5 / 6.

| Measure                                  | On                                             | Off                                            |
| ---------------------------------------- | ---------------------------------------------- | ---------------------------------------------- |
| Maze: dead ends / route, %               | 0.13 / 0.02 / 0.17 \| 0.09 / 0.16 / 0.02       | 0.07 / 0.09 / 0.13 \| 0.11 / 0.49 / 0.12       |
| Maze: length / shortest way              | 1.00 / 0.99 / 1.00 \| 1.02 / 1.00 / 1.01       | 1.01 / 1.01 / 1.00 \| 1.00 / 1.00 / 1.01       |
| Foraging maze: joined from               | 4,000 in all                                   | 6,000 / 8,000 / 5,000 \| 6,000 / 6,000 / 5,000 |
| Foraging maze: dead ends / route, %      | 0.25 / 0.43 / 0.67 \| 0.24 / 0.23 / 0.06       | 0.18 / 0.01 / 0.52 \| 0.02 / 0.62 / 0.11       |
| Corn maze: joined from                   | 5,500 / 5,000 / 5,500 \| 5,000 / 5,500 / 5,500 | 6,500 / 6,500 / 6,000 \| 6,000 / 6,500 / 6,000 |
| Corn maze: only the shortest, at the end | 1.00 in all                                    | 1.00 in all                                    |

The check, seeds 7 to 9: 3 of 3 in all three mazes, length 1.00 to 1.01. What it corrects:

- **Rules 1 to 3 do not solve mazes.** They never run in the full Maze, up to step 4,000 in the Foraging maze, and up to
  12,000 in the Corn maze. Without them both growth mazes are solved too (seed 7).
- **Without the flow** (Flow strength 0, seed 7) no maze is solved.
- **Rule 7 is needed** in the Corn maze: without it 3 of 4 seeds fail (1, 8 and 9; seed 7 is solved).
- **The full Maze nearly dies at first:** 370,000 agents fall to between 24,000 and 31,000 at step 1,000 in all 9 seeds
  (off: 117,000 to 145,000). The order move first is the cause (sensing first keeps 72,000, seed 7).
- **A run of the Corn maze from the entrance is no test of a choice:** the colony has seen only 26 to 28 % of the detours
  when the foods join. From the exit it has seen 84 %, and keeps only the shortest route (3 of 3). With the shortest
  route closed by a wall it takes the next one, 746 cells in place of 706 (3 of 3 runs).
- A piece of the front that cut itself off lives on in the empty corridors of the Corn maze up to about step 12,000.

### 3: the look, in part

Radius 430. Seeds 1 to 6, then the check.

| Measure                   | On, 1 to 6     | On, 7 / 8 / 9   | Off, 1 to 6    | Closed rim, today |
| ------------------------- | -------------- | --------------- | -------------- | ----------------- |
| Agents per cell, outer 40 | 3.8 to 4.0     | 3.7 / 3.7 / 3.8 | 2.6 to 2.8     | 2.4 to 3.0        |
| the same, on over off     | 1.41 to 1.50   | 1.4 / 1.3 / 1.5 | –              | –                 |
| Agents per cell, middle   | 2.2 to 2.4     | 2.3 to 2.4      | 5.4 to 5.8     | 7.0 to 9.5        |
| Longest arc, degrees      | 22 to 53       | 28 / 62 / 42    | 52 to 116      | 73 to 178         |
| Straight piece, degrees   | 38 to 45       | 45 / 35 / 53    | 72 to 90       | 49 to 73          |
| Share of net              | 0.036 to 0.045 | –               | 0.093 to 0.099 | 0.032 to 0.042    |

- **Missed:** the edge at least 1.5 times off (only seed 3), the arc in seed 8, and the net. The measure of the net
  counts the ladders of growth alone as net, so that criterion was badly chosen.
- **A trace of the grid.** `axis4` of `look.py` (above 0 a diamond, below 0 a square; a full square is -0.139): on -0.013
  as the mean of 9 seeds (-0.033 to 0.000), growth alone +0.129. At a radius of 290 there is no lean. So the right corner
  weight depends on the size of the colony. 0.13 and 0.135 are not better (4 seeds).
- **A comb.** On the flat sides the tubes lie parallel (seeds 7 and 9). At step 2,500 the straight pieces are 35 to 62
  degrees, above 54 in 3 of 6 seeds.
- **An empty middle:** 0.7 to 0.8 agents per cell at step 3,500, after 2.0 to 2.3 at step 2,500 (seeds 7 to 9).
- The full edge comes from the births up to a trail of 30. With 6 it has 1.9 agents per cell (seed 7).

### 4: after the foods, nearly passed

Step 20,000, seeds 1, 4 to 6 and 7 to 9: six of six foods in all, on and off.

| Measure, on over off (limit 1.25) | Seeds 1 / 4 / 5 / 6       | Seeds 7 / 8 / 9    |
| --------------------------------- | ------------------------- | ------------------ |
| Ground under tubes                | 1.23 / 1.26 / 1.26 / 1.19 | 1.16 / 1.22 / 1.21 |
| Length of the tubes               | 0.78 / 0.96 / 0.86 / 0.75 | 0.58 / 0.65 / 0.89 |

The tubes are fewer and thicker than with growth alone, and carry hairs. When the front meets the wall of the dish, a
tube runs along the wall for some thousand steps.

## Half and double

Seed 7 unless noted. Every value solves the Foraging maze and joins the six foods in a dish of 1,024 cells. The Corn maze
keeps its route with half or double the limit of rule 7 (seeds 8 and 9), with half the chance, the upper limit or the
front, and with half or double the Flow strength (seed 8). The look bears less: a double chance or upper limit gives a
head far ahead, half the upper limit a thin edge (2.4). The corner weight cannot be doubled: above 0.1667 a side cell gets
a weight below 0. Not tested: the 1 % of rule 7.

**The Flow strength is the weak point.** In the dish of 1,536 cells 24 leaves only a tube at the wall at step 5,000. In
the dish of 1,024 cells 30 is too weak, 60 is right, and 120 fills the space between the foods.

## Time and memory

1,024 × 1,024 cells, 2.5 million agents. A step takes 12.8 ms, and 14.7 ms with the rules in the passes.

- The maps on the GPU are only a sketch for their time, without walls: about 8 ms per renewal, 0.8 ms per step. Behind
  walls the distance needs one more pass of 0.07 ms for each cell of the way.
- The maps on the CPU take 60 ms on 512 × 320 cells and 550 to 720 ms on 1,536 × 1,536. Closed rim to a radius of 600
  takes 137 s in place of 10 s.
- The rules add 32 bytes per cell to the about 250 of today, and the map passes up to about 30 more.
- WebGL2 would add up the starved share by blending into a second target. Without float blending the counts are half
  floats, and the shares are not exact there. Then the backends would not agree byte for byte. Nothing of that is written.

**A fault of the log:** in a dish `edge`, `inside` and `band40` of the .jsonl also count the ground outside the dish. The
tables here do not use them.
