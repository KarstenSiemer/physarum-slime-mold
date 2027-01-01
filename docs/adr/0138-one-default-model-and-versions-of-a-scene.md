# 0138: One default model, three choices in the panel, and a scene keeps its earlier versions

- Status: accepted (an agent under the owner's delegation of 2026-11-12, on the owner's wish of 2026-12-26)
- Date: 2026-12-27
- Extends [ADR 0022](0022-jones-and-extended-model.md) (the models), [ADR 0021](0021-links-carry-food-light-and-walls.md)
  (what a link opens), [ADR 0027](0027-jones-fidelity.md) (the step order of old links),
  [ADR 0136](0136-old-links-keep-what-they-gave.md) (old links keep what they gave),
  [ADR 0115](0115-both-worlds-stay.md) (where the switch One agent per cell stands), [ADR 0118](0118-presets-of-single-strains.md)
  (no presets in the joined model) and [ADR 0123](0123-films-of-the-simulation.md) (the text for YouTube).
- Extended by [ADR 0143](0143-tubes-with-walls-and-the-smell-of-new-food.md) (2026-12-30): the joined model needs a Supply reach.
- Extended by [ADR 0144](0144-every-scene-in-every-model.md) (2027-01-01): every scene has settings for every model.
  This replaces decision 13 for scenes without a version.
- Extended by [ADR 0147](0147-slime-mold-in-most-scenes.md) (2027-01-01): 22 scenes moved to Slime mold.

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

### The three choices in the panel

8. **The choice Model has three entries**: Slime mold, Extended, Jones. Slime mold stands first: it is the default for new work.
   No setting, no default value and no scene changes. Each scene opens on the model that it had.
9. **The help says what the model is not.** The growth on the trail is an invention of this app, and the name must not hide that.
   The help says it, and that the model passes the Y-maze, that many experiments are not done and that most scenes run on the
   other models.
10. **Slime mold has sliders and no switch for a rule.** One table, `JOINED_MODEL` in `src/model/params.ts`, holds the rules that it
    fixes, the values that it starts with and its agent. The scene Living dish reads it too. The panel hides what it
    fixes (design.md, part 4).
11. **Extended has every other rule as a switch, but not Growth on the trail.** That rule makes the joined model, so a slider for it
    under Extended would change the choice while the user drags it. Under Slime mold the slider ends one step above 0. An old
    link can hold the growth behind One agent per cell or without the flow, where it has no effect. It opens as Extended, and a
    switch that would wake the growth turns it off and says so.
12. **One agent per cell is a control of Extended only.** Slime mold and Jones fix it, and the panel says no word about it there. This
    closes the open name of the switch in ADR 0115 (Open, 2): most users no longer meet the question.
13. **The choice loads the version of the scene**, if the scene moved. A scene of today that did not move loads its own
    settings on the way back from Slime mold. Living dish, which has that model, loads them on the way to it, from Jones and
    from Extended. The drawing of the user stays. Without a version, `toJoined()` sets the rules, the values and the agent
    of the model, `toJones()` does what it did, and Extended turns only Growth on the trail off. A notice says what changed.
    The way back loads the scene, so Back in the browser keeps the settings that the user changed, or those of a link
    without a scene. Between Jones and Extended nothing changes for a scene that did not move.
14. **A link from before can fix the rules in another way**, since the panel of that day had all switches beside Growth on the trail. It
    runs as it did (ADR 0136). The panel names the rules that differ, with a button that sets those of the model.
15. **Several strains**: Add strain stays under Slime mold and says that two strains break into fine threads where they meet. To hide it
    would hide a finding. It offers a copy and no presets: none was tried with the growth on the trail.
16. **The card of a scene names the model** in one chip. The text for YouTube says “a simulation of the slime mold” for
    Slime mold, and with one agent per cell as before. A scene of the group Looks never says it.

## Consequences

- An old link of a moved scene does not count as changed, also when the scene got new shapes since.
- A version has no shapes of its own: when it loads by its name from another scene, it gets the newest shapes of the scene.
- **Limit:** a version has no texts of its own. The card of an old link shows the summary, the figure and "Why these settings" of the
  scene of today, and it says so. A move that changes the numbers in these texts makes them wrong for the old link.
- **Limit:** a scene that did not move can run badly on Slime mold: its grid, its start and its foods were chosen for another model.
  The help and the notice say so. Nobody measured it.
- **Limit:** Living dish on Jones makes only small grains, as the agent keeps its steps of 0.3 cells. The notice says so for
  every agent with steps shorter than a cell. A version of the scene on Jones would solve it.
- In a browser without one agent per cell, Slime mold can be chosen and Jones cannot.
