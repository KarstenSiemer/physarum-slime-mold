# 0130: The growing net in the show without end

- Status: accepted. The owner asked on 2026-12-25 for the growing net in the show for his live stream. An agent decided the
  rest under the owner's delegation of 2026-11-12.
- Date: 2026-12-25
- Extends [ADR 0126](0126-the-show-without-end.md) (the program, its changes and its watch) and
  [ADR 0127](0127-the-growing-net-in-the-view-nebula.md) (the net, now also without its view).

## Context

- The show played nine scenes of the slime mold. The growing net has its own view, with controls and an entry in the history.
- Hours of a stream must not fill the memory, and nobody is there to read an error.

## Options

1. **Open the view Nebula from the show.** Its controls, its address and its Back would all need a second way.
2. **A film of the net.** The same minute comes again and again, as in option 1 of ADR 0126.
3. **The net alone, on a canvas of the show.**

## Decision

Option 3.

1. **One entry**, `growing-net`, between Three strains and Silk. It takes 80 s, and a round about 11 minutes. Two entries were
   worse: all flights look alike but for their colors. The entry stands after Three strains, since blue and violet, orange,
   ice and moss all differ from its three colors and from the yellow Silk. Before Three strains it gave way to 5 s of black
   and then to a few thin threads. Now 1.5 s of black and a bright ring follow.
2. **Each time a new seed, and the next of the four palettes.** Four rounds show all four.
3. **The colony grows slowly at first**, as in a film (ADR 0129): at 0.45 of its speed, and at full speed once the camera flies
   in. At full speed from the start, the camera was inside after 5 to 7 s, and nobody saw the ball grow.
4. **The name stands where it stands in a scene**, with a second line: “Art, no simulation of a nebula or of a slime mold”.
   `names=off` hides both.
5. **With `camera=off` or with reduced motion the camera stays outside**, and the colony grows before it.
6. **The net has a graphics device of its own** (`src/nebula/stage.ts`). The end of the entry destroys it, and all its memory
   goes with it. The slime mold makes no step and no picture meanwhile. It keeps its memory, as under the view Nebula.
7. **The size comes from the rules of the live view**: the same colony and the same sharpness, softer when pictures come late.
   What a turn learned holds for the next one. When its pictures still come late at its end, or when the memory was full, the
   next turn takes the next smaller colony.
8. **Without the net the show goes on.** No WebGPU: the entry is left out. Its code is not there yet: the net waits for the
   next round. It cannot start, or its picture does not come: the next entry takes its turn, and after two such faults the net
   stays out until the page loads again. Only the console says so.
9. **A lost graphics device of the net counts as any loss of ADR 0126**: the page loads again with the next entry.

## Consequences

- The engine, the scenes and their bytes did not change.
- `?show=net` gives the tests a small net between two small scenes.
- 19 wrong rules (NS1 to NS19), and each fails a test.
- Measured on an M3 Pro in headless Chromium at 2560 × 1440. Other work shared the graphics card and the processor:
  - One whole turn: 60 pictures per second, 4,948 pictures, and none took longer than 34 ms. In other turns the net had
    1.5 million agents. Its canvas had 2,150 pixels in width, and down to 1,397 while the graphics card was shared.
  - The black before the net lasts 0.2 s, and the black after it 1.5 s. No step of the mean brightness was above 2.7 of 255
    levels, in the changes and in the flight.
  - 15 rounds, with the key N in place of the full times: the graphics process held 1,041 to 1,064 MB from round 1 on. The
    JavaScript memory went from 9.9 MB after round 2 to 10.5 MB after round 15, by 0.02 MB per round at the end. The show
    without the net grows too: from entry 20 to entry 110 by 0.4 MB, and with the net by 0.6 MB.
  - 100 turns of the small net: the graphics process held 339 MB at first and 335 MB at the end. The JavaScript memory grew by
    0.09 MB in the last 50 turns.
- Not tested: many hours in real time, Full power in the show, a Windows PC with an NVIDIA card, OBS, and a real stream.
