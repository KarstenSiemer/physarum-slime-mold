// The maps of the scenes of cities and countries (research/maps/SPEC.md). research/maps/build.ts writes one file per
// map into src/model/maps/, each with `export const MAP: MapData`, from the config of the map in
// research/maps/regions/. This file holds their type and turns a map into the shapes of a scene, as tokyoShapes() does
// for the scene Tokyo rail network.
import type { EnvShape } from './presets';

/** A map in the frame of a dish (EnvShape): x to the east, y to the south, the unit the short side of the grid. */
export interface MapData {
  id: string;
  /** km per unit of the dish frame. */
  kmPerUnit: number;
  /**
   * The cells of the grid on a side. The sizes of the food and the walls are those of Tokyo in cells, so on 1024 cells
   * they are half as many units as on 512.
   */
  grid: 512 | 1024;
  /**
   * The foods of the hub. A city's hub is seven foods, as Tokyo in the model of Tero et al. 2010. A country's hub is
   * one: at its scale seven would cover 25 to 136 km on 1024 cells and leave no room for the cities near the capital.
   */
  hubFoods: 1 | 7;
  /**
   * The least distance of two places in the dish frame (research/maps/SPEC.md): 0.04 for a city, 0.015 for a country on
   * 1024 cells.
   */
  spacing: number;
  /** The places in the dish frame, the hub first: name, x, y. */
  places: readonly (readonly [string, number, number])[];
  /** The walls: polylines in the dish frame, each a flat list x0, y0, x1, y1, … */
  walls: readonly (readonly number[])[];
}

/** A food source: the food of Tokyo in the frame of a dish, TOKYO_FOOD_RADIUS 0.009 × TOKYO_SCALE 0.965. */
export const MAP_FOOD_RADIUS = 0.0087;
/** A wall: the coast of Tokyo in the frame of a dish, TOKYO_WALL_RADIUS 0.004 × TOKYO_SCALE 0.965. */
export const MAP_WALL_RADIUS = 0.0039;

/**
 * The hub is seven food sources, as Tokyo: one at the place and six around it. TOKYO_DABS × TOKYO_SCALE 0.965,
 * rounded to 4 decimals: the six lie 0.0174 from the centre.
 */
export const MAP_DABS = [
  [0, 0],
  [0.0174, 0],
  [-0.0174, 0],
  [0.0087, 0.0151],
  [0.0087, -0.0151],
  [-0.0087, 0.0151],
  [-0.0087, -0.0151],
] as const;

/**
 * The scene's food and walls (EnvShape): the hub's food sources first (seven or one), then the other places, then one wall per
 * segment of the walls. `starts`: places whose food comes before all others, in this order, one food for each (for
 * the hub the one at its centre). The start layout on food puts the colony of a strain on each of them (ADR 0032).
 */
export function mapShapes(map: MapData, starts: readonly string[] = []): EnvShape[] {
  const cell = 512 / map.grid;
  const first: (EnvShape | undefined)[] = starts.map(() => undefined);
  const rest: EnvShape[] = [];
  map.places.forEach(([name, x, y], place) => {
    (place === 0 && map.hubFoods === 7 ? MAP_DABS : [[0, 0] as const]).forEach(([dx, dy], dab) => {
      const food: EnvShape = { kind: 'food', at: [x + dx * cell, y + dy * cell], r: MAP_FOOD_RADIUS * cell };
      const start = dab === 0 ? starts.indexOf(name) : -1;
      if (start < 0) rest.push(food);
      else first[start] = food;
    });
  });
  const shapes: EnvShape[] = [...first.filter((f) => f !== undefined), ...rest];
  for (const line of map.walls)
    for (let i = 0; i + 3 < line.length; i += 2)
      shapes.push({
        kind: 'wall',
        at: [line[i] ?? 0, line[i + 1] ?? 0],
        to: [line[i + 2] ?? 0, line[i + 3] ?? 0],
        r: MAP_WALL_RADIUS * cell,
      });
  return shapes;
}
