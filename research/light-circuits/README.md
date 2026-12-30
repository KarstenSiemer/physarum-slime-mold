# Slime circuits with light as the switch

Date: 2026-12-24. The study behind the scenes "Stair light", "Two votes of three", "One plus one" and "Adds 0 to 3"
(ADR 0122). A computer run, no living organism.

## The story

The owner asked for more from the slime circuits: what could one switch, can a light go on when it works, and can we
try something more complex? The gate of ADR 0121 was no base for that. Two colonies compute it by growing, and each new
input needs a new start and 8,000 steps.

So the study turned the idea around. The slime does not compute. It is a wire: it grows from a battery through walled
channels to lamps. A patch of bright light over a channel breaks the wire, and in the dark the wire heals. A switch
turns the light of its patches on and off. Walls and light make the circuit, as contacts and wires do in a relay.

- **The switch works.** Light breaks the tube after about 50 steps, and in the dark it is whole after about 30. Two rules
  of the model do it together: light stops growth, and the slime flees it (`SWITCH.md`).
- **The circuits work.** Each lamp was read 100 steps after a change. Right in all lamps at once: stair light 80 of 80, two votes of
  three 160 of 160, half adder 79 of 80, two bits plus two bits 320 of 320 (`CIRCUITS.md`).
- **A second agent counted again** with its own painter, its own reader and new seeds (`check/`): 48 of 48, 96 of 96, 48
  of 48 and 191 of 192.
- **More inputs cost no time.** All patches work at once, so a change takes 40 to 60 steps in the middle, and 150 at the longest.
  Only the first growth gets longer: 560 to 1,240 steps.
- **Two circuits are not in the app:** the full adder (160 of 160) and three bits plus three bits (192 of 192). Both work, but the first one
  explains itself only to people who know adders, and the second one has 46 patches.

What the study taught the app: a lamp must wait until its tube is steady, or it flashes during a change. The gel shows pale
slime over gaps where the tube is cut, so the app draws the joined tube itself. Light painted by hand mostly fails,
so the switches paint exact strokes.

## What it does not show

- The walls and the light compute. Water poured into the dark channels would give the same table at once.
- In the sources that we found, nobody has shown yet that light cuts a tube between two foods of a living slime
  mold, and one study speaks against it (`SOURCES.md`, part 2). Heat did it.
- A lamp cannot switch the light of a next circuit. So there is no memory and no chain yet.

## The parts

| File                                                | What                                                                    |
| --------------------------------------------------- | ----------------------------------------------------------------------- |
| `SWITCH.md`, `CIRCUITS.md`, `SOURCES.md`            | the switch and its settings, the circuits and their counts, the sources |
| `circuit.ts`, `nets.ts`, `circuits.ts`, `ladder.ts` | channels, light and the reading of a lamp; the plans                    |
| `circuit.test.ts`, `circuits.test.ts`               | the reading, the tables without slime, the plans of the app             |
| `final.ts`, `go.sh`, `score.ts`                     | the counting runs of the switch                                         |
| `plans.ts`, `scenes.ts`, `count.sh`, `tally.ts`     | the counting runs of the circuits                                       |
| `run.gpu.test.ts`, `job.ts`, `jobs.ts`              | the runner in the real engine                                           |
| `check/`                                            | the second count                                                        |

The raw lists of results are not kept: the seeds stand in the scripts, and the longest list takes four minutes. For the
second count run `scenes.ts <folder>` first: it writes `circuits.json`, and `check/jobs.ts <folder>` reads it.
