# 0138: One default model, and a scene keeps its earlier versions

- Status: accepted (an agent under the owner's delegation of 2026-11-12, on the owner's wish of 2026-12-26)
- Date: 2026-12-27
- Extends [ADR 0022](0022-jones-and-extended-model.md) (the models), [ADR 0021](0021-links-carry-food-light-and-walls.md)
  (what a link opens), [ADR 0027](0027-jones-fidelity.md) (the step order of old links) and
  [ADR 0136](0136-old-links-keep-what-they-gave.md) (old links keep what they gave).

## Context

The owner wished on 2026-12-26 that the joined model (ADR 0133) becomes the default, and that Jones and Extended stay
selectable. So scenes will move to the joined model, one by one. A link holds its own settings, but it takes two things from its scene:
the arena of the shapes, and the step order when the link is from before 2026-11-12. After a move, both would be wrong.
A scene of Jones with a mere switch of its values is also no longer the figure of his paper.

## Options for the third model

1. A third stored value of `model`. Twelve lines in nine files ask for `extended`, and each would turn its rule off without
   an error. The label is true only if other code binds the values.
2. Work it out from the settings. No stored value and no engine line changes, and the label is always true. But a slider can
   change the model, so the panel must hide what the model fixes.

## Decision

1. **Option 2.** `ruleSet()` in `src/model/params.ts` gives `jones`, `joined` or `extended`. It asks the gate of the engine
   (`joinedOn()`): shared cells, the flow, and Growth on the trail above 0. In the panel they are called Jones, Slime mold and Extended.
2. **A scene that moves keeps its settings of before** in `earlier`, by their model, as the unchanged function. No scene has one yet.
3. **A link runs in the version of its model.** The version gives the arena, and what "changed" compares with. If the scene has no
   version on that model, the link takes the version that there is: a user can have changed the model before the scene moved.
4. **A link without a step order takes the one of the oldest version**: Jones, then Extended.
5. **The card says so**: "This link runs an earlier version of the scene, on the Jones model." Its button loads the scene of today. After a
   change by the user, Reload scene loads the same version again.
6. **The digests run each version** as `<id>@<model>`, so a scene that moved still proves its old bytes, as long as
   it keeps its shapes.

## Consequences

- An old link of a moved scene does not count as changed, also when the scene got new shapes since.
- A version has no shapes of its own: when it loads by its name, it gets the newest shapes of the scene.
- **Limit:** a link does not name its version. Take a scene of today on the joined model and switch the flow off: its link reads as one
  from before the move. The settings stay right, but the card names the earlier version. If the two versions had different arenas, the
  foods would move too. So a move that changes the arena needs a mark in new links first.
