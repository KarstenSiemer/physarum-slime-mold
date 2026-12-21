# The maps of cities and countries: the contract

This file is the contract between the parts of the work on the new map scenes (branch
`maps-of-cities-and-countries`, 2026-12-20). The story of the decision goes to `research/maps/README.md` and to a new
ADR at the end. Every part keeps to the numbers here. A part that needs another number asks the coordinator.

## What we build

1. A group of scenes **Cities**: famous capitals and their urban rail. Ids `city-<name>`: `city-london`,
   `city-paris`, `city-berlin`, `city-madrid`, `city-rome`, `city-moscow`, `city-seoul`, `city-beijing`.
2. A group of scenes **Countries**: `country-japan`, `country-germany`, `country-usa` (the 48 states of the mainland).
3. For each of these scenes, and for the three Tokyo scenes (`tokyo`, `tokyo-light`, `tokyo-rivals`), the real rail
   network from OpenStreetMap as lines. The UI can draw them over the simulation, see-through.

Each scene is built as the scene Tokyo rail network (`src/model/tokyo.ts`): food at the places, the colony starts on
the hub, walls on the coast and on the border. The scenes run the settings of the scene Tokyo rail network
(`tokyo()` in `src/model/presets.ts`): the extended model, a dish, growth, flow strength 2.8. They run on a grid of
1024 × 1024 cells, Tokyo on 512 × 512: on 512 cells a map is small and its tubes are thick (owner, 2026-12-20).

## The frame

- The dish frame of a scene (`EnvShape` in `src/model/presets.ts`): the origin at the centre of the grid, x to the
  east, y to the south, the unit is the short side of the grid. The dish has a radius of **0.4725** units
  (`DISH_FILL` 0.945 in `src/engine/brush.ts`). Each config gives its frame; the pipeline writes every number in the
  dish frame.
- Projection: **azimuthal equidistant** around the centre of the config (`center`, lon and lat in degrees), on a sphere
  of radius 6,371.0088 km. North is up at the centre.
- Scale: `kmPerUnit`, so that km on the ground / `kmPerUnit` = units of the dish frame.
  - A city: the map is the circle of radius `radiusKm` around the centre. `kmPerUnit = radiusKm / 0.4725`: the edge of
    the dish is the edge of the map. No walls on the edge.
  - A country: `kmPerUnit` is set so that the land that the scene keeps lies within **0.455** units of the centre
    (the walls on the border need room inside the dish). The pipeline computes it from the land.
- `grid`: the cells of the grid on a side, 1024 unless the config gives 512. One cell is 1/`grid` units: 0.00098
  units on 1024 cells.

## The sizes (all in dish units)

The values of the table hold on 512 cells. On 1024 cells each value is half as many units: the food, the walls and
the distances keep their size in cells, as in Tokyo. The value of `spacing` that a config gives is in units on
every grid; only its least value halves.

| What                               | Value  | Why                                                                     |
| ---------------------------------- | ------ | ----------------------------------------------------------------------- |
| food radius                        | 0.0087 | the food of Tokyo: `TOKYO_FOOD_RADIUS` 0.009 × `TOKYO_SCALE` 0.965      |
| wall radius                        | 0.0039 | the coast of Tokyo: `TOKYO_WALL_RADIUS` 0.004 × 0.965                   |
| the six extra dabs of the hub      | 0.0174 | Tokyo is seven foods: `TOKYO_DABS` 0.018 × 0.965, one at the centre     |
| least distance of two places       | 0.03   | 3.4 food radii: two foods never touch; Maebashi–Takasaki in Tokyo 0.029 |
| least distance, by config          | ≥ 0.03 | `spacing`: a larger value spreads the places of a dense city outwards   |
| least distance of a place from hub | 0.05   | the dabs of a hub of seven reach 0.026; a hub of one: the spacing       |
| least distance of a place to wall  | 0.013  | food radius + wall radius; the closest food of Tokyo lies 0.0141        |
| simplification of a line           | 0.001  | Douglas–Peucker, half a cell                                            |

## The places (food)

- The **hub** is the first food. A city's hub has seven dabs, as Tokyo. A country's hub has one: at a country's scale
  seven dabs cover 25 to 136 km on 1024 cells and leave no room for the cities near the capital. The colony starts on the
  hub (start layout `food`).
- A city: the official centre of the city, the point from which the city measures its roads where one exists
  (London: Charing Cross; Paris: Point zéro, Notre-Dame; Madrid: Kilómetro cero, Puerta del Sol; Rome: Piazza
  Venezia; Moscow: Kilometre zero, Manezhnaya; Seoul: Seoul City Hall; Beijing: Tiananmen). Berlin has no zero
  point in use: the curator chooses the centre (the Rotes Rathaus or Berlin Hauptbahnhof) and writes the reason.
- A country: the capital (Tokyo station, Berlin Hauptbahnhof, Union Station Washington).
- The other places are chosen by a **rule**, so that the choice can be checked and run again:
  1. The curator collects **candidates**: populated places with a population and a source for both position and
     population. A city: towns and the centres of the districts (boroughs, arrondissements, gu, municipi, okrugs,
     Bezirke) and the towns around the city inside the circle. A country: cities and towns.
  2. A candidate's position is its main railway station, where it has one (as Tero et al. 2010 placed the cities
     at their stations); else the OSM `place` node. The candidate says which.
  3. The pipeline sorts the candidates by population (largest first; ties by name). It skips a candidate beyond 0.44
     units from the centre. It takes one if it lies at least `spacing` (0.03 or more on 512 cells) from every place
     taken before and the distance of the table from the hub, until `maxPlaces` (the hub not counted).
  4. A place on a cell that no walk from the hub reaches (a station a little beyond the simplified coast, border or
     shore) first goes to the nearest cell that the walk reaches, at most twice the wall clearance away. A place
     closer than the wall clearance (0.013 on 512 cells) to a wall then moves along the shortest way to that
     distance. The pipeline reports every move. A place that still lies on no reached cell is skipped.
- Counts: a city **35 to 60** places, a country **35 to 150** places. The curator sets `maxPlaces` and the circle so
  that the count lies there and the places cover the whole map.

## The walls

- A **country**: the land of Natural Earth 10m `ne_10m_admin_0_countries` (public domain), the polygon(s) of the
  country (field `ADM0_A3`: `JPN`, `DEU`, `USA`). Every ring of the land that the scene keeps is a wall.
  - `keep`: which polygons stay, as a list of `[lon, lat]` points that lie inside them. The rest go (small islands,
    Alaska, Hawaii, Okinawa).
  - `lakes`: names of lakes in Natural Earth 10m `ne_10m_lakes` whose rings are walls too (Great Lakes inside the
    USA, Lake Biwa, Lake Constance as far as it is inside the land, and so on).
  - `corridors`: the fixed links of rail over the sea between kept polygons (Seikan Tunnel, Kanmon Tunnel,
    Seto-Ōhashi Bridge; Rügendamm for Rügen if Rügen stays): `{ name, from: [lon, lat], to: [lon, lat], widthKm }`.
    Both ends lie on land, well inland. The pipeline removes the walls inside the rectangle of the corridor and adds
    the parts of the rectangle that lie outside the land as walls. Width: at least 0.02 units on 512 cells (about 6 free
    cells between the walls).
- A **city**: the sea coast inside the circle, from OpenStreetMap `natural=coastline` (Open Database License 1.0), as
  in the Tokyo scene. Rivers are no walls: the rail crosses them on bridges. Optional: `lakes` as a list of large
  lakes (> 10 km²) whose shore is a wall, written `"way/<id>"` or `"relation/<id>"`. A country's `lakes` are the
  exact `name` fields of Natural Earth (`"Biwa Ko"`, `"Lake Superior"`), cut to the kept land. Optional `corridors` as for a country (a bridge to an island).
- A wall line is simplified by Douglas–Peucker at half a cell, and a part of a line outside the dish goes.

## The real rail (the overlay)

- Source: OpenStreetMap through the Overpass API, `out geom`. Licence: Open Database License 1.0, attribution
  "© OpenStreetMap contributors".
- The config holds the Overpass query (without the `[out:json]` header and without `out geom`), so it can run again.
  The pipeline keeps only the ways of the query: a query that wants the member ways of relations selects them
  itself, with its own area and tags.
  Filters, as a start (the curator checks the result and writes the reason for a change):
  - A city: `way["railway"~"^(rail|subway|light_rail|monorail)$"][!"service"]` in the circle's bounding box; no
    `usage` of `industrial|military|test|tourism`.
  - Tokyo scenes: `way["railway"="rail"][!"service"]` in the map of `src/model/tokyo.ts` (no subways: the paper's
    Fig. 1 compares with the railway).
  - Germany: `way["railway"="rail"]["usage"="main"][!"service"]` and `way["railway"="rail"]["highspeed"="yes"]`.
  - Japan: `way["railway"="rail"][!"service"]` with `usage` not `industrial|military|tourism`, or a narrower filter if
    the curator finds it clearer (Shinkansen plus JR lines).
  - USA: the ways of the route relations of Amtrak (`relation["route"="train"]["operator"~"Amtrak"]`).
- Overpass: one query at a time, a `[timeout:600]`, the User-Agent `physarum-research-script`. The pipeline asks
  `https://overpass.openstreetmap.fr/api/interpreter` first, then `https://overpass-api.de/api/interpreter` and
  `https://overpass.private.coffee/api/interpreter`. On 429, 502, 503, 504, an answer without ways or no answer it
  waits 60 s and asks the next one, for 10 rounds. An answer with an error remark stops the build.
- The pipeline projects the lines, keeps the parts inside the dish, simplifies them at half a cell and writes them
  rounded to 4 decimals.

## The downloads

A download is data from a server that the repository does not control: a mirror of Overpass, or a file of Natural
Earth on GitHub. The pipeline writes it into `src/model/`, and the app serves it. So the pipeline trusts a download
only after two checks (`research/maps/sources.ts`):

1. Its shape. Natural Earth must be a GeoJSON FeatureCollection of polygons; Overpass must be an answer whose ways
   have integer ids and nodes, text tags and points of lon, lat in their range. An answer with an error remark fails.
2. Its pin. `research/maps/sources.lock.json` holds a SHA-256 and the day of every download, by its name in the
   cache; git keeps it. For Natural Earth the SHA-256 is of all bytes: the file comes from a fixed commit of
   `nvkelso/natural-earth-vector`, not from a branch, and the pipeline refuses a redirect. For Overpass it is of the
   elements only, and the pin also names the time of the data of OpenStreetMap (`osmBase`). An answer names its
   server and the minute of its data too, so two downloads of the same ways differ in those bytes; their elements
   do not.

A download or a copy in the cache with other data stops the build. A pin never changes by itself, with `--update`
neither: `--update` only pins a download that has no pin. So new data from OpenStreetMap takes three steps: delete
the pin and the copy in the cache, build with `--update`, and review the diff of the lock and of `src/model/`. The
diff of `src/model/` shows what the new data changes on the map; the diff of the lock shows the day and the time of
the data.

The cache in `research/maps/out/cache/` (git ignores `out/`) holds the downloads that passed both checks. The same
config and the same lock give the same bytes, with or without the cache, as long as OpenStreetMap still has the same
ways. Each file goes into the cache or the lock whole, through a rename, so a build that stops leaves no half file.

## The files

- `research/maps/regions/<id>.json`: the config of a scene, written by its curator. Fields:

  ```json
  {
    "id": "city-london",
    "name": "London",
    "kind": "city",
    "center": [-0.1276, 51.5073],
    "radiusKm": 45,
    "hub": { "name": "Charing Cross", "lon": -0.1246, "lat": 51.508, "source": "…", "why": "…" },
    "maxPlaces": 50,
    "spacing": 0.04,
    "candidates": [
      {
        "name": "Croydon",
        "lon": -0.0927,
        "lat": 51.3754,
        "at": "station East Croydon",
        "population": 192064,
        "source": "Wikidata Q….: P625 of the station, P1082 of the town"
      }
    ],
    "walls": { "coast": false, "lakes": [], "corridors": [] },
    "rails": { "query": "way[…](…);", "why": "…" },
    "sources": ["Wikidata (CC0)", "© OpenStreetMap contributors (ODbL 1.0)"],
    "notes": "…"
  }
  ```

  A country has `"kind": "country"`, `"country": "DEU"`, `"keep": [[lon, lat], …]`, no `radiusKm`, and
  `"walls": { "lakes": […], "corridors": […] }`. The Tokyo rails config `research/maps/regions/tokyo.json` has only
  `id`, `kind: "tokyo"` and `rails`: the frame of `src/model/tokyo.ts` (origin 139.97° E, 35.76° N, equirectangular,
  285 km per unit, `TOKYO_SCALE` 0.965 to the dish).

- `research/maps/build.ts`: the pipeline. `node --import ./research/flow/register.mjs research/maps/build.ts <id>…`
  reads the configs, downloads (or reads from the cache) Natural Earth and Overpass, checks them against the lock
  (`--update` pins new downloads), and writes:
  - `src/model/maps/<id>.ts` (not for Tokyo): a generated file with a header of its sources and the command, and
    `export const MAP: MapData`, the type of `src/model/maps.ts`:

    ```ts
    export interface MapData {
      id: string;
      /** km per unit of the dish frame. */
      kmPerUnit: number;
      /** The cells of the grid on a side. */
      grid: 512 | 1024;
      /** The foods of the hub: 7 for a city, 1 for a country. */
      hubFoods: 1 | 7;
      /** The least distance of two places: 0.04 for a city, 0.015 for a country on 1024 cells. */
      spacing: number;
      /** The places in the dish frame, the hub first: name, x, y. */
      places: readonly (readonly [string, number, number])[];
      /** The walls: polylines in the dish frame, each a flat list x0, y0, x1, y1, … */
      walls: readonly (readonly number[])[];
    }
    ```

  - `src/model/rails/<id>.json` (also `tokyo.json`): the overlay in the dish frame. The three Tokyo scenes share
    `tokyo.json`:

    ```json
    {
      "attribution": "Rails: © OpenStreetMap contributors (ODbL 1.0)",
      "fetched": "2026-12-20",
      "lines": [[0, 0, 0.1, 0]]
    }
    ```

  - a report on stdout: the places taken and skipped with the reason, the places moved, the count of wall segments,
    the count of rail lines and points, and the size of the files.

- `src/model/maps.ts`: the type `MapData` and `mapShapes(map: MapData, starts?: readonly string[]): EnvShape[]`: the
  hub's seven dabs first, then the places, then one wall per segment (as `tokyoShapes()`).
- The UI loads `src/model/rails/<id>.json` only when the overlay is on (`import.meta.glob` with `import: 'default'`,
  lazy), so the data are not in the main bundle.
