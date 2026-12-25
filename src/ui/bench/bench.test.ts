// The test of this computer (ADR 0124) with a made-up clock: the packages, what is left out, and how it ends.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CpuBackend } from '../../engine/cpu-backend';
import { Engine } from '../../engine/engine';
import { defaultSettings } from '../../model/params';
import { fits, memoryBudget, VIEW_BYTES_PER_CELL, BYTES_PER_AGENT, BYTES_PER_CELL } from '../../engine/sizing';
import { fullPlan, Pace, PACKAGE_MS, reportText, runBench, SAMPLE, timesOf, tinyPlan, TOO_SLOW_MS } from './bench';

beforeEach(() => {
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the packages', () => {
  it('begin with one step and grow while they stay short', () => {
    const pace = new Pace();
    const sizes: number[] = [];
    for (let i = 0; i < 8; i++) {
      const n = pace.next(1000);
      sizes.push(n);
      expect(pace.took(n, n)).toBe(true); // 1 ms per step
    }
    expect(sizes).toEqual([1, 2, 4, 8, 16, SAMPLE, SAMPLE, SAMPLE]);
    expect(pace.next(3)).toBe(3);
  });

  it.each([3, 12, 30, 60, 150])('never take longer than the limit with %i ms per step, or hold one step', (ms) => {
    const pace = new Pace();
    for (let i = 0; i < 20; i++) {
      const n = pace.next(1000);
      expect(n === 1 || n * ms <= PACKAGE_MS).toBe(true);
      expect(pace.took(n, n * ms)).toBe(true);
    }
  });

  it('give up after three slow steps in a row, and forgive a slow first one', () => {
    const slow = TOO_SLOW_MS + 1;
    const once = new Pace();
    expect([once.took(1, 3000), once.took(1, 5), once.took(1, slow), once.took(1, slow)]).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(once.took(1, slow)).toBe(false);
  });
});

it('gives the least, the middle and the largest time', () => {
  expect(timesOf([3, 1, 2])).toEqual({ least: 1, middle: 2, most: 3 });
  expect(timesOf([4, 1, 2, 3])).toEqual({ least: 1, middle: 2.5, most: 4 });
});

it('has four scenes that Full power holds on a computer with 8 GB, the smallest first', () => {
  const { cases } = fullPlan();
  const limits = {
    maxAgents: 2 ** 24,
    maxBufferBytes: 2 ** 30,
    maxGridSide: 8190,
    bytesPerCell: BYTES_PER_CELL + VIEW_BYTES_PER_CELL + 15,
    bytesPerAgent: BYTES_PER_AGENT,
    budget: memoryBudget(8, true),
  };
  const work = cases.map(({ settings: s }) => {
    const [w, h] = s.lattice ?? [0, 0];
    expect(fits(s, w, h, limits)).toBe(true);
    expect(s.seed).toBe(1);
    return s.density * w * h;
  });
  expect(work).toHaveLength(4);
  expect(Math.max(...work.slice(0, 2))).toBeLessThan(Math.min(...work.slice(2)));
});

/**
 * An engine on a clock of its own. A job of the graphics card adds its time only when somebody waits for the card
 * (Sim.finish()): `stepMs` for each step, by the cells and the number of the step, and `pictureMs` for a picture, by its
 * pixels. A second picture of the same step is free, as a part of its work is on a real card.
 */
async function machine(
  stepMs: (cells: number, step: number) => number,
  pictureMs: (pixels: number) => number = () => 1,
) {
  const backend = new CpuBackend();
  let lose: (message: string) => void = () => undefined;
  Object.assign(backend, { lost: new Promise<string>((done) => (lose = done)) });
  const canvas = { width: 160, height: 90 } as HTMLCanvasElement;
  const engine = await Engine.create(
    canvas,
    { ...defaultSettings(), lattice: [80, 45], density: 0.1 },
    undefined,
    backend,
  );
  engine.paint({ kind: 'food', from: [40, 20], to: [40, 20], radius: 5 });
  let [clock, due] = [0, 0];
  const packages: number[] = [];
  /** The width of the canvas at each picture, without repeats in a row. */
  const widths: number[] = [];
  /** Steps that ran before the passes were built. */
  let early = 0;
  let [built, drawn] = [true, -1];
  engine.prepared = async () => {
    await new Promise((done) => setTimeout(done, 0));
    built = true;
  };
  const createSim = backend.createSim.bind(backend);
  backend.createSim = async (...args) => {
    const sim = await createSim(...args);
    [built, drawn] = [false, -1];
    const [run, finish] = [sim.run.bind(sim), sim.finish.bind(sim)];
    sim.run = (steps, tool) => {
      packages.push(steps);
      if (!built) early += steps;
      for (let i = 0; i < steps; i++) due += stepMs(sim.width * sim.height, sim.step + i);
      run(steps, tool);
    };
    sim.finish = () => {
      [clock, due] = [clock + due, 0];
      return finish();
    };
    return sim;
  };
  const draw = backend.draw.bind(backend);
  backend.draw = (...args) => {
    if (engine.sim.step !== drawn) due += pictureMs(canvas.width * canvas.height);
    drawn = engine.sim.step;
    if (widths.at(-1) !== canvas.width) widths.push(canvas.width);
    return draw(...args);
  };
  return { engine, backend, canvas, packages, widths, lose, now: () => clock, early: () => early };
}

const plan = tinyPlan();
const go = { stopped: () => false, plan };

describe('the test', () => {
  it('measures every scene, and brings back the scene from before with its drawing', async () => {
    // The steps before the first measurement are slower, and a picture takes longer with more pixels.
    const { engine, canvas, widths, now, early } = await machine(
      (_, step) => (step < plan.warm ? 9 : 2),
      (pixels) => pixels / 14_400,
    );
    const [settings, edits, adjust] = [engine.settings, [...engine.envList()], vi.fn()];
    const onEdits = vi.fn();
    [engine.onAdjust, engine.onEdits] = [adjust, onEdits];
    const seen: number[] = [];
    const report = await runBench({ ...go, engine, now, onprogress: (at) => seen.push(at) });
    expect([report.end, report.error]).toEqual(['whole', undefined]);
    expect(report.rows.map((r) => r.cells)).toEqual(plan.cases.map((c) => c.settings.lattice));
    for (const r of report.rows) {
      expect(r.step).toEqual({ least: 2, middle: 2, most: 2 });
      expect([r.window?.middle, r.large?.middle, r.note]).toEqual([1, 4, undefined]);
    }
    expect([...new Set(seen)]).toEqual([0, 1, 2]);
    expect(widths).toEqual([160, 320, 160, 320, 160, 320]);
    expect(early()).toBe(0);
    expect(engine.settings).toEqual(settings);
    expect(engine.envList()).toEqual(edits);
    expect(edits).toHaveLength(1);
    expect([canvas.width, canvas.height, engine.sim.width, engine.sim.step]).toEqual([160, 90, 80, 0]);
    expect([engine.onAdjust, engine.onEdits]).toEqual([adjust, onEdits]);
    expect(onEdits).toHaveBeenCalled(); // the page hears of the drawing that is back
    expect(adjust).not.toHaveBeenCalled();
    const text = reportText(report, plan, ['App 1']);
    expect(text).toContain('Closed rim, 96 × 96 cells, 11,059 agents, 1 MiB\n  step: 2.00 / 2.00 / 2.00 ms');
    expect(text).toMatch(/The test ran to its end\.$/);
  });

  it('leaves out a scene whose step takes too long, by its first steps and by the scenes before', async () => {
    const { engine, packages, now } = await machine((cells) => (cells > 9000 ? 250 : 1));
    const report = await runBench({ ...go, engine, now });
    expect(report.end).toBe('whole');
    expect(report.rows.map((r) => r.step?.middle)).toEqual([1, undefined, 1]);
    expect(report.rows[1]?.note).toBe('too slow for the rest');
    // Three single steps, and no more of that scene.
    expect(packages.filter((n, i) => n === 1 && packages[i + 1] === 1).length).toBeGreaterThanOrEqual(2);

    const next = await machine(() => 190);
    // The weave has more agents: 190 ms in Closed rim mean more than 200 there.
    const cases = [plan.cases[1], plan.cases[0], plan.cases[0]].filter((c) => c !== undefined);
    const guess = await runBench({ ...go, plan: { ...plan, cases }, engine: next.engine, now: next.now });
    expect(guess.rows.map((r) => [r.step?.middle, r.note])).toEqual([
      [190, undefined],
      [undefined, 'too slow for the rest'],
      [undefined, 'too slow for the rest'],
    ]);
  });

  it('leaves out pictures that take too long, and goes on', async () => {
    const { engine, canvas, now } = await machine(
      () => 1,
      () => 300,
    );
    const report = await runBench({ ...go, engine, now });
    expect(report.rows.map((r) => [r.step?.middle, r.window, r.note])).toEqual(
      plan.cases.map(() => [1, undefined, 'too slow for the rest']),
    );
    expect([report.end, canvas.width]).toEqual(['whole', 160]);
  });

  it('tries no picture in the large size that would take very long', async () => {
    // The large size has 4 times the pixels of the window.
    const run = async (ms: number, large = plan.large) => {
      const { engine, canvas, widths, now } = await machine(
        () => 1,
        (pixels) => (ms * pixels) / 14_400,
      );
      const report = await runBench({ ...go, engine, now, plan: { ...plan, large, cases: plan.cases.slice(0, 1) } });
      const [row] = report.rows;
      return [row?.window?.middle, row?.large?.middle, row?.note, Math.max(...widths), canvas.width];
    };
    expect(await run(40)).toEqual([40, 160, undefined, 320, 160]);
    // It tries one of 600 ms, which is too slow for the rest.
    expect(await run(150)).toEqual([150, undefined, 'too slow for the rest', 320, 160]);
    expect(await run(150, { width: 640, height: 360 })).toEqual([150, undefined, 'too slow for the rest', 160, 160]);
  });

  it('leaves out a scene without room in the memory, and goes on', async () => {
    const { engine, backend, now } = await machine(() => 1);
    Object.assign(backend, { maxGridSide: 100 });
    const report = await runBench({ ...go, engine, now });
    expect(report.rows.map((r) => [r.step?.middle, r.note])).toEqual([
      [1, undefined],
      [1, undefined],
      [undefined, 'left out: no room in the memory'],
    ]);
    expect([report.end, backend.built.some((sim) => sim.width === 128)]).toEqual(['whole', false]);
  });

  it('ends at an error of the engine, also while it waits for the card, and tells the page', async () => {
    const { engine, now } = await machine(() => 1);
    const onError = vi.fn();
    engine.onError = onError;
    const err = new Error('a pass failed');
    const report = await runBench({
      ...go,
      engine,
      now,
      onprogress: (at, share) => {
        if (at !== 1 || share === 0) return;
        engine.sim.finish = () => new Promise(() => undefined);
        engine.onError?.(err);
      },
    });
    expect([report.end, report.error, report.rows.length]).toEqual(['error', 'Error: a pass failed', 2]);
    expect(onError).toHaveBeenCalledExactlyOnceWith(err);
    expect([engine.sim.width, engine.onError]).toEqual([80, onError]);
  });

  it('brings back only the drawing that an erase left, also while a long erase still sorts it out', async () => {
    const { engine, now } = await machine(() => 1);
    for (let i = 0; i < 600; i++)
      engine.paint({ kind: 'food', from: [10 + (i % 60), 22], to: [10 + (i % 60), 22], radius: 3 });
    engine.paint({ kind: 'erase', from: [0, 22], to: [80, 22], radius: 30 });
    const waiting = engine.envList().length;
    await runBench({ ...go, engine, now });
    expect(waiting).toBeGreaterThan(500);
    expect(engine.envList().length).toBeLessThan(5);
  });

  it('stops when the user wants it, and brings the scene back', async () => {
    const { engine, packages, now } = await machine(() => 1);
    const report = await runBench({ ...go, engine, now, stopped: () => packages.length > 3 });
    expect([report.end, report.rows.length, engine.sim.width]).toEqual(['stopped', 1, 80]);
  });

  it('ends at the loss of the device, touches the engine no more, and keeps what it measured', async () => {
    const { engine, backend, packages, lose, now } = await machine(() => 1);
    const report = await runBench({
      ...go,
      engine,
      now,
      onprogress: (at) => {
        if (at === 1 && packages.length > 12) lose('removed');
      },
    });
    expect([report.end, report.error, report.rows[0]?.step?.middle]).toEqual(['device', 'removed', 1]);
    expect(backend.built.at(-1)?.width).toBe(96);
    expect(reportText(report, plan, [])).toMatch(/The graphics card stopped\. \(removed\)$/);
  });

  it('ends when the memory does not suffice, and brings the scene back', async () => {
    const { engine, backend, now } = await machine(() => 1);
    const { OutOfMemoryError } = await import('../../engine/gpu');
    const adjust = vi.fn();
    engine.onAdjust = adjust;
    const report = await runBench({
      ...go,
      engine,
      now,
      onprogress: (at, share) => {
        if (at === 1 && share === 0) backend.before = () => Promise.reject(new OutOfMemoryError('full'));
      },
    });
    expect([report.end, engine.sim.width, engine.settings.lattice]).toEqual(['memory', 80, [80, 45]]);
    // The grid of the user did not change: the page hears nothing.
    expect(adjust).not.toHaveBeenCalled();
  });

  it('waits while the tab is hidden', async () => {
    const { engine, packages, now } = await machine(() => 1);
    const page = document as unknown as EventTarget & { hidden: boolean };
    page.hidden = true;
    const run = runBench({ ...go, engine, now });
    await new Promise((done) => setTimeout(done, 20));
    expect(packages).toEqual([]);
    page.hidden = false;
    page.dispatchEvent(new Event('visibilitychange'));
    expect((await run).end).toBe('whole');
  });
});
