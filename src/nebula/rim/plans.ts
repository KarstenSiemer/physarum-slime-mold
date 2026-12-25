/**
 * The rules of the agents: Closed rim in three dimensions. The values come from a search on the processor. Lengths are
 * in cells and times in steps, for every size of the volume.
 */
export interface RimRules {
  /** Angle of the six sensors around the heading, and of a turn, degrees. */
  sensorAngle: number;
  turnAngle: number;
  /** Cells to the sensors on thin trail, and what a thick trail adds. */
  sensor: number;
  sensorAdd: number;
  /** Cells per step on thin trail, and what a thick trail adds. */
  step: number;
  stepAdd: number;
  /** The trail that counts as thick, and how far ahead an agent looks for it. */
  thick: number;
  look: number;
  /** A step is longer or shorter by up to this share. */
  stepNoise: number;
  randomTurn: number;
  /** Agents of a cell that count, at most; their trail is the root of their number. */
  crowd: number;
  deposit: number;
  decay: number;
  /** Fly out: from this trail on, and how likely, first and later, and the steps between which it changes
   *  in a volume of 224 cells: a larger one takes longer to fill. */
  flyAbove: readonly [number, number];
  flyChance: readonly [number, number];
  flyChange: readonly [number, number];
  /** Mean steps of a flight. */
  flight: number;
  /** A slow stream that bends the tubes: cells per step, about how long its waves are in cells, and steps of a turn. */
  drift: number;
  driftWave: number;
  driftTurn: number;
  /** The steps between which the stream begins, as `flyChange`: in a young colony it would push parts over the edge. */
  driftChange: readonly [number, number];
  /** Radius of the first ball, in sides of the box. */
  start: number;
}

export const RULES: Readonly<RimRules> = {
  sensorAngle: 34,
  turnAngle: 32,
  sensor: 4,
  sensorAdd: 30,
  step: 0.9,
  stepAdd: 4.7,
  thick: 30,
  look: 5,
  stepNoise: 0.7,
  randomTurn: 0.06,
  crowd: 64,
  deposit: 5,
  decay: 0.3,
  flyAbove: [20, 20],
  flyChance: [0.004, 0.006],
  flyChange: [420, 820],
  flight: 40,
  drift: 0.2,
  driftWave: 112,
  driftTurn: 1000,
  driftChange: [130, 330],
  start: 0.09,
};

type Color = readonly [number, number, number];
/** Six colours from thin trail to the thickest, and the colour of young parts. */
export type RimColors = readonly [Color, Color, Color, Color, Color, Color, Color];

/** Choices for `look.colors`. */
export const PALETTES = {
  /** Deep blue, blue, violet, rose, orange, cream; young parts are teal. */
  nebula: [
    [0.015, 0.06, 0.42],
    [0.02, 0.28, 0.66],
    [0.2, 0.12, 0.72],
    [0.74, 0.09, 0.46],
    [1.0, 0.3, 0.17],
    [1.0, 0.7, 0.38],
    [0.02, 0.62, 0.5],
  ],
  /** Wine, rust, orange, gold; young parts are rose. */
  ember: [
    [0.2, 0.015, 0.1],
    [0.42, 0.04, 0.1],
    [0.72, 0.1, 0.05],
    [0.95, 0.28, 0.05],
    [1.0, 0.55, 0.12],
    [1.0, 0.82, 0.45],
    [0.75, 0.12, 0.38],
  ],
  /** Deep green, sea green, mint, pale gold; young parts are blue. */
  moss: [
    [0.01, 0.12, 0.16],
    [0.02, 0.32, 0.28],
    [0.06, 0.55, 0.28],
    [0.4, 0.68, 0.16],
    [0.92, 0.7, 0.18],
    [1.0, 0.86, 0.5],
    [0.05, 0.38, 0.72],
  ],
  /** Night blue, steel, ice, white; young parts are violet. */
  ice: [
    [0.02, 0.05, 0.22],
    [0.03, 0.18, 0.48],
    [0.08, 0.42, 0.72],
    [0.35, 0.68, 0.86],
    [0.78, 0.88, 0.94],
    [1.0, 0.93, 0.85],
    [0.36, 0.22, 0.8],
  ],
} as const satisfies Record<string, RimColors>;

/** The look of the picture. Every light has a number: 0 turns it off. */
export interface RimLook {
  colors: RimColors;
  /** Light that a cell with trail 1 takes away, and the least trail that shines. */
  dens: number;
  least: number;
  /** From this trail on a tube is firm; thinner trail is a veil. */
  firm: number;
  /** The slope against the trail where a tube ends: less makes tubes thinner. Every edge is sharp by it. */
  skin: number;
  /** Share of the wide density that the trail must pass: a thick tube gets a sharp edge. */
  edge: number;
  /** Light at the rim of a tube, and the shine of its wet skin. */
  rim: number;
  wet: number;
  /** The trail with the warmest colour. */
  warm: number;
  /** Shade by the slope of a tube, and by what lies towards the lamp. */
  shade: number;
  dark: number;
  gain: number;
  glow: number;
  stars: number;
  clouds: number;
  /** Cells between two reads along a ray, near the eye. */
  stride: number;
  /** Nothing shows nearer than this, and all of it from `open` cells more on. */
  near: number;
  open: number;
  /** Vertical field of view, degrees. */
  fov: number;
}

export const LOOK: Readonly<RimLook> = {
  colors: PALETTES.nebula,
  dens: 0.15,
  least: 0.45,
  firm: 3,
  skin: 0.55,
  edge: 0.2,
  rim: 0.35,
  wet: 0.25,
  warm: 32,
  shade: 0.9,
  dark: 0.12,
  gain: 0.95,
  glow: 0.22,
  stars: 0.5,
  clouds: 0.6,
  stride: 0.7,
  near: 8,
  open: 16,
  fov: 60,
};

export interface RimSettings {
  agents: number;
  /** Cells per side of the volume; a multiple of 32. */
  cells: number;
  rules: RimRules;
  look: RimLook;
  /** Steps of the agents per second of a live view. The picture blends between two steps. */
  pace: number;
  /** Pixels of the picture per ray, along each side, in a live view. */
  scale: number;
  /** Share of the last picture that stays, in a live view. */
  keep: number;
}

export const DEFAULTS: Readonly<RimSettings> = {
  agents: 1_500_000,
  cells: 224,
  rules: RULES,
  look: LOOK,
  pace: 30,
  scale: 2,
  keep: 0.8,
};

export interface RimPlan {
  settings: RimSettings;
  /** Pixels of a live picture, at most. */
  pixels: number;
}

/**
 * From the largest to the smallest. The last one also runs on phones and tablets. A small volume fills in fewer steps, so
 * it makes fewer of them per second: the colony then grows as fast as in a large one.
 */
export const PLANS: readonly RimPlan[] = [
  { settings: { ...DEFAULTS, agents: 7_500_000, cells: 384 }, pixels: 3.7e6 },
  { settings: { ...DEFAULTS, agents: 2_000_000, cells: 256 }, pixels: 2.6e6 },
  { settings: DEFAULTS, pixels: 2.6e6 },
  { settings: { ...DEFAULTS, agents: 550_000, cells: 160, pace: 22 }, pixels: 1.6e6 },
  { settings: { ...DEFAULTS, agents: 280_000, cells: 128, pace: 18 }, pixels: 1.0e6 },
];

/** A small one that also a processor without a graphics card runs, for the tests. */
export const TINY: RimPlan = { settings: { ...DEFAULTS, agents: 35_000, cells: 64 }, pixels: 6e4 };

/**
 * Bytes on the graphics card, without small buffers (rim.ts): two volumes of 8 B and marks of 2 B per cell, three coarse
 * volumes, two lists of the agents, and the textures of a live picture.
 */
export function rimBytes(
  { agents, cells, scale }: Pick<RimSettings, 'agents' | 'cells' | 'scale'>,
  pixels: number,
): number {
  const volume = cells ** 3 * (2 * 8 + 2) + (cells / 4) ** 3 * 3 * 8;
  return volume + agents * 2 * 16 + pixels * (10 / scale ** 2 + 3 * 8 + 8 / 3);
}

/** Bytes more while a film is made with pictures of this many pixels. */
export const filmBytes = (pixels: number) => pixels * (10 + 2 * 8 + 8 / 3);

/** The largest volume that starts by itself. A larger one needs a strong graphics card, which no browser tells us. */
const USUAL_CELLS = DEFAULTS.cells;

/**
 * The plan of a device: the smallest on a touch device, else the largest usual one that fits into `budget` bytes. With
 * full power (ADR 0124), which a person turns on, the largest of all that fits.
 */
export function rimPlanFor(budget: number, touch: boolean, fullPower = false): RimPlan {
  const small = PLANS.at(-1);
  if (!small) throw new Error('No plan.');
  if (touch) return small;
  const usual = (p: RimPlan) => fullPower || p.settings.cells <= USUAL_CELLS;
  return PLANS.find((p) => usual(p) && rimBytes(p.settings, p.pixels) <= budget) ?? small;
}

/** The plans to choose from, from the smallest: all that fit into `budget` bytes, and always the one that runs. */
export function rimChoicesFor(own: RimPlan, budget: number): RimPlan[] {
  return [...new Set([...PLANS, own])]
    .filter((p) => p === own || rimBytes(p.settings, p.pixels) <= budget)
    .sort((a, b) => a.settings.agents - b.settings.agents);
}
