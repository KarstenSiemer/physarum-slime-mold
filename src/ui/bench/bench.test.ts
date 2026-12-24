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

/** An engine whose steps take `stepMs` each and whose pictures take `pictureMs`, on a clock of its own. */
async function machine(stepMs: (cells: number) => number, pictureMs = 1) {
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
  let clock = 0;
  const packages: number[] = [];
  const createSim = backend.createSim.bind(backend);
  backend.createSim = async (...args) => {
    const sim = await createSim(...args);
    const run = sim.run.bind(sim);
    sim.run = (steps, tool) => {
      packages.push(steps);
      clock += steps * stepMs(sim.width * sim.height);
      run(steps, tool);
    };
    return sim;
  };
  const draw = backend.draw.bind(backend);
  backend.draw = () => {
    clock += pictureMs;
    return draw();
  };
  return { engine, backend, canvas, packages, lose, now: () => clock };
}

const plan = tinyPlan();
const go = { stopped: () => false, plan };

describe('the test', () => {
  it('measures every scene, and brings back the scene from before with its drawing', async () => {
    const { engine, canvas, now } = await machine(() => 2, 5);
    const [settings, edits, adjust] = [engine.settings, [...engine.envList()], vi.fn()];
    const onEdits = vi.fn();
    [engine.onAdjust, engine.onEdits] = [adjust, onEdits];
    const seen: number[] = [];
    const report = await runBench({ ...go, engine, now, onprogress: (at) => seen.push(at) });
    expect([report.end, report.error]).toEqual(['whole', undefined]);
    expect(report.rows.map((r) => r.cells)).toEqual(plan.cases.map((c) => c.settings.lattice));
    for (const r of report.rows) {
      expect(r.step).toEqual({ least: 2, middle: 2, most: 2 });
      expect([r.window?.middle, r.large?.middle, r.note]).toEqual([5, 5, undefined]);
    }
    expect([...new Set(seen)]).toEqual([0, 1, 2]);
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
    const { engine, canvas, now } = await machine(() => 1, 300);
    const report = await runBench({ ...go, engine, now });
    expect(report.rows.map((r) => [r.step?.middle, r.window, r.note])).toEqual(
      plan.cases.map(() => [1, undefined, 'too slow for the rest']),
    );
    expect([report.end, canvas.width]).toEqual(['whole', 160]);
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
