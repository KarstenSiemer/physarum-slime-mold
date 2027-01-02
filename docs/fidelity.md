# How close the model comes to the slime mold

Status: the scenes and measurements of `main`; a pull request that changes a measured behaviour changes its row
here too (ADR 0030). The rules of the model are in
[model.md](model.md). The measurements are in the ADRs that each row names. Decision:
[ADR 0030](adr/0030-model-specification-and-fidelity.md).

## Two questions

1. **Does the app compute the model of its paper?** The scenes of Jones are measured against the figures of Jones
   2010, and the flow against the model of Tero et al. A match shows that the app is true to the model.
2. **Does the model behave like the organism?** Only a comparison with measurements of _Physarum polycephalum_ answers
   this. Jones' figures are pictures of his model, not of the organism.

This file keeps the two apart. Most of the app's measurements answer question 1. Few answer question 2.

**Which model a number is of.** Since [ADR 0147](adr/0147-slime-mold-in-most-scenes.md) and ADR 0149 25 of the 53 scenes start on
Slime mold. A line that starts with "On Slime mold" has the numbers of these scenes as they are today, and so have the
lines that name ADR 0133, ADR 0134 or ADR 0143. Every other number of the Maze, the Foraging maze, the Corn maze, Tokyo,
Food ring, Fleeing light, the Y-maze and Slime everywhere is of their version on Extended, and every other number of
Shortest path, Steiner tree and Shrinking plasmodium of their version on Jones. The panel still offers both. The summary
judges the scenes as they start today.

## Status words

| Status                 | Meaning                                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| Matches in numbers     | A number of the organism and a number of the model; the model lies in the organism's spread.   |
| Fitted                 | A constant was chosen so that this number matches. The match then says nothing about the rule. |
| Matches the model only | The app matches Jones' figures or Tero's model. The docs hold no number of the organism.       |
| Looks similar          | Seen by eye. One side or both have no number.                                                  |
| Partly                 | One part is reproduced, another part is not, or is not measured.                               |
| Not measured           | The model has a mechanism for it, and nobody measured the result.                              |
| Not modelled           | The model has no mechanism for it.                                                             |

Marks on the organism's facts, as in [flow-in-the-tubes.md](knowledge-base/flow-in-the-tubes.md): **[V]** read in the
full text; **[H]** a helper read the copy at PubMed Central (results and captions, not the methods); **[J]** read in
Jones 2010 (journal pages); **[A]** only the abstract, or a figure with its legend, was read, not the body of the
paper (ADR 0052); **[S]** only the summary of a web search gave it, and nobody of this project read the page; **none**
the docs hold no source. "Cited there" after a source: that source says it of another paper, which nobody of this
project read.

## Summary

| #   | Behaviour of the organism                        | Status                                  | Scenes                                |
| --- | ------------------------------------------------ | --------------------------------------- | ------------------------------------- |
| 1   | Tokyo network: length, distance, fault tolerance | Matches in numbers (3 seeds)            | Tokyo rail network                    |
| 2   | Dead ends lose their tube                        | Partly                                  | the mazes, Living dish                |
| 3   | Tubes with much flow get thicker                 | Partly                                  | Maze, Tokyo rail network              |
| 4   | Time scales of a tube                            | Fitted                                  | every scene with the flow             |
| 5   | Shortest path through a maze                     | Partly                                  | the four mazes                        |
| 6   | Growth front and its speed                       | Partly: up to 5 times too fast          | Y-maze, Tokyo, Crown of veins         |
| 7   | Speed of the flow                                | Fitted with the time scale              | Tokyo rail network                    |
| 8   | Network formation and coarsening                 | Partly: coverage, degree, β; not widths | Coarsening network, Transport network |
| 9   | Shortest path and Steiner tree between foods     | Partly: one tube, or loops with 4 foods | Shortest path, Steiner tree           |
| 10  | The sheet shrinks onto the food                  | Partly: it shrinks, with many loops     | Shrinking plasmodium                  |
| 11  | Wound healing                                    | Partly, against the model only          | Wound healing                         |
| 12  | Chemotaxis toward food                           | Looks similar                           | every scene with food                 |
| 13  | Avoidance of light                               | Partly: off one lamp, unclear in Tokyo  | Fleeing light, Tokyo with light       |
| 14  | Answer to new food within about 15 min           | Partly: one arm grows to the food       | Living dish, Shortest path            |
| 15  | Memory in the tube network                       | Not measured                            | none                                  |
| 16  | Tubes break and form again within hours          | Partly: a cut tube is back within 4 h   | every scene with the flow             |
| 17  | Shuttle streaming, a period of about 2 min       | Not modelled                            | none                                  |
| 18  | Food is eaten                                    | Not modelled                            | none                                  |
| 19  | Pattern classes after the life conditions        | Not measured                            | none                                  |
| 20  | Two plasmodia that do not fuse stay two bodies   | Partly                                  | Rival networks, Tokyo, two networks   |
| 21  | Growth toward the cathode of a current           | Partly: the direction only              | Electrotaxis                          |
| 22  | A network around repellents: a Voronoi diagram   | Matches the model only                  | Voronoi diagram                       |
| 23  | Avoidance of its own slime                       | Y-maze: matches; dish: 14 % later       | the Y-maze scenes, Slime everywhere   |
| 24  | Veins form a tree that follows Murray's law      | Not measured                            | Crown of veins                        |
| 25  | Gates of channels and food: OR and AND           | Partly: the table only, tuned by hand   | Slime gate: OR and AND                |
| 26  | A tube as a wire that breaks and heals           | Partly: light as the switch is not      | Stair light and three more circuits   |

Behaviours of the model without a counterpart in the organism: Turing spots and stripes (chemorepulsion) match Jones'
figures (ADR 0027, Measurements: stripes 15.7 cells against 16.2, 19.7 spots against 20). Several strains with a table
of attraction (Fogleman 2020) are an extension for the look, not biology; row 20 has what the flow does with them.

## The rows

### 1. Tokyo network

- **Organism** [V]: Tero et al. 2010, p. 440, 21 runs: TL 1.75 ± 0.30, MD 0.85 ± 0.04. A cut link separates a part in
  20 ± 13 % of the cases without light and in 14 ± 4 % with light on the mountains, so FT is 0.80 and 0.86. The rail
  network: TL about 1.8, MD 0.85, FT 0.96. TL and MD are over the values of the minimum spanning tree; FT is
  1 − the share of single cuts that separate a part. The paper labels FT as normalised by the MST (p. 440), but its
  numbers are the plain FT: a tree has FT 0 (Fig. S1).
- **On Slime mold** (ADR 0147, ADR 0153; the Tokyo rail network on 1,024 × 1,024 cells, WebGPU, 3 seeds, 2027-01-02): at
  step 46,800, the 26 h of the experiment, all 33 foods are on one net. TL is 1.83, 1.66 and 1.59, MD 0.83, 0.84 and 0.85 and FT
  0.87, 0.87 and 0.79, with 15, 12 and 10 loops. All three lie well inside the spread of the organism without light (1.75 ± 0.30, 0.85 ± 0.04 and
  0.80 ± 0.13). Here TL counts the tube body of the engine, and in the older numbers below the trail
  above 1.5. The land is 0.29 times as wide as in the experiment, since the true size needs 3,584 cells.
- **The length of before came from the numerics** (ADR 0151, ADR 0152): when the foods change their roles, the flux is wrong
  for about 150 steps, and the wall of a tube read it. TL was 2.42 to 2.48 then (3 seeds), and 2.10 with the 12 iterations of
  ADR 0151 (2 seeds). With 48 iterations the flux is almost exact, and the scene has a TL of 1.60, an MD of 0.85 and an FT of
  0.83 (1 seed). The wall that skips the wrong flux gave 1.45 and 1.52 for the price of 12 iterations, at the lower edge of the organism. With covered food that smells
  less (ADR 0153) the net keeps some more tubes, the values above. Berlin has 2.03 (1 seed), before ADR 0152 2.94 and 2.86, with all 61 foods on the net.
- **Model**: extended model, growth (Jones 2011) and the flow with a strength of 2.8 (1.4 before ADR 0054); 36 foods,
  measured on the 33 of Fig. 2.
- **Measured** (ADR 0054, with its mark of starved ground and the strength of 2.8; WebGPU, 10 seeds): at step 48,000
  TL 1.72 ± 0.06, MD 0.82 ± 0.01, FT 0.91 ± 0.01, and over the samples from step 16,000 to 48,000 a mean TL of 1.79, MD
  0.82 and FT 0.91. All 33 foods are joined in 80 of 80 samples from step 4,000 on. WebGL2, 3 seeds at step 24,000:
  TL 1.79 ± 0.10, MD 0.81 ± 0.01, FT 0.90 ± 0.03.
- **Measured before, with a strength of 1.4** (ADR 0053, with the rule that no child is born onto starved ground;
  WebGPU, 10 seeds): at step 48,000 TL 1.77 ± 0.07, MD 0.82 ± 0.02, FT 0.89 ± 0.03, and over the samples from step
  16,000 to 48,000 a mean TL of 1.84, MD 0.82 and FT 0.91. WebGL2, 3 seeds at step 24,000: TL 1.87, 1.59 and 1.89, MD
  0.81, 0.83 and 0.89, FT 0.93, 0.83 and 0.91.
- **Measured before that** (ADR 0029, amendment 2026-11-14 (2), with the food sites of decision 17 and before the rule
  of ADR 0053; WebGPU, 10 seeds): at step 48,000 TL 1.89 ± 0.13, MD 0.84 ± 0.05, FT 0.91 ± 0.04, and over the samples from
  step 16,000 to 48,000 a mean TL of 1.84, MD 0.83 and FT 0.91. The rule of ADR 0053 moves no measure by more than the
  seeds differ. With the sites before decision 17 (`92a63e7`): TL 1.77 ± 0.15, MD 0.84 ± 0.03, FT 0.90 ± 0.05, and
  1.80. WebGL2, 3 seeds at step 24,000: TL 1.93, 2.04 and 1.77, MD 0.83, 0.83 and 0.91 (2 seeds before: TL 1.72 and
  1.91, MD 0.82 and 0.83).
- **Limits**:
  - The flow strength was chosen from 1, 1.4 and 2 because 1.4 gives the organism's TL (ADR 0029, decision 12). So
    TL is fitted. MD and FT were not fitted. The choice was made with the food sites before decision 17. Measured again
    with them (ADR 0029, amendment 2026-11-15, 10 seeds each): at step 48,000 the flux 1 gives TL 1.69, MD 0.82 and FT
    0.87, and 1.4 gives 1.89, 0.84 and 0.91, both within one standard deviation of the organism in every measure. 1 is
    a little nearer in TL, but not by more than two sets of ten seeds differ, and it leaves a food source without a tube
    in 9 of 80 samples (1.4: 2). The scene kept 1.4 then. The radius of the pressure solver was measured on the same
    day and stays.
  - With the mark of starved ground of ADR 0054 the strength was chosen again, in the same way, from 1.4, 2 and 2.8 on
    three seeds: 2.8 gives the organism's TL at step 48,000, and 1.4 gives 1.45 ± 0.14. So TL is still fitted. The
    experiment shows its network at 26 h, which are 46,800 steps. After that the network of the model gets shorter:
    about 1.6 from step 64,000 to step 224,000 (three seeds), with all 33 foods joined. The organism has no number for
    these times.
  - The positions of the cities are fitted to the figures (ADR 0024). The network is the trail above 1.5, thinned to
    lines. That threshold is this app's, and nobody measured how the numbers depend on it.
  - The protocol with light is the scene Tokyo with light (ADR 0042, with Light stops growth at 1 since ADR 0050;
    WebGPU, 10 seeds on the first map of ADR 0050, with 53 lit cells): at step 48,000 TL 1.69 ± 0.13, MD 0.83 ± 0.01 and FT 0.85 ± 0.02, and over the samples from step
    16,000 on TL 1.73 and FT 0.86 against 1.84 and 0.91 without light. Before ADR 0050 the scene gave TL 1.78 ± 0.07
    and FT 0.88 ± 0.04. The differences are no larger than two sets of seeds of one rule differ, so the runs do not
    show that light changes the measures. On that map Ito stayed unjoined; the scene has 51 lit cells now, and one seed
    joins all 36 foods with TL 1.68 and FT 0.85 at step 48,000. With the rule of ADR 0053, three seeds on this map
    give TL 1.75 ± 0.11, MD 0.83 ± 0.01 and FT 0.86 ± 0.01 at step 48,000, and all 36 foods are joined in 23 of 24
    samples from step 4,000 on. With ADR 0054 and the strength of 2.8, the same three seeds give TL 1.68 ± 0.02, MD
    0.83 ± 0.01 and FT 0.85 ± 0.02, and all 36 foods are joined in 21 of 24 samples. The paper gives no TL or MD of
    its own for
    the runs with light; its FT with light is 0.86 ± 0.04. The light of the scene has one strength, the mask of the
    paper has shades, and the large food source outside the map is not built. Row 13 has the avoidance.
  - The second protocol of the paper (a sheet first, then all foods) ran only in a CPU prototype with 2 seeds
    (ADR 0029, prototype (b)).
  - Nobody compared the network with the lines of the rail map. The paper calls the organism's network comparable
    to the railway; its FT is 0.80 to 0.86 against 0.96.

### 2. Dead ends lose their tube

- **Organism** [V]: a tube with an open end tends to disappear (Tero et al. 2007, Sec. 2). A dangling end vanishes or
  grows, and is never stable (Marbach et al. 2023); it grows where the pressure at it is high (p. 11). Of tubes in the
  shape of a T with food at two ends, the tubes of the third branch disappeared quickly (Tero et al. 2007, Sec. 5.1,
  Fig. 11). In the maze of 2000 the dead ends of the plasmodium shrink within 4 h after the food is set (Nakagaki,
  Yamada and Tóth 2000, legend of Fig. 1 [A]). No source of the docs says whether a plasmodium grows back into a dead
  end that it left ([slime-mazes-and-the-front.md](knowledge-base/slime-mazes-and-the-front.md), "What nobody found").
- **Model**: the flow (ADR 0029). A dead end carries no flux, its flow memory falls, and its agents starve.
- **Measured** (ADR 0029, The Maze; 10 seeds on WebGPU, 3 on WebGL2, 3 without the flow): the trail in the dead ends
  over the trail of the route falls from 0.53 at step 1,000 to 0.000 at step 5,000 (median on WebGPU, with the food
  sites of the amendment 2026-11-14 (2); 0.54 with the sites before it). Without the flow it stays at 0.60 to 0.91.
- **Limits**: the time of the decay is not compared with the organism. No measurement follows one dead end from the
  moment its flux stops.
- **Measured, with growth on** (ADR 0054; the Snail maze, 10 seeds on WebGPU): a dead end stays empty. The blind
  branches hold 0.0 to 3 % of the route's trail over the last 10,000 of 30,000 steps, 0.4 % in the mean, and no child
  is born in the dead ends from step 20,000 on. Before ADR 0054 they held 9 to 25 % (ADR 0053), and the colony came
  back in waves: a blind branch filled about 2.4 times in 10,000 steps, up to the trail of the route. The cause was the
  mark of starved ground: each cell kept the flow memory that its tube had when it vanished, so most of the ground of
  a dead end opened again after some thousand steps. Since ADR 0054 a starved tube that vanishes leaves its ground at
  the lowest flow memory, and that ground is closed for births for 3.7 days of model time (row 16).
- **Measured, the Maze's walls with growth** (ADR 0064, 10 seeds on WebGPU): the Foraging maze grows a colony from
  one food, with the flow. It joins both foods by step 5,000 in 10 of 10 seeds. Its dead ends hold 0.91 of the
  route's trail at step 5,000, 0.15 at step 10,000 and 0.016 at step 15,000. The Maze itself with growth switched on
  has its dead ends below a tenth of the route's trail at step 12,500 (7,500 to 15,000), against step 1,500 (1,500 to
  2,000) without growth: growth sends twigs into a dead end until its ground is starved. So the Maze keeps the
  protocol of 2000 and has no growth.
- **Limits of that**: when the mark has faded, after 160,182 steps, the colony comes back once: the blind branches
  fill for 1,000 to 3,000 steps each and are empty and closed again after it (two seeds to step 220,000). Agents
  still walk off the tube onto closed ground and starve there, as short twigs beside the tube. The experiment of 2000
  had no growth after the food came (row 5), so it does not say what the organism does in either case.
- **Model, where agents share cells** ([ADR 0133](adr/0133-the-joined-rules-and-living-dish.md); `docs/model.md`, 8.9; the
  scene Living dish): starved plasm does not die in the dead end. It streams back through its tube toward the food and
  lives again where flow passes or on food, so the dead end empties from its tip. The organism does this: the wall contracts from
  the end on, and the plasm goes into the net (Schenz 2019, doctoral thesis, p. 10 to 11 [T]). Invented is the way that
  it finds, toward the nearest food; in the organism the pressure leads it.
- **An empty tube closes** ([ADR 0143](adr/0143-tubes-with-walls-and-the-smell-of-new-food.md)): plasm goes out of a tube without flow, and the less flow memory is left, the less plasm
  comes in and the less of it the tube holds.
  In the organism such tubes are closed and drawn back until they are gone (Schenz 2019, p. 10 to 11 [T]). That little comes in is our reading; the
  thesis does not say it. The model starts to close a tube at one level of the flow memory, and the straight line from there on is a guess.
- **Starved plasm is not lost** (ADR 0143): where no way leads on, it waits, and on a food it lives again without flow. With two foods and nothing else to eat,
  "nearly the entire protoplasm" of the organism is on the foods (Nakagaki et al. 2007, p. 1 [T]). The model does not hold it there: it only lets it live.
- **The wall of a thick tube holds its plasm** (ADR 0143). In this form it is an invention. No experiment that we read counts how much plasm leaves a tube through its wall.
- **Measured with these rules** (2026-12-31), on WebGPU, on grids of 0.077 mm per cell: the dead ends hold 0.000 of the
  route's trail in the Maze (start full, step 24,000, 4 seeds) and in the Corn maze (full to step 14,400, 1 seed; from
  the food to step 40,000, 3 seeds). In the Foraging maze they hold 0 to 0.20, 0.11 in the mean (step 30,000, 6 seeds, ADR
  0153). In the two foods of Shortest path one tube is left, 1.04 to 1.20 times the shortest way (step 55,000, 5 seeds, ADR
  0153). These scenes start with these rules since ADR 0147. In the Snail maze (from the food, with a Supply reach of 4,450) 5 of 5
  seeds joined the two foods by step 50,000 (ADR 0153), and the way through the tubes is then 1.02 to 1.15 times the shortest.
- **Limits of that**: few seeds. Between four and more foods the net is 1.4 to 2.1 times as long as the shortest tree (ADR 0153), and nobody has compared that with the
  organism. In Living dish arms with almost no flow still stand at step 24,000. Tokyo is in row 1.

### 3. Tubes with much flow get thicker

- **Organism**: of two tubes between the same two foods, the longer one tends to disappear (Tero et al. 2007, Sec. 2)
  [V]. Near a new food the tubes dilate up to twofold (Kramar and Alim 2021) [H].
- **Model**: the thickness of a tube is the number of agents across it, not a radius. Dead agents come to life on a tube
  of their own strain where the flow memory of their strain is above 0.5 (ADR 0029, decision 8; ADR 0031, decision 2).
  The view can draw a radius: the picture of the tubes draws a disc on every cell of a tube, with a radius that grows
  with the fourth root of its conductivity, as Poiseuille's law gives it (ADR 0034). That changes the picture only.
- **Measured**: a stronger flow gives a wider tube in the Maze: about 2,060 agents at a strength of 4 and about 9,600
  at 16 (2 seeds each, ADR 0029). The width of a tube against its own flux is not measured. The competition of two
  routes is not measured in the app; the prototype tested it only on Tero's ring (ADR 0029, prototype).

### 4. Time scales of a tube

- **Organism** [V] (Marbach et al. 2023): the flow changes within 1 to 2 min; a vein answers with a delay of 1 to 3 min;
  it adapts within 10 to 100 min; veins vanish in 15 to 40 min.
- **Model**: 30 steps are one minute. The constants of the flow give 1.7 min for the body, 11 min for the adaptation
  and 33 min for a tube without flux (ADR 0029, decision 10). Slime mold adapts more slowly: 83 min, and 4.2 h for a
  tube without flux ([ADR 0143](adr/0143-tubes-with-walls-and-the-smell-of-new-food.md)). That is too slow for one tube. It was chosen for a whole net, which thins over 6 to 13 h (Nakagaki et al. 2004).
- **Limits**: the time scale, 30 steps per minute, was set so that these constants give the organism's times (ADR 0029,
  decision 10). No run measured the life of one tube as a result.

### 5. Shortest path through a maze

- **Organism**: Nakagaki, Yamada and Tóth 2000 is the first maze experiment. Its abstract and its Fig. 1 with the
  legend are free and were read on 2026-11-16; nobody read the body text [A]. The maze has four routes between two
  foods: α1 (41 ± 1 mm) or α2 (33 ± 1 mm) on one part of the way, and β1 (44 ± 1 mm) or β2 (45 ± 1 mm) on another.
  Four hours after the food was set the dead ends shrink, and four hours later the shortest path is selected
  (legend). The paths of 19 runs (Fig. 1d, read from the picture by the coordinator): the shortest route, α2 with β1,
  alone in 5; α2 with β2 in 6; α2 with both β in 3; both α with both β in 3; no tube in 2. So the shorter α2 is in
  all 17 networks, and β1 and β2, 1 mm apart, are left about equally often.
- **Organism, the protocol** [V]: the plasmodium filled the whole maze before the food came (Tero et al. 2007,
  Sec. 3). It was starved, and when the food came, nearly all of its protoplasm gathered on the two foods, with a
  tube between them (Nakagaki et al. 2007, Phys. Rev. Lett. 99: 068104, p. 1; Tero et al. 2007, Sec. 1). So the
  plasmodium did not grow after the food came: it withdrew. This is this project's reading of these lines; no source
  uses these words.
- **Organism, later** [V]: Akita et al. 2017 (Dev. Growth Differ. 59: 465, Sec. 2 and 4) ran the same maze again:
  the tube cuts the corners, and it often lies on a longer route. Ma et al. 2013 (Sec. 1): in a maze of the Towers
  of Hanoi only the shortest path was left after 12 h. How each source was read:
  [slime-mazes-and-the-front.md](knowledge-base/slime-mazes-and-the-front.md).
- **On Slime mold** (ADR 0147; WebGPU): the Maze starts full, as the protocol of 2000 has it. Its grid has 768 × 480
  cells, and the way between its foods is 85 mm long, where the routes of 2000 have 77 to 86 mm. At step 24,000, 13.3 h,
  both foods are on one net in 4 of 4 seeds, no plasm is left in the dead ends, and the way through the tubes is 1.07 to
  1.13 times the shortest (ADR 0153). But 2 to 5 loops stay, and the net is 1.32 to 2.18 times as long as the shortest way.
  At step 14,400, 8 h, it has 18 to 27 loops, where the organism had chosen its path. About 6 of 19 colonies of 2000 kept a
  double way too.
- **The Foraging maze on Slime mold** (6 seeds, step 30,000, ADR 0153): a colony from one food joins the other by step 7,000 to
  15,000 in 6 of 6. The way through the tubes is 1.08 to 1.28 times the shortest, 1.16 in the mean, and 2 of 6 are within
  1.10. So it still takes a detour at times. Before covered food smelled less, the way was 1.07 to 1.44 times the shortest, 1.32 in the mean (8 seeds). 4 to 21 loops stay.
- **The Snail maze on Slime mold** (5 seeds, 936 × 936 cells, with a Supply reach of 4,450; ADR 0153): the one route is
  3,111 cells long. All five seeds joined the foods, at step 24,000, 32,000, 34,000, 38,000 and 46,000. One of them had
  the foods apart once more, at step 28,000. At step 50,000 the first three had 3, 7 and 7 loops, and their dead ends were
  empty. The fourth had 14 loops and 1 % of the route’s trail in the dead ends. The last still was a sheet that filled the
  dead ends too. Before covered food smelled less, one of 5 seeds never reached the food in the middle.
- **The Corn maze on Slime mold** (3 seeds, with a Supply reach of 4,450; ADR 0153): a colony from one food joins the
  other by step 6,000. At step 40,000 the dead ends are empty, and only the shortest of the six routes holds a tube. The
  way is 1.06, 1.07 and 1.12 times the shortest, and 0, 1 and 1 loops are left. The measure closes a hole that is smaller
  than a food: the picture shows up to 3 loops.
- **Model, the version on Extended**: the Maze with the flow. It follows the protocol of 2000. It starts filled: 12 % of the cells hold an
  agent, spread evenly over the grid (the preset `maze` in `src/model/presets.ts` sets no start layout and no growth,
  and `defaultSettings()` in `src/model/params.ts` has the layout `mixed` and `growth: false`; `docs/model.md`, 10).
  It runs without growth (ADR 0029, "The Maze (flux 8)"), and food lies at both ends. The Snail maze and the Corn maze
  grow a colony from one food (ADR 0051). That is another experiment: the plasmodium of 2000 did not grow after the
  food came (ADR 0052). So the Maze keeps these settings and stands with the experiments of the papers, not with the
  scenes that run growth (ADR 0064).
- **Measured**: one tube remains, 1.10 times as long as the shortest route at step 15,000 (ADR 0029, The Maze; the
  same with the food sites of the amendment 2026-11-14 (2), 10 seeds on WebGPU). In the Foraging maze, the same walls
  with a colony that grows from one food, the tube is 1.03 times as long as the shortest route at the steps 15,000
  and 20,000 (1.01 to 1.08; ADR 0064, 10 seeds on WebGPU). With growth switched on in the Maze itself it is 1.17 times
  as long (1.13 to 1.22).
- **Limits**: every wall of the Maze touches the edge of the box or a wall that does (the preset `maze` in `src/model/presets.ts`).
  So the free space has one route only, and the scene shows how the dead ends die and the tube pulls tight. It does not
  show a choice between two routes. The maze of 2000 has four routes, and no scene has its layout, so the counts of
  Fig. 1d are compared with nothing. In a dead end of the Maze the agents die where the flux is missing
  (`docs/model.md`, 8.5); the protoplasm of the organism moves to the foods. On Extended the Maze has no length, so its
  times stand beside the 4 h and 8 h of the organism only loosely: its dead ends are below 2 % of the route's trail at step
  2,500, 83 min of model time (ADR 0029, "The Maze (flux 8)").
- **Measured, a choice between routes** (ADR 0051, and again with ADR 0053 and ADR 0054): the Corn maze has six
  routes between its two foods, the longest 1.47 times as long as the shortest, and a colony that grows from one food.
  In 10 of 10 seeds on WebGPU the shortest route alone carries the flow, from 500 to 2,000 steps after the colony
  joins the foods, and the tube is 1.01 to 1.02 times as long as the shortest way. Since ADR 0054 the dead ends and
  the longer routes empty: they hold 0.06 % of the route's trail over the last 10,000 of 30,000 steps (15 % before),
  and 89 to 91 % of the cells with a tube lie on the shortest route (60 to 74 %).
- **Limits of that**: agents still walk off the tube onto closed ground. In 37 of the last 200 dumps their trail
  crosses every door of a route that is 6 to 7 % longer, which the measure counts as a tube on that route (58 before
  ADR 0054, when branches grew back there; row 2). One layout was measured. Its routes are not the routes of the experiment of 2000, and its
  colony grows where the plasmodium of 2000 withdrew. So its numbers are not compared with Fig. 1d.

### 6. Growth front and its speed

- **Organism**: the plasmodium grows out from Tokyo and covers the land in about 11 to 16 h; its network stands at
  26 h (Tero et al. 2010, Fig. 1 [V]; the hours are a reading of the times of the panels, not a number of the text).
  The front moves at up to 1 cm/h (Jones and Adamatzky 2015, p. 2, cited there from Wohlfarth-Bottermann 1986 [V]). On
  a plate shaped like France the plasmodium is back at its start on the fourth day, after all other cities (Adamatzky
  et al., motorways, p. 6 [V]). On an agar gel of about 10 × 10 cm the front reaches the far electrodes after 21 h
  (Tsuda et al. 2012, p. 3 and 5 [V]). The papers: [jones-later-papers.md](knowledge-base/jones-later-papers.md).
- **Organism, the front and what lies behind it** [V]
  ([slime-mazes-and-the-front.md](knowledge-base/slime-mazes-and-the-front.md), "The front"): a front is a thin sheet
  without visible structure. Channels appear in it and become tubes, and the sheet between them thins away (Le
  Verge-Serandour and Alim 2023, arXiv:2306.09063, Sec. 2.2, 4.1 and 5.1). The main vein shows at a spot about 50 min
  after the front passed it and then keeps its place, and a spot gives its mass to the veins with a time scale of
  195 s (Schenz 2019, doctoral thesis, Sec. 3.1.3, p. 30, and p. 52). A front that is cut off extends for at least
  10 min more and stops about 20 min after the cut (the same thesis, Sec. 2.2.3, cited there). The plasmodium is
  thickest close to the front, and its thickness falls exponentially toward the rear, with a decay distance of 2.6 to
  11.6 mm; its speed is 0.17 · h^0.94 mm per min at a largest thickness of h mm, about 1 cm/h at 1 mm (Kuroda et al.
  2015, J. Exp. Biol. 218: 3729, Fig. 5A and 6). A front can split in two, and one of the two then stops (p. 3736).
  Above a size of about 1 mm a plasmodium has several fronts, which appear below a curvature of 2.5 per mm (the
  review, Sec. 4.1, cited there; the docs do not know the first source of the number). The review gives 2 to 3 cm/h
  as the speed that a plasmodium reaches (Sec. 4.1, cited there). On a rich medium the plasmodium grows as a mesh
  with a sheet at the front, and under starvation or with repellents as trees of branches (Takamatsu et al. 2009
  [A]). Jones 2011 (p. 1346, cited there) describes the front as a fine, almost uniform mesh that gets coarser toward
  the origin. No source of the docs gives the widths of the zones behind a front in mm.
- **Model**: growth and shrinkage of Jones 2011 (ADR 0025).
- **On Slime mold** (ADR 0147; WebGPU) the colony grows on its trail (`docs/model.md`, 8.9). In the Y-maze with slime it
  reaches the food at the end of an arm of 4 cm after a median of 1,434 steps, 48 min (40 seeds). At 1 to 3 cm/h the
  organism needs 1.3 to 4 h, so the colony is 1.7 to 5 times too fast. It crosses the dish of Slime everywhere, 6.6 cm,
  in 3,558 to 3,791 steps, about 2 h (3 seeds): 3.2 cm/h, where the version on Extended has 1 cm/h. On the small map of
  Tokyo it has reached all foods at step 2,000, 1.1 h, the first step that was counted.
- **Measured**: the Tokyo colony reaches all 36 foods by step 2,000, which is 1.1 h of model time, in 10 of 10 seeds
  (ADR 0029). So it grows about ten times as fast as the organism. Jones' growth rule has no speed of its own to set.
  In a Y-maze with arms of 4 cm a colony reaches the food of an arm 65 steps after its start, which are 2.2 min:
  agents that walk carry its front, at about 1 cell per step. At 1 to 3 cm/h the organism needs 1.3 to 4 h (ADR 0056).
  With the rules of the growth front the colony pushes its ground open, and the scenes of Reid et al. 2012 come close
  to the organism (ADR 0088): the colony reaches the food at the end of an arm of 4 cm after a median of 3,426 steps
  without slime, 1.9 h (40 runs), and it crosses the dish Slime everywhere, 6.6 cm from the start to the glucose, in
  about 11,450 steps, 6.4 h: about 1 cm/h.
  The Foraging maze reaches its far food in 10 of 10 seeds, in a median of 3,151 to 4,601 steps sensing first (ADR
  0027, Growth after the merge of ADR 0025); on Extended it has no length or time scale.
- **Measured, the profile behind the front** (2026-12-22, [research/worlds](../research/worlds/README.md), table 1): in
  the Crown of veins the share of the ground with an agent peaks 5 to 10 cells behind the rim, at 0.53 to 0.54, and
  falls about 10 times, to 0.05 to 0.06 at 40 to 60 cells (step 16,000, 3 runs). At step 8,000 it falls about 7 times.
  That is similar in shape to the profile of the organism: a peak near the front, then a fall. In Closed rim, where
  agents share cells, the agents per cell of ground rise inward: 1.1 at the rim, 6.7 at 25 cells, 9.1 at 100 and 12.0 at
  200 (step 1,000, 4 seeds, a copy of the scene on the CPU). There is no fall as in the organism.
- **Limits of this comparison**: agents are not thickness. The fall of the crown is no clean exponential, nobody matched
  its length in mm, and farther back the share rises again toward the neck. Closed rim starts as a pile in the middle
  that still lies there, and a round colony is not one front that crawls. So its profile is no proof against shared
  cells.
- **Limits**: without the rules of the growth front the model has no sheet at the front and no zones behind it. The
  front is the arms of full plasm that the growth rule makes, and no vein forms toward it, because the flux runs only
  between foods (row 24). The Crown of veins runs the rules, and so do the Y-maze and Slime everywhere in their version
  on Extended (`docs/model.md`, 6.10). There the rim is a sink of the flow. In
  the Crown of veins a sheet of 12.5 to 13.9 cells lies behind the rim at step 16,000, 6.7 to 7.5 mm at 0.54 mm per
  cell (3 seeds, WebGPU, 2026-12-21). A few main veins fork toward the rim (ADR 0087), and 94 % of the ground behind
  the sheet holds no agent. But the sheet is thick and even, without the many fine veins of the organism, and its rim is
  one smooth arc that does not split. Since ADR 0060 the picture also draws a skirt around young ground, a thin veil of
  slime, by the age of the front stamp of each cell. That is the picture alone. The crown research is paused since
  2026-11-21
  ([ADR 0085](adr/0085-the-crown-so-far.md)). The front stamps hold the step at which the front reached each cell.
  Nobody measured with them how long after the front a tube between two foods shows, or how a front splits. The
  scene Crown of veins runs the rules of that prototype with the levers of its best form in the app
  ([ADR 0087](adr/0087-the-crown-as-a-scene.md)): its colony leaves a neck of 14 cells and grows as one half disc
  whose main veins fork toward the rim, as the prototype's does in numbers (the live agents, the reach, the sheet
  behind the rim and the veins on arcs around the mouth, to step 16,000), and it has the same limits: one smooth rim,
  no lobes, no crown that moves on.

### 7. Speed of the flow

- **Organism** [V]: about 1 mm/s (Tero et al. 2007, Sec. 2).
- **Model**: an agent moves one cell per step. On the Tokyo scene a cell is 0.54 mm and a step 2 s, so an agent moves
  0.27 mm/s (ADR 0029, decision 10). The flux of the model has no physical unit.
- **On Slime mold** a cell is 0.077 mm, and an agent steps 0.3 cells on bare ground and up to 5 on thick trail. So on
  the thickest trail it moves about 0.19 mm/s in the mean, a fifth of the speed of the flow.
- **Limits**: decision 10 uses this very comparison to justify the time scale, so the row is not an independent check.
  It also compares the speed of an agent with the speed of the flow, and a blocked agent moves less than one cell per
  step.

### 8. Network formation and coarsening

- **Organism** [J]: the plasmodium grows in a reticulated way and keeps veins between food sources (Jones 2010, p.
  130). Tero et al. 2010, Fig. 1 shows a sheet that thins to a network [V].
- **Organism, the coarsening** [V] (Baumgarten, Jones and Hauser 2015, Acta Phys. Pol. B 46: 1201; a plasmodium on
  agar without food, filmed from 16 h to 20 h): the share of the network's circle that veins cover falls to about 0.2
  and stays (p. 1209); the junctions join three veins (p. 1208); the number of veins falls at one rate, 7.69 per tmax
  (Fig. 6, p. 1212); the mean length grows with the number of veins to the power −0.35 (p. 1214); the widths and the
  lengths of the veins are log-normal, and the mean width stays the same (p. 1208, 1212, 1214).
- **Model**: Jones' agents, one agent per cell; in the Coarsening network with his growth and shrinkage.
- **Measured against the organism and the paper's model** (ADR 0045, `research/coarsening/README.md`; the scene's
  settings at sensor distances 3 to 15, WebGPU, seeds 1 to 3, `b93584e` plus the branch of ADR 0045): the lowest
  coverage is 0.14 to 0.22, by the level of the vein mask (organism and paper's model: about 0.2); 99 % of the
  junctions join three veins; the power is −0.38 (paper's model −0.41). The veins fall at two rates, 22.2 and then 5.4
  per tmax (paper's model 31.25 and 6.25). The coarsening time follows the paper's law in 1 / SO², but the app takes
  1.6 to 1.7 times as long at sensor distances 3 to 7 (11,400 ± 2,066 steps at 5 against 6,850).
- **Not reproduced**: the log-normal widths (every vein of the model has one width, in the paper's model too); the one
  rate of the organism; the end (the model's last ring closes to a spot, the plasmodium walks away).
- **Not measured**: the distributions of the lengths and widths, WebGL2, and the extended model with the flow.
- **On Slime mold the net does not get coarser** (2027-01-01, the plan of the Coarsening network on 800 × 800 cells, 1
  seed): 386 thousand cells with a tube at step 6,000 and 383 thousand at step 50,000. Without food no flux runs, so no
  tube wins. So the scene stays on Jones (ADR 0147).
- **Measured against Jones** (ADR 0027, The scenes of Jones against their figures): the lacunae of the Transport
  network at steps 99, 512, 1,740 and 4,151 are 50.4, 24.5, 12.0 and 6.7 (Fig. 4: 56, 23, 12, 8). The Minimizing
  network ends with 1.6 to 2.0 lacunae at step 31,190 (Fig. 5: 1). The scale grows with SO (Fig. 10), a GPU test in
  `src/engine/sim.gpu.test.ts`.
- **Not measured**: the numbers of Baumgarten et al. in this app: the count of veins over time, the coverage and the
  exponent.

### 9. Shortest path and Steiner tree between foods

- **Organism**: between cities on a plate shaped like France, in 12 experiments (Adamatzky et al., motorways [V]): the
  graph of all tubes seen at least once is not planar. It is planar when only tubes seen in 3 or more experiments
  count, and it splits into four parts at 8 or more (p. 9). The graph of all tubes contains the relative neighbourhood
  graph, the Gabriel graph and the spanning tree rooted in Paris (p. 13). So the organism builds more than a tree, and
  one run differs from the next. The scene text of Shortest path names the real slime mold without a source.
- **Measured against Jones** (ADR 0027): Shortest path gives one band without a loop in 20 of 20 runs. Steiner tree
  gives a tree in 20 of 20 runs at step 12,000, with a bridge of 10 to 15 cells in 14 of 20, as in Fig. 19.
- **Not measured**: the angles at the junctions (Plateau's 120°), and Fig. 20 (a high food weight turns the Steiner
  tree into the minimum spanning tree).
- **On Slime mold** (ADR 0147, ADR 0153; WebGPU, both scenes on 416 × 416 cells, a dish of 30 mm): Shortest path ends with one
  tube in 5 of 5 seeds at step 55,000, 30.6 h, and it is 1.04 to 1.20 times as long as the straight line. At
  step 40,000 one of the five still has a second way. Steiner tree joins its 4 foods in 4 of 4 seeds, but it is no tree: at step 54,000 it has 2
  loops and is 1.56 to 1.79 times as long as the Steiner tree. The version on Jones shows the tree.
- **With large foods** (ADR 0153; no scene, `research/one-model/layouts.ts`): our foods are 1.6 mm wide in a dish of 30 mm. Nakagaki et al. 2004 name no
  size. In the photos of their Figs. 2 and 3 a block is 10 to 12 mm wide or more (the photo cuts it), and only a corner or a side of it lies in the dish. Two round foods of 10 mm stay joined at every count to step 40,000 in 3 of 3 seeds. One tube is left, 1.04 to 1.06 times
  the straight line. Two foods of 20 mm on the rim give 1.01 to 1.04, also 3 of 3. Before ADR 0153 the net between the foods of 10 mm broke in 2 of 3 seeds. Four foods of 5
  mm end with one loop in 3 of 3 seeds and 1.53 to 1.63 times the Steiner tree.

### 10. The sheet shrinks onto the food

- **Organism** [J]: after it covers the dish, the plasmodium shrinks to veins between the foods (Jones 2010, p. 147).
  The docs hold no source that ties the shrinkage to a lack of food.
- **Model**: in the Jones model each agent dies with a fixed chance per step. The removal is random, not tied to food.
  In the extended model the flow lets agents starve where no flux passes.
- **Measured against Jones** (ADR 0027): the sheet tears in 0 of 31 runs by step 2,800, and the network is nearly the
  same in each run (IoU 0.84 to 0.85 at step 10,000).
- **On Slime mold** (ADR 0147, ADR 0153; WebGPU, 600 × 600 cells, 3 seeds) the flow does it, and no agent dies by chance:
  the sheet thins to a net that joins 19 of 19 foods at every count. It covers 0.18 to 0.20 of the dish at step 24,000
  and 0.12 to 0.14 at step 48,000. It keeps 13, 14 and 16 loops and is 1.78, 1.92 and 2.10 times as long as the shortest tree.

### 11. Wound healing

- **Organism**: the docs hold no measurement of the organism.
- **Model**: the Cut tool. In the Jones model the wound keeps its trail; in the extended model the cut clears it.
  Jones kept agents out of the wound until all were placed elsewhere; the app lets them back as soon as the tool is
  released. The scene has no growth, so the cut places its agents elsewhere, as Jones did (Jones 2010, Sec. 4.3).
  In a scene of the extended model without growth, as Closed rim, they go back into their own colony, next to the wound
  (ADR 0131): the mass stays, and no plasm appears far from the colony.
  While growth runs, in other scenes or with the switch on, the cut kills them instead, as a wound takes away the plasm
  of the organism, and the colony grows back from the margin (ADR 0039).
- **Measured against Jones**: the spot pattern before the cut is less regular than Fig. 22: a spacing variation of
  9.3 ± 3.4 % (WebGPU) and 8.8 ± 3.5 % (WebGL2) at step 2,650 against about 3 to 5 % (ADR 0027). Its cause is not
  found. The time until the wound closes (about 275 steps in Jones, p. 148) is not measured, and Fig. 23 (a wound in a
  network made by attraction) never ran.

### 12. Chemotaxis toward food

- **Organism** [J]: the plasmodium senses nutrients, its membrane softens on that side, and protoplasm flows there
  (Jones 2010, p. 129). The docs hold no number for the reach of the sense. ADR 0022 names "millimetres to
  centimetres" without a source.
- **Model**: food releases a scent that spreads and decays (model.md, The fields).
- **Measured**: a food steers agents from about 12 to 14 cells in both models (ADR 0009, amendment 2026-11-12;
  measured before ADR 0027 changed the order of the Transport network). Outside Tokyo a cell has no length, so the
  reach is not compared with the organism.

### 13. Avoidance of light

- **Organism**: Tero et al. 2010 (p. 440) state that the plasmodium avoids bright light, and used light of graded
  intensity for mountains and lakes [V, read 2026-11-13]. The mask kept the growth to the more shaded areas (caption
  of Fig. 2) [V, read 2026-11-15]; the paper gives no number for it. Jones 2010, p. 142 names light as a trigger of the
  sclerotium [J]. White light repels the plasmodium, and so do sodium chloride, sugar in a high concentration and
  removed substrate (Tsuda et al. 2012, p. 1 and 2 [V]). An electric field is row 21. The docs hold no measurement of how far or how fast the plasmodium leaves light.
- **Model**: lit cells release a repellent that spreads like the food scent. This is the rule of the repellent sources
  in Jones' papers: a source below 0 in the lattice that holds the trail (Jones and Adamatzky 2015, Sec. 4.1, p. 7;
  Tsuda et al. 2012, p. 10 [V]). Both models have it. The Jones model calls it a repellent, as for salt or a current
  source ([ADR 0044](adr/0044-a-repellent-source-in-the-jones-model.md)). To use this rule for light is this app's
  choice (ADR 0007). Jones' own light rule is another one: an agent in a lit region has its sensor values multiplied
  by a factor below 1 (Jones and Adamatzky 2012, p. 7 [V]). It is not built, and it acts only at the edge of a lit
  region too (ADR 0050). In the extended model light can also stop growth: a birth onto a lit cell fails with the
  chance of the setting Light stops growth times the brightness of the cell
  ([ADR 0050](adr/0050-light-stops-growth.md)). This rule is this app's own. So is Light shuts the way, off by default: no
  agent moves onto a lit cell ([ADR 0132](adr/0132-light-shuts-the-way.md)). It goes further than the organism, which can
  leave a main tube in strong light (Nakagaki et al. 2007).
- **Measured** (ADR 0042, the scene Tokyo with light, WebGPU, 10 seeds): the light covers 23.9 % of the land. At step
  2,000 the network holds 15.9 % of its cells on lit ground (13 to 18), against 21 to 25 % where the light would be in
  the scene without light (3 seeds): the colony grows over lit ground almost as over dark ground. From step 16,000 on
  it holds 4.6 % there (1.3 to 8.7) against 9.1 % (6.2 to 16.2). Light strengths of 0.02, 0.2 and 0.5 give 4.5, 3.8
  and 5.1 % (2 seeds each). In the Jones model the agents leave the disc of a repellent source, and the field follows
  Jones' one map with a source below 0 (GPU tests, ADR 0044). Fleeing light has one seed: a colony with growth and the
  flow covers the six foods around the lamp by step 2,001, and in pictures no tube crosses the lit disc at step 8,000
  (ADR 0064). No number says how far its tubes keep from the lamp. With Light stops
  growth at 1 (ADR 0050, 10 seeds, on the first map with 53 lit cells) the network holds 3.3 % of its cells on lit
  ground at step 2,000 (2.7 to 4.4) and 1.3 % from step 16,000 on (0.9 to 1.9). At 0.5 it holds 13.0 % at step 2,000 (3
  seeds).
- **On Slime mold** (ADR 0147, ADR 0153; Fleeing light on 768 × 768 cells, WebGPU, 3 seeds, 2027-01-02): all six foods are
  on one net. At the steps 12,000 and 24,000 no tube and no agent is on ground that is lit at half brightness or more. A
  ring of tubes stands around the lamp. The net is still dense at step 24,000: it has 18 to 34 loops and is 3.5 to 4.5
  times as long as the shortest tree.
- **Tokyo with light on Slime mold** does not avoid the light in a clear way (seeds 111 to 113, 1,024 × 1,024 cells): at
  step 46,800 5.1, 3.5 and 5.3 % of the tube cells lie on ground that is lit at half brightness or more, and 7.1, 5.3
  and 4.2 % lie on the same ground in the runs without light. So the scene stays on Extended (ADR 0147), which has about
  1 %, by another count (above). All 33 foods are on one net, with TL 2.61 to 2.70.
- **Limits**: in a filled lit area the repellent is the same in every cell, so by the rule the light turns an agent
  only at the edge of the area (read in the rule, not measured). Light stops births, not moves: agents still walk
  onto lit ground. A food that light encloses stays out of reach, so the scene leaves a dark way to each food. The
  map of the scene as it is now (51 lit cells) is measured with one seed, and with three seeds since the rule of ADR
  0053: the network holds 2.8 to 3.1 % of its cells on lit ground at step 2,000, and 0.5 to 1.1 % from step 16,000
  on. With ADR 0054 and the flow strength of 2.8: 3.0 to 4.2 % at step 2,000, and 0.8 to 1.2 % from step 16,000 on.
  The paper gives no number for how much of the organism lay on lit ground, so the 1.3 % has no value to compare
  with.

### 14. Answer to new food within about 15 min

- **Organism** [H]: after a food stimulus the tubes near the food dilate up to twofold within about 15 min, the
  dilation spreads at 15 μm/s, and the pattern lasts at least 45 min (Kramar and Alim 2021). An oat flake raises the
  frequency of the oscillation by a median of 12.2 % in the 10 minutes after it, against 2.1 % without a stimulus
  (Whiting et al., logic gates, p. 3 and Table 1 on p. 4 [V]).
- **Model**: a newly covered food gets a role in the flow, and the flow memory adapts with a time of 11 min, in Slime mold 83 min (row 4).
  The model has no oscillation (row 17), so it has no frequency that a food could raise.
- **Slime mold sends one arm to the food** ([ADR 0143](adr/0143-tubes-with-walls-and-the-smell-of-new-food.md)): a new food smells, the news goes through the tubes, and only the part nearest
  to it opens. The organism does so too: one front from the nearest part, held back elsewhere through the tubes (Schenz 2018; Adamatzky and Jones 2009, p. 13 to 14). Invented are the smell that reaches
  300 cells, and that a food knows whether it is joined.
- **Measured** (2026-12-31): in Living dish at step 24,000 all of 30 new foods are joined after 200 to 2,000 steps, 7 to 67 min, half of them by about 43 min (12 runs, 3 seeds). The new arms are 0.35 to 0.65 mm wide at half height, the old veins
  0.38 to 0.42. In Shortest path the new arms are 0.73 to 0.88 mm, too thick. Not measured: whether the tubes near the food dilate.

### 15. Memory in the tube network

- **Organism** [H]: the title of Kramar and Alim 2021 names memory encoded in the hierarchy of tube diameters. The docs
  hold only that the pattern lasts to the end of their experiment, 45 min.
- **Model**: the flow memory D, with a time of 11 min after the flux stops (ADR 0029, decision 7), in Slime mold 83 min (row 4).
- **Measured**: nothing.

### 16. Tubes break and form again within hours

- **Organism** [V]: tubes take apart and form again within a few hours (Tero et al. 2007, Sec. 1).
- **Model**: a tube without flux starves in about 33 min (in Slime mold 4.2 h, row 4), and new tubes form on fresh ground by growth and respawn.
  Ground where a tube starved stays closed to growth until its flow memory is back at 0.01: 3.7 days of model time,
  and 6 days until it is fresh ground again (ADR 0054; `docs/model.md`, 8.4). These are the times at the default of
  the setting Slime life time, 144 hours; they change in proportion to it (ADR 0055). A starved tube that vanishes leaves its
  ground at the lowest flow memory, so all such ground is closed for the same time. Before ADR 0054 the times were up
  to 11 h and 18 h, and most starved ground opened much sooner (ADR 0029, decision 7; ADR 0053). A tube that is taken
  off while its flow memory is above that of fresh ground leaves fresh ground at once.
- **Measured** (ADR 0029, amendment 2026-11-15 (2), the Tokyo rail network, seeds 1 to 3, WebGPU): where the network
  around four cities is taken off at step 24,000 (13 h), the colony joins them again within 200 to 400 steps (7 to 13
  min); where their foods are taken away for 100 min and come back, within 300 to 1,000 steps (10 to 33 min) after they
  come back. So tubes break and form again within an hour where a tube is needed. The ground between the tubes stays
  closed for hours; with a time of 12 h or less the mesh of the growth rule comes back there, and the network is longer
  (decision 19).
- **Measured with ADR 0054** (the mark of 6 days and the flow strength of 2.8; seeds 1 to 3, WebGPU): where the foods
  of the four cities are away for 100 min and come back, the colony joins them again within 300 to 2,000 steps (10 to
  67 min). The test with the network taken off was not run again.
- **On Slime mold** (ADR 0143; WebGPU, 4 seeds): after a wall across the one tube of Shortest path both foods are on one
  net again after 2,500 to 7,000 steps, 1.4 to 3.9 h. The way around the wall comes with side arms that lead to no food,
  and most of them still stand 10,000 steps later.

### 17. Shuttle streaming

- **Organism**: the plasm streams back and forth with a period of about 2 minutes (Jones 2010, p. 129 [J]; Tero et al.
  2007, Sec. 2 [V]; Marbach et al. 2023: 1 to 2 min [V]; Kramar and Alim 2021: 100 to 250 s [H]; 60 to 200 s, cited
  in Whiting et al., logic gates, p. 1 [V]).
- **Model**: none. The flow is a mean over the period, as in Tero et al. 2007 (Sec. 6). The roles of the foods change
  every 300 steps, 10 min. Jones' Fig. 7 shows one tracer agent that moves back and forth; Jones gives random differences in the
  strength of the path and collisions between agents as the cause (p. 137), not a period. The app has no tracer (`TODO.md`, Later).
  The view draws grains that move with the mean flow and swing back and forth once in 2 minutes, with the picture of
  the tubes or without it (ADR 0034, amendments of 2026-11-14; ADR 0095). The swing is in the picture alone: it has one period and one phase in the
  whole network, and no result depends on it. A model of the pumping is a later step (`TODO.md`, Later).

### 18. Food is eaten

- **Model**: food never runs out. Covered food (Adamatzky and Jones 2010) lowers the scent of a food while agents
  cover it, and it comes back when they leave. Slime mold always has this rule (ADR 0153).
- **Jones' own rule** [V]: the value that a source projects is decremented while an agent covers the source, until the
  source is consumed (Jones and Adamatzky 2012, p. 7). The app does not have this rule.

### 19. Pattern classes after the life conditions

- **Jones** [J]: reticular patterns resemble growth on rich food, labyrinthine ones low food, islands hostile
  conditions (Jones 2010, p. 142). This is Jones' analogy, without a measurement of the organism.
- **Organism**: on a rich medium the plasmodium grows as a mesh with a sheet at the front, and under starvation or
  with repellents as trees of branches (Takamatsu et al. 2009 [A]). Its shape is compact and its exploration slow at
  high concentrations of nutrients or of salt; on ground that is poor in nutrients it migrates fast and keeps main
  branches (Le Verge-Serandour and Alim 2023, Sec. 4.2.1, cited there [V]). In 35 h on plain agar it leaves 5 % of its
  arena unexplored, with glucose in the agar 15 % and 35 %, and with salt 38 % (Patino-Ramirez et al. 2019, Sci. Rep.
  9: 15444, p. 3 [V]). The sources: [slime-mazes-and-the-front.md](knowledge-base/slime-mazes-and-the-front.md).
- **Model**: the classes come from SA and RA (Fig. 13 and 14). No parameter is tied to food or light. Nobody measured
  the classes, not even against Jones.

### 20. Two plasmodia that do not fuse

- **Organism** [V]: two plasmodia of one species fuse only when they are alike, in phenotype, at about 16 loci. The
  count is the sum of a review over two species; for _Physarum polycephalum_ it reports four loci for the fusion and
  three for a lethal reaction (Clark and Haskins 2012, Mycosphere 3: 131, p. 131 and 133). After a fusion of two that
  do not fit, a slow lethal reaction removes the nuclei of one side within 5 to 20 hours (p. 131). Two that do not
  fuse stay apart: they ignore each other, or one eliminates the other, and in a dish with several plasmodia one is
  usually left after some time (p. 134 and 136). Of 10 pairs of five strains of _Physarum rigidum_ one pair fused,
  and the other nine avoided each other in all 100 encounters. In a third of the encounters that ended in avoidance
  the two stopped without touching, in many cases 0.1 to 1 mm apart, for 13 min to about 7 h (Masui, Satoh and Seto
  2018, J. Phys. D 51: 284001, p. 3 to 5). Three strains showed no difference between ground that their own strain
  had explored and ground of another strain (Briard et al. 2020; a research helper read it, and nobody checked it
  again). The sources: [slime-mazes-and-the-front.md](knowledge-base/slime-mazes-and-the-front.md), "Several
  plasmodia". Pieces of one culture do fuse, after a delay: their growth fronts leave a strip of free substrate
  between them at 10 h and merge by 16 h (Jones and Adamatzky 2015, p. 4, Fig. 3), and eight pieces on one gel are one
  cell after 8 h (Tsuda et al. 2012, p. 5).
- **Model**: each strain has a flow of its own, so no flux passes from the tubes of one strain into the tubes of another
  (ADR 0031). The strains keep apart by a negative weight on each other's trail (Fogleman 2020). That is a rule of
  this app: plasmodia that do not fit do turn away from each other, but no number of the app is fitted to them. The
  model has no fusion, no lethal reaction, and no strain that eliminates another.
- **Measured** (ADR 0032, again with the food sites of ADR 0029, amendment 2026-11-14 (2); seed 1, WebGPU): in Rival
  networks each of two strains keeps a network on all ten foods from step 4,002 to step 12,002, with 3,749 and 2,994
  agents at the end (2,993 and 2,730 with the sites before). On the Tokyo map each of two strains holds 40 to 42 of the
  42 food sites in every sample from step 2,002 on, and 42 and 42 at step 14,002 (38 to 42 before): a strain now
  covers a food from any of its cells. With the rule of ADR 0053 (the same seed): in Rival networks all ten foods from
  step 2,002 on, with 3,225 and 3,135 agents at the end; on the Tokyo map 39 to 42 of the 42 food sites from step 2,002
  on, and 42 and 42 at step 14,002. With ADR 0054 (the same seed): in Rival networks all ten foods from step 3,002 on,
  with 2,341 and 2,318 agents at the end; on the Tokyo map, with its flow strength of 2.8, 40 to 42 of the 42 food
  sites from step 2,002 on, and 42 and 42 at step 14,002. The numbers of the organism in the docs, the distance and the time of an
  encounter, are other measures: nothing is compared.

### 21. Growth toward the cathode of a current

- **Organism**: in an electric field 13 of 16 pieces had grown more toward the cathode than toward the anode after
  six hours, and no piece changed its direction (Tsuda, Jones, Adamatzky and Mills 2011, arXiv:1204.1752, p. 4 [V]).
  The other 3 did not grow toward the anode: they grew branches downward (same page). With two more current sources
  in the way the front split in two, the smaller front was gone after 16 hours, and the rest reached the sinks after
  21 hours (p. 5, Fig. 6 [V]).
- **Model**: the Electrode tool ([ADR 0047](adr/0047-an-electrode-tool-and-the-scene-electrotaxis.md)). A cathode is
  a source above 0 and an anode one below 0 of Jones' one map, ±255 per step at Electrode strength 1, as the model of
  the same paper has them (p. 10 [V]). The scene Electrotaxis runs that model with a mean over 15 × 15 cells. The
  lattice, the places of the electrodes and the decay of 0.01 are this app's choice: the paper gives none.
- **Measured** (ADR 0047, the scene Electrotaxis, 10 seeds on each backend, 2026-11-15): the colony moves toward the
  cathodes in 10 of 10 runs and never turns. Its mean is 50 to 53 cells of the 100 to the cathodes at step 450 and 84
  to 87 at step 800. With the poles swapped it goes the other way in 10 of 10 runs, and without the electrodes it
  stays.
- **Limits**: the direction of the model is fixed by the field, so it has no run like the 3 of 16 of the organism
  that grew sideways.
  The model of the paper lets its field settle for 400 steps first and has the oscillatory motor mode; the app has
  neither. The split of the front at more current sources (Fig. 12 of the model) is not measured. The docs hold no
  number of the organism for a time or a speed. In the extended model the tool is this app's reading, measured
  against nothing.

### 22. A network around repellents draws their Voronoi diagram

- **Organism** [V]: a plasmodium that fills a round arena, with repellents put onto it and attractants around the
  border, adapts its network so that it avoids the repellents and stays joined to the border. The network
  approximates the Voronoi diagram of the repellents (Jones and Adamatzky 2015, arXiv:1503.06973, p. 3, Sec. 2.1 and
  Fig. 2, from Shirakawa et al. 2009 and Shirakawa and Gunji 2010, which nobody of this project read). Salt grains
  repel (p. 2, Fig. 1). The paper gives no number for the fit.
- **Model**: the repellent source of the Jones model (row 13, ADR 0044), the mean over 5 × 5 cells (ADR 0046) and
  growth and shrinkage (ADR 0025), with the values of the paper (p. 7). The scene Voronoi diagram has seven repellent
  dots and a ring of food at the rim, read from the paper's Fig. 6a and 10
  ([ADR 0048](adr/0048-the-scene-voronoi-diagram.md)).
- **Measured** (ADR 0048, `research/voronoi/README.md`; step 10,000, 30 seeds on each backend): 0.87 of the network's
  cells lie within 3 cells of an edge of the Voronoi diagram of the dots (WebGL2 0.84; cells at random 0.12), and the
  network covers 0.91 of the length of the edges (0.88). It is the whole diagram, 12 edges and seven cells, in 26 of
  30 runs (21 of 30). With a weaker repellent the network is a hybrid, as in the paper: 6 to 9 of the 12 edges at
  strengths of 0.025 to 0.15. A path between two foods stands 20.8, 34.0 and 50.2 cells off its line with one, two
  and three repellents beside it; the paper's Fig. 8, read from its pixels, has 16.5, 32.5 and 51.
- **Limits**: the comparison is with the geometry and with the figures of the paper's model, not with the organism.
  The paper gives no lattice and no strengths; they are read from its figures or chosen (ADR 0048).

### 23. Avoidance of its own slime

- **Organism**: the plasmodium leaves slime where it was, and it avoids ground with slime. In a Y-maze with food at
  both ends, 39 of 40 plasmodia chose the arm without slime; with slime on both arms they showed no preference
  (n = 23). Through a U-shaped trap 96 % of 24 reached the goal within 120 h on blank agar, and 33 % on agar coated
  with slime, and the mean speed did not differ (Reid et al. 2012, PNAS 109: 17490 [V]; the coordinator read the
  full text on 2026-11-17).
  Plasmodia on plain agar usually do not cross their own path, and they often turn away at a distance from the trail.
  Plasmodia below 0.65 mm² do not avoid, and they cross their trail from 3 h on (Tröger, Goirand and Alim 2024, PNAS
  121: e2312611121, p. 3 to 6 [V]). Slime is a cue for "no food here", and a plasmodium that perceives food enters
  ground with slime (Reid et al. 2013, Behav. Ecol. 24: 812 [A]). A second cue stays in ground that was rinsed to
  remove the slime: ground that a starved plasmodium explored is avoided (16 % chose it), ground of a well-fed one
  attracts (88 %), and three strains showed no difference between their own ground and that of another strain
  (Briard et al. 2020, Phil. Trans. R. Soc. B 375: 20190470 [V]; the coordinator read the full text on 2026-11-17,
  without the supplement). Against it: fed plasmodia on plain
  agar grew over ground that they had left as often as chance gives it (Patino-Ramirez et al. 2019, Sci. Rep. 9:
  15444, p. 4 [V]). Nobody measured how long slime lasts: 3 h to 6 days are reported. The sources:
  [slime-mazes-and-the-front.md](knowledge-base/slime-mazes-and-the-front.md), "Slime".
- **Model**: a slime field (ADR 0055; `docs/model.md`, 6.9), which the rules of the growth front read (ADR 0088;
  `docs/model.md`, 6.11): a part of the front with only slime within 6 cells takes 40 times less flux than a part near
  ground without slime (the settings Weight on slime and Reach to fresh ground), and the plasm streams to where the
  flux goes. Without those rules only Slime repels reads the slime (below). In the extended model a
  cell gets a stamp in every step in which it holds plasm, and it has slime for the Slime life time after the last
  such step. The field is one for all strains (the owner's decision of 2026-11-16, ADR 0052). A brush paints slime, as
  Reid et al. 2012 coat their agar with it. The picture shows the slime as a wet film on the ground that is thick
  where a tube stayed, so the film keeps the shape of the tube (ADR 0057): the organism leaves the slime sheath of a
  tube behind as a collapsed tube, its slime track (Clark and Haskins 2015, p. 646 [V]). For this the field holds an
  amount of slime per cell, which no rule reads. A full tube builds the full amount in 2.3 hours of model time; that
  rate is a choice of this app, and no source gives one. The default of the life time, 144 hours, is the longest
  avoidance of slime that a source reports; no source measured the life time. An agent still enters any open cell, and
  a child is born onto ground with slime as onto blank ground. The nearest rule that acts is starved ground, with the
  flow on: where a tube starved, the flow memory D stays low for about the Slime life time (ADR 0054; ADR 0055,
  decision 5). No agent divides on a cell with D below 0.01, and no child is born onto one, for 0.62 times the life
  time: 3.7 days at the default (`docs/model.md`, 8.4, 8.5 and 9; ADR 0053; row 16). This mark fits the second cue of
  the organism, the one of Briard et al. 2020. It is on ground where a tube starved only, not on every cell that the
  colony left, and it stops no move. It is a mark of each strain, where Briard et al. found no difference between
  strains.
- **Measured**: without the rules of the growth front the slime changes no run: every scene keeps its bytes (ADR 0055,
  Results). In a Y-maze after Reid et al. 2012, as research code with 40 seeds, the app without those rules has no
  preference: 19 runs for the blank arm and 20 for the arm with slime. Rules that are not in the app ran there as
  variants (ADR 0056). A lower weight for slime in the pick of a birth, the rule of the plan, gives 26 : 11. A rule for
  the moves gives 40 : 0 and no preference with slime on both arms, but its colony is 3.6 times slower on slime, and
  the plasmodium is not slower. So neither rule was built, and the avoidance came with the growth front of stage 4
  (ADR 0088, below). Since ADR 0054 the
  mark of starved ground keeps a colony with growth out of ground that it left: in the Snail maze the blind branches
  stay empty until the mark has faded (row 2). Agents still walk onto such ground.
- **The scenes of Reid et al. 2012** (ADR 0066, ADR 0088) run the rules of the growth front in their version on
  Extended. The
  Y-maze with slime has the layout of ADR 0056 and slime on its left arm, and its colony starts on the base without
  food, as the plasmodium of the paper; Y-maze, both slimed and Y-maze without slime are the two controls of the paper.
  The dish Slime everywhere is 8.6 cm wide and coated with slime; its colony starts 1 cm inside the rim, and a well of
  glucose of 5 mm lies opposite. Measured (ADR 0088; WebGPU with 40 seeds per case of the Y-maze, WebGL2 with 40, 10 and
  10; the dish with 10 per case on each backend): with slime on one arm the colony reaches the food of the blank arm
  first in 40 of 40 runs on each backend (the organism: 39 of 40), after a median of 3,358 steps, 1.9 h of model time.
  With slime on both arms it shows no preference (20 : 20; 5 : 5 on WebGL2), as the organism, and it reaches the first
  food 1.06 times as late as without slime (p 0.00007; the paper gives no time). Without slime 66 : 74 over 140 runs (p
  0.55) and 5 : 5. In the dish the colony reaches the glucose after 11,453 and 11,518 steps with the slime and 11,418
  and 11,387 without it (1.00 and 1.01 times; p 0.88 and 0.41), as the plasmodia of the paper (n = 13 and 16). The
  prototype of stage 4 gives the same numbers (ADR 0074). Not measured: the positions of the start and of the well in
  the dish of the paper, which this app chose; the trap of the paper; old slime, which the paper used.
- **A second rule, for agents that share cells** ([ADR 0134](adr/0134-slime-repels.md); `docs/model.md`, 6.13; all
  scenes on Slime mold): every cell with slime gives off a repellent that spreads beyond the slime, and the sensors of every agent flee it. That a
  substance spreads from slime is an invention; plasmodia on plain agar do turn away at a distance (Tröger et al. 2024).
  Measured in the same Y-maze, 7 times as fine, on WebGPU: with slime on one arm the blank arm is first in 40 of 40 runs
  (the organism: 39 of 40). With slime on both arms 42 right, 29 left and 9 at once (80 runs, p 0.15), and
  the first food comes 1.08 times as late as without slime.
- **The scenes of Reid on Slime mold** (ADR 0147, with the rules of ADR 0143): with slime on one arm the blank arm is
  again first in 40 of 40 runs, by 47 steps or more. With slime on both arms the left food was first in 23 of 40 runs,
  and without slime too: no preference, as in the experiment. On slime the first food comes 8 % later. In the dish Slime
  everywhere the colony reaches the glucose in 3 of 3 runs after 3,703 steps in the mean, and after 3,248 in the same
  dish without slime (3 seeds). So it needs 14 % more steps on slime. Reid et al. saw no difference.

### 24. Veins form a tree that follows Murray's law

- **Organism** [V]: a plasmodium that leaves an arena through one exit builds a tree of veins: the veins get thicker
  toward the exit, and they fork again and again toward the rim. At 57 junctions the radii follow
  r0^n = r1^n + r2^n with a median n of 3.15; the mean lies between 2.53 and 3.29 (Akita et al. 2017, J. Phys. D 50:
  024001, Sec. III.E). Murray's law is n = 3. The sheet between the veins gets thinner at the same rate all over the
  arena, with a time constant of 6 to 7 h in a circle of 10 mm (Sec. III.B). These trees drain an arena: no source of
  the docs measures the exponent behind a growing front. Behind a front many veins form side by side, and they join
  to one main vein farther back (Schenz 2019, doctoral thesis, Sec. 3.1.4 and 4.2.2; row 6). In nature the front is
  the sink that gives the flow its direction (the same thesis, Sec. 5.1, p. 68). The sources:
  [slime-mazes-and-the-front.md](knowledge-base/slime-mazes-and-the-front.md), "The front" and "Models of a front".
- **Model**: the flow (ADR 0029). Flux runs only between food sites with a role (`docs/model.md`, 8.2 and 8.4). A
  tube that leads only to a growing front carries no flux, so no tree forms toward a front. Between foods the tubes
  do branch. With the rules of the growth front of stage 4 the front is a sink of the flow, and in the scene Crown of
  veins main veins fork toward the rim of one sheet (row 6; ADR 0087). The thickness of a tube is a number of agents,
  and the picture draws a radius from the flow memory (row 3; ADR 0034). The rule has f(Q) = Q^1.8 / (1 + Q^1.8). By the relation n = 4/μ of Akita et al. (Eq. 7), a rule
  f = Q^μ gives Murray's law at μ = 4/3; an exponent of 1.8 gives n = 2.2 where the flux is small, and no fixed n
  where f saturates. This is an inference of this project, not a measurement. Slime mold has the
  shear at the wall in place of f: at rest D goes with Q^(4/3), so by the same relation n = 3, Murray's law (`docs/model.md`, 8.9, rule 7; ADR 0143).
- **Measured**: nothing. Nobody measured an exponent at the branchings of the app.

### 25. Gates of channels and food

- **Organism**: two plasmodia are the inputs, and an output is 1 when plasmodium grows into its channel. Adamatzky (2010,
  arXiv:1005.2301) had 32 of 42 trials right for a gate with the outputs AND and OR (our sum): 17 of 22, 9 of 13 and 6 of 7
  for the inputs 01, 10 and 11. At a crossing without a gradient a plasmodium went straight on in 21 of 28 trials.
  Tsuda, Aono and Gunji (2004) built gates from channels with food at the ends; a later paper (Whiting et al. 2014,
  arXiv:1406.2021) gives 100 % for their OR and 69 % for their AND. Nobody here read the paper of 2004 itself.
- **Model**: another mechanism. One colony covers the nearer food, OR, and stops. With two, y covers OR first. x flees the
  trail of y, spreads, takes over most of the ground of y and OR, and then finds AND. Without the rule for covered food this
  fails. The layout, the weights and the growth were tuned by hand until the table was right (ADR 0121).
- **Measured**: at step 8,000 each of the rows 01, 10 and 11 was right in 160 of 160 runs on WebGPU and in 35 of 35 on
  WebGL2. This rate is no match with the organism: the app is right more often, because it was built to be. The time of the
  answer was not compared. With the plan of Jones and Adamatzky (2010), on the CPU, the row 11 was right in 65 % of 400
  runs with the rules of the app, and in 78 % with the rules of the paper ([research/circuits](../research/circuits/README.md)).

### 26. A tube as a wire that breaks and heals

- **Organism**: a tube carries a current: it fed an array of six LEDs. After a cut it healed in 6 to 9 hours in 12 experiments
  (Adamatzky 2013, arXiv:1309.3583). Heat opens a tube like a relay contact: at about 40 °C its resistance rose from 3 MΩ to
  about 10,000 MΩ (Walter and colleagues 2015, arXiv:1512.02483). For light we found no such experiment. Against it speaks
  Nakagaki et al. (2007, PRL 99, 068104): a main tube between two foods stayed in light of up to 95,000 lux. The slime mold does
  leave a lit part of its body when it has dark ground beside it (Chen and Alim 2023).
- **Model**: Light stops growth (ADR 0050) and the light avoidance of the sensors break a tube together. Neither does it alone.
  But some agents still walked through the light. So these scenes have two more rules, both inventions of this app (ADR 0132): no agent
  moves through the light, and plasm that no way joins to a food starves. The second has the right direction and the wrong
  time: what is cut off is gone after 230 to 400 steps, and a real piece lives for days. The channels fill with slime
  evenly. A living slime mold thins out and pulls back.
- **Measured** (ADR 0132, 6 seeds on two backends): the lamps of the four scenes were right within 300 steps after 382 of 444 changes,
  and 570 steps was the longest wait. Behind a closed switch the slime dies, and it must first grow back. After a cut across
  the tube the lamp was on again after 70 steps. These are rates of the app, not of the organism, and the
  walls and the light do the computing. The times were not compared: these scenes have no time scale.

## What the model does not do

- No oscillation and no shuttle streaming (row 17).
- Food is never eaten (row 18).
- A length and a time scale exist only in part. Thirty steps are one minute for the rules of the flow only; the help of
  Flow in the tubes states it (`flowHelp` in `src/model/params.ts`). On Slime mold a cell is 0.077 mm. The Maze, the
  Foraging maze, the Corn maze, the Y-maze, Slime everywhere, Shortest path and Steiner tree then have about the size of
  their experiment. Fleeing light, Food ring and Shrinking plasmodium have none to compare, and the maps are smaller
  than the real one (ADR 0147). On Extended the Tokyo scene, the Y-maze and Slime everywhere have 0.54 mm per cell. The
  scenes on Jones have no length and no time.
- The growth of Jones 2011 has no speed to set: on the Tokyo scene on Extended the colony reaches the foods about ten times as fast
  as the organism, and its network stands after 7 to 13 h of model time against 26 h (row 6).
- The thickness of a tube is a count of agents, not a radius; the radius in the picture of the tubes is a drawing of
  the flow memory (ADR 0034). The flux runs on the grid cells, not on a graph of tubes, and all foods that a strain
  covers give or take at once, in the flow of that strain, where Tero et al. 2010 draw one pair per step. So the flow
  is this app's rule, built from Tero's model, and its strength has this app's unit (ADR 0029, Consequences).
- The local pressure solver is off the exact flux: 3 to 7 % per cell in a settled network, 9 to 25 % after a new draw
  of roles, and far off while the colony grows fast (ADR 0029, decision 6). With the food sites of decision 17: 2 to
  10 % from 200 steps after a draw on, 10 to 31 % 100 to 175 steps after it, and about half in the first 50 steps
  (amendment 2026-11-15). A larger radius of its momentum settles a fixed network sooner, but lets the errors of a
  growing colony run off, so the radius stays (same amendment).
- Without the rules of the growth front, the front has no sheet and no zones by age, and no vein forms toward it: the
  flux runs only between foods (rows 6 and 24). With the rules, the Crown of veins has a thick even sheet and a few main
  veins, not the many fine veins of the organism (row 6).
- The slime acts through two rules (row 23): with the rules of the growth front, a part of the front with
  only slime around it takes less flux, and on Slime mold slime gives off a repellent that the sensors flee. No birth
  reads it.
- In Living dish the living plasm stays: 99 % of its most lives at step 12,000 (6.7 h of model time) and 98 % at step 24,000 (2 seeds,
  [ADR 0143](adr/0143-tubes-with-walls-and-the-smell-of-new-food.md); before, half was gone at step 12,000). In the organism the mass read from pictures changes by
  less than 10 % within an hour (Marbach et al. 2023, Appendix 1). The net thins bit by bit, as that of the
  organism does over 6 to 13 h (Nakagaki et al. 2004, Fig. 2): from step 9,000 (5 h) to step 24,000 (13 h) its cells with a tube fall to a third (2 seeds,
  2026-12-31). The rate behind it, 0.0004 per step, was chosen for that. So one tube without flow stands for hours, where the organism loses it within 15 to 40 min (row 4).
- Without food, or with one food, the colony of Living dish grows to its Capacity and stays: its flow needs two foods. A real one
  leaves a place without food, or it shrinks. With two foods close together the full net stands for 3.6 h, and then
  57 and 59 % of its cells with a tube go within 1.4 h (2 seeds). The organism takes 6 to 13 h.
- The rules of shared cells ([ADR 0109](adr/0109-rules-of-agents-that-share-cells.md)): sensors and steps that grow with
  the trail, uneven steps and the limit of a crowd. Slime mold always runs them. Closed rim and Siege run them for their
  look: a net
  of thick tubes behind an almost closed rim ([ADR 0110](adr/0110-the-scene-closed-rim.md)), and four rival strains
  ([ADR 0112](adr/0112-the-scene-siege.md)). Nobody measured the rules against the organism. Row 6
  compares one thing of Closed rim, the profile behind its rim, and it does not match
  ([ADR 0115](adr/0115-both-worlds-stay.md)).
- Light is a repellent source, the rule of Jones' papers for repellents such as salt. The light rule of Jones'
  papers, weaker sensors on a lit agent, is not built (row 13). Dryness is not modelled.
- Two strains never fuse: no flux passes between strains (row 20; [ADR 0031](adr/0031-a-flow-for-every-strain.md),
  decision 4).
- The Jones model never runs the flow (ADR 0029, decision 1). Rows 1 to 7, 14 to 16 and 24 hold for Slime mold and
  Extended only.
- The app differs from Jones 2010 in one point: agents update in parallel, where Jones picks them in random order (ADR
  0008). Where Jones 2011 is silent, the app chose: a growth count includes the agent itself, and a child gets a random
  heading (ADR 0024, decision 6; ADR 0025).

## Open measurements

The organism has a number in the docs, and the model was never measured:

- how much the tubes beside a new food dilate, and when (row 14; Kramar and Alim 2021);
- the life of one tube after its flux stops, and the delay of its answer (row 4; Marbach et al. 2023);
- the longer of two tubes between two foods disappears (row 3; Tero et al. 2007);
- the coverage of the land over time against the panels of Fig. 1, and the second protocol (row 1 and 6; Tero et al.
  2010);
- the paths of the maze of 2000, in a scene with its four routes (row 5; Nakagaki et al. 2000, Fig. 1d);
- the exponent at the branchings of the tubes (row 24; Akita et al. 2017).

The model has a number, and the docs hold none of the organism:

- the scenes of Jones 2010 (rows 8 to 11; row 8 has the organism's numbers for the Coarsening network only), the reach of the food scent (row 12), the times of the Foraging maze, and the
  length of the Maze's tube over its shortest route (row 5: the docs hold the route lengths, the times and the paths
  of Nakagaki et al. 2000, and no length of its tube).

Neither side is measured, not even against Jones: Plateau's angles, Jones' Fig. 6, 9, 11 to 14, 20 and 23, the time
until a wound closes, the tracer of Fig. 7, and how far the tubes of Fleeing light keep from the lamp.

## How to add a row or a number

- An organism's number names its paper, page, section or figure, and its mark [V], [H], [J] or [A]. A number without
  a source stays out.
- A model number names its ADR section, the commit, the seeds, the backend and the scene's settings.
- A constant that was chosen to give a number makes that number "Fitted".
- A new measurement updates its row here in the same pull request.
