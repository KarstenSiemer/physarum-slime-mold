# 0149: Germany and the USA run on Slime mold, and Japan stays

- Status: accepted. The owner asked on 2026-12-30 for the joined model as the default wherever it works. Which country
  moves is a choice of an agent under the owner's delegation of 2026-11-12.
- Date: 2027-01-01
- Extends [ADR 0147](0147-slime-mold-in-most-scenes.md) (the scenes that run on Slime mold) and
  [ADR 0104](0104-maps-of-cities-and-countries-and-the-real-rail-network.md) (the maps).
- Extended by [ADR 0152](0152-the-wall-reads-a-settled-flux.md) (2027-01-02): the flow knows all 151 foods of both countries, before 64.

## Context

ADR 0147 left the three countries on Extended, because nobody had measured them: a country has up to 151 foods, and 64
of them at most give or take flow (`FLOW_SITES`). `TODO.md` named the run that decides: 46,800 steps on the grid of
today, with 95 % of the places on one net.

## Results

Runs of the engine on WebGPU, 1,024 × 1,024 cells, 46,800 steps (26 hours). "Length" is that of the net over the
shortest tree between its foods. "Cover" is the share of the land under tubes.

| Scene   | Seed | On one net | Length | Loops | Cover |
| ------- | ---- | ---------- | ------ | ----- | ----- |
| Germany | 111  | 150 of 151 | 2.13   | 84    | 0.40  |
| Germany | 112  | 149 of 151 | 2.26   | 91    | 0.41  |
| Germany | 113  | 150 of 151 | 2.15   | 86    | 0.41  |
| USA     | 111  | 151 of 151 | 1.80   | 59    | 0.43  |
| USA     | 112  | 151 of 151 | 2.08   | 77    | 0.47  |
| USA     | 113  | 151 of 151 | 1.94   | 71    | 0.45  |
| Japan   | 111  | 130 of 131 | 1.28   | 18    | 0.80  |

- **The limit of 64 does no visible harm here.** At most 2 places of Germany have no tube at the end.
- **Japan melts into a sheet.** A tube is about 15 cells wide, and the land is often less than 60. So the tubes cover
  80 % of it, and Hokkaido is one thick body. The short length comes from that and is no good sign.

## Decision

1. Germany and the USA run on Slime mold with the values of Living dish, as the cities do. So 25 of the 53 scenes start
   on it. Their settings of before stay as a version.
2. Japan stays on Extended. A larger grid can help, and `TODO.md` names the run.

## Consequences

- No country has an experiment with a real slime mold. So these scenes show what the model does, and no number here says
  that the organism does the same.
- The nets are longer than they should be, as in the cities (`TODO.md`).
- The wrong rule VM31 of `research/flow/engine/mutate.ts` moves Japan too, and `presets.test.ts` finds it.
