# 0119: The two worlds can be joined, but not in the app yet

- Status: accepted. An agent decided under the owner's delegation of 2026-11-12. The owner asked the question on
  2026-12-23.
- Date: 2026-12-24
- Extends [ADR 0115](0115-both-worlds-stay.md) (both worlds stay; its open point 1 is answered here).
- The story in plain words: [research/worlds/JOINING.md](../../research/worlds/JOINING.md). The tables:
  [joined/NOTES.md](../../research/worlds/joined/NOTES.md).

## Context

The owner's question: can both worlds be joined, so that all experiments are solved with the look of Closed rim? Until
now only one agent per cell solves mazes and grows, and only shared cells have that look.

Research code tried it in two places. A copy of Closed rim on the CPU (`room.c`) tried the look. The real engine, with
its shader text changed in memory, tried mazes, growth and all rules together. A second agent checked each part, with
seeds that nobody had used before. No file of the app changed.

## What the study found

**Mazes and growth work in shared cells.** This needs the flow, three times the Flow strength of today's
mazes, and starved agents that die faster (a constant of the flow, 0.15 in place of 0.02).

- The Maze from a full start: 5 of 5 seeds (1, 2, 9, 11, 13). The tube has 0.997 to 1.014 times the shortest way.
- Growth needs one new birth rule, **rule G**. A dead agent draws a random cell and comes to life there if the trail is
  neither thin nor crowded. With it a colony of about 50 agents solves the Foraging maze (seeds 1 to 5, 7 and 8) and the
  Corn maze (seeds 1 to 3, 7 and 8).
- Each value of rule G and of the death rate halved and doubled: 32 of 32 runs solved (seeds 7 and 8).
- **The flow solves the mazes, not the rim rules.** With a Flow strength of 0 no maze is solved (seed 7). Without the
  first three rim rules both growth mazes are solved (seed 7). From a full start these rules never run.

**The rim: a full edge, but only with a rule that carries plasm there.**

- The supply of ADR 0115 (agents disappear inside and appear at the edge) fills the edge: 3.5 to 3.8 agents per cell of
  ground in the outer 40 cells against 1.1 to 1.2 (radius 600, seeds 1 to 3). The owner's word: the edge looks better,
  but the ring disturbs the likeness, and the outline is angular.
- The rim rules take the ring away and make the outline rounder. They move plasm, and no agent jumps.

**All rules together, in an open dish: the look holds in part.** At a radius of 430 cells, 9 seeds:

- The edge has 3.7 to 4.0 agents per cell, 1.3 to 1.5 times growth alone. The limit set before was 1.5, and one seed
  reaches it. No ring is closed.
- A trace of the grid stays: flat sides, and in some seeds tubes that lie parallel on them.
- The middle empties at about step 3,500 (3 of 3 fresh seeds).
- All six foods are joined at step 20,000 (7 of 7 seeds). The final tubes are thick, with hairs.

**No common Flow strength.** The mazes have 24, the dish of 1,536 cells has 90. With 24 only a tube at the wall of the
dish is left at step 5,000 (seed 7).

**The cost** (M3 Pro, 1,024 × 1,024 cells): a step takes 14.7 ms in place of 12.8. The maps of the rim rules come on
top. They run on the CPU today, 0.6 s each on 1,536 × 1,536 cells, every 10 steps. A sketch on the GPU without walls
takes about 0.8 ms per step. The rules need 32 more bytes per cell, on about 250. For WebGL2 nothing of the rim rules is
written, and the two backends may not stay equal byte for byte there. Rule G alone runs on both and is equal.

## Options

1. **Build all of it now.** One world that grows, solves and has the rim. But the Flow strength needs tuning by hand for
   each size, the look holds only in part, and the cost and WebGL2 are open.
2. **Build growth and flow in shared cells alone.** Small, on both backends, solves the mazes. It has thick tubes and
   heads while it grows, but no closed rim and no fine net. In the open it grows as a diamond.
3. **Build nothing now, go on with the research.**

## Decision

**Option 3.** The rim rules do not go into the app now. Both worlds stay (ADR 0115). The research goes on in this order:

1. a rule for the Flow strength that follows the open ground,
2. the trace of the grid in the outline,
3. the middle that empties,
4. then Tokyo and the Y-maze.

Growth and flow in shared cells (option 2) are the best candidate for a stage of their own in the app. This ADR does not
decide that stage.

The main reason: the part that solves the experiments is ready to be planned, but the part that gives the look is not. A
rule that needs another Flow strength for each scene is tuned by hand, and does not solve "all experiments".

## Consequences

- No code of the app changes, so every scene keeps its bytes, and `docs/model.md` stays.
- "Growth needs one agent per cell" (ADR 0025) is not a law. The limits of the app's growth do not fit shared cells (1
  run, seed 1), but another birth rule works.
- `docs/fidelity.md` stays. Nobody compared a number of this study with a measured number of the organism. The supply
  has the direction of Kuroda et al. 2015, thick near the front, but its fall is a hump and no exponential.
- The supply makes agents jump. It is no model of a stream, so it stays a test.

## Not tested

The rim rules with Tokyo, the Y-maze, the Snail maze, several strains or WebGL2. Rule G with the Y-maze and the Snail
maze; with Tokyo only one seed, and it joined 35 of 36 foods. No ten seeds for any result with growth.
