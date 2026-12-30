import { OutOfMemoryError } from '../engine/gpu';
import { memoryBudget } from '../engine/sizing';
import type { KindId } from './address';
import { Nebula } from './nebula';
import {
  filmBytes,
  PALETTES,
  PLANS as RIM_PLANS,
  rimBytes,
  rimChoicesFor,
  rimPlanFor,
  TINY as RIM_TINY,
  type RimPlan,
} from './rim/plans';
import { FIRST, RimNebula } from './rim/rim';
import { errorOf, scoped } from './scoped';
import { choicesFor, FINE_GAS, nebulaBytes, planFor, PLANS, TINY, type Plan } from './sizes';

/** The speeds that a person chooses, on the page and for a film. */
export const SPEEDS = [0.25, 0.5, 1, 2] as const;
/** A film of the net can also be a time lapse: it need not keep up with the clock (ADR 0140). */
export const FILM_SPEEDS = [...SPEEDS, 3, 4, 6, 8] as const;

// The view knows a nebula only by what stands here, so both kinds have the same controls.

export type PaletteId = keyof typeof PALETTES;

/** A nebula that runs, of one of the two kinds. */
export interface Running {
  readonly kind: KindId;
  readonly agents: number;
  /** Cells per side of its volume. */
  readonly cells: number;
  /** The nebula itself. */
  readonly core: Nebula | RimNebula;
  readonly camera: { attach(element: HTMLElement): () => void; key(name: string): boolean; readonly moving: boolean };
  /** A part that is heavier than all after it: it is over in a few seconds. */
  readonly heavy: boolean;
  /** Seconds since its start, at normal speed. */
  readonly time: number;
  resize(width: number, height: number): void;
  frame(dt: number, target: GPUTextureView, paused?: boolean): void;
  /** Where the middle shows, in shares of the picture to the right and up of its middle. The star web fills it all. */
  aim?(right: number, up: number, atOnce: boolean): void;
  /** Draws this moment as a still of any size. The next live picture needs resize() before it. */
  photo(target: GPUTextureView, width: number, height: number): void;
  /** Its time as a film counts it: steps of the net, seconds of the star web. */
  readonly clock: number;
  /** How fast that time goes, per second of the page. */
  readonly pace: number;
  /**
   * Moves the clock on by `on` and draws a picture of a film, the mean of `samples`. Every film of a seed gets the same
   * ones; those of the star web can differ in the last digit. The next live picture needs resize() before it.
   */
  picture(target: GPUTextureView, width: number, height: number, samples: number, on: number): void;
  /** Frees the memory that only the pictures of a film take. */
  endFilm(): void;
  seed(seed: number): void;
  /** For reduced motion: runs until the nebula is grown, without a picture. The camera then stands still. */
  finish(stop: () => boolean): Promise<void>;
  /** 1 is normal. */
  setSpeed(speed: number): void;
  /** The camera does not move by itself: only a hand turns it and zooms. A new seed keeps it. */
  readonly pinned: boolean;
  pin(on: boolean): void;
  /** Says that a zoom pinned the camera. Only the growing net does so: its flight sets the distance. */
  onpin?: (() => void) | undefined;
  /** The camera stays where it is, while the net goes on to grow. Only the growing net. */
  holdCamera?(): void;
  /** Only a kind that has palettes. */
  setPalette?(palette: PaletteId): void;
  destroy(): void;
}

/** What a person chooses by the number of agents. */
export interface KindPlan {
  kind: KindId;
  agents: number;
  /** Cells per side of the volume. */
  cells: number;
  /** The clock (Running.clock) of a nebula that begins. */
  first: number;
  /** Pixels of a picture, at most. */
  pixels: number;
  /** Bytes on the graphics card while a film with pictures of this many pixels is made. */
  filmBytes(pixels: number): number;
  create(device: GPUDevice, format: GPUTextureFormat, seed: number): Promise<Running>;
}

export interface Device {
  /** Bytes that the view may take. */
  budget: number;
  touch: boolean;
  fullPower: boolean;
  /** For the tests: sizes that also a processor without a graphics card draws. */
  tiny: boolean;
}

/** This computer. `fullPower`: the switch of the app (ADR 0124). */
export const thisDevice = (fullPower: boolean, tiny: boolean): Device => ({
  budget: memoryBudget((navigator as { deviceMemory?: number }).deviceMemory, fullPower),
  touch: matchMedia('(pointer: coarse)').matches,
  fullPower,
  tiny,
});

export interface Kind {
  id: KindId;
  name: string;
  /** In one line, for the title of its button. */
  line: string;
  /** The seed of an address that names none. */
  seed: number;
  /** The canvas in words, for a screen reader. */
  label: string;
  /** What it is not. This line always shows, but for a film. */
  art: string;
  palettes: boolean;
  /** The plan that starts by itself, the plans to choose from, and all of them from the largest to the smallest. */
  plans(device: Device): { own: KindPlan; choices: KindPlan[]; all: KindPlan[] };
}

/** Steps of a finished web, and of a net in a volume of 224 cells, before the first picture with reduced motion. */
const GROWN = { stars: 900, growing: 600 } as const;
/** Pictures of the star web that make one still: each has other points of light, and the mean of them is smooth. */
const STILLS = 48;
/** Until this step the camera is on its way through the thick middle of a net of 224 cells. */
const WAY_IN = 330;
/** The own turn of the camera of the star web, radians per second. */
const TURN = 0.035;

const starPlan = (plan: Plan): KindPlan => ({
  kind: 'stars',
  agents: plan.settings.agents,
  cells: plan.settings.cells,
  pixels: plan.pixels,
  first: 0,
  filmBytes: (pixels) => nebulaBytes(plan.settings, pixels, FINE_GAS),
  async create(device, format, seed) {
    const core = await Nebula.create(device, format, seed, plan.settings);
    let still = false;
    let pinned = false;
    const turn = () => {
      core.camera.turn = still || pinned ? 0 : TURN * core.speed;
    };
    return {
      kind: 'stars',
      agents: plan.settings.agents,
      cells: plan.settings.cells,
      core,
      camera: core.camera,
      heavy: false,
      get pinned() {
        return pinned;
      },
      pin(on) {
        pinned = on;
        // A click on the button asks for the turn, also with reduced motion.
        if (!on) still = false;
        turn();
      },
      get time() {
        return core.time;
      },
      photo(target, width, height) {
        core.resize(width, height, FINE_GAS);
        for (let k = 0; k < STILLS; k++) core.frame(0, target, true);
      },
      get clock() {
        return core.time;
      },
      // Its own speed is in its steps.
      pace: 1,
      // The picture keeps the light of the last ones: a few of the same moment are enough.
      picture(target, width, height, samples, on) {
        core.resize(width, height, FINE_GAS);
        for (let k = 0; k < samples; k++) core.frame(k === 0 ? on : 0, target, k > 0 || on === 0);
      },
      endFilm: () => undefined,
      resize: core.resize.bind(core),
      frame: core.frame.bind(core),
      seed: core.seed.bind(core),
      async finish(stop) {
        still = true;
        turn();
        await core.finish(plan === TINY ? 30 : GROWN.stars, stop);
      },
      setSpeed(speed) {
        core.speed = speed;
        turn();
      },
      destroy: core.destroy.bind(core),
    };
  },
});

const rimPlan = (plan: RimPlan): KindPlan => ({
  kind: 'growing',
  agents: plan.settings.agents,
  cells: plan.settings.cells,
  pixels: plan.pixels,
  first: FIRST,
  filmBytes: (pixels) => rimBytes(plan.settings, 0) + filmBytes(pixels),
  async create(device, format, seed) {
    // A copy: the speed and the colours change while it runs.
    const settings = { ...plan.settings, look: { ...plan.settings.look } };
    const core = await RimNebula.create(device, format, seed, settings);
    const move = (speed: number) => {
      if (!core.camera.pinned) core.camera.setSpeed(speed, core.now);
    };
    const hold = () => {
      move(0);
    };
    return {
      kind: 'growing',
      agents: settings.agents,
      cells: settings.cells,
      core,
      camera: core.camera,
      get heavy() {
        return core.now < (WAY_IN * settings.cells) / 224;
      },
      get pinned() {
        return core.camera.pinned;
      },
      pin: core.camera.pin.bind(core.camera),
      set onpin(said: (() => void) | undefined) {
        core.camera.onpin = said;
      },
      aim: core.camera.hand.aim.bind(core.camera.hand),
      photo(target, width, height) {
        core.picture(target, width, height);
        core.endFilm();
      },
      get clock() {
        return core.now;
      },
      get pace() {
        return settings.pace;
      },
      picture(target, width, height, samples, on) {
        core.advance(on);
        core.picture(target, width, height, samples);
      },
      endFilm: core.endFilm.bind(core),
      get time() {
        return (core.now - FIRST) / plan.settings.pace;
      },
      resize: core.resize.bind(core),
      frame: core.frame.bind(core),
      seed(next) {
        move(1);
        core.seed(next);
      },
      async finish(stop) {
        move(1);
        // A larger volume takes longer to fill.
        await core.run(plan === RIM_TINY ? 30 : (GROWN.growing * settings.cells) / 224, stop);
        hold();
      },
      holdCamera: hold,
      setSpeed(speed) {
        settings.pace = plan.settings.pace * speed;
      },
      setPalette(palette) {
        settings.look.colors = PALETTES[palette];
      },
      destroy: core.destroy.bind(core),
    };
  },
});

/** Each plan of a kind has one KindPlan, so that the view can compare them. */
function share<P>(make: (plan: P) => KindPlan, own: P, choices: P[], all: readonly P[]) {
  const made = new Map<P, KindPlan>();
  const of = (plan: P) => {
    const known = made.get(plan) ?? make(plan);
    made.set(plan, known);
    return known;
  };
  return { own: of(own), choices: choices.map(of), all: all.map(of) };
}

/** What the view asks for in place of `plan` when that does not fit into the memory. */
export function smaller(plan: KindPlan, all: KindPlan[]): KindPlan | undefined {
  const i = all.indexOf(plan);
  return i < 0 ? undefined : all[i + 1];
}

/**
 * Makes the nebula of a plan with the pictures of `size`. A plan that does not fit into the memory gives way to the next
 * smaller one of `all`.
 */
export async function makeNebula(
  device: GPUDevice,
  plan: KindPlan,
  all: KindPlan[],
  seed: number,
  size: (plan: KindPlan) => [number, number],
): Promise<{ plan: KindPlan; nebula: Running }> {
  try {
    const nebula = await plan.create(device, navigator.gpu.getPreferredCanvasFormat(), seed);
    // The pictures take memory too.
    const error = errorOf(
      await scoped(device, () => {
        nebula.resize(...size(plan));
      }),
    );
    if (error) {
      nebula.destroy();
      throw error;
    }
    return { plan, nebula };
  } catch (err) {
    const next = smaller(plan, all);
    if (!(err instanceof OutOfMemoryError) || !next) throw err;
    return makeNebula(device, next, all, seed, size);
  }
}

export const KINDS: Readonly<Record<KindId, Kind>> = {
  growing: {
    id: 'growing',
    name: 'Growing net',
    line: 'Agents build a net of tubes themselves, and you fly through it',
    seed: 9,
    label: 'A net of glowing tubes that grows in space.',
    art: 'Art, no simulation of a nebula or of a slime mold',
    palettes: true,
    plans({ budget, touch, fullPower, tiny }) {
      const own = tiny ? RIM_TINY : rimPlanFor(budget, touch, fullPower);
      return share(rimPlan, own, rimChoicesFor(own, budget), RIM_PLANS);
    },
  },
  stars: {
    id: 'stars',
    name: 'Star web',
    line: 'Agents light up threads between bright points, with clouds of gas',
    seed: 21,
    label: 'Glowing threads and clouds in space.',
    art: 'Art, no simulation of a real nebula',
    palettes: false,
    plans({ budget, touch, tiny }) {
      const own = tiny ? TINY : planFor(budget, touch);
      return share(starPlan, own, choicesFor(own, budget), PLANS);
    },
  },
};

/** Small stripes of a palette, as CSS: from thin tubes to thick ones. */
export function paletteStripes(palette: PaletteId): string {
  // The colours are light, not values of a screen: the root makes them as bright as they look in the picture.
  const css = (color: readonly number[]) => `rgb(${color.map((v) => Math.round(255 * v ** (1 / 2.2))).join(' ')})`;
  return `linear-gradient(135deg, ${[1, 2, 3, 4].map((i, k) => `${css(PALETTES[palette][i as 1])} ${k * 33}%`).join(', ')})`;
}
export const PALETTE_NAMES: Readonly<Record<PaletteId, string>> = {
  nebula: 'Nebula',
  ember: 'Ember',
  moss: 'Moss',
  ice: 'Ice',
};
