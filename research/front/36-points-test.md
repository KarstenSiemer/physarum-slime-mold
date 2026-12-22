# Does the algorithm of 36 Points give the closed rim?

The test of 2026-12-22. The owner asked for it: before we build more rules of our own, run the algorithm that our rules
come from, and look whether it already gives the look of the video.

**In one sentence:** no. No parameter set of 36 Points kept a closed rim while its colony grew from a disc, and the
scene Closed rim of this app keeps one much longer.

## Where the video comes from

The owner found the video on Reddit: <https://www.reddit.com/r/generative/comments/z6rzhc/physarum/>, posted in
November 2022 by the user zeki_1804, whose account is deleted now. The author wrote that the program uses openFrameworks
and compute shaders, that it is based on "his" swarm algorithm with a few things made simpler and faster, and that the
code is part of a final exam and comes out later. The code never came out. We could not read the thread ourselves: the
web tool of the agents does not fetch Reddit.

Who "his" is stays open. The two programs of Etienne Jacob (Bleuje) are younger than the video: interactive-physarum
starts on 2024-04-05 and physarum-36p on 2025-05-29 (their first commits on GitHub). "36 Points" by Sage Jenson
(2019 to 2022) and Jenson's first physarum program are older. Jenson wrote that first program with openFrameworks too. So 36 Points is the
most likely base, but nobody can prove it.

## What we ran

The web version of Bleuje (<https://bleuje.com/web-interactive-physarum/>), which runs the parameter sets of 36 Points.
It is licensed CC BY-NC-SA 3.0, as 36 Points is. So we only ran the page in a browser on this machine and looked at the
result. No code, no number and no picture of it is in this repository.

- A browser under Playwright, at the quality "medium": a grid of 1,920 × 1,088 pixels and 5,767,168 particles.
- All 22 parameter sets from the page's own start (particles everywhere), 600 steps each.
- Four of them from a disc in the middle that held all particles, to step 2,000: once as the page runs (it moves 0.1 % of
  the particles to a random place in each step) and once without that.
- One run of each kind. An agent checked the pictures and the claims a second time.

On this Mac the page shows only black in Chromium (ANGLE on Metal): one channel of its particle data reads 0, so every
particle leaves its trail at one corner. For the test, a change in the memory of the browser read the position from
another channel.

## What it gave

- **The parameter sets give many looks:** nets, dots, stripes, noise. Some come near parts of the video. One set gives
  thick tubes with round holes, and from a disc it grows thick fingers that end in wide filled fans with a thin, lobed
  edge. Another set has single bright points in its holes, but only in the open field: in its colony the holes are
  empty.
- **No colony keeps a closed rim.** We compare at the same size, because the step length differs between the two models:
  the radius of the colony over the radius of its start. The best closed edges of 36 Points last to about 1.3 and 1.8
  times the start radius, for about 100 to 200 steps. Then fingers and arms break out. The rim of Closed rim in this app
  stands from about 2 to about 5 times the start radius (ADR 0110 and ADR 0111).
- **The video is something else again.** Its author wrote that the algorithm was changed. So the look of the video
  needs a rule that 36 Points does not have, or other values.

## What this means for us

The rules of ADR 0109 already take the ideas of 36 Points that help: settings that grow with the trail, a read ahead
and the root of a crowd. To copy 36 Points would not give the rim. The search for a rim that stays goes on with our own
rules (TODO.md, The closed rim of the owner's video).

The comparison has limits: one run of each kind, a different picture (the page shows the count of particles, the app
draws the trail), a wide field that the colony crosses early, and a disc that holds many more particles per cell than
the start of our scene.
