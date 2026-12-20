# 0104: Maps of cities and countries, and the real rail network over a scene

- Status: accepted. The owner asked for the scenes and the overlay on 2026-12-20; the decisions below are an agent's,
  under the owner's delegation of 2026-11-12.
- Date: 2026-12-20
- Extends [ADR 0024](0024-scenes-from-later-papers.md) (the Tokyo scene) and
  [ADR 0064](0064-the-scenes-run-the-rules-of-the-organism.md) (the groups of scenes).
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

For the scale of a country on 512 cells: a larger grid would keep more cities, but no scene has a grid above 520 cells
on a side, and the settings of Tokyo are measured on 512. The sizes of Tokyo in cells on 512 cells keep the
behaviour of the agents that Tokyo measured.

## Decision

1. Two new groups after Experiments: **Cities** (London, Paris, Berlin, Madrid, Rome, Moscow, Seoul, Beijing) and
   **Countries** (Japan, Germany, the 48 states of the USA on the mainland). They run the rules of the organism with
   the settings of the scene Tokyo rail network.
2. One rule for every map (SPEC.md): the food and the walls of Tokyo in cells, the places chosen by population with
   a least distance, each at its main station where it has one, from candidates that each name the source of their
   position and population. A helper collected the candidates of each map, and a second helper checked them again
   against the sources.
3. A city is the circle around its official centre, 35 to 55 km wide; its hub is seven foods, as Tokyo. Its places
   lie at least 0.04 units apart: with 0.03 the dense inner suburbs of Paris and Moscow took every place.
4. A country is its land of Natural Earth with its coast and its border as walls. Its hub is one food: seven would
   cover 50 to 270 km. Japan has corridors through the sea at the Seikan Tunnel, the Kanmon Tunnel and the
   Seto-Ōhashi Bridge. A food may lie 0.013 units from a wall, its own radius and the wall's: the closest food of
   Tokyo lies 0.0141 from its coast. A coastal city moves inland until its food clears the coast.
5. Option 2 for the rail network. `Preset.rails` names a file of lines; the panel offers **Show the real rail
   network** and its opacity for a scene that has one, the three Tokyo scenes too. It is a view option: no setting
   and no part of a link. The UI loads the file only when the overlay is on, and shows the credit while it draws.
6. The pipeline `research/maps/build.ts` makes the maps and the lines again from the configs and a cache.

## Measurements

`tests/pictures/maps.spec.ts`, seed 1, WebGPU on the owner's Mac, on 2026-12-20. Food sites covered by the colony:

| Scene   | km per cell | Places | Step 1,000 | Step 2,000 | Step 12,000 |
| ------- | ----------- | ------ | ---------- | ---------- | ----------- |
| London  | 0.21        | 60     | 32 of 61   | 61         | 60          |
| Paris   | 0.14        | 60     | 57 of 61   | 61         | 61          |
| Berlin  | 0.17        | 60     | 55 of 61   | 61         | 61          |
| Madrid  | 0.23        | 55     | 43 of 56   | 55         | 56          |
| Rome    | 0.19        | 55     | 40 of 56   | 55         | 56          |
| Moscow  | 0.19        | 60     | 52 of 61   | 61         | 60          |
| Seoul   | 0.17        | 48     | 38 of 49   | 49         | 49          |
| Beijing | 0.19        | 60     | 58 of 61   | 61         | 60          |
| Japan   | 4.3         | 38     | 39 of 39   | 39         | 39          |
| Germany | 1.9         | 90     | 77 of 91   | 91         | 90          |
| USA     | 10          | 98     | 85 of 99   | 99         | 99          |

A site counts the hub's seven foods of a city as one. Every scene grows over its whole map and keeps a network that
joins the places, and the lines of the real network lie on the map (the pictures of the record).

## Consequences

- Japan has 38 places: at 4.3 km per cell two foods lie at least 65 km apart, so Kyoto, Kobe and Yokohama share
  their food with Osaka and Tokyo. A grid of 1024 cells would halve that, at four times the cells: the owner's call.
- Tokyo Station moves 26 km and Washington 73 km inland, so that their food clears the coast.
- The populations come from Wikidata, from the censuses of Korea and China and from the US Census Bureau, of
  several years. The rule only ranks them, so a year matters only near the end of a list.
- The grid fit of ADR 0058 holds 44 scenes and 4,860 cases now, and the new scenes keep their grid in all of them.
- No rule of the model changes, and no scene before this ADR changes its settings or its shapes.
- No rail network is measured against the network of the colony here. That is a later question.
