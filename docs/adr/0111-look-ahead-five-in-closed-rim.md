# 0111: Look ahead 5 in Closed rim, so that the rim opens later

- Status: accepted. The owner asked on 2026-12-21 for a closed wall around the colony and told the agent to go on. An
  agent chose the value under the owner's delegation of 2026-11-12. The owner saw one early sheet of pictures; there is
  no answer to it yet.
- Date: 2026-12-21
- Extends [ADR 0110](0110-the-scene-closed-rim.md): one value of the scene changes.

## Context

The rim of the scene Closed rim opened from about step 1,500 on (ADR 0110, Open). Why, and what keeps it?

## Decision

**Look ahead is 5 cells in place of 4.** Every other value of the scene stays, also its 1.2 agents per cell. The rim now
stands until about step 2,000. At step 2,500 it is open in places. It still does not last.

## Why the rim opens

The number of agents is fixed and the colony grows, so the rim gets fewer agents per cell. Runs with 0.3 to 4.8 agents
per cell support this in part: at step 1,500 the lit share of the outer band is 0.14, 0.19, 0.25, 0.30 and 0.33 for 0.3,
0.6, 1.2, 2.4 and 4.8 (2 seeds each). But more agents also grow faster: the radius is then 452 to 621 cells, so more
agents alone do not keep the rim. At step 2,500 the colony with 2.4 agents per cell is at the edge of the grid.

With a larger Look ahead an agent reads the thin trail in front of the colony sooner, so it slows down sooner. The colony
then grows more slowly.

## The measure

`research/front/closed-rim.py <folder> band` measures the outer band on pictures in the style Agents: the outer 30 of 600
pixels (38 cells) of each ray. **Band** is the mean brightness there (0 to 255), **lit** the share of bright pixels. It
shows how full the rim is. **Closed** is the measure of ADR 0110: how smooth the outline is. All numbers below are means
of 6 seeds, on an M3 Pro.

| Step  | Value  | Look ahead 4 | **Look ahead 5** | 1.6 per cell, 3 rules | 1.8 per cell, 3 rules |
| ----- | ------ | ------------ | ---------------- | --------------------- | --------------------- |
| 700   | band   | 68.1         | 78.0             | 75.6                  | 72.2                  |
|       | lit    | 0.45         | 0.48             | 0.48                  | 0.47                  |
|       | closed | 0.60         | 0.52             | 0.53                  | 0.51                  |
|       | radius | 326          | 258              | 259                   | 262                   |
| 1,500 | band   | 31.5         | 54.9             | 51.6                  | 49.3                  |
|       | lit    | 0.25         | 0.37             | 0.37                  | 0.36                  |
|       | closed | 0.67         | 0.58             | 0.55                  | 0.56                  |
|       | radius | 549          | 423              | 427                   | 438                   |
| 2,500 | band   | 16.4         | 29.9             | 29.8                  | 29.2                  |
|       | lit    | 0.14         | 0.22             | 0.24                  | 0.24                  |
|       | radius | 723          | 609              | 621                   | 627                   |

"3 rules" is Look ahead 5.5, Uneven steps 1 and Crowd limit 32. At step 2,500 half of the rays of Look ahead 4 end at the
edge of the picture and do not count.

## Most of the gain is slower growth

A smaller colony has a fuller rim. So the runs are also compared at equal radius: each seed against the same seed with
Look ahead 4 when it was as large (a line between two of its 15 steps from 400 to 2,000).

| Radius, cells | Band with Look ahead 5 | 1.6 per cell | 1.8 per cell | Closed with Look ahead 5 |
| ------------- | ---------------------- | ------------ | ------------ | ------------------------ |
| about 260     | -0.9                   | -3.4         | -6.4         | -0.05                    |
| about 430     | +2.5                   | -0.1         | -0.7         | -0.04                    |
| about 610     | +7.0, 5 of 6 seeds     | +8.4         | +8.8         | -0.02                    |

- **Up to about 430 cells the rim is not clearly fuller at the same size.** It only takes longer to get there. A real gain
  shows at about 610 cells. By eye heads and short twigs still end the net there, where Look ahead 4 has a loose haze.
- **1.8 agents per cell look worse when young**: the band is lower in 5 of 6 seeds at about 260 cells.

## Why not more agents

- **They add little.** The three rules with 1.2 agents per cell give 79.0, 53.2 and 29.0 for the band at steps 700, 1,500
  and 2,500, and with 1.6 agents 75.6, 51.6 and 29.8. Look ahead 5 alone gives about the same. With 1.6 the inner tubes
  are thicker and the holes emptier.
- **They cost time.** The time of a step (steps 300 to 850, seed 1, the median of 3 runs in turns):

  | Kind                  | WebGPU  | WebGL2   |
  | --------------------- | ------- | -------- |
  | Look ahead 4          | 2.69 ms | 8.16 ms  |
  | **Look ahead 5**      | 2.66 ms | 7.85 ms  |
  | 1.6 per cell, 3 rules | 3.05 ms | 10.24 ms |
  | 1.8 per cell, 3 rules | 3.26 ms | 11.27 ms |

- **1.8 does not fit WebGL2.** It asks for 4,246,733 agents, and WebGL2 holds 4,194,304 (2^22), so it runs with fewer
  and says nothing. Such a run differs from WebGPU in detail, not in look: over 6 seeds the sum of the trail differs by
  -1.3 % in the mean at step 700 (single runs -13 % to +10 %) and by -1.4 % at step 1,500, and band, lit and closed
  agree (at step 1,500 50.0, 0.37 and 0.58 against 49.3, 0.36 and 0.56). With the same number of agents both backends are
  equal (2 seeds). Without float blending the lattice does not fit the memory either.

## Other values that were tried

Two to six seeds each, alone or in mixes: Step size 0.15, Extra step 3.7, Thick trail 20 and 25, Uneven steps 0.85 and 1,
Crowd limits 16 and 32, a Random turn of 0.1, and Look ahead 6. No kind is clearly better than Look ahead 5 alone. Two
have a band above 30 at step 2,500, with 2 seeds each: Look ahead 6 and Uneven steps 1 with 2.4 agents per cell (33.4, a
smaller colony of 574 cells), and Look ahead 5.5, Uneven steps 1 and a Crowd limit of 16 with 1.8 (31.8).

**In a dish** (Look ahead 4, 2 seeds) the run is the same until the colony meets the wall. The rim opens there too, but at
step 4,000 a tube lies along nearly the whole wall of the dish, in both seeds. The band means nothing at a wall.

ADR 0110 says that Look ahead 5 and 6 thin the fringe. Those runs had a Random turn of 0.02 and were judged by eye at the
young steps. With 0.06 the young band is as full as before at the same size.

## Results

- **Six seeds of the scene itself**: at step 2,000 heads and fringe stand all around in 6 of 6 seeds (band 41.5, lit
  0.30). At step 2,500 the rim is open in places, most of all at the bottom of seed 5. No run has a long arm.
- **A long run** (seeds 1 and 2): the net reaches the edges of the grid at about step 3,000, and at step 8,000 an even net
  fills the grid.
- **Both backends agree** to the last digit in the sum of the trail, its largest value and the share of the cells above
  0.5: 6 seeds, steps 700 and 1,500.
- **Memory** does not change: the same grid, agents and passes.

## Consequences

- **The young rim is less smooth.** At step 700 closed is 0.52 against 0.60, so the early gain of the Random turn of 0.06
  (ADR 0110) is gone at that step. At equal size the loss is 0.05. The outline has more corners, and it is closer to a
  diamond than before.
- The rim is on the screen from about 7 to 33 seconds after the start, before to 25.
- The bytes of this scene change. Every other scene keeps its settings, and no file of the engine changes.
- `presets.test.ts` pins the new value.

## Open

- A rim that stays. None of these runs gives it on a growing colony without a wall. Births at the rim could, but growth
  needs one agent per cell (`growthOn()`), and the rules of shared cells exclude that rule (ADR 0109).
- The tube along the wall of a dish: a closed rim that comes late and may stay. Not run past step 4,000.
- WebGL2 cuts the agents of some scenes without a notice (`Engine.rebuild()`). It is older than this change and does not
  concern this scene. `TODO.md` holds it.
- Not measured: a weak device.
