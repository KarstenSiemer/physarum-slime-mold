# 0132: Light shuts the way, and what is cut off starves

- Status: accepted. The owner saw the fault on 2026-12-25 and wants the circuit scenes to use the normal slime mold of the app: one
  agent per cell, with its usual rules. An agent chose both rules and their values, under the owner's delegation of
  2026-11-12.
- Date: 2026-12-26
- Extends [ADR 0122](0122-slime-circuits-with-light-as-the-switch.md) (light as the switch),
  [ADR 0050](0050-light-stops-growth.md) (light stops growth) and [ADR 0131](0131-a-cut-goes-back-into-the-colony.md) (an
  agent under a new wall).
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
4. **The scenes**: both rules on, reach 1,800 cells, growth in every step, the flow on, Slime life time 144. **The lamps are no food**, or the slime at
   them would live on.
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

## The counts

Six new seeds, four on WebGPU and two on WebGL2. “After a rest”: the row before was held 1,100 steps or more.

| Scene              | Rows | Right within 300 steps | Longest | The same after a rest |
| ------------------ | ---- | ---------------------- | ------- | --------------------- |
| Stair light        | 108  | 108                    | 280     | 66 of 66              |
| Two votes of three | 96   | 93                     | 350     | 45 of 48              |
| One plus one       | 48   | 46                     | 310     | 22 of 24              |
| Adds 0 to 3        | 192  | 180                    | 510     | 85 of 96              |

In all rows 0 agents were in the light, 0 passed, and 0 cells were alive behind a switch at the end of a long hold. What is cut off is gone after
720 steps at the longest. No lamp was wrong at the end of a long hold. One row of 300 steps ended before its lamp was on.

## Consequences

- **The price: after a rest the lamp needs longer.** The slime behind the switch is dead and must grow back. After a quick flip the
  lamp mostly takes 1 to 2 seconds as before, after a rest mostly 1 to 5, and 8.5 at the longest. The texts say it.
- The first growth is faster, since growth runs in every step: 370 to 430 steps in the small circuits, 610 to 650 in Adds 0 to 3.
- **No other scene changes.** The digests of all other scenes are equal to `main` on both backends: 98 runs of 500 steps, and 56 runs of
  3,000 steps of the scenes with walls, food or starved cells. A link to one of the four scenes made before gives the same bytes at step 600, 8 of 8.
- **A step of the four scenes costs more, because the flow is on**: Adds 0 to 3 takes 1.37 ms in place of 0.31 on WebGPU and 2.05 in place of
  0.59 on WebGL2, on an Apple graphics chip. At 60 steps per second that is little. The two rules themselves cost nothing that we could measure:
  without them the same scene with the flow takes 1.40 and 2.07 ms. Four other scenes are as fast as before (4 rounds in
  turns).
- The real slime mold flees light and is harmed by it, but light is no closed door for it, and a piece that is cut off lives for days
  (`docs/fidelity.md`, rows 13 and 26).
- Supply reach must be longer than the longest way in a scene, or the far end of a healthy colony dies.
- Both backends compute the same, and tests compare each with a CPU copy. 67 new wrong rules (LS1 to LS67 in
  `research/flow/engine/mutate.ts`) each fail a test.
- Not tried: more than one strain with the supply over a whole scene, and scenes with many foods.
