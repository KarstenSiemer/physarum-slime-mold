# 0121: A slime gate that computes by growing

- Status: accepted. The owner decided on 2026-12-24 to bring the slime circuits into the app now, although the plan of the
  paper is often wrong, and to improve them over time. An agent decided the rest under the owner's delegation of
  2026-11-12.
- Date: 2026-12-24
- Extended by [ADR 0148](0148-the-app-opens-with-living-dish.md) (2027-01-01): a lattice stands beside the
  open panel.
- Extends [ADR 0064](0064-the-scenes-run-the-rules-of-the-organism.md) (the groups of the scenes),
  [ADR 0021](0021-links-carry-food-light-and-walls.md) (what a link holds) and
  [ADR 0037](0037-links-to-the-figures-of-the-papers.md) (links to figures).
- Extended by [ADR 0122](0122-slime-circuits-with-light-as-the-switch.md) (2026-12-24): circuits with light as the switch, lamps on the outputs.
- Extended by [ADR 0123](0123-films-of-the-simulation.md) (2026-12-24): the names over the gate go with the controls; films of the gate.
- The study, its counts and what failed: [research/circuits](../../research/circuits/README.md). The logs: the research
  archive, `logs/engine/gates-0121/`.

## Context

- Jones and Adamatzky (2010, arXiv:1005.2303) let model slime mold compute: two colonies are the inputs x and y, two foods
  are the outputs OR and AND, and an output is 1 when slime reaches its food.
- Their plan with both inputs on was right in 65 % of 400 runs on the CPU with the rules of this app, and in 78 % with the
  rules of the paper. The paper has 41 of 50.
- With the living organism and another plan, Adamatzky (2010, arXiv:1005.2301) had 32 of 42 trials right (our sum of the three
  rows with an input).
- A layout of our own was right in every counted run: 160 of 160 per row on WebGPU and 35 of 35 on WebGL2, from two studies
  that share no code. The two studies change no rule of the engine.

## Options

1. **The plan of the paper.** True to the source, but one run in three with both inputs is wrong.
2. **Our own layout with two strains.** It is right, but the logic is tuned by hand.
3. **Wait** until a gate can feed the next one. The owner wants the circuits now.

## Decision

Option 2: one scene, **Slime gate: OR and AND**.

1. **The layout** is a cross of 576 × 224 cells: x comes from the left, y from the right, OR lies near the crossing and AND
   farther away. x flees the trail of y, and y does not notice x. A covered food releases less scent. The flow in the tubes
   and the slime are off, as in the study.
2. **An output is on** with at least 10 living agents of either strain on its food. The colors do not count: with both
   inputs, x takes over most of the ground of y and holds nearly all of OR and all of AND at the end.
3. **The verdict falls at the first reading from step 8,000 on**, once per run, and the card names its step. With both
   inputs, 0 of 60 runs were right at step 2,000, 46 at 4,000 and 58 at 6,000; up to about step 5,000 the outputs often show
   OR alone, a clean wrong answer. So the card says "Still growing" with the step. Later is no better: by step 16,000 a
   colony alone sometimes goes on to AND (1 of 200 runs on WebGPU, 1 of 40 on WebGL2).
4. **The inputs are start spots.** A strain whose input is off starts outside the grid. The scene holds five spots, and those
   that the edit list keeps give the inputs. Their order gives a third or fourth strain of the user no start. So a link, a
   reload and the switches need no new format, and another input is no change of the scene.
5. **A group of its own**, Slime circuits, after Experiments. The scenes of Experiments run the flow and the slime (ADR
   0064), and this scene does not.
6. **The card** has the two switches, the outputs, the truth table with the runs of this visit, and a button for another seed.
   A run of a changed scene keeps its outputs, but the table does not count it, and the card says that the measured rate does
   not hold.
7. **The reading** is `Sim.agentsOn()` on both backends. It copies the agents and counts them on the CPU, every 100 steps and
   only in this scene. It runs no pass and changes no state.
8. **The picture shows the values too**: x, y, OR, AND, the step and the verdict. So a phone and a closed panel show the
   answer. The view fits the gate into the part of the canvas that the open panel leaves free. Only this scene does so: its
   lane reaches both edges of the picture, and the panel hid y. A view that the user moved stays.
9. **The card links Fig. 7 of the paper** with the note that it shows another plan. ADR 0037 gives such scenes no link; here
   the figure explains the idea, and nobody can take it for the target.

## Consequences

- The app shows a computation that a person can check: four rows, right or wrong, with the limits beside them.
- It is no full computer. The number of covered foods is the number of colonies, so AND says "OR is taken already". A half
  adder does not work yet (0 of 12 in one row). No gate feeds another one: an output is a covered food, not a signal.
  `TODO.md` has these points.
- The rate holds for these settings and this layout only. A change of a rule that this scene uses needs a new count
  (`research/circuits/app/check/`).
- An answer takes about 67 seconds at the default speed.
