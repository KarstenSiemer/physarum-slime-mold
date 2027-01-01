# The joined rules: how agents that share cells got a living body

2026-12-26. The decisions are [ADR 0133](../../docs/adr/0133-the-joined-rules-and-living-dish.md) (the body) and
[ADR 0134](../../docs/adr/0134-slime-repels.md) (the slime). The rules in force are in `docs/model.md`, 6.13 and 8.9.

## The story

The app has two worlds. In the first, one agent fits in a cell. A colony there grows, solves mazes and joins foods, but it is a
fine mesh of lines. In the second, agents share cells. The scene Closed rim shows thick tubes with round holes behind a closed
film, but it is only a look: nothing grows, no food matters. The owner asked for one world with both.

**The first try** ([research/worlds](../worlds/JOINING.md)) let agents be born on their own trail and turned on the flow. That gave
growth, and three mazes were solved. But a net has weak tubes, and the rule said: plasm in a weak tube dies. Either it died
quickly, and the dish thinned to a few bare beams within minutes of model time. Or a rule kept the ends alive, and then
the dead ends of the maze stayed full.

**The second try looked at the real slime mold.** There the plasm of a dead end does not die. The wall of the tube squeezes from the
end on, and the plasm flows back through the tube into the net. So we built that. Plasm that would starve now runs back through
its tube, toward the food, and lives again where flow passes. The dead ends of the maze are empty, and the dish stays full.
A real net thins over 6 to 13 hours. We halved the chance to starve, and ours now takes that long too.

**Then the memory.** A colony that had left a dead end grew into it again. A ban on ground where plasm had starved helped, but no
slime mold has such a ban. What it has is slime: it leaves slime where it was, and it avoids it. So every cell with slime now gives
off a repellent that spreads a little, and the agents turn away from it. In the Y-maze of Reid and colleagues the real slime mold took the
clean arm in 39 of 40 trials. Ours does in 40 of 40. With slime on both arms it goes on, and the
first food comes 8 % later.

**Foods taken away.** The colony then starved to a quarter. The memory of the flow stands still without foods, so weak tubes
went on dying. Our first answer was that nothing starves while no food is covered. It hid the fault: when two foods came back, half
of the colony died within 150 steps. Now every tube recovers while fewer than two foods are covered, and the net stays.

**Two faults of numbers** came up in the reviews. The repellent of old slime is more than a million times stronger than the trail beside a
colony, and one float32 for both lost the trail: on slime the colony ran twice as fast as on fresh ground. And the rounding kept the last
grains of the repellent for ever. Both are repaired. The table of the rules that lost is from before
the repair, all other numbers are from after it.

**What is not solved.** About half of the plasm is gone after 12,000 steps, and a real slime mold keeps it. (Solved since
[ADR 0143](../../docs/adr/0143-tubes-with-walls-and-the-smell-of-new-food.md): empty tubes close. The numbers on this page are from before it.) Short bristles grow and
starve beside thick tubes. Small crumbs lie in the holes. WebGL2 is slow with these rules. `TODO.md` has the list.

**What we made up:** growth on the trail, the way along the supply, the repellent as the means of the slime, and the tubes that recover without food. The
ADRs say so, and so do the help texts of the two settings.

## The rules that lost

| Rule for starved plasm                          | Dead ends of the maze, share of the route | The dish at step 12,000  |
| ----------------------------------------------- | ----------------------------------------- | ------------------------ |
| It dies                                         | 0.00                                      | bare beams, loose pieces |
| It dies more slowly near the end of a tube      | 0.195                                     | full                     |
| It turns to the food and creeps home (CPU only) | 0.18 to 0.29                              | full                     |
| It turns until it faces the food (CPU only)     | 0.00 to 0.01                              | fat bars, bare holes     |
| **It streams back and lives where flow passes** | **0.04 to 0.06**                          | **full, thins slowly**   |

The runs of these rules changed the text of the shaders. That code is not kept, since the shaders have moved on.

## Repeat the numbers

All values are settings of the app. A graphics card with WebGPU is needed, and nothing else may run on it for `time`.

```bash
bash research/joined-rules/run.sh dish    # the scene, 3 seeds, to step 24,000: 15 minutes
bash research/joined-rules/run.sh both    # WebGPU and WebGL2 to step 1,500: the same numbers
bash research/joined-rules/run.sh maze    # the walls of the scene Maze, 3 seeds
bash research/joined-rules/run.sh y       # the Y-maze with slime on one arm, 40 runs
bash research/joined-rules/run.sh yboth   # slime on both arms, and on none, 80 runs each
bash research/joined-rules/run.sh strong  # slime on both arms, with Slime repels at 0.1 and at 0.3
bash research/joined-rules/run.sh gone    # foods taken away at step 6,000 and given back at 9,000
bash research/joined-rules/run.sh time    # ms per step
python3 research/joined-rules/score.py    # who won in the Y-mazes
```

A run writes one line per 500 steps (`gone`: per 100): `alive` living agents, `onWay` agents on their way back, `tube` cells that hold a tube for the flow, `joined`
the most foods in one net. `measure.c` prints the shape of a dish: `tube` is thousands of cells whose trail the picture shows, `share` the percent of them in loose pieces.
The maze prints `tD` over `tP`: the trail in the dead ends and on the route.

| Run, step                   | Living agents | Cells with a tube | Else                           |
| --------------------------- | ------------- | ----------------- | ------------------------------ |
| both, seed 1, step 1,500    | 1,247,845     | 552,481           | the same on both backends      |
| both, seed 2, step 1,500    | 1,248,092     | 553,320           | the same on both backends      |
| dish, seed 1, step 12,000   | 730,142       | 455,549           | 9 of 9 foods in one net        |
| dish, seed 1, step 24,000   | 551,115       | 395,178           | 9 of 9 foods in one net        |
| dish, seed 2, step 12,000   | 659,638       | 428,618           | 9 of 9 foods in one net        |
| dish, seed 3, step 12,000   | 649,544       | 431,385           | 9 of 9 foods in one net        |
| maze, seed 1, step 14,000   | 539,980       | 313,830           | dead ends 0.042 at step 14,400 |
| gone-9, seed 1, step 12,000 | 1,133,195     | 525,695           | 9 of 9 foods in one net again  |

The same graphics card gives the same numbers again, bit for bit. Another one can differ in the last digits.
