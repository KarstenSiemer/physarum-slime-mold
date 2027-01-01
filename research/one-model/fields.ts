// The layouts for light, strains and fields that the checks need and the app does not have. layouts.ts takes them in.
import { presetById, type EnvShape } from '../../src/model/presets.ts';
import type { Layout } from './layouts.ts';

/** Cells of a box in its frame: 1.6 units along the long side, 1 along the short side (environment.ts). */
const box = (w: number, h: number) => ({
  at: (x: number, y: number): [number, number] => [(1.6 * (x - w / 2)) / w, (y - h / 2) / h],
  r: (cells: number) => cells / h,
});
const shapesOf = (id: string) => presetById(id)?.env ?? [];
const grid = (w: number, h: number, basis: 'size' | 'small' | 'own', why: string): NonNullable<Layout['grid']> => ({
  lattice: [w, h],
  basis,
  why,
});

/**
 * The field of Nakagaki et al. 2007: 1 x 2 cm full of plasm, foods in two opposite corners, light on the upper 70 % with one of the
 * foods inside. The brush of the light has a soft edge, so rows of thin strokes make the lit part: full light to 2 cells before
 * its edge, half of it on the edge.
 */
export const PRICE = { w: 261, h: 130, edge: 91, inset: 12, r: 8 } as const;
const price = (lit: boolean): EnvShape[] => {
  const { w, h, edge, inset, r } = PRICE;
  const f = box(w, h);
  const [thin, gap] = [4, 2.4];
  const rows = Array.from({ length: Math.ceil(edge / gap) + 1 }, (_, i): EnvShape => {
    const y = edge - 0.65 * thin - i * gap;
    return { kind: 'light', at: f.at(-20, y), to: f.at(w + 20, y), r: f.r(thin) };
  });
  return [
    { kind: 'food', at: f.at(inset, inset), r: f.r(r) },
    { kind: 'food', at: f.at(w - inset, h - inset), r: f.r(r) },
    ...(lit ? rows : []),
  ];
};
const field = grid(PRICE.w, PRICE.h, 'size', 'field of 20 x 10 mm (Nakagaki 2007)');

/**
 * The scene Crown of veins at the scale of the joined model: its neck is 14 x 40 cells of 0.537 mm, so 98 x 280 cells here. The free
 * ground is cut to 1,536 x 1,004 cells. Thick strokes make the two blocks of wall, thin ones their corners at the mouth.
 */
export const NECK = { w: 1536, h: 1004, wide: 98, long: 280 } as const;
const crown = (): EnvShape[] => {
  const { w, h, wide, long } = NECK;
  const f = box(w, h);
  const wall = (x: number, y: number, u: number, v: number, r: number): EnvShape => ({
    kind: 'wall',
    at: f.at(x, y),
    to: f.at(u, v),
    r: f.r(r),
  });
  const side = (s: number): EnvShape[] => {
    const edge = w / 2 + (s * wide) / 2;
    const out = w / 2 + s * (w / 2 + 200);
    return [
      wall(out, long / 2, edge + s * (long / 2), long / 2, long / 2),
      ...[40, 12, 3].flatMap((r) => [
        wall(out, long - r, edge + s * r, long - r, r),
        wall(edge + s * r, -r, edge + s * r, long - r, r),
      ]),
    ];
  };
  return [{ kind: 'food', at: f.at(w / 2, 56), r: f.r(35) }, ...side(-1), ...side(1)];
};

/** Two drops, 320 cells (25 mm) apart, each on a food of its own. */
const pair: EnvShape[] = [-0.4, 0.4].map((x) => ({ kind: 'food', at: [x, 0], r: 0.0135 }));
const plain = grid(640, 400, 'own', 'two drops 25 mm apart on plain agar; no size known');

const poles = shapesOf('electrotaxis');
/** One piece between the electrodes, as far from the cathodes as from the anodes (Tsuda 2011: pieces in the middle of the plate). */
const middle = poles.reduce((sum, e) => sum + e.at[0], 0) / Math.max(1, poles.length);
const piece: EnvShape = { kind: 'start', at: [middle, 0], r: 0 };
/**
 * The same with the electrodes at equal distances from the middle of the plate. In the scene of today they stand off the middle: the side of the
 * anodes has more room, and a piece that fills the plate has more area there. So `electro-mid` gives the verdict, not `electro-piece`.
 */
const centred = poles.map((e): EnvShape => ({ ...e, at: [e.at[0] - middle, e.at[1]] }));
const centre: EnvShape = { kind: 'start', at: [0, 0], r: 0 };

export const FIELDS: Record<string, Layout> = {
  price: { base: 'light', env: price(true), patch: { boundary: 'box', layout: 'mixed' }, grid: field },
  'price-dark': { base: 'light', env: price(false), patch: { boundary: 'box', layout: 'mixed' }, grid: field },
  'electro-piece': { base: 'electrotaxis', env: [piece, ...poles], patch: { layout: 'food' } },
  'electro-mid': { base: 'electrotaxis', env: [centre, ...centred], patch: { layout: 'food' } },
  'electro-none': { base: 'electrotaxis', env: [centre], patch: { layout: 'food' } },
  'voronoi-blank': { base: 'voronoi', env: shapesOf('voronoi').filter((e) => e.kind !== 'light') },
  'crown-neck': {
    base: 'crown',
    env: crown(),
    grid: grid(NECK.w, NECK.h, 'small', 'the neck has its size, the ground is cut'),
  },
  // The encounter: two strains, and one strain in two drops. The second drop of one strain comes with `drops` of the job.
  'meet-two': { base: 'two-networks', env: pair, grid: plain },
  // Each half of the box is full of one strain from the start: to see what mixes the two after they touch.
  'meet-halves': { base: 'two-networks', env: pair, patch: { layout: 'bands' }, grid: plain },
  'meet-one': { base: 'food-ring', env: pair, patch: { boundary: 'box' }, grid: plain },
};
