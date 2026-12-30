// The checks of the downloads of the map pipeline (research/maps/SPEC.md, "The downloads"). A download is data from a
// server that the repository does not control. The pipeline trusts it only after two checks:
// - its shape: GeoJSON of polygons, or an Overpass answer of ways, with numbers in the range of lon and lat;
// - its pin: a SHA-256 in research/maps/sources.lock.json, which git keeps. A download or a copy in the cache with
//   other data stops the build. Only `--update` pins a download that has no pin, and the lock file then shows the new
//   pin in the diff of a pull request. A pin never changes by itself: to take new data, delete the pin first.
import { createHash } from 'node:crypto';
import type { Point } from './geo.ts';

/**
 * The pin of one download: the SHA-256 of its data (`pinnedText`), the day of the download and, for Overpass, the
 * time of the data of OpenStreetMap in the answer.
 */
export interface Pin {
  sha256: string;
  fetched: string;
  osmBase?: string;
}

/** The pins of every download, by the name of its file in the cache. */
export type Lock = Record<string, Pin>;

/** A feature of Natural Earth: its properties and its polygons. */
export interface Feature {
  properties: Record<string, unknown>;
  geometry: { type: 'Polygon'; coordinates: Point[][] } | { type: 'MultiPolygon'; coordinates: Point[][][] } | null;
}

/** A way of an Overpass answer with `out geom`. */
export interface OsmWay {
  type: 'way';
  id: number;
  nodes: number[];
  geometry: ({ lat: number; lon: number } | null)[];
  tags?: Record<string, string>;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SHA256 = /^[0-9a-f]{64}$/;

/** The SHA-256 of the UTF-8 bytes of a text, in hex. */
export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

const isOverpass = (name: string) => name.startsWith('overpass-');

/**
 * The text that a pin hashes. For Natural Earth: all of its bytes, the file of a fixed commit. For Overpass: its
 * elements only. An answer also names its server and the minute of its data, so two downloads of the same ways differ
 * in those bytes; the elements of the same ways do not.
 */
export function pinnedText(name: string, text: string): string {
  if (!isOverpass(name)) return text;
  return JSON.stringify((JSON.parse(text) as { elements: unknown }).elements);
}

/** The pin of a download of a day. */
export function pinOf(name: string, text: string, fetched: string): Pin {
  const pin: Pin = { sha256: sha256(pinnedText(name, text)), fetched };
  if (isOverpass(name)) {
    const base = (JSON.parse(text) as { osm3s?: { timestamp_osm_base?: unknown } }).osm3s?.timestamp_osm_base;
    if (typeof base === 'string') pin.osmBase = base;
  }
  return pin;
}

/** Take the data, pin it (only with `--update`, only without a pin), or stop for a reason. */
export type Verdict = { take: 'ok' | 'pin' } | { stop: string };

/**
 * The verdict on a download or on a copy in the cache (`fromCache`), after the check of its shape. A copy in the
 * cache never makes a pin: the day of its download is not known.
 */
export function verdict(
  name: string,
  text: string,
  fromCache: boolean,
  pin: Pin | undefined,
  update: boolean,
): Verdict {
  if (pin?.sha256 === sha256(pinnedText(name, text))) return { take: 'ok' };
  const lock = 'research/maps/sources.lock.json';
  if (fromCache)
    return { stop: `the copy in the cache of ${name} does not match a pin in ${lock}: delete it to download it again` };
  if (pin)
    return {
      stop: `${name} differs from its pin of ${pin.fetched} in ${lock}: the source changed. To take the new data, check it, delete the pin, and run with --update`,
    };
  if (update) return { take: 'pin' };
  return { stop: `${name} has no pin in ${lock}: check the source, then run with --update` };
}

/** The lock file as text: its names in order, as prettier formats JSON, so that a change shows as the lines of a pin. */
export function lockText(lock: Lock): string {
  const sorted = Object.fromEntries(
    Object.keys(lock)
      .sort()
      .map((n) => [n, lock[n]]),
  );
  return `${JSON.stringify(sorted, null, 2)}\n`;
}

/** The lock file read from its text, or the reason it is broken. */
export function parseLock(text: string): Lock | string {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return 'the lock file is not JSON';
  }
  if (!isObject(data)) return 'the lock file is not an object';
  for (const [name, pin] of Object.entries(data)) {
    if (!/^[\w.-]+$/.test(name)) return `the lock file names ${JSON.stringify(name)}, which is not a file name`;
    if (!isObject(pin) || typeof pin.sha256 !== 'string' || !SHA256.test(pin.sha256))
      return `${name}: no SHA-256 in the lock file`;
    if (typeof pin.fetched !== 'string' || !DAY.test(pin.fetched)) return `${name}: no day in the lock file`;
    if (pin.osmBase !== undefined && typeof pin.osmBase !== 'string') return `${name}: an osmBase that is not text`;
    const keys = Object.keys(pin).filter((k) => !['sha256', 'fetched', 'osmBase'].includes(k));
    if (keys.length > 0) return `${name}: the lock file has the unknown field ${keys[0] ?? ''}`;
  }
  return data as Lock;
}

/** The features of a GeoJSON of Natural Earth, or the reason the text is not one. */
export function readGeoJson(text: string): Feature[] | string {
  const data = parse(text);
  if (!isObject(data) || data.type !== 'FeatureCollection' || !Array.isArray(data.features))
    return 'not a GeoJSON FeatureCollection';
  for (const [i, f] of data.features.entries()) {
    if (!isObject(f) || !isObject(f.properties)) return `feature ${String(i)} has no properties`;
    const g = f.geometry;
    if (g === null) continue;
    if (!isObject(g)) return `feature ${String(i)} has no geometry`;
    const ok =
      g.type === 'Polygon'
        ? isPolygon(g.coordinates)
        : g.type === 'MultiPolygon' && Array.isArray(g.coordinates) && g.coordinates.every(isPolygon);
    if (!ok) return `feature ${String(i)} is not a polygon of lon, lat`;
  }
  return data.features as Feature[];
}

/** The ways of an Overpass answer with `out geom`, or the reason the text is not one. */
export function readOverpass(text: string): OsmWay[] | string {
  const data = parse(text);
  if (!isObject(data) || !Array.isArray(data.elements)) return 'not an Overpass answer';
  if (typeof data.remark === 'string' && /error/i.test(data.remark)) return `Overpass: ${data.remark}`;
  const ways: OsmWay[] = [];
  for (const [i, e] of data.elements.entries()) {
    if (!isObject(e) || e.type !== 'way') continue;
    if (!Number.isSafeInteger(e.id)) return `element ${String(i)}: a way without an id`;
    if (!Array.isArray(e.nodes) || !e.nodes.every((n) => Number.isSafeInteger(n)))
      return `way ${String(e.id)}: nodes that are not ids`;
    if (!Array.isArray(e.geometry) || !e.geometry.every((g) => g === null || (isObject(g) && isLonLat(g.lon, g.lat))))
      return `way ${String(e.id)}: a geometry that is not lon, lat`;
    if (e.tags !== undefined && (!isObject(e.tags) || !Object.values(e.tags).every((v) => typeof v === 'string')))
      return `way ${String(e.id)}: tags that are not text`;
    ways.push(e as unknown as OsmWay);
  }
  return ways;
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isLonLat(lon: unknown, lat: unknown): boolean {
  return (
    typeof lon === 'number' && typeof lat === 'number' && Math.abs(lon) <= 180 && Math.abs(lat) <= 90 // NaN fails too
  );
}

function isPolygon(rings: unknown): boolean {
  return (
    Array.isArray(rings) &&
    rings.every((ring) => Array.isArray(ring) && ring.every((p) => Array.isArray(p) && isLonLat(p[0], p[1])))
  );
}
