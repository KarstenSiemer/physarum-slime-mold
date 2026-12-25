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

1. **One entry**, `growing-net`, between Three strains and Silk. It takes 65 s, and a round about 10 minutes. Two entries were
   worse: all flights look alike but for their colors. For the same reason it does not take 80 s, as it did at first: the
   ball grows for 12 s, the way in takes 5 s, and after that the flight keeps its kind. The entry stands after Three strains,
   since blue and violet, orange, ice and moss all differ from its three colors and from the yellow Silk. Before Three
   strains it gave way to 5 s of black and then to a few thin threads. Now 1.5 s of black and a bright ring follow.
2. **Each time a new seed, and the next of the four palettes.** Four rounds show all four.
3. **The colony grows slowly at first**, as in a film (ADR 0129): at 0.45 of its speed, and at full speed once the camera flies
   in. At full speed from the start, the camera was inside after 5 to 7 s, and nobody saw the ball grow.
4. **The name stands in the same corner and style as that of a scene**, one line higher, for the line below it: “Art, no
   simulation of a nebula or of a slime mold”. That line has 0.8 of the size of the name, and 13 pixels in a player 844
   pixels wide. `names=off` hides both.
5. **With `camera=off` or with reduced motion the camera stays outside**, and the colony grows before it.
6. **The net has a graphics device of its own** (`src/nebula/stage.ts`). The end of the entry destroys it, and all its memory
   goes with it. The slime mold makes no step and no picture meanwhile. It keeps its memory, as under the view Nebula.
7. **The size finds itself** (`nextTurn()` in `src/nebula/late.ts`), since nobody is there to choose:
   - The first turn has the usual colony of the live view, up to 1.5 million agents, **also with Full power**. In the view,
     Full power starts with 7.5 million. An M3 Pro then drew 6 to 14 pictures per second, for two minutes.
   - Within a turn the picture gets softer when it comes late and sharp again when there is room, as in the view. What a turn
     learned holds for the next one. Full power does not switch that off here.
   - A turn that is late to its end with the softest picture, or a full memory: the next one has the next smaller colony, and
     begins sharp. Five turns later, about an hour, a sharp turn brings the larger one back. Another program can have
     had the graphics card for a while. The wait doubles each time that this fails.
   - With Full power a colony above the usual one follows a turn that was sharp, and quick enough for the added agents. When it
     does not stay sharp, the next turn has the smaller one. When it is late with the softest picture, the show goes on at
     once.
8. **Without the net the show goes on.** No WebGPU: the entry is left out. Its code is not there yet: the net waits for the
   next round. It cannot start, or its picture does not come: the next entry takes its turn. After two such faults in a row the
   net rests for an hour, and after each more for twice as long. A turn that went well clears them. No fault ends it for good,
   since a stream runs for days. Only the console says so.
9. **A lost graphics device of the net counts as any loss of ADR 0126**: the page loads again with the next entry. It is no
   error of the simulation: who ends the show before that has the slime mold back.

## Consequences

- The engine, the scenes and their bytes did not change.
- `?show=net` gives the tests a small net between two small scenes.
- 35 wrong rules (NS1 to NS35), and each fails a test.
- Measured on an M3 Pro in headless Chromium at 2560 × 1440. Other work used the graphics card all the time (98 % busy before
  a run). The counts are the finished pictures of the net itself. The first count of this record, 60 per second without a
  gap, was that of the page: the page goes on while a picture of the net is late.
  - Two turns with 1.5 million agents: 56 pictures per second on average, 47 to 48 on the way in, 51 to 60 at other times. The
    longest gap was 57 ms. The canvas had 2,150 pixels in width and then 1,720.
  - A turn with 550,000 agents: 60 per second, and no gap over 34 ms, with 1,687 pixels in width.
  - A turn with 7.5 million: 12 to 14 per second. The show left it after 15 s, and the next turn had 2 million.
  - One whole round in real time: 12.4 minutes, since Three strains and Wide weave made fewer steps than planned. The net
    drew 54 pictures per second in it. The black before it lasted 0.2 to 0.3 s, and the black after it 1.4 s. In a turn
    before that, no step of the mean brightness was above 2.7 of 255 levels, in the changes and in the flight.
  - Ten rounds, with the key N in place of the full times: the graphics process held 1,056 to 1,060 MB from round 1 on. The
    JavaScript memory went from 9.6 MB after round 1 to 10.4 MB after round 10. The show without the net grows too: from
    entry 20 to entry 110 by 0.4 MB, and with the net by 0.6 MB from entry 20 to entry 100.
  - 100 turns of the small net: the graphics process held 339 MB at first and 335 MB at the end. The JavaScript memory grew by
    0.09 MB in the last 50 turns.
- Known: the fades of Three strains stutter, also the one into the net: 8 to 19 pictures of the page over 34 ms, and up to
  83 ms. That is older than this record. The scene runs without that. A layer of its own for the black did not help.
- Not tested: many hours in real time, a graphics card without other work, a Windows PC with an NVIDIA card, OBS, and a real
  stream.
