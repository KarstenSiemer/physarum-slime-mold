# 0144: Every scene has a full set of settings for every model

- Status: accepted. The owner asked for it on 2026-12-30: with another model in a scene, all other settings change too, so that
  the model runs correctly. An agent chose how, under the owner's delegation of 2026-11-12.
- Date: 2027-01-01
- Extends [ADR 0138](0138-one-default-model-and-versions-of-a-scene.md) (the three choices and the versions of a scene) and
  [ADR 0022](0022-jones-and-extended-model.md) (what a switch to Jones keeps).
- Extended by [ADR 0147](0147-slime-mold-in-most-scenes.md) (2027-01-01): 22 scenes start on Slime mold, and a reach for
  the way of a maze.

## Context

The choice Model in the panel loaded other settings only for a scene that had some for that model, and only one scene had.
For all others it changed a few values. The run was then often poor: the agents of Living dish kept their steps of 0.3 cells in the
Jones model and made only small grains, and a scene on Slime mold kept a grid that is too coarse for it.

## Decision

1. **A scene has a version for each of the three models.** `versionOf()` in `src/model/presets.ts` takes the first one that
   there is: the scene of today, the settings that it had before a move (`earlier`, ADR 0138), or settings that the app makes.
2. **The scene gives the experiment, the model gives the body.** `derive()` in `src/model/derive.ts` keeps the arena, the start,
   the light that shuts the way, and the strains with their colours, shares and weights on each other. Agents, density, growth, flow,
   the strengths of food and light, and the scale of the grid come from the model:
   - **Slime mold**: its table `JOINED_MODEL` and its look. The grid has twice the cells along each side, 768 at least, and at most 1024, 880,
     768 or 704 for one to four strains. So it fits into 512 MiB.
   - **Extended**, from Jones: the same values, since Extended runs them as Jones does. Only the Mean window of Voronoi diagram and
     Electrotaxis goes back to 3, the one value of Extended (ADR 0046). From Slime mold: the colony with one agent
     per cell, growth and flow that the mazes of this app use, on half the grid.
   - **Jones**, from one agent per cell: strain A with the values that Jones has. From agents that share cells: the same colony
     where the scene has food, else the agent of his networks on at most 512 cells. His networks do
     not grow. So they start all over the arena and not on the small disc of Closed rim or Siege, where 86 % of the agents found no cell.
   - A colony starts on a food. Where the user took the food away, it starts as the scene does.
3. **A choice of the model always loads the version**, also between Jones and Extended. The drawing of the user stays. Changes of the
   user go, the notice says so, and Back in the browser brings them back. Before, such changes stayed between Jones and
   Extended. One rule for all three is easier to understand, and values of one model can fail on another.
4. **Settings without a scene** are made from those that run now, by the same rules. A grid shaped like the screen always has a size of the
   panel: a link with another size opens on 1,536 cells.
5. **The app says what it made.** The card names the model, and it says that the app made the settings and that no run was compared with an
   experiment. The name on the picture has the model as its mark. Such a version does not count as a change of the scene.
6. **A link names the version** with `&v=` when it is not the scene of today. A link from before names none, and it opens as it did:
   the file of old links did not change.

## What the runs show

`research/one-model/life.md` has one line for each of the made versions, with one seed on WebGPU.

## Consequences

- No scene changed its own settings, its model or its look.
- **Limit:** a made version lives and looks whole, but it can miss what the scene was made for. Turing spots on Slime mold is a net, and the
  slime circuits on Jones compute nothing.
- **Limit:** Electrotaxis on Slime mold loses its line. The strip of the start is as wide as all agents need, and those of Slime mold fill
  the whole box. So nothing moves to the cathode.
- **Limit:** without one agent per cell (WebGL2 without `EXT_float_blend`) a colony on Extended does not grow. The notice says so.
- **Limit:** a made version has no texts of its own. The card shows those of the scene of today and says so.
- **Limit:** the Supply reach of Slime mold follows the grid and does not know the ways of a maze. In the Snail maze it is too short.
