# Circuits made of Physarum: notes and sources

Date: 2026-12-23. Reading only. No scene was built and no GPU run was made. One small CPU calculation of a scent field
(`field.ts`) belongs to these notes.

Marks: **[L]** shown with the living organism. **[S]** shown in a simulation. **[I]** only an idea. **[2nd]** a number that
I read in another paper, not in the original. **[own]** my own arithmetic, measurement or reading of the code.
**[not opened]** the page refused access. **[corrected]** changed by the second reader on 2026-12-23. **[checked]** read again
in the source by the second reader.

The second reader opened again: 1.2, 1.3, 1.4, 1.5, 1.7, the table of 1.8, wires, Schmidt 2025, CORDIS. Not opened again:
1403.4795, the course slides, 1511.05865, 1403.7350, 1306.3414, 0908.0850, 2504.03492, the GitHub page, the later version of 1.4.
Section 8 holds a CPU test with agents (`gate.ts`). It changes the advice: read it before you build.

## 1. Gates and circuits, one by one

### 1.1 Tsuda, Aono and Gunji 2004: channels and food [L]

BioSystems 73, 45–55. The original at https://eprints.soton.ac.uk/263377/ is [not opened] (HTTP 403).

- Agar channels with an attractant at the exits. Plasmodium in a channel is 1, no plasmodium is 0. Two plasmodia avoid
  each other while another way is open, and fuse when none is (described in https://arxiv.org/pdf/1005.2303, p. 2, 7).
- Correct results: AND 69 %, NOT 83 %, OR 100 %; 11 to 18 hours per gate [2nd], https://arxiv.org/pdf/1406.2021,
  introduction. The first three numbers are also in https://arxiv.org/pdf/1403.4795. I found no numbers of trials.
- Course slides say "76 %" for these gates without a derivation [2nd]:
  https://web.eecs.utk.edu/~bmaclenn/Classes/494-594-UC-F18/presentations/Physarum+Computing.pdf

### 1.2 Adamatzky 2010: ballistic gates [L]; their half adder [S]

https://arxiv.org/pdf/1005.2301 (arXiv non-exclusive licence: no reuse of figures or text).

- At a crossing without a gradient the plasmodium went straight on in 21 of 28 trials (p. 4).
- P1 gives (x AND y, x OR y). Correct: input 01 17/22, 10 9/13, 11 6/7. All rows together 32/42 = 76 % [own]. The
  paper says "exceeding 69 %", its worst row (Fig. 4a).
- P2 gives (x, NOT x AND y). Correct: 01 21/29, 10 16/27, 11 13/21. Together 50/77 = 65 % [own]. The paper says
  59 %, again the worst row. The three counts of the row 11 add up to 22, not 21: an error in the table (Fig. 4b).
- Attractants sped growth up but did not change these statistics. On nutrient agar the gates fail: the plasmodium fills every channel (p. 13).
- The half adder did not work with the living organism (p. 11). It ran only in an Oregonator model, a chemical wave
  model, not in agents.

### 1.3 Jones and Adamatzky 2010: the same agent model as this app [S]

BioSystems 101(1), 51–58; https://arxiv.org/pdf/1005.2303 (arXiv non-exclusive licence). No code found. The
supplementary videos (http://uncomp.uwe.ac.uk/jeff/gates.htm) are gone (HTTP 404).

- G1, (x AND y, x OR y): 01 20/20, 10 20/20, 11 41/50. Total 81/90 = 90 % (Fig. 7).
- G2, three inputs: 138/140 = 98.57 % (Fig. 8). With y = z = 1 the first output is NOT x. The paper names the function
  (NOT x AND y AND z, x OR y OR z). Its own Fig. 2 and Fig. 8 show 1 for the first output at x = 1, y = 0, z = 1. So the
  gate really gives z AND (x XOR y) there [own]. With z = 1 this is XOR and OR at once: 01 19/20, 10 20/20, 11 19/20.
- Half adder: 01 15/20, 10 15/20, 11 8/20. Total 38/60 = 63 % (Fig. 10). The row 00 is left out, and it is wrong by design:
  the constant 1 inputs run through and give S = 1. X and Y are put in twice by hand; the branch is not modelled.
- Row 00 of the gates is not counted either.

### 1.4 Mayne and Adamatzky 2014: gates switched by light [L]

https://arxiv.org/pdf/1403.3973 (arXiv non-exclusive licence). Later version, International Journal of General Systems
44(3), 305–313: https://uwe-repository.worktribe.com/output/843247 [not opened].

- NOT: plasmodium on electrode X, an oat flake on electrode Y, a gap of 10 mm. A green LED over Y is the input. Lamp off:
  a tube grows from X to Y and closes a circuit, output 1. Lamp on: no tube, output 0.
- NAND: a second target Z with its own LED. Output 1 if X joins Y or Z. A card keeps the light of one target off the other.
- The NOT gate took 1 to 4 days; about 25 % never grew. No count of trials and no success rate for NAND.
- Switching the lamps: the plasmodium left the lit target in all cases, in 2 to 6 hours. The NAND gate then grew to the
  dark target. The NOT gate could not be used a third time: the organism did not come back to ground it had left.
- The authors say that the delays prevent circuits of several gates such as adders.

### 1.5 Whiting, de Lacy Costello and Adamatzky 2014: frequency gates [L], circuits calculated

https://arxiv.org/pdf/1406.2021 (arXiv non-exclusive licence).

- One tube between two electrodes. Heat is input A, an oat flake input B. A computer measures the voltage and compares the
  change of its frequency with a threshold. The threshold, so the software, decides which gate it is.
- OR 90 %, AND 77.8 %, NOT 91.7 % from measured tubes; 20 to 30 minutes per gate.
- XOR 70.8 %, half adder 65 %, full adder 58.8 %, decoder 57.5 %. The method section says that these accuracies were
  calculated from the measured distributions. So they are **not** a count of living adders.
- The workshop abstract https://arxiv.org/pdf/1411.6831 swaps the numbers of AND and OR.

### 1.6 Jones, Whiting and Adamatzky 2015: adder by counting [S] and [L]

https://arxiv.org/pdf/1511.05865. The number of 1 inputs shortens a tube; a shorter tube oscillates faster; thresholds
on the frequency give sum and carry. Model: 5,000 agents in 323 × 20 cells, 10 runs per length. Organism: 10 tubes per
length, linear trend with R² = 0.81. No error rate as an adder is given. A person sets the length by hand.

### 1.7 Adamatzky and Schubert 2014: fluidic gates [L]

Materials Today 17(2), 86–91,
https://www.db-thueringen.de/servlets/MCRFileNodeServlet/dbt_derivate_00043485/1-s2.0-S136970211400025X-main_pdfa.pdf
(**[corrected]** open access, Creative Commons, no sale and no changes, stated on page 1). A touch with a hair stops the flow in a tube, and the flow takes a side tube. XOR and NOR
from the shape of a junction. The flow comes back after 59 s on average, 17 to 119 s (12 experiments). No success rate. The
authors call the gates non-electronic. This is the most honest "without electricity" of all: input by touch, output is
a flow that one sees in a microscope.

### 1.8 Harding, Koutnik, Greff, Schmidhuber and Adamatzky 2016: a search for gates [L]

https://arxiv.org/html/1607.02168. Square waves on electrodes, about 49,000 settings. **[corrected]** Table 1 has two columns with
slime mold. On normal agar: AND 13,268, OR 13,128, NAND 112, NOR 86, XOR 66, XNOR 52. With little agar: 564, 536, 10, 8, 4, 0. The authors do not know the mechanism.
The licence is the arXiv non-exclusive one.

## 2. Parts: wires, oscillators, memristors, the project

- **Wires** [L], https://arxiv.org/pdf/1309.3583: resistivity 80 to 2,560 Ω·cm, median 625 (25 experiments). An array of
  LEDs ran for 24 h in 12 of 12 experiments, with about 19 V from a supply. A cut of 1 to 2 mm heals in 6 to 9 h (12
  experiments). An electric field led the growth to the cathode in 10 of 15. The wire carries current, it makes none.
- **Oscillator** [L], https://arxiv.org/pdf/1403.7350: a tube of 10 mm has about 3 MΩ and its resistance swings by 0.59 MΩ
  with a period near 73 s (22 experiments). It needs an outside voltage.
- **Memristor: disputed.** Gale et al., https://arxiv.org/pdf/1306.3414: good curves in 2 of 11 samples and then 8 of 8. Schmidt
  et al. 2025, https://doi.org/10.1557/s43580-025-01198-8, read at
  https://publikationen.bibliothek.kit.edu/1000179554/157284556 (CC BY 4.0): none of their samples acts as a memristor;
  capacitance explains the curves. Do not call the slime mold a memristor in this app.
- **PhyChip**, https://cordis.europa.eu/project/id/316366: March 2013 to February 2016, EU part 2,099,984 €. The page gives
  aims; its tab with results is empty **[checked]**. I found no final report with a working chip. A paper of the project,
  https://pmc.ncbi.nlm.nih.gov/articles/PMC4738259 (2016, CC BY 4.0), trains tubes by voltage (10 trials for each of two
  signals) and builds no gate; its chip is a proposal **[corrected: added]**.
- **Light steering** [L], https://ar5iv.labs.arxiv.org/html/0908.0850: turn, split and stop a front with light.
  The author gives no statistics. **Travelling salesman** [L], https://arxiv.org/html/2504.03492v1: a camera, a
  computer with a neural network and a projector drive the organism; valid tours in 80 to 90 % for 4 to 8 cities. The
  computer does a large part of the work.
- **Mazes and networks** compute in another sense: the answer is a shape, not a bit. The app has these scenes
  (`docs/fidelity.md`).

I searched for living gates after 2016 and for code of the gates and found none. One agent simulation without gates:
https://github.com/pietromoro/physarum (MIT, read as a page only).

## 3. What "without electricity" can mean

- The work of growth and streaming comes from food (ATP), not from a socket. I did not open a paper that measures the power.
- The living cell is electric all the same: 1 to 10 mV over 50 to 200 s (1309.3583, p. 3 and 4).
- Channel gates (1.1, 1.2): no current in the gate. A person puts the inputs in and reads by eye or by scanner.
- Fluidic gates (1.7): no current, read by microscope.
- Light gates (1.4): LEDs at 9 V and a powered output circuit. Frequency gates (1.5): electrodes, a heater of 1.4 W, a computer.
- Fair sentence for the app: "The slime mold computes by growing; food is its fuel. Light, a camera or a computer around it
  may need current." The app itself needs a GPU.

## 4. Candidate A in detail: G1 of Jones and Adamatzky

Sizes measured by me in the picture inside the PDF [own]. It has 79 × 200 pixels, and single agents are single pixels, so
one pixel is one cell **[corrected: now certain]**: the pictures of Fig. 7 print p: 164, 287, 488 and 340, and hold exactly 164, 287,
488 and 340 dark pixels of agents. The paper gives no sizes in its text. x to the right, y down.

| Part                     | Cells                                             |
| ------------------------ | ------------------------------------------------- |
| Lattice                  | 79 × 200                                          |
| Left channel             | x 13 to 27, from the input to the output, 15 wide |
| Right channel            | x 53 to 67, 15 wide                               |
| Cross channel            | y 63 to 77, 15 wide, corners a little rounded     |
| Input x (left, long)     | room of radius about 10 at (20, 19)               |
| Input y (right, short)   | room of radius about 10 at (60, 39)               |
| Output AND (left, long)  | food at (20, 148), 61 cells, radius 4.4           |
| Output OR (right, short) | food at (60, 115), 61 cells, radius 4.4           |

G2: 138 × 168 cells, channels 15 wide. Food (output) at (120, 76) and (58, 152). **[corrected]** Fig. 5 marks the inputs of G2 with
spots of 3 × 3 cells: x (12, 79), y (47, 17), z (95, 48). They are not in the middle of their rooms. Half adder: 314 × 319 cells with 7 foods.

- **Input**: 1 = agents start in the room, 0 = the room is empty. All start at the same time.
- **Output**: agents at the food = 1. In the pictures the 5,000 at the top is probably the step (6,000 and 10,000 for G2), and
  "p" the agents: 164 for 01, 287 for 10, 488 for 11 [own reading].
- **Settings (p. 7, 8)**: SA 45°, RA 45°, SO 5; mean 7 × 7, damping 10⁻⁴; food 20 × 255; walls take the scent away;
  a food cell gives 0.001 of its scent while an agent is in its 9 × 9 block. Every 3 steps: divide with 1 to 10 agents
  in 9 × 9 after a successful move, die with more than 20 in 5 × 5. A very weak food holds each start. Deposit, step size and
  start population are not given.
- **Error**: all 9 errors are in row 11: x turns into the cross channel and fuses with y.

**Why it works** [own, `field.ts`]. The scent of the two foods alone, steady state, paper values. I read it just beside
the junction of the left channel:

| Case                     | toward OR (right) | toward AND (down) |
| ------------------------ | ----------------- | ----------------- |
| both foods free          | 1.49              | 0.29              |
| OR food covered (y came) | 0.005             | 0.275             |

So x goes to OR while it is free, and to AND once y has covered it. The choice is in the scent field. The trail is not in
this calculation. A trap: along the middle lines the way to OR is longer (85 cells from the junction, against 78).
It is shorter only because agents and scent cut the corners: about 112 against 129 cells from x. Do not make the
channels narrower without a new check.

**[corrected]** This is only the scent. With agents the trail decides too, and the gate is much less sure (section 8).

## 5. Candidate B in detail: NAND with light

The paper gives no plan in cells and no agent model. This plan is an idea [I]: a middle room X with the colony; rooms Y and
Z with food; two channels of 15 cells; a wall between Y and Z. Input A = lamp over Y, B = lamp over Z. Output 1 = a tube
joins X to Y or Z. Truth table 1, 1, 1, 0. Success rate for this app: unknown.

Risks in this app: agents may walk onto lit ground; in Tokyo with light the lit ground held 15.9 % of the network at step
2,000 (`docs/fidelity.md`, row 13). **[corrected]** Light is a repellent source, so agents do
turn away at its edge: by step 16,000 the lit ground holds 4.6 % (same row), and in the Jones model agents leave the disc of a
repellent (GPU test, ADR 0044). No test shows how fast plasm leaves a food that becomes lit. This scene does not need the flow. With the flow on, ground that
a starved tube left opens for births only after about 160,000 steps at the default slime life time (`docs/model.md`, 8.6).

## 6. What the app has and what is missing [own, read in the code]

| Need of G1              | App today                                                           | Missing                                |
| ----------------------- | ------------------------------------------------------------------- | -------------------------------------- |
| SA, RA, SO, growth rule | yes; the growth defaults are the numbers of the paper               | nothing                                |
| Covered food 0.001      | yes, block of 3 × 3 (model.md 6.5)                                  | block of 9 × 9; the effect is untested |
| Mean 7 × 7              | only in the Jones model (6.1)                                       | see the next row                       |
| Walls absorb scent      | only in the extended model (6.3)                                    | both together in one model             |
| Food 20 × 255           | **[corrected]** only the ratio to Deposit counts (section 8)        | a finer Deposit (step 0.5 today)       |
| Two or three starts     | **[corrected]** up to 4 strains with weight +1 for each other       | nothing in the extended model          |
| Input 0                 | **[corrected]** put its spot inside a wall: no cell is open there   | nothing, but untested                  |
| Weak food at the start  | one Food strength for all foods                                     | a strength per food                    |
| Reading an output       | `alive()`, `readCounts()` read the GPU; no count per food in the UI | a count per region, about 2 per second |
| Truth table, switches   | no                                                                  | a small panel for the scene            |

In the extended model today, with 4 passes of 3 × 3, Food strength 0.5 and scent decay 0.01, the field keeps the right order
(7.8e-4 right, 1.4e-4 down) but is about 2,000 times weaker than in the paper, and the source falls with the scent decay
(`emissionScale()`). **[corrected]** That is no obstacle: a deposit that is weaker by the same factor gives the same run (section 8).

Timed changes: `src/model` has no timed changes. A scene cannot switch a lamp or a food at a step. A held tool
and a painted stroke act at once. Erase clears food, walls and light together, so a lamp needs its own switch.

The electrode could be an input too (a cathode pulls), but no paper that I read builds a gate so [I].

## 7. An idea: a half adder without a cascade [I]

The half adder of the paper chains three gates for the sum and is right in 38/60. But G2 with z = 1 already gives the
sum in one gate (Fig. 8, counts of the authors, sorted by me): x y = 00 20/20, 01 19/20, 10 20/20, 11 19/20, together
78/80 = 97.5 %. The row 00 is right there too. G1 gives the carry: 81/90, its row 11 is 41/50.

**[corrected]** z = 1 is one more start that is always on, so the scene has five starts (x and y twice, z). The extended model has 4
strains, so the two gates need either two runs or several spots for one strain.

So a scene can run G2 and G1 side by side with the same two switches: sum from G2, carry from G1. If the errors are
independent, the row 11 is right in about 0.95 × 0.82 = 78 %, against 8/20 = 40 % in the paper. The paper does not say this,
and nobody ran it. It is honest only with the note that both inputs are put in twice, as in the paper.

Plan of G2 in cells (measured as in section 4): lattice 138 × 168; one channel from x (12, 79) to the food OR (120, 76), rows
69 to 83; y from the top (47, 17), columns 42 to 56; z, always 1, from (95, 48), columns 88 to 102 **[corrected]**; the way down, columns 51 to 65, to the
food SUM at (58, 152).

## 8. Check with agents on the CPU [S] [own], added by the second reader

`gate.ts` runs G1 and G2 with agents: geometry of section 4, SA 45, RA 45, SO 5, step 1, growth and shrinkage of the paper.
The agents move one after another in a random order (the app moves all at once with claims), so this is not the app. An
output is 1 if an agent stands on its food at step 5,000 (G1) or 6,000 (G2). A run of G1 takes about 2 s.
`order=sense` senses first, `gmin` is Growth minimum, `dep` the deposit, `n0` the agents at each start.

| Settings (food 20 × 255, 7 × 7, 9 × 9 cover)                               | 01    | 10    | 11    |
| -------------------------------------------------------------------------- | ----- | ----- | ----- |
| Paper                                                                      | 20/20 | 20/20 | 41/50 |
| dep 5, gmin 1, n0 50, move first                                           | 0/10  | 2/10  | 8/10  |
| dep 5, gmin 1, n0 50, sense first                                          | 5/10  | 9/10  | 4/10  |
| dep 3, gmin 1, n0 5, sense first                                           | 13/20 | 13/20 | 9/20  |
| dep 5, gmin 3, n0 5, sense first                                           | 20/20 | 19/20 | 4/20  |
| dep 1.5, gmin 3, n0 5, sense first                                         | 19/20 | 14/20 | 17/20 |
| dep 2, gmin 3, n0 5, sense first, new seeds                                | 48/50 | 40/50 | 31/50 |
| the same, walls absorb, 4 × (3 × 3), cover 3 × 3                           | 18/20 | 17/20 | 7/20  |
| Jones model of today (walls hold scent), dep 2, gmin 2, n0 50, cover 3 × 3 | 0/10  | 0/10  | 10/10 |

G2 with z = 1 (rows x y = 00, 01, 10, 11; paper 20/20, 19/20, 20/20, 19/20), gmin 3, n0 5, sense first: dep 5 gives 18/20, 15/20,
15/20, 20/20; dep 2 gives 11/20, 20/20, 20/20, 13/20.

- **The gate is a balance.** A weak trail lets one colony grow to both foods (rows 01 and 10 wrong). A strong trail pulls x to y
  (row 11 wrong, the error of the paper). No setting that I tried reaches the paper in all rows. The settings that the paper leaves
  out (deposit, start population, order, step size) decide it.
- **Food strength 20 is not needed.** The fields are linear and the sensors only compare, so only food / deposit counts. Food
  127.5 with deposit 0.125 gave the same counts, populations and times as food 5,100 with deposit 5.
- **Absorbing walls are needed.** With the walls of today's Jones model the scent goes through them, and every run ends in 11.
- The populations fit the paper: about 214, 319 and 526 agents against 164, 287 and 488; the failure in row 11 looks the same.
- **Cost** (from `sizing.ts`): both gates on 217 × 200 cells hold less than 10 MB. Four rows of 6,000 steps take 200 s at the default
  120 steps per second and 25 s at the maximum of 960, if the GPU reaches it. The first number is too long for a table that a user
  watches: raise Speed in the scene.
