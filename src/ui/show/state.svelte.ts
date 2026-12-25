// The state of the show without end (ADR 0126): it loads the entries of the program one after another, and it brings the
// page back after a lost graphics device.
import { tick as rendered } from 'svelte';
import { flipped } from '../../model/circuits';
import type { Settings } from '../../model/params';
import { stayAwake } from '../awake';
import {
  app,
  circuitNow,
  endFarewell,
  getEngine,
  hideControls,
  leaveFullScreen,
  leaving,
  loadShown,
  setSwitches,
  showControls,
  showNotice,
  switches,
} from '../state.svelte';
import {
  after,
  Camera,
  changesOf,
  entryAt,
  FADE_MS,
  flipsAt,
  inputOf,
  leftOut,
  lost,
  minutesOf,
  PROGRAM,
  readLosses,
  sceneOf,
  SHORT_FADE_MS,
  ShowClock,
  showHash,
  TINY,
  type Entry,
  type Losses,
  type Options,
  type Phase,
} from './show';

const query = typeof location === 'undefined' ? '' : location.search;
/** `?show=tiny` gives the tests small grids and short scenes. */
const tiny = new URLSearchParams(query).get('show') === 'tiny';
const program = tiny ? TINY : PROGRAM;
/** Steps per second in the dark, up to the first step of an entry that shows. */
const DARK_PACE = 480;
/** The time between two questions whether the site answers again, in ms. */
const ASK_MS = tiny ? 1000 : 10_000;

/** The length of a round for the card Video, with 2 s in the dark at each change. */
export const roundMinutes = Math.round(minutesOf(program, (2 * FADE_MS) / 1000 + 2));

interface Show {
  /** The show runs, or it waits for the graphics device. */
  on: boolean;
  names: boolean;
  camera: boolean;
  /** The entry that shows or loads. */
  entry: Entry | undefined;
  phase: Phase;
  /** The opacity of the black over the picture. */
  curtain: number;
  /** Steps per second. */
  pace: number;
  /** The page loads again in a moment. */
  waiting: boolean;
}
export const show = $state<Show>({
  on: false,
  names: true,
  camera: true,
  entry: undefined,
  phase: 'dark',
  curtain: 1,
  pace: DARK_PACE,
  waiting: false,
});

/** The program without a fixed start, for the address of the page and of the button. */
const options = (from?: string): Options => ({ names: show.names, camera: show.camera, from });
/** The address that starts the show, for OBS. */
export const showAddress = () => location.origin + location.pathname + location.search + showHash(options());

let clock: ShowClock | undefined;
let camera: Camera | undefined;
/** Counts the entries and the ends of the show: work for an older one stops. */
let turn = 0;
/** The run of the engine that the entry shows (Engine.restarts). */
let run = -1;
/** The engine started the run of this entry again. */
let repeated = false;
/** The grid on which each entry ran last, in this page: a lattice that the device could not hold is not tried again. */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- never rendered
const grids = new Map<string, Pick<Settings, 'lattice' | 'resolution'>>();
/** Turns of the switches that were made. */
let flips = 0;
let [raf, last] = [0, 0];
let sleep: (() => void) | undefined;
/** What the show changed for its pictures, and what comes back at its end. */
let before: (Pick<typeof app, 'rails'> & { view: ReturnType<typeof viewOf> }) | undefined;

const viewOf = ({ showScent, showTubes, showSlime, showFront, gelColor }: typeof app.settings) => ({
  showScent,
  showTubes,
  showSlime,
  showFront,
  gelColor,
});

/** The dark before an entry shows, with a new clock and a new camera. */
function dim(entry: Entry) {
  [show.entry, show.phase, show.curtain, show.pace] = [entry, 'dark', 1, DARK_PACE];
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  clock = new ShowClock(entry, tiny ? 100 : calm ? SHORT_FADE_MS : FADE_MS);
  camera = entry.camera && show.camera && !calm ? new Camera(entry) : undefined;
  flips = 0;
}

/** Loads an entry into the state, and into the engine if there is one. */
function take(entry: Entry) {
  dim(entry);
  repeated = false;
  app.rails = entry.rails === true;
  const p = sceneOf(entry);
  if (!p) throw new Error(`The show has no scene ${entry.id}.`);
  // The view choices of the scene, not those of the user.
  // An engine without memory for the smallest grid stopped: the page hears of it as of every other error of the engine.
  const own = p.settings();
  loadShown(p, { ...changesOf(entry, own), ...viewOf(own), ...grids.get(entry.id) })?.catch((err: unknown) =>
    getEngine()?.onError?.(err),
  );
}

function play(entry: Entry) {
  take(entry);
  void raise();
}

/**
 * The engine started the run of the entry again by itself, on a smaller grid if the memory was too small: that is seen in no
 * stream. The new run goes on from the dark. After a second time the next entry takes its turn, or one scene could start
 * again and again.
 */
function again(entry: Entry) {
  if (repeated) {
    play(after(program, entry.id, out()));
    return;
  }
  dim(entry);
  repeated = true;
  void raise();
}

/** The losses of this tab. A browser can refuse the storage: then the longer wait of `lost()` must hold. */
const KEY = 'physarum.show';
function losses(): Losses | undefined {
  try {
    return readLosses(sessionStorage.getItem(KEY));
  } catch {
    return undefined;
  }
}
/** False: the browser refused the storage. */
function keepLosses(l: Losses): boolean {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(l));
    return true;
  } catch {
    return false;
  }
}
const out = () => leftOut(losses() ?? { at: [], ran: {} });

/** The show ran in this tab before, and the page loaded again after a loss: nobody is there to read an error. */
export const ranBefore = () => (losses()?.at.length ?? 0) > 0;

/**
 * The address asks for the show: the first entry is the scene that the page starts with, without a control in sight. The
 * engine does not exist yet; showStarted() goes on when it does.
 */
export function showAsked(asked: Options) {
  Object.assign(show, { on: true, names: asked.names, camera: asked.camera });
  keepBefore();
  hideControls();
  take(entryAt(program, asked.from, out()));
}

/** The engine runs the first entry. */
export function showStarted() {
  if (show.on) begin();
}

/** The button or the key P. */
export function startShow() {
  if (show.on || app.filming || app.testing || !getEngine() || app.error) return;
  // Back in the browser brings the scene of the user back (ADR 0125). The rounds of the show make no entries.
  leaving.keep?.();
  endFarewell();
  grids.clear(); // the memory can be another one since
  show.on = true;
  keepBefore();
  hideControls();
  app.paused = false;
  history.replaceState(history.state, '', showHash(options()));
  if (document.fullscreenEnabled && !document.fullscreenElement)
    document.documentElement.requestFullscreen().then(
      () => {
        app.fullScreen = true;
        if (!show.on) leaveFullScreen(); // the show ended before
      },
      () => undefined, // the page stays in its window
    );
  take(entryAt(program, undefined, out()));
  begin();
}

function keepBefore() {
  before = { rails: app.rails, view: viewOf(app.settings) };
}

/** Ends the show. The scene stays, and the controls come back. */
export function endShow() {
  if (!show.on) return;
  turn++;
  cancelAnimationFrame(raf);
  sleep?.();
  sleep = undefined;
  [show.on, show.waiting, show.entry] = [false, false, undefined];
  if (before) {
    app.rails = before.rails;
    Object.assign(app.settings, before.view);
    before = undefined;
  }
  showControls();
  // The place of the picture was the show's: it goes to the part that the controls leave free, once they are there.
  void rendered().then(() => {
    const e = getEngine();
    if (e && !show.on && !e.busy) e.fitView();
  });
  const known = losses();
  if (!known?.power) return;
  const { power: _told, ...rest } = known;
  keepLosses(rest);
  // On the page of the loss itself, the error says it.
  if (!app.error) showNotice('The graphics device failed during the show. Full power is off now.', 12_000);
}

export function nextEntry() {
  if (!show.on || show.waiting) return;
  app.paused = false; // a show that rests goes on
  clock?.skip();
}

function begin() {
  sleep ??= stayAwake();
  last = performance.now();
  cancelAnimationFrame(raf); // the key P can start the show just before showStarted()
  raf = requestAnimationFrame(tick);
  void raise();
}

const frame = () => new Promise(requestAnimationFrame);

/**
 * Brings the entry out of the dark once its picture is whole and its brightness is settled. The clock of the entry ends a
 * wait that takes too long.
 */
async function raise() {
  const [mine, e, entry, own] = [++turn, getEngine(), show.entry, clock];
  if (!e || !entry || !own) return;
  const ready = async (ok: () => boolean) => {
    while (mine === turn && !ok()) await frame();
    return mine === turn;
  };
  try {
    if (!(await ready(() => !e.busy && e.sim.step >= own.from && e.whole))) return;
    show.pace = entry.pace;
    run = e.restarts;
    const { lattice, resolution } = app.settings;
    grids.set(entry.id, { lattice, resolution });
    // The user can have zoomed before the show, and a scene on the same grid keeps that view.
    if (!camera) e.fitView();
    // The brightness of the first pictures drifts to its level. Here it jumps, and some pictures show it before the first
    // one that is seen.
    await e.settle();
    const drawn = e.draws;
    if (await ready(() => e.draws >= drawn + 3 && e.whole)) own.rise();
  } catch (err) {
    if (mine === turn) e.onError?.(err);
  }
}

function tick(now: number) {
  raf = requestAnimationFrame(tick);
  const [e, entry] = [getEngine(), show.entry];
  const ms = app.paused ? 0 : now - last;
  last = now;
  if (!e || !entry || !clock || show.waiting) return;
  const step = e.busy ? 0 : e.sim.step;
  if (show.phase !== 'dark' && (e.busy || e.restarts !== run)) {
    again(entry);
    return;
  }
  const phase = clock.tick(ms, step);
  [show.phase, show.curtain] = [phase, clock.curtain];
  if (phase === 'over') {
    if (clock.late) console.warn(`The show leaves the scene ${entry.id}: its picture did not come.`);
    play(after(program, entry.id, out()));
    return;
  }
  if (e.busy) return;
  if (camera) {
    const whole = e.fittedView();
    const zoom = camera.tick(ms, clock.share(step), whole.scale);
    e.view = { center: whole.center, scale: whole.scale / zoom };
  }
  const c = circuitNow();
  if (c && entry.flips && phase !== 'dark' && flips < flipsAt(entry.flips, step))
    setSwitches(flipped(switches()?.row ?? '', inputOf(flips++, c.inputs.length)));
}

/** Waits `ms`, or until the show ends. False: it ended. */
async function wait(ms: number, mine: number): Promise<boolean> {
  await new Promise((done) => setTimeout(done, ms));
  return mine === turn;
}

/**
 * The graphics device is lost, or the engine stopped: nobody is there to press a button, so the page loads again with the
 * next entry. It waits first (lost()), and it goes only when its site answers: else the error page of the browser would
 * stay for good. `ran`: the entry ran, so it can be the reason. `power`: Full power went off with it.
 */
export function showFailed(why: { ran: boolean; power: boolean }) {
  if (show.on && !show.waiting) void comeBack(why);
}

async function comeBack({ ran, power }: { ran: boolean; power: boolean }) {
  const mine = ++turn;
  cancelAnimationFrame(raf);
  [show.waiting, show.phase, show.curtain] = [true, 'dark', 1];
  const known = losses();
  const { losses: next, wait: ms } = lost(known ?? { at: [], ran: {} }, Date.now(), ran ? show.entry?.id : undefined);
  const stored = keepLosses(power ? { ...next, power } : next) && known !== undefined;
  if (!(await wait(stored ? ms : 150_000, mine))) return;
  const { href } = location;
  while (!(await answers(href))) if (!(await wait(ASK_MS, mine))) return;
  if (mine !== turn) return; // the answer took its time
  history.replaceState(history.state, '', showHash(options(after(program, show.entry?.id, leftOut(next)).id)));
  location.reload();
}

async function answers(url: string): Promise<boolean> {
  try {
    return (await fetch(url, { cache: 'no-store' })).ok;
  } catch {
    return false;
  }
}
