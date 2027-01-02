# 0147: Slime mold runs in most scenes that ask about the organism

- Status: accepted. The owner decided on 2026-12-30 that the model is close enough to the organism, and that it becomes
  the default in every scene where it works. An agent chose the scenes, their grids and the rule for the reach, under
  the owner's delegation of 2026-11-12.
- Date: 2027-01-01
- Extended by [ADR 0153](0153-covered-food-smells-less-in-slime-mold.md) (2027-01-02): Slime mold has covered food now, so that reason against the Slime gate is gone.
- Extended by [ADR 0151](0151-twelve-iterations-with-another-inertia.md) (2027-01-01): most nets are shorter than in the table below.
- Extended by [ADR 0149](0149-germany-and-the-usa-on-slime-mold.md) (2027-01-01): Germany and the USA run on Slime mold.
- Extended by [ADR 0148](0148-the-app-opens-with-living-dish.md) (2027-01-01): Living dish is the start scene.
- Extends [ADR 0138](0138-one-default-model-and-versions-of-a-scene.md) (a scene that moves keeps its version of
  before), [ADR 0143](0143-tubes-with-walls-and-the-smell-of-new-food.md) (the rules, and the first runs),
  [ADR 0144](0144-every-scene-in-every-model.md) (every scene in every model) and [ADR
  0132](0132-light-shuts-the-way.md) (the Supply reach).
- Changes the settings of scenes of [ADR 0026](0026-scenes-of-jones-on-their-lattices.md), [ADR
  0032](0032-scenes-for-the-flow.md), [ADR 0042](0042-a-second-tokyo-scene-with-light.md), [ADR
  0051](0051-the-scenes-snail-maze-and-corn-maze.md), [ADR 0064](0064-the-scenes-run-the-rules-of-the-organism.md),
  [ADR 0088](0088-the-scenes-of-reid-run-the-rules-and-the-avoidance-of-slime-is-a-setting.md) and
  [ADR 0104](0104-maps-of-cities-and-countries-and-the-real-rail-network.md).
- Against the organism: [fidelity.md](../fidelity.md). What is still wrong: [TODO.md](../../TODO.md), "Where the joined
  model still misses the organism".

## Context

Only Living dish started on Slime mold, the joined model. All other scenes ran Extended or Jones, so most of the app
showed rules that the app is about to leave. The owner said on 2026-12-30: the model is close enough, its faults may
stay open, and it becomes the default in every scene where it works. [ADR 0144](0144-every-scene-in-every-model.md) gave
every scene settings for every model, but those that the app makes do not know the size of an experiment.

## Decision

1. **A scene moves when its runs on Slime mold pass five points**: all foods are on one net at the end, no strain dies,
   no food that was joined is lost, the scene shows what it is for, and it looks at least as good as before. No scene
   gets a value of its own to pass.
2. **22 scenes move**, so 23 of the 53 scenes start on Slime mold with Living dish. Without the groups Patterns of Jones
   and Looks it is 23 of 40.
3. **A moved scene has the values of the model.** From the scene come its arena, start, foods, walls, light, slime and
   colours. From neither comes the grid: 13.04 cells are 1 mm, so the grid is the size of the experiment times that
   scale. Without a size it has twice the cells of before along each side. A map that does not fit is smaller than the
   real one.
4. **Its settings of before stay as a version** (`earlier`, ADR 0138). The choice Model and old links open them.
5. **One rule for the Supply reach** (below).
6. **The texts of a moved scene are new.** They say what the runs show, also where that misses the organism.

### The scenes that move

Runs of the engine on WebGPU with the rules of ADR 0143. 30 steps are 1 minute and 1,800 steps 1 hour. "Length" is that
of the net over the shortest tree between its foods, counted on the tube body. In every run that counted foods along the
way but one, no joined food was lost. In the Snail maze seed 115 had its two foods apart for one count.

| Scene                | Grid          | Basis | Steps      | Seeds | Result                                                                           |
| -------------------- | ------------- | ----- | ---------- | ----- | -------------------------------------------------------------------------------- |
| Maze                 | 768 × 480     | size  | 24,000     | 4     | 2 of 2 foods, dead ends empty, way 1.07 to 1.12 times the shortest, 3 to 8 loops |
| Foraging maze        | 768 × 480     | size  | 30,000     | 8     | 2 of 2, way 1.07 to 1.44, mean 1.32: **often a detour**                          |
| Snail maze           | 936 × 936     | size  | 50,000     | 5     | 2 of 2 in **4 of 5**, way 1.04 to 1.13, 2 to 23 loops                            |
| Corn maze            | 960 × 640     | size  | 40,000     | 3     | 2 of 2, dead ends empty, way 1.08 to 1.10, 0 to 3 loops                          |
| Y-maze with slime    | 903 × 630     | size  | first food | 40    | the arm without slime first in 40 of 40, after a median of 1,434 steps           |
| Y-maze, both slimed  | 903 × 630     | size  | first food | 40    | left first in 23, right first in 17: no preference                               |
| Y-maze without slime | 903 × 630     | size  | first food | 40    | left first in 23, right first in 17: no preference                               |
| Slime everywhere     | 1,183 × 1,183 | size  | first food | 3     | 1 of 1 after 3,558 to 3,791 steps; without slime 3,233 to 3,263 (3 seeds)        |
| Shortest path        | 416 × 416     | size  | 55,000     | 5     | 2 of 2, one tube, length 1.09 to 1.13                                            |
| Steiner tree         | 416 × 416     | size  | 54,000     | 4     | 4 of 4, length 2.06 to 3.33, 5 to 12 loops: **no tree**                          |
| Shrinking plasmodium | 600 × 600     | twice | 48,000     | 2     | 19 of 19, length 2.46 and 2.72, 27 and 31 loops                                  |
| Food ring            | 768 × 768     | twice | 54,000     | 2     | 9 of 9, length 2.32 and 2.62, 14 and 17 loops                                    |
| Fleeing light        | 768 × 768     | twice | 24,000     | 3     | 6 of 6, length 4.6 to 5.4, 33 to 46 loops, no tube on lit ground (half light)    |
| Tokyo rail network   | 1,024 × 1,024 | small | 46,800     | 3     | 33 of 33, **length 2.42 to 2.48** (organism 1.75 ± 0.30), 32 or 33 loops         |
| Berlin               | 1,024 × 1,024 | small | 46,800     | 1     | 61 of 61, length 3.68, 128 loops                                                 |
| London               | 1,024 × 1,024 | small | 46,800     | 1     | 61 of 61, length 3.65, 110 loops                                                 |
| Paris                | 1,024 × 1,024 | small | 46,800     | 1     | 61 of 61, length 3.24, 100 loops                                                 |
| Seoul                | 1,024 × 1,024 | small | 46,800     | 1     | 49 of 49, length 3.67, 103 loops                                                 |
| Madrid               | 1,024 × 1,024 | small | 46,800     | 1     | 61 of 61, length 3.35, 116 loops                                                 |
| Rome                 | 1,024 × 1,024 | small | 46,800     | 1     | 61 of 61, length 2.99, 93 loops                                                  |
| Moscow               | 1,024 × 1,024 | small | 46,800     | 1     | 61 of 61, length 3.16, 98 loops                                                  |
| Beijing              | 1,024 × 1,024 | small | 46,800     | 1     | 61 of 61, length 3.47, 121 loops                                                 |

- **Basis**: "size" is the size of the experiment. "Twice": no size is known. "Small": the true size does not fit. The
  land of Tokyo is 0.29 times as wide as in the experiment, and the cities take the grid of Tokyo.
- The runs are those of `research/one-model/` (`run.sh`, `measure.ts`).
- **Lit ground** is ground at half brightness or more.
- **Tokyo with light stays, because its runs do not show what it is for.** At step 46,800 5.1, 3.5 and 5.3 % of the tube
  cells lie on lit ground (seeds 111 to 113). In the runs of Tokyo without light 7.1, 5.3 and 4.2 % lie on the same
  ground. The means are 4.6 and 5.5 %, and the seeds differ by more than that. All 33 foods are on one net. The version
  on Extended has about 1 %, by another count (`docs/fidelity.md`, row 13). Light needs a better mechanism first
  (`TODO.md`).
- **The Snail maze moves with 4 of 5 seeds**, as the plan asked. Seeds 112, 113 and 115 joined their foods at step
  28,000 to 32,000, and seed 114 at 44,000, so it still had 23 loops at the end. Seed 111 never came to the food in the
  middle.
- **On slime the colony needs 14 % more steps.** It crosses the dish of Slime everywhere in 3,703 steps in the mean, and in
  3,248 without slime. Reid et al. 2012 saw no change of the speed.
- **The cities have 67 foods**, Seoul 55, and the flow knows 64. The measure counts foods that touch as one, so Berlin
  has 61 and Seoul 49.
- **Few seeds.** The plan asked for four of five seeds with all foods on one net. Twelve rows have
  three seeds or more, and each city has one. `TODO.md` lists what is still to run.
- **What nobody compared.** Nobody laid the pictures of before and of now side by side for each scene, so the last
  point rests on a look at single pictures.

### The scenes that stay

| Scene                                                                              | Model    | Reason                                                                                          |
| ---------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------- |
| Tokyo with light                                                                   | Extended | The light turns away no clear share of the tubes (3 seeds, above)                               |
| Three strains, Two strains, Rival networks, Tokyo, two networks                    | Extended | The nets lie on each other: 9.9 % of the tube cells of Two strains hold both (1 seed)           |
| Crown of veins                                                                     | Extended | An even net over the whole ground and no trunk (1 seed)                                         |
| Coarsening network                                                                 | Jones    | Does not get coarser: 386 thousand cells with a tube at step 6,000, 383 at step 50,000 (1 seed) |
| Voronoi diagram                                                                    | Jones    | The net ignores the edges: 12 % of it lies on them, as by chance; on Jones 87 % (1 seed)        |
| Electrotaxis                                                                       | Jones    | The colony starts in the whole box and stays: 48.5 % on the side of the cathode (1 seed)        |
| Japan, Germany, USA                                                                | Extended | Not measured enough: up to 151 foods, and the flow knows 64                                     |
| Slime gate                                                                         | Extended | Needs Covered food, which the model turns off                                                   |
| Stair light, Two votes of three, One plus one, Adds 0 to 3                         | Extended | Not measured enough: the lamps were not checked                                                 |
| Transport network, Minimizing network, Turing spots, Turing stripes, Wound healing | Jones    | The owner's decision: they show the model of Jones                                              |
| The eight Looks                                                                    | Extended | The owner's decision: they show other rules                                                     |

Each can move later in the same way. `TODO.md` names the run that decides.

### One rule for the Supply reach

A colony starves beyond its Supply reach. Until now the reach followed the grid alone: 2,200 cells on the 896 of Living
dish. A maze winds, so its way is longer than its grid. The rule is

**reach = max(2,200 · long side / 896, 1.35 · longest way), each rounded up to 50, at most 6,000.**

The longest way goes through open ground from the start of the colony to the farthest open cell, in cells. So it counts
the dead ends too, since the plasm in them needs supply. It is a fact of the plan and no tuned value. 1.35 is fitted:
every other scene that moves keeps the value of its runs, and 1.4 would change the Maze. The Maze is the closest: its
way is 1,396, which gives 1,900, the value that its grid gives too.

It changes two scenes. The way of the **Corn maze** is 3,266 cells on a grid of 960 (its far food is at 1,425), so it
gets 4,450 in place of 2,400. The way of the **Snail maze** is 3,263 cells on 936, so it gets 4,450 in place of 2,300.
Their runs had 4,450. A test computes the way of every scene on Slime mold, so a new wall cannot break the rule in
silence.

### The scene that the app opens with

It does not change here. [ADR 0148](0148-the-app-opens-with-living-dish.md) puts Living dish in the place of Three
strains.

## Consequences

- **More memory.** By the app's own count on WebGPU, in MiB:

  | Scene                                  | Before | Now |
  | -------------------------------------- | ------ | --- |
  | Shortest path, Steiner tree            | 4      | 69  |
  | Shrinking plasmodium                   | 10     | 143 |
  | Maze, Foraging maze (512 × 320 before) | 40, 46 | 146 |
  | The three Y-mazes                      | 3      | 226 |
  | Food ring, Fleeing light               | 41     | 234 |
  | Snail maze                             | 41     | 348 |
  | Corn maze                              | 43     | 244 |
  | Tokyo rail network                     | 73     | 416 |
  | The eight cities                       | 293    | 416 |
  | Slime everywhere                       | 8      | 555 |

  Without a memory hint, as in Firefox and Safari, and with a hint of 4 GB the app takes 512 MiB. There **Slime
  everywhere runs on a smaller grid**, and the notice says so. With a hint of 2 GB the Tokyo rail network, the cities
  and Slime everywhere do.

- **More steps.** A net stands after 24,000 to 55,000 steps, where the version of before of the Maze showed its result
  after 5,000 and that of the Steiner tree after 12,000. At 60 steps per second 55,000 steps take 15 minutes.
- **A fixed grid for the Maze and the Foraging maze.** They had a grid shaped like the screen. Now they have 768 × 480
  cells on every screen, with free space beside them.
- **A slow device gets no smaller grid.** The check at the start never lowers a lattice (ADR 0026). Before, it could do
  so for the Maze and the Foraging maze. This stays open (`TODO.md`). Nobody measured the time of a step in the moved
  scenes. Living dish takes 12.5 ms on WebGPU and 21.8 ms on WebGL2 (ADR 0143).
- **Steiner tree shows no tree any more**, but a net with loops. Its text says so, and the version on Jones shows the
  tree. It moves all the same: the organism builds more than a tree between its foods too (`docs/fidelity.md`, row 9),
  and the aim is one model for all experiments. This bends the fourth point of the rule.
- **Tokyo is 1.4 times too long.** This bends the fourth point too.
- **The Y-maze with slime and Slime everywhere grow faster than before**, and faster than the organism: 48 minutes for
  an arm of 4 cm, where 1 to 3 cm/h give 1.3 to 4 h. The pace has the lowest priority (the owner, 2026-12-30).
- **The show plays the Maze and Paris.** Its program stopped the Maze after 3,300 steps and Paris after 6,000. On Slime
  mold the colony is still a dense mesh then (the Maze at 4,000, Berlin at 6,000), so they get a
  new pace and a new end in `src/ui/show/show.ts`. Nobody judged these by eye. The small program of its tests (`TINY`)
  plays Tokyo and needs a small grid for it.
- **Both backends give the same Maze** (seeds 101 and 102, steps 14,400 and 24,000, one graphics card): trail, tubes, flow
  and agents are equal in every cell. The records hold one byte per value, so a smaller difference would not show. No
  other scene that moved ran on WebGL2.
- **Tests.** Each moved scene has the settings of its runs and a reach beyond its longest way
  (`research/one-model/way.test.ts`), and the settings of before are pinned. The wrong rules VM23 to VM29 of
  `research/flow/engine/mutate.ts` each fail a test.
- No rule and no shader changes. The scenes that stay keep their bytes, and so do the links of before.
