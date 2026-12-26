# 0119: The two worlds are joined only in part, and not in the app yet

- Status: accepted. An agent decided under the owner's delegation of 2026-11-12. The owner asked the question on
  2026-12-23.
- Date: 2026-12-24
- Extends [ADR 0115](0115-both-worlds-stay.md) (both worlds stay; its open point 1 is answered here).
- Extended by [ADR 0133](0133-the-joined-rules-and-living-dish.md) (2026-12-26): the maze, the Y-maze and growth
  work with the look of Closed rim, and the app has the rules. Tokyo is open.
- The story in plain words: [research/worlds/JOINING.md](../../research/worlds/JOINING.md). The tables:
  [joined/NOTES.md](../../research/worlds/joined/NOTES.md). The logs: the research archive, `logs/engine/worlds-0119/`.

**In short.** Agents that share cells grow and solve three mazes. The look of Closed rim holds only in part, and Tokyo
and the Y-maze are open. So nothing goes into the app now. Both worlds stay, and the research goes on.

## Context

The owner's question: can both worlds be joined, so that all experiments are solved with the look of Closed rim? Until
now only one agent per cell solves mazes and grows, and only shared cells have that look.

Research code tried it in two places. A copy of Closed rim on the CPU (`room.c`) tried the look. The real engine, with
its shader text changed in memory, tried mazes, growth and all rules together. A second agent checked each part, mostly
with new seeds. No file of the app changed.

## What the study found

**Three mazes and growth work in shared cells.** The runs have the strain of Closed rim, the flow, 2.4 agents per cell
(Closed rim has 1.2), a Flow strength of 24 (the Maze has 8), and starved agents that die faster.

- The Maze from a full start: 5 of 5 seeds (1, 2, 9, 11, 13). The tube has 0.997 to 1.014 times the shortest way.
- Growth needs one new birth rule, **rule G**. A dead agent draws a random cell and comes to life there if the trail is
  neither thin nor crowded. With it a colony of about 50 agents solves the Foraging maze (seeds 1 to 5, 7 and 8) and the
  Corn maze (seeds 1 to 3, 7 and 8).
- Each value of rule G and of the death rate halved and doubled: 32 of 32 runs solved (seeds 7 and 8). The number of
  agents sets how long the search takes: with half of them it takes 1.7 to 2.7 times as long in the Corn maze.
- With a Flow strength of 0 no maze is solved (seed 7).

**The rim rules** are the second part. Agents deep inside turn round, tubes along the edge starve, the edge has a
tension, and the mean of the trail has another corner weight. With growth, births at the front come on top.

- They do not solve the mazes. Without the first three both growth mazes are solved too (seed 7). From a full start
  these three never run.
- The edge gets full, but only with a rule that brings plasm there: supply, transport or births at the front.
- The supply of ADR 0115 (agents disappear inside and appear at the edge) gives 3.5 to 3.8 agents per cell of ground in
  the outer 40 cells against 1.1 to 1.2 (radius 600, seeds 1 to 3). The owner's word: the edge looks a little better,
  but the ring disturbs the likeness, and the look is more angular, and so unnatural.
- In Closed rim the rim rules take the ring away and make the outline rounder. They move plasm, and no agent jumps.

**All rules together, in an open dish: the look holds in part.** At a radius of 430 cells, 9 seeds:

- The edge has 3.7 to 4.0 agents per cell, 1.32 to 1.50 times growth alone. The limit set before was 1.5, and one seed
  reaches it. No ring is closed.
- Three more limits are missed: the longest arc in one seed (62 degrees, limit 60), the share of net in all seeds
  (0.4 times growth alone, limit 0.75; a badly chosen limit), and later the ground under the tubes in two of seven seeds
  (1.26 times, limit 1.25).
- A trace of the grid stays: flat sides, and in some seeds tubes that lie parallel on them.
- All six foods are joined at step 20,000 (7 of 7 seeds). The final tubes are thick, with hairs.

**Two faults belong to growth alone too, not to the rim rules.**

- The Flow strength is set by hand: 24 in the mazes and 90 in the dish of 1,536 cells. 24 is too weak in that dish: at
  step 5,000 only a tube at the wall is left, and at step 10,000 the foods are joined by a long way round along the wall
  (seed 7). The mazes also hold at 48 (one seed each). Nobody tried one value between 48 and 90 in all scenes.
- The middle of the dish empties at about step 3,500: 0.5 to 0.8 agents per cell with all rules, 0.6 to 0.9 with growth
  alone (seeds 4 to 9).

**The cost** (M3 Pro, 1,024 × 1,024 cells): a step takes 14.7 ms in place of 12.8. The maps of the rim rules come on
top. They run on the CPU today, 0.6 s each on 1,536 × 1,536 cells, every 10 steps. A sketch on the GPU without walls
takes about 0.8 ms per step. The rules need 32 more bytes per cell on about 250, and the map passes up to about 30 more.
For WebGL2 nothing of the rim rules is written, and the two backends may not stay equal byte for byte there. Rule G
alone runs on both, and gave the same trail (seeds 1 and 7).

## Options

1. **Build all of it now.** One world that grows, solves mazes and has a fuller rim. But the look holds only in part,
   and the cost and WebGL2 are open.
2. **Build growth and flow in shared cells alone.** Small, on both backends, solves the three mazes. It has thick tubes
   and heads while it grows, but no closed rim and no fine net. In the open it grows as a diamond, its middle empties,
   and its Flow strength is set by hand.
3. **Build nothing now, go on with the research.**

## Decision

**Option 3.** The rim rules do not go into the app now. Both worlds stay (ADR 0115). The research goes on in this order:

1. the Flow strength: first one value for all scenes, then, if none holds, a rule that follows the open ground,
2. the trace of the grid in the outline,
3. the middle that empties,
4. then Tokyo and the Y-maze.

Growth and flow in shared cells (option 2) are the best candidate for a stage of their own in the app. Points 1 and 3
are open there too. This ADR does not decide that stage.

The main reason: the rim rules are there for the look, and the look holds only in part. They cost memory, time and a
second backend, and they solve no experiment.

## Consequences

- No code of the app changes, so every scene keeps its bytes, and `docs/model.md` stays.
- "Growth needs one agent per cell" (ADR 0025) is not a law. The limits of the app's growth do not fit shared cells (1
  run, seed 1), but another birth rule works.
- `docs/fidelity.md` stays. Nobody compared a number of this study with a measured number of the organism. The supply
  has the direction of Kuroda et al. 2015, thick near the front, but its fall is a hump and no exponential.
- The supply makes agents jump. It is no model of a stream, so it stays a test.

## Not tested

The rim rules with Tokyo, the Y-maze, the Snail maze, several strains or WebGL2. Rule G with the Y-maze and the Snail
maze; with Tokyo only one seed, and it joined 35 of 36 foods. No ten seeds for any result with growth. Many side results
have one or two seeds.
