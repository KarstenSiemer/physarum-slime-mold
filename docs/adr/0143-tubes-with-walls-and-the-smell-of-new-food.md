# 0143: The tubes of the joined model have walls

- Status: accepted. The owner decided on 2026-12-27, after he saw the pictures: yes, build it in, since it seems to make our model
  more realistic (translated). On 2026-12-30 he decided that the model is close enough to the organism, so it goes into the app with
  its faults open. An agent chose the value 0.0004, the four choices below and the solver under the owner's delegation of 2026-11-12.
- Date: 2026-12-27, 2026-12-30 and 2026-12-31
- Extends [ADR 0133](0133-the-joined-rules-and-living-dish.md) (the joined rules and Living dish),
  [ADR 0029](0029-flow-in-the-tubes.md) (the rate at which a tube follows its flux) and
  [ADR 0138](0138-one-default-model-and-versions-of-a-scene.md) (what makes the joined model).
- Extends [ADR 0054](0054-a-starved-tube-leaves-starved-ground.md) (which tubes leave the mark) and
  [ADR 0109](0109-rules-of-agents-that-share-cells.md) (Extra sensor distance), both only in the joined model.
- Related: [ADR 0134](0134-slime-repels.md) (the ban on starved ground that the owner turned down).

## Context

With the rules of ADR 0133 the net never came to rest. Each thick tube grew bristles along its whole length: living agents walked out of a tube
with flow into the dead ground beside it and starved there. In the experiments, the two foods of Shortest path kept a net 12 to 18
times as long as the shortest way. And half of the living plasm was gone after 12,000 steps.

In the organism a tube that leads to no place of activity is closed and drawn back, and its wall contracts until the tube is gone (Schenz 2019,
doctoral thesis, p. 10 to 11). That its plasm goes out into the net and none comes in is our reading of "closed": no sentence there speaks of
inflow. The mass stays within 10 % over an hour (Marbach et al. 2023). A net thins over 6 to 13 hours (Nakagaki et al. 2004).

## Options

Each was one patch of the shaders in memory, on WebGPU, with seed 101.

1. **More plasm on the foods**: starved plasm waits there. The net gets thinner, but the branches stay.
2. **A wall around every tube with flow.** The branches stay.
3. **No step onto starved ground at all.** It works. But it is the ban that the owner turned down on 2026-12-26, since the organism has no such thing.
4. **No step into a starved tube, as long as the tube stands.** It works too, and the organism has it. At the old rate of the flow memory, Living
   dish is a bare frame of beams from step 6,000 on.
5. **Option 4, with a flow memory that follows the flux more slowly.** The dish stays full for hours.

## Decision

This is the first step of the walls: a tube without flow closes. Option 5, a fifth rule of the set of ADR 0133. No new setting: it runs with Growth on the trail.

1. **An empty tube is closed.** An agent does not step from ground with a flow memory of 0.01 or more onto a cell with less that still holds a
   tube of its strain. It does what it does at a wall: it stays and turns to a random heading. Plasm inside an empty tube moves on, and
   out of it. Ground whose tube is gone is free. This part needs Supply reach, as the way back does. Both numbers, 0.01 and the
   tube body of 0.05, were in the engine before. **Changed in the fourth step** (below): plasm now gets in with a chance.
2. **The flow memory follows the flux at 0.0004 per step**, not 0.003, also while the tubes recover without food. An unused
   tube starves after ln(0.2 / 0.01) / 0.0004 = 7,500 steps, 4.2 hours.
3. **0.0008 and 0.0015 are out.** With 0.0015 the dish is a frame of straight beams at step 6,000 to 9,000, with 0.0008 at 9,000 to 12,000 (one seed each).
   **0.0004 only puts this off.** At step 18,000 to 24,000 it shows straight beams from food to food too, with a lace beside them (2 seeds).
   Seed 102 has 253 thousand cells with a tube at step 24,000, 2.12 times as long as the minimum tree; with 0.0008 it has 236 thousand and
   2.26 at step 12,000. These numbers are from before the solver below, as those of "The counts" are.

**Four choices of an agent (2026-12-30)**

1. **The new rules run only in the joined model** (`joinedOn()` in `src/engine/joined.ts`). Every other scene and link keeps its bytes.
2. **The joined model needs a Supply reach.** Without one only a part of the rules ran, a third state that no scene had. Now a reach of 0 turns all of them
   off. A link with Growth on the trail and a reach of 0 gets the reach of the model for its grid (`constrain()`), or it would run on Extended, where
   nothing grows. Under Slime mold the slider of Supply reach starts at 50. Where Growth on the trail rests, in Extended, a switch still turns it
   off before it can wake.
3. **No copy of the old rules is kept.** A link of Living dish holds its settings and gets the new rules. ADR 0136 promises the settings of a link, not its
   picture, and the rules repair the model. ADR 0138 keeps versions for scenes that change their model.
4. **The rules never run with those of the growth front** (ADR 0068), which need one agent per cell. A test holds it for every combination of the switches.

**How near this is to the ban of 2026-12-26**: near, and for a net at rest it is almost the same.

- **Away from living plasm the rule ends with the dead tube.** When its trail is gone, its tube body falls below 0.05 within 150 steps
  (calculated from the rate of the body, not measured). The ban held for days on such ground. Here only the slime keeps the colony out of
  it (ADR 0134).
- **Beside a living tube the rule does not end.** The trail of the tube spreads into the cells next to it and holds their tube body above
  0.05. No agent is in them, but they count as an empty tube. So a closed skin lies around every living tube, nearly all of it within 5 cells.
  In Shortest path at steps 40,000 and 50,000 (2 seeds) every side of the living tube leads into it, 568 to 712 sides, and about
  800 of its 1,600 to 2,200 cells are closed at both steps (we did not look in between). In Living dish at step 24,000 it is 93 % of the sides (1 seed).

We found the skin after the owner's yes. What it does to new food is under Consequences.

| Copied from the organism                     | Invented by this app                                    |
| -------------------------------------------- | ------------------------------------------------------- |
| A tube without use closes and is drawn back  | It is closed from a flow memory of 0.01 on, all at once |
| Living plasm stays, and the net gets thinner | The rate 0.0004. No source gives it; it is our choice   |
|                                              | Little comes in: our reading. And the skin (above)      |

## The counts

**All numbers of this section, and those of Living dish and Shortest path under Consequences, are from before the second step.** They were measured
with the solver of ADR 0029 and a base conductance of 0.02. With the new solver the late net of Living dish is clearly thinner: its counts are at the end
of "The solver". The experiments below were not run again.

**Living dish**, WebGPU, seed 101, living agents and cells with a tube in thousands:

| Step                      | 1,500 | 6,000 | 9,000 | 12,000 | 18,000 | 24,000 |
| ------------------------- | ----- | ----- | ----- | ------ | ------ | ------ |
| Living agents             | 1,253 | 1,349 | 1,349 | 1,320  | 1,347  | 1,349  |
| Cells with a tube         | 552   | 555   | 552   | 333    | 270    | 243    |
| Living agents, before     | 1,247 | 921   | 690   | 541    |        |        |
| Cells with a tube, before | 551   | 497   | 454   | 408    |        |        |

Seed 102 gives 1,327 thousand living agents and 340 thousand cells at step 12,000. With seed 101, 6 agents are on their way back
at that step; before, it was 22,070: the bristles starved all the time. All nine foods are in one net at every count. The net fills
the dish until about step 9,000. Then it leaves the rim within 3,000 steps, and thick tubes stay with a lace around them.

**The experiments**, with the joined model on finer grids. They are first looks with 1 to 3 seeds each, and **no scene has moved to the model
yet**. Lengths are those of the middle lines of the net. "Above the mean" counts only tubes with more than the mean trail, near to what the
picture shows; "before" spans both ways to count. The measure fills every hole smaller than a food first.

| Scene (line)                             | Before         | With the rule                                        | Seeds |
| ---------------------------------------- | -------------- | ---------------------------------------------------- | ----- |
| Maze, dead ends / route (0.10)           | 0.105 to 0.130 | 0.000                                                | 2     |
| Foraging maze, the same (0.10)           | 0.132 to 0.146 | 0.000 at step 30,000                                 | 1     |
| Corn maze, full (0.10)                   | 0.001 to 0.002 | 0.000                                                | 2     |
| Corn maze with an exit (0.10)            | 0.002          | 0.000 at step 40,000                                 | 1     |
| Snail maze, Supply reach 4,450 (0.10)    | 0.11 to 0.16   | 0.000 at step 45,000                                 | 1     |
| Shortest path, length / shortest (1.05)  | 12 to 18       | 1.00, one tube with a hole in it                     | 2     |
| Three foods, length / Steiner tree (2.5) | 9 to 12        | 1.00                                                 | 2     |
| Steiner tree, the same                   | 8.1 to 15.7    | **a filled sheet, no tree** (1.03; 1.2 to 1.5)       | 3     |
| Food ring, length / minimum tree (2.05)  | 6.3 to 7.9     | 1.79; above the mean 1.82 and 1.89, at step 54,000   | 2     |
| Tokyo, the same (1.45 to 2.05)           | 2.7            | **2.36 above the mean at step 46,800: still over**   | 1     |
| Shrinking plasmodium, the same (2.35)    | 5 to 8.6       | **2.98 and 3.02 above the mean: still over**         | 2     |
| Slime everywhere, time / time on blank   | 1.12           | **1.11: no help**                                    | 3     |
| Coarsening network, share of the ground  | 0.46 to 0.47   | **the tubes stay as many from step 2,000 to 24,000** | 1     |
| City Berlin, stations in the net         | 61 of 61       | **60 of 61** at step 24,000                          | 1     |
| Light, foods joined                      | 6 of 6         | 6 of 6                                               | 2     |
| Y-maze, blank arm first                  | 10 of 10       | 10 of 10                                             | 10    |

**Steiner tree is not solved.** At step 54,000 a tube covers 93 to 99 % of the square between the four foods, and trail above the mean
covers 81 to 89 %. The 1.03 is the middle line of that sheet, and 1.2 to 1.5 is the same above the mean. The length of a sheet says nothing.

**Shortest path is one tube, but not a clean one.** At step 54,000 the pictures of both seeds show a hole in it. With seed 102 it has 35 × 6
cells, on a way of 212; with seed 101 it is smaller. The measure fills both.

**Foods taken away** from the full dish at step 6,000, and two close together given back at 9,000, 2 seeds, living agents in
thousands:

| Step   | 9,000         | 15,500        | 16,500    | 18,000    | 21,000    |
| ------ | ------------- | ------------- | --------- | --------- | --------- |
| Living | 1,349 / 1,349 | 1,349 / 1,349 | 993 / 990 | 609 / 582 | 712 / 690 |

The full net now stands for 6,500 steps after the foods are back, not for 1,000. Then it still loses 55 and 57 % of its living
plasm, within 2,500 steps. With eight or nine foods given back it loses nothing to step 12,000; the runs end there.

**The built rule**

- It equals the prototype on WebGPU: Living dish, seed 101, at steps 6,000, 12,000 and 24,000. No cell differs in the trail,
  the tube body, the flow memory or the agents.
- WebGL2 equals WebGPU in the same four, cell for cell: Shortest path with the joined model at steps 3,000, 7,500, 9,000 and
  12,000 (2 seeds, up to 7,644 cells of dead tubes), and Living dish at 1,500 (2 seeds).
- The digests of every scene after 500 steps, and of the 33 scenes with the flow after 3,000 steps, are those of the
  parent commit on both backends. Only Living dish differs.

**The time of a step** before ADR 0142, ms on an Apple graphics chip, before and after in turns, the median of each run:

| Living dish from step | Backend | Before                    | After                     |
| --------------------- | ------- | ------------------------- | ------------------------- |
| 1,500                 | WebGPU  | 10.5 / 11.4 / 11.5 / 12.3 | 11.7 / 11.7 / 11.9 / 12.0 |
| 1,500                 | WebGL2  | 19.1 / 19.3 / 20.7 / 22.1 | 22.0 / 22.1 / 22.4 / 23.1 |
| 10,000                | WebGPU  | 10.3 / 11.2               | 10.9                      |
| 10,000                | WebGL2  | 15.6 / 15.7 / 17.2        | 20.1 / 20.3 / 20.8        |

WebGPU pays 3 %, which is within the noise. **WebGL2 pays 11 % early and about 30 % late**, where 1.8 times as many agents live.
One more run of before took 138 ms per step on WebGL2 at step 10,000. Its other three runs did not, so we left it out; we do not know
its cause. Maze and Tokyo do not run the rule. Their medians differ by 1 %, and Maze on WebGPU by 6 %, which is noise too.

## The solver (second step, 2026-12-30)

An agent chose this step under the owner's delegation. It changes numerics and the base conductance, and no rule of the agents.

**Why.** The solver of ADR 0029 keeps the pressure of the last step. When a tube grows, the same drop of the pressure drives more flux through
it, so the iteration gains energy. Beside new food the largest flux of Living dish went up to 38,760 and 8,174 (seeds 103 and 106), while a food
gives 24. A dead net came alive by it. These runs had a prototype of the smell of food too, one run per seed.

| Option                                            | Largest flux, seeds 103 and 106 | Result                                     |
| ------------------------------------------------- | ------------------------------- | ------------------------------------------ |
| The solver as it is                               | 38,760 and 8,174                | no                                         |
| The same, with less momentum in a tube that grows | 2,854 and 218                   | no: the drop still holds the conductance   |
| **Every edge keeps its flux**                     | 21.6 and 20.9                   | chosen. The still case also settles faster |

**What it does.** [model.md](../model.md), section 8.9, rule 6, has the equations. The numbers 0.002 and 0.56 take the place of 0.9 and 0.99999 in the solver of ADR 0029.
They are numerics, no rule of the organism. Below 0.5 in place of 0.56 it is unstable. It runs only with the joined rules, so the code holds two solvers.

**The base conductance is 0.005** in the joined model, and the flow always runs over 8 neighbours. The engine holds both (`JOINED.base` and `flowEight()`), not the
setting. So no link and no scene changes its text, and `offJoined()` no longer names these two settings.

**Three choices of the port**, against the prototype in `research/`:

1. The first pass takes the pressure of the zero point off when it loads, not when it writes. WebGL2 can do only this.
2. The second iteration of a pass reads the flux as it is stored. WebGL2 stores it after each iteration, so both backends can give the same bits.
3. **A cell without an edge and a block at rest hold no pressure and no flux.** In the prototype such a cell kept its old pressure, and every
   step took the zero point off it again. At step 6,000 of Living dish the largest pressure of such a cell was 2,832, and that of a tube 1,121. A cell that
   opened again would have started from it.

With these three in the prototype too, the engine gives the same bits: agents, trail, flow memory, pressure and flux of Living dish (2 seeds), Maze, Shortest path and
Two networks at steps 100, 500 and 2,000, and of Living dish and Maze with a new food at step 600 to step 2,000.

**Memory.** The flow of a strain takes 168 B per cell in place of 80: two copies of the memory, the pressure and the flux (16, 16 and 48 B), and 8 B of
roots. The lists of the blocks take up to 1 B per cell once. The flux of a strain is now the largest buffer, 48 B per cell, so a device limit on a buffer lowers the grid earlier.
Living dish gets a smaller grid in 14 of 108 cases (three backends, six memory hints, six canvases), all with a hint of 2 GB or less. The largest change: on
WebGPU a device with 2 GB runs it at up to 768 cells on the long side, no longer on the lattice of 896 × 896. With 4 GB or more, or without a hint, no grid changes.

**Time of a step** of Living dish at step 6,000 on WebGPU, on an Apple graphics chip, the median of each run in ms, in turns: before 11.0 / 11.3 / 11.0, after
12.4 / 12.3 / 12.3. That is 11 % more. The dish is full at that step, so most blocks work. Later the net leaves ground free, and that ground costs nothing;
that time was not measured in the engine.

**WebGL2 gives the same bits** (2026-12-31). Memory, pressure and flux are equal in every bit over 60 steps in a box and on a periodic grid with 1, 2 and 4 strains, in a dish, and with foods
that do not meet, also when the tubes of half of the net, with the foods on them, vanish in one step and come back. So the agents are equal too. Living dish at step 500 has the same digests of agents, trail,
flow memory and pressure on both. The counts at step 1,500, which are the same number on WebGPU and on WebGL2:

| Seed          | 101       | 102       | 103       | 104       | 105       | 106       |
| ------------- | --------- | --------- | --------- | --------- | --------- | --------- |
| Living agents | 1,254,681 | 1,253,698 | 1,253,684 | 1,251,899 | 1,253,484 | 1,252,797 |
| Tube cells    | 552,717   | 552,273   | 550,021   | 551,992   | 552,309   | 551,467   |
| Joined foods  | 9 of 9    | 9 of 9    | 9 of 9    | 9 of 9    | 9 of 9    | 9 of 9    |

At first they were not equal: 8,030 of 12,288 values of the pressure differed after one step. The compiler of a graphics card changes the sums, in WGSL in another way than in GLSL. It computed (α · s) · (0.002 · w) in one and α · (s · (0.002 · w)) in the
other, and it joined the products and the mean level of the foods with the sums that read them. So both shaders now put each step of a sum through `exact()`, which the compiler cannot see through. They also take one
inverse for all quotients of a cell, so that no compiler chooses how to divide. On this chip that changes no bit in a cell without food. This moved the last bits of WebGPU. The prototype with the same marks still gives the bits of the engine (the five runs above, without the new food), and its living agents are the same number as before the marks.

**The CPU copy keeps a bound** of 3e-4 for the pressure and the flux. The cause is the graphics card: WGSL lets a quotient and a root miss the nearest float32, and of 20,000 values 28 % of the quotients and 28 % of the roots did on this
chip. With both rounded to the nearest in a trial, and from the same flow memory, WebGPU gave every bit of the pressure and the flux of the CPU copy in six tests of 60 steps or less. The app does not do that, since it costs work and changes nothing that shows.

**WebGL2 pays 53 %** in Living dish at step 6,000, the median of each run in ms, in turns: before 13.8 / 13.9 / 13.6, after 21.2 / 20.9 / 21.5. An iteration there is a draw of its own, and each edge is computed twice, once
for each of its cells. A trial of the solver alone had shown the same: 15.7 in place of 8.2 ms. `exact()` costs WebGPU nothing that we can measure: before 12.4 / 12.3 / 12.3, after 12.4 / 12.0 / 12.1.

**Open**: an iteration writes 64 B per pixel. WebGL2 promises the four targets, but an old phone may hold less at once. We could not test one. The app then shows an error that names the cause.

30 wrong rules (SM1 to SM30), most of them of WebGPU, and 28 (SN1 to SN28), most of them of WebGL2, each fail a test. **One choice has no wrong rule**: without choice 2 the two iterations differ
only in the last bits. The equal bits of the two backends hold it now.

**The late counts of Living dish** (2026-12-31), WebGPU, with both steps, living agents and cells with a tube in thousands:

| Step                         | 1,500 | 6,000 | 9,000 | 12,000 | 18,000 | 24,000 |
| ---------------------------- | ----- | ----- | ----- | ------ | ------ | ------ |
| Living agents, seed 101      | 1,255 | 1,349 | 1,349 | 1,324  | 1,341  | 1,339  |
| Cells with a tube, seed 101  | 553   | 555   | 553   | 322    | 226    | 149    |
| Living agents, seed 102      | 1,254 | 1,349 | 1,349 | 1,318  | 1,344  | 1,340  |
| Cells with a tube, seed 102  | 552   | 555   | 553   | 326    | 226    | 147    |
| Cells before the solver, 101 | 552   | 555   | 552   | 333    | 270    | 243    |

All nine foods are in one net at every count. The plasm stays as before. But the net goes on thinning to the end of the run: 57 and 56 % of the tube cells that go after step 9,000 go
before step 12,000, not 71 %. A later rule of this ADR changes these counts again, so they must be measured anew after it.

**Three faults that a review found** (2026-12-31, repaired by an agent):

1. **A food kept its role in the step in which its tube vanished.** Its block could stop in that step, and WebGPU then read an old pressure for that food in every
   second pass, and WebGL2 read 0. In Living dish on 200 × 200 cells, with the Cut tool held on a food, the pressures parted by 2,864 in that step, and the last bits stayed unequal. Now a food
   has a role only while its port conducts after the step. The same run gives equal bits in all 260 steps of the cut and 200 steps later. The test of the equal bits had not seen it: its
   tubes had only faded to a body of 0.8 when it let half of the net stop.
2. **The memory counted the settings of a link, not those that run.** WebGL2 without float blending has no rule of one agent per cell. A link with that rule, and with Growth on the trail resting
   behind it, runs the joined rules there. The fit counted 84 B per cell for the flow in place of 173. Now it counts what `constrain()` gives for the backend.
3. **No test saw the flux of a wrong strain in the stream of the grains**, for strains 3 and 4. The code was right. The test now has 4 strains.

## The wall of a tube (third step, 2026-12-31)

The owner chose the set of rules on 2026-12-30, after the experiments in `research/`, and asked for the mechanisms of the real slime mold. This step brings the four rules of
the wall. An agent chose the form in the code. [model.md](../model.md), section 8.9, rule 7, has the equations.

| Rule                                                                   | Source                                                           | Fitted or invented                                                                           |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| The wall grows with the square of the shear, in place of Tero's f(Q)   | Marbach et al. 2023, Eq. 1; Murray's law as in Akita et al. 2017 | the level 2 is fitted; the limit of 10 is numerics                                           |
| A tube with more plasm conducts more, and its thickness follows slowly | Poiseuille's law                                                 | trail 30, least 0.02, 0.002 per step and the power 2 are fitted                              |
| Every tube that goes leaves the mark of slime                          | Reid et al. 2012: ground with slime is avoided                   | none, but see below                                                                          |
| Plasm in a tube with an old wall looks less far ahead                  | a main vein shows after about 50 minutes (Schenz)                | **an invention**: that the age of a wall changes how far plasm looks, and the 15 cells of it |

**The mark has a source against it.** Ground of a well-fed plasmodium attracts (Briard et al. 2020), and fed plasmodia on plain agar grew over ground that they had left as
often as chance gives it (Patino-Ramirez et al. 2019; [fidelity.md](../fidelity.md), "Slime"). The rule marks the ground of such a tube too.

**Four changes against the study**, found when the plan was read against the code. The first two repair faults of the study.

1. **Whether a cell holds a tube is asked of the stored number, body and age together.** Beside 500 ticks a float32 has steps of 6e-5. So a body just above 0.05 comes back just
   below it. The study then took the cell for one without a tube, and an old tube that went in the next step left no mark.
2. **The conductivity takes the body as it is stored.** The next step reads the thickness back from the conductivity, the body and D. With the body before the rounding the thickness of a
   thin old tube would drift by up to 6e-4 in a step, a third of the pace at which it follows the plasm.
3. **An old wall only shortens the look.** The study went to 15 cells from both sides, so a strain with an Extra sensor distance of 4 would have looked farther in an old tube.
   With the 30 of Living dish both forms are equal.
4. x · x in place of a power, factors in place of quotients, and each step of the sums marked: the two backends give the same bits.

The study with these four changes gives every bit of the engine: agents, trail, flow memory, pressure and flux of Living dish (seeds 101 and 106), Maze and Shortest path at
steps 1, 2, 3, 100, 500 and 2,000. Against the study as it was, the living agents differ by at most 0.15 % at these steps (one run per scene and seed).

**A side effect: thick tubes take back dead agents faster.** The chance of the respawn (ADR 0029) goes on with D: 20 % at D = 1, which was the most until now, and 100 % from D = 3 on. The study had this too, so its
experiments hold it, but nobody chose it.

**Memory and time.** No new field: the age shares a lane with the tube body, and the thickness is read back. The time of a step was not measured.

**The counts above are out of date.** All tables of this ADR are from before this step. The late counts are due when the whole set is in.

**The bound of the CPU copy** is now 3e-6 of the largest value of each lane of the memory over 60 steps, and about 2e-6 of each value in one step. Before it was 1e-7 of the largest value of all lanes
together. That was the supply, up to 76, so it let 8e-6 pass in the flow memory. With the age in a lane it would have let 1e-4 pass. The largest difference over 60 steps is 1.4e-6, in the conductivity: the thickness is read
back in each step, and the graphics card does not round a quotient as the CPU does.

32 wrong rules (SW1W to SW15G, SW16 and SW17) each fail a test.

## Plasm on its way (fourth step, 2026-12-31)

Six rules of the set that the owner chose on 2026-12-30. They say where starved plasm goes and what a wall does to a step. An agent chose the form in the code.
[model.md](../model.md), section 8.9, rules 3, 5 and 8, has them in full.

| Rule                                                                              | Source                                                               | Fitted or invented                                      |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------- |
| Starved plasm that finds no way of 6 cells takes a hop of the supply, or it waits | the mass stays within 10 % over an hour (Marbach et al. 2023)        | the way itself is an invention (ADR 0133)               |
| Such a hop is open where the supply passes, also past the end of a wall           | none: it repairs a fault of the model                                | none                                                    |
| Plasm that comes home to a food lives again there, also without flow              | a starved plasmodium sits on its foods (Nakagaki et al. 2007, p. 1)  | none                                                    |
| A starved tube lets plasm in with the chance D / 0.01, no longer never            | its wall contracts until the tube is gone (Schenz 2019, p. 10 to 11) | the straight line is a guess                            |
| A step into a starved tube lays its trail with the same chance                    | the same                                                             | the same                                                |
| The wall of a thick tube lets 5 % of the steps pass into one less than ¼ as thick | a tube has a wall. We read no source for how much passes through it  | **an invention**: the form and the numbers 0.1, ¼, 0.05 |

**This replaces "none comes in" of the first step.** The skin around a living tube is now as closed as its flow memory is low. D of a tube never falls below 1e-4, so 1 % of the steps
into the emptiest one still pass. Whether a net at rest joins new food with these rules alone was not measured. The smell of food, the next step, is there for that.

**Before**, starved plasm that found no more supply 6 cells away joined the reserve, also beside a food. From there it came back only by growth, anywhere in the
colony. And a hop that passed the end of a wall was closed to plasm and open to supply, so some would now wait there for ever.

**Changes against the study.**

1. Each new draw has a random stream of its own (23 to 26). The study took them from the stream of the blocked heading, with the bits of its seed changed.
2. The chances and the thickness are compared as products, each step marked, and not as quotients. A graphics card does not round a quotient as the next one does.
3. An agent outside a closed dish, which a change of the boundary can leave there, asks no wall of a tube. The study read a cell outside the grid there.

First the engine was run in the form of the study, with its draws and quotients: every bit of agents, trail, flow memory, pressure and flux is that of the study. Then changes 1 and 2 went into both, and every bit is equal again:
Living dish (seeds 101 and 106), Maze and Shortest path at steps 1, 2, 3, 100, 500 and 2,000, and Living dish and Maze with a new food at step 600, at steps 700 and 2,000, and Maze and Shortest path at steps 9,000 and 12,000.
WebGPU and WebGL2 give the same bits of Living dish at steps 500 and 9,000.
Changes 1 and 2 together move the living agents by at most 0.32 % at these steps (one run per scene and seed): other draws, the same rules.

**WebGL2 lays no trail by leaving out a bit.** There the deposits are points, one for each agent with the bit `MOVED`. An agent that moved into a starved tube and lays nothing goes without the bit. Growth reads it too, but never
runs with these rules.

**Memory**: none. **Time**: not measured.

**No wrong rule holds the marks of the products** (`exactly()` in the agent pass). The equal bits of the two backends were tested with the marks on one graphics card. We did not try without them.

41 wrong rules (WH1W to WH20G and WH21) each fail a test. 24 older ones got a new text and still fail (JR10, JR11, JR13, JR16, EC1 to EC5 and EC10 to EC12).

## The smell, the front and the new arm (fifth step, 2026-12-31)

The last rules of the set that the owner chose on 2026-12-30: a net at rest grows one arm to new food. An agent chose the form in the code.
[model.md](../model.md), section 8.9, rule 9, has the equations.

| Rule                                                                          | Source                                                                     | Fitted or invented                                                                       |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| New food smells over open ground, 300 cells far; walls stop it                | the upwind step of Rouy and Tourin 1992 makes the reach round              | **an invention**: a smell with an end, and that a food knows whether it is joined        |
| The tubes pass the news on, and only the part nearest to the food opens       | one front from the nearest part, held back through the tubes (Schenz 2018) | **an invention**: the form of the news, and its loss, that of the supply                 |
| The front takes 0.3 of the flux of a food                                     | plasm flows to the front                                                   | **an invention**: the number                                                             |
| Plasm at the front smells the food, enters a closed tube there and lays trail | plasm goes to food                                                         | the strength is that of the food scent; that it needs no flow memory is **an invention** |
| An arm that smells food takes old slime as fresh ground                       | with food ahead it goes over slime (Reid et al. 2012)                      | none                                                                                     |
| A new arm has a wall around its channel for 1,500 steps                       | a main vein shows about 50 minutes behind the front (Schenz 2018)          | **an invention**: that only a new arm has this wall, and its numbers 9.5, ½ and 0.05     |

**Changes against the study.**

1. **A front needs a signal above 0**, since the sign of the signal marks it. In the study a cell whose smell fell to 0 in a step stayed a front for this step.
2. **A cell in a wall has no smell.** The study kept the old one there, so ground came back from under an erased wall with a smell.
3. **A food whose middle is erased or under a wall has no smell.** The study let the bare place smell. The cost: a food of which only a part beside the middle is left
   has no smell either. An arm then finds it only by the food scent.
4. The distance to the middle of a food goes over the border of a periodic grid. The study let a food at the border smell on one side only.
5. The age of a tube on ground that smells is asked of the ticks alone, and each step of the sums is marked.

The study with changes 1, 2 and 5 gives every bit of the engine on WebGPU: agents, trail, flow memory, pressure and flux of Living dish (seeds 101 and 106), Maze and Shortest path, and of Living dish and Maze with
a new food at step 600, at steps 1, 2, 3, 100, 500, 700 and 2,000 (42 states). Changes 3 and 4 do not show in these scenes. Changes 1 and 2 together change one of the 42 states, Living dish with the new
food at step 2,000: 0.06 % of the living agents. The marks of change 5 change last bits from step 500 on, in Living dish only, and the living agents by at most 0.4 %.

At step 500 only Living dish has another digest than before this step (108 runs, every scene on both backends), and its digest is the same on both backends.

**A net at rest joins new food now.** In Shortest path a new food at step 12,000, 30 to 40 cells beside the net, had a tube after 600, 620, 760 and 1,080 steps (4 runs). In Living dish one
at step 18,000, 40 cells beside the net, had one after 1,160 and 1,340 steps (seeds 101 and 102). It is the smell that does it:
the same 4 runs without it leave the food bare for all of the 4,000 steps that we ran.

**Most of the time no cell is a front.** The smell goes in hops of 3 cells, so it is the same in blocks of 3 × 3 cells. A front must smell more than every tube cell around it, so a straight edge of a tube has none. Only a
tip that reaches into the next block alone is one. We tried two other forms on Shortest path at step 12,000, with a new food 30 to 40 cells beside the net (4 runs each). With one front for each such block, and with
every cell of the block a front, the food had a tube after 700 to 1,060 and 720 to 1,020 steps; with the rule as it is, after 600 to 1,080. So the front helps little to reach the food, and we kept the rule that the experiments had.

**A fault that the comparison with the study did not see.** First the code of the smell stood in the lines for thick trail. A model with the joined rules and without thick trail did not compile. All scenes of the
comparison have thick trail. The tests of the rules do not, and they found it.

**Memory.** Two copies of the smell and its signal, 16 B per cell and strain: 184 B in place of 168. Living dish gets a smaller grid in 4 of 108 cases, all on WebGL2 with a memory hint of 1 GB or less.

**Time of a step** of Living dish at step 6,000 on the same chip, the median of each run in ms, in turns, before the third step and after the fifth. WebGPU: before 12.4 / 12.3 / 12.3, after 12.5 / 12.4 / 12.6.
WebGL2: before 21.2 / 21.1 / 21.3, after 21.9 / 21.8 / 21.7. So the three steps cost 1 % and 3 %. At step 18,000 on WebGPU, one run each: before the third step 7.2, after the
fourth 9.1, after the fifth 9.5. We did not look for the cause of the 1.9 ms of the third and fourth step. The late net is another one with them.

**Two tries to make WebGL2 faster gave nothing**, and are not in the code. Both kept the plasm the same. The first found the foods that smell once per step, not in each cell: 22.3 and 21.9 ms at step 1,000 in place of
21.9 and 22.0. The second stored the roots of the four edges that end at a cell beside its own, so each of the 16 iterations read one texel in place of five: 22.4 and 22.2 ms in place of 22.0.

The 70 new wrong rules (NF1 to NF36), and the 23 older ones whose text changed, each fail a test.

## Consequences

- **The picture of Living dish changes**: no full net for ever, but a net that draws back from the rim after five hours. The text of the scene says so.
- **A net at rest does not join new food.** (The fifth step repairs this; the numbers here are from before it.) Its plasm cannot step into the skin around its tubes, and no agent is born there, since a birth
  needs a flow memory of 0.01. Before about step 9,000 the net fills the dish, so it covers a new food at once.
  - Living dish, three foods added at step 24,000: none is covered to step 32,000, where the run ends. With the closing off from step 24,000 on
    all three are joined at step 25,000. Then the leak is back: 1.07 of 1.35 million agents live at step 32,000 (1 seed).
  - Shortest path, one food added at step 40,000, 83 cells beside the tube: not covered to step 50,000 (2 seeds). Before this ADR it was
    joined at step 41,000; that net had not thinned. At 42 and 58 cells the food stays bare too (to step 46,000, 1 seed). The tube is about 40
    cells wide.
  - The organism grows toward new food. So this is a fault of the model.
- **A net that is cut heals late.** A wall painted across the one tube of Shortest path at step 40,000 parts the foods at steps 42,000 and
  44,000; at 46,000 the net has gone around the wall. With the closing off it is joined at 42,000 (1 seed). The Cut tool was not tried.
- **Every tube adapts 7.5 times as slowly.** One tube of the organism vanishes within 15 to 40 minutes (Marbach et al. 2023), and ours now stands for
  hours. We chose the pace of the whole net. Experiments need more steps: Tokyo 46,800, which is 26 hours, as in Tero et al. 2010.
- **Rest is slower too**: when the colony covers fewer than two foods, a starved tube is open again after 127 steps, not after 17.
- The rule needs two foods. Coarsening network has none, so no tube starves there. In Slime everywhere the front is slow, and the front has no empty tubes.
- **WebGL2 is slower on Living dish**: 20 to 23 ms per step before ADR 0142, and about 21 ms after it with the new solver.
- The bristles beside thick tubes become a lace that stays. It is not gone.
- The change touches no other scene: they run without the joined rules.
- 26 new wrong rules (EC1 to EC17 in `research/flow/engine/mutate.ts`) each fail a test.
- **Done in the fifth step**: a net at rest grows toward new food. To open the skin for all plasm brought the leak back (the runs above). Now it opens only where the plasm smells
  new food, 300 cells far.
- **Open**: full campaigns with all seeds; Snail maze needs a longer Supply reach than the app gives it; two strains with the rule; plasm that streams by
  pressure, for the scenes without food.
