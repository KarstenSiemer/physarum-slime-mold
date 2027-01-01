// The live state of the slime gate (ADR 0121): the outputs of the run on screen, its verdict and the counts of this
// visit. GateLabels.svelte calls watchGate() in every animation frame of the scene; GateCard.svelte shows the state.
import type { Engine } from '../engine/engine';
import { foodDiscs, foodsLeft, inputsOf, READY, ROWS, verdictOf, type Bits } from '../model/gate';
import { app, gateDrawing, sceneChanged } from './state.svelte';

/** Steps between two readings of the outputs: under a second at the speed of the scene. */
const EVERY = 100;

interface GateRun {
  /** Engine.restarts of the run that the rest belongs to, −1 before the first one. */
  run: number;
  /** The step of the last reading. */
  step: number;
  /** The living agents on OR and on AND at that step; undefined before the first reading and without both foods. */
  onFood: readonly number[] | undefined;
  /** What the first reading from step READY on said, and its step. The run keeps both. */
  verdict: 'right' | 'wrong' | undefined;
  judgedAt: number;
  /** The run is no longer one of the measured scene: the walls, the food, the rules, the grid or the agents changed. */
  changed: boolean;
}
const fresh = (run: number): GateRun => ({
  run,
  step: 0,
  onFood: undefined,
  verdict: undefined,
  judgedAt: 0,
  changed: false,
});

export const gate = $state<GateRun>(fresh(-1));

/** For each row, the runs of this visit that were judged: seed → right. The same seed again is the same run. */
const judged = $state<Record<Bits, Record<number, boolean>>>({ '00': {}, '01': {}, '10': {}, '11': {} });

/** The runs of this visit that were right and wrong in a row. A changed run does not count. */
export function tally(row: Bits): { right: number; wrong: number } {
  const all = Object.values(judged[row]);
  const right = all.filter(Boolean).length;
  return { right, wrong: all.length - right };
}

/** Forgets the runs of this visit (tests). */
export function forgetRuns() {
  for (const row of ROWS) judged[row] = {};
  Object.assign(gate, fresh(-1));
}

/** Whether the scene on this device is the one that the study measured. The inputs, the seed and the look are free. */
const asMeasured = () => !app.sceneVersion && app.canCollide && app.lostLattice === null && !sceneChanged();

/** Whether both inputs have a strain: with strain A or B removed, only one colony starts, and at the spot of x. */
export const bothStrains = () => app.settings.strains.length > 1;

/** Whether the outputs are no longer those of the verdict: a run can turn wrong after it. */
export const turned = (inputs: Bits) =>
  !!gate.onFood && !!gate.verdict && verdictOf(inputs, gate.step, gate.onFood) !== gate.verdict;

/** The user placed or removed agents: the run is no longer one of the measured scene. */
export function disturbed() {
  gate.changed = true;
}

/** The reading that has not ended yet. */
let reading: Promise<void> | undefined;

/**
 * Reads the outputs every EVERY steps, at once from step READY on, and at each step of a paused run. The simulation does
 * not wait for a reading, so on a fast run the first one from step READY on is some steps later. Gives the reading that
 * runs, if any: a film waits for it (ADR 0123).
 */
export function watchGate(e: Pick<Engine, 'busy' | 'restarts' | 'sim' | 'settings'>): Promise<void> | undefined {
  const kept = gateDrawing()?.shapes;
  if (!kept || e.busy) return undefined;
  const run = e.restarts;
  if (gate.run !== run) Object.assign(gate, fresh(run));
  if (!gate.changed && !asMeasured()) gate.changed = true;
  if (!foodsLeft(kept)) {
    gate.onFood = undefined;
    return undefined;
  }
  const { sim } = e;
  const step = sim.step;
  const due =
    !gate.onFood || step - gate.step >= EVERY || (step >= READY && !gate.verdict) || (app.paused && step !== gate.step);
  if (reading || !due) return reading;
  const [inputs, seed] = [inputsOf(kept), e.settings.seed];
  reading = sim
    .agentsOn(foodDiscs([sim.width, sim.height], app.sceneBase?.boundary ?? 'box'))
    .then((onFood) => {
      // A restart or a change of the inputs during the reading makes it one of an older run.
      if (e.restarts !== run) return;
      Object.assign(gate, { step, onFood });
      const verdict = verdictOf(inputs, step, onFood);
      if (verdict === 'growing' || gate.verdict) return;
      Object.assign(gate, { verdict, judgedAt: step });
      if (!gate.changed) judged[inputs][seed] = verdict === 'right';
    })
    // The simulation of the reading is gone, or the device was lost, which the app reports.
    .catch(() => undefined)
    .finally(() => (reading = undefined));
  return reading;
}
