// The state of the card Video and its export (ADR 0123).
import { gridSize } from '../../engine/sizing';
import { figureLattice, presetById } from '../../model/presets';
import { app, getEngine, latticeValue, pickGrid, sceneShapes } from '../state.svelte';
import { RAILS_ATTRIBUTION } from '../rails';
import { bytesOf, bytesText, canEncode, FPS, makeFilm, SHARP, SIZES, stepsOf, type End, type SizeId } from './film';
import { drawLayers, FilmClock, layers } from './layers';

const query = typeof location === 'undefined' ? '' : location.search;
/** `?film=tiny` gives the tests a film of 12 small pictures. */
const TINY = new URLSearchParams(query).get('film') === 'tiny';
const TINY_PICTURES = 12;

export const LENGTH = { min: 5, max: 180 } as const;
export const STEPS = { min: 1, max: 8 } as const;

interface Film {
  size: SizeId;
  seconds: number;
  /** Steps of the simulation for each picture. */
  steps: number;
  start: 'beginning' | 'now';
  /** The film that is being made. `left`: seconds that it still takes, once some pictures are done. */
  run: { pictures: number; of: number; bytes: number; left: number | undefined; stopping: boolean } | undefined;
  /** What the last export says: it saved a film, or why not. */
  said: { text: string; saved: boolean } | undefined;
  /** The sizes that this browser can encode; undefined until it has answered. */
  can: Partial<Record<SizeId, boolean>> | undefined;
}
export const film = $state<Film>({
  size: TINY ? 'tiny' : 'uhd',
  seconds: 30,
  steps: 2,
  start: 'beginning',
  run: undefined,
  said: undefined,
  can: undefined,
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

/** Opens the card. The grid stays from then on, as while the controls are hidden (hideControls()). */
export function openVideo() {
  app.gridPicked = true;
  app.video = true;
  film.said = undefined;
  if (!film.can) void askEncoder();
}

export function closeVideo() {
  if (!app.filming) app.video = false;
}

async function askEncoder() {
  const answers = await Promise.all(sizes.map(async (id) => [id, await canEncode(SIZES[id])] as const));
  film.can = Object.fromEntries(answers);
  if (film.size === 'uhd' && !film.can.uhd && film.can.hd) film.size = 'hd';
}

/** Why there is no export, or undefined. */
export function noExport(): string | undefined {
  const { can } = film;
  if (!picker() || (can && !Object.values(can).some(Boolean)))
    return 'This browser cannot export. Use Chrome or Edge on a computer, or Record the screen.';
  if (can && !can[film.size])
    return `This computer cannot encode this size.${film.size !== 'hd' && can.hd ? ' Try Full HD.' : ''}`;
  return undefined;
}

const count = (n: number) => n.toLocaleString('en-US');

/** How sharp the film will be, from the cells of the grid that lie on a pixel of the film. */
export function sharpness(): string {
  const e = getEngine();
  if (!e || e.busy) return '';
  const { width, height } = e.sim;
  const { short, width: wide } = SIZES[film.size];
  const cells = (e.view.scale * e.canvas.width) / wide;
  const grid = `${count(width)} × ${count(height)} cells`;
  if (cells >= SHARP) return `${grid}: sharp in ${short}`;
  const finer = anyShape() ? ' A finer grid grows another network, so choose it before you start.' : '';
  return `${grid}: soft in ${short}.${finer}`;
}

/**
 * Whether the scene runs as well on a grid of another shape: one without a lattice of its own does, and so does an open
 * plain that repeats, such as Closed rim. The lattice of a figure, a maze, a dish or a circuit belongs to its scene.
 */
function anyShape(): boolean {
  const scene = presetById(app.scene);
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
  const text = `The grid is ${count(width)} × ${count(height)}. The film is ${shape}: ${more}.`;
  return { text, button: anyShape() ? `New run in ${size.shape}` : undefined };
}

/** A grid in the shape of the film, with as many cells on the long side. That starts the run again. */
export function shapeGrid() {
  const e = getEngine();
  if (!e) return;
  const { width, height } = SIZES[film.size];
  const [w, h] = gridSize(Math.max(e.sim.width, e.sim.height), width / height);
  pickGrid(latticeValue([w, h]));
}

const sceneName = () => presetById(app.scene)?.name ?? 'Custom settings';

export const fileName = () => `physarum-${app.scene || 'custom'}-seed${app.settings.seed}-${SIZES[film.size].file}.mp4`;

/** For the description of the film on YouTube. The credit belongs to the rails (ADR 0104). */
export function youTubeText(): string {
  const { rails } = app;
  return [
    `${sceneName()}, a simulation of the slime mold Physarum polycephalum`,
    `Seed ${app.settings.seed}, ${film.steps} step${film.steps === 1 ? '' : 's'} per picture, ${FPS} pictures per second`,
    location.href,
    ...(rails && presetById(app.scene)?.rails ? [RAILS_ATTRIBUTION] : []),
  ].join('\n');
}

const SAID: Record<Exclude<End, 'whole' | 'stopped' | 'disk'>, string> = {
  device: 'The graphics card stopped.',
  memory: 'The memory of the graphics card is too small. Try Full HD or a smaller grid.',
  encoder: 'The encoder stopped. Try Full HD.',
};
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

/**
 * Asks for a place on the disk and makes the film. The frame loop rests meanwhile: the page starts it again when
 * `app.filming` is false (App.svelte).
 */
export async function exportFilm() {
  const [e, pick] = [getEngine(), picker()];
  if (!e || !pick || app.filming || noExport() !== undefined) return;
  film.said = undefined;
  // First, while the click still counts: the browser opens the dialog only for a click.
  let handle: FileSystemFileHandle;
  try {
    const types = [{ description: 'MP4 film', accept: { 'video/mp4': ['.mp4'] } }];
    handle = await pick({ suggestedName: fileName(), types });
  } catch (err) {
    // Closing the dialog changes nothing.
    if (!(err instanceof DOMException && err.name === 'AbortError')) film.said = { text: DISK, saved: false };
    return;
  }
  const of = pictures();
  film.run = { pictures: 0, of, bytes: 0, left: undefined, stopping: false };
  app.filming = true;
  e.stop();
  const awake = await stayAwake();
  const clock = new FilmClock();
  try {
    const sink = await handle.createWritable();
    let first = 0;
    const made = await makeFilm({
      engine: e,
      size: SIZES[film.size],
      pictures: of,
      steps: film.steps,
      fresh: film.start === 'beginning',
      sink,
      over: layers.size === 0 ? undefined : draw,
      stopped: () => film.run?.stopping === true,
      onpicture: (n, bytes) => {
        const now = performance.now();
        if (n === 1) first = now;
        const { run } = film;
        // Ten times a second is enough to read.
        if (!run || (now - shown < 100 && n < of)) return;
        shown = now;
        [run.pictures, run.bytes] = [n, bytes];
        if (n > MEASURED) run.left = ((now - first) / (n - 1) / 1000) * (of - n);
      },
    });
    if (made.error) console.warn('The film ended early:', made.error);
    const length = made.pictures / FPS;
    const saved = `${Number(length.toFixed(1))} s, ${bytesText(made.bytes)}`;
    const why = made.end === 'whole' || made.end === 'stopped' ? '' : made.end === 'disk' ? DISK : SAID[made.end];
    if (made.pictures > 0)
      film.said = { text: why ? `${why} The film so far is saved: ${saved}` : `Saved: ${saved}`, saved: true };
    else {
      film.said = { text: why || 'Stopped before the first picture. There is no film.', saved: false };
      await (handle as { remove?: () => Promise<void> }).remove?.().catch(() => undefined);
    }
  } catch (err) {
    console.warn('The film failed:', err);
    film.said = { text: DISK, saved: false };
  } finally {
    clock.end();
    await awake?.release().catch(() => undefined);
    film.run = undefined;
    app.filming = false;
  }

  async function draw(ctx: OffscreenCanvasRenderingContext2D, ms: number) {
    for (const layer of layers) await layer.advance(ms);
    clock.tick(ms);
    drawLayers(ctx);
  }
}
/** The computer must not go to sleep while a film is made. Not every browser grants it. */
const stayAwake = () =>
  (navigator as Partial<Navigator>).wakeLock?.request('screen').catch(() => undefined) ?? Promise.resolve(undefined);

/** What the card says about the film before it is made. */
export const planned = () => ({
  film: `${FPS} pictures per second, ${count(stepsOf(pictures(), film.steps, film.start === 'beginning'))} steps`,
  file: `MP4, about ${bytesText(bytesOf(pictures(), SIZES[film.size]))}`,
});
