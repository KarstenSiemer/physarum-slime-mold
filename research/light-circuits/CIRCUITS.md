# Circuits of slime tubes with light as the switch

Date: 2026-12-24. The switch and its settings are in `SWITCH.md`; nothing in the engine or in the settings was changed for the circuits. A computer run,
no living organism. The app has four of the six (ADR 0122).

## Result

All five circuits of the plan pass their bars at the first try, and so does a sixth and larger one. **I did not find the point where it stops working.**
"Right" means that all lamps are right at the same time, 100 steps after the change.

| Circuit                | Patches | Lattice   | Each row, 20 runs | Walk, 10 runs  | Scene, WebGPU | Scene, WebGL2 |
| ---------------------- | ------- | --------- | ----------------- | -------------- | ------------- | ------------- |
| Stair light (XOR)      | 4       | 270 x 100 | 80 of 80          | 130 of 130     | 65 of 65      | 65 of 65      |
| Two votes of three     | 5       | 270 x 140 | 160 of 160        | 570 of 570     | 85 of 85      | 85 of 85      |
| Half adder             | 5       | 270 x 155 | 79 of 80          | 130 of 130     | 65 of 65      | 65 of 65      |
| Full adder             | 11      | 343 x 236 | 160 of 160        | 570 of 570     | 85 of 85      | 85 of 85      |
| Two bits plus two bits | 20      | 591 x 230 | 320 of 320        | 2,407 of 2,410 | 85 of 85      | 84 of 85      |
| Three bits plus three  | 46      | 702 x 380 | 192 of 192 (3)    | 404 of 404 (4) | -             | -             |

(3): 3 runs per row. (4): 4 runs of 100 changes, not all 4,032. The scenes are 5 seeds each, up to 17 changes, with the Light tool and the eraser.

- **Worst row:** 19 of 20 in the rows (half adder, 0 + 0), 149 of 150 in the walk. The bar was 95 of 100.
- **All 5 errors are late, not wrong.** A tube was not yet cut after 100 steps. Every one was right at the latest after 150, and stayed right.
- The visits of one walk follow each other and the copies of one job share a grid. So 2,410 visits are not 2,410 independent runs.
- Held for 3,000 steps and then turned over (all inputs at once), the first five circuits: 128 of 128 readings right, no lamp lost on the way.
  Cut-off pieces and dead ends live on; the slime does not dry out in them.
- Without the growth in the dark, with the lights of a row on from step 0, then all inputs turned over: 96 of 96 (half, full and two-bit adder).
- 20 changes only 30 steps apart, then rest: 48 of 48 right 100 steps after the last one.

**Times in steps**, from a change until all lamps are right for good:

| Circuit                | Middle | Longest | All lamps reached after, longest |
| ---------------------- | ------ | ------- | -------------------------------- |
| Stair light            | 40     | 80      | 560                              |
| Two votes of three     | 40     | 100     | 680                              |
| Half adder             | 60     | 120     | 840                              |
| Full adder             | 60     | 100     | 840                              |
| Two bits plus two bits | 60     | 150     | 1,240                            |
| Three bits plus three  | 60     | 100     | 1,680                            |

The time of a change does not grow with the circuit: all patches work at once. Only the first growth does. At Speed 120 a change takes half a second,
the first growth 5 to 14 seconds. The gate of two colonies needs 8,000 steps for one input.

## What is not good

- **Thin threads.** Read at half the threshold (0.04), the large circuits are wrong much more often after 100 steps: 291 of 320 rows for two
  bits plus two, 169 of 192 for three bits; 2,271 of 2,410 in the walk. With more gaps, the chance grows that one holds a thin thread. The threads
  go in the next steps (later readings: 98 to 99 of 100). They are below the reading, but the gel view draws them. So the app must show
  which tube is joined, or a viewer sees a thread and doubts the lamp.
- **Flashes.** A lamp that should stay as it is may change for a moment, since cutting (50 steps) is slower than growing together (30). In the walks: 370 of 3,440
  cases for two bits plus two (read every 50 steps), 157 of 480 for the full adder and 35 of 100 for the half adder (read every 20).
  The app should change a lamp only after about 50 steady steps. Real relays have the same fault.
- **The three-bit adder is hard to read.** 46 patches with names fill the picture. It is a show piece, not a lesson.
- **The logic is in the wiring and the light.** The slime is the wire. `wanted()` gives the same table without slime. Say so in the app.
- **No memory and no chain.** A lamp cannot switch the light of another circuit by itself, so each lamp needs all its contacts on one dish. A latch or a
  counter needs the app to turn a light on when a lamp is on. That is honest only if the text says it.
- Not tried: more than three bits, other strains or a mix of strains, two strains that cross, flow and slime switched on, a wire cut by the user.

## Layouts

`circuits.ts` holds the five nets as nodes and wires, `ladder.ts` the sixth. A label `A` lets the tube through while A is 1, so its patch is lit while A is 0;
`!A` the other way round. `circuits.test.ts` checks each table against arithmetic without slime, and that the eraser reaches no wall, food or other light.

- **No crossing is needed.** One input lights many patches from above, so the same contact may exist several times.
- **False paths.** A tube has no direction. Lamps that share tubes must not be joined by a wrong way back. In the half adder and the full adder the lamps
  share tubes, and the test proves that no row has a false path. In the two larger ones each lamp has its own net from the battery.
- **Full adder:** the battery stands inside a ring; the ring sorts "one of A and B" from "both or none"; the lamp of the 1 sits above it, the lamp of the 2 inside.
- **Two bits plus two:** left of the battery the 4 (carry) and the 1, right of it the 2: "no carry" comes in from above and "carry" from below into a ring.
- **Any table:** `ladder()` turns a formula of "in a row" and "side by side" into channels in rows 50 apart, 68 cells per contact. The three-bit adder is
  drawn by it, without a change by hand.
- Sizes that hold: patches in a row at least 64 apart (then the eraser of one does not touch the next), rows 50 apart, a patch at least 33 from a junction.

## Feedback for the person, a draft

1. **The lamp glows** in the picture: warm light around the lamp food, a bulb for one lamp, the worth (1, 2, 4) for numbers.
2. **The tube that carries lights up** from the battery on; tubes that are cut off turn dark. This is the flood fill of the reading, so it cannot disagree with the lamp.
3. **The switches are real toggles** above the picture (A, B). A click moves all patches of that input. Each patch shows its name and a cool light.
4. **The result in words or numbers:** "Light on", "2 of 3: go", "1 + 1 = 2".
5. **"It works"** in green when all lamps agree with the table and were steady for 50 steps. Before that: "growing". Better still: a small table of all rows, a tick for
   each row the person has seen. All ticked: "You tried all rows. It works."
6. Speed 30 to 60, so that one sees the tube break. Start in the dark and let the person watch the slime reach the lamps, then hand over the switches.

## Which first

1. **Stair light.** Everybody knows it, 4 patches, every click changes the lamp.
2. **Half adder** as "1 + 1 = 2". One patch and one lamp more, and it is the step from a lamp to counting.
3. **Two bits plus two bits** as the complex one: a calculator for 0 to 3. The full adder is a lesson for people who know adders; the calculator explains itself.

Two votes of three is the fourth: easy and right, but it needs a story. The self-healing wire (1 patch) is a good first page of the stair light.

## Would a change of the engine help?

Not for the logic. For the app these are missing: a reading of the lamps while it runs (the trail read back every 10 to 20 steps, then the flood fill), a layer that
brightens the joined tube, and a toggle that paints or takes several patches at once. A rule that clears slime under light faster would remove the thin threads and the late
readings; it would change the scenes with light, so I would not do it for this.

## Files

- `circuits.ts`, `ladder.ts`: the nets and their tables. `circuits.test.ts`: the check without slime, and the plans of the app against these.
- `plans.ts <folder>`: the counting jobs. `scenes.ts <folder>`: scenes, long holds, rough use, pictures, and `circuits.json` with lattice, walls, foods, strokes, rows and settings. `count.sh <folder> <name>...`: runs and counts.
  `tally.ts`: the counts. All scripts run with `node --import ./research/flow/register.mjs`.
- The rows of two bits plus two take 4 minutes and its walk 3, the three-bit adder about as long; most others a minute or less per name.

## Bars, written before the counting runs

Before this list only a pilot ran: one run per row for each circuit (seed 77). No counting run had started.

- A run is right in a row when **all** lamps are right at the same time. The reading is the one of `SWITCH.md` (threshold 0.08).
- **Rows:** 20 runs for each row of each table. The circuit grows in the dark (1,000 steps, the two large ones 1,500), then the
  light of the row goes on. Right 100 steps after that: at least 95 of 100 per row (so 19 of 20).
- **Walk:** 10 runs per circuit. One run goes through every change from one row to every other one, without a new start, 200 steps per row.
  Right 100 steps after a change: at least 95 of 100 for each row over all its visits.
- Extra, not deciding: all later readings; the same at half the threshold; lamps that should stay as they are and flash; the walk
  as a scene of the app (Light tool and eraser) on WebGPU and WebGL2; rows held for 3,000 steps and then changed.
- **Three bits plus three bits** (`ladder.ts`, looks for the limit; written after the rows of the other five and before its first run):
  3 runs for each of the 64 rows, and 4 runs of 100 changes to a row taken from a mixed list (changes of several inputs at once included).
  All four lamps right 100 steps after the change in at least 95 of 100 of all runs, and no row that fails 2 of 3.
