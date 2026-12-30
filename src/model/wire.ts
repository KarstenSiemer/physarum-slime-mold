// The reading of a slime circuit (ADR 0122): a tube of slime is a wire. A flood fill from the battery over the cells with
// enough trail finds the joined tube, a lamp is on when the fill reaches it, and a lamp switches only after its reading
// was steady. Pure functions on one value per cell; ui/circuit.svelte.ts reads the simulation.
import type { Disc } from '../engine/agents-on';

/**
 * A cell holds a tube from this share of deposit / decay on, the trail of an agent that stays. The study counted with
 * 0.08; its second reader found every lit lamp joined at 0.114 or more and every dark one at 0.084 or less, 100 steps
 * after a change, so 0.1 lies between them.
 */
export const LEVEL = 0.1;
/** Steps between two readings. */
export const EVERY = 10;
/** Steps for which a reading must stay the same before its lamp switches: cutting takes longer than healing. */
export const STEADY = 50;
/**
 * A wire at rest does not flash, so a lamp then follows a cut by hand after two readings that agree. A wire is at rest
 * once its answer was right and the last switch is SETTLED steps ago: most changes take less (ADR 0132).
 */
export const QUICK = EVERY;
export const SETTLED = 300;
/** An answer counts as wrong when it is not right so many steps after the last switch, break or growth. */
export const PATIENCE = 500;
/**
 * The share of the open way that must hold joined slime before an answer counts: a dark lamp proves nothing before. A
 * wire at rest fills 0.70 to 0.75 of its way (ADR 0132).
 */
export const FILLED = 0.6;

/** The cells whose centre lies on a disc of a `w` × `h` grid. */
export function cellsOn({ x, y, r }: Disc, w: number, h: number): number[] {
  const out: number[] = [];
  for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(h - 1, y + r); j++)
    for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(w - 1, x + r); i++)
      if (Math.hypot(i + 0.5 - x, j + 0.5 - y) <= r) out.push(j * w + i);
  return out;
}

/**
 * 1 for every cell that a path over cells with `good` above 0 joins to one of the cells `from`. A path goes over the
 * sides of the cells only, so a tube that touches at a corner is cut.
 */
export function flood(w: number, h: number, good: Uint8Array, from: readonly number[]): Uint8Array {
  const seen = new Uint8Array(w * h);
  const todo = new Int32Array(w * h);
  let n = 0;
  const visit = (cell: number) => {
    if (seen[cell] || !good[cell]) return;
    seen[cell] = 1;
    todo[n++] = cell;
  };
  from.forEach(visit);
  while (n > 0) {
    const cell = todo[--n] ?? 0;
    const x = cell % w;
    if (x > 0) visit(cell - 1);
    if (x < w - 1) visit(cell + 1);
    if (cell >= w) visit(cell - w);
    if (cell < w * (h - 1)) visit(cell + w);
  }
  return seen;
}

/**
 * How far each cell with `good` above 0 lies from the cells `from`, on ways over such cells; −1 where no way leads. Every
 * other round also goes over the corners, so that a front runs straight along a channel and not aslant.
 */
export function distances(w: number, h: number, good: Uint8Array, from: readonly number[]): Int32Array {
  const far = new Int32Array(w * h).fill(-1);
  let front = from.filter((cell) => good[cell]);
  for (const cell of front) far[cell] = 0;
  for (let n = 1; front.length > 0; n++) {
    const next: number[] = [];
    for (const cell of front) {
      const [x, y] = [cell % w, Math.floor(cell / w)];
      const free = (dx: number, dy: number) =>
        x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h && good[cell + dx + dy * w] === 1;
      const visit = (dx: number, dy: number) => {
        const to = cell + dx + dy * w;
        if (!free(dx, dy) || far[to] !== -1) return;
        far[to] = n;
        next.push(to);
      };
      for (const d of [-1, 1]) {
        visit(d, 0);
        visit(0, d);
        // Over a corner only beside a free cell: tubes that touch at a corner are cut.
        if (n % 2 === 0) for (const e of [-1, 1]) if (free(d, 0) || free(0, e)) visit(d, e);
      }
    }
    front = next;
  }
  return far;
}

/** The ground of a circuit on a grid, from the bytes of its environment (Sim.readEnv()). */
export interface Ground {
  width: number;
  height: number;
  battery: number[];
  lamps: number[][];
  /** 1 for a cell without a wall. */
  open: Uint8Array;
  /** 1 for a cell that the battery can reach when no light is on: the channels. */
  channel: Uint8Array;
  /** The light of each cell, 0 to 255. */
  light: Uint8Array;
  /** 1 for a cell that the battery can reach over open ground without light: water would fill it at once. */
  way: Uint8Array;
  /** The number of cells of `way`. */
  size: number;
  /** For each lamp, whether the way reaches it. */
  reached: boolean[];
  /**
   * For each lamp, whether slime can never come to it: a wall shuts every way. With Light shuts the way (ADR 0132) light
   * does it too; without that rule some slime gets through the light.
   */
  never: boolean[];
  /** Whether a food lies in the channels besides the battery: with Supply reach the slime at it lives on when it is cut off. */
  fed: boolean;
}

const reaches = (joined: Uint8Array, cells: readonly number[]) => cells.some((c) => joined[c]);

/** `door`: a lit cell is shut (engine/supply.ts lightShutsOn()). */
export function groundOf(
  env: Uint8Array,
  width: number,
  height: number,
  discs: { battery: Disc; lamps: readonly Disc[] },
  door: boolean,
): Ground {
  const cells = width * height;
  const [open, light, dark] = [new Uint8Array(cells), new Uint8Array(cells), new Uint8Array(cells)];
  let size = 0;
  for (let i = 0; i < cells; i++) {
    open[i] = (env[i * 4] ?? 0) < 128 ? 1 : 0;
    light[i] = open[i] ? (env[i * 4 + 2] ?? 0) : 0;
    dark[i] = open[i] && (light[i] ?? 0) < 128 ? 1 : 0;
  }
  const battery = cellsOn(discs.battery, width, height);
  const lamps = discs.lamps.map((d) => cellsOn(d, width, height));
  const way = flood(width, height, dark, battery);
  for (const cell of way) size += cell;
  const channel = flood(width, height, open, battery);
  const [reached, never] = [lamps.map((l) => reaches(way, l)), lamps.map((l) => !reaches(door ? way : channel, l))];
  // The edge of the food of the battery is a cell wide.
  const { x, y, r } = discs.battery;
  const far = (i: number) => Math.hypot((i % width) + 0.5 - x, Math.floor(i / width) + 0.5 - y) > r + 2;
  const fed = open.some((o, i) => o === 1 && (env[i * 4 + 1] ?? 0) >= 128 && far(i));
  return { width, height, battery, lamps, open, channel, light, way, size, reached, never, fed };
}

/**
 * Why the lamps cannot show `wanted` on this ground: the way to a lamp that should be on is `shut`, or a way without
 * light or walls leads to a lamp that should be off, `open`. Undefined on the ground of the scene.
 */
export type Misfit = 'shut' | 'open' | undefined;
export const misfit = ({ reached, never }: Pick<Ground, 'reached' | 'never'>, wanted: readonly boolean[]): Misfit =>
  wanted.some((on, i) => on && never[i]) ? 'shut' : wanted.some((on, i) => !on && reached[i]) ? 'open' : undefined;

export interface Reading {
  /** 1 for every cell of the tube that is joined to the battery. */
  joined: Uint8Array;
  /** For each lamp, whether the joined tube reaches it. */
  lamps: boolean[];
  /** The share of the open way that holds joined slime. */
  filled: number;
  /** The number of dark cells with slime that no dark way joins to the battery: the light or a wall cut it off. */
  apart: number;
}

/**
 * Reads a circuit from its trail, one value per cell. `level`: the least trail of a tube, LEVEL × deposit / decay. A cell
 * without a trail never joins: with a deposit of 0 the level is 0 too.
 */
export function read(g: Ground, trail: ArrayLike<number>, level: number): Reading {
  const good = new Uint8Array(g.width * g.height);
  for (let i = 0; i < good.length; i++) {
    const t = trail[i] ?? 0;
    good[i] = g.open[i] && t > 0 && t >= level ? 1 : 0;
  }
  const joined = flood(g.width, g.height, good, g.battery);
  let [inside, apart] = [0, 0];
  for (let i = 0; i < joined.length; i++) {
    if (joined[i] && g.way[i]) inside++;
    if (good[i] && !g.way[i] && (g.light[i] ?? 0) < 128) apart++;
  }
  return { joined, lamps: g.lamps.map((l) => reaches(joined, l)), filled: inside / Math.max(1, g.size), apart };
}

/** A lamp as the picture shows it: `on` follows the reading `raw`, which is the same since the step `since`. */
export interface LampState {
  on: boolean;
  raw: boolean;
  since: number;
}
export const DARK: LampState = { on: false, raw: false, since: 0 };

/** The lamp after a reading at `step`: it switches once the reading was the same for `wait` steps. */
export function steady(lamp: LampState, raw: boolean, step: number, wait: number): LampState {
  const since = raw === lamp.raw ? lamp.since : step;
  return { raw, since, on: step - since >= wait ? raw : lamp.on };
}

/**
 * What the run says: `growing` before its first right answer, `switching` after a switch, `healing` when the wire broke
 * without a switch, `right`, or `wrong` when the answer stays wrong.
 */
export type Phase = 'growing' | 'switching' | 'healing' | 'right' | 'wrong';

export interface Run {
  phase: Phase;
  lamps: LampState[];
  /** The step of the last switch, or 0. */
  changed: number;
  /** The best share of the way that was filled since the last switch or break, and its step. */
  best: number;
  grew: number;
  /** The step of the last right answer; undefined before the first one. */
  last: number | undefined;
  /** For how many steps a reading had to stay the same at the last one. */
  wait: number;
}
export const freshRun = (lamps: number): Run => ({
  phase: 'growing',
  lamps: Array.from({ length: lamps }, () => DARK),
  changed: 0,
  best: 0,
  grew: 0,
  last: undefined,
  wait: STEADY,
});

/** The run after a switch at `step`: the way is another one. */
export const switched = (run: Run, step: number): Run => ({
  ...run,
  changed: step,
  best: 0,
  grew: step,
  phase: run.last === undefined ? 'growing' : 'switching',
});

/**
 * The run after a change of the ground by hand at `step`. The way is another one, so the best share of the old way says
 * nothing: slime that grows back over a longer way must not count as standing still.
 */
export const regrounded = (run: Run, step: number): Run => ({ ...run, best: 0, grew: step });

/**
 * The run after a reading at `step`. `wanted`: what the lamps should show. An answer is right once the way is filled and
 * every lamp was steady. It stays right until a lamp goes wrong: then the wire broke, or the user changed the ground.
 * `stuck`: the ground cannot give the answer (misfit()), so there is nothing to wait for.
 */
export function next(
  run: Run,
  { lamps: raw, filled }: Pick<Reading, 'lamps' | 'filled'>,
  wanted: readonly boolean[],
  step: number,
  stuck = false,
): Run {
  const rests = (run.phase === 'right' || run.phase === 'healing') && step - run.changed >= SETTLED;
  const wait = rests ? QUICK : STEADY;
  const lamps = run.lamps.map((l, i) => steady(l, raw[i] ?? false, step, wait));
  const agree = lamps.every((l, i) => l.on === wanted[i]);
  const calm = step - run.changed >= STEADY && lamps.every((l) => l.on === l.raw && step - l.since >= wait);
  if (agree && (run.phase === 'right' || (calm && filled >= FILLED)))
    return { ...run, lamps, wait, best: filled, grew: step, last: step, phase: 'right' };
  if (stuck) return { ...run, lamps, wait, best: 0, grew: step, phase: 'wrong' };
  if (run.phase === 'right') return { ...run, lamps, wait, best: filled, grew: step, phase: 'healing' };
  // Growth of less than a hundredth of the way is the noise of the agents.
  const more = filled > run.best + 0.01;
  const grew = more ? step : run.grew;
  const patient = step - Math.max(run.changed, grew) < PATIENCE;
  const phase = !patient ? 'wrong' : run.phase === 'wrong' ? 'growing' : run.phase;
  return { ...run, lamps, wait, best: more ? filled : run.best, grew, phase };
}
