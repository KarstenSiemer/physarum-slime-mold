# 0141: A pinned camera and lit clouds in the Nebula

- Status: accepted. The owner asked on 2026-12-30 for a camera that one can pin and zoom by the wheel, and for a finer
  and more beautiful star web. An agent decided the rest under the owner's delegation of 2026-11-12.
- Date: 2026-12-30
- Extends [ADR 0120](0120-the-view-nebula.md) (the star web) and
  [ADR 0127](0127-the-growing-net-in-the-view-nebula.md) (the flight of the growing net).

## Context

- In the growing net the camera flies into the net. After that, a hand could change the distance only from 0.3 to 1.8
  times that of the flight, which is 0.14 sides of the box. So nobody could see the colony from outside again.
- In the star web the threads and stars are fine, but the clouds were soft, and the stars gave them no light.

## Options

1. A wider range of the zoom on the flight. The volume repeats without end there: from outside it is only a wall.
2. **A pinned camera** beside the flight. Far away, the round window of the start closes around the colony again.

For the clouds: rays for 2 × 2 or 3 × 3 pixels in place of 4 × 4, more structure in the cloud itself, or both.

## Decision

1. **Pin camera**, a button and the key C, for both kinds. A pinned camera does not move by itself. A hand turns it.
2. **A zoom pins the growing net by itself**: wheel, pinch, plus or minus. The distance then goes from 0.05 to 1.5 sides.
   From 0.2 to 0.62 sides the window closes and the eye turns to the middle of the colony. A second click goes on with
   the flight from where it was. Another nebula keeps the pin and shows its colony from outside.
3. **The 64 brightest stars light the clouds** near them, from their birth on. Near a star the gas glows orange. The light is
   the fourth value of the coarse volume (`shaders/volume.wgsl`), so it takes no memory.
4. **Ridges and furrows** from two more sizes of whirls give the clouds fine contrast (`shaders/gas.wgsl`).
5. **Bright stars have thin rays**, like those of a telescope with a mirror of six-sided parts.
6. **One ray for 4 × 4 pixels stays live. A still and a film take one for 2 × 2.**

All of 3 to 5 is a free choice for the look.

## Consequences

- Time of a picture of 1920 × 1200 with 1.5 million agents, seed 42, versions in turns (`star-turns.mjs`), on an M3 Pro with
  other programs beside it. So only the comparison counts, and it is rough: old 36.3 ms (best 23.0), new 38.0 ms (best 21.7).
  In a run before, rays for 2 × 2 pixels took 33.6 ms against 26.2 ms of the old version.
- Finer rays alone showed almost nothing new. The structure of the cloud was the limit, not the number of rays.
- The clouds do not flicker more: the mean second difference of three pictures in a row is 3.3 steps of a colour, before 3.8.
- An old link gives the same web and the same places of the stars, but the star web looks different from before.
- A film of the star web takes longer, because of its finer rays. How much is not measured.
- The wrong rules RN105 to RN110 each fail at least one test.
- Not tested: a touch screen, the RTX 4080 Super of the owner, Safari and Firefox.
