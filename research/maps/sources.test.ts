import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lockText, parseLock, pinOf, readGeoJson, readOverpass, sha256, type Verdict, verdict } from './sources.ts';

const stopOf = (v: Verdict) => ('stop' in v ? v.stop : '');

const way = (geometry: unknown, more: Record<string, unknown> = {}) =>
  JSON.stringify({ elements: [{ type: 'way', id: 1, nodes: [10, 11], geometry, ...more }] });
const land = (coordinates: unknown, type = 'Polygon') =>
  JSON.stringify({ type: 'FeatureCollection', features: [{ properties: {}, geometry: { type, coordinates } }] });

describe('the pins of the downloads', () => {
  const answer = (base: string, generator = 'Overpass API 0.7.62.11') =>
    JSON.stringify({ generator, osm3s: { timestamp_osm_base: base }, elements: [{ type: 'way', id: 1 }] });
  const name = 'overpass-0123456789abcdef.json';
  const text = answer('2026-12-20T18:00:00Z');
  const pin = pinOf(name, text, '2026-12-20');
  const other = answer('2026-12-20T18:00:00Z').replace('"id":1', '"id":2');

  it('pins all bytes of Natural Earth, and only the elements of Overpass with the time of their data', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(pinOf('ne_10m_lakes.geojson', 'abc', '2026-12-20')).toEqual({
      sha256: sha256('abc'),
      fetched: '2026-12-20',
    });
    expect(pin).toEqual({
      sha256: sha256('[{"type":"way","id":1}]'),
      fetched: '2026-12-20',
      osmBase: '2026-12-20T18:00:00Z',
    });
  });

  it('takes a new download of the same ways from another server at another minute', () => {
    const again = answer('2026-12-21T09:00:00Z', 'overpass-rust v.0.3.6');
    expect(verdict(name, again, false, pin, false)).toEqual({ take: 'ok' });
    expect(verdict(name, again, true, pin, false)).toEqual({ take: 'ok' });
  });

  it('never changes a pin, with --update neither', () => {
    for (const update of [false, true]) {
      expect(stopOf(verdict(name, other, false, pin, update))).toMatch(
        /differs from its pin of 2026-12-20.*delete the pin/,
      );
      expect(stopOf(verdict(name, other, true, pin, update))).toMatch(/the copy in the cache .* delete it/);
    }
  });

  it('pins a download without a pin only with --update, and a copy in the cache never', () => {
    expect(stopOf(verdict(name, text, false, undefined, false))).toMatch(/has no pin/);
    expect(verdict(name, text, false, undefined, true)).toEqual({ take: 'pin' });
    expect(stopOf(verdict(name, text, true, undefined, true))).toMatch(/the copy in the cache/);
  });

  it('writes the lock in the order of the names and reads it back', () => {
    const lock = { 'b.json': pin, 'a.geojson': pinOf('a.geojson', 'x', '2026-12-21') };
    const written = lockText(lock);
    expect(written.indexOf('a.geojson')).toBeLessThan(written.indexOf('b.json'));
    expect(parseLock(written)).toEqual(lock);
  });

  it('refuses a broken lock', () => {
    expect(parseLock('[')).toMatch(/not JSON/);
    expect(parseLock(JSON.stringify({ '../x': pin }))).toMatch(/not a file name/);
    expect(parseLock(JSON.stringify({ 'a.json': { ...pin, sha256: 'abc' } }))).toMatch(/no SHA-256/);
    expect(parseLock(JSON.stringify({ 'a.json': { ...pin, fetched: 'today' } }))).toMatch(/no day/);
    expect(parseLock(JSON.stringify({ 'a.json': { ...pin, osmBase: 1 } }))).toMatch(/osmBase/);
    expect(parseLock(JSON.stringify({ 'a.json': { ...pin, bytes: 1 } }))).toMatch(/unknown field bytes/);
  });

  it('pins the two layers of Natural Earth and the answers of Overpass, each with the time of its data', () => {
    const lock = parseLock(readFileSync(new URL('sources.lock.json', import.meta.url), 'utf8'));
    if (typeof lock === 'string') throw new Error(lock);
    const names = Object.keys(lock);
    expect(names.filter((n) => n.endsWith('.geojson'))).toEqual([
      'ne_10m_admin_0_countries.geojson',
      'ne_10m_lakes.geojson',
    ]);
    expect(names.every((n) => /^(ne_10m_\w+\.geojson|overpass-[0-9a-f]{16}\.json)$/.test(n))).toBe(true);
    expect(names.filter((n) => n.startsWith('overpass-')).every((n) => lock[n]?.osmBase !== undefined)).toBe(true);
  });
});

describe('the shape of a download', () => {
  it('reads the ways of an Overpass answer and leaves out other elements', () => {
    const text = JSON.stringify({
      elements: [
        { type: 'node', id: 5, lat: 1, lon: 2 },
        { type: 'way', id: 1, nodes: [10, 11], geometry: [{ lat: 35, lon: 139 }, null], tags: { railway: 'rail' } },
      ],
    });
    expect(readOverpass(text)).toEqual([
      { type: 'way', id: 1, nodes: [10, 11], geometry: [{ lat: 35, lon: 139 }, null], tags: { railway: 'rail' } },
    ]);
  });

  it('refuses an answer that is not of ways with lon and lat', () => {
    expect(readOverpass('<html>')).toMatch(/not an Overpass answer/);
    expect(readOverpass(JSON.stringify({ elements: [], remark: 'runtime error: out of memory' }))).toMatch(/error/);
    expect(readOverpass(way([{ lat: 91, lon: 0 }]))).toMatch(/not lon, lat/);
    expect(readOverpass(way([{ lat: '35', lon: 139 }]))).toMatch(/not lon, lat/);
    expect(readOverpass(way([], { nodes: ['10'] }))).toMatch(/not ids/);
    expect(readOverpass(way([], { id: 1.5 }))).toMatch(/without an id/);
    expect(readOverpass(way([], { tags: { railway: 1 } }))).toMatch(/not text/);
  });

  it('reads polygons of Natural Earth and refuses anything else', () => {
    expect(
      readGeoJson(
        land([
          [
            [0, 0],
            [1, 0],
            [1, 1],
          ],
        ]),
      ),
    ).toHaveLength(1);
    expect(
      readGeoJson(
        land(
          [
            [
              [
                [0, 0],
                [1, 0],
                [1, 1],
              ],
            ],
          ],
          'MultiPolygon',
        ),
      ),
    ).toHaveLength(1);
    expect(readGeoJson(land([[[0, 200]]]))).toMatch(/not a polygon/);
    expect(readGeoJson(land([[0, 0]], 'LineString'))).toMatch(/not a polygon/);
    expect(readGeoJson(JSON.stringify({ type: 'Feature' }))).toMatch(/not a GeoJSON/);
  });
});
