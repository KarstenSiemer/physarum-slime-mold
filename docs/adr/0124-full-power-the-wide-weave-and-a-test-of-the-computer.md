# 0124: Full power, the scene Wide weave and a test of the computer

- Status: accepted. The owner has a PC with an RTX 4080 Super (16 GB). He asked on 2026-12-24 how many agents look cool
  there, and for a mode that does not lower the resolution. An agent decided the rest under the owner's delegation of
  2026-11-12.
- Date: 2026-12-24
- Extends [ADR 0013](0013-security.md) (the memory budget), [ADR 0026](0026-scenes-of-jones-on-their-lattices.md) (a grid
  that does not fit), [ADR 0112](0112-the-scene-siege.md) (the silent cut of the agents) and
  [ADR 0123](0123-films-of-the-simulation.md) (the button for a sharp grid).
- Extended by [ADR 0127](0127-the-growing-net-in-the-view-nebula.md) (2026-12-25): Full power also holds in the Nebula.
- Extended by [ADR 0143](0143-tubes-with-walls-and-the-smell-of-new-food.md) (2026-12-31): a lattice of the joined model keeps its shape.

## Context

- The app used at most 1 GiB, on every computer. So Closed rim on 3,840 × 2,160 cells (1.2 GiB) did not run, and the
  Three-strain weave fell from 3,072 to 2,048 cells for 5 % too much memory.
- The check at the start never lowered a grid that the user picked, or the lattice of a scene. It could lower the others.
- Above 16.8 million agents (4.2 million on WebGL2) the app ran fewer agents than asked, and said nothing.
- No browser says how much memory a graphics card has, and an allocation that works can still be slow.
- Windows resets the driver when one job of the graphics card takes 2 s
  ([Microsoft](https://learn.microsoft.com/en-us/windows-hardware/drivers/display/tdr-registry-keys)). The page then
  loses the card.

## Options

1. **More memory for everybody.** No switch, but a link could then take 4 GB of the computer of a stranger.
2. **Try how much fits.** It disturbs other programs, and Windows can grant more than is free.
3. **A switch that a person turns on.** One more control, and it is off for everybody else.

## Decision

Option 3.

1. **The switch Full power**, under Grid, off at first. The budget is then half of the memory hint of the browser and at
   most 4 GiB, and 4 GiB without a hint. The check at the start is off. This browser keeps the switch in its storage. No
   link holds it.
2. **It brings back what was lost.** Turned on, it returns the grid that the check or the memory took. Turned off, a grid
   that the user picked in a shape of its own becomes the next smaller one in this shape: 3,840 × 2,160 becomes
   3,072 × 1,728. The engine fits every other grid. When the memory does not suffice, the grid steps down with its
   notice, as before.
3. **It goes off by itself** when the device is lost or the simulation stops. Else a reload would fail again and again.
4. **A notice when agents are cut**, on both backends: how many the scene asks for and how many run. When only the
   smaller budget is in the way of a grid, the notice says "Without Full power the app cannot hold", not "This device".
5. **3,840 cells in the list of grids**: one cell for each pixel of a 4K picture. Nothing above 4,096.
6. **The button in the card Video** goes on to offer 3,072 × 1,728, the smallest grid that is sharp in 4K. With Full power
   it offers 3,840 × 2,160, also in a run that is sharp already. It never offers a grid whose agents would be cut: with
   Full power the Three-strain weave got 2 agents per cell there in place of 3, and its net was small, with large empty
   areas. Where the switch would hold a sharp grid and the button cannot offer one, the card says so.
7. **One wide scene, not two.** Closed rim on 3,072 × 1,728 cells differs in no value from what that button makes, so it
   would be a double. **Wide weave** adds something: the button keeps the lengths of the weave in cells, so the colony
   gets small and leaves the outer third empty for 1,500 steps. Wide weave has twice the lengths (Sensor distance 36,
   Step size 2.8), 1.5 agents per cell in place of 3, and no slime, whose film turns the holes grey after 3,000 steps.
   It fits into 1 GiB, so it needs no Full power.
8. **Test this computer**, shown only with Full power. It runs four fixed scenes, from small to large, and gives a text
   to copy. The app sends nothing. Steps go out in packages: the first has one step, and a package grows only while it
   stays below 100 ms. One step and one picture cannot be split, so they can take longer. A scene ends when one step
   takes over 200 ms, three times in a row, or one picture does. The test skips a scene that would be too slow by the
   numbers of the scene before. It does not try a picture in 4K that would take over 800 ms by the time of those in the
   window. Each picture comes after one step, as in a film: a second picture of the same step leaves out a part of the
   work. It stops at the first error and does not try again. At the end the scene from before starts again, with its
   drawing.

## What the pictures say

Six seeds of each candidate ran on WebGPU, and we looked at the sequences and at single pictures with 3,840 × 2,160
pixels. No number judged them.

- Wide weave with 1.5 and with 2 agents per cell, 4,500 steps: all twelve runs fill the picture evenly, with no empty
  corner after step 3,000. At full size the strands are clean, and the two look alike. 1.5 won: it needs a
  quarter fewer agents, and a step takes about 14 % less time.
- With slime the ground turns grey between step 3,000 and step 4,500. Without it, two seeds stay dark up to step 9,000.
- Closed rim on 3,072 × 1,728 cells, 4,000 steps: a good film, but the one that the button makes. The disc grows into
  the wide picture and meets its copies above and below by about step 4,000.
- Closed rim on 3,840 × 2,160 cells, as the button makes it with Full power, two seeds: the same film with thinner
  threads. It meets its copies by about step 5,000.
- Wide weave on WebGL2, two seeds, 3,000 steps with 4.2 million agents: the same weave, with rougher strands.

## The numbers of the MacBook

An M3 Pro on mains power ran the test in the night to 2026-12-25 in Chromium without a window. Other programs ran too, and
we could not close them. So the least time is the better measure here. A second run gave middle times within 0.4 ms, but
for the pictures in the window: up to 0.9 ms. A quiet run of ADR 0028 took 3.6 ms for a step of the first scene, and one
of ADR 0110 took 2.71 ms for the second. This is the text to compare with that of the PC:

```text
Physarum, test of this computer
App 0.1.0, index-DzIcaGxk.js, 2026-12-24
Graphics: WebGPU · apple metal-3
Browser: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/160.0.0.0 Safari/537.36
Limits: 16,777,216 agents, 8,190 cells on a side, 1,024 MiB in a buffer
Memory of the computer: 32 GB or more
Window: 1920 × 1080 pixels, pixel ratio 1
Times: least / middle / largest. A step: 15 times 20 steps. A picture: 30 times, each after one step.

Three-strain weave, 1,536 × 960 cells, 4,423,680 agents, 300 MiB
  step: 3.87 / 4.13 / 4.76 ms
  picture in the window: 3.20 / 3.70 / 5.30 ms
  picture with 3,840 × 2,160 pixels: 6.80 / 7.65 / 8.80 ms

Closed rim, 1,536 × 1,536 cells, 2,831,155 agents, 350 MiB
  step: 3.28 / 3.69 / 4.18 ms
  picture in the window: 3.70 / 4.50 / 7.50 ms
  picture with 3,840 × 2,160 pixels: 8.00 / 8.70 / 11.6 ms

Closed rim, 3,840 × 2,160 cells, 9,953,280 agents, 1,229 MiB
  step: 11.8 / 13.4 / 14.5 ms
  picture in the window: 8.30 / 9.90 / 15.1 ms
  picture with 3,840 × 2,160 pixels: 11.7 / 13.0 / 16.5 ms

Three-strain weave, 3,072 × 1,728 cells, 15,925,248 agents, 1,078 MiB
  step: 13.8 / 16.0 / 16.9 ms
  picture in the window: 5.80 / 6.05 / 7.70 ms
  picture with 3,840 × 2,160 pixels: 9.70 / 10.6 / 12.8 ms

The test ran to its end.
```

So one step and one 4K picture of each large scene take about 27 ms here: about 37 pictures per second with one step
each. The export of a film does not need that speed, since it waits for each picture.

## Consequences

- The passes of the engine did not change, and the old scenes keep their bytes. No old scene has a grid above 2,048
  cells, so 3,840 in the list changes none of them.
- With Full power on, a link of a stranger may use up to 4 GB on that computer too.
- Memory that the browser refuses steps the grid down. Memory that is only slow does not: then the slime mold is slow,
  and the person picks a smaller grid.
- **The switch can send long jobs. Only the test avoids them.** The engine cannot split a step. The start scene has the
  flow: on 3,840 × 2,160 cells it took 3.5 GiB, about 0.2 s for a step and 0.3 to 0.8 s for the first one, on the M3 Pro.
  On a card five times slower the first step would take up to 4 s, and Windows resets the driver after 2 s. Then the page
  says that the graphics card stopped, and Full power goes off. The help of the switch says so, and names the scenes under
  Agents share cells as the best ones for it. The test measures no scene with the flow.
- A link of a run on 3,840 × 2,160 cells opens without Full power on a grid shaped like the screen, which can be much
  smaller. The notice names the switch, and the switch brings the grid of the link.
- Firefox and Safari give no memory hint. There the app has 512 MiB without Full power, and Wide weave runs on 2,048
  cells, where its loops are larger. With Full power it has its grid.
- On WebGL2 Wide weave runs with 4.2 of its 8.0 million agents, and the notice says so. A step took
  26 ms there on the M3 Pro, and 15 ms on WebGPU.
- Everything about the PC is a guess until the owner sends the text of the test: its speed, and whether Chrome takes the
  RTX when the processor has graphics too.
- Not built, as no picture asked for it: more than 16.8 million agents, and grids above 4,096. Nebula in 4K waits for the
  cause of its fine lines, which look like a comb.
