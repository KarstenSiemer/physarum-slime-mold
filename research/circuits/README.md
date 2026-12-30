# Slime circuits: a gate that computes by growing

Date: 2026-12-24. The study behind the scene "Slime gate: OR and AND" (ADR 0121). A computer run, no living organism.

## The story

**The question.** Jones and Adamatzky (2010) let model slime mold grow through channels to two foods. An input is a colony
that starts or does not start. An output is 1 when slime reaches its food. In their plan one food means OR and one means AND. Can this app do the same?

**First try: the plan of the paper, on the CPU.** Rows 01 and 10 were nearly always right. Row 11, both inputs on, was right in 78 % of 400
runs with the rules of the paper and in 65 % with the rules of the app. The paper has 82 %. The error is the error of the paper: x
turns to y, and the food AND stays empty. Numbers and controls: [RESULT.md](RESULT.md).

**Second try: our own layout, in the real engine.** About 260 settings of the paper's shape failed. A cross works: x comes from
the left, y from the right, OR lies near the crossing and AND farther away. Two strains with different weights replace the one strain
of the paper. We searched distances and weights by hand until the gate was right.

**The result.** At step 8,000 every counted run is right: 160 of 160 per row on WebGPU and 35 of 35 on WebGL2, from two studies
that share no code. With 160 of 160 the true error can still be up to about 2 %.

**How it works.** One colony alone goes to the nearer food, OR, and stops there. With both, y reaches OR first, and a covered food
gives almost no scent. x flees the trail of y, spreads and takes over most of the ground of y, OR too. Then it finds AND. The
number of covered foods equals the number of colonies, although x covers most of both. AND means "OR is taken already".

**The limits.**

- We built the logic in. The slime does not show it by itself. "The nearest pair of start and food joins first, then the next" gives the
  same table, but x does not follow this rule: it takes over OR too.
- Row 11 needs time. At step 2,000 no run is right, at step 4,000 46 of 60. Until then the outputs show a clean wrong answer.
- Long after step 8,000 a single colony sometimes goes on to AND: 1 of 100 and 1 of 20 runs at step 16,000.
- It is a poor base for a computer. The output is a covered food, not a signal that a next gate can use. A half adder does not work
  yet: its row 01 is right in 0 of 12 runs.
- Living gates have another plan and another mechanism. The nearest one had 32 of 42 trials right (our sum): [SOURCES.md](SOURCES.md),
  1.1 and 1.2.

## Files

| File                    | What                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `SOURCES.md`            | the papers: living gates, model gates, wires, and the plan of the paper in cells       |
| `RESULT.md`             | the plan of the paper on the CPU: search, final runs, controls                         |
| `gate.ts`, `gate.c`     | the CPU model of the paper's gates; `check.ts` compares the two, `search.ts` runs them |
| `verify.c`, `verify.ts` | a second program for the same gates; its counts: `verify.tsv`                          |
| `field.ts`, `near.ts`   | the scent alone, and the rule "nearest pair first"                                     |
| `counts.tsv`            | the counts of the search                                                               |
| `app/NOTES.md`          | the gate in the real engine: result, controls, what failed, the half adder             |
| `app/gate.json`         | the gate as the app has it; `app/export.ts` writes it                                  |
| `app/layouts.ts`        | the cross, and the two tries at a half adder                                           |
| `app/run.gpu.test.ts`   | the first study; `app/go.sh` starts it, `app/count.ts` counts                          |
| `app/check/`            | the second study, with its own reading                                                 |
| `app/table.ts`          | makes `app/counts.tsv` from the logs of both studies                                   |

The logs are in the archive of the research, `logs/engine/gates-0121/`; its `about.txt` names the files.
