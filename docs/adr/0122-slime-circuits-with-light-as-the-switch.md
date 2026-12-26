# 0122: Slime circuits with light as the switch

- Status: accepted. The owner asked on 2026-12-24 for concrete uses, for feedback as soon as something works (“a light
  goes on or the like”) and for more complex circuits. An agent decided the rest under the owner's delegation of
  2026-11-12.
- Date: 2026-12-24
- Extends [ADR 0121](0121-a-slime-gate-that-computes-by-growing.md) (the slime circuits),
  [ADR 0021](0021-links-carry-food-light-and-walls.md) (what a link holds) and
  [ADR 0050](0050-light-stops-growth.md) (a use of Light stops growth).
- Extended by [ADR 0123](0123-films-of-the-simulation.md) (2026-12-24): the names go with the controls; films with the lamps.
- Extended by [ADR 0132](0132-light-shuts-the-way.md) (2026-12-26): no slime gets through the light, what is cut off starves, new counts.
- The study, its counts and the sources: [research/light-circuits](../../research/light-circuits/README.md).

## Context

- The gate of ADR 0121 needs a new start and 8,000 steps for each input, and it cannot feed a next gate.
- A tube that fills a walled channel is a wire. Light over 44 cells of it breaks it after about 50 steps, and in the dark
  it heals after about 30. A lamp counts as on when an unbroken tube joins it to the start of the slime.
- All lamps right 100 steps after a change, in two counts that share no reader and no painter: stair light 80 of 80 and 48 of 48,
  two votes of three 160 of 160 and 96 of 96, half adder 79 of 80 and 48 of 48, two bits plus two bits 320 of 320 and
  191 of 192. WebGL2: 384 of 385 over five circuits, the full adder among them.
- **The walls and the light compute.** Water in the dark channels would give the same table at once.
- In the sources that we found, nobody has shown yet that light cuts a tube between two foods of a living slime mold. Heat does
  (arXiv:1512.02483).

## Options

1. **More gates of two colonies.** The slime itself decides, but a half adder failed (0 of 12 in one row).
2. **Light as the switch.** Fast, right and as large as one likes, but the slime is only the wire.
3. **Heat or a new rule as the switch.** Nearer to the experiments, but the engine has no heat, and light works without a
   change of a rule.

## Decision

Option 2, and every scene says what computes.

1. **Four scenes** in the group Slime circuits: Stair light, Two votes of three, One plus one, Adds 0 to 3. Not six: the
   full adder needs a lesson about adders, and three bits plus three bits has 46 patches, too many to read.
2. **The switches are toggles**, on the card, below the picture while the panel is closed, and as a tap on a patch. Light
   painted by hand mostly fails: the brush is too small.
3. **The state of the switches is the light on the ground.** The shapes of a scene hold the patches of both positions of each
   switch, and the edit list keeps the lit ones. A link has one bit per shape, so links and a reload keep the
   switches without a new format, and another position is no change of the scene. A switch that turns drops the erases and the
   light that the user drew over its patches. Before that an old erase lay over its new light, and the switch was dead. A
   patch whose light does not fit its switch says so, and so does the card.
4. **A switch replaces the edit list** (`Engine.swap()`): it erases the light that goes and paints the new list once. The run
   goes on, and the ground is that of a fresh load, byte for byte. After a hundred switches the list and the link are as
   short as before.
5. **The reading**: every 10 steps the app reads the trail of the strain (`Sim.strainTrail()`), only in these scenes, without a pass
   and without a change of state. A flood fill starts at the battery and goes over cells with a trail of at least 0.1 of deposit / decay. The study
   used 0.08; its second reader found lit lamps at 0.114 or more and dark ones at 0.084 or less.
   A cell without a trail never joins, also with a deposit of 0. The answer belongs to the scene and the row that were read:
   until the first reading of a new row the page says “?” and Switching, never the old sum.
6. **A lamp waits for 50 steady steps**, since cutting takes longer than healing, and a lamp would flash. At rest, 150 steps after
   the last switch, it follows two readings that agree. So a cut by hand puts it out.
   The wait shows: a pulse runs along the joined tube and is at the lamp when it goes on, and a lamp whose tube is cut shines at
   half strength until it goes off. Before that the tube and the lamp disagreed for a second without a word.
7. **The picture shows the flood fill**: the joined tube is bright, the cut-off part dark, a gap a bar of light. Over
   slime that still joins the bar is a veil with a blue rim, so one sees the light at the moment of the switch. It is a
   layer over the canvas, blurred and faded, and the look passes stay as they are. Above 150,000 cells it averages the grid
   down. Save PNG draws the layer, the lamps and the result into the file. The gel alone showed pale slime over 13 of 73 lit gaps
   where the tube was cut.
8. **A patch says what it waits for**: “needs A on” while it is lit, “A is on” in the dark. The study wrote
   “A on” on a lit patch, which means that A is off. A patch that is small on the screen has only the name of its switch, so that
   its light stays in view.
9. **The words**: Growing, Switching, Healing, Right, and Wrong after 500 steps without the right answer; Paused before an answer in a
   paused run. One line under the result says what to do until the first switch. “Light” means a patch, “lamp” the lamp. A row gets a tick when
   it was right once.
10. **The lamps of the Slime gate** glow by its own reading and rule (ADR 0121).
11. **The speed is 60 steps per second**: at 120 a person does not see the tube break.

## Consequences

- A switch gives its answer mostly in one to two seconds; the longest of 190 changes in the app took 282 steps, almost five seconds.
  The first growth takes 9 to 21 seconds.
- A cut across the tube puts the lamp out after about 20 steps, and it is on again within about 80. A brush of 18 often misses: the
  tube joins again before two readings see the gap. So the text asks for Brush 40 or more.
- When a flip drops an erase that lay over a wall, the wall comes back. Slime that grew through the hole stays behind the
  wall until a reload. Slime that a person painted on a patch goes with the flip.
- The reading copies the trail from the GPU six times a second. The page kept 58 to 60 frames per second at 1920 × 1200 on an M3 Pro.
  With a grid of 2048 × 1280 it kept 60, with 3072 × 1920 it fell to 50. The layouts are
  made for their own grids: on another grid the channels have other sizes, and nobody counted there.
- The rates hold for these layouts and settings. A change of growth, light or the sensors needs a new count.
- There is no memory and no chain: a lamp cannot switch the light of a next circuit. `TODO.md` has that, the full adder, and
  circuits that a person draws.
