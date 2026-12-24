# Can the two worlds be joined?

This page belongs to [ADR 0119](../../docs/adr/0119-the-two-worlds-are-joined-only-in-part.md). It tells in plain words
what the study of 2026-12-23 and 2026-12-24 found. Then come the commands. The tables are in
[joined/NOTES.md](joined/NOTES.md). The study before it, with the words that this page uses, is in
[README.md](README.md).

## The story

**The question of the owner.** One agent per cell solves mazes and grows. Shared cells have the look of Closed rim. Can
one world do both?

**The short answer.** Not yet. Three mazes and growth work in shared cells. The look holds only in part: the outline is
not round enough, and the middle runs empty. Tokyo has one run, the Y-maze and the Snail maze have none. So nothing goes
into the app yet.

### 1. The supply: a full edge, and a ring

In Closed rim the edge gets thin while the colony grows: at a radius of 600 cells it holds about 1.1 agents per cell of
ground, the inside much more. The first idea was simple. For each agent that disappears deep inside, a copy of an agent
appears at the edge.

It works, and it shows a new fault. The edge holds 3.5 to 3.8 agents per cell (seeds 1 to 3). On five more seeds the
gain is the same size (7, 8, 11, 12 and 13). It does not last: when the supply stopped at step 1,400, the gain was gone
at a radius of 600 (2 seeds). And the plasm piles up in one closed **ring** tube, about 50 to 80 cells behind the edge.
The middle runs empty. The outline has corners. The owner said: the edge looks a little better, but the ring disturbs
the likeness, and the look is more angular, and so unnatural.

The supply is also no stream. Agents jump from the middle to the edge. So it was a test and no rule for the app.

### 2. The ring and the corners

**Why a ring?** We thought that the jump makes it. That is wrong. Rules that only move plasm build the same ring (one
seed for each rule). In single runs of seed 1 it lay farther in when the rule began farther in. Two runs of the check
did not confirm that. The ring goes when the tubes that run along the edge get less trail than the tubes that run
outward: they **starve**.

**Why corners?** The grid. Agents read the trail of the nearest cell, and that pulls the colony out along the axes. The
mean over 3 × 3 cells pulls it out along the diagonals. The weight of the corner cells in that mean sets the balance.
This cancels one error with another. It takes no error away.

**Four rules and an uneven ground came out of it.** An agent deep inside that heads inward sometimes turns round. Tubes
along the edge starve. The edge has a **tension**: agents run faster in its bays and slower at its tips. The mean has
another corner weight. The uneven ground keeps the tubes from lying like a comb. No agent jumps, appears or disappears.

At a radius of 600 the longest arc of thick tube along the edge is 21 to 25 degrees (360 with the supply), and the
edge holds 2.8 to 3.0 agents per cell (seeds 7 to 9; we chose the last values on 7 and 8). The outline is rounder than
with the supply, but all 8 seeds of an earlier set lean to the axes of the grid.

**What failed on the way:** to feed a tube by the stream in it (the ring stays), a strong tension (a slow diamond), an
even ground (a comb), and to just add up the rules against the ring and those against the corners (a square).

### 3. The maze

Shared cells alone fail: 9 to 16 agents are left (5 of 5 seeds). With the agents of Closed rim the foods are joined, but
the dead ends keep plasm. Three changes together repair it: three times the Flow strength, twice the agents, and starved
agents that die faster. In place of the faster death, slower agents work too (5 of 5 seeds), but they lose the look.

From a full start 5 of 5 seeds are solved, and the tube is as long as the shortest way (0.997 to 1.014 times). From a
disc in the middle 10 of 10 seeds end well. But 4 of them joined the foods late, and one fell to 4 % of its agents
before. Without the flow it fails. The final tube is thick and knobbly, with stubs up to 60 cells long that the measure
does not count. There is no closed rim and no fine net.

### 4. Growth

The growth of the app needs one agent per cell. With its limits, shared cells give a few slow blobs and no tubes (one
run). Another rule works, **rule G**: a dead agent draws a random cell of the grid. It comes to life there if the ground
is not starved and the trail is neither thin nor crowded.

A colony of about 50 agents then finds the food in the Foraging maze (7 of 7 seeds) and in the Corn maze (5 of 5) and
keeps the shortest route. From the other food it fills most corridors first, and the shortest route still wins (seeds 7
and 8). WebGL2 and WebGPU gave the same trail, byte for byte (seeds 1 and 7, on one Mac). Two limits: the new plasm
comes from nowhere, not from the food. And with half the agents the search takes 1.7 to 2.7 times as long in the Corn
maze (seeds 7 and 8).

### 5. All rules together

In the real engine: the flow, rule G and the rim rules. Three things had to change.

- Growth in the open is a diamond. Another corner weight takes most of the diamond away; a trace of a square stays.
- Births everywhere feed each fine line until it is a ladder of thick ones. So births run at the front only. But then
  the Corn maze breaks. So behind the front births go on where the flow has reached the ground.
- The Flow strength of the mazes, 24, is too weak in the open dish of 1,536 cells. We set 90 there.

We chose the values on seeds 1 to 3 and ran seeds 4 to 6 once. All mazes are solved (6 of 6 seeds each), and from one
food faster than with growth alone. In the dish the colony has a fuller edge, round heads, a fine net and no ring. It
joins all six foods (seeds 1 and 4 to 6; 2 and 3 did not run that far). Three limits were missed: the edge has 1.41 to
1.50 times growth alone (limit 1.5, reached in one seed), the share of net 0.4 times (limit 0.75, badly chosen), and the
ground under the final tubes 1.26 times in two seeds (limit 1.25).

### 6. The check

Another agent ran seeds 7 to 9 and tried to break it.

- **The mazes hold**, 3 of 3 seeds each. With the shortest route closed by a wall, the colony takes the next one.
- **But the rim rules do not solve them.** They run only while open ground is left. The flow solves the mazes. With a
  Flow strength of 0 none is solved (seed 7).
- **The look holds in part.** The edge has 1.32 to 1.46 times growth alone. In seeds 7 and 9 the outline has flat sides,
  like a square with soft corners, and there the tubes lie parallel. Seed 8 is round, but its longest arc misses the
  limit (62 degrees, limit 60). The final tubes have hairs.
- **The middle runs empty** at step 3,500, in 6 of 6 seeds (4 to 9). With growth alone it does too.
- **The Flow strength is set by hand.** With 24 in the dish of 1,536 cells only a tube at the wall is left at step
  5,000, with growth alone too. The mazes also hold at 48 (one seed each). Nobody tried one value from 48 to 90 in all
  scenes.
- **The full Maze nearly dies at first**: from 370,000 to between 24,000 and 31,000 agents at step 1,000, in 9 of 9
  seeds. The cause is the order: here the agents move before they sense (tested on seed 7). With sensing first the holes
  behind the edge stay black (seed 1, by eye), but the edge is as full (seed 7).

**What we decided.** The rim rules stay out of the app. Next come the Flow strength, the trace of the grid, the middle
that empties, and then Tokyo and the Y-maze. Growth and flow in shared cells could become a stage of their own.

**How sure is this?** The main results have 3 to 10 seeds, on one machine. Many side results have one or two;
[joined/NOTES.md](joined/NOTES.md) names them. "Like Closed rim" is judged by eye. Nothing here was compared with a
measured number of the organism.

## How to run it

The CPU part needs a C compiler, Python 3 and numpy. The engine part uses the GPU, some lists for hours.

```bash
bash research/worlds/run.sh supply              # also: today, controls, rim, values (sections 1 and 2)
python3 research/worlds/look.py <dump.bin> ...  # ring, corners, edge, middle and net of a dump
bash research/worlds/joined/go.sh smoke         # the engine, under a minute
bash research/worlds/joined/go.sh forms 7,8     # the lists stand at the head of joined/jobs.ts (sections 3 to 6)
```

The numbers of sections 1 and 2 come from an earlier form of `room.c`, built with `-ffast-math`. With the same careful
build both give the same bytes for the supply and for the rim rules (150 steps, a smaller grid). With another build a
run differs in detail, as another seed does. So `run.sh` gives numbers inside the spread, not the same ones. The numbers
themselves are in the archive of the research, `logs/engine/worlds-0119/`; its `about.txt` names the files.

**Not kept:** the scripts of the failed tries, of the pictures, of the runs that chose the values, and of three single
runs: Tokyo, a longer run of the Foraging maze and the growth of the app in shared cells. The dumps are not kept either.
