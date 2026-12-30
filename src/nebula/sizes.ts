import { EXPONENT } from './rule';

/** Values of the picture and the rule. `agents` is the one number to turn down on a slow machine. */
export interface NebulaSettings {
  agents: number;
  /** Cells per side of the volume; a multiple of 32. */
  cells: number;
  /** Knots of the web. */
  knots: number;
  /** Seconds until the web has reached its last knot. */
  growth: number;
  /** Cells to the sensor and per step, at speed 1, in a volume of 224 cells; other volumes scale them. */
  sense: number;
  stride: number;
  /** Widest angle of the side sensor, degrees. */
  cone: number;
  /** How strictly an agent prefers the stronger trail (rule.ts). */
  exponent: number;
  /** Scent of an agent against a point of the web. */
  deposit: number;
  /** Length of a streak, in the same cells, and points of light in it. */
  streak: number;
  samples: number;
  exposure: number;
  /** Blur before and behind the sharp depth, pixels at a height of 1200. */
  aperture: number;
  /** Share of the last picture that stays. */
  keep: number;
  bloom: number;
  /** Light of the clouds. */
  gas: number;
  /** Density of a region, against the mean of the box, that starts to glow warm. */
  warm: number;
  /** Light of a lone agent at the start. */
  dust: number;
}

export const DEFAULTS: Readonly<NebulaSettings> = {
  agents: 1_500_000,
  cells: 224,
  knots: 400,
  growth: 9,
  sense: 11.5,
  stride: 0.35,
  cone: 15,
  exponent: EXPONENT,
  deposit: 0.0002,
  streak: 1.9,
  samples: 5,
  exposure: 2.6,
  aperture: 1.7,
  keep: 0.92,
  bloom: 0.42,
  gas: 0.17,
  warm: 2,
  dust: 1.2,
};

/** What a device gets: the settings and the most pixels of a picture. A larger window is drawn smaller and stretched. */
export interface Plan {
  settings: NebulaSettings;
  pixels: number;
}

/**
 * From the largest to the smallest; the last one also runs on phones and tablets. The person chooses among them by the
 * number of agents. Few agents in a fine volume look like sand, so the volume and the picture get smaller with them, and
 * each agent lays more points of light. A coarse volume holds no such dense regions, so the warm colours begin earlier.
 */
export const PLANS: readonly Plan[] = [
  { settings: DEFAULTS, pixels: 2.6e6 },
  { settings: { ...DEFAULTS, agents: 750_000, cells: 160, knots: 300, samples: 6, warm: 1.85 }, pixels: 2e6 },
  { settings: { ...DEFAULTS, agents: 350_000, cells: 128, knots: 240, samples: 7, warm: 1.7 }, pixels: 1.2e6 },
];

/** A nebula that also a processor without a graphics card draws, for the tests (`?nebula=tiny`). */
export const TINY: Plan = {
  settings: { ...DEFAULTS, agents: 20_000, cells: 64, knots: 40, growth: 1, samples: 2 },
  pixels: 6e4,
};

/**
 * Pixels along a side of the picture for one ray of the clouds: live, and for a still or a film. Live, 2 took about a
 * quarter more time than 4 and showed little more (ADR 0141).
 */
export const GAS_SIDE = 4;
export const FINE_GAS = 2;

/** Bytes on the graphics card, without small buffers (nebula.ts). */
export function nebulaBytes(
  { agents, cells }: Pick<NebulaSettings, 'agents' | 'cells'>,
  pixels: number,
  side = GAS_SIDE,
): number {
  const volume = cells ** 3 * (2 * 8 + 4) + (cells / 4) ** 3 * 2 * 8;
  // Light 12 B, three pictures of 8 B, the levels of the glow a third of a picture, depths at a quarter size.
  const picture = pixels * (12 + 3 * 8 + 8 / 3 + (8 + 2) / 16 + 8 / side ** 2);
  return volume + agents * 2 * 16 + picture;
}

/** The plan of a device: the smallest on a touch device, else the largest that fits into `budget` bytes. */
export function planFor(budget: number, touch: boolean): Plan {
  const small = PLANS.at(-1);
  if (!small) throw new Error('No plan.');
  if (touch) return small;
  return PLANS.find((p) => nebulaBytes(p.settings, p.pixels) <= budget) ?? small;
}

/** The plans to choose from: all that fit into `budget` bytes, and always the one that runs. */
export function choicesFor(own: Plan, budget: number): Plan[] {
  const fits = [...PLANS, own].filter((p) => p === own || nebulaBytes(p.settings, p.pixels) <= budget);
  return [...new Set(fits)].sort((a, b) => a.settings.agents - b.settings.agents);
}

/** Pixels of one side at most: the limit of a texture that every WebGPU device has. */
const WIDEST = 8192;

/**
 * Size of the picture for a window of this size in CSS pixels: sharp up to `most` pixels. `part` makes both sides
 * smaller by this factor, for a graphics card that is too slow.
 */
export function pictureSize(width: number, height: number, ratio: number, most: number, part = 1): [number, number] {
  const [w, h] = [Math.max(1, width), Math.max(1, height)];
  const scale = part * Math.min(ratio, Math.sqrt(most / (w * h)), WIDEST / Math.max(w, h));
  return [Math.max(16, Math.round(w * scale)), Math.max(16, Math.round(h * scale))];
}
