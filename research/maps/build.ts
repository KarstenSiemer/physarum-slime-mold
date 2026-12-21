// The pipeline of the maps of cities and countries (research/maps/SPEC.md). It reads the config of a map, downloads
// the land and the lakes of Natural Earth and the coast and the rails of OpenStreetMap (or reads them from the cache),
// and writes the map and its rails in the frame of a dish.
//
// Usage: node --import ./research/flow/register.mjs research/maps/build.ts <id or path of a config>… [options]
//   <id>             research/maps/regions/<id>.json; a path to a .json file is a config too.
//   --out <dir>      writes <dir>/maps/<id>.ts and <dir>/rails/<id>.json; the default is src/model.
//   --date <day>     the day of the build in the header, YYYY-MM-DD; the default is today.
//   --cache <dir>    the downloads; the default is research/maps/out/cache (git ignores out/).
//   --update         pins a download that research/maps/sources.lock.json has no pin for; it never changes a pin.
//
// It writes, for each config:
// - <out>/maps/<id>.ts: `export const MAP: MapData` (src/model/maps.ts), not for the kind "tokyo";
// - <out>/rails/<id>.json: the rails, { attribution, fetched, lines };
// - a report on stdout: the places taken and skipped with the reason, the places moved, the walls, the rails and the
//   size of the files.
//
// The same config and the same lock give the same bytes: a download counts only with the bytes and the day that
// research/maps/sources.lock.json pins (research/maps/sources.ts), the ways come in the order of their ids, and
// prettier formats both files as the repository does.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as prettier from 'prettier';
import { dishRadius } from '../../src/engine/brush.ts';
import { fromShape, strokeOn } from '../../src/engine/environment.ts';
import { paintReference } from '../../src/engine/paint-reference.ts';
import { type MapData, mapShapes } from '../../src/model/maps.ts';
import { TOKYO_KM_PER_UNIT, TOKYO_MAP, TOKYO_SCALE } from '../../src/model/tokyo.ts';
import {
  choosePlaces,
  clipToCircle,
  clipToRings,
  CORRIDOR_MIN_WIDTH,
  countryScale,
  cutCorridor,
  DISH_RADIUS,
  HUB_APART,
  insideRings,
  joinWays,
  moveInland,
  nearestWall,
  PLACE_APART,
  PLACE_LIMIT,
  type Point,
  project,
  round4,
  roundLine,
  SIMPLIFY_TOLERANCE,
  simplify,
  unproject,
  WALL_CLEARANCE,
} from './geo.ts';
import { type Lock, lockText, type OsmWay, parseLock, pinOf, readGeoJson, readOverpass, verdict } from './sources.ts';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const REGIONS = join(ROOT, 'research', 'maps', 'regions');
const USER_AGENT = 'physarum-research-script';
const ATTRIBUTION = 'Rails: © OpenStreetMap contributors (ODbL 1.0)';
// A commit, not a branch: a push to the branch cannot change the land. The files of this commit are the files of
// master on 2026-12-20 (the git blobs 5ebc66e2 of the countries and e48ec603 of the lakes).
const NATURAL_EARTH =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/ca96624a56bd078437bca8184e78163e5039ad19/geojson/';
const LOCK = join(ROOT, 'research', 'maps', 'sources.lock.json');
// On 2026-12-20 overpass-api.de refused connections after the curators' queries, and the mirrors of private.coffee and
// kumi.systems answered with an error page. The instance of OpenStreetMap France had the data of that day: it comes
// first.
const OVERPASS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
/** How often the pipeline tries both endpoints before it gives up. */
const ROUNDS = 10;
/** The counts of places that SPEC.md asks for, the hub not counted. */
const COUNTS = { city: [35, 60], country: [35, 150] } as const;
/**
 * A moved place goes this much beyond WALL_CLEARANCE: its position is rounded to 4 decimals afterwards, and the
 * rounded place must still lie WALL_CLEARANCE from every wall.
 */
const ROUNDING_MARGIN = 0.0001;
/** The cells of the grid of a map on a side, unless its config gives another (owner, 2026-12-20, ADR 0104). */
const MAP_GRID = 1024;

// The config of a map (SPEC.md, "The files").
interface Place {
  name: string;
  lon: number;
  lat: number;
  source: string;
  at?: string;
  why?: string;
}
interface CandidateConfig extends Place {
  population: number;
}
interface CorridorConfig {
  name: string;
  from: [number, number];
  to: [number, number];
  widthKm: number;
}
interface Region {
  id: string;
  name?: string;
  kind: 'city' | 'country' | 'tokyo';
  center?: [number, number];
  radiusKm?: number;
  country?: string;
  keep?: [number, number][];
  hub?: Place;
  maxPlaces?: number;
  /** The cells of the grid on a side: 1024 (the default) or 512 (SPEC.md). */
  grid?: number;
  /** The least distance of two places in units, PLACE_APART × 512 / grid or more (SPEC.md). */
  spacing?: number;
  candidates?: CandidateConfig[];
  walls?: { coast?: boolean; lakes?: (string | number)[]; corridors?: CorridorConfig[] };
  rails: { query: string; why?: string };
  sources?: string[];
  notes?: string;
}

// GeoJSON of Natural Earth, as far as the pipeline reads it.
function fail(message: string): never {
  throw new Error(message);
}

// The command line.
const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const value = args[i + 1] ?? fail(`${name} needs a value`);
  args.splice(i, 2);
  return value;
};
const today = () => new Date().toISOString().slice(0, 10);
const out = resolve(option('--out') ?? join(ROOT, 'src', 'model'));
const date = option('--date') ?? today();
const cacheDir = resolve(option('--cache') ?? join(ROOT, 'research', 'maps', 'out', 'cache'));
const update = args.includes('--update');
if (update) args.splice(args.indexOf('--update'), 1);
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(`--date ${date}: give YYYY-MM-DD`);
if (args.length === 0 || args.some((a) => a.startsWith('--')))
  fail('usage: build.ts <id or path of a config>… [--out <dir>] [--date YYYY-MM-DD] [--cache <dir>] [--update]');

/** The text of a file, or undefined if there is none: one read, with no test before it that could go stale. */
function readIfThere(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
}

const lock: Lock = (() => {
  const text = readIfThere(LOCK);
  if (text === undefined) return {};
  const read = parseLock(text);
  return typeof read === 'string' ? fail(`${LOCK}: ${read}`) : read;
})();

/** Writes a file whole or not at all: a build that stops halfway leaves no half file behind. */
function writeWhole(file: string, text: string) {
  const part = `${file}.part`;
  writeFileSync(part, text);
  renameSync(part, file);
}

/**
 * A download, or the copy in the cache, with the day of its pin (research/maps/sources.ts). `read` checks the shape
 * of the text and gives its data, or the reason it is broken. The copy in the cache and a download count only with
 * the data that the lock pins; `--update` pins a download that has no pin. A download goes into the cache only after
 * both checks.
 */
async function cached<T>(
  name: string,
  read: (text: string) => T | string,
  download: () => Promise<string>,
): Promise<{ data: T; fetched: string }> {
  const file = join(cacheDir, name);
  const known = readIfThere(file);
  const text = known ?? (await download());
  const data = read(text);
  if (typeof data === 'string') fail(`${name}: ${data}`);
  const check = verdict(name, text, known !== undefined, lock[name], update);
  if ('stop' in check) fail(`${check.stop} (the cache: ${cacheDir})`);
  if (check.take === 'pin') {
    lock[name] = pinOf(name, text, today());
    writeWhole(LOCK, lockText(lock));
    console.log(`  pinned ${name} in ${relative(ROOT, LOCK)}`);
  }
  if (known === undefined) {
    mkdirSync(cacheDir, { recursive: true });
    writeWhole(file, text);
  }
  return { data, fetched: lock[name]?.fetched ?? fail(`${name}: no pin`) };
}

/** A layer of Natural Earth 10m as GeoJSON. */
async function naturalEarth(layer: string) {
  const { data, fetched } = await cached(`${layer}.geojson`, readGeoJson, async () => {
    console.log(`  downloading ${layer} from Natural Earth`);
    // The file of a fixed commit needs no redirect: a redirect to another host is an error.
    const answer = await fetch(`${NATURAL_EARTH}${layer}.geojson`, {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'error',
    });
    if (!answer.ok) fail(`Natural Earth ${layer}: HTTP ${String(answer.status)}`);
    return answer.text();
  });
  return { features: data, fetched };
}

/** A POST without the time limits of fetch(): an Overpass query may run for 600 s. */
function post(url: string, body: string): Promise<{ status: number; text: string }> {
  return new Promise((done, failed) => {
    const req = request(
      url,
      {
        method: 'POST',
        headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          done({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') });
        });
        res.on('error', failed);
      },
    );
    req.on('error', failed);
    req.end(body);
  });
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * The ways of an Overpass query (`body` without the header and without `out geom`), one query at a time. On 429, 502,
 * 503, 504, an answer that is not JSON or a broken connection it waits 60 s and tries the other endpoint, the main one
 * first, for ROUNDS rounds (SPEC.md, "The real rail").
 */
async function overpass(body: string): Promise<{ ways: OsmWay[]; fetched: string }> {
  const query = `[out:json][timeout:600];\n${body}\nout geom;`;
  const key = createHash('sha256').update(query).digest('hex').slice(0, 16);
  const { data: ways, fetched } = await cached(`overpass-${key}.json`, readOverpass, async () => {
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(join(cacheDir, `overpass-${key}.query`), `${query}\n`);
    // Rounds over the endpoints, the main one first; a busy or broken endpoint costs a wait of 60 s.
    for (let round = 0; round < ROUNDS; round++)
      for (const url of OVERPASS) {
        console.log(`  Overpass ${url} (${key})`);
        const busy = async (why: string) => {
          console.log(`  ${why}; waiting 60 s`);
          await sleep(60_000);
        };
        let answer: { status: number; text: string };
        try {
          answer = await post(url, new URLSearchParams({ data: query }).toString());
        } catch (err) {
          await busy(`no answer: ${String(err)}`);
          continue;
        }
        // SPEC.md names 429 and 504; overpass-api.de also answers 502 and 503 when its queue is full.
        if ([429, 502, 503, 504].includes(answer.status)) {
          await busy(`HTTP ${String(answer.status)}`);
          continue;
        }
        if (answer.status !== 200) fail(`Overpass: HTTP ${String(answer.status)}: ${answer.text.slice(0, 300)}`);
        const read = readOverpass(answer.text);
        if (typeof read !== 'string') return answer.text;
        // A query that ran out of time or memory answers 200 with a remark and a part of the data.
        if (read.startsWith('Overpass:')) fail(read);
        // An endpoint whose database is down answers 200 with a page of HTML that names the error.
        const error = /Error<\/strong>: ([^<]*)/.exec(answer.text)?.[1] ?? read;
        await busy(`no answer of ways: ${error.trim()}`);
      }
    return fail('Overpass: no endpoint answered');
  });
  return { ways, fetched };
}

/** The ways as lines of lon, lat; a way with a missing node is left out. */
function waysToLines(ways: readonly OsmWay[]) {
  return joinWays(
    ways
      .filter((w) => w.geometry.every((g) => g !== null) && w.geometry.length === w.nodes.length)
      .map((w) => ({ id: w.id, nodes: w.nodes, line: w.geometry.map((g) => [g?.lon ?? 0, g?.lat ?? 0] as Point) })),
  );
}

/** The bounding box of points of lon, lat for Overpass: south, west, north, east, with a margin of 0.01°. */
function bbox(points: readonly Point[]): string {
  const lons = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  const f = (v: number) => v.toFixed(4);
  return [Math.min(...lats) - 0.01, Math.min(...lons) - 0.01, Math.max(...lats) + 0.01, Math.max(...lons) + 0.01]
    .map(f)
    .join(',');
}

/** The lines of a map after the cuts: inside the dish, simplified, rounded, without lines of one point. */
function finish(
  lines: readonly (readonly Point[])[],
  clip: (l: readonly Point[]) => Point[][],
  cell: number,
): Point[][] {
  return lines
    .flatMap(clip)
    .map((l) => roundLine(simplify(l, SIMPLIFY_TOLERANCE * cell)))
    .filter((l) => l.length >= 2);
}

/** Text wrapped to lines of at most `width` characters, each starting with `lead`. */
function wrap(text: string, lead: string, width = 120): string[] {
  const lines: string[] = [];
  let line = lead;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line.length > lead.length && line.length + 1 + word.length > width) {
      lines.push(line);
      line = lead;
    }
    line += (line.length > lead.length ? ' ' : '') + word;
  }
  if (line.length > lead.length) lines.push(line);
  return lines;
}

async function format(text: string, file: string): Promise<string> {
  const config = (await prettier.resolveConfig(file)) ?? {};
  return prettier.format(text, { ...config, filepath: file });
}

/**
 * The free cells that a walk from the hub reaches over the sides of the cells, on the dish of the map's grid: whether
 * a point lies on one, and the centre of the nearest one within `within` units of a point.
 */
function reachable(walls: readonly (readonly Point[])[], hub: Point, grid: 512 | 1024) {
  const [w, h] = [grid, grid];
  const env = new Uint8Array(w * h * 4);
  const map: MapData = {
    id: 'reach',
    kmPerUnit: 1,
    grid,
    // Only the walls block a walk: one food at the hub, as the build ran it.
    hubFoods: 1,
    spacing: 0.03,
    places: [['hub', hub[0], hub[1]]],
    walls: walls.map((l) => l.flat()),
  };
  for (const shape of mapShapes(map)) {
    const stroke = strokeOn(fromShape(shape, 'dish'), w, h);
    if (stroke) paintReference(env, w, h, stroke, 'dish');
  }
  const radius = dishRadius(w, h);
  const open = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < w &&
    y < h &&
    Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) <= radius &&
    env[(y * w + x) * 4]! < 128;
  const cell = (p: Point) => [Math.floor(w / 2 + p[0] * w), Math.floor(h / 2 + p[1] * h)] as const;
  const seen = new Uint8Array(w * h);
  const [hx, hy] = cell(hub);
  if (!open(hx, hy)) fail('the hub lies on a wall');
  seen[hy * w + hx] = 1;
  const todo: [number, number][] = [[hx, hy]];
  while (todo.length > 0) {
    const [x, y] = todo.pop()!;
    for (const [nx, ny] of [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ] as const) {
      if (!open(nx, ny) || seen[ny * w + nx]) continue;
      seen[ny * w + nx] = 1;
      todo.push([nx, ny]);
    }
  }
  const has = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && seen[y * w + x] === 1;
  return {
    has: (p: Point) => has(...cell(p)),
    nearest(p: Point, within: number): Point | undefined {
      const [px, py] = [w / 2 + p[0] * w, h / 2 + p[1] * h];
      const span = Math.ceil(within * w) + 1;
      let best: { q: Point; d: number } | undefined;
      const [cx, cy] = cell(p);
      for (let y = cy - span; y <= cy + span; y++)
        for (let x = cx - span; x <= cx + span; x++) {
          if (!has(x, y)) continue;
          const d = Math.hypot(x + 0.5 - px, y + 0.5 - py) / w;
          if (d <= within && (!best || d < best.d)) best = { q: [(x + 0.5 - w / 2) / w, (y + 0.5 - h / 2) / h], d };
        }
      return best?.q;
    },
  };
}

/** The checks of a config that the rest of the pipeline relies on. */
function checkRegion(r: Region, file: string) {
  const where = `${file}:`;
  if (typeof r.id !== 'string' || !/^[a-z0-9-]+$/.test(r.id)) fail(`${where} id must be lower case, digits and -`);
  if (!['city', 'country', 'tokyo'].includes(r.kind)) fail(`${where} kind must be city, country or tokyo`);
  if (typeof r.rails.query !== 'string' || /(^|;)\s*out\b/.test(r.rails.query) || r.rails.query.includes('[out:'))
    fail(`${where} rails.query: give the query without [out:json] and without out geom`);
  if (r.kind === 'tokyo') return;
  const center = r.center;
  if (center?.length !== 2) fail(`${where} center must be [lon, lat]`);
  if (r.kind === 'city' && !(typeof r.radiusKm === 'number' && r.radiusKm > 0)) fail(`${where} radiusKm is missing`);
  if (r.kind === 'country' && (!r.country || !r.keep?.length)) fail(`${where} country and keep are missing`);
  if (!r.hub) fail(`${where} hub is missing`);
  if (!(typeof r.maxPlaces === 'number' && r.maxPlaces > 0)) fail(`${where} maxPlaces is missing`);
  const names = new Set([r.hub.name]);
  for (const c of r.candidates ?? []) {
    const label = `${where} candidate ${c.name}`;
    if (!c.name || names.has(c.name)) fail(`${label}: no name, or the name of the hub or of another candidate`);
    names.add(c.name);
    if (!Number.isFinite(c.lon) || !Number.isFinite(c.lat)) fail(`${label}: lon and lat`);
    if (!(Number.isFinite(c.population) && c.population > 0)) fail(`${label}: population`);
    if (!c.source) fail(`${label}: no source`);
  }
  for (const lake of r.walls?.lakes ?? [])
    if (r.kind === 'city' && !(typeof lake === 'string' && /^(way|relation)\/\d+$/.test(lake)))
      fail(`${where} lake ${String(lake)}: give way/<id> or relation/<id> of OpenStreetMap`);
}

/** A config by its id or its path. */
function readRegion(arg: string): { region: Region; file: string; command: string } {
  const byPath = arg.endsWith('.json');
  const file = byPath ? resolve(arg) : join(REGIONS, `${arg}.json`);
  const text = readIfThere(file) ?? fail(`no config ${file}`);
  const region = JSON.parse(text) as Region;
  checkRegion(region, relative(ROOT, file));
  if (!byPath && region.id !== arg) fail(`${file}: its id is ${region.id}, not ${arg}`);
  const command = byPath && dirname(file) !== REGIONS ? arg : region.id;
  return { region, file, command };
}

/** The rails of a query in a frame: its ways (and the ways of its relations, without platforms), cut and simplified. */
async function rails(
  r: Region,
  box: string,
  frame: (p: Point) => Point,
  clip: (l: readonly Point[]) => Point[][],
  cell: number,
) {
  const query = r.rails.query.replaceAll('{{bbox}}', box).trim();
  // The ways of the query only. A query that wants the member ways of relations (the routes of Amtrak) selects them
  // itself, with its own filters: the member ways of every relation in the result would bypass the area and the tags
  // of the query (the lines of Amtrak in Canada).
  const { ways, fetched } = await overpass(`(\n${query}\n)->.found;\nway.found;`);
  const tracks = ways.filter((w) => w.tags?.railway !== 'platform' && w.tags?.public_transport !== 'platform');
  const lines = finish(
    waysToLines(tracks).map((l) => l.map(frame)),
    clip,
    cell,
  );
  const text = JSON.stringify({ attribution: ATTRIBUTION, fetched, lines: lines.map((l) => l.flat()) });
  return { text, ways: tracks.length, lines: lines.length, points: lines.reduce((n, l) => n + l.length, 0) };
}

/** The walls and the sources of a city: the sea coast and the lakes of OpenStreetMap inside the circle. */
async function cityWalls(r: Region, box: string, toDish: (p: Point) => Point) {
  const lines: Point[][] = [];
  const sources: string[] = [];
  if (r.walls?.coast) {
    const { ways, fetched } = await overpass(`way["natural"="coastline"](${box});`);
    lines.push(...waysToLines(ways).map((l) => l.map(toDish)));
    sources.push(
      `Coast: OpenStreetMap natural=coastline, ${String(ways.length)} ways, © OpenStreetMap contributors (ODbL 1.0), downloaded ${fetched}.`,
    );
  }
  for (const lake of r.walls?.lakes ?? []) {
    const [type, id] = String(lake).split('/');
    const { ways, fetched } = await overpass(type === 'way' ? `way(${id ?? ''});` : `relation(${id ?? ''});\nway(r);`);
    if (ways.length === 0) fail(`lake ${String(lake)}: no ways`);
    lines.push(...waysToLines(ways).map((l) => l.map(toDish)));
    sources.push(
      `Lake: OpenStreetMap ${String(lake)}, © OpenStreetMap contributors (ODbL 1.0), downloaded ${fetched}.`,
    );
  }
  return { lines, sources };
}

/** The walls, the scale and the sources of a country: its land and lakes of Natural Earth 10m. */
async function countryWalls(r: Region, center: Point, report: string[]) {
  const countries = await naturalEarth('ne_10m_admin_0_countries');
  const polygons = countries.features
    .filter((f) => f.properties.ADM0_A3 === r.country)
    .flatMap((f) =>
      f.geometry?.type === 'Polygon'
        ? [f.geometry.coordinates]
        : f.geometry?.type === 'MultiPolygon'
          ? f.geometry.coordinates
          : [],
    );
  if (polygons.length === 0) fail(`no polygon with ADM0_A3 ${r.country ?? ''} in ne_10m_admin_0_countries`);
  const keep = r.keep ?? [];
  for (const k of keep)
    if (!polygons.some((p) => insideRings(k, p)))
      fail(`keep [${k.join(', ')}] lies in no polygon of ${r.country ?? ''}`);
  const kept = polygons.filter((p) => keep.some((k) => insideRings(k, p)));
  report.push(`land: ${String(kept.length)} of ${String(polygons.length)} polygons of ${r.country ?? ''} kept`);
  const rings = kept.flat();
  const kmPerUnit = countryScale(rings, center);
  const toDish = (p: Point) => project(p, center, kmPerUnit);
  const land = rings.map((ring) => ring.map(toDish));
  const lines: Point[][] = [...land];
  const sources = [
    `Land: Natural Earth 10m ne_10m_admin_0_countries (public domain), ADM0_A3 ${r.country ?? ''}, ${String(kept.length)} of ${String(polygons.length)} polygons, downloaded ${countries.fetched}.`,
  ];
  const names = (r.walls?.lakes ?? []).map(String);
  if (names.length > 0) {
    const lakes = await naturalEarth('ne_10m_lakes');
    for (const name of names) {
      const features = lakes.features.filter((f) => f.properties.name === name);
      if (features.length === 0) {
        // The field `name` is the local name of many lakes (Biwa Ko, Bodensee): the error names the close ones.
        const like = lakes.features
          .filter((f) =>
            ['name', 'name_en', 'name_alt'].some((k) => {
              const v = f.properties[k];
              return typeof v === 'string' && v.toLowerCase().includes(name.toLowerCase().split(' ').pop() ?? '');
            }),
          )
          .map((f) => String(f.properties.name));
        fail(`no lake named ${name} in the field name of ne_10m_lakes; close: ${like.join(', ') || 'none'}`);
      }
      const shores = features.flatMap((f) =>
        f.geometry?.type === 'Polygon'
          ? f.geometry.coordinates
          : f.geometry?.type === 'MultiPolygon'
            ? f.geometry.coordinates.flat()
            : [],
      );
      // The shore as far as it lies inside the land: a lake on a border (Lake Constance, the Great Lakes) is closed
      // by the border.
      const inside = shores.flatMap((ring) => clipToRings(ring.map(toDish), land, 'inside'));
      if (inside.length === 0) report.push(`WARNING: lake ${name} has no shore inside the land`);
      lines.push(...inside);
    }
    sources.push(
      `Lakes: Natural Earth 10m ne_10m_lakes (public domain): ${names.join(', ')}; downloaded ${lakes.fetched}.`,
    );
  }
  return { lines, kmPerUnit, toDish, sources, land };
}

/** The map and the rails of a city or a country, and their report. */
async function buildMap(r: Region, file: string, command: string) {
  const report: string[] = [`== ${r.id} (${r.kind}, ${r.name ?? r.id})`];
  // The sizes of SPEC.md are those of a grid of 512 cells: on 1024 cells each is half as many units, the same cells.
  const grid = r.grid ?? MAP_GRID;
  if (grid !== 512 && grid !== 1024) fail(`${r.id}: grid ${String(grid)} is neither 512 nor 1024`);
  const cell = 512 / grid;
  const clearance = WALL_CLEARANCE * cell;
  report.push(`grid: ${String(grid)} × ${String(grid)} cells`);
  const center = r.center as Point;
  const hub = r.hub!;
  let kmPerUnit: number;
  let toDish: (p: Point) => Point;
  let lines: Point[][];
  let sources: string[];
  let land: Point[][] | undefined;
  if (r.kind === 'city') {
    kmPerUnit = round4((r.radiusKm ?? 0) / DISH_RADIUS);
    toDish = (p) => project(p, center, kmPerUnit);
    const box = bbox(
      Array.from({ length: 720 }, (_, i) => {
        const a = (i / 720) * 2 * Math.PI;
        return unproject([DISH_RADIUS * Math.cos(a), DISH_RADIUS * Math.sin(a)], center, kmPerUnit);
      }),
    );
    ({ lines, sources } = await cityWalls(r, box, toDish));
  } else ({ lines, kmPerUnit, toDish, sources, land } = await countryWalls(r, center, report));
  report.push(`frame: ${String(kmPerUnit)} km per unit, the dish ${(DISH_RADIUS * kmPerUnit).toFixed(1)} km`);

  // The corridors over the sea, then the cut at the dish, the simplification and the rounding.
  const corridors: string[] = [];
  for (const c of r.walls?.corridors ?? []) {
    const width = c.widthKm / kmPerUnit;
    const used = Math.max(width, CORRIDOR_MIN_WIDTH * cell);
    if (used > width)
      report.push(
        `corridor ${c.name}: ${String(c.widthKm)} km is ${width.toFixed(4)} units; widened to ${String(CORRIDOR_MIN_WIDTH * cell)} (${(used * kmPerUnit).toFixed(1)} km)`,
      );
    lines = cutCorridor(lines, { name: c.name, from: toDish(c.from), to: toDish(c.to), width: used }, land);
    corridors.push(`${c.name} (${(used * kmPerUnit).toFixed(1)} km wide)`);
  }
  const walls = finish(lines, (l) => clipToCircle(l, DISH_RADIUS), cell);
  const segments = walls.reduce((n, l) => n + l.length - 1, 0);
  report.push(`walls: ${String(walls.length)} lines, ${String(segments)} segments`);

  // The hub and the places, by the rule of SPEC.md.
  const rounded = (p: Point): Point => [round4(p[0]), round4(p[1])];
  const awayFromWalls = (p: Point): Point | string => {
    const near = nearestWall(p, walls).d;
    if (near >= clearance) return p;
    const moved = moveInland(p, walls, clearance + ROUNDING_MARGIN);
    const q = moved && rounded(moved);
    if (!q || nearestWall(q, walls).d < clearance)
      return `${near.toFixed(4)} from a wall, and no room to move it to ${String(clearance)}`;
    return q;
  };
  const hubFrom = rounded(toDish([hub.lon, hub.lat]));
  const hubAt = awayFromWalls(hubFrom);
  if (typeof hubAt === 'string') fail(`the hub ${hub.name}: ${hubAt}`);
  if (Math.hypot(...hubAt) > PLACE_LIMIT) report.push(`WARNING: the hub lies beyond ${String(PLACE_LIMIT)}`);
  const reached = reachable(walls, hubAt, grid);
  const unreached = `not reachable from the hub on a grid of ${String(grid)}: in the sea, or shut in by walls`;
  const settle = (p: Point): Point | string => {
    // A station can lie a little on the far side of a simplified coast, border or shore: in the sea, in a lake or
    // abroad (Penn Station on Manhattan, Konstanz, Friedrichshafen). Such a place goes first to the nearest cell
    // that the colony reaches, as far as a move away from a wall may go, and then away from the walls.
    const onLand = reached.has(p) ? p : reached.nearest(p, 2 * clearance);
    if (!onLand) return unreached;
    const q = awayFromWalls(onLand);
    if (typeof q === 'string') return q;
    return reached.has(q) ? q : unreached;
  };
  const candidates = (r.candidates ?? []).map((c) => ({
    name: c.name,
    at: rounded(toDish([c.lon, c.lat])),
    population: c.population,
  }));
  const hubFoods = r.kind === 'city' ? 7 : 1;
  const apart = r.spacing ?? PLACE_APART * cell;
  if (apart < PLACE_APART * cell) fail(`${r.id}: spacing ${String(apart)} is below ${String(PLACE_APART * cell)}`);
  const { taken, skipped } = choosePlaces(hubAt, candidates, r.maxPlaces ?? 0, settle, {
    apart,
    hubApart: hubFoods === 7 ? Math.max(HUB_APART * cell, apart) : apart,
  });
  const km = (a: Point, b: Point) => (Math.hypot(a[0] - b[0], a[1] - b[1]) * kmPerUnit).toFixed(2);
  report.push(`hub: ${hub.name} at ${hubAt.join(', ')}${hubAt === hubFrom ? '' : `, moved ${km(hubAt, hubFrom)} km`}`);
  report.push(`places: ${String(taken.length)} taken of ${String(candidates.length)} candidates`);
  for (const t of taken) report.push(`  + ${t.name} (${String(t.population)}) at ${t.at.join(', ')}`);
  const moved = [...(hubAt === hubFrom ? [] : [{ name: hub.name, at: hubAt, from: hubFrom }]), ...taken].filter(
    (t) => t.at !== t.from,
  );
  for (const m of moved) report.push(`  moved: ${m.name} by ${km(m.at, m.from)} km, onto the land or away from a wall`);
  for (const s of skipped) report.push(`  - ${s.name}: ${s.reason}`);
  const [low, high] = COUNTS[r.kind === 'city' ? 'city' : 'country'];
  if (taken.length < low || taken.length > high)
    report.push(`WARNING: ${String(taken.length)} places; SPEC.md asks for ${String(low)} to ${String(high)}`);

  // The file of the map.
  const map: MapData = {
    id: r.id,
    kmPerUnit,
    grid,
    hubFoods,
    spacing: apart,
    places: [[hub.name, hubAt[0], hubAt[1]], ...taken.map((t) => [t.name, t.at[0], t.at[1]] as const)],
    walls: walls.map((l) => l.flat()),
  };
  const configFile = relative(ROOT, file);
  const header = [
    ...wrap(
      `Generated by research/maps/build.ts from ${configFile}: do not edit by hand. The map ${r.name ?? r.id} for the scenes of maps (research/maps/SPEC.md). Build it again with:`,
      '// ',
    ),
    `//   node --import ./research/flow/register.mjs research/maps/build.ts ${command}`,
    `// Built on ${date}.`,
    '//',
    '// Sources and licences:',
    ...[
      ...sources,
      `Places: the hub ${hub.name} (${hub.source}) and the candidates of the config, each with the source of its position and population. ${(r.sources ?? []).join('; ')}.`,
      ...(corridors.length > 0 ? [`Corridors over the sea: ${corridors.join(', ')}.`] : []),
    ].flatMap((s) => wrap(s, '//   ').map((l, i) => (i === 0 ? `// - ${l.slice(5)}` : l))),
    '//',
    ...wrap(
      `The frame: azimuthal equidistant around lon ${String(center[0])}°, lat ${String(center[1])}° on a sphere of radius 6,371.0088 km, ${String(kmPerUnit)} km per unit; x to the east, y to the south, the unit the short side of the grid. ${String(taken.length)} places and the hub, chosen by the rule of SPEC.md from ${String(candidates.length)} candidates. The walls: ${String(walls.length)} lines, ${String(segments)} segments.`,
      '// ',
    ),
  ];
  const tuple = (p: readonly [string, number, number]) => `[${JSON.stringify(p[0])}, ${String(p[1])}, ${String(p[2])}]`;
  const body = [
    "import type { MapData } from '../maps';",
    '',
    'export const MAP: MapData = {',
    `  id: ${JSON.stringify(map.id)},`,
    `  kmPerUnit: ${String(map.kmPerUnit)},`,
    `  grid: ${String(map.grid)},`,
    `  hubFoods: ${String(map.hubFoods)},`,
    `  spacing: ${String(map.spacing)},`,
    `  places: [${map.places.map(tuple).join(', ')}],`,
    `  walls: [${map.walls.map((l) => `[${l.map(String).join(', ')}]`).join(', ')}],`,
    '};',
  ];
  const mapText = await format(
    [...header, ...body].join('\n') + '\n',
    join(ROOT, 'src', 'model', 'maps', `${r.id}.ts`),
  );
  return {
    mapText,
    report,
    cell,
    frame: toDish,
    clip: (l: readonly Point[]) => clipToCircle(l, DISH_RADIUS),
    center,
    kmPerUnit,
  };
}

/** The Tokyo frame of src/model/tokyo.ts: equirectangular from 139.97° E, 35.76° N, km per degree as its header. */
const KM_PER_DEGREE_LON = 90.333;
const KM_PER_DEGREE_LAT = 110.95;
const toTokyo = ([lon, lat]: Point): Point => [
  (((lon - 139.97) * KM_PER_DEGREE_LON) / TOKYO_KM_PER_UNIT) * TOKYO_SCALE,
  ((-(lat - 35.76) * KM_PER_DEGREE_LAT) / TOKYO_KM_PER_UNIT) * TOKYO_SCALE,
];
const fromTokyo = ([x, y]: Point): Point => [
  139.97 + ((x / TOKYO_SCALE) * TOKYO_KM_PER_UNIT) / KM_PER_DEGREE_LON,
  35.76 - ((y / TOKYO_SCALE) * TOKYO_KM_PER_UNIT) / KM_PER_DEGREE_LAT,
];

async function build(arg: string) {
  const { region: r, file, command } = readRegion(arg);
  let report: string[];
  let railsText: Awaited<ReturnType<typeof rails>>;
  let mapText: string | undefined;
  if (r.kind === 'tokyo') {
    // The map of the Tokyo scenes: its rectangle in the frame of a dish.
    const [west, north, east, south] = TOKYO_MAP.map((v) => v * TOKYO_SCALE) as [number, number, number, number];
    const rect: Point[] = [
      [west, north],
      [east, north],
      [east, south],
      [west, south],
      [west, north],
    ];
    report = [`== ${r.id} (the rails of the Tokyo scenes, in the frame of src/model/tokyo.ts)`];
    // The Tokyo scenes run on 512 cells.
    railsText = await rails(r, bbox(rect.map(fromTokyo)), toTokyo, (l) => clipToRings(l, [rect], 'inside'), 1);
  } else {
    const m = await buildMap(r, file, command);
    report = m.report;
    mapText = m.mapText;
    const box = bbox(
      Array.from({ length: 720 }, (_, i) => {
        const a = (i / 720) * 2 * Math.PI;
        return unproject([DISH_RADIUS * Math.cos(a), DISH_RADIUS * Math.sin(a)], m.center, m.kmPerUnit);
      }),
    );
    railsText = await rails(r, box, m.frame, m.clip, m.cell);
  }
  report.push(
    `rails: ${String(railsText.ways)} ways, ${String(railsText.lines)} lines, ${String(railsText.points)} points`,
  );
  const railsFile = join(out, 'rails', `${r.id}.json`);
  mkdirSync(dirname(railsFile), { recursive: true });
  writeFileSync(railsFile, await format(railsText.text, join(ROOT, 'src', 'model', 'rails', `${r.id}.json`)));
  const written = [railsFile];
  if (mapText !== undefined) {
    const mapFile = join(out, 'maps', `${r.id}.ts`);
    mkdirSync(dirname(mapFile), { recursive: true });
    writeFileSync(mapFile, mapText);
    written.unshift(mapFile);
  }
  for (const f of written) {
    const shown = isAbsolute(relative(ROOT, f)) || relative(ROOT, f).startsWith('..') ? f : relative(ROOT, f);
    report.push(`wrote ${shown}: ${(statSync(f).size / 1024).toFixed(1)} KiB`);
  }
  console.log(report.join('\n'));
}

// One config after the other: Overpass takes one query at a time.
for (const arg of args) await build(arg);
