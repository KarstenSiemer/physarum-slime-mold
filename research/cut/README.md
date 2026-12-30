# The cut sends agents back into their colony

Study of 2026-12-25 for a decision of the owner. The app has the rule `near` since
[ADR 0131](../../docs/adr/0131-a-cut-goes-back-into-the-colony.md). Nothing here is a test of the app.

## The story

Closed rim has no growth, so the Cut tool moves the agents of the wound to random points of the whole grid (ADR 0023).
Jones did the same (Jones 2010, Sec. 4.3), but his colony fills the arena. In Closed rim most of the grid is empty.
There the agents start new colonies, and the scene is lost. A wall painted over agents has the same rule and the same
fault (ADR 0038).

The owner decided: an agent goes back into its own colony, to a place outside the wound where living slime of its strain
is. The number of agents stays. Scenes of the model `jones` keep the rule of the paper. While growth runs, the agents
of the wound still die (ADR 0039).

**The chosen rule is `near`.** An agent draws points around itself. It takes the first one that lies outside the wound on
living slime of its own strain. If it finds none, it stays where it is.

## The rules that were compared

| Name    | Where an agent of the wound goes                                                                   |
| ------- | -------------------------------------------------------------------------------------------------- |
| `old`   | the rule of the app before: the first open cell of 8 random points of the grid                     |
| `area`  | (a) as `old`, but the cell must hold living slime of the own strain                                |
| `agent` | (b) within 1 cell of another agent of the own strain, drawn by its id, 8 tries                     |
| `edge`  | (c) straight out of the wound, to its edge                                                         |
| `near`  | (d) as `area`, but the points come from two squares around the agent: 2, then 4 wound radii a side |
| `die`   | control: nowhere, it dies                                                                          |
| `none`  | control: no tool                                                                                   |

**Living slime** of strain s: the trail of s in the cell is at least the low level of the strain (`P.slimeLow`, docs/model.md
6.9). Both backends pack that value in every step already. It is 0.33 in Closed rim.

## Result in Closed rim

One stroke of 60 steps (one second) at step 700, radius 35 cells (the default brush in a view of the whole grid), from
20 % to 80 % of the width. 2.8 million agents, seed 1.

| Rule    | Outside, just after | New colonies, +500 | Agents left | Still in the wound | Wound filled, +500 |
| ------- | ------------------- | ------------------ | ----------- | ------------------ | ------------------ |
| `old`   | 22.3 %              | 153                | 100 %       | 0.3 %              | 58 %               |
| `area`  | 0.3 %               | 0                  | 100 %       | 3.2 %              | 81 %               |
| `agent` | 0.5 %               | 0                  | 100 %       | 0.1 %              | 67 %               |
| `edge`  | 2.1 %               | 0                  | 100 %       | 0.6 %              | 93 %               |
| `near`  | 2.0 %               | 0                  | 100 %       | 0.6 %              | 81 %               |
| `die`   | 0.6 %               | 0                  | 82 %        | 0.1 %              | 54 %               |

- Outside: the share of the agents outside the old colony (its tiles of 8 × 8 cells and 2 tiles around them), less the
  share in the run without a cut.
- New colonies: pieces of living slime of 60 cells or more that lie wholly outside the old colony.
- Wound filled: the tiles of the wound that hold slime, as a share of those in the run without a cut.

Seeds 2 and 3 agree. `old`: 24.5 and 31.6 % outside, 98 and 84 new colonies, wound 41 and 68 %. `near`: 1.5 and 2.5 %,
none, 79 and 76 %. `agent`: 0.9 and 2.2 %, none, 72 and 76 %. Three seeds do not order `near` and `agent` by how fast the
wound fills.

With `near` the colony is in two parts just after the stroke. After 100 steps it is one piece again.

## Why `near` and not the others

- **`area` needs too many draws.** The slime of Closed rim covers 9.5 % of the grid at step 700. With 8 draws an agent
  finds it in 55 % of the steps. The cut then does not clear the wound: the picture just after shows a thin net in it. A
  colony on 0.5 % of the grid is found in 4 % of the steps, and 99 % would need 919 draws.
- **`area` and `agent` move agents to other colonies of the same strain.** Test: Closed rim from six spots, a cut through
  one of them. That colony holds 16.7 % of all agents before the cut. Just after it holds 9.8 % with `old`, 10.6 % with
  `area`, 10.5 % with `agent` and 16.7 % with `near`. The owner asked for the own colony.
- **`agent` is not free of races on WebGPU.** `advance` writes the agents in place, so a read of another agent gives its
  old or its new place. The same run three times gave three different results; `near` gave the same bits three times. The
  buffer is also sorted by place now and then, so a slot is not an id. A sound version needs one more pass that copies
  the places by id into the second agent buffer. WebGL2 has no such fault: it reads the texture of the step before.
- **`agent` jams with one agent per cell.** The cells around another agent are mostly taken: 13 % of all agents were still
  in the wound after the stroke, against 2 % with `near`. A larger offset would need a test for slime again.
- **`edge` piles agents up.** It pushes a ridge along the stroke, and where the stroke leaves the colony it draws two
  long spikes into empty ground. They are still there after 100 steps. For a wall it has no answer: an agent under a
  wall does not know where the wall ends.
- **`die`** loses 18 % of the agents for good, because nothing brings them back without growth.

`near` also thickens the margin a little, because the agents land near the wound. The pictures show it just after the
stroke. After 500 steps it cannot be seen.

## Other cases

- **Three strains** (Three-strain weave, a stroke from top to bottom at step 300, radius 45): just after it 25.2 % of the
  agents lie outside the old colonies with `old`, 12.4 % with `near` and 12.0 % without a cut. Every agent goes to its
  own strain. This scene scatters by itself later, so its counts of colonies say nothing.
- **One agent per cell** (Transport network in the extended model from a spot, 400 × 400 cells, WebGL2): new colonies just
  after 36 with `old`, 5 with `near`, 4 without a cut. No cell held two agents. No scene of the app is of this kind but
  the Maze, so this is a made-up case.
- **Maze** (one agent per cell, flow, walls, box, WebGL2): with `old` twigs grow all along the tube for more than 500
  steps. With `near` they do not.
- **The wound covers the whole colony**, held for a second: no slime lies outside, so the agents stay and go on walking.
  The picture is empty while the tool is held. 100 steps after the release the colony is back in one piece. With `old`
  all agents were spread over the grid.
- **The wound covers nearly all of it**: the agents gather in the parts that stick out. They form a thick ring, and it
  closes inward.
- **The wound covers one of six colonies and reaches near the others**: the agents go to the nearest neighbours. The own
  colony has no place left for them.
- **A wall across the colony**: with `old` 17.7 % outside and 107 new colonies after 500 steps, with `near` 1.4 % and none.
- **A wall over the whole colony**: the agents stay under the wall, alive and out of sight. A first version sent them to the
  nearest open ground. That made 200 new colonies in one step, so it is out. When the user erases the wall, they walk on
  from there. This study did not run that; a test of the app does since ADR 0131.

## The search under a wall

A wall has no radius that the shader knows. The square starts at 16 cells to each side and doubles in every step after
the wall was painted, until it covers the grid. So an agent looks near first, and one step costs 8 draws, as today. A
version that searched all sizes in one step made the run of the buried colony take 136 s in place of about 28 s. With one
size per step it took 73 s. The card was shared, so these times are rough. The case is rare: a wall over every agent of
a colony. The app has another search now, see below.

## Conditions, checked

- **Both backends against a CPU copy** (`reference.ts`, `reference.gpu.test.ts`): 32 of 32 cases, no wrong agent. The cases
  are both backends, shared cells and one agent per cell, torus and box, and a cut, a wall, both, and a cut over nearly
  everything, with two strains. Points within 0.001 cells of an edge are skipped, because 32-bit floats decide there.
- **One agent per cell**: the point is claimed like a move. No cell held two agents in these cases.
- **No tool, no change**: 8 scenes on both backends, 501 steps, with and without the code of `near`: 16 of 16 digests are
  equal (closed-rim, three-strains, siege, maze, network, wound, foraging-maze, dot-grid).
- **Not measured here**: the time of a step. ADR 0131 has it.

## What the app does in another way

The study ended with a plan for the build. The app follows it, but for these points:

- **No new value says which model runs.** The plan wanted `P.tool2.w`. `P.model.z` is 1 in the Jones model already.
- **The search under a wall has an end.** The square doubles every 8 steps in place of every step. It reaches 4 radii of the
  wall at most, and then 16 cells again. The CPU knows the radius of the stroke and packs the reach. With the search of
  the study a wall sent agents to a colony at any distance, and one hole in a wall took in the whole colony (ADR 0131).
- **One value in place of two.** The simulations keep the last painted wall, its step and its radius, or none. The plan
  kept the flag `wallOverAgents` beside a step.
- **The words.** The shaders and `docs/model.md` say that a cell "holds plasm". The study says "living slime" for the same.

## Run it again

The scripts put the rules into the text of the shaders as it was at commit `d37244a`, the last one before ADR 0131. Run
them in a checkout of that commit with this folder. At a later commit they stop with "0 places for".

```bash
bash research/cut/go.sh rim        # also three, single, maze, six, sixall, share, whole, most, wall, wallall, wallmost, seeds
bash research/cut/go.sh both       # the same run three times, and both backends
bash research/cut/go.sh free       # the digests without a tool
npx vitest run --config research/cut/vitest.config.ts research/cut/reference.gpu.test.ts
node --import ./research/flow/register.mjs research/cut/table.ts rim
node --import ./research/flow/register.mjs research/cut/sheet.ts
```

`jobs.ts` holds the values, `rules.ts` the changes of the shader text, `patch.ts` puts them into the engine. The lists of the
walls now run `near` only; the runs of `old` came from the same values with the rule `old`.
