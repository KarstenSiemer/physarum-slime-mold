# Presets for single strains: the result

2026-12-24. All runs on WebGPU (M3 Pro). The choice was made by eye on the pictures, not by the number of the judge. The
values are in `src/model/strain-presets.ts`, the decision is in [ADR 0118](../../docs/adr/0118-presets-of-single-strains.md),
the tool is in [NOTES.md](NOTES.md), and `add.ts` makes the runs that add a preset to a scene.

## What was searched

- First: 16 candidates per world alone, variants with a Crowd limit, and pairs: 223 runs.
- Then: each kept preset as a new strain in a scene of the app: 249 runs, 49 minutes. The scenes were Closed rim (its own
  start and Mixed), Dunes, Two-strain weave, Transport network on the extended model, and Rival networks. Also each
  preset as a pick for the only strain of Closed rim and of Transport network, and six of them for strain A of Rival
  networks.
- Last, after two reviews: 12 runs of Closed rim (other relations for Bare branches and Whirls; four presets as the only
  strain from Mixed), and 36 runs in the app itself, to step 4,000.

## What was found

1. **Why a copy looks bad.** Closed rim with half of its agents, alone, is still a good Closed rim. So the lost agents are not the
   reason. Two equal strains that flee each other share the same veins and end as thin grey threads, with half of the
   agents or with all of them.
2. **The relation helps most.** The new strain flees the old one (−1.5), and the old one does not notice it (0). It then
   lives in the holes. This gave a clear picture for all presets in Closed rim at step 3,000 and in Transport network. It
   is **Lodger** in the app, and the choice for a scene without a test. The job lists name a relation by what strain A
   is, so there it is `host`.
3. **The trail level works.** Deposit and Thick trail times 4 gave the same numbers for every form, and a trail 4 times as strong.
   So a new strain can take the level of the scene and keep its look.
4. **The Crowd limit belongs to Silk and Whirls** (`s09b`, `s12b`). Both work alone and in pairs. Without the limit their
   stored Deposit is 0.5 to 1, the lowest steps of the slider, so no level can be set.
5. **The start decides the picture.** From Center spot the new strain fills the middle or a ring outside; from Mixed it
   lies everywhere. Whirls and Silk vanished from Center spot in the runs of the night (no limit, rivals). With the limit
   and the level of the scene they stay. As the only strain, Whirls needs Mixed: from Center spot it is one ball.
6. **One agent per cell needs Mixed.** The runs of these presets all started from Mixed. From Center spot all 11 fail,
   alone and added: the spot holds 47,891 agents where Mixed has 353,894, and most of them block each other. The picture
   is a still disc, a disc with a few threads, or dust. From Mixed all 11 are clear as the only strain. Beside a strain that
   is still set for shared cells (the scene Closed rim with the rule ticked) all 11 are dust, also from Mixed. With Living
   net in that strain, Labyrinth beside it is clear.
7. **Closed rim, Coral, Bare branches and Wild scouts as the only strain** also work from Mixed: a clear net over the whole
   grid, without the colony that grows from a spot.

## The presets

The relation is the best one of the runs. Lodger: the new strain lives in the holes of the others. Host: the reverse.
Rivals: −1 both ways. Neighbours: −0.3 both ways. The candidate is the number in `candidates.ts`.

| Preset             | Candidate | Agents per cell | Closed rim  | Dunes  | Two-strain weave |
| ------------------ | --------- | --------------- | ----------- | ------ | ---------------- |
| Closed rim         | s01       | 0.87            | not offered | Rivals | Rivals           |
| Coral              | s04       | 0.6             | Lodger      | Rivals | –                |
| Bare branches      | s05       | 0.8             | Host        | Rivals | –                |
| Thick star         | s07       | 0.3             | Rivals      | Rivals | –                |
| Silk               | s09b      | 1               | Rivals      | Rivals | –                |
| Soft net           | s10       | 1               | Rivals      | Rivals | Rivals           |
| Cables             | s11b      | 2               | Rivals      | Rivals | Rivals           |
| Whirls             | s12b      | 2               | Neighbours  | Rivals | Rivals           |
| Honeycomb (own −1) | s15       | 0.5             | Lodger      | Lodger | –                |
| Wild scouts        | s16       | 0.3             | Lodger      | Rivals | –                |

| Preset             | Candidate | Agents per cell | Transport network (extended) | Rival networks (growth) |
| ------------------ | --------- | --------------- | ---------------------------- | ----------------------- |
| Living net         | j01       | 0.15            | Lodger                       | Lodger                  |
| Fine net           | j03       | 0.15            | Host                         | Lodger                  |
| Wide net           | j04       | 0.15            | Host                         | not offered             |
| Film with holes    | j06       | 0.3             | Host                         | not offered             |
| Fast scouts        | j07       | 0.06            | Lodger                       | not offered             |
| Labyrinth          | j08       | 0.2             | Lodger                       | Lodger                  |
| Islands            | j09       | 0.15            | Lodger                       | Lodger                  |
| Cogwheels (own −1) | j10       | 0.2             | Neighbours                   | not offered             |
| Sponge (own −1)    | j11       | 0.15            | Lodger                       | not offered             |
| Stripes (own −1)   | j12       | 0.2             | Lodger                       | not offered             |
| Whirls             | j14       | 0.12            | Lodger                       | not offered             |

## What failed

- Closed rim and Large holes (`s03`) beside the scene Closed rim: clear at step 3,000, dull dots at step 4,000 to 6,000.
  Closed rim is not offered there. Large holes is out: as the only strain it looks almost like Closed rim.
- Bare branches as Lodger in Closed rim: a blue lining below the net, as with Coral. As Host it keeps its thick arms, and
  the scene lives in its holes. Whirls as Lodger are blurred balls at the edge; as Neighbours they sit in the holes.
- A preset with the relation of another one: Coral as Rivals, in place of Soft net or of a copy, turns to grey threads.
- Film with holes with growth: good in Rival networks, but in the start scene it had 0 agents at step 2,000 in 2 of 3
  runs as strain A, and 7 and 1 as a fourth strain.
- Islands in the start scene almost goes for a time: 1,085 to 1,484 agents at step 4,000 in four runs, against about
  50,000 of each other strain. Rivals and Neighbours do not help (841 and 393). At step 12,000 it was back as thick pads
  (one run), so it stays in the list.
- Chase with Closed rim and Soft net: grey crumbs at step 4,000.
- Thick star alone: it shrinks to a small star. It is only a partner.
- Scenes with growth: Wide net, Fast scouts, Cogwheels, Sponge and Whirls spread as flat sheets there, and Stripes stays
  faint. Only Living net, Fine net, Labyrinth and Islands are good, so only these are offered.
- Rivals in Closed rim: dust with Closed rim, Large holes, Coral and Honeycomb. Whirls as rivals crumble the net of the
  scene. Wild scouts as rivals are full of dust.
- Neighbours and Host with Sponge, and Host with Stripes: grey.
- Dot lattice (noise) and Dunes (a few lines) failed alone. Lace, Slow pudding, Threads, Soap film, Thick veins, Streams,
  Comet heads and Moss were left out: too near to another preset, or too few lines.
- The formula for the level fails for a scene without a Crowd limit: it gives 1 for Dunes, and 75 to 180 was measured.
  Two-strain weave holds about 5,000. The stored level (50) worked in both scenes.

## What was not tested

- WebGL2 past step 1,500 (three pairs in Closed rim and one in the start scene look the same up to there), screens that are not square, and grids of other sizes than those of the runs.
- Most cases have one seed. The chosen relations in Closed rim (from its own start) and in Rival networks have two, or
  one and a run in the app (Bare branches, Whirls).
- Rivals in Closed rim after step 3,000 with these amounts; Lodger ran to step 6,000.
- The start scene Three strains with a fourth strain: two runs to step 4,500, where the lines are clear up close and the
  four colours look like confetti from afar. One run in the app with Islands, to step 12,000: the nets are thin and
  clear, and Islands lies between them as thick pads. No other preset ran that long.
- Three or four presets together, food and light in shared cells, the scenes Cyclones, Dot grid, Three-strain weave and Siege.
- The start Colonies with these presets: the start of the scene was good enough.
