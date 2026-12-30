// The live state of a slime circuit (ADR 0122): the joined tube, the lamps, and the rows that the user has tried.
// CircuitLayer.svelte calls watchCircuit() in every animation frame of the scene; the card and the layer show the state.
import type { Engine } from '../engine/engine';
import { fromFrame, toFrame } from '../engine/environment';
import { lightShutsOn, supplyOn } from '../engine/supply';
import {
  discsOf,
  flipped,
  isLit,
  litOn,
  patchAt,
  patchText,
  planOf,
  SIZE,
  type CircuitId,
  type Row,
} from '../model/circuits';
import { presetById } from '../model/presets';
import {
  EVERY,
  freshRun,
  groundOf,
  LEVEL,
  misfit,
  next,
  read,
  regrounded,
  switched,
  type Ground,
  type LampState,
  type Misfit,
  type Phase,
} from '../model/wire';
import { PHASES } from './circuit-text';
import { app, circuitNow, setSwitches, switches } from './state.svelte';

/** What the last reading said, and for which scene and row: shown() tells what of it still holds. */
interface Wire {
  id: CircuitId | undefined;
  row: Row;
  phase: Phase;
  /** What each lamp shows, and whether a lamp that is on waits because its tube is cut: it shines at half strength. */
  lamps: boolean[];
  dim: boolean[];
  /** Whether the run was right once. */
  grown: boolean;
  /** Why the lamps cannot be right on this ground. */
  misfit: Misfit;
  /** Whether a food lies in the channels besides the battery, and whether slime lives apart from the battery. */
  fed: boolean;
  apart: boolean;
  /** For each patch the share of its middle that is lit (litOn()); undefined before the first reading. */
  light: number[] | undefined;
  /** The user has turned a switch in this visit of the scene: the hint goes. */
  touched: boolean;
}
export const wire = $state<Wire>({
  id: undefined,
  row: '',
  phase: 'growing',
  lamps: [],
  dim: [],
  grown: false,
  misfit: undefined,
  fed: false,
  apart: false,
  light: undefined,
  touched: false,
});

/**
 * What the picture and the card say now. The scene and the switches change at once, and the reading of them comes some
 * frames later: until then the lamps and the answer of the old row must not stand beside the new one.
 */
export function shown() {
  const id = presetById(app.scene)?.circuit;
  const here = id !== undefined && wire.id === id;
  const fits = here && wire.row === switches()?.row;
  const phase: Phase = fits ? wire.phase : here && wire.grown ? 'switching' : 'growing';
  const lamps = here ? wire.lamps : [];
  const answer = phase === 'right' || phase === 'wrong' ? lamps : undefined;
  return {
    phase,
    lamps,
    dim: here ? wire.dim : [],
    /** The lamps once they count: right, or wrong for good. */
    answer,
    word: app.paused && !app.filming && !answer ? 'Paused' : PHASES[phase],
  };
}

/** Whether slime with no way to the battery dies (Supply reach, ADR 0132): an old link has foods on the lamps, and they feed it. */
export const starves = () => supplyOn(app.settings) && !wire.fed;

/**
 * What happens beside the answer: `shut` or `open`, the ground cannot give it (misfit()); `waits`, a lamp waits for the
 * slime that grows back; `dies`, slime that is cut off still lives under an answer that is right.
 */
export function beside(): 'shut' | 'open' | 'waits' | 'dies' | undefined {
  const [c, now, row] = [circuitNow(), shown(), switches()?.row];
  if (!c || row === undefined) return undefined;
  if (now.phase === 'wrong') return wire.misfit;
  if (now.phase === 'right') return wire.apart && starves() ? 'dies' : undefined;
  return now.phase !== 'growing' && c.table(row).some((on, i) => on && !now.lamps[i]) ? 'waits' : undefined;
}

/** What a patch says of itself, and whether its light is on: from the ground, once it was read. */
export function patchNow(i: number): { lit: boolean; text: string; differs: boolean } {
  const c = circuitNow();
  const p = c && planOf(c).patches[i];
  const row = switches()?.row;
  if (!p || row === undefined) return { lit: false, text: '', differs: false };
  const wanted = isLit(p, row);
  const fits = wire.id === presetById(app.scene)?.circuit && wire.row === row;
  const share = (fits ? wire.light?.[i] : undefined) ?? Number(wanted);
  const differs = wanted ? share < 0.9 : share > 0.1;
  if (!differs) return { lit: wanted, text: patchText(c, p, row), differs };
  return { lit: share > 0.5, text: wanted ? 'light erased' : 'light added', differs };
}
/** The switches with a patch whose light is not that of their position. */
export function spoiled(): string[] {
  const c = circuitNow();
  if (!c) return [];
  const { patches } = planOf(c);
  return c.inputs.filter((_, k) => patches.some((p, i) => p.input === k && patchNow(i).differs)).map(({ id }) => id);
}

/** The rows that were right in this visit, for each scene. */
const seen = $state<Partial<Record<CircuitId, Record<Row, true>>>>({});
export const triedRow = (row: Row): boolean => {
  const id = presetById(app.scene)?.circuit;
  return id !== undefined && seen[id]?.[row] === true;
};

/**
 * What the last reading found, for the layer over the picture: not reactive, since the layer draws it in its own
 * frames. `count` changes with every reading and with every new ground.
 */
export const field: {
  ground: Ground | undefined;
  joined: Uint8Array | undefined;
  /** The lamps, and for how many steps a reading must stay the same before one switches. */
  lamps: readonly LampState[];
  wait: number;
  count: number;
} = { ground: undefined, joined: undefined, lamps: [], wait: 0, count: 0 };

/** The circuit of the run, and its Engine.restarts, −1 before the first one. */
let circuit: CircuitId | undefined;
let restarts = -1;
let run = freshRun(0);
/** The step of the last reading; undefined before the first one of a run. */
let step: number | undefined;
/** The switches at the last look, and the ground that `field` holds: the run and app.envVersion of its reading. */
let row = '';
let edits = '';
/** The reading that has not ended yet. */
let reading: Promise<void> | undefined;

const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v, i) => v === b[i]);

function show() {
  [field.lamps, field.wait] = [run.lamps, run.wait];
  [wire.id, wire.row, wire.phase, wire.grown] = [circuit, row, run.phase, run.last !== undefined];
  const [on, dim] = [run.lamps.map((l) => l.on), run.lamps.map((l) => l.on && !l.raw)];
  if (!same(on, wire.lamps)) wire.lamps = on;
  if (!same(dim, wire.dim)) wire.dim = dim;
}

/** Forgets the run, and with `all` the rows of the visit too (tests). */
export function forgetCircuit(all = false) {
  [restarts, step, row, edits, run] = [-1, undefined, '', '', freshRun(0)];
  [field.ground, field.joined, wire.light, wire.misfit] = [undefined, undefined, undefined, undefined];
  [wire.fed, wire.apart] = [false, false];
  field.count++;
  if (all) for (const id of Object.keys(seen)) seen[id as CircuitId] = {};
  show();
}

/**
 * Reads the circuit: its ground after every change of the light and the walls, and its trail every EVERY steps. The
 * simulation does not wait for a reading, and no reading starts before the last one has ended. Gives the reading that
 * runs, if any: a film waits for it (ADR 0123).
 */
export function watchCircuit(
  e: Pick<Engine, 'busy' | 'restarts' | 'sim' | 'settings' | 'allPainted'>,
): Promise<void> | undefined {
  const c = circuitNow();
  const id = presetById(app.scene)?.circuit;
  // Before the check for a busy engine: while it builds another scene, the lamps of the old one must be gone.
  if (id !== circuit) {
    [circuit, wire.touched] = [id, false];
    forgetCircuit();
  }
  if (!c || !id || e.busy) return undefined;
  const { sim } = e;
  if (e.restarts !== restarts) {
    forgetCircuit();
    [restarts, run] = [e.restarts, freshRun(c.lamps.length)];
    show();
  }
  if (reading || !e.allPainted) return reading;
  const door = lightShutsOn(e.settings);
  const now = `${String(app.envVersion)}|${String(door)}`;
  const newGround = edits !== now;
  if (newGround) {
    const at = switches()?.row ?? '';
    if (row !== '') run = at !== row ? switched(run, sim.step) : regrounded(run, sim.step);
    // The light that was read belongs to the old row.
    if (at !== row) wire.light = undefined;
    row = at;
    show();
  }
  if (!newGround && step !== undefined && sim.step - step < EVERY) return undefined;
  const strain = e.settings.strains[0];
  if (!strain) return undefined;
  const [mine, at, readAt] = [restarts, row, sim.step];
  const [w, h] = [sim.width, sim.height];
  const env = newGround ? sim.readEnv() : undefined;
  reading = Promise.all([sim.strainTrail(0), env])
    .then(([trail, bytes]) => {
      // A restart or another scene during the reading makes it one of an older run.
      if (restarts !== mine || e.restarts !== mine) return;
      if (bytes) {
        const arena = app.sceneBase?.boundary ?? 'box';
        field.ground = groundOf(bytes, w, h, discsOf(c, [w, h], arena), door);
        wire.light = litOn(c, field.ground, arena);
        [wire.fed, wire.misfit] = [field.ground.fed, misfit(field.ground, c.table(at))];
        edits = now;
      }
      if (!field.ground) return;
      const found = read(field.ground, trail, (LEVEL * strain.deposit) / Math.max(strain.decay, 1e-3));
      field.joined = found.joined;
      wire.apart = found.apart > 0;
      field.count++;
      // A reading of a paused run says nothing new about its lamps.
      if (step === readAt) return;
      step = readAt;
      run = next(run, found, c.table(at), readAt, wire.misfit !== undefined);
      show();
      if (run.phase === 'right' && !seen[id]?.[at]) seen[id] = { ...seen[id], [at]: true };
    })
    // The simulation of the reading is gone, or the device was lost, which the app reports.
    .catch(() => undefined)
    .finally(() => (reading = undefined));
  return reading;
}

/** Turns one switch over. */
export function flip(input: number) {
  const at = switches()?.row;
  if (at === undefined) return;
  wire.touched = true;
  setSwitches(flipped(at, input));
}

/** The least height in CSS pixels in which a tap finds a patch: a finger is wide. */
const FINGER = 44;

/** The switch of the patch of light under a pixel of the canvas, or undefined. */
export function patchUnder(
  e: Pick<Engine, 'toGrid' | 'gridOnScreen' | 'view' | 'canvas'>,
  [x, y]: [number, number],
): number | undefined {
  const c = circuitNow();
  const grid = e.gridOnScreen;
  if (!c || !grid) return undefined;
  const plan = planOf(c);
  const [u, v] = toFrame(e.toGrid(x, y), [grid[0], grid[1]], app.sceneBase?.boundary ?? 'box');
  const [w, h] = plan.lattice;
  // Cells of the plan per CSS pixel.
  const cells = (e.view.scale * (e.canvas.width / Math.max(1, e.canvas.clientWidth)) * w) / Math.max(grid[0], grid[1]);
  const slack = Math.max(0, (FINGER * cells - SIZE.width) / 2);
  return plan.patches[patchAt(c, fromFrame([u, v], [w, h], 'box'), slack)]?.input;
}
