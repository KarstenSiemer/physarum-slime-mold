// The joined model on the plan of any scene of src/model/presets.ts. The check of ADR 0133 and ADR 0134 against the real
// slime mold runs through this file: one set of values for every scene, and no value of its own for any of them.
//
// FROM THE MODEL (the settings of the scene Living dish, read from presets.ts and not copied):
//   strain (Closed rim: sensors, steps, Random turn, deposit, decay, crowd), density 1.2, Capacity 1.68, step order, the weights
//   of food and light and the decay of their scent, the flow (strength 24, 8 neighbours, base, full level), Growth on the trail,
//   Slime life time, Slime repels, and the look. Reason: these are the organism. They must not change with the dish.
// FROM THE SCENE:
//   boundary   the arena is a part of the experiment
//   env        walls, foods, light, electrodes, painted slime and start spots, in the frame of the arena (EnvShape)
//   layout     where the plasm lies at step 0: a full sheet (mixed), one place (food), a line. A part of the protocol
//   strains    their number, their colors and who flees whom (attraction). All other values of a strain are the model's
//   lightShuts only in the circuits: there light is the switch of the apparatus and no rule of the organism (ADR 0132)
// FROM NEITHER:
//   lattice      GRIDS below: the size of the dish in mm times one fixed scale
//   supplyReach  2,200 cells on 896, fitted to the grid as the app does it (fitReach() in src/ui/state.svelte.ts), and 1.35 times
//                the longest way of the plan where that is more (WAYS, ADR 0147)
// DROPPED, because they need one agent per cell or are the old way to the same end:
//   collisions, growth and shrinkage, territory and front flux, Covered food, Mean window, Random shrinkage, Flow strength of
//   the scene, Food strength and Light strength of the scene.
import { constrain, globalSpec, type Lattice, type Settings, type Strain } from '../../src/model/params.ts';
import { presetById, type EnvShape } from '../../src/model/presets.ts';
import { EXTRA } from './layouts.ts';

/**
 * The scale: 7 cells for each cell of 0.537 mm of today's Y-maze and Tokyo, so 13.04 cells are 1 mm and a cell is 0.0767 mm.
 * On this grid the rules of slime were chosen and passed (903 x 630 cells, ADR 0134).
 */
export const CELLS_PER_MM = 7 / 0.537;

/** How the grid of a scene was found. */
export type Basis =
  | 'size' // the experiment gives a size, and the grid is that size times the scale
  | 'twice' // no size is known: twice as many cells as today along each side
  | 'small' // the experiment gives a size, but it does not fit: the dish is smaller than the real one
  | 'own'; // the grid of the scene Living dish

export interface Grid {
  lattice: Lattice;
  basis: Basis;
  why: string;
}
const twice = (w: number, h: number, why = 'no size known'): Grid => ({ lattice: [2 * w, 2 * h], basis: 'twice', why });
const size = (w: number, h: number, why: string): Grid => ({ lattice: [w, h], basis: 'size', why });
const small = (w: number, h: number, why: string): Grid => ({ lattice: [w, h], basis: 'small', why });
const Y = size(903, 630, 'arms of 40 mm (Reid 2012), 7 times the grid of today');
const TOKYO = small(1024, 1024, 'the land is 170 mm wide in Tero 2010: 3,584 cells. Here 0.29 of that');
const CITY = small(1024, 1024, 'as Tokyo; no experiment with this map');

/** Every scene that needs a check. The scenes of Jones 2010 and the eight looks stay as they are and are not here. */
export const GRIDS: Record<string, Grid> = {
  'living-dish': { lattice: [896, 896], basis: 'own', why: 'the grid of the scene' },
  'y-maze': Y,
  'y-maze-both': Y,
  'y-maze-blank': Y,
  'slime-everywhere': size(1183, 1183, 'dish of 86 mm (Reid 2012), 7 times the grid of today'),
  light: twice(384, 384),
  crown: small(1536, 1004, 'the scene is 279 mm wide at 0.537 mm per cell. Here 0.42 of that'),
  maze: size(768, 480, 'the way is 1,115 cells = 85 mm; Nakagaki 2000: 77 to 86 mm'),
  'foraging-maze': size(768, 480, 'the walls of the Maze'),
  'snail-maze': size(936, 936, 'outer ring of 70 mm (Adamatzky 2012)'),
  'corn-maze': size(960, 640, '74 mm wide, near the 70 mm of Adamatzky 2012'),
  'shortest-path': size(416, 416, 'dish of 30 mm: the sheet of Nakagaki 2004'),
  steiner: size(416, 416, 'dish of 30 mm: the sheet of Nakagaki 2004'),
  shrinking: twice(300, 300),
  coarsening: twice(400, 400, 'holds the window of 35 x 26 mm (456 x 339 cells) of Baumgarten 2015'),
  electrotaxis: size(1304, 1252, 'plate of 100 mm (Tsuda 2011)'),
  voronoi: twice(239, 239),
  tokyo: TOKYO,
  'tokyo-light': TOKYO,
  'tokyo-rivals': TOKYO,
  'food-ring': twice(384, 384),
  'rival-networks': twice(384, 384),
  'two-networks': twice(480, 320),
  'three-networks': small(1024, 1024, 'the grid of today: 2,048 needs Full power'),
  ...Object.fromEntries(
    ['london', 'paris', 'berlin', 'madrid', 'rome', 'moscow', 'seoul', 'beijing'].map((c) => [`city-${c}`, CITY]),
  ),
  ...Object.fromEntries(
    ['germany', 'usa'].map((c) => [`country-${c}`, small(1024, 1024, 'the grid of today; 2,048 needs Full power')]),
  ),
  'country-japan': small(1536, 1536, 'on 1,024 the tubes cover 80 % of the land'),
  'gate-or-and': twice(576, 224),
  'stair-light': twice(270, 100),
  'two-of-three': twice(270, 140),
  'one-plus-one': twice(270, 155),
  'adds-0-to-3': twice(591, 230),
};

/** The Supply reach on a grid with `side` cells on the long side: fitReach() of src/ui/state.svelte.ts, line for line. */
export function reachOn(side: number, own: Pick<Settings, 'supplyReach' | 'lattice'>): number {
  const { min, max, step } = globalSpec.supplyReach;
  const before = Math.max(...(own.lattice ?? [side]));
  return Math.min(max, Math.max(min + step, Math.ceil((own.supplyReach * side) / before / step) * step));
}

/** The longest way from the start to an open cell, in cells, where the reach of the model is too short (way.test.ts). */
export const WAYS: Record<string, number> = { 'snail-maze': 3263, 'corn-maze': 3266 };
const spared = (way: number) => Math.ceil((1.35 * way) / 50) * 50;

export interface Run {
  settings: Settings;
  env: EnvShape[];
  /** The scene that gives the arena, the start and the strains. */
  base: string;
}

/** The settings and shapes of a scene of the app, or of a layout of layouts.ts. */
function sceneOf(id: string): Run & { grid: Grid | undefined } {
  const extra = EXTRA[id];
  const preset = presetById(extra?.base ?? id);
  if (!preset) throw new Error(`no scene ${id}`);
  // A scene that moved to the joined model has its settings of before as a version (ADR 0147).
  const before = preset.earlier?.extended ?? preset.earlier?.jones ?? preset.settings;
  const settings = { ...before(), ...extra?.patch };
  return { settings, env: extra?.env ?? preset.env ?? [], base: preset.id, grid: extra?.grid };
}

/** The scene as the app had it before it moved to the joined model, or as it is. */
export function today(id: string, patch: Partial<Settings> = {}): Run {
  const s = sceneOf(id);
  return { ...s, settings: constrain({ ...s.settings, ...patch }) };
}

/**
 * The scene with the joined model. `patch` is for a test of the model itself, such as another grid. The runner writes it
 * into the log. A verdict on a scene uses no patch.
 */
export function joined(id: string, patch: Partial<Settings> = {}): Run {
  const model = presetById('living-dish')?.settings();
  const s = sceneOf(id);
  const grid = s.grid ?? GRIDS[id] ?? GRIDS[s.base];
  const strain = model?.strains[0];
  if (!model || !strain) throw new Error('no scene Living dish');
  if (!grid) throw new Error(`${id} stays on its own model and has no grid here`);
  const lattice = patch.lattice ?? grid.lattice;
  const strains = s.settings.strains.map(({ color, attraction, share }): Strain => ({
    ...strain,
    color,
    share,
    attraction: [...attraction],
  }));
  // One strain alone keeps the weight of its own trail: the one of the model.
  if (strains.length === 1 && strains[0]) strains[0].attraction = [...strain.attraction];
  const settings = constrain({
    ...model,
    lattice: [lattice[0], lattice[1]],
    boundary: s.settings.boundary,
    layout: s.settings.layout,
    lightShuts: s.settings.lightShuts,
    supplyReach: Math.max(
      reachOn(Math.max(...lattice), model),
      spared(((WAYS[id] ?? 0) * Math.max(...lattice)) / Math.max(...grid.lattice)),
    ),
    strains,
    ...patch,
  });
  return { settings, env: s.env, base: s.base };
}
