# The plan of the paper on the CPU: the result

Date: 2026-12-23. A computer run, no living organism, not the app. The bars (last column) were written before the first run.
[README.md](README.md) has the short story.
**[corrected]** marks what a second reader changed on the same day, after new runs (`verify.ts`, all counts in `verify.tsv`).

## Verdict

| Right in each row           | Final run, 50 (it counts)   | Again, 50 new seeds         | All new runs, 400 per row     | Bar            |
| --------------------------- | --------------------------- | --------------------------- | ----------------------------- | -------------- |
| G1, P (rules of the paper)  | 50 / 50 / 45 passes         | 49 / 50 / **36** fails      | 394 / 398 / 311 (row 11 78 %) | 45 / 45 / 37   |
| G1, A (rules the app has)   | 50 / 49 / **32** fails      | 50 / 50 / 39 passes         | 397 / 394 / 259 (row 11 65 %) | 45 / 45 / 37   |
| G2 (z = 1), P, same setting | 47 / 48 / 49 / **34** fails | 46 / 49 / 50 / **39** fails | 376 / 390 / 391 / 316 (79 %)  | 45 in each row |

Rows: G1 01 / 10 / 11, G2 00 / 01 / 10 / 11. Settings: P dep 1, n0 5, gmin 1, step 0.5; A the same with gmin 3. The paper has 20/20,
20/20, 41/50 for G1.

- By the plan only the final run counts: P passes G1, A fails it, P fails G2. The plan then says stop, and that advice holds.
- **[corrected] One run of 50 does not decide this.** With the seeds 5001 to 5050 and the same program both verdicts of G1 turned round.
  A second program, written anew (`verify.c`), gave 40 (P) and 37 (A) with these seeds. The 400 new runs are 200 of each program.
- **[corrected] The rates of row 11:** P 78 % (95 % range 73 to 82), just above the bar of 74 % and in line with the 82 % of the
  paper; a test of 50 would fail it about 1 time in 5. A 65 % (60 to 69), below the bar; it would pass about 1 time in 9. The 45
  of the final run was luck in part.
- G2 fails in row 11 in each count. The paper has 19/20 there: the slime also reaches the food of the sum. The errors of G1 are the error of the paper: x turns into the cross channel and joins y. The food AND stays empty.

## Controls [corrected: added]

Second program, seeds 5001 to 5050, setting of P if not named, right out of 50 for 01 / 10 / 11.

| Change                                        | Right                      | What it says                                     |
| --------------------------------------------- | -------------------------- | ------------------------------------------------ |
| none                                          | 49 / 50 / 40               |                                                  |
| a covered food keeps its scent                | 43 / 50 / 1                | the cover makes the AND                          |
| no trail, only the scent of the food (a blur) | 15 / 0 / 50                | a blur fails: slime grows to both foods          |
| weak food at each start, 0.1 % of a food cell | 49 / 43 / 29               | the paper has a weak food there; P leaves it out |
| the same, 1 %                                 | 50 / 6 / 5                 | it holds x back                                  |
| all agents move at once: P, A                 | 48 / 50 / 43, 49 / 50 / 31 | nearer to the app, no clear change               |

- **"Always OR" fails row 11, "always both" fails 01 and 10. But one trivial rule passes G1 in every run:** "the nearest pair of
  start and free food joins, then the next pair" (`near.ts`; ways 76, 112, 129 cells). So G1 shows no more than this rule, less surely. The rule
  is right in three rows of G2 too and wrong in 11, the row that the slime fails.
- **P is not the full paper.** The weak food at the starts is missing (`anchor` in `gate.ts`, 0 in the plan). Its strength is not in
  the paper. Both strengths tried failed; no setting was searched for it, and here it never counts as covered.
- **Both rules matter.** Row 11, setting of P, 200 runs each: both rules of P 160, only its cover 128, only its mean 140, none 132.

## The search: 90 settings per variant, seeds 1 to 10, right out of 10 for 01/10/11

A column is variant, Growth minimum, step size: "P1 0.5" is variant P, Growth minimum 1, step size 0.5.

| dep, n0 | P1 0.5   | P1 1   | P2 0.5  | P2 1   | P3 0.5  | P3 1    | A1 0.5  | A1 1  | A2 0.5  | A2 1  | A3 0.5  | A3 1   |
| ------- | -------- | ------ | ------- | ------ | ------- | ------- | ------- | ----- | ------- | ----- | ------- | ------ |
| 1, 5    | 10/10/10 | 4/3/9  | 10/10/7 | 8/3/10 | 10/10/9 | 9/3/10  | 10/10/7 | 4/2/6 | 10/9/8  | 6/8/2 | 10/10/8 | 9/7/7  |
| 1, 20   | 10/10/8  | 5/2/7  | 10/10/7 | 8/2/9  | 10/10/7 | 10/2/9  | 10/10/7 | 5/3/6 | 9/10/7  | 9/4/7 | 10/10/7 | 9/7/4  |
| 1, 50   | 10/10/6  | 5/1/9  | 10/10/7 | 9/5/9  | 10/10/6 | 10/3/9  | 10/9/7  | 5/3/7 | 10/9/7  | 7/6/4 | 10/10/8 | 8/7/5  |
| 1.5, 5  | 10/10/4  | 6/5/4  | 10/10/8 | 9/9/9  | 9/10/5  | 10/9/7  | 9/10/6  | 2/7/6 | 9/10/5  | 8/9/3 | 10/10/4 | 8/10/7 |
| 1.5, 20 | 10/10/6  | 7/5/8  | 10/10/6 | 7/8/4  | 10/10/2 | 9/6/8   | 10/8/6  | 5/6/2 | 10/8/6  | 8/8/5 | 10/9/6  | 9/7/4  |
| 1.5, 50 | 10/10/5  | 9/4/6  | 10/10/4 | 7/8/8  | 10/10/4 | 10/4/9  | 10/10/4 | 1/6/5 | 10/9/6  | 6/8/5 | 10/9/5  | 10/7/5 |
| 2, 5    | 10/10/1  | 6/7/7  | 10/10/0 | 9/7/5  | 10/9/4  | 10/8/8  | 10/9/2  | 3/4/4 | 10/9/2  | 6/8/3 | 10/6/4  | 9/9/5  |
| 2, 20   | 10/10/2  | 10/9/4 | 10/10/1 | 8/9/7  | 10/10/1 | 10/8/10 | 10/9/2  | 3/5/1 | 10/9/2  | 8/8/3 | 10/9/1  | 9/7/2  |
| 2, 50   | 10/10/0  | 4/9/5  | 10/10/0 | 9/5/5  | 10/9/0  | 9/10/6  | 10/9/2  | 5/6/4 | 10/9/3  | 8/6/3 | 10/9/4  | 9/7/4  |
| 2.5, 5  | 10/10/1  | 5/9/7  | 10/10/0 | 9/8/7  | 10/10/0 | 10/9/7  | 10/9/3  | 3/4/5 | 10/9/5  | 9/8/3 | 10/10/3 | 9/7/3  |
| 2.5, 20 | 10/10/1  | 5/9/6  | 10/10/1 | 8/9/5  | 10/10/1 | 9/9/4   | 10/10/3 | 1/4/3 | 10/10/3 | 7/5/4 | 10/10/2 | 9/6/3  |
| 2.5, 50 | 10/10/1  | 6/8/5  | 10/9/1  | 9/9/4  | 10/9/1  | 9/9/6   | 10/9/1  | 5/9/2 | 10/9/1  | 7/9/2 | 10/8/1  | 9/8/3  |
| 3, 5    | 10/9/1   | 8/8/3  | 10/9/1  | 9/8/2  | 10/10/0 | 10/10/5 | 10/10/0 | 7/7/0 | 10/9/0  | 6/5/1 | 10/10/2 | 7/9/3  |
| 3, 20   | 10/10/0  | 10/9/4 | 10/10/0 | 10/9/3 | 10/10/0 | 10/9/6  | 10/10/2 | 3/8/1 | 10/10/1 | 8/7/1 | 10/8/0  | 10/5/2 |
| 3, 50   | 10/10/1  | 5/6/3  | 10/10/1 | 8/6/6  | 10/10/0 | 9/10/5  | 10/10/1 | 2/4/1 | 10/10/1 | 6/6/4 | 10/10/0 | 7/8/2  |

## What to keep in mind

- **The answer depends on the time of the reading.** The final seeds of P in row 11: 36 at step 4,000, 45 at 5,000, 47 at 10,000; A 28, 32, 33.
  Second program, new seeds: P 38, 40, 45; A 35, 37, 38. G2 for P at step 10,000: 47 / 50 / 50 / 34.
- **We searched for the logic.** 5 of 90 settings of P and 3 of 90 of A met the bars with 10 seeds. Of those 8, 2 of P and
  1 of A met them again with 50 new seeds (the best five: `counts.tsv`). The best setting of P is a corner of the list; the plan forbids a wider search.
- Growth minimum 1 is the value of the paper. Deposit, start population and step size are not in the paper. Not measured: the app itself, and settings outside the list.

## How it ran

- `gate.c` holds the rules of `gate.ts` (sense first). `check.ts`: 20 of 20 runs are the same; run again by the second reader.
- `search.ts` ran all stages in one go. The second reader counted the raw lines again: the list has the 90 settings of the plan, all 193 lines
  of `counts.tsv` are right, and the ranking and the choice follow the plan. The plan is older than the first run.
- The plan had no rule for a tie. `search.ts` has one: larger smallest ratio, larger sum, earlier place. It decided places 4 and 5 of A only.
