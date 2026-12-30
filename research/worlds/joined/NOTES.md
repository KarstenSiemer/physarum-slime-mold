# Growth, flow and rim rules in the real engine

The details of [ADR 0119](../../../docs/adr/0119-the-two-worlds-are-joined-only-in-part.md). Read
[JOINING.md](../JOINING.md) first: it tells the story. Here are the rules, the criteria with their numbers, and the
faults. Nothing of the app changes: the shader text is changed in memory. Runs of 2026-12-23 and 2026-12-24, M3 Pro. The
logs are in the archive of the research, `logs/engine/worlds-0119/`.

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

One set for every scene. Only the Flow strength is a value of the scene. We set 24 in the mazes and 90 in the dish of
1,536 cells.

- **Settings:** agents share cells, 2.4 agents per cell (alive and dead), move first, the strain of Closed rim. The
  colony starts on the first food with about 50 agents, and the Maze starts full. The constant `FLOW.death` is 0.15 in
  place of 0.02. The growth of the app is off.
- **Rule G**, growth alone: a dead agent draws a random cell per step. With the chance 0.01 it comes to life there, if
  the trail is from 0.15 to 6 and the flow memory is at least 0.01.
- **Rule 1, turn round:** chance 0.0125 per step for an agent that heads inward on a trail above 10, from 20 cells
  behind the edge on, in full after 40 more.
- **Rule 2, starve:** the more an agent runs along the edge, the less trail it lays. The loss is (0.7 - |cos|) / 0.7:
  all of the trail exactly along the edge, nothing from |cos| 0.7 on. It begins at a trail of 20 and is in full from 30
  on. The way outward is turned by an uneven ground (0.5 radians, 30 cells).
- **Rule 3, tension:** 0.6, over 40 cells, up to 50 cells behind the edge.
- **Rule 4, mean of the trail:** the weight of a corner cell is 0.14 (0.1225 in Closed rim, 1/9 in the app).
- **Rule 6, births at the front:** rule G up to a trail of 30, in full up to 60 cells behind the edge, none from 90 on.
- **Rule 7, births behind the front:** rule G up to a trail of 6, only where the flow memory is more than 1 % away from
  its value of fresh ground.

(Rule 5, sensors that read between cells, gave a square and is not kept.)

**The maps.** Every 10 steps the runner reads the trail, `maps.ts` computes four values per cell, and a texture takes
them. Ground counts as reached for good once a trail above 0.5 came within 15 cells. Only open ground never reached is
an edge; a wall is none. Distances run along open cells and never through a wall. With no edge left, rules 1 to 3 and
rule 6 are off. When tubes starve later, the empty ground is no new edge.

## Is the code right?

- **Without rim rules the bytes stay.** SHA-256 of trail, agents and flow, with and without the hooks (`go.sh digests`;
  its head has the command that compares both): Closed rim to step 300, Foraging maze with rule G to step 1,000.
- **The maps** (`maps-check.ts`, dumps of seed 7 at a radius of 430 and 600). With the straight distance they agree with
  `room.c`: distance and tension exactly, the way outward to 0.0006. The runs with walls take the distance along open
  cells. It is at most 2 % longer, and the tension is off by at most 0.05. The way outward is off by more than 0.2 in
  0.2 % and 0.6 % of the cells, nearly all more than 140 cells behind the edge, probably where the distance has no clear
  slope.
- **One step** (`step.gpu.test.ts`): 314,568 of 314,573 agents land where the CPU puts them. The trail differs by at
  most 0.0012, with a peak of 117. In the Foraging maze the trail differs by at most 0.0003.
- **Whole runs** of Closed rim with the rim rules, seeds 7 / 8 / 9 (`go.sh closed`). The column "CPU" is the earlier
  form of `room.c`, built with `-ffast-math`; `run.sh rim` gives other numbers inside the spread:

| Radius | Measure                         | Today              | CPU                | Engine             |
| ------ | ------------------------------- | ------------------ | ------------------ | ------------------ |
| 430    | Agents per cell, outer 40 cells | 2.7 / 2.4 / 2.4    | 4.7 / 4.6 / 5.0    | 4.8 / 4.3 / 4.7    |
| 430    | Longest arc, degrees            | 116 / 60 / 71      | 20 / 40 / 26       | 27 / 42 / 60       |
| 600    | Agents per cell, outer 40 cells | 1.3 / 1.2 / 1.2    | 3.0 / 2.8 / 3.0    | 3.0 / 3.0 / 3.2    |
| 600    | Agents per cell, middle         | 5.3 / 5.5 / 5.5    | 1.5 / 1.6 / 1.5    | 1.4 / 1.6 / 1.6    |
| 600    | Longest arc, degrees            | 22 / 29 / 18       | 25 / 21 / 23       | 17 / 17 / 22       |
| 600    | Longest straight piece, degrees | 46 / 78 / 74       | 38 / 38 / 39       | 39 / 42 / 37       |
| 600    | Steps                           | 2370 / 2470 / 2390 | 2880 / 2940 / 2880 | 2930 / 2960 / 2940 |

The engine needs about 1.4 % more steps in all three seeds. The cause is not known.

## Shared cells without the rim rules

The Maze in six forms (`forms`), step 15,000. All but A share cells. Dead ends: the trail there over that on the route.

| Form | What changes                                             | Seeds           | Joined   | Dead ends        | Length         |
| ---- | -------------------------------------------------------- | --------------- | -------- | ---------------- | -------------- |
| A    | nothing, as in the app                                   | 1 to 3, 7, 8    | 5 of 5   | 0.000            | 1.09 to 1.12   |
| B    | shared cells only                                        | 1 to 3, 7, 8    | 0 of 5   | –                | –              |
| C    | the strain of Closed rim, 1.2 agents per cell            | 1 to 3, 7, 8    | 5 of 5   | 0.056 to 0.095   | 1.00 to 1.03   |
| D    | C, 2.4 agents, Flow strength 24, Extra step 1            | 1 to 3, 7, 8    | 5 of 5   | 0.000 to 0.006   | 1.00 to 1.02   |
| E    | C, 2.4 agents, Flow strength 24, death 0.15, from a disc | 1 to 3, 7 to 13 | 10 of 10 | 0.0001 to 0.0022 | 0.996 to 1.012 |
| F    | E from a full start                                      | 1, 2, 9, 11, 13 | 5 of 5   | 0.0003 to 0.0012 | 0.997 to 1.014 |

- From C to F three values change: the agents, the Flow strength and the death rate. E with the old death rate of 0.02
  keeps dead ends of 0.14 to 0.17 (5 seeds). Without the flow (`forms-noflow`) D keeps its dead ends (seed 7), and E is
  not joined (seeds 7 and 8).
- E joined the foods late in 4 of 10 seeds (2, 9, 11, 13). Seed 9 fell to 4 % of its agents before.
- "Dead ends" counts only cells more than 60 cells off the route, so shorter stubs do not count.

Growth from one food with rule G, seeds as they stand:

| Runs (list)                                     | Seeds          | Joined from step                                       |
| ----------------------------------------------- | -------------- | ------------------------------------------------------ |
| Foraging maze (`grow`)                          | 1 to 5 \| 7, 8 | 6,000 / 8,000 / 5,000 / 6,000 / 6,000 \| 6,000 / 5,000 |
| Corn maze, own cells (`grow`)                   | 1 to 3 \| 7, 8 | 3,500 in three \| 3,500 / 3,000                        |
| Corn maze, 960 × 640 cells (`corn-fine`)        | 1 to 3 \| 7    | 6,500 / 6,500 / 6,000 \| 6,500                         |
| Foraging maze from the other food (`grow-back`) | 7, 8           | 4,000 / 5,000                                          |
| Corn maze from the other food (`grow-back`)     | 7, 8           | 9,000 / 8,000                                          |
| Corn maze full, no births (`corn-full`)         | 1 to 3 \| 7, 8 | 500 / 1,000 / 500 \| 1,000 / 1,000                     |
| Corn maze full, with births (`corn-full`)       | 7, 8           | 500 / 500                                              |

- All are solved at the end: the length is 0.99 to 1.01, dead ends in the Foraging maze at most 0.0062, and in the Corn
  maze only the shortest route holds a tube over the last 10,000 steps (seed 1 of the full start without births: 0.85 of
  that time).
- **Half and double** (`grow-values`): birth chance, both trail limits and the death rate, in both mazes, seeds 7 and 8:
  32 of 32 solved, dead ends at most 0.027, length at most 1.03. Flow strength 12 and 48: both mazes solved (seed 7).
- **The agents per cell set the time of the search.** With 1.2 in place of 2.4 the Corn maze is joined from 6,000 /
  8,000 (seeds 7 and 8), and from the other food from 18,000 / 14,000. All are solved.
- **Controls** (`grow-off`, seed 7): with Flow strength 0 no maze is solved. Without births the 42 to 45 agents die out.
- **WebGL2** (`webgl2`) gives the trail of WebGPU byte for byte at the steps compared: both mazes with growth (seeds 1
  and 7) and form E (seed 1), on one Mac.
- The app's own growth in shared cells gave a few slow blobs (1 run). Tokyo: 35 of 36 foods joined at step 24,000, with
  a Flow strength of 8.4 (1 seed).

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
- **The full Maze keeps faults.** Seed 8 has a parallel loop at step 15,000. In seed 7 the foods lose their connection
  from step 800 to 1,000.
- **Rule 7 is needed** in the Corn maze: without it 3 of 4 seeds fail (1, 8 and 9; seed 7 is solved).
- **The full Maze nearly dies at first:** 370,000 agents fall to between 24,000 and 31,000 at step 1,000 in all 9 seeds
  (off: 117,000 to 145,000). The order move first is the cause (sensing first keeps 72,000, seed 7).
- **A run of the Corn maze from the entrance is no test of a choice:** the colony has seen only 26 to 28 % of the
  detours when the foods join. From the exit it has seen 84 %, and keeps only the shortest route (3 of 3). With the
  shortest route closed by a wall it takes the next one, 746 cells in place of 706 (3 of 3 runs).
- A piece of the front that cut itself off lives on in the empty corridors of the Corn maze up to about step 12,000.

### 3: the look, in part

Radius 430. Seeds 1 to 6, then the check.

| Measure                   | On, 1 to 6     | On, 7 / 8 / 9   | Off, 1 to 6    | Closed rim, today |
| ------------------------- | -------------- | --------------- | -------------- | ----------------- |
| Agents per cell, outer 40 | 3.8 to 4.0     | 3.7 / 3.7 / 3.8 | 2.6 to 2.8     | 2.4 to 3.0        |
| the same, on over off     | 1.41 to 1.50   | see below       | –              | –                 |
| Agents per cell, middle   | 2.2 to 2.4     | 2.3 to 2.4      | 5.4 to 5.8     | 7.0 to 9.5        |
| Longest arc, degrees      | 22 to 53       | 28 / 62 / 42    | 52 to 116      | 73 to 178         |
| Straight piece, degrees   | 38 to 45       | 45 / 35 / 53    | 72 to 90       | 49 to 73          |
| Share of net              | 0.036 to 0.045 | 0.036 to 0.043  | 0.093 to 0.099 | 0.032 to 0.042    |

- **Missed:** the edge at least 1.5 times off. Only seed 3 reaches it; seeds 7 / 8 / 9 have 1.37 / 1.32 / 1.46. Then the
  arc in seed 8, and the net: 0.4 times off in all 9 seeds. The measure of the net counts the ladders of growth alone as
  net, so that criterion was badly chosen.
- **A trace of the grid.** `axis4` of `look.py` (above 0 a diamond, below 0 a square; a full square is -0.139): on
  -0.013 as the mean of 9 seeds (-0.033 to 0.000), growth alone +0.129. At a radius of 290 there is no lean. So the
  right corner weight depends on the size of the colony. 0.13 and 0.135 are not better (4 seeds).
- **A comb.** On the flat sides the tubes lie parallel (seeds 7 and 9). At step 2,500 the straight pieces are 35 to 62
  degrees, above 54 in 3 of 6 seeds.
- **An empty middle, on and off:** at step 3,500 on 0.5 to 0.8 agents per cell, off 0.6 to 0.9. At step 2,500 they had
  2.0 to 2.4 and 4.1 to 5.5 (seeds 4 to 9).
- The full edge comes from the births up to a trail of 30. In the dish of 1,024 cells, at step 1,500 and a radius of
  about 280, it has 3.7 agents per cell, and 1.9 with a limit of 6 (seed 7).
- **Sensing first** (seed 7, the same dish and step): the edge has 5.2 agents per cell, the arc 30 degrees, the straight
  piece 42. The order move first is there for the holes behind the edge: with sensing first they stay black (seed 1, by
  eye).

### 4: after the foods, missed by a hair in seeds 4 and 5

Step 20,000, seeds 1, 4 to 6 and 7 to 9: six of six foods in all, on and off.

| Measure, on over off (limit 1.25) | Seeds 1 / 4 / 5 / 6       | Seeds 7 / 8 / 9    |
| --------------------------------- | ------------------------- | ------------------ |
| Ground under tubes                | 1.23 / 1.26 / 1.26 / 1.19 | 1.16 / 1.22 / 1.21 |
| Length of the tubes               | 0.78 / 0.96 / 0.86 / 0.75 | 0.58 / 0.65 / 0.89 |

The tubes are fewer and thicker than with growth alone, and carry hairs. When the front meets the wall of the dish, a
tube runs along the wall for some thousand steps.

## Half and double

Seed 7 unless noted. Every value solves the Foraging maze and joins the six foods in a dish of 1,024 cells. The Corn
maze keeps its route with half or double the limit of rule 7 (seeds 8 and 9), with half the chance, the upper limit or
the front, and with half or double the Flow strength (seed 8). The look bears less: a double chance or upper limit gives
a head far ahead, half the upper limit a thin edge (2.4). The corner weight cannot be doubled: above 0.1667 a side cell
gets a weight below 0. Not tested: the 1 % of rule 7.

**The Flow strength** is set by hand. 24 and 90 are the values that we set, no limits.

| Scene                      | Flow strength | Result                                                                                     |
| -------------------------- | ------------- | ------------------------------------------------------------------------------------------ |
| Full Maze, on              | 12            | solved at 15,000 (seeds 7 to 9), see below                                                 |
| Foraging and Corn maze, on | 12            | solved (Foraging maze seed 7, Corn maze seed 8); the Corn maze is apart at 6,000 and 6,500 |
| Full Maze, on              | 48            | joined at step 3,000, where the run ends (seed 7)                                          |
| Foraging and Corn maze, on | 48            | solved (Foraging maze seed 7, Corn maze seed 8)                                            |
| Dish of 1,536 cells, on    | 24            | a tube at the wall at 5,000; at 10,000 six foods, a long way round (seed 7)                |
| Dish of 1,536 cells, off   | 24            | a ring at the wall at step 4,000 (seed 1)                                                  |
| Dish of 1,536 cells, off   | 60, 120       | tubes between the foods stay (seed 1, by eye, to step 8,000)                               |
| Dish of 1,024 cells, on    | 30, 60, 120   | few lanes; right; fills the space between the foods (seed 7)                               |

- **The full Maze at 12** (`full-flow`): about 2,000 agents are left (seed 7), and the foods are apart until step 3,000
  or later in 3 of 3 seeds. At the end the length is 1.02 / 1.02 / 1.06, above the limit of 1.05 in seed 9. Off gives
  1.08 / 1.09 / 1.04.
- **Not tested:** a maze at 60 or 90, and the dish of 1,536 cells at 48. So one value from 48 to 90 for all scenes is
  open.

## Time and memory

1,024 × 1,024 cells, 2.5 million agents. A step takes 12.8 ms, and 14.7 ms with the rules in the passes.

- The maps on the GPU are only a sketch for their time, without walls: about 8 ms per renewal, 0.8 ms per step. Behind
  walls the distance needs one more pass of 0.07 ms for each cell of the way.
- The maps on the CPU take 60 ms on 512 × 320 cells and 550 to 720 ms on 1,536 × 1,536. Closed rim to a radius of 600
  takes 137 s in place of 10 s.
- The rules add 32 bytes per cell to the about 250 of today, and the map passes up to about 30 more.
- WebGL2 would add up the starved share by blending into a second target. Without float blending the counts are half
  floats, and the shares are not exact there. Then the backends would not agree byte for byte. Nothing of that is
  written.

**A fault of the log:** in a dish `edge`, `inside` and `band40` of the .jsonl also count the ground outside the dish.
The tables here do not use them.
