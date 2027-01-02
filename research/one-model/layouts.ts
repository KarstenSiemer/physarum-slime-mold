// Layouts that the checks need and the app does not have. Each names the scene that gives its arena, its start and its
// model of today; `env` takes the place of the shapes, and `grid` that of the grid of joined.ts. Add yours here: a run calls it
// by its name, as a scene.
import type { Settings } from '../../src/model/params.ts';
import { presetById, type EnvShape } from '../../src/model/presets.ts';
import { FIELDS } from './fields.ts';
import type { Grid } from './joined.ts';

export interface Layout {
  base: string;
  env: EnvShape[];
  /** Settings of the scene that the layout changes: arena or start, never a value of the model. */
  patch?: Partial<Pick<Settings, 'boundary' | 'layout'>>;
  grid?: Grid;
}

/** Three equal foods at the corners of an equal triangle around the middle (Nakagaki et al. 2004). */
const triangle = (radius: number, r: number): EnvShape[] =>
  [-90, 30, 150].map((deg) => {
    const at = (v: number) => Math.round(radius * v * 1e4) / 1e4;
    const angle = (deg * Math.PI) / 180;
    return { kind: 'food', at: [at(Math.cos(angle)), at(Math.sin(angle))], r };
  });

const shapesOf = (id: string) => presetById(id)?.env ?? [];

// Slime everywhere is the dish of Reid et al. 2012 without the trap: 86 mm wide on a grid of 90.75 mm. The controls of that paper need
// the same dish without slime, and both with the trap: a sheet of 52 mm with arms of 35 mm in the middle of the dish (outer sizes),
// open toward the start, with the glucose behind its base. The paper does not give the places of the start and of the glucose.
// The sheet is a wall here. In the paper the glucose spreads below the sheet; the scent of the app ends after about 14 cells, so it never comes there.
const dish = shapesOf('slime-everywhere').filter((e) => e.kind !== 'slime');
const coat = shapesOf('slime-everywhere').filter((e) => e.kind === 'slime');
const trap = (): EnvShape[] => {
  const [mm, r] = [1 / 90.75, 0.008];
  const [x, y] = [26 * mm - r, 17.5 * mm - r];
  const bar = (at: [number, number], to: [number, number]): EnvShape => ({ kind: 'wall', at, to, r });
  return [bar([-x, y], [x, y]), bar([-x, y], [-x, -y]), bar([x, y], [x, -y])];
};
const [entrance, exit, ...corn] = shapesOf('corn-maze') as [EnvShape, EnvShape, ...EnvShape[]];

export const EXTRA: Record<string, Layout> = {
  ...FIELDS,
  'dish-blank': { base: 'slime-everywhere', env: dish },
  'trap-blank': { base: 'slime-everywhere', env: [...dish, ...trap()] },
  'trap-slimed': { base: 'slime-everywhere', env: [...dish, ...trap(), ...coat] },
  // The Corn maze filled with plasm at the start (Nakagaki et al. 2000), and grown from its exit, where the colony meets the detours.
  'corn-full': { base: 'corn-maze', env: shapesOf('corn-maze'), patch: { layout: 'mixed' } },
  'corn-exit': { base: 'corn-maze', env: [exit, entrance, ...corn] },
  // The dish of the scene Steiner tree, its foods as far from the middle as there, and as large.
  'three-foods': { base: 'steiner', env: triangle(0.2121, 0.0135) },
  // Shortest path with very large foods: 20 mm wide, their middles on the rim. The blocks in the photos of Nakagaki et al.
  // 2004 are smaller, 10 to 12 mm or more, and only a corner or a side of them lies in the dish.
  'rim-foods': {
    base: 'shortest-path',
    env: [-0.472, 0.472].map((x) => ({ kind: 'food', at: [x, 0], r: 0.313 })),
  },
  // The same with round foods that lie inside the dish and touch its rim: 10 mm and 13 mm wide.
  'two-foods-10': {
    base: 'shortest-path',
    env: [-0.315, 0.315].map((x) => ({ kind: 'food', at: [x, 0], r: 0.157 })),
  },
  'two-foods-13': {
    base: 'shortest-path',
    env: [-0.272, 0.272].map((x) => ({ kind: 'food', at: [x, 0], r: 0.2 })),
  },
  // Steiner tree with foods about 5 mm wide, a third of the way apart as in the scene.
  'four-foods-5': {
    base: 'steiner',
    env: [-0.15, 0.15].flatMap((x) =>
      [-0.15, 0.15].map((y) => ({ kind: 'food' as const, at: [x, y] as const, r: 0.08 })),
    ),
  },
  // Baumgarten 2015: a piece of plasm at one side of plain agar, no food. It grows into the field of view of the camera.
  'coarsening-side': {
    base: 'coarsening',
    env: [{ kind: 'start', at: [-0.45, 0], r: 0 }],
    patch: { boundary: 'box', layout: 'food' },
  },
};
