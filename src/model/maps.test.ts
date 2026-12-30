import { describe, expect, it } from 'vitest';
import { dishRadius } from '../engine/brush';
import { fromShape, strokeOn } from '../engine/environment';
import { paintReference } from '../engine/paint-reference';
import { MAP_DABS, MAP_FOOD_RADIUS, MAP_WALL_RADIUS, type MapData, mapShapes } from './maps';
import { PRESETS } from './presets';
import { TOKYO_DABS, TOKYO_FOOD_RADIUS, TOKYO_SCALE, TOKYO_WALL_RADIUS } from './tokyo';

// The rules of research/maps/SPEC.md, over every map that research/maps/build.ts wrote. With no map the tests of the
// maps do not run; the tests of mapShapes() do.
const maps = Object.entries(import.meta.glob<{ MAP: MapData }>('./maps/*.ts', { eager: true })).map(
  ([file, m]) => [file, m.MAP] as const,
);
const rails = Object.entries(
  import.meta.glob<{ attribution: unknown; fetched: unknown; lines: unknown }>('./rails/*.json', {
    eager: true,
    import: 'default',
  }),
);

/** The distance of a point to the segment a–b, exact also for a segment of length 0. */
function distance(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const [dx, dy] = [bx - ax, by - ay];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

describe('the shapes of a map', () => {
  it('has the sizes of Tokyo in the frame of a dish', () => {
    expect(MAP_FOOD_RADIUS).toBeCloseTo(TOKYO_FOOD_RADIUS * TOKYO_SCALE, 4);
    expect(MAP_WALL_RADIUS).toBeCloseTo(TOKYO_WALL_RADIUS * TOKYO_SCALE, 4);
    expect(MAP_DABS).toHaveLength(TOKYO_DABS.length);
    MAP_DABS.forEach(([x, y], i) => {
      expect(x).toBeCloseTo((TOKYO_DABS[i]?.[0] ?? NaN) * TOKYO_SCALE, 4);
      expect(y).toBeCloseTo((TOKYO_DABS[i]?.[1] ?? NaN) * TOKYO_SCALE, 4);
    });
  });

  const map: MapData = {
    id: 'test',
    kmPerUnit: 100,
    grid: 512,
    hubFoods: 7,
    spacing: 0.03,
    places: [
      ['Hub', 0, 0],
      ['East', 0.2, 0],
      ['South', 0, 0.2],
    ],
    walls: [
      [0.3, -0.3, 0.3, 0, 0.3, 0.3],
      [-0.3, 0.3, -0.3, 0.3],
    ],
  };

  it('puts the seven dabs of the hub first, then the places, then one wall per segment', () => {
    const shapes = mapShapes(map);
    expect(shapes.map((s) => s.kind)).toEqual([...Array<string>(9).fill('food'), 'wall', 'wall', 'wall']);
    expect(shapes.slice(0, 7).map((s) => s.at)).toEqual(MAP_DABS.map(([x, y]) => [x, y]));
    expect(shapes[7]?.at).toEqual([0.2, 0]);
    expect(shapes[9]).toEqual({ kind: 'wall', at: [0.3, -0.3], to: [0.3, 0], r: MAP_WALL_RADIUS });
    expect(shapes[11]).toEqual({ kind: 'wall', at: [-0.3, 0.3], to: [-0.3, 0.3], r: MAP_WALL_RADIUS });
  });

  it('halves the sizes in units on a grid of 1024 cells, so that they keep their cells', () => {
    const shapes = mapShapes({ ...map, grid: 1024 });
    expect(shapes.slice(0, 7).map((s) => s.at)).toEqual(MAP_DABS.map(([x, y]) => [x / 2, y / 2]));
    expect(shapes[0]?.r).toBe(MAP_FOOD_RADIUS / 2);
    expect(shapes[9]).toEqual({ kind: 'wall', at: [0.3, -0.3], to: [0.3, 0], r: MAP_WALL_RADIUS / 2 });
  });

  it('puts the food of the starts first, in their order', () => {
    const shapes = mapShapes(map, ['South', 'Hub']);
    expect(shapes.slice(0, 3).map((s) => s.at)).toEqual([
      [0, 0.2],
      [0, 0],
      [0.0174, 0],
    ]);
    expect(shapes.filter((s) => s.kind === 'food')).toHaveLength(9);
  });

  it('gives a hub of one food one food', () => {
    const shapes = mapShapes({ ...map, hubFoods: 1 });
    expect(shapes.map((s) => s.kind)).toEqual(['food', 'food', 'food', 'wall', 'wall', 'wall']);
    expect(shapes[0]?.at).toEqual([0, 0]);
  });
});

describe.each(maps)('the map %s', (_, map) => {
  const places = map.places;
  const segments = map.walls.flatMap((line) =>
    Array.from({ length: Math.max(0, line.length / 2 - 1) }, (_, i) => line.slice(2 * i, 2 * i + 4)),
  );

  // The sizes of SPEC.md hold on 512 cells; on 1024 cells each is half as many units.
  const cell = 512 / map.grid;

  it('runs on a grid of 1024 cells (owner, 2026-12-20)', () => {
    expect(map.grid).toBe(1024);
  });

  it('has its places inside 0.44 of the centre, apart from each other and from the hub', () => {
    // The dabs of a hub of seven foods reach 0.026 × cell from its centre (research/maps/SPEC.md).
    const hubApart = map.hubFoods === 7 ? Math.max(0.05 * cell, map.spacing) : map.spacing;
    expect(map.spacing).toBeGreaterThanOrEqual(0.03 * cell);
    expect(new Set(places.map(([name]) => name)).size).toBe(places.length);
    const [, hx, hy] = places[0] ?? ['', 0, 0];
    places.forEach(([name, x, y], i) => {
      expect(Math.hypot(x, y), name).toBeLessThanOrEqual(0.44);
      if (i > 0) expect(Math.hypot(x - hx, y - hy), name).toBeGreaterThanOrEqual(hubApart);
      for (const [other, ox, oy] of places.slice(i + 1))
        expect(Math.hypot(x - ox, y - oy), `${name} – ${other}`).toBeGreaterThanOrEqual(map.spacing);
    });
  });

  it('keeps every place 0.013 × cell from every wall', () => {
    for (const [name, x, y] of places) {
      let near = Infinity;
      for (const [ax = 0, ay = 0, bx = 0, by = 0] of segments) near = Math.min(near, distance(x, y, ax, ay, bx, by));
      expect(near, name).toBeGreaterThanOrEqual(0.013 * cell);
    }
  });

  it('has its walls inside the dish, as lines of whole points', () => {
    expect(map.walls.every((line) => line.length % 2 === 0 && line.length >= 4)).toBe(true);
    let far = 0;
    for (const line of map.walls)
      for (let i = 0; i < line.length; i += 2) far = Math.max(far, Math.hypot(line[i] ?? 0, line[i + 1] ?? 0));
    expect(far).toBeLessThanOrEqual(0.4725 + 1e-4);
  });

  it('joins every place to the hub on the grid of the map', () => {
    const [w, h] = [map.grid, map.grid];
    const env = new Uint8Array(w * h * 4);
    for (const shape of mapShapes(map)) {
      const stroke = strokeOn(fromShape(shape, 'dish'), w, h);
      if (!stroke) throw new Error('a shape of the map is not on the grid');
      paintReference(env, w, h, stroke, 'dish');
    }
    const radius = dishRadius(w, h);
    const open = (x: number, y: number) =>
      x >= 0 &&
      y >= 0 &&
      x < w &&
      y < h &&
      Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) <= radius &&
      (env[(y * w + x) * 4] ?? 0) < 128;
    const cell = (x: number, y: number) => [Math.floor(w / 2 + x * w), Math.floor(h / 2 + y * h)] as const;
    // The cells that a walk from the hub reaches over the sides of the cells, as the agents and the flux do.
    const reached = new Uint8Array(w * h);
    const [hx, hy] = cell(places[0]?.[1] ?? 0, places[0]?.[2] ?? 0);
    expect(open(hx, hy)).toBe(true);
    reached[hy * w + hx] = 1;
    const todo: [number, number][] = [[hx, hy]];
    while (todo.length > 0) {
      const [x, y] = todo.pop() ?? [0, 0];
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ] as const) {
        if (!open(nx, ny) || reached[ny * w + nx]) continue;
        reached[ny * w + nx] = 1;
        todo.push([nx, ny]);
      }
    }
    for (const [name, x, y] of places) {
      const [cx, cy] = cell(x, y);
      expect(reached[cy * w + cx], name).toBe(1);
      expect(env[(cy * w + cx) * 4 + 1], name).toBe(255);
    }
  });
});

it('asks for the credit of OpenStreetMap where the coast or the lakes come from it', () => {
  const from = PRESETS.filter((p) => /[Cc]oast[^.:]*: © OpenStreetMap/.test(p.why)).map((p) => p.id);
  expect(from).toContain('city-london');
  expect(from).toContain('tokyo');
  expect(PRESETS.filter((p) => p.osmMap).map((p) => p.id)).toEqual(from);
});

describe.each(rails)('the rails %s', (_, file) => {
  it('are lines inside the dish, with the attribution of OpenStreetMap and the day of the download', () => {
    expect(file.attribution).toBe('Rails: © OpenStreetMap contributors (ODbL 1.0)');
    expect(file.fetched).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Array.isArray(file.lines)).toBe(true);
    const lines = file.lines as unknown[];
    const whole = (line: unknown): line is number[] =>
      Array.isArray(line) &&
      line.length % 2 === 0 &&
      line.length >= 4 &&
      line.every((v) => typeof v === 'number' && Number.isFinite(v));
    expect(lines.filter((line) => !whole(line))).toEqual([]);
    let far = 0;
    for (const xy of lines.filter(whole))
      for (let i = 0; i < xy.length; i += 2) far = Math.max(far, Math.hypot(xy[i] ?? 0, xy[i + 1] ?? 0));
    expect(far).toBeLessThanOrEqual(0.4725 + 1e-4);
  });
});
