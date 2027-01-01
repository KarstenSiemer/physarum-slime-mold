// The show without end (ADR 0126): the program, its clock, the camera, the switches of a circuit, the address and the
// waiting times. Pure: no Svelte, no engine and no clock of the browser, so tests run it with a made-up time.
import type { Settings } from '../../model/params';
import { presetById } from '../../model/presets';
import { LEVEL, STRAIN_PRESETS, takePreset } from '../../model/strain-presets';
import type { PaletteId } from '../../nebula/kinds';
import { SHARP } from '../film/film';

/** What every entry of the program has. */
interface Timed {
  /** Its name in the address. */
  readonly id: string;
  /** Steps per second. */
  readonly pace: number;
  /** The step at which the scene comes out of the dark: before it, the picture is empty or restless. */
  readonly from: number;
  /** The steps with the best pictures, chosen by eye. */
  readonly best: readonly [number, number];
  /** The step at which the scene begins to go into the dark. */
  readonly ends: number;
  /** A slow computer leaves the entry after so many seconds. Without it, after LONGEST times the seconds of its steps. */
  readonly most?: number;
}
/** A scene of the slime mold. */
export interface SceneEntry extends Timed {
  readonly kind: 'scene';
  /** The scene (presets.ts), if it is not the one with the id of the entry. */
  readonly scene?: string;
  /** What the show changes in the settings of the scene. */
  readonly settings?: Partial<Settings>;
  /** The preset (strain-presets.ts) that strain A takes, with its number of agents. The entry then has its name. */
  readonly strain?: string;
  /** The real rail network lies over the picture. */
  readonly rails?: true;
  /** The slow camera: out for a colony that grows from the middle, in for a picture that is full from the start. */
  readonly camera?: Move;
  /** A circuit turns one switch at a time: at the step `first`, and then again after `every` steps. */
  readonly flips?: { readonly first: number; readonly every: number };
}
/**
 * The growing net of the view Nebula (ADR 0127, ADR 0130), on a canvas and a graphics device of its own. It counts its time
 * in steps of a thirtieth of a second, on a graphics card that keeps up.
 */
export interface NetEntry extends Timed {
  readonly kind: 'net';
}
export type Entry = SceneEntry | NetEntry;
export type Move = 'in' | 'out';

/** The shape of a film: for the scenes that run on any grid. It is sharp up to 4K. */
const wide = (): Partial<Settings> => ({ lattice: [3072, 1728], resolution: 2048 });

/**
 * Neighbours never look alike, the last one and the first one too. Speeds and steps are chosen by eye from pictures at 2560 × 1440 (ADR 0126, with the
 * scenes that were left out).
 */
export const PROGRAM: readonly Entry[] = [
  {
    kind: 'scene',
    id: 'closed-rim',
    pace: 45,
    from: 200,
    best: [400, 2600],
    // The grid ends with the picture: soon after, the colony reaches the edge and comes in again on the other side.
    ends: 2600,
    settings: wide(),
    camera: 'out',
  },
  { kind: 'scene', id: 'siege', pace: 60, from: 60, best: [150, 2000], ends: 2400, camera: 'out' },
  // From step 8,000 on the tubes without flow close, and at the end the dead ends are empty. The steps come from the counts of 4 runs.
  { kind: 'scene', id: 'maze', pace: 120, from: 1000, best: [8000, 23500], ends: 24000 },
  { kind: 'scene', id: 'three-networks', pace: 60, from: 60, best: [400, 3600], ends: 3800 },
  // The ball grows for 12 s, then the camera flies in.
  { kind: 'net', id: 'growing-net', pace: 30, from: 0, best: [60, 1950], ends: 1950 },
  {
    kind: 'scene',
    id: 'silk',
    scene: 'closed-rim',
    strain: 'silk',
    pace: 60,
    from: 60,
    best: [100, 2800],
    ends: 3000,
    settings: wide(),
    camera: 'out',
  },
  {
    kind: 'scene',
    id: 'cyclones',
    pace: 90,
    from: 800,
    best: [1000, 5000],
    ends: 5000,
    settings: { resolution: 1536, slimeLife: 0 },
  },
  { kind: 'scene', id: 'city-paris', pace: 120, from: 250, best: [2000, 12_000], ends: 12_000, rails: true },
  { kind: 'scene', id: 'wide-weave', pace: 60, from: 100, best: [150, 4000], ends: 4000, camera: 'in' },
  {
    kind: 'scene',
    id: 'two-of-three',
    pace: 60,
    from: 60,
    best: [800, 4600],
    ends: 4600,
    flips: { first: 1300, every: 500 },
  },
];

/** For the e2e tests (`?show=tiny`): small grids. The first two are over after some steps, and only the key N ends the last. */
export const TINY: readonly Entry[] = [
  {
    kind: 'scene',
    id: 'closed-rim',
    pace: 60,
    from: 5,
    best: [5, 35],
    ends: 35,
    settings: { lattice: [320, 180] },
    camera: 'out',
    most: 100, // a runner of CI makes few steps per second, and the camera must move
  },
  {
    kind: 'scene',
    id: 'two-of-three',
    pace: 60,
    from: 5,
    best: [5, 35],
    ends: 35,
    flips: { first: 10, every: 10 },
    most: 100, // and a switch must turn
  },
  {
    kind: 'scene',
    id: 'tokyo',
    pace: 60,
    from: 5,
    best: [5, 60],
    ends: 1e6,
    // Its own grid of 1024 × 1024 is too slow for software graphics. The reach fits the small one.
    settings: { lattice: [256, 256], supplyReach: 650 },
  },
];
/** `?show=net`: the growing net between two scenes with the same passes. Only the key N ends the last one. */
export const TINY_NET: readonly Entry[] = [
  ...TINY.slice(0, 1),
  { kind: 'net', id: 'growing-net', pace: 30, from: 0, best: [0, 45], ends: 45, most: 200 },
  {
    kind: 'scene',
    id: 'silk',
    scene: 'closed-rim',
    strain: 'silk',
    pace: 60,
    from: 5,
    best: [5, 60],
    ends: 1e6,
    settings: { lattice: [320, 180] },
  },
];

export const sceneOf = (e: SceneEntry) => presetById(e.scene ?? e.id);
const strainOf = (e: SceneEntry) => STRAIN_PRESETS.find((p) => p.id === e.strain && p.world === 'shared');
/** The words of the view Nebula, here again: the start of the app does not load its code. */
const NET = { name: 'Growing net', line: 'Art, no simulation of a nebula or of a slime mold' } as const;
/** What the name over the picture says. */
export const titleOf = (e: Entry) => (e.kind === 'net' ? NET.name : (strainOf(e)?.name ?? sceneOf(e)?.name ?? ''));
/** The line below the name: a picture that is no simulation says so. */
export const lineOf = (e: Entry) => (e.kind === 'net' ? NET.line : undefined);

/** The colors of the net, one after the other. */
export const COLORS: readonly PaletteId[] = ['nebula', 'ember', 'ice', 'moss'];
/**
 * The net that comes as number `n` (from 0). `random`: from 0 to 1, without 1. `moves`: the show has its slow camera, and the
 * system wants no reduced motion. Without it, the camera stays outside, and the colony grows before it.
 */
export const netOf = (n: number, random: number, moves: boolean) => ({
  seed: 1 + Math.floor(random * 999_999),
  palette: COLORS[n % COLORS.length] ?? 'nebula',
  still: !moves,
});

/** After so many faults one after the other the net rests, for this long the first time, in ms. */
const MOST_FAULTS = 2;
const REST_MS = 3_600_000;

/**
 * The faults of the net: it could not start or go on, or its picture did not come. A stream runs for days, so no fault ends
 * it for good: after the second one in a row it rests for an hour, and after each more for twice as long.
 */
export class Faults {
  private count = 0;
  private until = -Infinity;

  /** `now`: any clock, in ms. */
  add(now: number) {
    this.count++;
    if (this.count >= MOST_FAULTS) this.until = now + REST_MS * 2 ** (this.count - MOST_FAULTS);
  }

  /** The net had its turn. */
  clear() {
    this.count = 0;
    this.until = -Infinity;
  }

  rests(now: number): boolean {
    return now < this.until;
  }
}

/** What the show changes in `s`, the settings of the scene of the entry. */
export function changesOf(e: SceneEntry, s: Settings): Partial<Settings> {
  const p = strainOf(e);
  if (!p) return { ...e.settings };
  return { ...e.settings, density: p.agents, strains: takePreset(s, 0, p, LEVEL) };
}

/** The grid that a scene ran on, for its next turn. The Supply reach of Slime mold fits that grid, so it goes along. */
export const gridOf = ({ lattice, resolution, supplyReach }: Settings) => ({ lattice, resolution, supplyReach });

/** How long an entry shows at its speed, in seconds. */
export const secondsOf = (e: Entry) => (e.ends - e.from) / e.pace;
/** A slow computer leaves a scene after this many times its seconds. */
export const LONGEST = 1.5;
const mostOf = (e: Entry) => e.most ?? LONGEST * secondsOf(e);

/** The length of a round in minutes, with `dark` seconds for each change. */
export const minutesOf = (program: readonly Entry[], dark: number) =>
  program.reduce((sum, e) => sum + secondsOf(e) + dark, 0) / 60;

/** The entry after `id`, without those in `out`. With all of them out, the show goes on with each one all the same. */
export function after(program: readonly Entry[], id: string | undefined, out: ReadonlySet<string> = new Set()): Entry {
  const at = program.findIndex((e) => e.id === id);
  const turn = [...program.slice(at + 1), ...program.slice(0, at + 1)];
  const next = turn.find((e) => !out.has(e.id)) ?? turn[0];
  if (!next) throw new Error('The program of the show is empty.');
  return next;
}

/** The entry `id` itself, or the one after it if it is left out; the first one for an unknown id. */
export function entryAt(
  program: readonly Entry[],
  id: string | undefined,
  out: ReadonlySet<string> = new Set(),
): Entry {
  const entry = program.find((e) => e.id === id && !out.has(e.id));
  return entry ?? after(program, id, out);
}

// ---- The clock of one entry ----

export const FADE_MS = 2500;
/** With reduced motion in the system. */
export const SHORT_FADE_MS = 500;
/** A slow computer shows an entry after this time in the dark, also before its first step that shows, in ms. */
export const DARK_MS = 8000;
/** An entry whose picture is not there after this time in the dark is left for the next one, in ms. */
export const PATIENCE_MS = 60_000;
/** A longer time between two pictures counts as this much: a hidden tab or a computer that stood still. */
const MOST_MS = 250;

/** From 0 to 1 with rest at both ends. */
export const soft = (t: number) => t * t * (3 - 2 * t);
/** The steepest slope of soft(). */
const STEEPEST = 1.5;

/** `dark`: the entry loads. `in` and `out`: it comes out of the dark and goes back into it. `over`: the next one's turn. */
export type Phase = 'dark' | 'in' | 'run' | 'out' | 'over';

export class ShowClock {
  phase: Phase = 'dark';
  /** Seconds since the entry came out of the dark. */
  seconds = 0;
  /** 1 in the dark, 0 with the whole picture. */
  private shade = 1;
  /** The time in the dark, in ms. */
  private waited = 0;

  constructor(
    private readonly entry: Entry,
    private readonly fade: number,
  ) {}

  /** The step from which the entry can come out of the dark. */
  get from(): number {
    return this.waited > DARK_MS ? 1 : this.entry.from;
  }

  /** The entry waited too long for its picture. */
  get late(): boolean {
    return this.waited > PATIENCE_MS;
  }

  /** The opacity of the black over the picture. */
  get curtain(): number {
    return soft(this.shade);
  }

  /** The picture is whole, and its brightness is settled. */
  rise() {
    if (this.phase === 'dark') this.phase = 'in';
  }

  /** The next entry, please: now. */
  skip() {
    this.phase = this.phase === 'dark' ? 'over' : 'out';
  }

  /** `ms` later; `step` of the simulation. The caller does not call it while the show rests. */
  tick(ms: number, step: number): Phase {
    const passed = Math.min(MOST_MS, Math.max(0, ms));
    if (this.phase === 'dark') {
      this.waited += passed;
      if (this.late) this.phase = 'over';
    }
    if (this.phase === 'dark' || this.phase === 'over') return this.phase;
    this.seconds += passed / 1000;
    if (this.phase !== 'out' && (step >= this.entry.ends || this.seconds >= mostOf(this.entry))) this.phase = 'out';
    const share = passed / this.fade;
    this.shade = this.phase === 'out' ? Math.min(1, this.shade + share) : Math.max(0, this.shade - share);
    if (this.phase === 'in' && this.shade === 0) this.phase = 'run';
    if (this.phase === 'out' && this.shade === 1) this.phase = 'over';
    return this.phase;
  }

  /** The part of the entry that is done: by its steps or by its time, whichever is further. */
  share(step: number): number {
    const { from, ends } = this.entry;
    const time = this.seconds / mostOf(this.entry);
    return Math.min(1, Math.max(0, (step - from) / (ends - from), time));
  }
}

// ---- The camera ----

/** The picture grows or shrinks by at most this part in a second. */
export const MOST_ZOOM_SPEED = 0.01;
/** The camera takes this long to follow a step of the simulation that came late, in ms. */
const LAG_MS = 500;

/**
 * The largest zoom that is still sharp: `scale` is the cells of the whole grid on a pixel. A grid that is not sharp as a
 * whole gets no camera.
 */
export const sharpZoom = (scale: number) => Math.max(1, scale / SHARP);

/** The slow camera of an entry: between the whole picture and the largest zoom, with rest at both ends. */
export class Camera {
  /** The part of its way that the camera has gone. */
  private at = 0;

  constructor(private readonly entry: SceneEntry) {}

  /** The zoom `ms` later. `share` of the entry is done; `scale`: as in sharpZoom(). 1: no camera. */
  tick(ms: number, share: number, scale: number): number {
    const { camera } = this.entry;
    const seconds = secondsOf(this.entry);
    const passed = Math.min(MOST_MS, Math.max(0, ms));
    // The steps come in jumps, and after a pause of the computer in many at once. The camera goes no faster than planned.
    const next = this.at + (share - this.at) * (1 - Math.exp(-passed / LAG_MS));
    this.at = Math.min(next, this.at + passed / 1000 / seconds);
    if (!camera) return 1;
    const most = Math.min(Math.log(sharpZoom(scale)), (MOST_ZOOM_SPEED * seconds) / STEEPEST);
    return Math.exp(most * soft(camera === 'in' ? this.at : 1 - this.at));
  }
}

// ---- The switches of a circuit ----

/** How many turns of a switch are due at `step`. */
export const flipsAt = ({ first, every }: NonNullable<SceneEntry['flips']>, step: number) =>
  step < first ? 0 : 1 + Math.floor((step - first) / every);

/**
 * The switch that turn `n` (from 0) moves, of `inputs`: the Gray code. 2 ** inputs turns walk through all positions and
 * come back to the first one, and only one light changes at a time.
 */
export function inputOf(n: number, inputs: number): number {
  const turn = (n % 2 ** inputs) + 1;
  return Math.min(inputs - 1, 31 - Math.clz32(turn & -turn));
}

// ---- The address ----

export interface Options {
  /** The name of the scene, and the names in a circuit. */
  names: boolean;
  camera: boolean;
  /** The entry that the show starts with. */
  from?: string | undefined;
}

/** The choices in an address such as `#show&names=off&from=siege`. Undefined: the address asks for no show. */
export function parseShow(hash: string): Options | undefined {
  const [head, ...rest] = hash.split('&');
  if (head !== '#show') return undefined;
  const said = new URLSearchParams(rest.join('&'));
  const from = said.get('from');
  return {
    names: said.get('names') !== 'off',
    camera: said.get('camera') !== 'off',
    ...(from !== null && /^[a-z0-9-]+$/.test(from) ? { from } : {}),
  };
}

export const showHash = ({ names, camera, from }: Options) =>
  ['#show', ...(names ? [] : ['names=off']), ...(camera ? [] : ['camera=off']), ...(from ? [`from=${from}`] : [])].join(
    '&',
  );

// ---- A lost graphics device ----

/** What the page keeps over a reload. */
export interface Losses {
  /** The times of the losses, in ms. */
  at: number[];
  /** How often each entry ran at a loss. */
  ran: Record<string, number>;
  /** A loss turned Full power off, and nobody read it yet. */
  power?: boolean;
}
export const NO_LOSSES: Losses = { at: [], ran: {} };

/** The times that count, in ms. */
export const WAIT = { first: 3000, again: 150_000, within: 600_000 } as const;
/** An entry that ran at so many losses is left out until the browser closes. */
const MOST_LOSSES = 2;

/** Reads the losses that the page kept as JSON; nonsense counts as nothing. */
export function readLosses(text: string | null): Losses {
  try {
    const { at, ran, power } = JSON.parse(text ?? '') as Partial<Record<keyof Losses, unknown>>;
    if (!Array.isArray(at) || typeof ran !== 'object' || ran === null) return NO_LOSSES;
    const counts = Object.entries(ran).filter((x): x is [string, number] => typeof x[1] === 'number');
    return {
      at: at.filter((t) => typeof t === 'number'),
      ran: Object.fromEntries(counts),
      ...(power === true ? { power } : {}),
    };
  } catch {
    return NO_LOSSES;
  }
}

/**
 * A loss at the time `now`, while the entry `id` ran, and how long the page waits before it loads again. `id` undefined: no
 * entry ran, since the browser gave no device. Chrome gives a page
 * no new device after a second crash of the graphics process within two minutes, and later crashes block it for longer:
 * fast reloads make it worse (toji.dev/webgpu-best-practices/device-loss).
 */
export function lost(before: Losses, now: number, id: string | undefined): { losses: Losses; wait: number } {
  const at = before.at.filter((t) => now - t < WAIT.within);
  const ran = id === undefined ? before.ran : { ...before.ran, [id]: (before.ran[id] ?? 0) + 1 };
  return { losses: { ...before, at: [...at, now], ran }, wait: at.length === 0 ? WAIT.first : WAIT.again };
}

/** The entries that are left out. */
export const leftOut = ({ ran }: Losses): ReadonlySet<string> =>
  new Set(Object.keys(ran).filter((id) => (ran[id] ?? 0) >= MOST_LOSSES));
