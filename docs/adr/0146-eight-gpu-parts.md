# 0146: Eight GPU parts in CI

- Status: accepted with the owner's review of the pull request (ADR 0014: it changes `.github/workflows/ci.yml`). An
  agent prepared it on its own initiative.
- Date: 2027-01-01
- Extends [ADR 0128](0128-nine-e2e-shards-and-six-gpu-parts.md).

## Context

- CI stops a part of the tests after 30 minutes. Pull request 249 reached that limit in three runs, each time in one of the
  GPU parts. After its tests took a third of the time, all parts passed, and the longest still took 29.2 min.
- The same tests take about twice as long on one runner as on another. The engine tests of WebGPU took 153 s in one run and
  373 s in another.

## Decision

**The GPU tests outside `sim.gpu.test.ts` run in three shards for each backend**, in place of two. With the times of the
last run of pull request 249, the longest part falls from 29 to about 23 min on a slow runner.

The e2e tests keep nine shards. With the times of that run, eight to thirteen shards were computed: ten and eight are
worse, and eleven to thirteen save 1.5 min at most, since one shard holds two tests of five minutes.

## Consequences

- A run has 17 test jobs in place of 15. That stays below the 20 jobs that GitHub runs at once.
- The required check stays `verify`. It needs every part, as before.
- A new file of GPU tests can still tip the parts, since Vitest shares them out by a hash of their path.
