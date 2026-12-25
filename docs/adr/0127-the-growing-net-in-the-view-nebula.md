# 0127: The growing net, a second kind of nebula

- Status: accepted. The owner asked on 2026-12-24 for a nebula with the rules of the scene Closed rim, and wants to make
  videos of it. An agent decided the rest under the owner's delegation of 2026-11-12. The owner has not seen it yet.
- Date: 2026-12-25
- Extends [ADR 0120](0120-the-view-nebula.md) (the view, its address and its numbers),
  [ADR 0110](0110-the-scene-closed-rim.md) (its rules, now in 3D, for this view only),
  [ADR 0124](0124-full-power-the-wide-weave-and-a-test-of-the-computer.md) (Full power also holds here) and
  [ADR 0125](0125-a-choice-of-scenes-with-pictures.md) (the picture of the Nebula in the dialog Scenes).

**In short.** The view Nebula has two kinds. **Growing net** is new and opens by default: up to 7.5 million agents build
a net of tubes themselves, and the camera flies through it. **Star web** is the nebula of ADR 0120. Both are art.

## Context

- In the first kind the program lays the lines and the agents follow them. In Closed rim no one lays a line.
- The rules of Closed rim do not work in 3D as they are. Threads break up into drops, the mean over 3 × 3 × 3 cells prefers
  the axes of the grid, tubes merge into sheets, and in a long run they pull themselves straight.

## Options

1. **Only the new kind.** Simple, but links to webs of ADR 0120 would break, and the owner did not ask to remove it.
2. **Two kinds, the old one first.** Nobody finds the new one.
3. **Two kinds, the new one first.**

## Decision

Option 3.

1. **The rules** are those of Closed rim with these changes: an agent looks farther ahead (4 cells on thin trail, 30 more on
   thick trail) with six sensors on a cone; the mean has the weights 1 : 4 : 1 along each axis; an agent in a crowded tube now
   and then flies out; a slow stream bends the tubes. `research/nebula-rim/README.md` says why each is needed.
2. **The new kind is the default on every device.** Its smallest plan needs less memory than the smallest one of the star web
   (73 MiB against about 100 MiB), and its picture took less time on an M3 Pro (below). So no device is known where the old
   kind is the better start.
3. **The address.** `#nebula=growing,42` and `#nebula=stars,7` name kind and seed. `#nebula` opens the kind that was used last
   on this page, at first the growing net with seed 9. `#nebula=42` is a link from before this decision: it opens the star web
   of seed 42, as it did. Another kind or seed replaces the entry in the history, so Back closes the view.
4. **Sizes.** 128, 160, 224, 256 or 384 cells per side with 0.28, 0.55, 1.5, 2 or 7.5 million agents. A touch device starts with
   the smallest, others with the largest up to 224 cells that fits into the memory. With Full power the largest that fits
   starts. A small volume fills in fewer steps, so it makes fewer steps per second (18 at 128 cells, 22 at 160, else 30).
5. **When pictures come late** the picture gets smaller and so softer: 0.8, then 0.65 of each side. It does so when two spans of
   2 s in a row had fewer than 50 pictures per second and the graphics card needed more than 25 ms for each. It never goes
   back by itself, so nothing flips. With Full power it never does so. When that is not enough, a line offers fewer agents.
   The plan was coarser rays at full size. They showed combs at the edges and saved no more time.
6. **The controls are the same for both kinds**: pause, new nebula, speed (a quarter to double), agents, picture as PNG, hide
   controls, explanation. Four palettes (Nebula, Ember, Moss, Ice) are there for the growing net only.
7. **Reduced motion** shows the grown net, and the camera stands still.
8. **The export and an entry in the show come later.** `RimNebula.advance()` and `picture()` already make a film
   picture by picture, the same for the same seed.

## Consequences

- **Speed** on an M3 Pro at 1920 × 1200 with 1.5 million agents, seed 9, from step 700 on, with nothing else on the graphics
  card (`research/nebula-rim/gpu/turns.mjs`). The third column counts pictures that took over 20 ms at the pace of the screen:

  | Picture                          | Median without a limit | Over 20 ms |
  | -------------------------------- | ---------------------- | ---------- |
  | full size, a read each 0.7 cells | 12.7 ms                | 0 of 720   |
  | full size, a read each 0.9 cells | 11.8 ms                | 0 of 720   |
  | 0.8 of each side                 | 9.3 ms                 | 0 of 720   |
  | 0.65 of each side                | 7.6 ms                 | 0 of 720   |

  So the distance between two reads along a ray stays 0.7 cells: at 0.9 faint combs show at edges. The
  largest usual picture, 2,048 × 1,270 from step 3,000 on, was only measured with 0.9 while the graphics card was free:
  12.7 ms, 0 of 600 pictures over 20 ms. Beside another GPU job this Mac is too slow, and the picture gets softer.

- **Same result.** The same seed gives the same agents, camera and film picture on one computer (GPU test).
- **Long runs.** Two seeds ran for 20,000 steps, before the last changes of the light: no sheets, no standstill. The dark room
  gets a little smaller: the median gap falls from 6.4 to about 5.3 cells after step 1,000.
- Around step 210 to 240 the picture is full for a moment.
- The part of the page for the Nebula grew from 25 to 46 kB (gzip). It loads only when the view opens.
- 75 wrong rules (RN1 to RN75 in `research/flow/engine/mutate.ts`) each fail at least one test.
- CI runs 14 more GPU tests, 65 s with SwiftShader on this Mac, in the part of the tests with "webgpu" in their names. That
  part had more room (12.6 of its 30 minutes, the other one 16.5).
- Not tested: a real phone, Windows, the RTX 4080 Super of the owner, Safari and Firefox.
