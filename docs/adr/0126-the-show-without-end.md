# 0126: The show without end

- Status: accepted. The owner asked on 2026-12-24 for a live stream on YouTube, if possible as an endless loop, with the
  controls hidden. An agent decided the rest under the owner's delegation of 2026-11-12.
- Date: 2026-12-25
- Extends [ADR 0123](0123-films-of-the-simulation.md) (the card Video, the hidden controls, the export) and
  [ADR 0125](0125-a-choice-of-scenes-with-pictures.md) (Back and the address of the page).
- Extended by [ADR 0129](0129-films-of-the-nebula.md) (2026-12-25): the fade of an export can also come at the end only.
- Extended by [ADR 0130](0130-the-growing-net-in-the-show.md) (2026-12-25): the growing net is a tenth entry.
- Extended by [ADR 0132](0132-light-shuts-the-way.md) (2026-12-26): in Two votes of three a switch turns every 500 steps, not 400.

## Context

- The app showed one scene and stayed there. A stream of it is dull after a few minutes.
- A lost graphics device left an error on the page until a person came.
- A web page cannot send to YouTube by itself: YouTube takes RTMP, HLS and DASH. OBS can open the app as a source.
- The export of a film ended with a hard cut, so a film that repeats jumped.

## Options

1. **A film in a loop.** No code, but the same minute comes again and again.
2. **A crossfade of two running scenes.** Two simulations at the same time need twice the memory. The engine frees the old
   one before it makes the new one, for just that reason.
3. **One scene after another through black, each with a new seed.** The page computes every run new.

## Decision

Option 3.

1. **The program** (`src/ui/show/show.ts`) has nine entries, and a round takes about nine minutes. Two entries that
   follow each other never look alike, and the last one and the first one do not either: the yellow nets that grow from the
   middle (Closed rim, Silk, Paris) stand apart. The code gives an entry a `kind`. All nine are scenes today. Something else,
   such as the Nebula, can come in later.
2. **The scenes were chosen by eye**, from pictures at 2560 × 1440 at several steps:

   | Entry              | Steps per s | Shows steps  | Remark                                              |
   | ------------------ | ----------- | ------------ | --------------------------------------------------- |
   | Closed rim         | 45          | 200 to 2,600 | on 3,072 × 1,728; soon after it meets the edge      |
   | Siege              | 60          | 60 to 2,400  | not its own 960; above 3,000 it gets thin           |
   | Maze               | 60          | 100 to 3,300 | the path is found at about 2,850                    |
   | Three strains      | 60          | 60 to 3,800  | a slow computer stops it before                     |
   | Silk               | 60          | 60 to 3,000  | a strain preset on the ground of Closed rim         |
   | Cyclones           | 90          | 800 to 5,000 | on 1,536 cells, without slime; broken pieces before |
   | Paris              | 120         | 250 to 6,000 | with the real rails                                 |
   | Wide weave         | 60          | 100 to 4,000 |                                                     |
   | Two votes of three | 60          | 60 to 4,600  | turns one switch every 400 steps from 1,300 on      |

   **Closed rim ends before the edge.** The grid has the shape of the picture, so a colony that leaves it at the top comes in
   again at the bottom. In ten runs with ten seeds, the earliest colony reached the edge between step 2,850 and 2,900. At 2,700,
   when the picture is nearly black, the smallest gap was 2 % of the height. The first version ran to 3,600 and showed the cut.

   Left out: **Tokyo rail network** (a small map in an empty picture; Paris fills the dish), **Dunes** and **Dot grid** (rough
   edges and crumbs), **Crown of veins** (small, below a grey bar), **Foraging maze** (a second maze), and the presets
   **Coral** and **Branches** (close to Closed rim). The film of slime turns the holes of Cyclones grey in a long run, so the
   show turns it off there.

3. **A change of scene goes through black**: 2.5 s out, 2.5 s in. The run goes on meanwhile. The next scene comes up only
   when the engine built all its passes, the first steps are done, the picture is whole and its brightness is settled.
   With reduced motion a fade takes 0.5 s. When the engine starts a run again by itself, since the memory is too small, the
   show goes black and shows the new run on the grid that the engine chose. It keeps this grid for the next rounds. After a
   second time in one entry the next one takes its turn.
4. **An entry ends by its steps**, or after 1.5 times its seconds, so that a slow computer does not hang in one scene. After
   8 s in the dark an entry shows whatever step it has, and after 60 s without a picture the next one takes its turn. The time
   of a pause and of a hidden tab does not count.
5. **The slow camera** moves in or out over the whole entry, starts and ends at rest, and goes at most 1 % per second. It
   never passes the zoom at which a film is sharp (0.795 cells per pixel). So it rests in 4K and in scenes with a small
   grid. It rests with reduced motion too.
6. **The switches of the circuit** turn in the order of the Gray code: one at a time, through all eight positions.
7. **Start:** the button on the card Video, the key P, or the address `#show`. N goes on, also while the show rests,
   Space rests, Escape and H end it. All other keys, the pointer and the tools rest. `names=off`, `camera=off` and
   `from=<entry>` are choices in the address, since the source in OBS keeps nothing else.
8. **The address stays `#show`**, and a round makes no entry in the history. Back returns the scene of the user.
9. **No text of the controls shows on the stream**: no notice, hint, help line or error. Three texts belong to the picture: the
   name of the scene, the credit of a map, and in Two votes of three the result and the names of the bars of light.
   `names=off` hides all but the credit. All of them grow with the picture, since most people watch a stream on a phone. The
   name has 3.4 % of the short side. The layers over the picture are laid out on the page of a film, 1,280 pixels wide (ADR
   0123): the credit has 1.1 % of the long side, and the names in a circuit 1.25 %, now in a film too.
10. **After any error of the engine the page loads again** with the next entry, and says “The show goes on in a moment.” It
    waits 3 s, or 150 s after another loss within 10 minutes: Chrome blocks a page that comes back too fast
    ([device loss](https://toji.dev/webgpu-best-practices/device-loss)). It first asks whether its site answers. An entry that
    ran at two losses is left out until the page closes. While the browser gives no graphics device, no entry ran, and none
    gets the blame. A browser that never showed a picture says why. A loss still turns Full power off (ADR 0124). Nobody is
    there to read it, so the page says it when somebody ends the show.
11. **The export has a box Fade in and out of black.** It dims the first and the last 2.5 s in the picture itself. The first and
    the last picture are black, so the film repeats without a hard cut. A film that was stopped early has no fade at its end,
    and the card says so.
12. **No upload from the app.** It would need a project at Google, a token in the page and wider security rules, all to spare
    one drag of a file. The button **Copy text and open YouTube** copies the text and opens YouTube Studio in a new tab.
    Nothing else goes there.

## Consequences

- The scenes and the passes of the engine did not change.
- Two reviews found faults in the first version. Measured after their repair, on an M3 Pro in headless Chromium with WebGPU,
  while other programs used the processor:
  - The show ran for 21 minutes at 2560 × 1440, two full rounds: 60 pictures per second on average, and no picture took longer
    than 50 ms.
  - The black between two scenes lasted 0.5 to 4.9 s, and 8.1 s before Cyclones. Three strains ended by its time near step
    2,240 and Paris near 4,200, since this computer is too slow for all their steps.
  - One change, filmed picture by picture at 30 pictures per second: no step of the mean brightness above 1.5 of 255 levels.
- Measured in the same way before the repair, and not again:
  - The real show ran for 32 minutes at 2560 × 1440: 60 pictures per second in every minute, 27 changes, no error, no text of
    the app on the picture. The JavaScript memory stood at 9.1 to 9.7 MB from minute 9 on.
  - 36 changes in a row made 2,254 buffers and 521 textures. From the second round on, each scene held the same number of
    bytes as in the round before.
  - Nine changes, filmed picture by picture: no picture changed its mean brightness by more than 1.7 of 255 levels.
  - `device.destroy()` led to the next scene, after 3 s, and after 150 s at the second time.
- [A guide for OBS](../live-stream.md) says how to stream. Nobody has tested that chain.
- Not tested: a real loss of the graphics device (only `device.destroy()`), a run of many hours, a Windows PC with an NVIDIA
  card, OBS, and a real stream.
