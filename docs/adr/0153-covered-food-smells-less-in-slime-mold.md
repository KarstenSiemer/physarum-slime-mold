# 0153: Covered food smells less in Slime mold

- Status: accepted. On 2026-12-27 the owner asked for the mechanisms of the real slime mold in place of repairs for one scene. An agent found the cause,
  took the rule of a paper and chose its form in the code, under the owner's delegation of 2026-11-12.
- Date: 2027-01-02
- Extends [ADR 0022](0022-jones-and-extended-model.md) (decisions 18 to 21: covered food as a switch, its count and its memory) and
  [ADR 0143](0143-tubes-with-walls-and-the-smell-of-new-food.md) (the rules of Slime mold).
- The equations: [model.md](../model.md), section 6.5. Against the organism: [fidelity.md](../fidelity.md), rows 1, 5, 9 and 18.

## Context

Our foods are small: in Shortest path they are 1.6 mm wide in a dish of 30 mm. Those of Nakagaki et al. 2004 are much
larger. The paper names no size. In the photos of its Figs. 2 and 3 a block is 10 to 12 mm wide or more, since the edge of the photo cuts it, and only a corner or
a side of it lies in the dish. So we ran Shortest path with large foods. The net broke. With two round foods of 10 mm only 1 of 3 runs had the foods joined at step 40,000, and with foods
of 13 mm none of 3. More than nine tenths of the plasm sat on the foods at step 6,000, and many tubes ended just before the edge of a food.

The real slime mold also splits when it has very much food (Nakagaki et al. 2004, Introduction). But ours split at two foods with 0.22 of the
area of the dish. In the photos the visible parts of the three blocks have about that area, and the real one keeps its tubes.

These were not the cause: the store of plasm on a food (0 of 6 joined with a rule for it) and the exactness of the flux (0 of 6 with 48 iterations).

The cause is the scent. A food gave off its full scent for ever, also under plasm. So it pulled the plasm out of the tubes around it.

## Decision

1. **In Slime mold a food cell gives off 0.001 of its scent while plasm covers it.** The rule and the number are those of Adamatzky and Jones 2010
   (arXiv:0912.3967, p. 6). The idea behind it: plasm that lies on a food keeps the scent from the ground around it. We know no measurement of the number.
2. **The rule reads no setting**, like the other rules of ADR 0143. So each scene, each link and each setting stays as it is. In Extended and Jones it stays
   a switch.
3. **Where agents share cells, the deposits of the step show the plasm.** A cell is covered while an agent of any strain left a deposit in the 3 × 3 cells around it
   in this step. The step counts the deposits anyway. Before, a pass of its own counted all agents, and on WebGL2 it cost about 7 % of a step of Living
   dish. That pass and its memory are gone. With one agent per cell the old count stays, since the step makes it anyway.

## Options

| Option                                  | Two foods of 10 mm joined at step 40,000 | Result                                        |
| --------------------------------------- | ---------------------------------------- | --------------------------------------------- |
| As before                               | 1 of 3                                   | The net breaks                                |
| A food stores plasm by its area         | 0 of 3                                   | No repair                                     |
| 48 iterations of the solver             | 0 of 3                                   | No repair, and 4 times the cost               |
| Covered food gives off 0.3              | 2 of 3                                   | Too weak                                      |
| **Covered food gives off 0.001**        | **3 of 3**                               | Chosen                                        |
| The switch of ADR 0022 on in each scene | 3 of 3                                   | Every scene and link changes, and a pass more |

## Consequences

Runs of the engine on WebGPU with the settings of each scene, after the change and before it (ADR 0151, ADR 0152). "Length" is that of the net over the
shortest tree between its foods, and "way" that through the tubes over the shortest way.

| Scene, step                  | Measure                | Before                            | Now                               |
| ---------------------------- | ---------------------- | --------------------------------- | --------------------------------- |
| Tokyo, 46,800                | length (organism 1.75) | 1.45, 1.52                        | 1.83, 1.66, 1.59                  |
| Tokyo, 46,800                | fault tolerance (0.80) | 0.82, 0.78                        | 0.87, 0.87, 0.79                  |
| Foraging maze, 30,000        | way                    | 1.07 to 1.44, mean 1.32 (8 seeds) | 1.08 to 1.28, mean 1.16 (6 seeds) |
| Maze, 24,000                 | way, loops             | 1.07 to 1.14, 3 to 6 (4 seeds)    | 1.07 to 1.13, 2 to 5 (4 seeds)    |
| Corn maze, 40,000            | way, loops             | 1.08 to 1.10, 0 to 3 (3 seeds)    | 1.06 to 1.12, 0 to 1 (3 seeds)    |
| Snail maze, 50,000           | joined, way            | 4 of 5, 1.04 to 1.13              | 5 of 5, 1.02 to 1.15              |
| Shortest path, 55,000        | length                 | 1.07 to 1.27 (5 seeds)            | 1.04 to 1.20 (5 seeds)            |
| Steiner tree, 54,000         | length, loops          | 1.45 and 1.76, 2 and 3            | 1.42 to 1.63, 2 (4 seeds)         |
| Food ring, 54,000            | length, loops          | 1.42 and 1.71, 3 and 6            | 1.45, 1.71, 1.87; 3, 6, 7         |
| Fleeing light, 24,000        | length, loops          | 3.70, 3.70, 4.16; 25, 24, 28      | 3.49, 4.28, 4.53; 18, 27, 34      |
| Berlin, 46,800               | length, loops          | 2.01 and 2.04, 40 and 41          | 2.03, 43                          |
| Germany, 46,800              | length, loops          | 1.66 and 1.70, 53 and 53          | 1.77, 59                          |
| USA, 46,800                  | length, loops          | 1.68, 50                          | 1.79, 54                          |
| Shrinking plasmodium, 48,000 | length, loops          | 1.82, 13 (1 seed)                 | 1.78, 1.92, 2.10; 13, 14, 16      |
| Y-maze                       | first arm blank        | 40 of 40                          | 40 of 40                          |
| Living dish, 24,000          | visible tube cells     | 71.7 thousand (6 seeds)           | 72.5, 76.7, 81.9 thousand         |

- **Every food of every run is on the net.** In the Snail maze one of 5 seeds never reached its second food before. Now all 5 do, at step 24,000 to 46,000. The late one was still a sheet at step 50,000.
- **Large foods work now.** Two foods of 10 mm leave one tube, 1.04 to 1.06 times the straight line, and two of 20 mm on the rim 1.01 to 1.04 (3 seeds each).
  So the next step can give Shortest path and Steiner tree larger foods, at the rim as in the photos.
- **Tokyo lies in the middle of the organism's spread**, no longer at its lower edge.
- **Nets with many foods keep a few more tubes**: a food pulls less plasm out of them. Germany and the USA get longer, and Shrinking plasmodium perhaps too. Few seeds.
- **Plasm that lays no trail does not cover a food.** That is an agent that a wall stops, and now and then one on a starved tube. Without the joined rules each agent that moves lays trail.
- **In Extended, scenes where agents share cells change if the switch is on.** No scene of the app has that.
- **The time of a step stays nearly the same.** Living dish on an M3 Pro, two rounds in turns with main: WebGPU 10.9 ms in place of 10.6 ms at
  step 4,000 and 9.8 ms in place of 9.6 ms at step 12,000. On WebGL2 the difference is smaller than the spread of the rounds (17.3 and 17.0 ms, 16.2 and 16.3 ms).
- **Scenes on other models keep their bytes**: 52 of 52 runs on each backend, 500 steps. The 25 scenes on Slime mold change, and both backends give the same bytes
  there, 3,000 steps.
