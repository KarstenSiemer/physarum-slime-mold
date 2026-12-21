# The maps of cities and countries

The owner asked on 2026-12-20 for more maps in the style of the Tokyo scenes: famous capitals in a new group
Cities, then Japan, Germany and the USA, as detailed as makes sense, with data from the web. The UI should also draw
the real rail network over a scene, see-through. ADR 0104 records the decisions. This page tells how the maps are
made and how to make them again.

## The story

1. **One rule for every map.** Each scene is built as the scene Tokyo rail network: food at places, the colony starts
   on a hub, walls on the coast. The sizes are those of Tokyo in cells: a food of 0.0087 units, a wall of 0.0039
   units on 512 cells. So the agents meet food and walls of the same size in cells as in Tokyo, and the settings of
   Tokyo hold. [SPEC.md](SPEC.md) is the contract with every number.
2. **The places are chosen by a rule, not by hand.** Curators collected candidates with a source for the position
   and the population: districts and towns from Wikidata, censuses where Wikidata had no numbers (Seoul, Beijing, the
   USA). Each candidate stands at its main railway station where it has one, as Tero et al. 2010 placed their cities.
   The pipeline takes the largest first, and skips a candidate too close to one taken before, until the map is full.
   A verifier checked each config again against the sources and fixed what was wrong.
3. **A city is a circle, a country is its land.** A city is the circle with a radius of 35 to 55 km around its
   official centre, the point from which its roads are measured where one exists. The rim of the dish is the edge of
   the map. A country is its land of Natural Earth, with its border and its coast as walls. Japan keeps its four main
   islands, joined by three corridors where the railway crosses the sea.
4. **The scale of a country costs detail.** On 512 cells, a cell of Germany is 1.9 km, of Japan 4.3 km and of the
   USA 10 km. The least distance of two foods is 3.4 food radii: in Japan that is 65 km, so Kyoto, Kobe and Yokohama
   shared their food with Osaka and Tokyo, and Japan kept 38 places. Three changes keep the most cities on the map:
   a country's hub is one food and not seven, a food may lie as close to a wall as its own radius and the wall's
   (0.013 units on 512 cells, the closest food of Tokyo lies 0.0141 from its coast), and a corridor is at least
   0.02 units wide on 512 cells.
5. **Every map runs on 1024 cells.** The owner saw the maps on 512 cells and found them mostly too small, with tubes too
   thick. On 1024 cells the food, the walls, the wall clearance and the least distances of a country keep their size in
   cells and so halve in units. The least distance of a city stays 0.04 units (part 6). A cell of Japan is 2.1 km, and
   Japan takes 130 places; Germany and the USA take 150 each. A coastal city moves inland less far: Tokyo Station 12 km,
   Washington 36 km.
6. **The cities spread their places.** With the least distance of a country on 512 cells, 0.03 units, the dense
   inner suburbs of Paris and Moscow took all the places, and the edge of the map stayed empty. Every city has 0.04
   units, on 1024 cells too: it is a distance on the ground.
7. **The real rail network comes from OpenStreetMap.** Pictures of rail maps have licences that forbid a copy, and
   a diagram of lines is not to scale, so it would not lie on the food. The lines of OpenStreetMap lie where the
   tracks lie, under the Open Database License. The pipeline cuts them to the map, simplifies them to half a cell and
   writes them next to the scene. The UI loads a file only when the overlay is on.

## The files

| Path                          | What                                                                        |
| ----------------------------- | --------------------------------------------------------------------------- |
| `SPEC.md`                     | the contract: the frame, the sizes, the rule of the places, the file format |
| `regions/<id>.json`           | the config of one map: centre, hub, candidates with sources, walls, rails   |
| `build.ts`, `geo.ts`          | the pipeline and its pure helpers; `geo.test.ts` tests them                 |
| `src/model/maps/<id>.ts`      | a generated map: its places and walls                                       |
| `src/model/rails/<id>.json`   | a generated rail network, also `tokyo.json` for the three Tokyo scenes      |
| `tests/pictures/maps.spec.ts` | the numbers and the pictures of the scenes on the GPU                       |

## Make the maps again

```bash
node --import ./research/flow/register.mjs research/maps/build.ts tokyo city-london city-paris city-berlin city-madrid city-rome city-moscow city-seoul city-beijing country-germany country-japan country-usa --date 2026-12-20
```

The pipeline caches every download in `research/maps/out/cache/`, which git ignores. Without the cache it downloads
Natural Earth from a fixed commit on GitHub and queries Overpass, one query at a time. It takes a download or a copy in
the cache only with the data that `research/maps/sources.lock.json` pins: a mirror of Overpass or a changed file
cannot change a map by itself. To take new data, delete its pin and its copy in the cache, build with `--update`, and
review the diff (`SPEC.md`, "The downloads"). On 2026-12-20 overpass-api.de refused
connections after the queries of the curators, and two mirrors answered with an error page; the instance of
OpenStreetMap France had the data of that day. The same inputs give the same bytes. The report on stdout names every
place taken and every place skipped with its reason, and every place moved away from a wall.

## Check the scenes

```bash
npm run build && npx playwright test --project=pictures tests/pictures/maps.spec.ts
```

It runs each scene to step 12,000 on the GPU (`STEPS=24000` for longer), prints the food sites that the colony covers,
and writes pictures with and without the rail network to `test-results/pictures/`.
