# The growing net of the view Nebula

These scripts belong to [ADR 0127](../../docs/adr/0127-the-growing-net-in-the-view-nebula.md). They make its numbers
again. They write pictures, films and dumps, and none of them is in the repository.

## The story in one page

**The question.** The owner asked for a second kind of nebula with the rules of the scene Closed rim
([ADR 0110](../../docs/adr/0110-the-scene-closed-rim.md)). In the first kind the program lays the lines and the agents
follow them. Here no one lays a line.

**The prototype** ran on the processor: `prototype/`. With the values of the scene the volume filled with about 700 drops
and no net. Three things break in 3D, and each has a cure:

1. Threads break up into drops. Cure: also on thin trail an agent looks 4 cells ahead and steps 0.9 cells.
2. The plain mean over 3 × 3 × 3 cells prefers the axes of the grid. Cure: weights 1 : 4 : 1 along each axis.
3. Tubes merge into flat sheets over thousands of steps. Cure: now and then an agent leaves a crowded tube and flies
   straight for 20 to 60 steps. Side branches grow from its line.

**On the graphics card** a run went on for 20,000 steps. The tubes then pulled themselves straight. Cure: a slow stream
that moves every agent by 0.2 cells per step and changes its direction. At step 1,000 and 4,000 the share of straight
thick tubes was .199 and .121 without it, and .026 and .026 with it (seed 302; that run also had fewer flights).

**Two seeds over 20,000 steps** (302 and 41): the net fills 5.4 to 6.3 % of the volume, the score for sheets stays below
.24 and falls, and nothing stands still. The dark room gets a little smaller: the median gap falls from 6.4 to about
5.3 cells after step 1,000.

## The scripts

The prototype needs `clang` with OpenMP. The paths in `build.sh` and `endless.sh` are those of Homebrew on a Mac.

    cd research/nebula-rim/prototype && ./build.sh run && ./stay.sh     # 3 seeds, 3,000 steps, about 30 minutes

`best.json` holds the settings of the prototype. The app changed them: see `RULES` in `src/nebula/rim/plans.ts`.

The scripts in `gpu/` start a headless Chromium with WebGPU and load the modules of `src/nebula/rim` as they are. They
listen on port 4251; `PORT` changes it. Films and pictures need `ffmpeg`, `even.py` needs NumPy.

| Script                                              | What it gives                                         |
| --------------------------------------------------- | ----------------------------------------------------- |
| `turns.mjs 700 1920 1200 6 '{}' '{"stride":0.9}'`   | the time of a live picture, setting against setting   |
| `steps.mjs '{"cells":224,"agents":1500000}'`        | the time of a step and of its passes                  |
| `stills.mjs <folder> '{"seed":9}' 60,150,300`       | pictures at these steps                               |
| `endless.sh <folder> '{"seed":302}' 300,1000,20000` | share filled, sheets, gaps, loops, straight tubes     |
| `film.mjs <file.mp4> '{"seed":5,"seconds":40}'`     | a film, picture by picture                            |
| `zoom.mjs <folder> 9 900`                           | live pictures of a zoom out of the flight and back    |
| `star-stills.mjs <folder> '{"seed":21}' 3,9,30`     | the star web at these seconds                         |
| `star-turns.mjs old,new`                            | the time of a picture, copies of `src` in turns       |
| `even.py <file.mp4>`                                | how much each picture of a film differs from the next |

The wrong rules RN1 to RN108 are in `research/flow/engine/mutate.ts`.

## How to measure the speed

Nothing else may use the graphics card. `turns.mjs` counts the other browsers of Playwright and reports turns beside them
apart, as "shared". It cannot see other programs.
