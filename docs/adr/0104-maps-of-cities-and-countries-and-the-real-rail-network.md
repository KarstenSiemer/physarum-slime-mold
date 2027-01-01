# 0104: Maps of cities and countries, and the real rail network over a scene

- Status: accepted. The owner asked for the scenes and the overlay on 2026-12-20; the decisions below are an agent's,
  under the owner's delegation of 2026-11-12, except decision 7: the owner chose 1024 cells on 2026-12-20, after the
  first build on 512. On 2026-12-21 the owner asked to keep the cache without trusting its downloads blindly:
  decision 10.
- Date: 2026-12-20
- Extends [ADR 0024](0024-scenes-from-later-papers.md) (the Tokyo scene) and
  [ADR 0064](0064-the-scenes-run-the-rules-of-the-organism.md) (the groups of scenes).
- Extended by [ADR 0123](0123-films-of-the-simulation.md) (2026-12-24): the rails in a saved picture and in a film; the
  credit shows with every map from OpenStreetMap, also without the rails.
- Extended by [ADR 0125](0125-a-choice-of-scenes-with-pictures.md) (2026-12-25): a picture of Paris in the app.
- Extended by [ADR 0147](0147-slime-mold-in-most-scenes.md) (2027-01-01): the eight cities run on Slime mold, the
  three countries stay.
- Extended by [ADR 0149](0149-germany-and-the-usa-on-slime-mold.md) (2027-01-01): Germany and the USA run on Slime mold.
- In short: [`research/maps/README.md`](../../research/maps/README.md) tells the story, and
  [`research/maps/SPEC.md`](../../research/maps/SPEC.md) holds every number.

## Context

The owner asked for more maps in the style of the Tokyo scenes: famous capitals in a new group Cities, then Japan,
Germany and the USA, as detailed as makes sense, with the data from the web. The UI should also show real rail maps,
see-through, over a scene.

The scene Tokyo rail network (ADR 0024, ADR 0029) has food at 36 cities, Tokyo as seven foods, the coast as walls,
512 × 512 cells and its measured settings (flow strength 2.8, ADR 0054). Tero et al. 2010 compared the network of the
organism with the railway.

## Options

1. Real rail maps as pictures. Most published rail maps forbid a copy, and a diagram of lines is not to scale: it
   would not lie on the food.
2. The tracks of OpenStreetMap as lines. They lie where the tracks lie, and the Open Database License allows them
   with a credit.

For the grid: 512 cells as Tokyo, or 1024. On 512 cells a map is small beside its tubes, and a country loses cities:
Japan kept 38 places. On 1024 cells the food and the walls keep their size in cells, so the agents meet the sizes
that Tokyo measured, on a map with four times the cells. That costs about four times the memory and the time of a
step.

## Decision

1. Two new groups after Experiments: **Cities** (London, Paris, Berlin, Madrid, Rome, Moscow, Seoul, Beijing) and
   **Countries** (Japan, Germany, the 48 states of the USA on the mainland). They run the rules of the organism with
   the settings of the scene Tokyo rail network.
2. One rule for every map (SPEC.md): the food and the walls of Tokyo in cells, the places chosen by population with
   a least distance, each at its main station where it has one, from candidates that each name the source of their
   position and population. A helper collected the candidates of each map, and a second helper checked them again
   against the sources.
3. A city is the circle around its official centre, with a radius of 35 to 55 km; its hub is seven foods, as Tokyo. Its
   places lie at least 0.04 units apart: with 0.03 the dense inner suburbs of Paris and Moscow took every place.
4. A country is its land of Natural Earth with its coast and its border as walls. Its hub is one food: seven would
   cover 25 to 136 km on 1024 cells. Japan has corridors through the sea at the Seikan Tunnel, the Kanmon Tunnel and the
   Seto-Ōhashi Bridge. A food may lie 0.013 units from a wall on 512 cells, its own radius and the wall's: the closest
   food of Tokyo lies 0.0141 from its coast. A coastal city moves inland until its food clears the coast.
5. Option 2 for the rail network. `Preset.rails` names a file of lines; the panel offers **Show the real rail
   network** and its opacity for a scene that has one, the three Tokyo scenes too. It is a view option: no setting
   and no part of a link. The UI loads the file only when the overlay is on, and shows the credit while it draws.
6. The pipeline `research/maps/build.ts` makes the maps and the lines again from the configs and the downloads that
   `research/maps/sources.lock.json` pins (decision 10).
7. Every city and country runs on 1024 × 1024 cells (the owner, 2026-12-20): on 512 cells a map was mostly too small,
   and its tubes too thick. The sizes of SPEC.md halve in units and keep their cells. A country takes up to 150
   places. A city keeps its least distance of 0.04 units, a distance on the ground. The three Tokyo scenes stay on
   512 cells: they follow Tero et al. 2010, and scenes of a paper keep their settings (owner, 2026-11-19).
8. A list of candidates is complete above its floor of population. The curators of the first build had cut some
   lists by distances of 512 cells (Japan kept 220 of 717 municipalities, Paris left out its inner arrondissements).
   On 1024 cells those cuts no longer held, so helpers filled the lists again and a second helper checked them
   against the sources. Rome and Madrid take 60 places, as the other cities.
9. A station a little beyond the simplified coast, border or shore first goes to the nearest cell that the colony
   reaches (SPEC.md, rule 4). Before, the move away from the wall pushed it further out, and New York, San Diego,
   El Paso, Konstanz and Friedrichshafen fell off their maps. A rail query keeps only its own ways: the pipeline had
   added every member way of the Amtrak routes, the lines in Canada too.

10. The pipeline trusts a download only after a check of its shape and of its pin (the owner, 2026-12-21; the design
    is an agent's). CodeQL had marked the cache: it writes data from the network to a file (`js/http-to-file-access`).
    The write itself was not the danger. The danger was what the pipeline trusted: Natural Earth from the branch
    `master`, answers of third-party mirrors of Overpass, and a copy in the cache that nothing checked. Their data
    goes into `src/model/`, and the app serves it. Now `research/maps/sources.lock.json` pins a SHA-256 of every
    download: all bytes of Natural Earth, which comes from a fixed commit, and the elements of an Overpass answer,
    whose other bytes change with the server and the minute. `research/maps/sources.ts` checks the shape before the
    data counts. A pin never changes by itself: new data needs a deleted pin, `--update`, and a review of the diff.
    Two reviews of the design found that `--update` first changed pins, and that a pin of all bytes of an Overpass
    answer could never match a new download; both are fixed. The rule of CodeQL still marks the write, because it
    does not see a check of a pin. The alert is of medium severity and does not block a merge; it stays open for the
    owner.

## Measurements

`tests/pictures/maps.spec.ts` with `STEPS=24000`, seed 1, WebGPU on the owner's Mac, on 2026-12-21, 1024 × 1024
cells. Food sites covered by the colony; the column "All" is the first reading at which the colony covers every site:

| Scene   | km per cell | Places | Step 1,000 | All   | Step 6,000 | Step 24,000 |
| ------- | ----------- | ------ | ---------- | ----- | ---------- | ----------- |
| London  | 0.10        | 60     | 15 of 61   | 4,500 | 61         | 61          |
| Paris   | 0.07        | 60     | 12 of 61   | 3,000 | 61         | 60          |
| Berlin  | 0.08        | 60     | 22 of 61   | 4,500 | 61         | 61          |
| Madrid  | 0.11        | 60     | 10 of 61   | 4,500 | 61         | 61          |
| Rome    | 0.09        | 60     | 14 of 61   | 7,500 | 60         | 61          |
| Moscow  | 0.09        | 60     | 26 of 61   | 3,000 | 61         | 61          |
| Seoul   | 0.08        | 48     | 14 of 49   | 4,500 | 49         | 49          |
| Beijing | 0.09        | 60     | 21 of 61   | 2,500 | 61         | 61          |
| Japan   | 2.1         | 130    | 120 of 131 | 2,500 | 131        | 131         |
| Germany | 0.95        | 150    | 14 of 151  | 4,500 | 151        | 143         |
| USA     | 5.1         | 150    | 89 of 151  | 4,500 | 151        | 147         |

A site counts the hub's seven foods of a city as one. The readings lie at steps 500, 1,000, 1,500, 2,000, 2,500,
3,000, 4,500, 6,000, 7,500 and later. Every scene grows over its whole map and keeps a network that joins most places.
Later the tubes without flow starve, and a few sites at the end of a branch lose the colony by step 24,000: 1 of 61
in Paris, 8 of 151 in Germany and 4 of 151 in the USA. The lines of the real network lie on the map (the pictures of
the record).

The first build ran on 512 × 512 cells and 12,000 steps, with 38 places in Japan, 90 in Germany and 98 in the USA.
Every scene covered all of its sites by step 7,500.

## Consequences

- Japan has 130 places, Germany and the USA 150 each. At 2.1 km per cell two foods of Japan lie at least 33 km
  apart. Kyoto lies 0.0149 units from Osaka, just below that distance, and so shares the food of Osaka.
- Tokyo Station moves 12 km and Washington 36 km inland, so that their food clears the coast.
- A map scene needs 283 bytes per cell on WebGPU and 304 on WebGL2 without float blending (the sum of
  `Engine.fit()` in `src/engine/engine.ts`): 291 to 317 MiB on 1024 cells (`estimateBytes()` in
  `src/engine/sizing.ts`). That fits the budget of 512 MiB of a browser without a memory hint. A device that reports
  2 GB gets 256 MiB: it runs the map on a smaller grid and says so, and the food is then smaller in cells.
- The populations come from Wikidata, from the censuses of Korea and China and from the US Census Bureau, of
  several years. The rule only ranks them, so a year matters only near the end of a list.
- The grid fit of ADR 0058 holds 44 scenes and 4,860 cases now, and the new scenes keep their grid in all of them.
- No rule of the model changes, and no scene before this ADR changes its settings or its shapes.
- No rail network is measured against the network of the colony here. That is a later question.
