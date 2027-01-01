# 0128: Nine e2e shards and six GPU parts in CI

- Status: accepted with the owner's review of the pull request (ADR 0014: it changes `.github/workflows/ci.yml`). An
  agent prepared it on its own initiative.
- Date: 2026-12-25
- Extends [ADR 0061](0061-the-tests-of-ci-run-in-eight-jobs.md) and
  [ADR 0102](0102-six-e2e-shards-and-the-crown-test-apart.md).
- Extended by [ADR 0146](0146-eight-gpu-parts.md) (a third shard of the GPU tests for each backend).

## Context

- CI stops a part of the tests after 30 minutes. In the last run of pull request 229, three of the ten parts took 28.0 to
  28.8 min with every test green. One run before, two parts reached the limit and were cancelled.
- The runners differ by a factor of 2. So a pull request can fail with no fault of its own, and a new attempt takes half
  an hour. Pull requests 227 to 229 lost six attempts in one night, some to slow tests and some to the limit.
- The app grew in December: 124 e2e tests take 102 min (86 tests and 58 min in ADR 0102).

## Decision

1. **Nine e2e shards** in place of six. With the times of that run, the longest shard falls from 27.9 to 18.0 min. Eight
   shards would leave 24.7 min and ten 23.6 min, since the split follows the order of the files.
2. **The GPU tests outside `sim.gpu.test.ts` run in two shards for each backend**, by `--shard` of Vitest. With the times
   of that run the four parts take 12.0 to 14.8 min of tests in place of 24.1 and 27.4.
3. **Lint, types and unit tests** move to the part `rest-sim`, the shortest one (7.6 min).
4. **The test of the Y-maze moves to `reid-y-maze.spec.ts`** (2026-12-25, an agent under the owner's delegation of
   2026-11-12). Under its old name it ran in the ninth shard, behind the test of the Crown of veins. Together they took
   13.4 min in the first run of `main` that passed. In the run before, a retry of 5 min came on top, and the shard
   reached the limit. The new name sorts into the fourth shard, which took 4.9 min.

## Consequences

- A run has 15 test jobs in place of 10. The repository is public, so they cost nothing, and a run of all jobs stays below
  the 20 jobs that GitHub runs at once. Two pull requests at once wait for each other more often.
- Each more job installs the packages again, about half a minute.
- The required check stays `verify`. It needs every part, as before.
