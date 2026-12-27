# 0137: The scenes stand in groups by theme

- Status: accepted (an agent under the owner's delegation of 2026-11-12)
- Date: 2026-12-27
- Extends [ADR 0064](0064-the-scenes-run-the-rules-of-the-organism.md) (the groups by rule set),
  [ADR 0125](0125-a-choice-of-scenes-with-pictures.md) (the dialog Scenes) and
  [ADR 0133](0133-the-joined-rules-and-living-dish.md) (the place of Living dish).

## Context

The groups followed the rules behind a scene: Experiments, Jones 2010, Paper experiments, Agents share cells. A user looks for a
maze and finds three under Experiments and one under Paper experiments. On 2026-12-26 the owner decided that one model comes
behind every experiment, and that the user need not know the split into one agent per cell and shared cells. Then groups by rule
set say nothing any more.

## Decision

1. **Nine groups by theme**: Start here, Mazes, Networks, Light, slime and current, Slime circuits, Cities, Countries, Patterns of
   Jones, Looks.
2. **Patterns of Jones** holds the five scenes that keep his model for good: Transport network, Minimizing network, Turing
   spots, Turing stripes, Wound healing. The owner chose them on 2026-12-26.
3. **Looks** holds the eight scenes that copy no experiment. The name says so.
4. **Living dish stands under Start here**, after the two scenes with rivals. It is the first scene of the model that is to come behind the
   others. The start scene stays Three strains.
5. Ids, settings, shapes and links stay as they are.

## Consequences

- A scene that gets the new model stays in its group.
- `presets.test.ts` holds the groups in one test and the rules of each scene in another.
