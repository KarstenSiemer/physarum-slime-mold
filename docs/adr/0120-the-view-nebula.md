# 0120: Nebula, a 3D view beside the slime mold

- Status: accepted. The owner asked for the nebula in the app, for the explanation in it, and for the next kind (below).
  An agent decided the rest under the owner's delegation of 2026-11-12.
- Date: 2026-12-24
- Extends [ADR 0003](0003-browser-support-and-webgl2-fallback.md): this view runs on WebGPU only.

**In short.** The button Nebula opens a view of its own. Up to 1.5 million agents fly along a web of points in a 3D
box, and their light makes a picture that looks like a nebula. It is art, no simulation of a real nebula. The slime mold
rests meanwhile.

## Context

The Monte Carlo Physarum Machine (Elek and others 2022, [arXiv 2204.01256](https://arxiv.org/abs/2204.01256)) finds
threads between galaxies with agents like those of Jones. Each agent compares two places, ahead and one random
direction, and turns by chance. A prototype of 2026-12-24 with own code showed that this runs live and looks good.

A test of 2026-12-23 asked whether the agents find more than a blur does. They do not: on test shapes, a long thin blur
without agents finds the same threads (a score of 1.000 against 0.995, where 1 is perfect). So the app does not claim
that the agents find something new. They are here for the look. The record of that test is not in the repository yet.

## Options

1. A scene of the slime mold. The engine is a flat grid: its passes, tools, links and tests know no third axis.
2. **A view of its own with its own small engine** (`src/nebula/`). It shares only helpers with the engine of the slime
   mold, so neither can break the other.
3. A recorded film. Nobody could turn it, and it is a large file.

## Decision

1. **A view of its own**, option 2. The page loads its code only when the view opens. The start of the app grows by
   1.7 kB (0.6 kB compressed); the view has 61 kB (22 kB compressed).
2. **The slime mold rests** while the view is open: its frame loop stops. Settings, drawing, pause and address stay.
   The view has a graphics device of its own and ends it on closing, which frees its memory. The memory of the
   slime mold stays taken meanwhile.
3. **The address `#nebula`** opens the view. It is no link of a scene. Back in the browser closes the view.
4. **WebGPU only, for now.** ADR 0003 asks for both backends. This view fills a 3D texture and sums the light per pixel
   in compute passes. WebGL2 has none and needs other passes for both. Without WebGPU the view says so in a sentence,
   and the app goes on.
5. **Shared cells.** Many agents may be in one cell. A thread is bright because many agents fly on it.
6. **The web comes from a seed**, not from the sky: knots, and points on the lines between near knots.
7. **Clouds.** The prototype looked like a web of threads and not like a nebula. A pass adds light along one ray per 4 ×
   4 pixels from the coarse density of the agents, with shade and dark folds. Whirls that only this pass has bend the
   density. They are a free choice for the look. A picture takes 16.5 to 16.9 ms with the clouds and 14.6 to 16.4 ms
   without (two runs each, M3 Pro, 1920 × 1200). Other work ran on the graphics card, so the numbers are rough.
8. **The size fits the device.** By the memory budget of the app (`memoryBudget`): 1.5 million agents and 224³ cells
   (about 360 MiB), 750,000 and 160³, or 350,000 and 128³. Touch devices take the last one. A person can choose among
   those that fit. Few agents in the fine volume looked like sand, so the volume goes down with the agents.
9. **Reduced motion:** no turn by itself, and a finished web in place of the flight at the start.
10. The view says in plain words what one sees and what it is not. The line "Art, no simulation of a real nebula" always
    shows.

## Consequences

- `docs/model.md` and `docs/fidelity.md` stay as they are: nothing here is a rule or a claim about the slime mold.
- The app now has two engines to keep alive. The second has a GPU test of its choice to turn and one that all memory
  is freed.
- The same seed gives the same web, but not the same pixels.
- Not known: how it runs on a real phone, and how a web looks after more than 2 minutes. In 2 minutes a few threads
  grew heavier.
- Next, asked for by the owner: the rules of Closed rim in 3D as a second kind of nebula. WebGL2 is open
  (`TODO.md`).
