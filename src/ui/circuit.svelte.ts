// The live state of a slime circuit (ADR 0122): the joined tube, the lamps, and the rows that the user has tried.
// CircuitLayer.svelte calls watchCircuit() in every animation frame of the scene; the card and the layer show the state.
import type { Engine } from '../engine/engine';
import { fromFrame, toFrame } from '../engine/environment';
import { discsOf, flipped, patchAt, planOf, SIZE, type CircuitId, type Row } from '../model/circuits';
import { presetById } from '../model/presets';
import { EVERY, freshRun, groundOf, LEVEL, next, read, switched, type Ground, type Phase } from '../model/wire';
import { app, circuitNow, setSwitches, switches } from './state.svelte';

interface Wire {
  phase: Phase;
  /** What each lamp shows. */
  lamps: boolean[];
}
export const wire = $state<Wire>({ phase: 'growing', lamps: [] });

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
export const field: { ground: Ground | undefined; joined: Uint8Array | undefined; count: number } = {
  ground: undefined,
  joined: undefined,
  count: 0,
};

/** Engine.restarts of the run on screen, −1 before the first one. */
let restarts = -1;
let run = freshRun(0);
/** The step of the last reading; undefined before the first one of a run. */
let step: number | undefined;
/** The switches at the last look, and the ground that `field` holds: the run and app.envVersion of its reading. */
let row = '';
let edits = '';
let reading = false;

function show() {
  if (wire.phase !== run.phase) wire.phase = run.phase;
  if (run.lamps.some((l, i) => l.on !== wire.lamps[i]) || wire.lamps.length !== run.lamps.length)
    wire.lamps = run.lamps.map((l) => l.on);
}

/** Forgets the run, and with `all` the rows of the visit too (tests). */
export function forgetCircuit(all = false) {
  [restarts, step, row, edits, run] = [-1, undefined, '', '', freshRun(0)];
  [field.ground, field.joined] = [undefined, undefined];
  field.count++;
  if (all) for (const id of Object.keys(seen)) seen[id as CircuitId] = {};
  show();
}

/**
 * Reads the circuit: its ground after every change of the light and the walls, and its trail every EVERY steps. The
 * simulation does not wait for a reading, and no reading starts before the last one has ended.
 */
export function watchCircuit(e: Pick<Engine, 'busy' | 'restarts' | 'sim' | 'settings' | 'allPainted'>) {
  const c = circuitNow();
  const id = presetById(app.scene)?.circuit;
  if (!c || !id) {
    if (restarts !== -1) forgetCircuit();
    return;
  }
  if (e.busy) return;
  const { sim } = e;
  if (e.restarts !== restarts) {
    forgetCircuit();
    [restarts, run] = [e.restarts, freshRun(c.lamps.length)];
    show();
  }
  if (reading || !e.allPainted) return;
  const now = String(app.envVersion);
  const newGround = edits !== now;
  if (newGround) {
    const at = switches()?.row ?? '';
    if (row !== '' && at !== row) run = switched(run, sim.step);
    row = at;
    show();
  }
  if (!newGround && step !== undefined && sim.step - step < EVERY) return;
  const strain = e.settings.strains[0];
  if (!strain) return;
  reading = true;
  const [mine, at, readAt] = [restarts, row, sim.step];
  const [w, h] = [sim.width, sim.height];
  const env = newGround ? sim.readEnv() : undefined;
  Promise.all([sim.strainTrail(0), env])
    .then(([trail, bytes]) => {
      // A restart or another scene during the reading makes it one of an older run.
      if (restarts !== mine || e.restarts !== mine) return;
      if (bytes) {
        field.ground = groundOf(bytes, w, h, discsOf(c, [w, h], app.sceneBase?.boundary ?? 'box'));
        edits = now;
      }
      if (!field.ground) return;
      const found = read(field.ground, trail, (LEVEL * strain.deposit) / Math.max(strain.decay, 1e-3));
      field.joined = found.joined;
      field.count++;
      // A reading of a paused run says nothing new about its lamps.
      if (step === readAt) return;
      step = readAt;
      run = next(run, found, c.table(at), readAt);
      show();
      if (run.phase === 'right' && !seen[id]?.[at]) seen[id] = { ...seen[id], [at]: true };
    })
    // The simulation of the reading is gone, or the device was lost, which the app reports.
    .catch(() => undefined)
    .finally(() => (reading = false));
}

/** Turns one switch over. */
export function flip(input: number) {
  const at = switches()?.row;
  if (at !== undefined) setSwitches(flipped(at, input));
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
