# A light switch that lets nothing through

Dates: 2026-12-25 (the study) and 2026-12-26 (the build). A computer run, no living organism. The decision is
[ADR 0132](../../docs/adr/0132-light-shuts-the-way.md), the rules in force are 7.9 and 8.8 of
[docs/model.md](../../docs/model.md).

## The story

The owner saw it in the four scenes of ADR 0122: the lamp stays off, but gel lies behind the lit switch, and in the style
Agents only one sees agents walk through the light. He is right. Three things come together:

1. **Agents walk through the light.** Light stops births and pushes agents away at its edge. No rule stops a move. In a
   patch of 44 cells about 60 agents of the Stair light are in the light at any time, and one gets through about every 100 steps.
2. **One is enough.** It divides behind the light and fills the channel there.
3. **What is cut off lives for ever.** Without the flow nothing starves.

The lamps were right all the same, because the reading asks only for an unbroken tube.

**The cure** needs two rules. Light becomes a door: no agent goes in, and one that is inside when it lights up dies. And
plasm with no way to the battery starves. No setting of the app before did either.

**One rule for the supply.** The first form of the study counted the hunger in the memory of the flow. A second study, of
joined worlds, needed the same thing in another form. One rule serves both: every cell knows how much of its way to
the next food is left, and plasm with nothing left starves. That form was built.

**Built and counted again** in the real app, with new seeds, on both backends: nothing in the light, nothing passed, and
what is cut off is gone after 400 steps at the longest.

**The price**: a lamp needs longer once the slime behind its switch is dead, because the slime must grow back to it: up to 300 steps
in most rows, and 570 at the longest.

## The fault in numbers

The app before ADR 0132, WebGPU, 2 seeds per scene (3 runs for Adds 0 to 3). The counts of agents swing by a third from step to
step, because growth and shrinkage run at different steps.

| Scene              | Most agents in the light | Passed through | Alive behind, end of a long hold |
| ------------------ | ------------------------ | -------------- | -------------------------------- |
| Stair light        | 100                      | 215 in 19,800  | 116 to 791                       |
| Two votes of three | 224                      | 281 in 27,000  | up to 1,516                      |
| One plus one       | 140                      | 158 in 15,000  | 273 to 1,278                     |
| Adds 0 to 3        | 433                      | 644 in 16,900  | 2,925 to 4,430                   |

"Passed": went in on one side of a lit patch and out on the other, followed by the id of the agent, in so many steps.
"In the light": from 100 steps after a change on. "Behind": dark cells of the channels that no dark way joins to the battery.

## What was tried (Stair light, all four positions, 2 seeds)

| Way                                                             | In the light | Passed    | Cut-off part             | Lamp                                    |
| --------------------------------------------------------------- | ------------ | --------- | ------------------------ | --------------------------------------- |
| Today                                                           | about 60     | 97, 118   | lives on                 | right, at most 100 steps                |
| Settings: farther scent, weaker own trail, less deposit         | 54 to 66     | 73 to 103 | lives on                 | right                                   |
| Settings: Shrink minimum 3                                      | 0            | 0         | lives on                 | never on: the wire itself breaks        |
| Settings: flow and slime of the Foraging maze                   | about 50     | 63, 71    | lives on                 | later than 300 steps in 5 of 24 changes |
| Death in the light, 5 % per step                                | 27 to 29     | 1, 5      | lives on                 | right                                   |
| Death in the light, 20 % or 100 %                               | 10 or 1      | 0         | lives on                 | right                                   |
| Door                                                            | 0            | 0         | lives on                 | right, at most 120 steps                |
| Door, flow and slime of the Foraging maze                       | 0            | 0         | shrinks, seldom gone     | wrong for a whole hold in 6 of 24       |
| Door, flow, ground opens soon, battery feeds, growth every step | 0            | 0         | lives on its lamp        | right, at most 100 steps                |
| **Door and supply**                                             | **0**        | **0**     | **gone after about 950** | right, at most 110, or 450 after a rest |
| **The same, growth every step (the proposal)**                  | **0**        | **0**     | **gone after about 950** | right, at most 100, or 270 after a rest |

- **Settings alone do not do it.** Light strength, Light avoidance and Light stops growth are at the end of their sliders.
- **Walls in place of the light** (no new rule) work as the door does. But then it is no light any more, and the cut-off part lives on (one seed; read from the fast healing, not counted).
- **The door alone** cures the leak. It is one small rule. What is cut off lives on: the gel behind the switch stays.
- **Why the normal flow does not do it.** It needs two foods that a tube joins. When the switch cuts the tube, no flux runs on
  either side, so the side of the battery starves too, and its ground stays closed for 160,000 steps. With Slime life time at 1
  hour it opens after 1,115 steps. In front of a closed switch the tube is a dead end, and dead ends starve: that is the point of
  the flow in a maze, and it is wrong for a wire that must be ready.
- **The other choice.** The row with “ground opens soon” looks most like the real slime mold: one thick tube between battery and lamp. It needs
  the door, a battery that never starves, and starved ground that opens after 200 steps. The lamp was fast in all 24 changes. But the
  cut-off part lives on at its lamp, 1,300 agents after 3,000 steps. Measured in one scene with 2 seeds only.

## The two forms of the supply

- **Hunger in the memory of the flow** (`supply0`, `every1`). A tube on a food has D = 0.5, any other tube cell the most D of
  itself and its four neighbours less 0.5 / 900. Cut-off plasm was gone after about 950 steps, 1,140 at the longest. It
  changes what D means, so a scene could have this rule or the flow, not both.
- **A supply of its own** (`final`, `finalhalf`; `one-rule.ts`). The supply R goes 3 cells per step and falls by 3 / reach
  per hop, faster on thin trail. It lies in a free lane of the flow memory, so the flow stays as it is. Cut-off
  plasm was gone after 740 steps at the longest. **This one was built.**
- **The limit for thin trail is 0.4 of a full tube.** In the Stair light 0, 0.2, 0.4 and 0.6 gave the same (`onethin`, 2 seeds each):
  cut-off plasm gone after 660 to 740 steps, all lamps right within 270. The study of the joined worlds needs the 0.4.
- **Why a full tube at 0.5 in these scenes.** The wire is thin when it grows back. With 1 the lamps wait longer: in Adds 0
  to 3 after a long hold 15 of 32 rows were right within 300 steps, longest 650, against 24 of 32 and 530 (`builtfull`, seeds 15
  and 16, WebGPU).

## What the build found

- **The free lane must tell “cut off” from “not written yet”.** The study wrote −R, and 0 stood for both. A user who turns
  the rule on in a running scene would have starved the whole colony. The app writes −1 − R.
- **The supply jumped over a thin line of light.** A hop is 3 cells wide, and the study asked only for walls between. The
  patches of the scenes are 44 cells long, so it did not show. In the app a lit cell stops the supply too.
- **A long step needs no new clearance map.** The move walks every cell on its way while the rule is on.
- **A reach of 1,800 is too long for the eye.** The slime behind a closed switch lived on for 9 seconds at full strength, and then all of it
  died within 2. The scenes have 900 now. The table is in the ADR (`builtreach`). The wait after a rest is not clearly
  longer (24, 27 and 27 of 32 rows within 300 steps at 900, 1,200 and 1,800): there the channel is empty with every reach. Quick flips are slower,
  since the slime is gone sooner.
- **A lamp must not be a food.** Else the part that is cut off lives on at its lamp. Old links keep their foods.

## The counts of the build

`built` and `builtgl` in `jobs.ts`: WebGPU with the seeds 15 to 18, WebGL2 with 23 and 24, reach 900. Every row was held 300 steps and
later 1,200, in the Stair light also 3,000. “Within” counts the steps from the switch to the last wrong lamp. “Cut short”: the row was
held 300 steps and ended before all its lamps were right.

| Scene              | Rows | Lamps right within 150 | Within 300 | Cut short | Longest | First growth |
| ------------------ | ---- | ---------------------- | ---------- | --------- | ------- | ------------ |
| Stair light        | 108  | 54                     | 108        | 0         | 300     | 330 to 390   |
| Two votes of three | 96   | 69                     | 92         | 3         | 350     | 370 to 430   |
| One plus one       | 48   | 21                     | 47         | 0         | 310     | 370 to 390   |
| Adds 0 to 3        | 192  | 61                     | 135        | 24        | 570     | 610 to 670   |

- **0 agents in the light and 0 passed** in all 444 rows, from 100 steps after a switch on. **0 agents behind a switch** at the end of
  every long hold. No lamp was wrong at the end of a long hold.
- The card never said Right too early: after its first Right no lamp was wrong again in its row.
- What is cut off is gone after 230 to 400 steps, mostly after about 350. So a row of 300 steps often starts from an empty channel.
- An independent count with the mouse in the app (reach 1,800, seeds 31 to 33 on WebGPU, 41 and 42 on WebGL2, 340 flips, holds from 10 to 1,200 steps) found the
  same: nothing in the light, and the card never said Right with a wrong lamp.
- **A cut by hand** (`builtcut`, radius 20): the lamp goes off after 40 steps and is on again after 70, in 32 of 32 cuts. A cut over the
  battery harms nothing: the colony covers it again within 100 steps.

## Against the organism

- **It flees light** (`docs/fidelity.md`, row 13; Tsuda et al. 2012; Tero et al. 2010). **Light harms it**: a part lit with strong
  blue light was empty after about 70 minutes (Chen and Alim 2023), and without a way out the body breaks into pieces
  (Kakiuchi 2001, an abstract). `research/light-circuits/SOURCES.md`, part 2, has both.
- **The door goes further than that.** Nakagaki et al. (2007) saw a main tube between two foods stay in light of up to 95,000 lux. So
  the door is a rule of this app. The help text and `docs/fidelity.md` must say so.
- **Starving when cut off** is true in its direction, but not in its time: 350 steps are 12 minutes in the scale of the flow, and a real piece lives
  for days, longer on an oat flake. So the lamps must be no food in these scenes.

## Files

`bash research/switches/go.sh <list>` runs a list of `jobs.ts`; `sum.ts <way>` gives the counts per scene, `gone.ts` the time until the cut-off part
is gone, `show.sh <run>` one run, `filled.ts` the share of full channels, `sheet.ts` the pictures.

- The lists of the build: `built`, `builtgl`, `builtcut`, `builtfull`, `builtreach`. They run the app as it is.
- The lists of the study: `one`, `two`, `hunger`, `supply`, `tube`, `mark`, `others`, `last`, `growth`, `proposal`, `large`, `fastflow`, and `onefinal-final`,
  `onefinal-finalhalf` for the one rule. They patch the shaders (`rules.ts`, `one-rule.ts`) and the settings of the app before ADR 0132. **They run at
  commit 00192cd only**: later the shaders have the rules, and the patches do not fit. `hunger` ran with an older form of the supply, before new
  cells took the memory of their neighbours.
- The logs are not in the repository.
