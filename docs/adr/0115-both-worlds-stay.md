# 0115: Both worlds stay: one agent per cell, and agents that share cells

- Status: accepted. An agent decided under the owner's delegation of 2026-11-12. The owner asked the question on
  2026-12-22. The owner said yes to the next experiment on the same day. The name of the setting is
  open (Open).
- Date: 2026-12-22
- Extends [ADR 0008](0008-collision-mode.md) (the rule One agent per cell is optional),
  [ADR 0025](0025-growth-and-shrinkage.md) (its decision 13: growth needs that rule) and
  [ADR 0109](0109-rules-of-agents-that-share-cells.md) (the rules of shared cells, and that they exclude it).
- Extended by [ADR 0118](0118-presets-of-single-strains.md) (2026-12-24): each world has presets of strains.
- Extended by [ADR 0119](0119-the-two-worlds-are-joined-only-in-part.md) (2026-12-24): the next experiment (Open,
  1), and growth and mazes in shared cells.
- Extended by [ADR 0138](0138-one-default-model-and-versions-of-a-scene.md) (2026-12-27): the switch One agent per cell shows only under Extended,
  which closes the second open point.
- The story, the commands and all tables: [research/worlds](../../research/worlds/README.md). The logs are in the
  research archive, `logs/engine/worlds-0115/`.

## Context

The owner's question of 2026-12-22: the app has two worlds, One agent per cell and Agents share cells, but there is one
real _Physarum_. Which is closer, why does the other one exist, and how could they be joined?

**Neither is closer as a whole.**

- One agent per cell has all earlier comparisons with data. No result of [fidelity.md](../fidelity.md) rests on shared
  cells. This shows where people measured, not which world is right. Most of these rows also test the app against its
  paper.
- Closed rim is a look. Its target was a video of a program (ADR 0108, ADR 0110). Before this study nobody compared it
  with a plasmodium.
- The organism is thickest close to its front, and then its thickness falls (Kuroda et al. 2015; fidelity.md, row 6).
  In shape, Crown of veins is closer to that than Closed rim. Row 6 has the numbers and their limits.

**Why both exist.** Jones 2010 has one agent per cell, and his networks need it (ADR 0008). The owner wanted the look of
the video, and that came from agents that share cells (ADR 0108).

## Options

The numbers are heads per 1,000 cells of rim at step 1,000, from a copy of Closed rim on the CPU. The scene itself has
9.7 to 13.4 (4 seeds). Pictures decided what counts as a crown.

1. **A room: at most N agents in a cell**, from 1 (Jones) to no limit.
   - Moves one after the other: room 8 keeps the heads (8.2 to 12.8, 4 seeds), but they are small. Room 4 needs a
     thickness from a disc of radius 3 (16.3 to 19.7, 4 seeds). Room 1 needs the disc and a new rule for blocked agents
     (11.2 to 16.1 at step 700, 4 seeds).
   - Moves at once, as in the app: room 8 loses the heads (1.5 to 2.5, 4 seeds). Room 16 keeps them (13.0 to 16.0, 4
     seeds) with a full middle, and only with a new claim that lets in several agents per step. With one winner per
     step, as today, it fails too (1.4 to 2.1, 3 seeds). Room 1 with both new rules fails (1 seed; six other sets of
     values, 1 seed each).
   - So the middle of this dial looks like neither world, and it would change the claim passes of both backends.
2. **Births in shared cells.** The look stays, but the same start without births keeps it too. With equal numbers of
   agents at step 2,500 the outer band holds 2.77 agents per occupied cell with births and 2.68 without. Per cell of
   ground it holds 1.57 and 1.28, 23 % more with births, but that colony is a little smaller (radius 603 against 621).
   One seed cannot tell whether this is a gain. The limits of growth would need new values.
3. **Only one world.** Without shared cells Closed rim, Siege and five older scenes go. Without One agent per cell the
   Jones scenes and all comparisons with data go.
4. **A thickness in every cell that flows by pressure**, with agents that only steer. It is nearest to the organism (an
   argument), but it is a third world and a new solver.
5. **Both worlds stay**, and the texts say what an agent stands for in each.

## Decision

**Option 5.** Both worlds stay as they are. The app gets no limit per cell. No setting, scene or shader changes.

The main reason: each world holds something that the other one lacks. One agent per cell has births, a front that is
supplied, and the tests against data. Shared cells can hold an amount of plasm in one cell, and they give thick tubes,
large holes and a fine net. No way to join them that we tried showed a gain for the rim or was tested in the app. Births
in shared cells came nearest: they kept the look. They have no supplied front yet (Open, 1).

## What the study corrects

- **The heads of Closed rim are not jams.** A head, a wide part at most 40 cells behind the rim, holds 6.2 to 7.2 agents
  per cell. The tubes 70 to 120 cells behind the rim hold 11.2 to 11.8 (4 seeds). The agents run at 4.7 cells per step
  in heads and at 4.9 in tubes (3 seeds). In 2 of these 3 seeds a small pile lies about 25 cells behind the edge, but
  the agents run there at full speed.
- **The ceiling of the trail is not why Closed rim fails with one agent per cell.** A blocked agent lays no trail. So
  the median trail of a cell is lower in thick plasm than in the net: 2.6 and 6.1 with moves at once, as in the app, and
  3.5 and 6.6 with moves one after the other (3 seeds each). In the scene it is 38 and 13. When blocked agents lay
  trail, the order turns: 15.5 and 7.7 at once, 15.8 and 7.6 one after the other (3 seeds each, the same start and Thick
  trail). That alone gives no heads.
- **"Growth needs one agent per cell" (ADR 0025) is an assumption that nobody tested**, not a law. Its limits are set
  for one agent per cell: at 1.2 agents per cell an even field has 30 agents in the 5 × 5 window, and growth removes an
  agent above 20. The app keeps the exclusion until a run says otherwise.
  **2026-12-24:** runs say otherwise. With another birth rule a colony of shared cells grows and solves mazes (ADR 0119).
  The app keeps the exclusion, because it has no such rule.

[how-the-closed-rim-forms.md](../../research/front/how-the-closed-rim-forms.md) said the first two otherwise, without a
run. It is corrected.

## Consequences

- No code of the app changes, so every scene keeps its bytes.
- `research/worlds/room.c` can test a rule for shared cells in minutes, without a GPU. It gives the logged numbers of
  five cases again.
- A later idea with a limit per cell must test moves at once first. Moves one after the other flatter it.
- The copy is not the app. It has no growth, no flow, no food and one strain.

## Open, for the owner

1. **The next experiment** (CPU, 3 seeds; the owner said yes on 2026-12-22, and it runs): in Closed rim, for each agent that disappears far behind the edge, one
   appears at the edge. The total stays constant. That brings the supply of the growth front into shared cells. Go on
   if, in all 3 seeds, the edge is fuller than today at a radius of 600 cells, the plasm is densest near the front, and
   the owner likes the pictures. Else stop, and both worlds stay.
   **Answer of 2026-12-24 (ADR 0119):** the edge is fuller in all 3 seeds, and in 5 more. The plasm is densest 48
   cells behind the edge in the 3 seeds, but this does not repeat: within 60 cells in only 6 of 16 runs, else up to 82.
   The densest place is a closed ring tube, and the middle runs empty. The owner said that the edge looks a little
   better, but the ring disturbs the likeness, and the look is more angular, and so unnatural. So the supply itself stops
   here. Rules that move plasm went on from it.
2. **The name of the setting**: a choice "What an agent stands for", a piece of area (one agent per cell) or an amount
   of plasm (agents share cells), in place of the switch One agent per cell. It would change texts and the panel only.
