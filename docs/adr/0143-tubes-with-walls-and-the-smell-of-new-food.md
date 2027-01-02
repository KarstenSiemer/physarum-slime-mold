# 0143: The tubes of the joined model have walls, and new food smells

- Status: accepted. The owner decided on 2026-12-27, after he saw the pictures, that empty tubes close. On 2026-12-30 he decided that the
  whole set of rules is close enough to the organism, so it goes into the app with its faults open, and without the rule "thin tubes adapt
  faster", since nobody has seen that in the organism. He asked for the mechanisms of the real slime mold. An agent chose the form in the
  code, the numbers and the choices below, under the owner's delegation of 2026-11-12.
- Date: 2026-12-31
- Extends [ADR 0133](0133-the-joined-rules-and-living-dish.md) (the joined rules and Living dish),
  [ADR 0029](0029-flow-in-the-tubes.md) (the solver and the rate of a tube), [ADR 0054](0054-a-starved-tube-leaves-starved-ground.md)
  (which tubes leave the mark), [ADR 0086](0086-three-levers-of-the-crown-as-settings.md) (the base conductance and the 8 neighbours),
  [ADR 0109](0109-rules-of-agents-that-share-cells.md) (Extra sensor distance), [ADR 0132](0132-light-shuts-the-way.md) (the supply) and
  [ADR 0138](0138-one-default-model-and-versions-of-a-scene.md) (what makes the joined model), all only in the joined model.
- Extends [ADR 0026](0026-scenes-of-jones-on-their-lattices.md) and [ADR 0124](0124-full-power-the-wide-weave-and-a-test-of-the-computer.md)
  (a grid that does not fit), also only there.
- Related: [ADR 0134](0134-slime-repels.md) (the ban on starved ground that the owner turned down).
- Extended by [ADR 0147](0147-slime-mold-in-most-scenes.md) (2027-01-01): 22 scenes run these rules, with more runs.
- Extended by [ADR 0150](0150-webgl2-writes-the-flux-every-second-iteration.md) (2027-01-01): the same bits in less time on WebGL2.
- Extended by [ADR 0151](0151-twelve-iterations-with-another-inertia.md) (2027-01-01): 12 iterations with another inertia.
- Extended by [ADR 0152](0152-the-wall-reads-a-settled-flux.md) (2027-01-02): the wall reads only the lanes whose flux has settled, and the flow knows 256 foods.
- Extended by [ADR 0153](0153-covered-food-smells-less-in-slime-mold.md) (2027-01-02): covered food smells less.
- The equations: [model.md](../model.md), section 8.9. Against the organism: [fidelity.md](../fidelity.md), rows 2, 4 and 14.

## Context

With the rules of ADR 0133 the net never came to rest. Living agents walked out of the fed tubes into the dead ground beside them and starved
there. Half of the living plasm of Living dish was gone after 12,000 steps, and the two foods of Shortest path kept a net 12 to 18 times as long
as the shortest way. In the organism a tube without use closes and its wall contracts until the tube is gone (Schenz 2019, doctoral thesis, p. 10
to 11), the mass stays within 10 % over an hour (Marbach et al. 2023), and a net thins over 6 to 13 hours (Nakagaki et al. 2004).

The first repair closed every empty tube. Then a net at rest no longer grew to new food, and the solver of ADR 0029 made pressure out of
nothing beside new food: a flux of 38,760 where a food gives 24.

## Options

| Question                     | Option                                               | Result                                                                     |
| ---------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------- |
| How does the net thin?       | More plasm waits on the foods                        | The branches stay                                                          |
|                              | A wall around every tube with flow                   | The branches stay                                                          |
|                              | No step onto starved ground                          | Works, but it is the ban that the owner turned down on 2026-12-26          |
|                              | **Empty tubes close, and tubes adapt more slowly**   | Chosen. At the old rate the dish is a bare frame of beams from step 6,000  |
| How does the flux stay true? | The solver of ADR 0029 with less momentum            | Largest flux 2,854 and 218 (2 seeds): the drop still holds the conductance |
|                              | **Every edge keeps its flux**                        | Chosen. Largest flux 21.6 and 20.9                                         |
| How does new food join?      | The closing off for all tubes                        | New food joins, but the plasm leaks away again                             |
|                              | **New food smells, and only the nearest tube opens** | Chosen                                                                     |

These runs were patches of the shaders, with 1 to 3 seeds each.

## Decision

These rules join the set of ADR 0133. No new setting: they run with Growth on the trail.

| Rule                                                                        | Source                                                                            | Fitted or invented                                                                  |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| A tube without flow closes: plasm goes in with the chance D / 0.01          | its wall contracts (Schenz 2019)                                                  | that little comes in is our reading; the straight line is a guess                   |
| It holds less trail, by the same chance                                     | the same                                                                          | the same                                                                            |
| A tube follows its flux at 0.0004 per step, not 0.003                       | none for one tube, which vanishes within 15 to 40 min (Marbach et al. 2023)       | **invention**, chosen for the pace of a whole net                                   |
| The wall grows with the square of the shear, in place of Tero's f(Q)        | Marbach et al. 2023, Eq. 1; Murray's law as in Akita et al. 2017                  | the level 2 is fitted; the limit of 10 is numerics                                  |
| A tube with more plasm conducts more, with a delay                          | Poiseuille's law                                                                  | trail 30, least 0.02, 0.002 per step and the power 2 are fitted                     |
| Every tube that goes leaves the mark of slime                               | Reid et al. 2012. Against it: Briard et al. 2020, Patino-Ramirez et al. 2019      | none                                                                                |
| Plasm in a tube with an old wall looks at most 15 cells farther             | a main vein shows after about 50 min (Schenz 2018)                                | **invention**: that the age changes the look, and the 15 cells                      |
| The wall of a thick tube lets 5 % of the steps into a much thinner one      | a tube has a wall of gel                                                          | **invention**: the form, and 0.1, ¼ and 0.05                                        |
| Starved plasm takes the hops of the supply home, or waits. On food it lives | the mass stays (Marbach et al. 2023); it sits on its foods (Nakagaki et al. 2007) | the way is an invention of ADR 0133                                                 |
| New food smells over open ground; walls stop it                             | plasm goes to food                                                                | **invention**: 300 cells, the pace 0.25, and that a food knows whether it is joined |
| The tubes pass the news on, and only the part nearest to the food opens     | one front, held back elsewhere through the tubes (Schenz 2018)                    | **invention**: the form of the news, and its loss                                   |
| The front takes 0.3 of the flux of a food                                   | plasm flows to the front                                                          | **invention**: the number                                                           |
| Plasm at the front smells the food and enters a closed tube there           | plasm goes to food                                                                | **invention**: that it needs no flow memory for it                                  |
| An arm that smells food takes old slime as fresh ground                     | it crosses slime to reach food (Reid et al. 2012)                                 | none                                                                                |
| A new arm has a wall around its channel for 1,500 steps                     | the 50 min of Schenz 2018                                                         | **invention**: that only a new arm has it, and 9.5, ½ and 0.05                      |
| Every edge keeps its flux; blocks without a tube rest                       | none: numerics                                                                    | 0.002 and 0.56. The base conductance 0.005 is fitted                                |

**Choices of an agent**

1. **The rules run only in the joined model** (`joinedOn()`). Every other scene and link keeps its bytes. The cost: the code holds two solvers.
2. **The joined model needs a Supply reach.** With a reach of 0 all of its rules are off. A link with Growth on the trail and no reach gets the reach of the
   model for its grid.
3. **No copy of the old rules.** A link of Living dish keeps its settings and gets the new rules. ADR 0136 promises the settings, not the picture.
4. **The base conductance and the 8 neighbours belong to the engine there**, not to the settings. The setting stays 0.02, so no link and no text changes.
5. **The rules never run with those of the growth front** (ADR 0068), which need one agent per cell.
6. **A grid that must be smaller keeps the shape of the scene.** When the lattice of a scene in the joined model does not fit the memory, the engine takes the largest
   smaller one of the same shape, with sides of 8 cells, and the Supply reach follows. After the graphics card runs out of memory it takes the largest one that needs at most three quarters of
   the memory that failed. Before, the scene got a grid shaped like the screen, with another picture and the reach of the large grid. That stays so below 256 cells, and for the scenes on
   Jones and Extended.

**A side effect that nobody chose**: the chance of a dead agent to come back on a tube with flow (ADR 0029) goes on with D. It was 20 % at most, and is 100 % from D = 3 on. The study
had it too, so all results hold it.

**How near this is to the ban of 2026-12-26.** The rule ends when the dead tube is gone, so ground is free again; only slime repels there. But the trail of a living tube spreads into the
cells beside it, and they count as an empty tube. So a nearly closed skin of about 5 cells lies around each living tube. The smell is what opens it.

## The port

**The engine gives the bits of the study** on WebGPU: agents, trail, flow memory, pressure and flux of Living dish (2 seeds), Maze and Shortest path, and with new food, to step 2,000, some to
12,000. The study first got the changes that the port found necessary:

- A cell at rest and a cell without an edge hold no pressure and no flux. In the study such a cell held a pressure of up to 2,832, where a tube had 1,121.
- A food has a role only while its tube conducts after the step. Else the pressures of the two backends parted by 2,864 in one step of a cut. And when the block of the first food stops in a step in which no food has a role, WebGL2 takes 0 off
  as WebGPU does. Before, it took the old pressure off, up to 134.
- Whether a cell holds a tube is asked of the stored number, since the rounding let old thin tubes go without a mark.
- An old wall only shortens the look. The study let a strain with a short look see farther.
- A food smells from its open cell nearest the centre, so also after an eraser or a wall took its middle. Beside a wall the smell starts up to 2 cells away, or a third of the rows there would never smell.
  The study took the first cell of the stroke, also under a wall. A food that a wall parts smells on one side only. A cell in a wall has no smell, and a smell goes over the border of a periodic grid.
- Chances are compared as products, and new draws have random streams of their own (23 to 26).

Together they move the living agents by at most 0.4 % at the steps compared (one run per scene and seed).

**WebGL2 gives the bits of WebGPU**, over 60 steps in a box, in a dish and on a periodic grid with 1, 2 and 4 strains (the test that stays runs 24), and in Living dish at step 500. The compilers of a graphics card put sums and products
in another order, so both shaders mark each step with `exact()`. The CPU copy keeps a bound, since a graphics card does not round a quotient and a root to the nearest number.

**Memory.** 184 B per cell and strain for the flow, in place of 80: the memory (32), the pressure (32), the flux (96), its roots (8) and the smell (16). Living dish takes 318 MiB on WebGPU and 347 to 362 on
WebGL2. It runs whole with a memory hint of 4 GB or more, or without a hint. With 2 GB its grid has 800 × 800 cells on WebGPU and 752 to 768 on WebGL2, with 1 GB 568 and 528 to 544.

**Time of a step** of Living dish at step 6,000 on an Apple graphics chip, the median of each run in ms:

| Backend | Before             | With all rules     |      |
| ------- | ------------------ | ------------------ | ---- |
| WebGPU  | 11.0 / 11.3 / 11.0 | 12.5 / 12.4 / 12.6 | 13 % |
| WebGL2  | 13.8 / 13.9 / 13.6 | 21.9 / 21.8 / 21.7 | 58 % |

The two columns come from two days. The solver is nearly all of it. WebGL2 computes each edge twice, once for each of its cells, and each of the 16 iterations is a draw. At step 18,000 WebGPU needs 9.5 ms (one run), 7.2 with
the solver alone. We did not look for the cause.

**Checks.** Each of 247 new wrong rules fails a test: 238 of the rules (EC, SM, SN, SW, WH and NF in `research/flow/engine/mutate.ts`) and 9 of the fit of the grid (LF). The digests of the 33 scenes with the flow after 3,000 steps, on both backends, are those of `main` (387c6bf2), but for Living dish.

**The time of the tests on CI.** With software graphics a step of the joined rules takes up to a second on WebGPU, and a runner of CI can be half as fast as another one. Three runs of this change hit the limit of 30 minutes.
So on 2027-01-01 an agent shortened the tests: 6 to 30 steps of the solver in place of 60, 6 arenas in place of 12, a small grid for the reach of the smell, 80 steps of the sort in place of 200, and one seed for the new arm in
place of 3, since both backends give the same agents. The wrong rules ran against them again. The tests are two files, `joined.body.gpu.test.ts` and `joined.solver.gpu.test.ts`. Vitest shares the files out by a hash of their path, and with these names
both lie in the part with more time left (ADR 0128). By the times of these runs the longest part takes about 24 minutes on a slow runner.

## What the built rules do

Runs of the engine on WebGPU, on grids of 0.077 mm per cell. 30 steps are one minute. "Length" is that of the net over the shortest tree between its foods.

**Living dish**, living agents and cells with a tube in thousands:

| Step                         | 1,500 | 3,000 | 6,000 | 9,000 | 12,000 | 18,000 | 24,000 | 30,000 |
| ---------------------------- | ----- | ----- | ----- | ----- | ------ | ------ | ------ | ------ |
| Living agents, seed 101      | 1,239 | 1,330 | 1,347 | 1,347 | 1,340  | 1,333  | 1,321  | 1,320  |
| Living agents, seed 102      | 1,239 | 1,330 | 1,347 | 1,347 | 1,342  | 1,330  | 1,324  | 1,306  |
| Cells with a tube, seed 101  | 541   | 491   | 444   | 423   | 336    | 200    | 142    | 107    |
| Cells with a tube, seed 102  | 542   | 490   | 447   | 424   | 338    | 212    | 145    | 117    |
| Living agents, ADR 0133, 101 | 1,247 |       | 921   | 690   | 541    |        |        |        |

All nine foods are in one net from step 1,250 on, at every count. At step 30,000 the living agents and those on their way home are 1,349 thousand together: none is lost. **The net thins bit by bit**: 31 % of the cells that go between steps
9,000 and 24,000 go before step 12,000. With the first rule alone it was 71 %, and the net left the rim at once. The veins at step 30,000 are 0.20, 0.22 and 0.23 mm per mm² long (3 seeds); the one colony that we measured had about 0.30 at that hour, in another arena. Our limit is
70 % of that, 0.21, and seed 101 misses it. So the net has about a quarter less length than that colony.

| Experiment (step)                     | Seeds | Result                                                                               | Limit                 | Passed                    |
| ------------------------------------- | ----- | ------------------------------------------------------------------------------------ | --------------------- | ------------------------- |
| New food in Living dish (24,000 on)   | 3     | 30 of 30 joined after 200 to 2,000 steps, no old food lost; new arms 0.35 to 0.65 mm | all; 0.3 to 0.7 mm    | yes                       |
| New food in Shortest path (40,000 on) | 4     | 12 of 12 joined after 1,600 to 2,200 steps; new arms 0.73 to 0.88 mm                 | all; 0.7 mm           | joined yes, **width no**  |
| Shortest path (55,000)                | 5     | one tube in 5 of 5, length 1.09 to 1.13; one loop at step 40,000                     | 1.20                  | yes                       |
| Maze (24,000)                         | 4     | dead ends 0.000; way 1.07 to 1.12 times the shortest; 3 to 8 loops                   | 0.10; 1.10            | dead ends yes, way 3 of 4 |
| Corn maze, full (14,400)              | 1     | shortest route kept, dead ends 0.000                                                 | 0.10                  | yes                       |
| Corn maze from the food (40,000)      | 1     | one tube, way 1.08, dead ends 0.000, with a Supply reach of 4,450                    | 0.10; 1.10            | yes                       |
| Y-maze (first food)                   | 40    | clean arm first in 40 of 40                                                          | 38 of 40              | yes                       |
| Three foods (54,000)                  | 2     | length 2.16 and 3.01 times the Steiner tree                                          | each 3.4, median 2.5  | **median no**             |
| Shrinking plasmodium (48,000)         | 2     | 19 of 19 joined, length 2.46 and 2.72                                                | each 3.4, median 2.35 | **median no**             |
| Foraging maze (30,000)                | 8     | joined 8 of 8; way 1.07 to 1.44, mean 1.32; dead ends 0 to 0.27, mean 0.14           | 1.10; 0.10            | **no**                    |
| Food ring (54,000)                    | 2     | 9 of 9 joined, length 2.32 and 2.62                                                  | 2.05                  | **no**                    |
| Steiner tree (54,000)                 | 2     | 4 of 4 joined, length 3.06 and 3.66 times the Steiner tree                           | each 3.4, median 2.5  | **no**                    |
| Two networks (24,000)                 | 1     | both strains join 9 of 9; 9.9 % of the tube cells hold both; a clump at the rim      | 5 %                   | **no**                    |

The study with the same rules also fails the Foraging maze, Food ring, Three foods and Steiner tree, so there the port is not the cause. Shrinking plasmodium, Two networks and the Corn mazes were not run in the study with these rules. Shortest path passes the line of 1.20 and not an older one of our own (each 1.10, median 1.05).

**Two foods close together in Living dish** (all nine foods taken away at step 6,000, two given at 9,000, 2 seeds): the net stands for 6,500 steps more and loses 17 % of its cells with a tube. Then 57 and
59 % of the rest go within 2,500 steps, 1.4 h, since all weak tubes reach the limit of the flow memory at about the same time. At most 8 and 9 % of the living plasm is lost, and it grows again. The first rule alone lost 55 to 57 %.

**A wall painted across the one tube of Shortest path** (step 40,000, 4 seeds): both foods are in one net again after 2,500, 3,000, 4,000 and 7,000 steps, 1.4 to 3.9 h. The way around the wall comes with side arms that lead to no
food. They run straight, with sharp corners, and most still stand at step 50,000.

**Without the smell new food stays bare**: in Shortest path at step 12,000 a food 30 to 40 cells beside the net had a tube after 600 to 1,080 steps (4 runs), and without the smell none in 4,000 steps.

## Faults that stay

The owner accepts them for now. `TODO.md` has the cause and a way to repair each one, in his order.

- **Too much length between many foods**: Food ring, Steiner tree, Three foods and Shrinking plasmodium above. The first rule alone gave Food ring 1.79 to 1.89. Tokyo was run only in the study: 2.50 and 2.26 (limit 2.05).
- **The Foraging maze** often takes a detour, and the Maze keeps loops.
- **Dead arms stand for a long time.** Tube cells with almost no flow that lie more than 6 cells from a tube with flow are 20 to 26 % of the tube cells in Living dish, 11 and 25 % in Steiner tree, 21 and 26 % in Three foods, and 0 to 2 % in
  Shortest path, which has no arm. All cells with almost no flow are 53 to 82 %, but most of them are the closed skin around each living tube. After 30 hours thick arms without a food stand in Three foods and Steiner tree. New food that is taken away leaves a lump, in 3 of 6 cases; the two that we followed were gone after 16,000 and 24,000 steps more.
- **The veins of Living dish are too straight.** Over 3 mm a vein is 1.013, 1.017 and 1.016 times as long as the straight line between its ends (3 seeds), in the organism 1.02 to 1.09.
- **One tube adapts too slowly**: hours, where the organism needs 15 to 40 minutes. The pace of the whole net was the aim.
- **New arms in Shortest path are too thick.** In Living dish they are right. Around a painted wall some arms run straight and lead to no food.
- **Nets of several strains lie on each other.** So the scenes with several strains stay on their model.
- **WebGL2 pays 58 % more time.** An old phone may not hold the 64 B per pixel that an iteration writes. We could not test one.
- **A front is rare.** The smell is equal in blocks of 3 × 3 cells, so a straight edge has none. Two other forms were not faster (4 runs each), so the rule of the study stays.
- **The marks of the products in the agent pass have no wrong rule** (`exactly()`). The equal bits were tested on one graphics card.

**Not run with these rules**: Coarsening network, Slime everywhere, City Berlin, Snail maze, Light.

## Consequences

- **The picture of Living dish changes**, and no other scene. Its text and its small picture are new.
- Experiments need more steps than before, up to 55,000.
- A slow device does not get a smaller grid for speed in a scene with a lattice (ADR 0026). For large scenes in the joined model that is open.
- Next: the scenes of the app move to this model, each with its own campaign (ADR 0138).
