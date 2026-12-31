// The test of this computer (ADR 0124): how long a step and a picture take in fixed scenes, without the page around it.
//
// Windows resets the driver of the graphics card when one job takes 2 s, and the page then loses its device. So the test
// sends its work in small packages, waits for the card after each one, and leaves out a scene that would be too slow.
import type { Engine } from '../../engine/engine';
import { OutOfMemoryError } from '../../engine/gpu';
import { capacityCount, gridOf } from '../../engine/sizing';
import { sameLattice, type Lattice, type Settings } from '../../model/params';
import { presetById } from '../../model/presets';

/** A package takes at most about this long. */
export const PACKAGE_MS = 100;
/** A scene is left out when one step or one picture takes longer. */
export const TOO_SLOW_MS = 200;
/** The large pictures are not tried when one would take longer, by the time of those in the window: a picture is one job. */
const LARGE_PICTURE_MS = 800;
/** Steps that count as one measurement, and so the most in a package. */
export const SAMPLE = 20;
/** Single steps in a row that must be too slow: the first one can be slow alone. */
const PATIENCE = 3;
/** Longest wait for a part of a picture that is still being built. */
const BUILD_MS = 60_000;

export interface Case {
  name: string;
  settings: Settings;
}

export interface Plan {
  cases: Case[];
  /** Steps before the first measurement. */
  warm: number;
  samples: number;
  /** Pictures of each size. */
  pictures: number;
  /** The second size of the pictures; the first is that of the window. */
  large: { width: number; height: number };
}

const scene = (id: string, name: string, lattice: Lattice): Case => {
  const p = presetById(id);
  if (!p) throw new Error(`No scene ${id}`);
  return { name, settings: { ...p.settings(), lattice, seed: 1 } };
};

/** The smallest first: each one says how long the next will take. The first two are the runs of ADR 0028 and ADR 0110. */
export const fullPlan = (): Plan => ({
  cases: [
    scene('three-strains', 'Three-strain weave', [1536, 960]),
    scene('closed-rim', 'Closed rim', [1536, 1536]),
    scene('closed-rim', 'Closed rim', [3840, 2160]),
    scene('three-strains', 'Three-strain weave', [3072, 1728]),
  ],
  warm: 300,
  samples: 15,
  pictures: 30,
  large: { width: 3840, height: 2160 },
});

/** For tests (`?bench=tiny`). */
export const tinyPlan = (): Plan => ({
  cases: [
    scene('three-strains', 'Three-strain weave', [96, 64]),
    scene('closed-rim', 'Closed rim', [96, 96]),
    scene('closed-rim', 'Closed rim', [128, 64]),
  ],
  warm: 4,
  samples: 3,
  pictures: 2,
  large: { width: 320, height: 180 },
});

/** The least, the middle and the largest time, in ms. */
export interface Times {
  least: number;
  middle: number;
  most: number;
}

export function timesOf(ms: readonly number[]): Times {
  const s = [...ms].sort((a, b) => a - b);
  const half = s.length >> 1;
  const middle = s.length % 2 ? s[half] : ((s[half - 1] ?? 0) + (s[half] ?? 0)) / 2;
  return { least: s[0] ?? 0, middle: middle ?? 0, most: s[s.length - 1] ?? 0 };
}

/** How many steps the next package holds: twice as many as the last, as long as it stays below PACKAGE_MS. */
export class Pace {
  private size = 1;
  private slow = 0;

  next(left: number): number {
    return Math.min(this.size, left);
  }

  /** `steps` took `ms`. False: this scene is too slow for the computer. */
  took(steps: number, ms: number): boolean {
    this.slow = steps === 1 && ms > TOO_SLOW_MS ? this.slow + 1 : 0;
    this.size = Math.max(1, Math.min(2 * steps, SAMPLE, Math.floor((PACKAGE_MS * steps) / Math.max(ms, 0.01))));
    return this.slow < PATIENCE;
  }
}

export interface Row {
  name: string;
  cells: Lattice;
  agents: number;
  bytes: number;
  /** Per step. */
  step?: Times;
  /** Per picture, in the size of the window and in the large size. */
  window?: Times;
  large?: Times;
  /** Why a time is missing. */
  note?: string;
}

/** `whole`: all scenes had their turn. */
export type End = 'whole' | 'stopped' | 'device' | 'memory' | 'error';

export interface Report {
  rows: Row[];
  end: End;
  error?: string;
}

export interface Job {
  engine: Engine;
  plan: Plan;
  /** The user wants to stop: read after every package. */
  stopped: () => boolean;
  /** Scene number `at` begins, or a part of it is done (0 to 1). */
  onprogress?: (at: number, share: number) => void;
  now?: () => number;
}

class Stop extends Error {
  constructor(
    readonly end: End,
    message = '',
  ) {
    super(message);
  }
}
class TooSlow extends Error {}

/** Resolves when the tab shows: a hidden tab runs slower. */
async function visible() {
  while (document.hidden)
    await new Promise((done) => {
      document.addEventListener('visibilitychange', done, { once: true });
    });
}

/**
 * Runs the plan on the engine, whose frame loop the caller stopped, and puts the scene from before back at the end: its
 * settings and everything that was painted, as a fresh run. It never throws.
 */
export async function runBench({ engine: e, plan, stopped, onprogress, now = () => performance.now() }: Job) {
  const { canvas, onAdjust, onCut, onError, onEdits, covered, settings } = e;
  const size = { width: canvas.width, height: canvas.height };
  e.finishSweep();
  const edits = [...e.envList()];
  const report: Report = { rows: [], end: 'whole' };
  /** Resolves at the loss of the device or at an error of the engine: nothing waits longer than that. */
  let broke: (why: Stop) => void = () => undefined;
  let why: Stop | undefined;
  const broken = new Promise<void>((done) => {
    broke = (s) => {
      why ??= s;
      done();
    };
  });
  void e.backend.lost.then((message) => {
    broke(new Stop('device', message));
  });
  // Without memory the engine takes a smaller grid by itself: that is another scene, so the test ends.
  e.onAdjust = (message) => {
    broke(new Stop('memory', message));
  };
  e.onError = (err) => {
    broke(new Stop(err instanceof OutOfMemoryError ? 'memory' : 'error', String(err)));
    onError?.(err);
  };
  [e.onCut, e.onEdits, e.covered] = [undefined, undefined, undefined];

  /** Waits for `work`, and ends the test at an error or when the user stops it. */
  const wait = async (work: Promise<unknown>) => {
    await Promise.race([work, broken]);
    if (why) throw why;
    if (stopped()) throw new Stop('stopped');
  };
  /** The time that the graphics card takes for `work`. */
  const timed = async (work: () => void) => {
    await visible();
    const from = now();
    work();
    await wait(e.sim.finish());
    return now() - from;
  };
  const draw = () => {
    e.invalidate();
    e.frame(now(), 0);
  };
  /**
   * The time of a picture after a step, as each one of a film: the first picture of a step also runs the passes that
   * prepare the trail for the view. A second picture of the same step takes less.
   */
  const picture = async () => {
    e.sim.run(1);
    await wait(e.sim.finish());
    return timed(draw);
  };
  const resize = (to: { width: number; height: number }) => {
    const { width, height } = canvas;
    if (to.width === width && to.height === height) return;
    [canvas.width, canvas.height] = [to.width, to.height];
    e.resized(width, height);
  };

  async function pictures(count: number, onpart: () => void): Promise<Times> {
    await wait(Promise.resolve(e.backend.prepare?.(e.sim, e.settings, e.view, true)));
    const limit = now() + BUILD_MS;
    // The first pictures build what they still need and find their brightness.
    for (let warm = 0; warm < 3 || !e.whole; warm++) {
      if (now() > limit) throw new Stop('error', 'A part of the picture was not built in a minute.');
      const ms = await picture();
      if (warm > 0 && e.whole && ms > TOO_SLOW_MS) throw new TooSlow();
    }
    const all: number[] = [];
    while (all.length < count) {
      all.push(await picture());
      onpart();
    }
    return timesOf(all);
  }

  /** The largest time per cell and agent so far: a guess for the next scene. */
  let cost = 0;

  async function one({ settings: s }: Case, row: Row, onpart: (share: number) => void) {
    const work = row.cells[0] * row.cells[1] + row.agents;
    if (cost * work > TOO_SLOW_MS) throw new TooSlow();
    await wait(e.load(s));
    e.fitView();
    await wait(e.prepared());
    const pace = new Pace();
    const parts = plan.warm / SAMPLE + plan.samples + (2 * plan.pictures) / SAMPLE;
    let done = 0;
    const part = (n: number) => {
      done += n;
      onpart(Math.min(1, done / parts));
    };
    const steps = async (n: number) => {
      let sum = 0;
      for (let left = n; left > 0;) {
        const count = pace.next(left);
        const ms = await timed(() => {
          e.sim.run(count);
        });
        if (!pace.took(count, ms)) throw new TooSlow();
        part(count / SAMPLE);
        [sum, left] = [sum + ms, left - count];
      }
      return sum / n;
    };
    await steps(plan.warm);
    const all: number[] = [];
    for (let i = 0; i < plan.samples; i++) {
      all.push(await steps(SAMPLE));
      // For the eye, outside the measured time.
      draw();
      await wait(e.sim.finish());
    }
    row.step = timesOf(all);
    cost = Math.max(cost, row.step.middle / work);
    const onpicture = () => {
      part(1 / SAMPLE);
    };
    row.window = await pictures(plan.pictures, onpicture);
    const share = (plan.large.width * plan.large.height) / (size.width * size.height);
    if (row.window.middle * share > LARGE_PICTURE_MS) throw new TooSlow();
    resize(plan.large);
    try {
      row.large = await pictures(plan.pictures, onpicture);
    } finally {
      resize(size);
    }
  }

  try {
    for (const [i, c] of plan.cases.entries()) {
      onprogress?.(i, 0);
      const cells = gridOf(c.settings, 1);
      const agents = Math.min(e.backend.maxAgents, capacityCount(c.settings, ...cells));
      const row: Row = { name: c.name, cells, agents, bytes: e.bytesOf(c.settings) };
      report.rows.push(row);
      if (!sameLattice(e.fit(c.settings).lattice, c.settings.lattice)) {
        row.note = 'left out: no room in the memory';
        continue;
      }
      try {
        await one(c, row, (share) => onprogress?.(i, share));
      } catch (err) {
        if (!(err instanceof TooSlow)) throw err;
        row.note = 'too slow for the rest';
      }
    }
  } catch (err) {
    const { end, message } =
      err instanceof Stop ? err : new Stop(err instanceof OutOfMemoryError ? 'memory' : 'error', String(err));
    report.end = end;
    if (message) report.error = message;
  }
  [e.onAdjust, e.onCut, e.onError, e.onEdits, e.covered] = [onAdjust, onCut, onError, onEdits, covered];
  if (report.end !== 'device') {
    resize(size);
    await e.load(settings, [], settings.boundary, edits).catch((err: unknown) => onError?.(err));
    e.fitView();
  }
  return report;
}

const count = (n: number) => n.toLocaleString('en-US');
const ms = (v: number) => (v < 10 ? v.toFixed(2) : v.toFixed(1));
const spread = (t: Times | undefined) => (t ? `${ms(t.least)} / ${ms(t.middle)} / ${ms(t.most)} ms` : 'no time');
export const cellsText = ([w, h]: Lattice) => `${count(w)} × ${count(h)}`;

const ENDS: Record<End, string> = {
  whole: 'The test ran to its end.',
  stopped: 'You stopped the test.',
  device: 'The graphics card stopped.',
  memory: 'The memory of the graphics card was too small.',
  error: 'The test ended with an error.',
};
export const endText = (r: Report) => ENDS[r.end];

/** The result as a text to copy. `about`: lines on the app and the computer. */
export function reportText(r: Report, plan: Plan, about: readonly string[]): string {
  const large = cellsText([plan.large.width, plan.large.height]);
  return [
    'Physarum, test of this computer',
    ...about,
    `Times: least / middle / largest. A step: ${plan.samples} times ${SAMPLE} steps. A picture: ${plan.pictures} times, each after one step.`,
    ...r.rows.flatMap((row) => [
      '',
      `${row.name}, ${cellsText(row.cells)} cells, ${count(row.agents)} agents, ${count(Math.round(row.bytes / 2 ** 20))} MiB`,
      `  step: ${spread(row.step)}`,
      `  picture in the window: ${spread(row.window)}`,
      `  picture with ${large} pixels: ${spread(row.large)}`,
      ...(row.note ? [`  ${row.note}`] : []),
    ]),
    '',
    endText(r) + (r.error ? ` (${r.error})` : ''),
  ].join('\n');
}
