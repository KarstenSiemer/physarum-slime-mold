# The numbers of the rules by the trail

This page belongs to [how-the-closed-rim-forms.md](how-the-closed-rim-forms.md). `margin-tables.py` makes the tables
from the settings (`.jsonl`) and the scores (`.csv`) of the runs, which lie in the archive of the logs
([README.md](README.md), The study of the closed rim). All runs are of 2026-12-21. The lists ran on WebGPU, the runs in
the app on both backends.

## What the score measures

A program, `match.py`, draws a dump of the trail as the camera of the owner's video would see it. It compares 14 groups
of measures with the picture of the video at the same size of the colony. The total is a weighted root mean square of
the groups, √(Σ w · g² / Σ w), so the mean of the columns of a `.csv` does not give it. The weights w are our choice:
net 4, fans 3, body and grades 2, spectrum, tubes and order 0.5, dust 0.25, the other six 1. The spectrum and the dust
are the largest gaps to the video, and the total hardly counts them. A size outside the range of the video adds to it. 0
is the same picture. About 1 is the distance between one half of the colony in the video and the other half. The program
is not in this repository: it cannot run without the video, and it holds numbers that were measured on it.

- **Lower is nearer.** Fans, spectrum, net and symmetry are four of the groups: the filled heads at the rim, the
  fineness of the texture, one joined net of tubes, and the lean to the axes and the diagonals of the grid.
- **A dump counts** when the radius of the colony is 1.3 to 3.14 times the start disc and no part is at the edge of the
  grid. A run is the mean over its dumps.
- **A difference below about 0.35 from one seed means nothing.** The three seeds of one case, z-d, gave 2.35, 2.38 and
  2.03 at step 100. Runs with several dumps in range differ less (the next table), but two sets that look unlike can
  also have the same total.
- **It does not order the good runs reliably.** An agent graded 19 dumps by eye. Over all 19 the rank correlation with
  the total is 0.84. Among the 9 with the best total it is −0.04, among the 9 with the best grade 0.25 (`scripts/eye.py`
  in the archive; equal grades share their mean rank). The weights of the groups were also set with these grades in
  view, so 0.84 is no independent check. It throws out bad runs. Choose among good ones by the picture.
- The rows of one table are not equal runs: a random search changes all values at a time, and a colony that never
  leaves its disc has no row. So a mean per value is a hint, not a proof.

The same case with another seed:

| List | Cases with 2 or 3 seeds | Median range of the total | Largest range |
| ---- | ----------------------- | ------------------------- | ------------- |
| rd   | 12                      | 0.05                      | 0.17          |
| ab   | 14                      | 0.05                      | 0.21          |
| fi   | 4                       | 0.06                      | 0.16          |

## The lists

404 cases in all. "In range" counts the runs with at least one dump that counts. The scores of aa to ee were made for
this page. "Best" is the lowest total with the number of its dumps in range.

| List | What was varied                                                  | Cases | Seeds             | Grid, agents per cell, steps  | In range | Median, best total       | Main result                                                                   |
| ---- | ---------------------------------------------------------------- | ----- | ----------------- | ----------------------------- | -------- | ------------------------ | ----------------------------------------------------------------------------- |
| v    | Step and sensor distance by the trail, full trail, decay         | 12    | 1                 | 1,024², 1 or 3, 1,200         | 11       | 2.47, v-m03-4 1.95 (1)   | Sensors alone 2.93, steps alone 2.54, both with a step of 0.3 to 4 cells 1.95 |
| w    | 5 agents per cell, deposit by the root, values of v              | 12    | 1                 | 1,024², 5, 800                | 12       | 2.96, w-n5-r100 2.38 (3) | The front runs too fast: 7 of 12 runs have one dump in range                  |
| x    | One blur pass, shorter distances, angles, decay, crowd limit     | 12    | 1                 | 1,024², 2, 5 or 8, 800        | 12       | 2.56, x-k 2.11 (3)       | Fewer agents (2 per cell) are nearest                                         |
| y    | Two passes, full trail of 25 to 40, decay, angles, agents        | 12    | 1                 | 1,024², 1, 2 or 5, 4,000      | 3        | 2.12, y-i 1.86 (1)       | 9 runs pass the size of the video before step 100: no answer                  |
| z    | One form, z-d; each rule left out; agents, random turn           | 12    | 3 for z-d, else 1 | 1,024² dish, 2, 3 or 5, 4,000 | 5        | 2.75, z-d-n2 1.92 (1)    | By eye: a fixed step gives a cross, no root puts all trail in a few loops     |
| aa   | Extra distance 30 or 50, step 5 or 8, powers, angles             | 12    | 1                 | 2,048², 1.25, 600             | 11       | 2.35, aa-1 1.98 (4)      | The smaller values are nearest: 30 cells, a step of 5                         |
| bb   | Uneven steps of 0.5 in all; each value of aa-5                   | 16    | 1                 | 2,048², 1.25 or 2.5, 450      | 13       | 2.44, bb-2 1.95 (3)      | No change stands out                                                          |
| cc   | Angles of 45, step 8 to 12, angles by the trail                  | 16    | 1                 | 2,048², 1.25, 450             | 16       | 2.14, cc-7 1.89 (1)      | No change stands out                                                          |
| dd   | Power 2 to 4 for the sensors, distance 0.5 to 2                  | 16    | 1                 | 2,048², 1.25, 450             | 16       | 2.43, dd-4 2.14 (4)      | More dumps in range (70 of 80), no better total                               |
| ee   | Power 2 to 3, angles of 30 and 37, decay                         | 16    | 1                 | 2,048², 0.6 or 1.25, 700      | 16       | 2.57, ee-4 2.22 (3)      | A closed film by eye, but dim: worse totals                                   |
| ra   | Random draw of 13 values                                         | 60    | 1                 | 1,536², 0.4 to 1.25, 400      | 58       | 2.18, ra-60 1.65 (4)     | Fewer agents are nearer: 0.4 per cell 2.09, 1.25 per cell 2.38                |
| rb   | Random draw of 18: look ahead, cap, angles by the trail, order   | 72    | 1                 | 1,536², 0.3 to 0.6, 400       | 36       | 2.27, rb-58 1.50 (2)     | Moving first 2.02, sensing first 2.48 (18 runs each)                          |
| rc   | Random draw near the best of rb, moving first, look ahead 2 to 4 | 64    | 1                 | 1,536², 0.4 to 0.9, 600       | 59       | 1.78, rc-44 1.29 (4)     | Look ahead 4: 1.67, 3: 1.76, 2: 1.93                                          |
| rd   | 6 runs of rc, sensors between the cells or not; 8 changes        | 32    | 2, the changes 1  | 1,536², 0.4 to 0.9, 800       | 32       | 1.47, rd-18 1.30 (5)     | Reading between the cells is worse: 1.55 against 1.37 (12 runs each)          |
| ab   | rc-57 and rc-12 with one rule left out or changed                | 28    | 2                 | 1,536², 0.4 to 0.7, 700       | 28       | 1.44, ab-3 1.25 (3)      | The net needs the root (next part)                                            |
| fi   | Four simple forms                                                | 12    | 3                 | 1,536², 0.4 or 0.6, 1,000     | 12       | 1.41, fi-5 1.25 (3)      | A 1.29 and B 1.31 are equal, C and D are worse                                |

Before these lists came 85 measured runs of the scene Crown of veins, 3 of them without a change and 82 with one of 40
changes. `margins.csv` has the depth of the sheet of each run, the speed of its front and the empty ground behind it.
Then came runs of agents that share cells with fixed settings or with a cap of the trail. The best total of those with a
cap alone is 2.89 (x-dens2, 2 dumps). Lists before v are not in the table.

The changes of Crown of veins that other pages name, at step 16,000. The depth is the median over the arcs of the rim,
in cells. The command `sheet` of `margin-tables.py` prints all runs.

| Change                                                     | Runs       | Seeds | Depth of the sheet | Speed of the front, cm/h |
| ---------------------------------------------------------- | ---------- | ----- | ------------------ | ------------------------ |
| no change                                                  | base-crown | 3     | 12.5 to 13.9       | 1.4 to 1.6               |
| no births of Jones' rule (`jonesOff`)                      | c-jonesOff | 2     | 11.0 to 11.9       | 1.4 to 1.6               |
| paid births with fewer than 6 agents in 5 × 5 cells        | c-paid6    | 2     | 9.6 to 10.1        | 0.9                      |
| the same with fewer than 9                                 | c-paid9    | 2     | 12.1 to 12.5       | 1.2                      |
| the same with fewer than 12                                | c-paid12   | 2     | 12.6 to 13.0       | 1.4 to 1.6               |
| sinks in squares of 8 cells that switch every 1,000 steps  | c-patch8   | 2     | 9.2 to 10.3        | 0.9 to 1.0               |
| sinks in squares of 16 cells that switch every 2,000 steps | c-patch16  | 2     | 8.5 to 9.9         | 1.2                      |
| sinks in squares of 16 cells that never switch             | c-patchFix | 2     | 9.5 to 9.8         | 1.0 to 1.2               |
| the flow rule without saturation, up to 4                  | c-unsat4   | 2     | 12.6 to 13.8       | 1.4 to 1.5               |
| the same with half the factor and the exponent 4/3         | c-unsat4p  | 2     | 13.0 to 13.3       | 1.5 to 1.6               |
| a risk of death of 0.003 per step behind the rim           | c-pores003 | 2     | 12.4 to 13.4       | 1.4 to 1.5               |
| a risk of death of 0.01 per step behind the rim            | c-pores01  | 2     | 11.0 to 12.5       | 1.5 to 1.6               |
| half the push of the front                                 | c-push05   | 2     | 12.2 to 12.9       | 0.9                      |

The colony that never leaves its disc: in rb 36 of 72 runs stay below 1.3 times the disc up to step 400. By the look
ahead: 0 cells 1 of 13, 3 cells 4 of 24, 6 cells 13 of 17, 12 cells 18 of 18. Among the runs of rb that move first and
that are in range, the mean total is 2.02 without a look ahead (4 runs) and 2.05 with 3 cells (11 runs).

## ab: one rule left out

Every run against the same start with all rules (rd, same seeds), at steps 300 and 500, the only steps that both lists
have.

| Start | Change                          | Total, seeds 1, 2 | Total | Fans | Spectrum | Net  | Symmetry |
| ----- | ------------------------------- | ----------------- | ----- | ---- | -------- | ---- | -------- |
| rc-57 | all rules                       | 1.32, 1.29        | 1.31  | 1.19 | 2.88     | 0.91 | 0.71     |
|       | no noise of the step            | 1.41, 1.31        | 1.36  | 1.14 | 2.51     | 0.91 | 1.09     |
|       | no root and no cap              | 1.81, 1.80        | 1.80  | 1.19 | 3.65     | 2.01 | 0.64     |
|       | no cap                          | 1.32, 1.29        | 1.31  | 1.19 | 2.88     | 0.91 | 0.71     |
|       | fixed angles                    | 1.33, 1.47        | 1.40  | 1.44 | 2.35     | 0.90 | 0.76     |
|       | power 2 for sensors and step    | 1.38, 1.47        | 1.43  | 1.14 | 2.67     | 1.17 | 0.65     |
|       | power 1 for the step            | 1.32, 1.31        | 1.32  | 1.14 | 3.03     | 1.08 | 0.66     |
| rc-12 | all rules                       | 1.43, 1.38        | 1.41  | 0.92 | 3.50     | 0.88 | 0.79     |
|       | no noise of the step            | 1.62, 1.59        | 1.61  | 1.44 | 2.94     | 1.18 | 0.99     |
|       | deposit by the count, no root   | 1.64, 1.65        | 1.64  | 0.99 | 4.05     | 1.62 | 0.98     |
|       | cap at 1.5 times the full trail | 1.83, 1.77        | 1.80  | 2.17 | 3.54     | 1.30 | 0.72     |
|       | fixed angles                    | 1.48, 1.47        | 1.47  | 1.32 | 3.67     | 0.95 | 0.85     |
|       | power 2 for sensors and step    | 2.03, 1.74        | 1.89  | 1.73 | 3.23     | 1.34 | 0.72     |
|       | power 1 for the step            | 1.43, 1.38        | 1.41  | 0.92 | 3.50     | 0.88 | 0.79     |
|       | 0.7 agents per cell             | 1.62, 1.59        | 1.60  | 1.34 | 3.91     | 1.20 | 0.84     |
|       | 0.45 cells on bare ground       | 1.48, 1.45        | 1.47  | 1.02 | 3.89     | 0.90 | 0.92     |

- **The net needs the root.** Without it the net is worse in both starts (0.91 to 2.01 and 0.88 to 1.62). Only rc-12 is
  a test of the root alone. The lever `rootDeposit:16x60` holds the root and the cap of rc-57, and the run without it
  has neither. There the trail of a cell can go to 5 · n / 0.4 = 12.5 · n, so a cap of 60 would act from 5 agents on.
- **Uneven steps** change the total little (0.05 and 0.20). By eye all 4 runs without them are diamonds, and the
  symmetry is worse in both starts.
- **"No cap" at rc-57 is no test.** The cap was 60 and with the root the trail ends at 50, so the runs are equal to the
  start byte for byte. The same holds for "power 1 for the step" at rc-12: its power is 1 already. So 4 of the 28 runs
  repeat a run of rd. They show that a run with the same seed gives the same bytes.
- **Fixed angles** cost 0.09 and 0.07, below the noise. The group of the fans loses 0.25 and 0.40.
- **Power 2** changes the sensors and the step together. No run tests the cube of the sensors alone here. The means of
  rc by this power are the only hint for it (Full means: rc).
- **The look ahead was not left out here.** Runs in the app did that later (the part after the next).

## fi: the forms with 3 seeds

No cap, fixed angles, power 3 for the sensors and 1 for the step, extra distance 30, look ahead 4, uneven steps 0.5.
Dumps at steps 400, 700 and 1,000.

| Form                                             | Total, seeds 1, 2, 3 | Total | Fans | Spectrum | Net  | Symmetry |
| ------------------------------------------------ | -------------------- | ----- | ---- | -------- | ---- | -------- |
| A                                                | 1.31, 1.25, 1.30     | 1.29  | 1.39 | 2.46     | 0.96 | 0.62     |
| B                                                | 1.31, 1.28, 1.34     | 1.31  | 1.05 | 3.31     | 1.12 | 0.61     |
| C: B with a step of 0.45 and 0.6 agents per cell | 1.48, 1.52, 1.63     | 1.54  | 1.75 | 3.55     | 1.22 | 0.85     |
| D: C with a sensor angle of 45                   | 1.49, 1.50, 1.50     | 1.50  | 1.16 | 3.55     | 1.43 | 0.90     |

| Form | Sensor distance | Sensor, rotation angle | Step   | Full trail | Decay | Random turn | Crowd limit | Agents per cell |
| ---- | --------------- | ---------------------- | ------ | ---------- | ----- | ----------- | ----------- | --------------- |
| A    | 1.5             | 45, 45                 | 0.45–5 | 40         | 0.4   | 0.05        | 16          | 0.6             |
| B    | 1               | 37, 45                 | 0.3–5  | 30         | 0.3   | 0.02        | 64          | 0.4             |
| C    | 1               | 37, 45                 | 0.45–5 | 30         | 0.3   | 0.02        | 64          | 0.6             |
| D    | 1               | 45, 45                 | 0.45–5 | 30         | 0.3   | 0.02        | 64          | 0.6             |

By eye at step 700: A is round in all 3 seeds and has the finest mesh. B has wider heads and larger holes. C and D lean
to a diamond.

Form A has 1,415,578 agents. The study has no clean time of a step, because two runs shared the GPU. The change that
brings the rules into the app measured it: 2.36 ms on WebGPU and 5.85 ms on WebGL2 (M3 Pro, steps 300 to 850, seed 1).

## The runs in the app

The rules as settings of the app, on the branch that brings them in. 1,536 × 1,536 cells, Chromium on an M3 Pro.

| Form                     | Steps          | Total per seed, from seed 1        | Total | Fans | Spectrum | Net  | Symmetry |
| ------------------------ | -------------- | ---------------------------------- | ----- | ---- | -------- | ---- | -------- |
| A                        | 400, 700       | 1.31, 1.53, 1.45                   | 1.43  | 1.78 | 2.69     | 0.82 | 0.68     |
| A with a look ahead of 0 | 400, 700       | 2.08, 1.98, 2.05                   | 2.04  | 2.88 | 3.67     | 1.58 | 0.54     |
| A                        | 400, 1000      | 1.43, 1.65, 1.37, 1.47, 1.36, 1.28 | 1.43  | 1.87 | 2.47     | 0.98 | 0.70     |
| A                        | 400, 700, 1000 | 1.41, 1.55, 1.48                   | 1.48  | 2.17 | 2.48     | 0.91 | 0.70     |
| B                        | 400, 700, 1000 | 1.30                               | 1.30  | 0.99 | 3.29     | 0.98 | 0.77     |

- **The look ahead.** Only this setting differs between the first two rows. The gap is 0.61. The seeds of one row lie
  0.10 to 0.22 apart. The runs without it are too large for the score at step 1,000 (3.33 to 3.38 times the start disc,
  against 2.76 to 2.78), so the two rows compare steps 400 and 700. At step 1,000 the group of the fans does not show
  the heads: 2.92 to 2.95 with the look ahead and 2.76 to 2.77 without it.
- **The size of the colony.** Cells that hold trail above 0.5 at step 1,000, seeds 1, 2, 3: 12.6, 12.7 and 12.5 % with a
  look ahead of 4, 24.4, 24.6 and 25.5 % with 0.
- **The two backends.** The trail maps of form A are equal byte for byte: seeds 1 to 6 at steps 400 and 1,000, seed 1
  at step 700, and seeds 1, 4, 5 and 6 at step 1,500. WebGPU did not run seeds 2 and 3 to step 1,500.
- **The app against the levers.** The runs are not equal byte for byte. The app writes the same formulas with other
  arithmetic (k · k · k in place of a power, a sum in place of a mix), and one other rounding is enough for another
  run. The first steps fit this: at step 2 the two trail maps are equal byte for byte, at step 20 they differ in 1,913 of
  56,291 cells with trail, and at step 100 in almost all of them (seed 1, WebGPU). By the score the app is a little worse, and the ranges overlap: at
  steps 400 and 1,000 form A has 1.28 to 1.65 in the app (6 seeds) and 1.23 to 1.38 with the levers (3 seeds). Form B
  has 1.30 in the app and 1.31 with the levers (seed 1).
- **A long run** of form A, seed 1, on WebGPU. The radius is 5.40 times the start disc at step 4,000, 6.65 at step 8,000
  and 6.78 at step 16,000. The colony is at the edges of the grid from step 8,000 on. 40 % of the cells hold trail at
  step 8,000 and 42 % at step 16,000. The score does not count these steps: the colony is larger than in the video.
- **How closed the rim is.** We take 1,440 directions from the center and the outermost trail above 0.5 in each. The
  table gives the share of the directions where this trail lies less than 12 cells inside the farthest trail within 3°
  to each side. The twigs and the gaps grow with the colony: with 6 % of the median radius in place of 12 cells the
  share stays at 0.84 to 0.90 up to step 2,500 and is 0.78 at 4,000. So the outline keeps its shape, and the picture at
  2,500 and 4,000 shows what changes: thin twigs in place of filled heads. `scripts/rim.py` in the archive makes the
  numbers from the dumps, which are too large for the archive.

  | Step  | Seeds      | Share, 12 cells | Share, 6 % of the radius (seed 1) |
  | ----- | ---------- | --------------- | --------------------------------- |
  | 400   | 1 to 6     | 0.80 to 0.86    | 0.84                              |
  | 1,000 | 1 to 6     | 0.63 to 0.68    | 0.88                              |
  | 1,500 | 1, 4, 5, 6 | 0.54 to 0.59    | 0.90                              |
  | 2,500 | 1          | 0.41            | 0.86                              |
  | 4,000 | 1          | 0.31            | 0.78                              |

## Full means: rc

| Setting                                             | Value | Runs | Total | Fans | Spectrum | Net  | Symmetry |
| --------------------------------------------------- | ----- | ---- | ----- | ---- | -------- | ---- | -------- |
| Sensor distance on bare ground                      | 1     | 21   | 1.73  | 1.50 | 3.27     | 1.33 | 0.98     |
|                                                     | 1.5   | 38   | 1.82  | 1.65 | 3.26     | 1.33 | 1.07     |
| Extra sensor distance                               | 30    | 33   | 1.70  | 1.46 | 3.21     | 1.33 | 1.03     |
|                                                     | 40    | 26   | 1.90  | 1.77 | 3.33     | 1.34 | 1.04     |
| Power of the share, sensors                         | 2     | 19   | 1.95  | 1.76 | 3.27     | 1.44 | 1.08     |
|                                                     | 2.5   | 26   | 1.73  | 1.55 | 3.28     | 1.26 | 1.06     |
|                                                     | 3     | 14   | 1.67  | 1.46 | 3.24     | 1.31 | 0.94     |
| Full trail                                          | 30    | 33   | 1.83  | 1.66 | 3.43     | 1.38 | 1.02     |
|                                                     | 40    | 26   | 1.73  | 1.52 | 3.06     | 1.28 | 1.06     |
| Step on bare ground                                 | 0.2   | 22   | 1.89  | 1.64 | 3.31     | 1.43 | 1.16     |
|                                                     | 0.3   | 20   | 1.79  | 1.63 | 3.35     | 1.31 | 0.94     |
|                                                     | 0.45  | 17   | 1.65  | 1.51 | 3.12     | 1.22 | 1.00     |
| Step on full trail                                  | 3     | 13   | 1.79  | 1.75 | 2.79     | 1.23 | 0.94     |
|                                                     | 4     | 23   | 1.78  | 1.63 | 3.28     | 1.27 | 1.08     |
|                                                     | 5     | 23   | 1.79  | 1.47 | 3.53     | 1.45 | 1.05     |
| Power of the share, step                            | 1     | 22   | 1.77  | 1.61 | 3.33     | 1.37 | 1.11     |
|                                                     | 1.3   | 15   | 1.75  | 1.50 | 3.25     | 1.23 | 0.98     |
|                                                     | 1.6   | 22   | 1.83  | 1.65 | 3.22     | 1.36 | 1.00     |
| Sensor angle                                        | 37    | 25   | 1.71  | 1.43 | 3.29     | 1.31 | 0.99     |
|                                                     | 45    | 34   | 1.84  | 1.72 | 3.25     | 1.35 | 1.07     |
| Rotation angle                                      | 37    | 28   | 1.81  | 1.63 | 3.32     | 1.32 | 1.08     |
|                                                     | 45    | 31   | 1.76  | 1.57 | 3.22     | 1.34 | 1.00     |
| Decay                                               | 0.3   | 30   | 1.84  | 1.59 | 3.39     | 1.37 | 0.99     |
|                                                     | 0.4   | 29   | 1.73  | 1.60 | 3.14     | 1.29 | 1.09     |
| Agents per cell                                     | 0.4   | 16   | 1.67  | 1.58 | 3.14     | 1.18 | 0.82     |
|                                                     | 0.6   | 14   | 1.79  | 1.64 | 3.04     | 1.32 | 1.21     |
|                                                     | 0.9   | 29   | 1.85  | 1.59 | 3.44     | 1.42 | 1.08     |
| Crowd limit                                         | 16    | 32   | 1.75  | 1.59 | 3.25     | 1.29 | 1.05     |
|                                                     | 64    | 27   | 1.82  | 1.61 | 3.28     | 1.38 | 1.03     |
| Random turn                                         | 0.02  | 32   | 1.82  | 1.57 | 3.30     | 1.37 | 1.09     |
|                                                     | 0.05  | 27   | 1.75  | 1.63 | 3.23     | 1.29 | 0.98     |
| Cap of the trail, times the full trail (0: none)    | 0     | 22   | 1.79  | 1.62 | 3.33     | 1.25 | 1.09     |
|                                                     | 1.5   | 37   | 1.78  | 1.58 | 3.23     | 1.38 | 1.01     |
| Sensor angle on full trail (0: as on bare ground)   | 0     | 31   | 1.80  | 1.69 | 3.24     | 1.33 | 0.89     |
|                                                     | 30    | 28   | 1.77  | 1.49 | 3.29     | 1.34 | 1.20     |
| Rotation angle on full trail (0: as on bare ground) | 0     | 30   | 1.82  | 1.70 | 3.22     | 1.32 | 0.98     |
|                                                     | 30    | 29   | 1.75  | 1.49 | 3.31     | 1.34 | 1.09     |
| Look ahead                                          | 2     | 18   | 1.93  | 1.70 | 3.67     | 1.42 | 1.15     |
|                                                     | 3     | 23   | 1.76  | 1.59 | 3.19     | 1.31 | 1.01     |
|                                                     | 4     | 18   | 1.67  | 1.51 | 2.96     | 1.27 | 0.95     |

## Full means: rd

The runs with sensors between the cells hold the 8 changes too, and these start from rc-57 only. So compare the values
of "Sensors read between the cells" by the 12 pairs in the list above, not by this table.

| Setting                                             | Value | Runs | Total | Fans | Spectrum | Net  | Symmetry |
| --------------------------------------------------- | ----- | ---- | ----- | ---- | -------- | ---- | -------- |
| Sensor distance on bare ground                      | 1     | 12   | 1.48  | 1.26 | 3.12     | 1.12 | 1.19     |
|                                                     | 1.5   | 18   | 1.54  | 1.30 | 2.91     | 1.22 | 0.91     |
|                                                     | 2     | 1    | 1.89  | 1.66 | 2.97     | 1.37 | 0.79     |
|                                                     | 2.5   | 1    | 2.19  | 1.88 | 3.34     | 1.53 | 1.07     |
| Extra sensor distance                               | 20    | 1    | 1.59  | 1.79 | 2.43     | 1.26 | 0.59     |
|                                                     | 30    | 31   | 1.55  | 1.30 | 3.02     | 1.20 | 1.03     |
| Power of the share, sensors                         | 2.5   | 12   | 1.48  | 1.30 | 3.07     | 1.15 | 1.19     |
|                                                     | 3     | 20   | 1.59  | 1.33 | 2.97     | 1.23 | 0.91     |
| Full trail                                          | 30    | 8    | 1.41  | 1.02 | 3.45     | 1.10 | 0.92     |
|                                                     | 40    | 24   | 1.60  | 1.42 | 2.86     | 1.23 | 1.05     |
| Step on bare ground                                 | 0.3   | 8    | 1.48  | 1.27 | 3.35     | 1.11 | 1.03     |
|                                                     | 0.45  | 23   | 1.58  | 1.34 | 2.90     | 1.23 | 1.03     |
|                                                     | 0.6   | 1    | 1.39  | 1.16 | 2.59     | 1.14 | 0.66     |
| Step on full trail                                  | 4     | 8    | 1.49  | 1.33 | 3.27     | 1.14 | 1.02     |
|                                                     | 5     | 23   | 1.57  | 1.32 | 2.92     | 1.22 | 1.00     |
|                                                     | 7     | 1    | 1.48  | 1.28 | 2.76     | 1.13 | 1.30     |
| Power of the share, step                            | 1     | 16   | 1.46  | 1.26 | 3.05     | 1.13 | 1.16     |
|                                                     | 1.3   | 16   | 1.64  | 1.38 | 2.96     | 1.27 | 0.87     |
| Sensor angle                                        | 37    | 16   | 1.46  | 1.26 | 3.05     | 1.13 | 1.16     |
|                                                     | 45    | 16   | 1.64  | 1.38 | 2.96     | 1.27 | 0.87     |
| Rotation angle                                      | 37    | 4    | 1.56  | 1.57 | 3.18     | 1.15 | 1.13     |
|                                                     | 45    | 28   | 1.55  | 1.28 | 2.98     | 1.21 | 1.00     |
| Decay                                               | 0.3   | 4    | 1.41  | 0.97 | 3.53     | 1.07 | 0.92     |
|                                                     | 0.4   | 28   | 1.57  | 1.37 | 2.93     | 1.22 | 1.03     |
| Agents per cell                                     | 0.4   | 4    | 1.41  | 0.97 | 3.53     | 1.07 | 0.92     |
|                                                     | 0.6   | 11   | 1.71  | 1.48 | 2.80     | 1.29 | 0.87     |
|                                                     | 0.9   | 17   | 1.48  | 1.30 | 3.02     | 1.17 | 1.13     |
| Crowd limit                                         | 16    | 20   | 1.60  | 1.38 | 2.80     | 1.25 | 1.03     |
|                                                     | 64    | 12   | 1.46  | 1.21 | 3.36     | 1.12 | 0.99     |
| Random turn                                         | 0.02  | 12   | 1.43  | 1.10 | 3.18     | 1.12 | 1.12     |
|                                                     | 0.05  | 20   | 1.62  | 1.45 | 2.90     | 1.25 | 0.96     |
| Cap of the trail, times the full trail (0: none)    | 0     | 12   | 1.41  | 1.10 | 3.25     | 1.11 | 0.97     |
|                                                     | 1.5   | 20   | 1.64  | 1.45 | 2.86     | 1.25 | 1.04     |
| Sensor angle on full trail (0: as on bare ground)   | 0     | 24   | 1.59  | 1.39 | 2.98     | 1.23 | 0.95     |
|                                                     | 30    | 8    | 1.44  | 1.11 | 3.09     | 1.11 | 1.22     |
| Rotation angle on full trail (0: as on bare ground) | 0     | 4    | 1.41  | 0.97 | 3.53     | 1.07 | 0.92     |
|                                                     | 30    | 28   | 1.57  | 1.37 | 2.93     | 1.22 | 1.03     |
| Look ahead                                          | 3     | 8    | 1.49  | 1.33 | 3.27     | 1.14 | 1.02     |
|                                                     | 4     | 22   | 1.52  | 1.29 | 2.90     | 1.18 | 1.01     |
|                                                     | 5     | 1    | 2.01  | 1.58 | 3.16     | 1.58 | 0.96     |
|                                                     | 6     | 1    | 2.16  | 1.61 | 3.06     | 1.59 | 1.24     |
| Seed                                                | 1     | 20   | 1.61  | 1.37 | 2.98     | 1.25 | 1.00     |
|                                                     | 2     | 12   | 1.46  | 1.24 | 3.05     | 1.12 | 1.05     |
| Sensors read between the cells                      | 0     | 12   | 1.37  | 1.17 | 3.07     | 1.08 | 0.95     |
|                                                     | 1     | 20   | 1.66  | 1.40 | 2.97     | 1.27 | 1.05     |
| Run of rc that it starts from                       | 1     | 4    | 1.48  | 1.24 | 2.66     | 1.16 | 1.51     |
|                                                     | 9     | 4    | 1.40  | 1.24 | 2.85     | 1.13 | 1.08     |
|                                                     | 12    | 4    | 1.41  | 0.97 | 3.53     | 1.07 | 0.92     |
|                                                     | 33    | 4    | 1.42  | 1.08 | 3.37     | 1.14 | 0.92     |
|                                                     | 46    | 4    | 1.56  | 1.57 | 3.18     | 1.15 | 1.13     |
|                                                     | 57    | 12   | 1.71  | 1.48 | 2.82     | 1.32 | 0.86     |

## Full means: ab

The two starts differ in many values at a time, so only the rows of "Case" and "Seed" are a comparison. The dumps are
those of steps 300, 500 and 700.

| Setting                                             | Value                           | Runs | Total | Fans | Spectrum | Net  | Symmetry |
| --------------------------------------------------- | ------------------------------- | ---- | ----- | ---- | -------- | ---- | -------- |
| Sensor distance on bare ground                      | 1                               | 16   | 1.55  | 1.27 | 3.58     | 1.17 | 0.85     |
|                                                     | 1.5                             | 12   | 1.39  | 1.20 | 2.71     | 1.13 | 0.67     |
| Power of the share, sensors                         | 2                               | 4    | 1.57  | 1.24 | 3.00     | 1.21 | 0.67     |
|                                                     | 3                               | 24   | 1.46  | 1.24 | 3.24     | 1.14 | 0.79     |
| Full trail                                          | 30                              | 16   | 1.55  | 1.27 | 3.58     | 1.17 | 0.85     |
|                                                     | 40                              | 12   | 1.39  | 1.20 | 2.71     | 1.13 | 0.67     |
| Step on bare ground                                 | 0.3                             | 14   | 1.57  | 1.30 | 3.55     | 1.21 | 0.83     |
|                                                     | 0.45                            | 14   | 1.39  | 1.18 | 2.86     | 1.09 | 0.71     |
| Power of the share, step                            | 1                               | 16   | 1.48  | 1.22 | 3.51     | 1.13 | 0.83     |
|                                                     | 1.3                             | 8    | 1.42  | 1.28 | 2.70     | 1.17 | 0.72     |
|                                                     | 2                               | 4    | 1.57  | 1.24 | 3.00     | 1.21 | 0.67     |
| Sensor angle                                        | 37                              | 16   | 1.55  | 1.27 | 3.58     | 1.17 | 0.85     |
|                                                     | 45                              | 12   | 1.39  | 1.20 | 2.71     | 1.13 | 0.67     |
| Decay                                               | 0.3                             | 16   | 1.55  | 1.27 | 3.58     | 1.17 | 0.85     |
|                                                     | 0.4                             | 12   | 1.39  | 1.20 | 2.71     | 1.13 | 0.67     |
| Agents per cell                                     | 0.4                             | 14   | 1.55  | 1.27 | 3.55     | 1.16 | 0.85     |
|                                                     | 0.6                             | 12   | 1.39  | 1.20 | 2.71     | 1.13 | 0.67     |
|                                                     | 0.7                             | 2    | 1.53  | 1.23 | 3.79     | 1.22 | 0.81     |
| Crowd limit                                         | 16                              | 12   | 1.39  | 1.20 | 2.71     | 1.13 | 0.67     |
|                                                     | 64                              | 16   | 1.55  | 1.27 | 3.58     | 1.17 | 0.85     |
| Random turn                                         | 0.02                            | 16   | 1.55  | 1.27 | 3.58     | 1.17 | 0.85     |
|                                                     | 0.05                            | 12   | 1.39  | 1.20 | 2.71     | 1.13 | 0.67     |
| Cap of the trail, times the full trail (0: none)    | 0                               | 18   | 1.52  | 1.18 | 3.46     | 1.21 | 0.81     |
|                                                     | 1.5                             | 10   | 1.41  | 1.34 | 2.74     | 1.04 | 0.71     |
| Sensor angle on full trail (0: as on bare ground)   | 0                               | 14   | 1.40  | 1.22 | 2.83     | 1.11 | 0.69     |
|                                                     | 30                              | 14   | 1.56  | 1.26 | 3.58     | 1.19 | 0.86     |
| Rotation angle on full trail (0: as on bare ground) | 0                               | 18   | 1.53  | 1.29 | 3.43     | 1.14 | 0.83     |
|                                                     | 30                              | 10   | 1.39  | 1.15 | 2.79     | 1.17 | 0.68     |
| Seed                                                | 1                               | 14   | 1.49  | 1.25 | 3.21     | 1.13 | 0.80     |
|                                                     | 2                               | 14   | 1.47  | 1.24 | 3.20     | 1.16 | 0.75     |
| Case                                                | power 1 for the step            | 4    | 1.33  | 0.94 | 3.17     | 0.94 | 0.70     |
|                                                     | fixed angles                    | 4    | 1.42  | 1.41 | 2.90     | 0.95 | 0.72     |
|                                                     | cap at 1.5 times the full trail | 2    | 1.69  | 1.73 | 3.49     | 1.31 | 0.75     |
|                                                     | no cap                          | 2    | 1.25  | 1.10 | 2.63     | 0.92 | 0.65     |
|                                                     | 0.7 agents per cell             | 2    | 1.53  | 1.23 | 3.79     | 1.22 | 0.81     |
|                                                     | power 2 for sensors and step    | 4    | 1.57  | 1.24 | 3.00     | 1.21 | 0.67     |
|                                                     | 0.45 cells on bare ground       | 2    | 1.41  | 1.06 | 3.76     | 0.86 | 0.94     |
|                                                     | no noise of the step            | 4    | 1.43  | 1.37 | 2.81     | 1.02 | 0.97     |
|                                                     | deposit by the count, no root   | 4    | 1.67  | 1.17 | 3.71     | 1.77 | 0.78     |
| Run of rc that it starts from                       | 12                              | 16   | 1.55  | 1.27 | 3.58     | 1.17 | 0.85     |
|                                                     | 57                              | 12   | 1.39  | 1.20 | 2.71     | 1.13 | 0.67     |

## Full means: fi

| Setting                        | Value                                            | Runs | Total | Fans | Spectrum | Net  | Symmetry |
| ------------------------------ | ------------------------------------------------ | ---- | ----- | ---- | -------- | ---- | -------- |
| Sensor distance on bare ground | 1                                                | 9    | 1.45  | 1.32 | 3.47     | 1.25 | 0.79     |
|                                | 1.5                                              | 3    | 1.29  | 1.39 | 2.46     | 0.96 | 0.62     |
| Full trail                     | 30                                               | 9    | 1.45  | 1.32 | 3.47     | 1.25 | 0.79     |
|                                | 40                                               | 3    | 1.29  | 1.39 | 2.46     | 0.96 | 0.62     |
| Step on bare ground            | 0.3                                              | 3    | 1.31  | 1.05 | 3.31     | 1.12 | 0.61     |
|                                | 0.45                                             | 9    | 1.44  | 1.43 | 3.18     | 1.20 | 0.79     |
| Sensor angle                   | 37                                               | 6    | 1.43  | 1.40 | 3.43     | 1.17 | 0.73     |
|                                | 45                                               | 6    | 1.39  | 1.27 | 3.00     | 1.20 | 0.76     |
| Decay                          | 0.3                                              | 9    | 1.45  | 1.32 | 3.47     | 1.25 | 0.79     |
|                                | 0.4                                              | 3    | 1.29  | 1.39 | 2.46     | 0.96 | 0.62     |
| Agents per cell                | 0.4                                              | 3    | 1.31  | 1.05 | 3.31     | 1.12 | 0.61     |
|                                | 0.6                                              | 9    | 1.44  | 1.43 | 3.18     | 1.20 | 0.79     |
| Crowd limit                    | 16                                               | 3    | 1.29  | 1.39 | 2.46     | 0.96 | 0.62     |
|                                | 64                                               | 9    | 1.45  | 1.32 | 3.47     | 1.25 | 0.79     |
| Random turn                    | 0.02                                             | 9    | 1.45  | 1.32 | 3.47     | 1.25 | 0.79     |
|                                | 0.05                                             | 3    | 1.29  | 1.39 | 2.46     | 0.96 | 0.62     |
| Seed                           | 1                                                | 4    | 1.40  | 1.32 | 3.22     | 1.18 | 0.80     |
|                                | 2                                                | 4    | 1.39  | 1.28 | 3.16     | 1.19 | 0.75     |
|                                | 3                                                | 4    | 1.44  | 1.41 | 3.27     | 1.18 | 0.67     |
| Case                           | A                                                | 3    | 1.29  | 1.39 | 2.46     | 0.96 | 0.62     |
|                                | B                                                | 3    | 1.31  | 1.05 | 3.31     | 1.12 | 0.61     |
|                                | C: B with a step of 0.45 and 0.6 agents per cell | 3    | 1.54  | 1.75 | 3.55     | 1.22 | 0.85     |
|                                | D: C with a sensor angle of 45                   | 3    | 1.50  | 1.16 | 3.55     | 1.43 | 0.90     |
| Run of rc that it starts from  | 12                                               | 9    | 1.45  | 1.32 | 3.47     | 1.25 | 0.79     |
|                                | 57                                               | 3    | 1.29  | 1.39 | 2.46     | 0.96 | 0.62     |
