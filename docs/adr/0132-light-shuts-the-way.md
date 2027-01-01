# 0132: Light shuts the way, and what is cut off starves

- Status: accepted. The owner saw the fault on 2026-12-25 and wants the circuit scenes to use the normal slime mold of the app: one
  agent per cell, with its usual rules. An agent chose both rules and their values, under the owner's delegation of
  2026-11-12.
- Date: 2026-12-26
- Extends [ADR 0122](0122-slime-circuits-with-light-as-the-switch.md) (light as the switch),
  [ADR 0050](0050-light-stops-growth.md) (light stops growth), [ADR 0131](0131-a-cut-goes-back-into-the-colony.md) (an
  agent under a new wall) and [ADR 0126](0126-the-show-without-end.md) (a switch of the show turns every 500 steps).
- Extended by [ADR 0133](0133-the-joined-rules-and-living-dish.md) (2026-12-26): the way back follows the
  supply. Supply reach goes up to 6,000, and every scene that has one gets the reach that fits its grid.
- Extended by [ADR 0143](0143-tubes-with-walls-and-the-smell-of-new-food.md) (2026-12-31): the joined model needs a
  supply, and starved plasm takes its hops.
- Extended by [ADR 0147](0147-slime-mold-in-most-scenes.md) (2027-01-01): one rule for the reach of a
  scene on Slime mold.
- The study and its counts: [research/switches](../../research/switches/README.md).

## Context

In the four scenes of ADR 0122 agents walk through a lit switch: up to 433 stood in the light at one time. One that gets through
divides behind the light, and gel lies there for ever, because nothing starves without the flow. The lamps were right,
since the reading asks for an unbroken tube only.

## Options

1. **Settings alone.** Light strength, Light avoidance and Light stops growth are at the end of their sliders. No other setting kept
   the agents out without breaking the wire.
2. **Light kills, 5 to 100 % per step.** Up to 29 agents stay in the light, and what is cut off lives on.
3. **Light as a door alone.** The leak is gone, the gel behind it stays.
4. **The door and the flow as it is.** The flow needs two foods that a tube joins. Behind a cut the side of the battery starves too, and
   in 6 of 24 rows the lamp was wrong for the whole row.
5. **The door and a supply from the foods.** Nothing in the light, and what is cut off dies.

## Decision

Option 5. **Both rules are inventions of this app**, and their help says so. Both are off by default, in the extended model only.

1. **Light shuts the way** (`lightShuts`, model.md 7.9): a cell with a light byte of 128 or more is a wall for moves, births and tools.
   An agent under new light does what one under a new wall does. The sensors read over the light as before.
2. **Supply reach** (`supplyReach`, model.md 8.8): every cell knows how much of its way to the next covered food is left. Plasm with
   nothing left starves and does not divide. One rule for these scenes and for the joined worlds that are still in research.
3. **Trail of a full tube** (`flowFull`): the level was a constant. The wire of these scenes is thin, so they have 0.5.
4. **The scenes**: both rules on, reach 900 cells, growth in every step, the flow on, no slime on the ground. **The lamps are no food**, or
   the slime at them would live on.
   - **Why 900.** The first build had 1,800. Then the slime behind a closed switch lived on for 9 seconds at full strength under the word Right,
     and that looks like the fault that the owner saw. With 900 it is gone after 5 to 7 seconds. The longest way of a scene is 528 cells.
     The price: a person who flips a switch every 5 seconds meets an empty channel more often.
   - **Another grid** makes the ways longer in cells. So the app then sets the reach that fits the new grid, if the user has not set one.
   - **Why no slime on the ground.** It changed no count, and in the style Agents only it lay under the agents as a flat grey layer.
5. **Light stops the supply too.** The study asked for walls only. A hop of the supply is 3 cells wide and jumped over a thin line of
   light.
6. **A cell says “not written yet” with 0 and its supply R with −1 − R.** The study wrote −R. Then a user who turns the rule on in a
   running scene starves the whole colony in a moment.
7. **While a colony covers no food, all its plasm has supply.** So a young colony lives, and so does one whose only food was cut free.
   The price: until it covers the food again, a part that was cut off lives too.
8. **Slime that a person puts down far from the colony starves** once the colony covers a food. A supply under the held tool would
   only delay that.
9. **Old links to the four scenes run as they did**, with their leak, with the lamps as food and without the rules. A link says what a
   run was. Choosing the scene again brings the new rules.
10. **At rest a lamp follows two readings from 300 steps after a switch on**, not 150, and an answer counts from 0.6 of the way on, not 0.7. A wire at
    rest fills 0.70 to 0.75.
11. **The card and the picture say what happens beside the answer**: the slime that is cut off dies soon, or a lamp waits for the slime that grows back.
    When light or a wall that a person drew shuts the way to a lamp, they say so at once. Before, the card said Healing, which could never come.

## The counts

Reach 900, six new seeds, four on WebGPU and two on WebGL2. “After a rest”: the row before was held 1,200 steps or more. “Cut short”: a
row of 300 steps ended before all its lamps were right.

| Scene              | Rows | Right within 300 steps | Cut short | Longest | The same after a rest |
| ------------------ | ---- | ---------------------- | --------- | ------- | --------------------- |
| Stair light        | 108  | 108                    | 0         | 300     | 66 of 66              |
| Two votes of three | 96   | 92                     | 3         | 350     | 47 of 48              |
| One plus one       | 48   | 47                     | 0         | 310     | 23 of 24              |
| Adds 0 to 3        | 192  | 135                    | 24        | 570     | 62 of 96              |

In all rows 0 agents were in the light, 0 passed, and 0 were alive behind a switch at the end of a long hold. What is cut off is gone after 230 to
400 steps. No lamp was wrong at the end of a long hold.

The reach against the waits, in Adds 0 to 3 with the same two seeds and 32 rows of each kind:

| Reach | Cut off, gone after | Quick flips right within 150 steps | Cut short | After a rest: within 300 | Longest |
| ----- | ------------------- | ---------------------------------- | --------- | ------------------------ | ------- |
| 900   | 230 to 400          | 10                                 | 7         | 24                       | 530     |
| 1,200 | 340 to 500          | 18                                 | 3         | 27                       | 530     |
| 1,800 | 540 to 680          | 26                                 | 1         | 27                       | 530     |

## Consequences

- **The price: a lamp often needs longer.** The slime behind the switch is dead after 5 to 7 seconds and must grow back. That takes
  mostly 1 to 5 seconds, and 9.5 at the longest. The texts say it.
- The first growth is faster, since growth runs in every step: 330 to 430 steps in the small circuits, 610 to 670 in Adds 0 to 3.
- **No other scene changes.** The digests of all other scenes are equal to `main` on both backends: 98 runs of 500 steps, and 56 runs of
  3,000 steps of the scenes with walls, food or starved cells. A link to one of the four scenes made before gives the same bytes at step 600, 8 of 8.
- **A step of the four scenes costs more, because the flow is on**: Adds 0 to 3 takes 1.37 ms in place of 0.31 on WebGPU and 2.05 in place of
  0.59 on WebGL2, on an Apple graphics chip. At 60 steps per second that is little. The two rules themselves cost nothing that we could measure:
  without them the same scene with the flow takes 1.40 and 2.07 ms. Four other scenes are as fast as before (4 rounds in
  turns).
- The real slime mold flees light and is harmed by it, but light is no closed door for it, and a piece that is cut off lives for days
  (`docs/fidelity.md`, rows 13 and 26).
- Supply reach must be longer than the longest way in a scene, or the far end of a healthy colony dies.
- Without growth, an agent that the light or the tool Cut takes away can land on the other side of the light (model.md 7.9). These scenes have growth.
- Both backends compute the same, and tests compare each with a CPU copy. 83 new wrong rules (LS1 to LS83 in
  `research/flow/engine/mutate.ts`) each fail a test.
- Not tried: more than one strain with the supply over a whole scene, and scenes with many foods.
