# 0127: The growing net, a second kind of nebula

- Status: accepted. The owner asked on 2026-12-24 for a nebula with the rules of the scene Closed rim, and wants to make
  videos of it. An agent decided the rest under the owner's delegation of 2026-11-12. The owner has not seen it yet.
- Date: 2026-12-25
- Extends [ADR 0120](0120-the-view-nebula.md) (the view, its address and its numbers),
  [ADR 0110](0110-the-scene-closed-rim.md) (its rules, now in 3D, for this view only),
  [ADR 0124](0124-full-power-the-wide-weave-and-a-test-of-the-computer.md) (Full power also holds here) and
  [ADR 0125](0125-a-choice-of-scenes-with-pictures.md) (the picture of the Nebula in the dialog Scenes).
- Extended by [ADR 0129](0129-films-of-the-nebula.md) (2026-12-25): the export of a film, which decision 8 left open.
- Extended by [ADR 0130](0130-the-growing-net-in-the-show.md) (2026-12-25): the net also plays in the show without end.
- Extended by [ADR 0141](0141-a-pinned-camera-and-lit-clouds-in-the-nebula.md) (2026-12-30): a camera to pin, and a wider zoom.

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

1. **The rules** are those of Closed rim with these changes: an agent looks ahead with six sensors on a cone (34°, a turn has
   32°; the scene has 37° and 35°); on thin trail it looks 4 cells ahead in place of 1 and steps 0.9 cells in place of 0.3; the
   mean has the weights 1 : 4 : 1 along each axis; an agent in a crowded tube now and then flies out; a slow stream bends the
   tubes. `research/nebula-rim/README.md` says why.
2. **The new kind is the default on every device.** Its smallest plan needs less memory than the smallest one of the star web
   (73 MiB against about 100 MiB), and its picture took less time on an M3 Pro (below). So no device is known where the old
   kind is the better start. When a kind fails, its button and that of the other kind stay active: a click starts it with a
   new graphics device.
3. **The address.** `#nebula=growing,42` and `#nebula=stars,7` name kind and seed. `#nebula` opens the kind that showed last on
   this page, at first the growing net with seed 9, and the view then writes kind and seed into the address: so a reload, a
   copied link and Back bring the same nebula. `#nebula=42` is a link from before this decision: it opens the star web of
   seed 42, as it did. Another kind or seed replaces the entry in the history, so Back closes the view.
4. **Sizes.** 128, 160, 224, 256 or 384 cells per side with 0.28, 0.55, 1.5, 2 or 7.5 million agents. A touch device starts with
   the smallest, also with Full power; the person can choose more. Others start with the largest up to 224 cells that fits
   into the memory, and with Full power with the largest that fits. If the volume or its pictures do not fit after all, the
   next smaller size starts. A small volume fills in fewer steps, so it makes fewer steps per second (18 at 128 cells, 22 at
   160, else 30).
5. **When pictures come late** the picture gets smaller and so softer: 0.8, then 0.65 of each side.
   - It does so when two spans of 2 s in a row had fewer than 50 pictures per second and the graphics card needed more than
     25 ms for each. On the way into the net, the heaviest part, the limit is 50 ms: that part is over in some seconds.
   - A line says so and has the button **Sharp again**. After that click, and with Full power, it never gets softer.
   - It gets sharp again by itself, one size after 10 s with pictures under 13 ms. When it gets softer once more after that, it
     stays so until the next nebula. So nothing flips to and fro. The first version never went back, and a short load of
     another program then left a soft picture for good.
   - When softer is not enough, a line offers fewer agents. It goes away when the pictures come in time again.
   - The plan was coarser rays at full size. They showed combs at the edges and saved no more time.
6. **The controls are the same for both kinds**: pause, new nebula, speed (a quarter to double), agents, picture as PNG, hide
   controls, explanation. Four palettes (Nebula, Ember, Moss, Ice) are there for the growing net only. **Save PNG** draws the
   moment anew in the pixels of the window, with at least 1,920 on the longer side and at most 8.3 million, also when the live
   picture is softer. The colony grows beside the open explanation, not behind it. On a phone on its side the controls that
   are used less wait behind the button More.
7. **Reduced motion** shows the grown net, and the camera stands still.
8. **The export and an entry in the show come later.** `RimNebula.advance()` and `picture()` already make a film
   picture by picture, the same for the same seed.

## Consequences

- **Near the eye** (up to 22 cells) a ray reads every 0.32 cells, and every 0.7 cells from 40 on. With 0.7 everywhere a near tube
  showed a knitted grid and teeth at its edge during the flight. It costs about 12 % of a picture (13.1 against 11.8 ms, in
  turns). After a quick turn by hand, new rays count more than the last picture: it is soft for a moment and does not tear.
- **Speed** on an M3 Pro with 1.5 million agents, seed 9, with no other GPU job beside it
  (`research/nebula-rim/gpu/turns.mjs`). The last column counts pictures that took over 20 ms at the pace of the screen:

  | Picture                                   | Median without a limit | Over 20 ms |
  | ----------------------------------------- | ---------------------- | ---------- |
  | 1920 × 1200, from step 700                | 13.4 ms                | 0 of 720   |
  | the same, 0.8 of each side                | 9.8 ms                 | 0 of 720   |
  | the same, 0.65 of each side               | 7.9 ms                 | 0 of 720   |
  | 2048 × 1270 (the largest), from step 700  | 13.7 ms                | 0 of 600   |
  | 2048 × 1270 (the largest), from step 3000 | 14.3 ms                | 0 of 600   |

  A distance of 0.9 cells in place of 0.7 saved 0.9 ms and showed faint combs at edges. Beside another GPU job this Mac is too
  slow for the full size.

- **Same result.** The same seed gives the same agents, camera and film picture on one computer (GPU test).
- **Long runs.** Two seeds ran for 20,000 steps, before the last changes of the light: no sheets, no standstill. The dark room
  gets a little smaller: the median gap falls from 6.4 to about 5.3 cells after step 1,000.
- Around step 210 to 240 the picture is full for a moment.
- The part of the page for the Nebula grew from 25 to 49 kB (gzip). It loads only when the view opens.
- 104 wrong rules (RN1 to RN104 in `research/flow/engine/mutate.ts`) each fail at least one test.
- CI runs 15 more GPU tests, 68 to 76 s with SwiftShader on this Mac, in the part of the tests with "webgpu" in their names. That
  part had more room (12.6 of its 30 minutes, the other one 16.5).
- Not tested: a real phone, Windows, the RTX 4080 Super of the owner, Safari and Firefox.
