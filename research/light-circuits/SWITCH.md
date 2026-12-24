# A slime tube as a wire, light as its switch

Date: 2026-12-24. Extended model, one agent per cell, no change of the engine, every setting on a slider step. A computer run, no living organism.

## Result

It works. A channel fills with slime from the battery to the lamp. Light on a piece of it breaks the tube after about 50 steps. Without the
light it is whole again after about 30 steps. The gate OR and AND of two colonies needs 8,000 steps and a new start for each input.

Second round (final settings), 10 changes of the light per run, 300 steps each:

| Run                                 | Right 100 steps after a change | Right from there on | The same at half the threshold |
| ----------------------------------- | ------------------------------ | ------------------- | ------------------------------ |
| Switch, scene, WebGPU, 20 seeds     | 200 of 200                     | 4,200 of 4,200      | 4,196 of 4,200                 |
| Switch, scene, WebGL2, 20 seeds     | 200 of 200                     | 4,200 of 4,200      | 4,196 of 4,200                 |
| Switch, 20 copies on one grid       | 200 of 200                     | 4,200 of 4,200      | 4,196 of 4,200                 |
| Corner, 20 copies                   | 200 of 200                     | 4,200 of 4,200      | 4,197 of 4,200                 |
| Junction of three, two lamps, 20    | 400 of 400                     | 8,400 of 8,400      | 8,387 of 8,400                 |
| Two ways side by side (OR), 20      | 200 of 200                     | 4,200 of 4,200      | 4,195 of 4,200                 |
| Two switches in a row (AND), 20     | 200 of 200                     | 4,200 of 4,200      | 4,200 of 4,200                 |
| Stair light (XOR), 20               | 200 of 200                     | 4,200 of 4,200      | 4,192 of 4,200                 |
| Stair light, scene, WebGPU, 5 seeds | 50 of 50                       | 1,050 of 1,050      | 1,050 of 1,050                 |

The readings of one run follow each other every 10 steps, so they are not independent. The changes are: 0 wrong of 200 still allows a true
error of about 1.5 % per change (95 %).

**Times in steps** (switch, WebGPU; middle, 95 %, longest):

| What                                         | Middle | 95 % | Longest |
| -------------------------------------------- | ------ | ---- | ------- |
| First growth, 120 cells from battery to lamp | 170    | 210  | 210     |
| Light on until the lamp is off               | 50     | 60   | 90      |
| Light off until the lamp is on               | 30     | 50   | 50      |

These hold in every shape: longest 100 to off and 60 to on. The time of a change does not grow with the circuit, since only the slime under
the light changes. The first growth does: up to 340 at a corner, 400 with two ways, 510 to both lamps of the junction. A setting with a slower first growth
once left an arm empty at step 700, so wait until all lamps that should be on are on before a user plays, or start with 1,000 steps.
At a Speed of 120 steps a second a change takes less than half a second. A lower Speed (30 to 60) lets a viewer see the tube break.

## Settings

`final.ts` writes all of them to `switch.json`, with the shapes of the scene, and the strokes of the light. Against the defaults of the app:

| Setting                 | Value     | Setting            | Value                     |
| ----------------------- | --------- | ------------------ | ------------------------- |
| One agent per cell      | on        | Growth             | on, every 3 steps, 9 x 9  |
| Growth minimum, maximum | 2, 20     | Shrinkage          | every 2 steps, 5 x 5      |
| Shrink minimum, maximum | 2, 9      | Random shrinkage   | 0.002                     |
| Sensor angle            | 30        | Sensor offset      | 10                        |
| Rotation angle          | 45        | Step size          | 1                         |
| Deposit                 | 1         | Decay              | 0.05                      |
| Light avoidance         | 2         | Light strength     | 0.5                       |
| Light stops growth      | 1         | Scent decay        | 0.1                       |
| Food strength           | 0.2       | Food attraction    | 1                         |
| Density, capacity       | 0.01, 0.4 | Flow, slime, cover | off (they change nothing) |

**Sizes in cells.** Channel 22 wide between the middles of its walls (wall radius 2.75, so about 16 open). Light 44 long. Food radius 5.
The lattice of the switch is 152 x 32.

**The stroke of the light** has the radius 13.75: it covers the ground beside the walls and ends inside them. A light as wide as the channel
does not work: its rim is dark, and the slime creeps along the wall. **The eraser** must be thinner (radius 8.15) and longer, or it takes the walls
too: `eraser()` in `circuit.ts`. A test checks that it takes all light and no wall and no food. A light leaves its byte on wall cells; that does nothing.

## The reading rule

`lampsOn()` in `circuit.ts`, tested in `circuit.test.ts`. A cell is good when the trail of the strain is at least 0.08 x deposit / decay, here 1.6.
From the disc of the battery it walks over good cells, side by side only. A lamp whose disc it reaches is on. It asks no light and no switch. What the lamps
_should_ show is `wanted()`: the same walk over open ground without the lit patches. So every circuit brings its own truth table.

## Why it breaks and heals

- Light stops births on lit cells. Slime there only gets less: it leaves, and lone agents die (Shrink minimum 2).
- The repellent of the light drives agents out and holds the ends back.
- Without light the two ends grow together. The channel is full of slime, so nothing has to find a way.
- **Both parts are needed.** Without the stop of births the tube never breaks (0 of 36). Without the repellent it breaks late or not (13 of 36 never).
- The food does little: without any food the switch is right 72 of 72. The slime fills the channels by growth. The battery
  is the place where it starts, not a source of energy, and a piece that is cut off lives on.

## What changes the result

12 copies on one grid, 6 changes, one thing changed. "Right" is 100 steps after a change, "half" all readings from there on at half the threshold.

| Change                                          | Right    | Half     | Note                                             |
| ----------------------------------------------- | -------- | -------- | ------------------------------------------------ |
| Width 14                                        | 62 of 72 | 85 %     | 2 of 12 do not get across in 700 steps           |
| Width 16                                        | 72 of 72 | 87 %     |                                                  |
| Width 18, 20, 24                                | 72 of 72 | >= 97 %  |                                                  |
| Width 26, 30                                    | 72 of 72 | 50 %     | threads stay in the light; 30: slow first growth |
| Light 18 long                                   | 60 of 72 | 50 %     | too short                                        |
| Light 24, 32 long                               | 72 of 72 | 58, 90 % | threads in the picture                           |
| Light 38, 56 long                               | 72 of 72 | >= 99 %  |                                                  |
| Sensor offset 7                                 | 72 of 72 | 89 %     | first growth slow, 1 of 12 not there             |
| Sensor offset 13                                | 71 of 72 | 94 %     |                                                  |
| Shrink minimum 1                                | 45 of 72 | 50 %     | does not break                                   |
| Shrink minimum 3                                | 47 of 72 | 95 %     | heals slowly, up to 210                          |
| Shrink maximum 8                                | 72 of 72 | 100 %    | but in the stair light 92 % (first round)        |
| Shrink maximum 10                               | 69 of 72 | 97 %     | breaks slowly, up to 120                         |
| Growth minimum 4, maximum 12                    | 72 of 72 | >= 99 %  |                                                  |
| Food 0 or 0.5, covered food, Random shrinkage 0 | 72 of 72 | >= 99 %  |                                                  |
| Flow on, flow and slime on (6 seeds)            | 36 of 36 | 100 %    | another picture: darker tubes                    |
| Light held for 3,000 steps                      | all      | 100 %    | stays broken, heals after                        |

- **The rules of stage 4** (territory): the colony did not reach the lamp (3 of 3, first settings). Leave them off.
- **Two colonies** (the second one starts on the lamp, 6 seeds): bad. 21 of 36 right when they flee each other, 24 of 36 when they follow each other.
  They share the channel or stop each other. Use one strain.
- **Two ways side by side:** the slime keeps both, always. It does not choose the shorter one, as it has no reason to save.
- **How tight a circuit may be** (all 72 of 72): lights in a row 36 apart from middle to middle, a light 24 from the middle of a junction, two ways
  28 apart. More room looks better: at 36 the two lights run into one.

## Limits, said plainly

- **The logic is in the wiring and the light, not in the slime.** The slime is the wire that breaks and heals. A path over dark ground gives the same
  answer without slime (`wanted()`).
- **The picture and the lamp can differ.** The gel view draws thin threads that lie below the threshold. In the four pictures of the stair light one of
  six gaps still seems to hold a thread. Mark the joined slime in the view, or a viewer will doubt the lamp.
- **Against the organism:** that the plasmodium avoids light and that tubes heal is true to it. That a lit tube breaks within seconds and that the slime fills every
  channel evenly is not: a living one is slow, thins out, and may keep a tube through light. It needs no other switch: walls or electrodes were not tried, because light works.
- The settings come from a random search (about 640 settings in four rounds, 4 or 6 copies each) and were then set by hand.

## Files

- `circuit.ts`: a circuit as data, `build()` for a net of nodes and wires with labels (`x`, `!x`), the light, the eraser, the reading.
- `nets.ts`: corner, junction, OR, AND, stair light as examples of `build()`.
- `jobs.ts`: the settings. `final.ts <folder>`: the counting jobs and `switch.json`.
- `go.sh <jobs.json> <folder>`: runs a list; `score.ts` counts. The scripts of the search and of the table above are not kept.

`node --import ./research/flow/register.mjs research/light-circuits/final.ts <folder>` writes the jobs; the 20 seeds of the switch run in 20 seconds.

## Bars, written before the counting runs

- Reading: a lamp is on when cells with a trail of at least 0.08 × deposit / decay join the disc of the battery to the disc of the lamp, over the
  sides of the cells.
- Waiting time: 100 steps after a change of the light. Hold: 300 steps per change. First growth: 700 steps.
- The switch, run as a scene of the app (Engine.load(), Light tool, eraser), WebGPU, 20 new seeds (9001 to 9020), 10 changes each: at least
  97 % of the 200 readings at step 100 after a change are right, and at least 97 % of all readings from there to the next change.
- The same bar for WebGL2 (20 seeds, 9101 to 9120) and for each shape (corner, junction, two ways side by side, two switches in a row, the stair
  light; 20 copies on one grid). These are extra: they do not decide on the switch.

## Second round, bars written before it

Round 1 passed every bar, but in the picture of the stair light thin threads of slime still crossed the lit gaps. So the light gets longer
(44 instead of 32 cells) and the sensors reach 10 instead of 9 cells. New seeds (8001 on). The bars stay, and one is new: read at half the
threshold (0.04), at least 97 % of the readings from step 100 on are right too. So the picture and the lamp must agree.

Round 1 (light 32 long, sensor offset 9): switch 200 of 200 on WebGPU and on WebGL2, stair light 199 of 200, all others without an error. One arm of
40 of the junction was still empty at step 700.
