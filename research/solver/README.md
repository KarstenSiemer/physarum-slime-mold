# The solver of Slime mold: how many iterations, and how fast

The tools behind [ADR 0150](../../docs/adr/0150-webgl2-writes-the-flux-every-second-iteration.md) and
[ADR 0151](../../docs/adr/0151-twelve-iterations-with-another-inertia.md) and [ADR 0152](../../docs/adr/0152-the-wall-reads-a-settled-flux.md).

## The story

A step of Living dish took about 22 ms on WebGL2, and 60 steps per second need 16.7. Two thirds of it went into the 16 iterations of the
solver, and most of that into writing the flux.

1. Blocks that come to rest were the first idea. Almost no block rests, so it saves nothing.
2. WebGL2 now writes the flux only every second iteration. That saves about 2.5 ms, and every bit stays (ADR 0150).
3. Fewer iterations save more, but the walls then read a worse flux. Another inertia gives that loss back. 12 iterations with it
   are as good as 16 before, and 8 are not (ADR 0151).
4. Nets between many foods still kept too many tubes. The wrong flux comes in waves: every lane draws new roles for the foods after 300 steps, and
   for about 150 steps its flux is wrong. The wall now skips a lane for that time. This brings more than 48 iterations do, for the price of 12 (ADR 0152).

## The tools

| File                  | What                                                                                                       |
| --------------------- | ---------------------------------------------------------------------------------------------------------- |
| `capture.gpu.test.ts` | runs a scene and writes its net and its foods, step by step, to `out/state/`                               |
| `playback.c`          | plays such a recording back with other solvers on the processor, and compares them with the exact solution |
| `frame.gpu.test.ts`   | the time of a step and of a whole frame, on both backends                                                  |

```sh
VITE_CAP="living-dish 104 6000 300" npx vitest run --config research/solver/vitest.config.ts research/solver/capture.gpu.test.ts
clang -O3 -ffast-math -o research/solver/out/playback research/solver/playback.c
research/solver/out/playback exact research/solver/out/state/living-dish-104-6000 none 300 10
research/solver/out/playback run research/solver/out/state/living-dish-104-6000 none 300 10 now its=12 c=0.001 m=1
research/solver/out/playback run research/solver/out/state/living-dish-104-6000 none 300 10 settled its=12 c=0.001 m=1 age=150
```

`wall: rms` in the output is the error that ADR 0151 names. `its=16 c=0.002 m=0` is the solver before it. `age=150`: the wall reads only lanes whose roles are that old (ADR 0152). The program also holds forms that
we turned down: a coarse grid, a mix of the lanes, and more relaxation.

The runs of the scenes come from `research/one-model/`. A yardstick needs only another number in `JOINED.iterations`, for example 48.
