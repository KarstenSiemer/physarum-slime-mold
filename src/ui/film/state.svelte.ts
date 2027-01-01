// The state of the card Video and its export (ADR 0123).
import { capacityCount, gridSize } from '../../engine/sizing';
import { RESOLUTIONS, RULE_SET_NAME, ruleSet, sameLattice, type Lattice } from '../../model/params';
import { figureLattice, presetById } from '../../model/presets';
import {
  app,
  getEngine,
  latticeValue,
  pickGrid,
  sceneChanged,
  sceneNow,
  sceneShapes,
  showControls,
} from '../state.svelte';
import { creditOf } from '../rails';
import { stayAwake } from '../awake';
import {
  bytesOf,
  bytesText,
  canEncode,
  canEncodeSound,
  engineSource,
  FPS,
  lengthText,
  makeFilm,
  SHARP,
  SIZES,
  stepsOf,
  type End,
  type Fade,
  type FilmJob,
  type FilmSource,
  type SizeId,
} from './film';
import { drawLayers, FilmClock, layers } from './layers';
import { music, musicCredit, musicOf } from './music.svelte';

const query = typeof location === 'undefined' ? '' : location.search;
/** `?film=tiny` gives the tests a film of 12 small pictures. */
export const TINY = /[?&]film=tiny(&|$)/.test(query);
export const TINY_PICTURES = 12;

/** Seconds. YouTube takes films of up to 12 hours. */
export const LENGTH = { min: 5, max: 12 * 3600 } as const;
/** Steps per picture. At 240 the fastest scene, with 960 steps per second, still runs 15 times as fast. */
export const STEPS = { min: 1, max: 240 } as const;
/** The speeds that the card offers, in times of the speed of the scene (ADR 0140). */
const TIMES = [0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 60];

/** What an export says at its end: it saved a film, with its text for YouTube, or why not. */
export interface Said {
  text: string;
  youTube?: string;
}

interface Film {
  size: SizeId;
  seconds: number;
  /** Steps of the simulation for each picture. */
  steps: number;
  start: 'beginning' | 'now';
  fade: Fade;
  /** The film that is being made. `left`: seconds that it still takes, once some pictures are done. */
  run: { pictures: number; of: number; bytes: number; left: number | undefined; stopping: boolean } | undefined;
  /** What the last export of the simulation says. */
  said: Said | undefined;
  /** The sizes that this browser can encode; undefined until it has answered. */
  can: Partial<Record<SizeId, boolean>> | undefined;
  /** Whether it can encode music. */
  canSound: boolean | undefined;
}
export const film = $state<Film>({
  size: TINY ? 'tiny' : 'uhd',
  seconds: 30,
  steps: 2,
  start: 'beginning',
  fade: 'none',
  run: undefined,
  said: undefined,
  can: undefined,
  canSound: undefined,
});

/** The sizes that the card offers. */
export const sizes = (Object.keys(SIZES) as SizeId[]).filter((id) => id !== 'tiny' || TINY);

type Picker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<FileSystemFileHandle>;
/** Asks for a place on the disk. Only Chromium on a computer has it, and only on a secure page. */
const picker = () => (globalThis as { showSaveFilePicker?: Picker }).showSaveFilePicker;

export const pictures = () => (film.size === 'tiny' ? TINY_PICTURES : film.seconds * FPS);

const stepsAt = (times: number) =>
  Math.min(STEPS.max, Math.max(STEPS.min, Math.round((times * app.settings.speed) / FPS)));

/**
 * The speeds of a film: whole steps per picture, each with what it is in times of the speed of the scene. A scene below 60
 * steps per second is faster in every film, and the text says so.
 */
export function speeds(): { steps: number; text: string }[] {
  const steps = [...TIMES.map(stepsAt), film.steps].sort((a, b) => a - b);
  return steps
    .filter((n, i) => n !== steps[i - 1])
    .map((n) => {
      const times = Number(((n * FPS) / app.settings.speed).toFixed(1));
      const word = times === 1 ? ', as the scene' : '';
      return { steps: n, text: `${times} ×${word} (${n} step${n === 1 ? '' : 's'} per picture)` };
    });
}

/** The scene and the speed that the steps per picture were last taken from. */
let paced = '';

/** Opens the card. The film starts with the speed of the scene. The grid stays from then on, as while the controls are hidden (hideControls()). */
export function openVideo() {
  app.gridPicked = true;
  app.video = true;
  film.said = undefined;
  const { speed } = app.settings;
  const pace = `${app.scene}|${speed}`;
  if (pace !== paced) film.steps = stepsAt(1);
  paced = pace;
  void askEncoder();
}

export function closeVideo() {
  if (!app.filming) app.video = false;
}

/** Asks the browser once which sizes it can encode. */
export async function askEncoder() {
  if (film.can) return;
  const [answers, sound] = await Promise.all([
    Promise.all(sizes.map(async (id) => [id, await canEncode(SIZES[id])] as const)),
    canEncodeSound(),
  ]);
  film.canSound = sound;
  film.can = Object.fromEntries(answers);
  if (film.size === 'uhd' && !film.can.uhd && film.can.hd) film.size = 'hd';
}

/** This browser has no dialog for a place on the disk, or no encoder for any size. */
export const cannotExport = () => !picker() || (film.can !== undefined && !Object.values(film.can).some(Boolean));

/** Why there is no export of this size, or undefined. */
export function noExport(size: SizeId = film.size): string | undefined {
  const { can } = film;
  if (cannotExport()) return 'This browser cannot export. Use Chrome or Edge on a computer, or Record the screen.';
  if (can && !can[size])
    return `This computer cannot encode this size.${size !== 'hd' && can.hd ? ' Try Full HD.' : ''}`;
  if (film.canSound && music.id === 'files') {
    if (music.reading) return 'The music is still being read.';
    if (music.tracks.length === 0) return 'Choose a file for the music, or take other music.';
  }
  return undefined;
}

const count = (n: number) => n.toLocaleString('en-US');

const cellsText = ([w, h]: readonly [number, number]) => `${count(w)} × ${count(h)}`;

/** The cells on the long side of the film from which on it is sharp. */
const sharpSide = () => SHARP * Math.max(SIZES[film.size].width, SIZES[film.size].height);

/** How sharp the film will be, from the cells of the grid that lie on a pixel of the film. */
export function sharpness(): string {
  const e = getEngine();
  if (!e || e.busy) return '';
  const { width, height } = e.sim;
  const { short, width: wide } = SIZES[film.size];
  const grid = `${cellsText([width, height])} cells`;
  if ((e.view.scale * e.canvas.width) / wide >= SHARP) return `${grid}: sharp in ${short}`;
  const soft = `${grid}: soft in ${short}.`;
  if (!e.untouched && Math.max(width, height) >= sharpSide()) return `${soft} The picture is zoomed in.`;
  const [offer, best] = [sharpGrid(), app.fullPower ? undefined : sharpGrid(true)];
  const cells = (g: typeof offer) => (g ? Math.max(...g.lattice) : 0);
  // The button beside this text offers less than the switch would.
  const power =
    cells(offer) < sharpSide() && cells(best) > cells(offer)
      ? ` Full power, under Scene, holds a ${cells(best) >= sharpSide() ? 'sharp' : 'finer'} grid.`
      : '';
  if (offer) return `${soft} A finer grid grows another network.${power}`;
  if (power) return soft + power;
  if (finerGrid(true, Infinity)) return `${soft} A finer grid asks for more agents than the app runs.`;
  if (anyShape()) return `${soft} This graphics card holds no finer grid.`;
  return `${soft} This scene has a fixed grid.${film.size === 'uhd' || film.size === 'square' ? ' Try Full HD.' : ''}`;
}

/**
 * A finer grid in the shape of the film: the smallest one that is sharp, or else the largest one that this graphics card
 * holds. With Full power (ADR 0124) it is the one with a cell for each pixel. Undefined where the grid is fine enough,
 * where none is finer, and where the grid belongs to the scene. A grid with more agents than the backend runs is no offer:
 * with fewer of them for each cell the net comes out small, and wide areas stay empty.
 */
export const sharpGrid = (fullPower = app.fullPower) => finerGrid(fullPower, getEngine()?.backend.maxAgents ?? 0);

/** sharpGrid() with at most `agents` agents. */
function finerGrid(fullPower: boolean, agents: number): { text: string; lattice: Lattice } | undefined {
  const e = getEngine();
  if (!e || e.busy || !anyShape()) return undefined;
  const { width, height, short } = SIZES[film.size];
  const [now, sharp] = [Math.max(e.sim.width, e.sim.height), sharpSide()];
  const goal = fullPower ? Math.max(width, height) : sharp;
  if (now >= goal) return undefined;
  const enough = RESOLUTIONS.find((r) => r >= goal) ?? goal;
  const most = fullPower ? enough : Math.min(enough, app.maxResolution);
  for (const r of [...RESOLUTIONS].reverse()) {
    if (r > most || r <= now) continue;
    const lattice: Lattice = gridSize(r, width / height);
    const s = { ...app.settings, lattice };
    if (capacityCount(s, ...lattice) > agents || !sameLattice(e.fit(s, fullPower).lattice, lattice)) continue;
    const word = fullPower && r >= goal ? 'sharpest' : r >= sharp && now < sharp ? 'sharp' : 'sharper';
    return { text: `New run, ${word} in ${short} (${cellsText(lattice)})`, lattice };
  }
  return undefined;
}

/**
 * Whether the scene runs as well on a grid of another shape: one without a lattice of its own does, and so does an open
 * plain that repeats, such as Closed rim. The lattice of a figure, a maze, a dish or a circuit belongs to its scene.
 */
function anyShape(): boolean {
  const scene = sceneNow();
  if (!app.sceneBase?.lattice) return true;
  const { boundary } = app.sceneBase;
  return (
    boundary === 'wrap' &&
    !!scene &&
    !figureLattice(scene) &&
    !scene.gate &&
    !scene.circuit &&
    sceneShapes().length === 0
  );
}

/** The grid has another shape than the film: how, and whether the scene lets the user change that. */
export function otherShape(): { text: string; button: string | undefined } | undefined {
  const e = getEngine();
  if (!e || e.busy) return undefined;
  const { width, height } = e.sim;
  const size = SIZES[film.size];
  const share = size.width / size.height / (width / height);
  if (Math.abs(share - 1) < 0.01) return undefined;
  const [shape, rest] = share > 1 ? ['wider', 'at its sides'] : ['narrower', 'above and below'];
  const more = app.settings.boundary === 'wrap' ? `darker copies of the run show ${rest}` : `it stays empty ${rest}`;
  const text = `The grid is ${cellsText([width, height])}. The film is ${shape}: ${more}.`;
  return { text, button: anyShape() ? `New run in ${size.shape}` : undefined };
}

/** A grid in the shape of the film, with as many cells on the long side or a `finer` one. That starts the run again. */
export function shapeGrid(finer?: Lattice) {
  const e = getEngine();
  if (!e) return;
  const { width, height } = SIZES[film.size];
  pickGrid(latticeValue(finer ?? gridSize(Math.max(e.sim.width, e.sim.height), width / height)));
}

export const fileName = () => `physarum-${app.scene || 'custom'}-seed${app.settings.seed}-${SIZES[film.size].file}.mp4`;

/**
 * For the description of the film on YouTube, with the credit of the map and the rails (ADR 0104). A scene of the group
 * Looks makes no claim about the slime mold, and neither do agents that share cells outside the joined model (ADR 0138).
 */
export function youTubeText(): string {
  const scene = presetById(app.scene);
  const model = app.settings.collisions || ruleSet(app.settings) === 'joined';
  const kind = model && scene?.group !== 'looks' ? 'a simulation of' : 'made with a simulation inspired by';
  const source = scene?.source.replace(/^Made/, 'made');
  const credit = creditOf(scene, app.rails);
  const made = sceneNow()?.derived
    ? `, on the model ${RULE_SET_NAME[ruleSet(app.settings)]} with settings that the app made`
    : '';
  return [
    `${scene?.name ?? 'Custom settings'}, ${kind} the slime mold Physarum polycephalum`,
    ...(source ? [`Source of the scene: ${source}${made}${sceneChanged() ? ', with changes' : ''}`] : []),
    `Seed ${app.settings.seed}, ${film.steps} step${film.steps === 1 ? '' : 's'} per picture, ${FPS} pictures per second`,
    location.href,
    ...(credit ? [credit] : []),
  ].join('\n');
}

const SAID: Record<Exclude<End, 'whole' | 'stopped' | 'disk'>, string> = {
  device: 'The graphics card stopped.',
  memory: 'The memory of the graphics card is too small. Try Full HD or a smaller grid.',
  picture: 'The graphics card did not finish the picture in a minute. Load the page again and try once more.',
  encoder: 'The encoder stopped. Try Full HD.',
  sound: 'The music stopped. Take other music, or none.',
};
const DIALOG = 'The browser did not open the dialog for the file. Try again.';
const NO_FILE = 'The browser cannot write to this file. Choose another place or another name.';
/** A browser drops a file that it could not write to its end. */
const DISK = 'The disk is full or cannot be written, and the film is lost. Make room, or make a shorter film.';

/** Pictures after which the time that is left is known well enough. */
const MEASURED = 30;

/** When the card last heard of a picture. */
let shown = 0;

/** Ends the film after the picture that is being made. */
export function stopFilm() {
  if (film.run) film.run.stopping = true;
}

/** What a film shows, for exportTo(). */
export interface Subject {
  /** The name of the file, and the text for YouTube. */
  name: string;
  youTube: string;
  size: SizeId;
  pictures: number;
  fade: Fade;
  /** Called after the dialog: closing it changes nothing. */
  source: () => FilmSource;
  /** The work of the first `n` pictures, for the time that is left. Without it all pictures count the same. */
  work?: (n: number) => number;
  over?: FilmJob['over'];
  /** Other words for an end. */
  said?: Partial<typeof SAID>;
}

/**
 * Asks for a place on the disk, makes the film and says how it ended; undefined when a person closed the dialog. Call it in
 * the task of a click: the browser opens the dialog only then.
 */
export async function exportTo(subject: Subject): Promise<Said | undefined> {
  const pick = picker();
  if (!pick) return undefined;
  try {
    const handle = await pick({
      suggestedName: subject.name,
      types: [{ description: 'MP4 film', accept: { 'video/mp4': ['.mp4'] } }],
    }).catch((err: unknown) => {
      if (err instanceof DOMException && err.name === 'AbortError') return undefined;
      console.warn('No dialog for the film:', err);
      return DIALOG;
    });
    return typeof handle === 'string' ? { text: handle } : handle && (await filmInto(handle, subject));
  } finally {
    film.run = undefined;
  }
}

/**
 * Exports the simulation. The run rests from the click on, so that From now begins with the picture of the click. The page
 * starts the frame loop again when `app.filming` is false (App.svelte).
 */
export async function exportFilm() {
  const e = getEngine();
  if (!e || !picker() || app.filming || noExport() !== undefined) return;
  film.said = undefined;
  showControls();
  app.filming = true;
  e.stop();
  const clock = new FilmClock();
  const over = async (ctx: OffscreenCanvasRenderingContext2D, ms: number) => {
    for (const layer of layers) await layer.advance(ms);
    clock.tick(ms);
    drawLayers(ctx);
  };
  try {
    film.said = await exportTo({
      name: fileName(),
      youTube: youTubeText(),
      size: film.size,
      pictures: pictures(),
      fade: film.fade,
      source: () => engineSource(e, film.steps, film.start === 'beginning'),
      over: layers.size === 0 ? undefined : over,
    });
  } finally {
    clock.end();
    app.filming = false;
  }
}

async function filmInto(handle: FileSystemFileHandle, subject: Subject): Promise<Said> {
  const { size, pictures: of, fade } = subject;
  const played = film.canSound ? musicOf() : undefined;
  const youTube = [subject.youTube, ...(played ? musicCredit() : [])].join('\n');
  const work = subject.work ?? ((n: number) => n);
  film.run = { pictures: 0, of, bytes: 0, left: undefined, stopping: false };
  const sink = await handle.createWritable().catch((err: unknown) => {
    console.warn('No file for the film:', err);
    return undefined;
  });
  if (!sink) return { text: NO_FILE };
  const sleep = stayAwake();
  try {
    let first = 0;
    const made = await makeFilm({
      source: subject.source(),
      size: SIZES[size],
      pictures: of,
      fade,
      sink,
      over: subject.over,
      music: played,
      stopped: () => film.run?.stopping === true,
      onpicture: (n, bytes) => {
        const now = performance.now();
        if (n === 1) first = now;
        const { run } = film;
        // Ten times a second is enough to read.
        if (!run || (now - shown < 100 && n < of)) return;
        shown = now;
        [run.pictures, run.bytes] = [n, bytes];
        if (n > MEASURED) run.left = ((now - first) / (work(n) - work(1)) / 1000) * (work(of) - work(n));
      },
    });
    if (made.error) console.warn('The film ended early:', made.error);
    const words = { ...SAID, ...subject.said };
    const why = made.end === 'whole' || made.end === 'stopped' ? '' : made.end === 'disk' ? DISK : words[made.end];
    if (made.pictures > 0) {
      const hard = (fade !== 'none' || played) && made.pictures < of ? '. It ends without the fade' : '';
      const saved = `${lengthText(made.pictures / FPS)}, ${bytesText(made.bytes)}${hard}`;
      return { text: why ? `${why} The film so far is saved: ${saved}` : `Saved: ${saved}`, youTube };
    }
    await (handle as { remove?: () => Promise<void> }).remove?.().catch(() => undefined);
    return { text: why || 'Stopped before the first picture. There is no film.' };
  } catch (err) {
    console.warn('The film failed:', err);
    return { text: DISK };
  } finally {
    sleep();
  }
}

/** What the card says about the film before it is made. */
export const planned = () => ({
  film: `${FPS} pictures per second, ${count(stepsOf(pictures(), film.steps, film.start === 'beginning'))} steps`,
  file: `MP4, at most about ${bytesText(bytesOf(pictures(), SIZES[film.size]))}`,
});
