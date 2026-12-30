# 0129: Films of the Nebula

- Status: accepted. The owner makes videos for YouTube and asked on 2026-12-24 for films of the new nebula. An agent decided
  the rest under the owner's delegation of 2026-11-12. The owner has not seen the card yet.
- Date: 2026-12-25
- Extends [ADR 0123](0123-films-of-the-simulation.md) (the export) and
  [ADR 0127](0127-the-growing-net-in-the-view-nebula.md) (its decision 8 left the export open), and
  [ADR 0126](0126-the-show-without-end.md) (its decision 11: the fade now has three choices).
- Extended by [ADR 0140](0140-long-films-a-time-lapse-and-music.md) (2026-12-30): films of up to 12 hours, a time lapse and music.

**In short.** The Nebula gets the button **Video** (key V). It exports both kinds as an MP4 with 60 pictures per second: the
growing net up to 4K and with up to 7.5 million agents, the star web up to 1440p. The films of the scenes stay as they were.

## Context

- `RimNebula.picture()` already draws a film picture by picture, but no person could start it.
- Trials with seed 9 on an M3 Pro say what a film needs. The graphics card was shared with other work, so only the
  relations count:
  - With one sample a 4K picture shows faint combs where a tube lies behind a veil. With two they are gone.
  - The first pictures cost a tenth of the later ones or less, and those of the way in cost most.
  - A film in a hidden tab had the same bytes and the same speed (7 s, not an hour).
  - The star web is clean in Full HD with four samples. In 4K its near threads look like sand, also with 16.

## Options

1. **A second loop for the nebula.** It copies about 120 lines that took two reviews to get right.
2. **One loop that takes its pictures from a source.** The code of the scenes changes too, so their films must be compared.
3. **Record the screen.** It works today with H, but a large colony is too slow for even pictures.

## Decision

Option 2.

1. **One loop, two sources.** `makeFilm()` keeps the encoder, the file, the fade, the stop and the ends. `engineSource()` drives
   the scenes, `nebulaSource()` both kinds of nebula.
2. **A card of its own in the view Nebula.** The card of the scenes asks about grids, names and tools. The parts that are the
   same are shared.
3. **Sizes** as in ADR 0123, and **2560 × 1440** with 60 Mb/s for every film. The star web ends there. The card offers only
   sizes that the browser can encode. A browser that cannot save a film (Firefox, Safari, a phone) has the button too, and
   the card says why and how to record the screen. At first the button was missing there without a word (changed
   2026-12-25).
4. **Samples** follow from the size: 4 in Full HD, 3 in 1440p, 2 in 4K. The star web takes 4.
5. **From the beginning** (the first choice) grows a colony of its own from the seed and the colors of the page. The nebula of
   the page gives its memory back first and starts again after the film: no browser says how much memory is free, and an
   error after 20 minutes is worse than a new start.
6. **From now** films the nebula of the page, as a hand turned it, with its agents and its speed. It goes on after the film.
7. **The colony** is that of the page or a larger one, and the largest that fits comes first. It fits when it takes at most half
   of what Full power may take: with a hint of 8 GB that is 384 cells per side, also in 4K. This is more than ADR 0124 allows
   without Full power. That limit protects a visitor who follows a link, and a click on Export is no link.
   **A larger colony grows another net from the same seed**, and the card says so, with the choice that gives the same one.
8. **Speed and slow start.** At speed 1 every colony fills its box in the same time. The slow start is on at first: 0.45 of the
   speed until step 100, full speed from step 330 on. The camera is then inside after 19 s in place of 11. A film has 40 s
   at first. The card says when the camera is inside, or that the film ends before: the flight is the best part. The speed of
   the page is the first choice.
9. **The time.** The card draws five pictures and takes the fastest, for every nebula and every size: other work only makes a
   picture slower. A net that has just begun grows for a few seconds first: its first pictures say little about the later
   ones. The clock during the film counts the work of the pictures, not their number. This work was measured along the way
   with 224 and with 384 cells per side. On the way in, a large colony costs 1.5 times as much as a small one.
10. **During the film** the view shows the picture that is made, beside the card and never under it. Turning, keys, Escape, Back
    and a new address wait. After Back the view closes at the end of the film, and the page says that it is saved. A hidden tab
    goes on, but the page can then no longer keep the computer awake: the card says it.
11. **The end.** Stop and a lost graphics card keep the film so far. Too little memory before the first picture leaves no
    file. The card offers the text for YouTube, which says that this is art. Its address opens a smaller colony than that of
    a large film, and the text says that too.
12. **The fade** of every film has three choices: none, into black at the end, or both. A film of the Nebula first takes the end:
    without it the flight ends with a hard cut, and a fade at the start hides the birth of the colony. The films of the
    scenes start with none, as before.

## Consequences

- **The films of the scenes did not change.** Films of Closed rim (Full HD, 5 s) from the build before and from this one are
  the same in all 300 pictures, with and without a fade, from the beginning and from now. Not every pair is the same: this
  scene differs from run to run, also between two films of the build before. For this the levels of the light were fixed: they
  follow the live pictures, so two exports of one build also differ in them.
- **Real films** on an M3 Pro, with other work on the graphics card:

  | Film                              | Agents      | The card said | It took      | File   |
  | --------------------------------- | ----------- | ------------- | ------------ | ------ |
  | Full HD, 40 s, from the beginning | 7.5 million | 11 minutes    | 13.0 minutes | 197 MB |
  | 1440p, 20 s, speed 2, Ember       | 7.5 million | 8 minutes     | 9.1 minutes  | 144 MB |
  | 4K, 10 s, speed 2                 | 7.5 million | 5 minutes     | 5.5 minutes  | 132 MB |
  | Full HD, 8 s                      | 7.5 million | 2 minutes     | 1.3 minutes  | 27 MB  |
  | Star web, 1440p, 6 s, from now    | 1.5 million | 20 seconds    | 21 seconds   | 38 MB  |

  During these films the time that was left only fell. With the first table of the work it grew from 5 to 11 minutes.
  No picture without a fade changed more than 1.11 times as much as its neighbours did: no jump.

- The part of the page for the Nebula grew from 49 to 53.4 kB (gzip). It still loads only when the view opens.
- 34 wrong rules (FN1 to FN34 in `research/flow/engine/mutate.ts`) each fail at least one test.
- CI runs one more GPU test. Its name has no backend, since the part of the other tests on WebGPU is full.
- The time that the card says is a guess for a free computer. Other work makes a film longer.
- An upright film from now shows less at the sides than the page did.
- Not tested: the encoder of Windows, the RTX 4080 Super of the owner, a film of an hour, a real upload.
