# 0120: Nebula, a 3D view beside the slime mold

- Status: accepted. The owner asked for the nebula in the app, for the explanation in it, and for the next kind (below).
  An agent decided the rest under the owner's delegation of 2026-11-12.
- Date: 2026-12-24
- Extends [ADR 0003](0003-browser-support-and-webgl2-fallback.md): this view runs on WebGPU only.
- Extended by [ADR 0123](0123-films-of-the-simulation.md) (2026-12-24): H hides every control, the sentence about art too.
- Extended by [ADR 0125](0125-a-choice-of-scenes-with-pictures.md) (2026-12-25): the entries of the history also hold scenes.
- Extended by [ADR 0127](0127-the-growing-net-in-the-view-nebula.md) (2026-12-25): a second kind, the growing net, opens by default.
- Extended by [ADR 0141](0141-a-pinned-camera-and-lit-clouds-in-the-nebula.md) (2026-12-30): a camera to pin, and lit clouds.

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
   2.1 kB (0.8 kB compressed); the view has 70 kB (25 kB compressed).
2. **The slime mold rests** while the view is open: its frame loop stops. Settings, drawing, pause and address stay.
   The view has a graphics device of its own and ends it on closing, which frees its memory. The memory of the
   slime mold stays taken meanwhile.
3. **The address `#nebula`** opens the view, and `#nebula=42` with that seed. It is no link of a scene. Back in the
   browser closes the view. While the code of the view loads, the slime mold goes on. When it does not load, the app
   says so.
4. **WebGPU only, for now.** ADR 0003 asks for both backends. This view fills a 3D texture and sums the light per pixel
   in compute passes. WebGL2 has none and needs other passes for both. Without WebGPU the view says so in a sentence,
   and the app goes on.
5. **Shared cells.** Many agents may be in one cell. A thread is bright because many agents fly on it.
6. **The web comes from a seed**, not from the sky: knots, and points on the lines between near knots. The program lays
   these lines. The agents only make them visible: with their own scent at 0, the same threads appear. The text of the
   view says so. The real slime mold finds its network itself.
7. **Clouds are the subject, threads are the veins in them.** The prototype looked like a web of wires. A pass adds light
   along one ray per 4 × 4 pixels from the coarse density of the agents: thin gas is deep blue, dense gas goes over teal
   and violet to rose. Whirls that only this pass has bend the density into folds, and dark dust in the folds takes light
   from what lies behind. All of this is a free choice for the look.
8. **A crowd breaks up.** An agent in a cell with more than 40 times the mean density begins anew elsewhere, and the
   sooner the denser the cell is (`shaders/agents.wgsl`). Without this rule one rope took over the picture after five
   minutes (seed 21), and agents piled up at the ends of threads, which looked like short glow sticks. The light of a
   dense thread also levels off. With both, seeds 21 and 42 show no such rope after five minutes.
9. **No edge of the box in sight.** The camera goes no farther than one side of the box, and faint stars lie all around
   behind it. At the largest distance one still sees where the gas ends, like a cloud in space.
10. **The size fits the device.** By the memory budget of the app (`memoryBudget`): 1.5 million agents and 224³ cells
    (about 360 MiB), 750,000 and 160³, or 350,000 and 128³. Touch devices take the last one. A person can choose among
    those that fit. Few agents in the fine volume looked like sand, so the volume goes down with the agents.
11. **Reduced motion:** no turn by itself, and a finished web in place of the flight at the start. It stands still until
    one presses Play.
12. The view says in plain words what one sees and what it is not. The line "Art, no simulation of a real nebula" always
    shows.

## Consequences

- `docs/model.md` and `docs/fidelity.md` stay as they are: nothing here is a rule or a claim about the slime mold.
- The app now has two engines to keep alive. The second has GPU tests of its own: the step of the agents against a CPU
  copy, the sort, the gathering at the web, each part of the picture, and that all memory is freed.
- The same seed gives the same web, but not the same pixels.
- The clouds cost time. In one measurement of their first form, 55 and 60 of 600 pictures took more than 20 ms with them,
  and 0 and 2 without, while other work ran on the graphics card. In the present form, two runs of 600 pictures had none
  over 20 ms (M3 Pro, 1920 × 1200, 1.5 million agents). A picture still takes a little longer than before: made one after
  the other, 38 and 24 ms against 35 and 21 ms, also beside other work. A person can choose fewer agents.
- A few threads still end in a small bright hook, where agents turn round at a knot.
- Not known: how it runs on a real phone, in Safari and in Firefox, and how a web looks after more than 5 minutes.
- Next, asked for by the owner: the rules of Closed rim in 3D as a second kind of nebula. WebGL2 is open
  (`TODO.md`).
