# 0138: One default model, and a scene keeps its earlier versions

- Status: accepted (an agent under the owner's delegation of 2026-11-12, on the owner's wish of 2026-12-26)
- Date: 2026-12-27
- Extends [ADR 0022](0022-jones-and-extended-model.md) (the models), [ADR 0021](0021-links-carry-food-light-and-walls.md)
  (what a link opens), [ADR 0027](0027-jones-fidelity.md) (the step order of old links) and
  [ADR 0136](0136-old-links-keep-what-they-gave.md) (old links keep what they gave).

## Context

The owner wished on 2026-12-26 that the joined model (ADR 0133) becomes the default, and that Jones and Extended stay
selectable. So scenes will move to the joined model, one by one. A link holds its own settings, but it takes three things from its scene:
the arena of the shapes, the most strains that its strains can name, and the step order when the link is from before
2026-11-12. After a move, all three can be wrong.
A scene of Jones with a mere switch of its values is also no longer the figure of his paper.

## Options for the third model

1. A third stored value of `model`. Twelve lines in nine files ask for `extended`, and each would turn its rule off without
   an error. The label is true only if other code binds the values.
2. Work it out from the settings. No stored value and no engine line changes, and the label is always true. But a slider can
   change the model, so the panel must hide what the model fixes.

## Decision

1. **Option 2.** `ruleSet()` in `src/model/params.ts` gives `jones`, `joined` or `extended`. It asks the gate of the engine
   (`joinedOn()`): shared cells, the flow, and Growth on the trail above 0. Their names for the panel: Jones, Slime mold and Extended.
2. **A scene that moves keeps its settings of before** in `earlier`, by their model, as the unchanged function. No scene has one yet.
3. **A link runs in the version of its model.** The version gives the arena, and what "changed" compares with. If the scene has no
   version on that model, the link takes the version that there is: a user can have changed the model before the scene moved.
   A link can name the strains of every version.
4. **A link without a step order belongs to the oldest version**: Jones, then Extended. It is older than every move.
5. **A new link of a scene that moved names its version**: `&v=jones`, `extended` or `joined` behind the drawing. The settings do not always
   tell it: the scene of today without the flow reads as Extended, and a browser without one agent per cell runs a version of
   Jones on the extended model. A link of a scene without versions has the text that it had.
6. **The card says so**: "This link runs an earlier version of the scene, made for the Jones model." Its button loads the scene of today,
   and the name on the picture has the mark "earlier version". After a change by the user, Reload scene loads the same version
   again, with the shapes that the link has.
7. **The digests run each version** as `<id>@<model>`, so a scene that moved still proves its old bytes, as long as
   it keeps its shapes.

## Consequences

- An old link of a moved scene does not count as changed, also when the scene got new shapes since.
- A version has no shapes of its own: when it loads by its name from another scene, it gets the newest shapes of the scene.
- **Limit:** a version has no texts of its own. The card of an old link shows the summary, the figure and "Why these settings" of the
  scene of today, and it says so. A move that changes the numbers in these texts makes them wrong for the old link.
