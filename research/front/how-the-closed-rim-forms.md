# How the closed rim forms, and what each rule gives

This page tells the story of the study of 2026-12-21. The decision is
[ADR 0108](../../docs/adr/0108-rules-by-the-trail-for-a-closed-rim.md). The numbers are in
[margin-rules-numbers.md](margin-rules-numbers.md). The levers are in [margin-rules.ts](margin-rules.ts). The commands
are in [README.md](README.md), The study of the closed rim.

**In one sentence:** agents that share cells, creep on thin trail and run and look far on thick trail build a round
colony with thick tubes, large holes and a rim of filled heads, if they read the trail a few cells ahead and a crowd in
one cell leaves little more trail than a few agents do.

## The aim

The owner gave a video of a simulation. It is not in this repository. It comes from Reddit (2022), and its code was
never published ([36-points-test.md](36-points-test.md)). It shows the window of a program. A full disc opens into a net. Thick tubes run through it with large holes between them, single bright
points lie in the holes, and the tubes end in filled fans. The fans join to a closed rim with a sharp, lobed edge.

The video is no picture of the organism. So this study asks for a look, and it says nothing about _Physarum_.

## What we tried, in order

1. **The rules of the growth front** (Crown of veins, one agent per cell). 40 changes, most with 2 seeds: the sinks,
   the drift, the births, the memory of the tubes, the speed of the front, a cap of the trail. The sheet behind the
   rim stayed 8.5 to 19 cells deep at step 16,000 (12.5 to 13.9 without a change). This leaves out a drift of 0 and a
   push of 2 and 4 times, which break the colony or fill the box. No change gave a thin margin with many fine veins.
   So we left this path.
2. **Agents that share cells, with fixed settings and a cap of the trail.** They gave a net or a cloud, with no fans.
3. **Sensors and steps that grow with the trail** (lists v to z). An agent reads the trail in its own cell. On thin
   trail it looks near and creeps, on thick trail it looks far and runs. Now thick tubes feed fans at their ends. With
   more agents, all trail went into a few tubes. The deposit by the root of the count ended that.
4. **A finer grid, uneven steps and powers of the trail** (aa to ee). 2,048 × 2,048 cells gave a closed film with a
   fine mesh, but its edge was dim and its holes were small.
5. **Random searches** (ra, rb, rc). We drew 196 sets of values. rb added the look ahead: an agent reads the trail some
   cells ahead of itself, so it slows before it leaves its tube.
6. **Checks** (rd, ab, fi). We ran six good sets again with a second seed, left out one rule at a time, and ran four
   simple forms with 3 seeds.
7. **The rules in the app.** All runs up to here used levers that rewrite the shaders, on WebGPU only. Then the rules
   came into the app on a branch of their own, as settings on both backends. There we left out the look ahead alone,
   compared the backends, looked at the four styles and ran one colony to step 16,000.

## What gives which part of the picture

ADR 0109 (pull request #208) gave each strain six settings: Extra sensor distance, Extra step, Thick trail, Look ahead,
Uneven steps and Crowd limit. The scene Closed rim sets all six for its one strain. They are easy to miss: they stand
under More settings of the strain card, and only while agents share cells (`SHARED` in `src/ui/StrainCard.svelte`).
Thick trail and Look ahead show only while Extra sensor distance or Extra step is above 0. The scene switches nothing
on: the extended model, and One agent per cell off, are the defaults. Learn, Details of the scene, lists the values.

The study found the parts of the picture with its levers (form A). The column of the setting gives the name in the app
and the value in the scene Closed rim.

| Part of the picture                             | What gives it                                                    | The setting (Closed rim)                 | How sure                                             |
| ----------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------- |
| Fans at the ends of the tubes                   | Steps and sensors that grow with the trail                       | Extra step 4.7, Extra sensor distance 30 | 1 seed, one rule left out (list z)                   |
| An even net out to the rim                      | The deposit by the root of the count                             | Crowd limit 64                           | 2 seeds, 1 start (see below): the score and by eye   |
| A round colony, not a diamond                   | Steps of uneven length                                           | Uneven steps 0.7                         | 2 seeds, 2 starts: by eye                            |
| Filled heads, a sharp edge, points in the holes | The look ahead                                                   | Look ahead 5                             | 3 seeds, left out alone: score (400, 700) and by eye |
| Slow and even growth                            | The look ahead                                                   | Look ahead 5                             | The same runs: the size of the colony at equal steps |
| A sharp mesh                                    | One blur pass and Sensor distance 1 to 2 on ground without trail | Diffusion passes 1, Sensor distance 1    | By eye, 1 seed                                       |

What the settings do (`docs/model.md` 6.12 and 7.8). "Trail" is the trail of the agent's own strain. k is the trail at
a point Look ahead cells in front of the agent over Thick trail (30), at most 1.

- **Extra sensor distance**: the sensors lie farther ahead on thick trail, by the cube of k.
- **Extra step**: the step is longer on thick trail, by k. An agent creeps at the edge (0.3 cells) and runs in a tube
  (5 cells).
- **Thick trail**: the trail at which the two extras act in full. It sets the scale of the other rules.
- **Look ahead**: k is read 5 cells ahead, so an agent slows down before its tube ends.
- **Uneven steps**: each step is up to 70 % shorter or longer, at random.
- **Crowd limit**: the n agents of a strain that move into one cell in a step lay the deposit of √n agents, and of at
  most √64 = 8.

The rules alone do not give the rim. The values matter too, chosen by eye: 1.2 agents per cell, a Rotation angle of 35°
just below the Sensor angle of 37°, a Random turn of 0.06 and a Decay of 0.3. A lattice of 1,536 × 1,536 cells gives the
rim room to grow (ADR 0110, ADR 0111).

### Why only where agents share cells

- **The gate.** The rules run only in the extended model without One agent per cell (`sharesCells()` in
  `src/model/params.ts`). The agent pass gets the lines of the rules only in `advance`, never in `claim`
  (`src/engine/sim.ts`). For the rules of thick trail and uneven steps this is a choice: they would need the same k in
  the claims and in the rules of growth, and no run tested that (ADR 0109, point 2).
- **The Crowd limit cannot act there.** With One agent per cell, n is 0 or 1 in every cell, and the root of 1 is 1
  (`laid` in `diffuse.wgsl`, `docs/model.md` 6.12). This follows from the code.
- **In thick plasm the trail of a cell is thin there (measured 2026-12-22, a copy on the CPU).** The scene needs a trail
  that is thickest in the thick tubes: agents run there, and creep in the thin net. In the scene the median trail of a
  cell is 38 in thick plasm and 13 in the net (3 seeds). With the rule a blocked agent lays no trail (`docs/model.md`
  7.5), and in thick plasm most agents are blocked. So the order turns: 2.6 in thick plasm and 6.1 in the net with moves
  at once, as in the app, and 3.5 and 6.6 with moves one after the other (3 seeds each, Thick trail 3.75). In a test
  where a blocked agent lays its trail too, it turns back, to 15.5 and 7.7 at once and 15.8 and 7.6 one after the other
  (3 seeds each, the same start). That alone gives no heads: the plasm becomes a thick sheet with round holes.
  [research/worlds](../worlds/README.md) has the runs (ADR 0115).
- **The trail also has a ceiling there (computed), but that is not the cause.** With the rule an agent may claim only a
  cell that was empty at the start of the step (`docs/model.md` 7.6), so a cell gets at most one deposit in a step. The
  trail of a cell then never passes Deposit / Decay, 5 / 0.3 ≈ 17, under the Thick trail of 30 (the sums of
  `docs/model.md` 6.2). k stays at 0.56 or less: at most 5.1 more cells of sensor distance and 2.6 more cells of step.
  With shared cells and a Crowd limit of 64 the trail can reach 5 · 8 / 0.3 ≈ 133. A lower Thick trail lifts k, but the
  scene still fails: with 3.75 there are 0 to 0.8 heads per 1,000 cells of rim at step 1,000 (two starts, 3 seeds each,
  moves one after the other), against 9.7 to 13.4 in the scene (4 seeds).
- **The scene needs more agents than cells.** It has 1.2 agents per cell. With the rule the most is 1 (`constrain()`),
  and at 1 no agent can move (the help of One agent per cell). Fewer agents give a thinner rim: at step 1,500 the lit
  share of the outer band is 0.14 with 0.3 agents per cell and 0.25 with 1.2 (ADR 0111, 2 seeds each).
- **The heads are not jams (measured 2026-12-22).** This page first said that they most likely are, without a count. At
  step 1,000 a head, a wide part at most 40 cells behind the rim, holds 6.2 to 7.2 agents per cell. The tubes 70 to 120
  cells behind the rim hold 11.2 to 11.8 (4 seeds). The agents run at 4.7 cells per step in the heads and at 4.9 in the
  tubes (3 seeds). They slow down only in the outer 8 cells of a head, and there the agents are fewest. In 2 of the 3
  seeds a small pile lies about 25 cells behind the edge, but the agents run there at full speed.

The price: `constrain()` turns growth, the births of agents, off without One agent per cell. That is an assumption that
nobody tested in the app (ADR 0025, ADR 0115), not a law. In the copy on the CPU births everywhere keep the look. A gain
for the rim is not shown: at step 2,500 the outer band has 2.77 agents per occupied cell with births and 2.68 without,
and 1.57 against 1.28 per cell of ground (1 seed, and the colony with births is a little smaller). Births only at the
edge are not tested ([TODO.md](../../TODO.md)).

The root was left out in two starts, rc-12 and rc-57, and the net got worse in both. But rc-57 lost its cap too, so only
rc-12 tests the root alone. The form z-d of the list z has no cap, and without the root all its trail goes into a few
loops (by eye, 1 seed).

The form that we took, "A", in the words of the settings: Sensor distance 1.5 and 30 cells more by the cube of the
trail share, a step of 0.45 cells and 4.55 more by the plain share, Thick trail 40, Look ahead 4 cells, Uneven steps
0.5, Crowd limit 16. The ADR holds the reasons.

## What the look ahead does

We ran form A in the app with a look ahead of 4 cells and of 0, 3 seeds each. The total of the score at steps 400 and
700 is 1.31 to 1.53 with it and 1.98 to 2.08 without it. The gap is far larger than the spread of the seeds. Without
it we see, at step 1,000:

- The thick tubes stay in the middle. A wide fringe of fine, pale net lies around them, and its edge is dim and frayed.
- There are no heads at the rim and no points in the holes.
- The colony is lopsided and much larger: 24.4 to 25.5 % of the cells hold trail (above 0.5), against 12.5 to 12.7 %.

This list is by eye, apart from the size. The score does not show the heads at step 1,000: there the group of the fans
is 2.93 with the look ahead and 2.77 without it. But the runs without it are past the sizes that the score covers.

So the look ahead is a rule of the form, and not a detail. Too much of it stops the colony (next part).

## What failed

- **A cap of the trail.** In one start it never acted: the cap was 60 there, and the trail ends at
  5 · √16 / 0.4 = 50. The runs with and without it are equal byte for byte. In the other start a cap of 45 made the
  score worse in both seeds (1.41 to 1.80).
- **Sensors that read between the cells.** They made the colony more square in five of six sets.
- **Long steps, perhaps.** With a step of 6 cells on thick trail, single long tubes shot out of the colony (rb-10, rb-19
  and rb-45, by eye). This is a hint and no proof. Other values changed in these runs too, and long tubes also came
  with shorter steps: with 4 cells in rb-58, and with 5 cells in rc-12 without the root of the deposit.
- **A look ahead of 12 cells.** The colony did not grow out of its disc within 400 steps in 18 of 18 runs. At 6 cells
  that was 13 of 17.
- **Angles that change with the trail.** They are not needed for the look. Without them the score is 0.07 to 0.09 worse,
  which is within the noise, but the group of the fans is worse in both starts. We gave them up to keep the form small.

## How it looks in the app, and for how long

- **Both backends give the same run.** The trail map of WebGL2 is equal to that of WebGPU byte for byte: seeds 1 to 6
  at steps 400 and 1,000, and seeds 1, 4, 5 and 6 at step 1,500 (one machine, an M3 Pro).
- **The four styles show the look.** Glow, gel, paper and agents only all show the fine veins and the heads at step
  1,000 (seed 1).
- **The rim is most closed at steps 400 to 1,000.** Then it opens. One colony ran to step 16,000 (seed 1). At steps
  2,500 and 4,000 its edge is a fringe of thin twigs with gaps, and the filled heads are gone. It is still round then.
  It comes to the edges of the grid near step 8,000. Its thick tubes get thinner on the way. At step 16,000 the grid is
  full: an even net of polygons with points in its holes, and no rim.
- **Grey holes.** From step 4,000 on, the holes look grey. That is the slime that the colony leaves (Slime life time).
  A run without the slime in the picture has dark holes at step 8,000.

## What is open

- **The look of the video is not reached.** The branches are coarser and softer than in the video. The groups for the
  spectrum and the dust are 2.4 and 2.9 or worse in every run of fi. The owner wants the research to go on until the
  look is there.
- **What keeps the thick tubes and the rim closed after step 1,000.** We ran one seed that long, and we changed nothing
  in it.
- **Values nearer to the video.** Runs in the app after this study found them: more agents, and a Rotation angle just
  below the Sensor angle. The ADR of the scene holds them.
- **A wall.** The grid of these runs has no edges, so a colony that crosses one side comes in on the other. Nobody ran
  form A in a box or a dish.
- The score cannot choose between good runs. The owner must choose by the picture.
