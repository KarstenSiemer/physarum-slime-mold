# 0118: Presets of single strains, and four strains are enough

- Status: accepted. The owner decided on 2026-12-23 that four strains are enough for now, and asked for presets of single
  strains. An agent decided all else under the owner's delegation of 2026-11-12.
- Date: 2026-12-24
- Extends [ADR 0006](0006-strains-and-attraction-matrix.md) (Add strain, and the buttons of its matrix),
  [ADR 0022](0022-jones-and-extended-model.md) (the panel of the extended model) and
  [ADR 0115](0115-both-worlds-stay.md) (each world has presets of its own).
- Extended by [ADR 0125](0125-a-choice-of-scenes-with-pictures.md) (2026-12-25): the Whirls of one agent per cell are now
  called Turning pads.
- Extended by [ADR 0138](0138-one-default-model-and-versions-of-a-scene.md) (2026-12-27): the model Slime mold offers no presets.
- The runs, the relations of every pair and what failed: [research/strains](../../research/strains/RESULT.md).

## Context

- The owner wrote: a new strain is a copy of the first one, and it is very hard to set it so that something cool comes
  out. The owner wants presets of single strains that look great and act on each other, in both worlds, in the panel.
- A copy has the character of strain A and takes half of the agents. Two equal strains that flee each other share the
  same veins and end as thin grey threads, also when both keep all their agents.
- Trails differ much in strength between strains, and a weight multiplies the raw trail. So one weight means little
  between two strains whose trails differ 70 times.
- The buttons at the matrix set the own weight to 1, so a strain that flees its own trail lost its spots. With two
  strains, Chase did the same as Merge.

## Options

1. **Whole scenes with several strains.** They look good at once, but the owner cannot put strains together.
2. **A menu that sets the numbers of a strain and no more.** The new strain drowns or vanishes: its trail is too strong or
   too weak, and it takes the agents of the others.
3. **Presets that fit themselves into the scene**: their own agents, the trail level of the scene, tested weights.
4. **More than four strains.** Four numbers fit one texel, so a sensor reads all trails at once. Eight need a second
   texel: a step takes an estimated 1.3 to 1.75 times as long on WebGPU. And more strains do not help a strain that is
   hard to set ([MORE-STRAINS.md](../../research/strains/MORE-STRAINS.md)).

## Decision

Option 3, and four strains stay the limit. The code is `src/model/strain-presets.ts`; the panel only calls it.

1. **10 presets for shared cells and 11 for one agent per cell**, chosen by eye from 484 runs. Each has a name, one
   sentence and its source. A card and Add strain offer those of the world that runs. The Jones model has none. With
   growth only the four that were good there show. Closed rim is not offered beside a strain that holds it: two of them end
   as dull dots.
2. **The trail level.** An agent only compares its sensors, so Deposit, Thick trail, Food attraction and Light avoidance can
   move together without a change of the look. A new strain takes the level of strain A: from its preset, else by the
   formula of `heldTrail()` for the step order that runs. In shared cells without a Crowd limit the formula fails (1 for
   Dunes, where 75 to 180 was measured), so there the stored level counts. So it does for the only strain. Deposit ends at
   50, so in a scene that senses first Whirls reach 47 % of the stored level, Wild scouts 75 % and Cables 95 %. All four
   settings stop there together.
3. **The amount.** A preset brings its agents per cell on top. The sum is at most 4,194,304 agents in shared cells (what
   WebGL2 holds, on both backends, so that a link runs the same) and 0.35 per cell with one agent per cell (a guess). It
   also stops where the memory would lower the grid. A scene that runs more already keeps its number. Above the limit all
   strains shrink by one factor, and a notice says so. With growth the rule sets the size, so the amount stays.
4. **A strain with a preset keeps its own amount, whichever strain goes.** Its agents go with it, and the others get back
   what a cut took. The strains of the scene and the copies share one pool: a copy takes a part of it, and gives it back
   when it goes or gets a preset.
5. **The relation** is that of the tested pair with strain A of the scene, else **Lodger**: the new strain flees the
   others (−1.5) and they do not notice it (0), so it lives in their holes. This was clear in the most scenes. A new
   strain has the same relation to every other strain; the weights between those stay.
6. **A pick on a card** keeps the color and the letter. On an added strain it also sets the relation of the new preset,
   while the weights are still those that the app chose. Without that, Coral in place of Soft net kept its Rivals and
   turned to grey threads. Weights that the user set stay. When strain A is no longer that of the scene, the relations go
   to Lodger, and back with it. Every pick starts the run again, because many looks are an event after the start. The
   preset that a strain holds already changes nothing. The preset that a strain had in the scene gives back the scene's
   numbers and agents.
7. **The start.** From one spot (Center spot, One colony each) two cases fail: Whirls as the only strain of shared cells,
   and all presets with one agent per cell, alone or added. A spot holds few agents there, and they block each other: a
   still disc. These presets stand in a group that says so, and the pick sets Mixed everywhere, with a notice. The next
   pick that works from a spot gives the start of before back. Thick star shrinks alone, so it shows only beside another
   strain.
8. **The switch One agent per cell.** Presets of shared cells bring less than 1 agent per cell, and that still jams with
   the rule. So the switch gives them Jones' 0.15 too, as it does from 1 upward (ADR 0063), and gives the amount back when
   it goes off. A notice says that the presets on the cards belong to the other world. A strain that is still set for
   shared cells makes only grains under the rule, and every preset beside it looks like dust. The list of Add strain says
   so, and asks for a preset on that card first.
9. **The buttons at the matrix** never change an own weight. Chase of two strains is A on B +1.2 and B on A −1.5. New
   are Neighbours (−0.3) and Lodger, as both were tested. Rivals, Ignore and Merge stay.
10. **The name of a preset is found by its numbers.** So a scene, a link and a strain set by hand show it, and no format
    of a link changes. A strain that matches none shows "Own settings". The weights on food and light are free.
11. **A list of buttons with a sentence each**, and no native select: its options cannot hold the sentence, and the name
    alone says little.
12. A new strain gets a color that no other strain has. Before, it could get the color of another one after a removal.

## Consequences

- No scene, no engine file and no link format changes.
- A preset costs time per step: Closed rim with a second strain runs up to 4.2 million agents in place of 2.8.
- A link does not hold which strain brought agents, what a cut took, which relation the app chose or which start a preset
  replaced. The page address is a link, so this also holds for a reload. The app works it out from the numbers of the
  presets and of the scene. This fails when the user also changed an amount by hand: the others then keep their cut
  amount after a removal.
- A preset that we improve later does not change a link. The link keeps its numbers, and the card says "Own settings".
- A pick overwrites the numbers that the user set, and there is no undo yet (TODO.md).
- Chase with Closed rim and Soft net turns to grey crumbs at step 4,000. The button stays: it only sets weights,
  and no better numbers for a chase were searched.

## Not tested

The full list is in RESULT.md. The most important: most pairs have one seed, several presets together were not searched,
and the long runs were on WebGPU only.
