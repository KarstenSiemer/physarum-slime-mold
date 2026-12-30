# Two worlds: one agent per cell, and agents that share cells

This folder belongs to [ADR 0115](../../docs/adr/0115-both-worlds-stay.md). The first part tells in plain words what the
study of 2026-12-22 found. Then come the commands, then the tables. The study after it tried to join both worlds:
[JOINING.md](JOINING.md) (2026-12-24, ADR 0119).

## The story in one page

**The question of the owner.** The app has two worlds. In one, a cell holds one agent (One agent per cell). In the
other, agents share cells. There is one real _Physarum_. Which world is closer, why does the other one exist, and how
could they be joined?

**The words.** The agents of the model leave a trail and follow it. In the scene Closed rim, agents that share cells
gather in thick tubes, with a fine net between them. At the edge of the colony the tubes end in round **heads**, and the
heads side by side form the **rim**. Where this fails, we often get a **blob**: a full disc with no tubes and no heads.

**Neither world is closer as a whole.** All earlier comparisons with data use one agent per cell. No result of
[fidelity.md](../../docs/fidelity.md) rests on shared cells. That shows where people measured, not which world is right.
Closed rim, the best scene of shared cells, is a look. Its target was a video of a program, not of the organism.

**Why both exist.** Jones 2010 has one agent per cell, and his networks need it (ADR 0008). Others left the rule out and
got finer lines. This app used that for the look of the video (ADR 0108).

**The front.** The organism is thickest close to its front, and then its thickness falls (Kuroda et al. 2015). Crown of
veins has a similar shape: many agents just behind the rim, then about ten times fewer. Closed rim has the other shape:
the agents get more toward the middle. This compares shapes only (table 1 has the limits).

**A small limit does not join the worlds.** We gave Closed rim a **room**: the most agents that a cell may hold. While
the agents move one after the other, a room of 8 keeps the heads at the rim. In the app all agents move at once. Then a
room of 8 loses them. A room of 16 keeps heads in one of two ways to do this, but its middle stays full.

**Why Closed rim fails with one agent per cell.** Its agents run where the trail is thick, and creep where it is thin. A
blocked agent lays no trail, and in a crowded tube most agents are blocked. So there the trail of a cell is thinner than
in the fine net, and the agents creep in the tubes where they should run. Two changes help: an agent reads the mean
trail of a small disc of cells in place of one cell, and a blocked agent takes the nearest free cell. Together they give
tubes with small heads. But this needs moves one after the other, too.

**The heads are not jams.** We had said that they are, without a count. A head holds a bit more than half as many agents
per cell as the tubes just behind it, and its agents run nearly as fast, except in the outer 8 cells. In 2 of 3 seeds a
small pile lies about 25 cells behind the edge, but the agents run there at full speed.

**Births in shared cells** keep the look. But the same start without births keeps it too. Whether births everywhere help
the rim is not shown. At step 2,500, with the same number of agents in both colonies, a cell with agents holds about the
same number at the rim (2.77 with births, 2.68 without). Per cell of ground there are 23 % more with births. That is one
seed, and that colony is a little smaller. That growth needs one agent per cell is an assumption that nobody tested. Its
limits are numbers set for one agent per cell. It is not a law. **2026-12-24:** now it is tested. Another birth rule
works in shared cells ([JOINING.md](JOINING.md)).

**What we decided.** Both worlds stay, and the app gets no room. **What comes next:** one more experiment on the CPU. The
owner said yes to it on 2026-12-22. In Closed rim, for each agent that disappears far behind the edge, one appears at the edge. The total stays the
same. That brings the supply of the growth front into shared cells. **2026-12-24:** it ran. The edge is full, but a ring
tube and corners appear, and the middle runs empty ([JOINING.md](JOINING.md)).

**How sure is this?** The room and the births ran in a copy of the scene on the CPU, not in the app. "Crown", "blob" and
"keeps the look" are judged by eye. Nothing here was measured on the organism.

## How to run it

It needs a C compiler, Python 3 and numpy, and no GPU. Run all commands from the root of the repository.

| File          | What it does                                                                                    |
| ------------- | ----------------------------------------------------------------------------------------------- |
| `room.c`      | the copy of Closed rim, with a room, three ways to move, the disc, the blocked rules and births |
| `measure.c`   | measures a dump: heads, tubes, net, the profile behind the rim                                  |
| `run.sh`      | builds both and runs a set of cases                                                             |
| `tables.py`   | the numbers of the tables 2 to 5, and the check against the logs                                |
| `profiles.py` | the profiles behind the rim, table 1                                                            |
| `sheet.py`    | pictures of runs side by side, as an HTML page                                                  |
| `fields.py`   | reads the dumps for the scripts                                                                 |
| `look.c`      | measures a dump: ring, corners, edge, middle, net (ADR 0119)                                    |
| `look.py`     | builds `look.c` and prints a line per dump                                                      |
| `joined/`     | the runs in the real engine (ADR 0119)                                                          |

```bash
bash research/worlds/run.sh check      # 4 minutes on a quiet machine: five cases must give the logged numbers again
bash research/worlds/run.sh moves      # the other sets: dial, disc, one, cause, births (see the head of run.sh)
python3 research/worlds/tables.py heads n8-order-s1-t01000:30 n8-exact-s1-t01000:30
python3 research/worlds/sheet.py research/worlds/out/sheet.html 2 "Room 8" \
  "n8-order-s1-t01000|one after the other" "n8-exact-s1-t01000|at once"
```

The check compares whole numbers of cells after up to 1,000 steps. They were equal on an M3 Pro with the clang of Apple.
Another machine or another compiler can round differently. A run then differs in detail, as another seed does.

**The three ways to move** (`moves=` of `room.c`). A move inside the own cell is always free.

- **order**: one after the other, in random order. A cell that an agent left is free at once.
- **exact**: all at once. A cell that was full at the start of the step stays closed. The others take agents until they
  are full.
- **one**: all at once, and a cell takes one agent per step, as a claim of the app does.

With a room of 1, exact and one are the same rule, that of the app. For a larger room the app has no rule yet, so both
are candidates.

**The copy against the app** (the copy seeds 1, 2, 3 and 7; the app 6 seeds, ADR 0111). The radius of the app is
measured on pictures.

| Step  | Cells with trail above 0.5, copy | App                   | Radius, copy | App |
| ----- | -------------------------------- | --------------------- | ------------ | --- |
| 700   | 9.40 % (9.15 to 9.71)            | 9.38 % (9.19 to 9.54) | 259          | 258 |
| 1,500 | 23.7 % (23.0 to 24.4)            | 23.4 % (22.5 to 24.0) | 427          | 423 |

The means agree, but the copy spreads more at step 700: two of its four seeds lie just above the range of the app and
two just below it.

**The logs** are in the archive of the research, `logs/engine/worlds-0115/`
([research/flow/README.md](../flow/README.md), "What you need", says how to unpack it). `about.txt` there explains the
files and the old names of the keys.

## Table 1: the profile behind the rim

Agents per cell of ground. Holes count as ground.

| Cells behind the rim | Crown, step 8,000 | Crown, step 16,000 |
| -------------------- | ----------------- | ------------------ |
| 0 to 5               | 0.41 to 0.44      | 0.40               |
| 5 to 10              | 0.59 to 0.61      | 0.53 to 0.54       |
| 10 to 15             | 0.28 to 0.34      | 0.17 to 0.20       |
| 15 to 20             | 0.16 to 0.17      | 0.11 to 0.12       |
| 20 to 30             | 0.12 to 0.13      | 0.08 to 0.09       |
| 30 to 40             | 0.08 to 0.09      | 0.06 to 0.07       |
| 40 to 60             | 0.15 to 0.16      | 0.05 to 0.06       |
| 60 to 80             | 0.22 to 0.29      | 0.06 to 0.07       |
| 80 to 120            | –                 | 0.12               |

| Cells behind the rim | Closed rim, step 1,000: mean of 4 seeds (least to most) |
| -------------------- | ------------------------------------------------------- |
| 0 to 5               | 1.1 (1.1 to 1.2)                                        |
| 10 to 15             | 3.0 (2.9 to 3.1)                                        |
| 25 to 30             | 6.7 (5.9 to 7.4)                                        |
| 50 to 55             | 6.9 (6.3 to 7.4)                                        |
| 100 to 105           | 9.1 (8.6 to 9.9)                                        |
| 150 to 155           | 9.6 (8.1 to 11.0)                                       |
| 200 to 205           | 12.0 (10.2 to 13.1)                                     |

- **Crown of veins**: three runs, WebGPU seeds 1 and 2 and WebGL2 seed 1, from the fields that ADR 0087 saved
  (`profiles.py crown`; the fields are not in the archive, `research/front/e5b.sh` makes them again). The share peaks 5
  to 10 cells behind the rim. At step 16,000 it falls about 10 times, to its lowest value at 40 to 60 cells. At step
  8,000 it falls about 7 times, to 30 to 40 cells. Then it rises again toward the neck.
- **Closed rim**: the copy on the CPU, seeds 1, 2, 3 and 7 (`profiles.py rim`).
- **Limits.** Agents are not thickness. The fall of the crown is no clean exponential, and nobody matched it in mm. The
  colony of Closed rim starts as a pile in the middle, which still lies there. Its rings also get smaller inward, so
  tubes that run together raise the mean. Along a tube from the tip of a head inward (`profiles.py tubes`, 63 heads) the
  mean is 23.0 agents per cell at 24 cells, 20.5 at 48, 26.6 at 100 and 45.8 at 200: a small hump, then a rise. And a
  round colony is not one front that crawls. So Closed rim does not show the fall of Kuroda et al. 2015, but it is no
  proof of the opposite.

## Table 2: a room in Closed rim, moves one after the other

Heads per 1,000 cells of rim at step 1,000 (`tables.py heads`), one number per seed. "Wide" counts only heads that hold
a disc of radius 9. The count also takes the bumps of a blob, and it changes with its threshold: read it with the
picture.

| Room, Thick trail      | Seeds   | Heads               | Wide            | By eye                                 |
| ---------------------- | ------- | ------------------- | --------------- | -------------------------------------- |
| none, 30: the scene    | 1 2 3 7 | 10.4 11.6 9.7 13.4  | 8.8 9.2 7.8 9.1 | thick tubes, filled heads              |
| 16, 30                 | 1 2 3   | 14.3 15.1 12.4      | 9.3 8.5 8.6     | the same                               |
| 8, 30                  | 1 2 3 7 | 12.8 9.5 9.5 8.2    | 1.6 0.8 0.8 0.7 | thinner tubes with small knobs         |
| 6, 30                  | 7       | 5.3                 | 0               | thinner still                          |
| 4, 21                  | 1 2 3 7 | 0 0.8 0.4 0         | 0 0 0 0         | tubes in the middle, frayed twigs      |
| 2, 15                  | 1 2 3   | 0 0 0               | 0 0 0           | a blob in a haze                       |
| 1, 3.75                | 1 2 3   | 0 0.5 0.5           | 0 0 0           | a blob in a haze                       |
| 8, 23, disc 3          | 1 2 3 7 | 16.8 17.6 17.4 18.8 | 8.2 8.8 9.3 9.8 | heads, a full rim                      |
| 4, 16, disc 3          | 1 2 3 7 | 19.7 16.3 18.9 17.7 | 2.8 5.1 5.2 5.7 | small heads, a full rim                |
| 2, 11, disc 3          | 1 2 3   | 2.2 2.7 3.4         | 0 0 0           | a rim, but a full middle               |
| 1, 4, disc 3           | 1 2 3   | 3.2 9.1 3.9         | 0.4 0.4 0       | a blob with spikes                     |
| 1, 12, free cell       | 1 2 3   | 0 0 0.4             | 0 0 0           | tubes and loops in a haze              |
| 1, 12, both (step 700) | 1 2 3 7 | 16.0 11.2 14.2 16.1 | 5.1 4.7 6.2 3.4 | tubes with small heads, rim not closed |

- **Disc 3**: the thickness k comes from the mean trail in a disc of radius 3, not from one cell. **Free cell**: a
  blocked agent takes the nearest free cell, at most 3 cells from its target. **Both** also has Look ahead 6 and Sensor
  distance 2.
- **This is more than one dial.** Thick trail and the number of agents change with the room. The start disc is 60 % full
  (radius 200; 300 in the last three rows), so a smaller room has fewer agents. Without a room, 302,000 and more agents
  still make heads (3 seeds each).
- In "both", 8 to 10 % of all moves are those of a blocked agent that takes its own cell, and it lays trail there.
  Without that the heads are smaller but still there (14.1 at step 700, wide 1.1; seed 7).

## Table 3: the same rooms with moves at once

| Room, Thick trail      | Moves | Seeds   | Heads               | By eye                                          |
| ---------------------- | ----- | ------- | ------------------- | ----------------------------------------------- |
| 8, 30                  | exact | 1 2 3 7 | 2.5 2.2 1.9 1.5     | **no heads**: a full middle, bare twigs         |
| 8, 30                  | one   | 1 2 3   | 0.7 0.7 0.7         | a disc with holes                               |
| 16, 30                 | exact | 1 2 3 7 | 14.8 15.2 13.0 16.0 | heads, but the middle stays full                |
| 16, 30                 | one   | 1 2 3   | 2.1 2.1 1.4         | a disc with holes                               |
| 8, 23, disc 3          | exact | 7       | 19.0                | heads, a full middle                            |
| 4, 16, disc 3          | exact | 7       | 19.9 (wide: 1.0)    | small heads, a full middle                      |
| 1, 12, both (step 700) | exact | 7       | 9.3 (wide: 1.4)     | a blob with holes and a few twigs: **it fails** |

- With one agent per cell and step, 77 to 88 % of the moves are blocked.
- Room 8 (exact) ran twice for the seeds 1 and 2, with two builds of the program. The other build gives 1.5 for both. So
  1.5 to 2.5 is the spread.
- For room 1 with both rules, six other sets of values ran at once too, each with seed 1. A look ahead of 7 gave heads
  around a middle that stayed full. Nobody ran more than one round of claims per step. That could help (a guess).

## Table 4: why the scene fails with one agent per cell

The median trail of the cells that hold an agent, at step 1,000, seeds 1, 2 and 3 (`tables.py trail`). Thick plasm is
where a disc of radius 4 fits into the plasm, the net where no disc of radius 2 fits. "At once" is `moves=exact`, the
way of the app. The other rows of room 1 move one after the other, so they are not the rules of the app.

| Case                                              | Moves               | Thick plasm     | Net             |
| ------------------------------------------------- | ------------------- | --------------- | --------------- |
| no room: the scene                                | no agent is blocked | 38.1 38.6 38.4  | 12.8 12.8 12.8  |
| room 1, the app's rule for blocked agents         | one after the other | **3.5 3.5 3.5** | **6.6 6.6 6.7** |
| the same                                          | at once             | **2.6 2.6 2.6** | **6.1 6.1 6.1** |
| room 1, but a blocked agent lays trail            | one after the other | 15.9 15.7 15.8  | 7.6 7.6 7.6     |
| the same                                          | at once             | 15.5 15.5 15.6  | 7.7 7.7 7.7     |
| room 1, a blocked agent takes the nearest cell    | one after the other | 13.4 13.7 13.6  | 9.0 9.0 9.0     |
| room 1, the app's blocked rule, trail of a disc 3 | one after the other | 4.1 4.1 4.1     | 3.0 3.0 3.0     |

- The rows 2 to 5 are `run.sh cause`. All have the same start (169,646 agents, start radius 300) and a Thick trail of
  3.75, so they differ only in the rule for blocked agents and in the way to move. The row with the nearest cell is
  `one-near` of `run.sh one`.
- With the app's rule for blocked agents 56 % of all moves are blocked one after the other, and 65 % at once.
- The rows 4 and 5 are the test of the cause: when blocked agents lay trail, the order turns, in both ways to move. The
  colony is about as large as without it (radius 343 against 338 one after the other, 332 against 337 at once).
- That alone is no way out. The plasm becomes a thick sheet with round holes and thin twigs at the edge, with 0.4 to 2.1
  heads per 1,000 cells of rim (6 runs; by eye, seed 1, none is a head). The scene has 9.7 to 13.4.
- The trail of a cell cannot pass 5 / 0.3 ≈ 17 with one agent per cell. That is right, but it is not the cause. With a
  Thick trail of 3.75 the ceiling no longer limits k, and the scene still fails: 0 to 0.8 heads one after the other (two
  starts, 3 seeds each) and 0 to 2.3 at once (3 seeds).

**The heads.** Both are wide parts of the thick plasm: a disc of radius 5 fits, and the trail is above a third of Thick
trail. A **head** is such a part at most 40 cells behind the rim, a **tube** one more than 70 cells behind it. Step
1,000:

| Agents per cell (`tables.py heads`)    | Seed 1 | Seed 2 | Seed 3 | Seed 7 |
| -------------------------------------- | ------ | ------ | ------ | ------ |
| heads                                  | 6.9    | 6.3    | 7.2    | 6.2    |
| tubes 70 to 120 cells behind the rim   | 11.6   | 11.2   | 11.8   | 11.8   |
| all tubes, with the pile in the middle | 14.2   | 14.9   | 14.9   | 14.0   |

- So a head has 0.53 to 0.61 of the agents per cell of the tubes behind it. Against all tubes it is about half, but the
  start pile in the middle lifts that number.
- Agents run at 4.7 cells per step in heads and at 4.9 in tubes (seeds 1 to 3, `speeds.jsonl`). Only in the outer 8
  cells they slow down (2.5 at the edge), and there the agents are fewest (3 per cell).
- A small pile lies about 25 cells behind the edge in the seeds 1 and 3, not in seed 2: 10 to 11 agents per cell against
  8 to 9 behind it. The agents run there at 4.8 to 4.9, so it is no jam.

## Table 5: births in shared cells

The scene without a room. An agent has a child if at most 80 agents are in the 9 × 9 cells around it, up to 2.83 million
agents. There are no deaths. The outer band is the outer 38 cells of the colony. `run.sh births` makes the runs, and
`tables.py band` prints the numbers.

| Case, seed 1              | Step  | Agents    | Radius | In the band, per cell with agents | per cell of ground |
| ------------------------- | ----- | --------- | ------ | --------------------------------- | ------------------ |
| the scene, no births      | 1,500 | 2,831,155 | 428    | 4.39                              | 3.42               |
| 607,000 agents, births    | 1,500 | 2,831,155 | 417    | 4.62                              | 3.60               |
| 607,000 agents, no births | 1,500 | 607,000   | 390    | 2.51                              | 0.97               |
| the scene, no births      | 2,500 | 2,831,155 | 621    | 2.68                              | 1.28               |
| 607,000 agents, births    | 2,500 | 2,831,155 | 603    | 2.77                              | 1.57               |

- The first sketch, another program with other random numbers, gave 2.76 without births and 2.84 with them at step 2,500
  (`births.txt`).
- Per cell of ground the colony with births has 23 % more in its band at step 2,500 (the first sketch: about 15 % more,
  computed from its share of agents and its radius). ADR 0111 judges how full a rim is by the lit share of its band, and
  that is closer to this measure. But the colony is also a little smaller, 603 against 621. One seed cannot tell whether
  this is a gain.
- At most 10 agents in the window, the number of Jones 2011, give almost no births here: 5 % more agents at step 1,500
  (the first sketch, 1 seed).
- **Why the numbers of growth do not fit.** Growth kills an agent that has more than 20 agents in the 5 × 5 cells around
  it (`shrinkMax`). At 1.2 agents per cell an even field has 30. So growth would eat the tubes at the first test. These
  numbers are set for one agent per cell.

## Not tested

- The app itself: every run of a room and of births is from the copy on the CPU.
- Growth with deaths, the flow, food, several strains, and a room after step 1,500.
- Several rounds of claims per step, and a chance to enter that falls as the cell fills.
- Other blocked rules with a room of 1: wait, slide, change places, push a row. About 40 sets of values each ran with 1
  seed (slide: 60, and 7 more with rooms of 2 to 16), and none gave the look. They are not in `room.c`; `runs.txt` in
  the logs has them.
