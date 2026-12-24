// The slime gate in the app (ADR 0121): the switches of the inputs, the readings, the verdict and the counts of a visit.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CpuBackend } from '../engine/cpu-backend';
import { Engine } from '../engine/engine';
import { READY, ROWS, type Bits } from '../model/gate';
import { decodeLink, encodeLink } from '../model/url';

/** The modules of the app state, fresh for each test: the state lives in them. */
async function open() {
  vi.resetModules();
  const [state, gate, model] = [
    await import('./state.svelte'),
    await import('./gate.svelte'),
    await import('../model/gate'),
  ];
  state.loadPreset('gate-or-and');
  const inputs = () => model.inputsOf(state.gateDrawing()?.shapes ?? []);
  return { ...state, ...gate, inputs };
}
type Open = Awaited<ReturnType<typeof open>>;

async function withEngine(o: Open) {
  const canvas = { width: 1600, height: 1000 } as HTMLCanvasElement;
  const engine = await Engine.create(canvas, structuredClone(o.app.settings), undefined, new CpuBackend());
  o.setEngine(engine);
  await o.startScene(engine);
  return engine;
}
const startsOf = (engine: Engine) =>
  engine
    .envList()
    .filter((e) => e.kind === 'start')
    .slice(0, 2);

describe('the switches of the slime gate', () => {
  it('start the scene again with the inputs, which are no change of the scene', async () => {
    const o = await open();
    const engine = await withEngine(o);
    expect([o.inputs(), o.sceneChanged()]).toEqual(['11', false]);
    for (const row of ['10', '01', '00', '11'] as const) {
      const before = engine.restarts;
      o.setInputs(row);
      await vi.waitFor(() => {
        expect(engine.restarts).toBeGreaterThan(before);
      });
      expect([o.inputs(), o.sceneChanged()], row).toEqual([row, false]);
      // The spots of x and y in the engine's list, in the frame of the box: one that is off lies far outside it.
      expect(
        startsOf(engine)
          .map((e) => (e.from[0] < 1 ? '1' : '0'))
          .join(''),
        row,
      ).toBe(row);
    }
    o.setEngine(undefined);
  });

  it('keep a wall that the user drew, which is a change of the scene', async () => {
    const o = await open();
    const engine = await withEngine(o);
    engine.paint({ kind: 'wall', from: [100, 136], to: [100, 140], radius: 3 });
    expect(o.sceneChanged()).toBe(true);
    o.setInputs('10');
    await vi.waitFor(() => {
      expect(o.inputs()).toBe('10');
    });
    expect(o.sceneChanged()).toBe(true);
    expect(o.currentDrawing().strokes).toHaveLength(1);
    o.setEngine(undefined);
  });

  it('are in a link, before the engine exists and after', async () => {
    for (const row of ['00', '01', '10'] as const) {
      const o = await open();
      o.setInputs(row);
      expect([o.inputs(), o.sceneChanged()], row).toEqual([row, false]);
      const { hash } = await encodeLink(structuredClone(o.app.settings), o.currentDrawing());
      const link = await decodeLink(hash);
      if (!link) throw new Error(row);
      const other = await open();
      other.openLink(link);
      expect([other.app.scene, other.inputs(), other.sceneChanged()], row).toEqual(['gate-or-and', row, false]);
      const engine = await withEngine(other);
      expect([other.inputs(), other.sceneChanged()], row).toEqual([row, false]);
      expect(startsOf(engine)).toHaveLength(2);
      other.setEngine(undefined);
    }
  });

  it('stay in a link whose drawing is too large', async () => {
    const o = await open();
    const engine = await withEngine(o);
    for (const row of ROWS) {
      o.setInputs(row);
      await vi.waitFor(() => {
        expect(o.inputs()).toBe(row);
      });
      // More strokes than a link may hold: the link keeps the scene without them.
      const stroke = { kind: 'wall', from: [100, 136], to: [100, 140], radius: 3 } as const;
      const edit = { ...engine.envList()[0], ...stroke } as never;
      const drawing = { ...o.currentDrawing(), strokes: Array.from({ length: 200_000 }, () => edit) };
      const { hash, dropped } = await encodeLink(structuredClone(o.app.settings), drawing);
      expect(dropped).toBe(true);
      const link = await decodeLink(hash);
      if (!link) throw new Error(row);
      const other = await open();
      other.openLink(link);
      expect([other.inputs(), other.sceneChanged()], row).toEqual([row, false]);
    }
    o.setEngine(undefined);
  });

  it('leave a strain that the user adds without a start, and the notice names the tool for it', async () => {
    for (const row of ['11', '10'] as const) {
      const o = await open();
      const engine = await withEngine(o);
      o.setInputs(row);
      await vi.waitFor(() => {
        expect(o.inputs()).toBe(row);
      });
      const sown = vi.spyOn(engine.sim, 'run');
      o.addStrain();
      await engine.apply(structuredClone(o.app.settings));
      engine.reset();
      expect(o.app.settings.strains).toHaveLength(3);
      expect(o.app.notice, row).toContain('no place for it to start: place its agents with the tool Inoculate');
      const strains = sown.mock.calls.flatMap(([, tool]) => (tool ? [tool.strain] : []));
      expect([...new Set(strains)], row).toEqual(row === '11' ? [0, 1] : [0]);
      o.setEngine(undefined);
    }
  });

  it('need both strains', async () => {
    const o = await open();
    expect(o.bothStrains()).toBe(true);
    o.removeStrain(0);
    expect(o.bothStrains()).toBe(false);
  });

  it('do nothing in another scene', async () => {
    const o = await open();
    o.loadPreset('maze');
    const before = o.currentDrawing();
    o.setInputs('00');
    expect(o.gateDrawing()).toBeUndefined();
    expect(o.currentDrawing()).toEqual(before);
  });
});

describe('the run of the slime gate', () => {
  let o: Open;
  let step: number;
  let onFood: number[];
  let run: { busy: boolean; restarts: number; settings: { seed: number } };
  let asked: number;
  /** While true, a reading waits until the test calls the next of `answers`. */
  let slow: boolean;
  let answers: { resolve: (agents: number[]) => void; reject: () => void }[];
  beforeEach(async () => {
    o = await open();
    o.app.canCollide = true;
    [step, onFood, asked, slow, answers] = [0, [0, 0], 0, false, []];
    run = { busy: false, restarts: 1, settings: { seed: 5 } };
  });
  /** Lets the promises of a reading run. */
  const settle = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };
  /** One animation frame of the scene at `at` with these agents on OR and AND. */
  const frame = async (at: number, agents = onFood) => {
    [step, onFood] = [at, agents];
    const sim = {
      width: 576,
      height: 224,
      // The steps go on while a reading waits.
      get step() {
        return step;
      },
      agentsOn: () => {
        asked++;
        if (!slow) return Promise.resolve([...onFood]);
        return new Promise<number[]>((resolve, reject) => {
          answers.push({
            resolve,
            reject: () => {
              reject(new Error('the simulation is gone'));
            },
          });
        });
      },
    };
    // The restarts of the engine go on while a reading waits.
    const engine = {
      busy: run.busy,
      settings: run.settings,
      sim,
      get restarts() {
        return run.restarts;
      },
    };
    void o.watchGate(engine as unknown as Parameters<Open['watchGate']>[0]);
    await settle();
  };
  const set = (row: Bits) => {
    o.setInputs(row);
    run.restarts++;
  };

  it('is read every 100 steps, and at once at step 8,000', async () => {
    for (let s = 0; s < 1000; s += 10) await frame(s);
    expect(asked).toBe(10);
    await frame(READY - 50);
    await frame(READY - 1);
    expect([asked, o.gate.verdict]).toEqual([11, undefined]);
    await frame(READY);
    expect([asked, o.gate.verdict]).toEqual([12, 'wrong']);
  });

  it('has no verdict before step 8,000, then keeps its first one, while the outputs go on', async () => {
    await frame(READY - 1, [100, 100]);
    expect([o.gate.onFood, o.gate.verdict]).toEqual([[100, 100], undefined]);
    await frame(READY, [100, 100]);
    expect(o.gate.verdict).toBe('right');
    await frame(READY + 500, [100, 0]);
    expect([o.gate.onFood, o.gate.verdict]).toEqual([[100, 0], 'right']);
    expect(o.tally('11')).toEqual({ right: 1, wrong: 0 });
  });

  it('names the step of the reading, and says when the outputs changed after the verdict', async () => {
    await frame(READY - 5, [100, 0]);
    await frame(READY + 11, [100, 100]);
    expect([o.gate.verdict, o.gate.judgedAt, o.turned('11')]).toEqual(['right', READY + 11, false]);
    await frame(READY + 200, [100, 0]);
    expect([o.gate.verdict, o.gate.judgedAt, o.turned('11')]).toEqual(['right', READY + 11, true]);
  });

  it('is read at each step while the app is paused, and not again without a step', async () => {
    await frame(100);
    await frame(130);
    expect([asked, o.gate.step]).toEqual([1, 100]);
    o.app.paused = true;
    await frame(130);
    await frame(130);
    expect([asked, o.gate.step]).toEqual([2, 130]);
    await frame(131);
    expect([asked, o.gate.step]).toEqual([3, 131]);
  });

  it('drops a reading that ends after a restart', async () => {
    slow = true;
    await frame(READY, []);
    set('10'); // no frame runs before the answer
    answers[0]?.resolve([100, 100]);
    await settle();
    expect([o.gate.verdict, o.gate.onFood]).toEqual([undefined, undefined]);
    for (const row of ROWS) expect(o.tally(row), row).toEqual({ right: 0, wrong: 0 });
    // The next run is read again.
    await frame(0, []);
    expect(asked).toBe(2);
  });

  it('judges with the step and the inputs of the time when it asked, one reading at a time', async () => {
    slow = true;
    await frame(READY - 10, []);
    await frame(READY + 50, []);
    expect(asked).toBe(1);
    answers[0]?.resolve([100, 0]);
    await settle();
    expect([o.gate.step, o.gate.verdict]).toEqual([READY - 10, undefined]);
    await frame(READY + 60, []);
    await frame(READY + 90, []);
    // The list has the new inputs a moment before the run starts again.
    o.setInputs('10');
    answers[1]?.resolve([100, 0]);
    await settle();
    expect([o.gate.verdict, o.gate.judgedAt]).toEqual(['wrong', READY + 60]);
    expect([o.tally('11').wrong, o.tally('10').right]).toEqual([1, 0]);
  });

  it('goes on after a reading that failed', async () => {
    const failed = vi.fn();
    process.on('unhandledRejection', failed);
    slow = true;
    await frame(READY, []);
    answers[0]?.reject();
    await settle();
    await new Promise((done) => setTimeout(done));
    process.off('unhandledRejection', failed);
    expect(failed).not.toHaveBeenCalled();
    slow = false;
    await frame(READY + 1, [100, 100]);
    expect([asked, o.gate.verdict]).toEqual([2, 'right']);
  });

  it('does not count on a device that cannot run the measured scene', async () => {
    o.app.canCollide = false;
    await frame(READY, [100, 100]);
    expect([o.gate.changed, o.tally('11').right]).toEqual([true, 0]);
    o.app.canCollide = true;
    run.restarts++;
    o.app.lostLattice = [576, 224];
    await frame(READY, [100, 100]);
    expect([o.gate.changed, o.tally('11').right]).toEqual([true, 0]);
  });

  it('is not read without one of its foods', async () => {
    await frame(100, [50, 0]);
    expect(o.gate.onFood).toEqual([50, 0]);
    // The engine's sweep takes an erased food out of the list, and the drawing follows.
    const engine = await withEngine(o);
    const foods = engine.envList().filter((e) => e.kind === 'food');
    vi.spyOn(engine, 'envList').mockReturnValue(engine.envList().filter((e) => e !== foods[1]));
    o.app.envVersion++;
    await frame(READY, [50, 50]);
    expect([asked, o.gate.onFood, o.gate.verdict]).toEqual([1, undefined, undefined]);
    o.setEngine(undefined);
  });

  it('counts for its own row, and the same seed once', async () => {
    await frame(READY, [100, 0]);
    expect(o.tally('11')).toEqual({ right: 0, wrong: 1 });
    set('10');
    await frame(0, [0, 0]);
    expect([o.gate.verdict, o.gate.step]).toEqual([undefined, 0]);
    await frame(READY, [100, 0]);
    expect([o.tally('10'), o.tally('11')]).toEqual([
      { right: 1, wrong: 0 },
      { right: 0, wrong: 1 },
    ]);
    // The same seed again is the same run; another seed is a run of its own.
    run.restarts++;
    await frame(READY, [100, 0]);
    expect(o.tally('10')).toEqual({ right: 1, wrong: 0 });
    run.restarts++;
    run.settings.seed = 6;
    await frame(READY, [100, 0]);
    expect(o.tally('10')).toEqual({ right: 2, wrong: 0 });
    o.forgetRuns();
    expect(o.tally('10')).toEqual({ right: 0, wrong: 0 });
  });

  it('does not count once the rules changed or agents were placed, and says so', async () => {
    await frame(10);
    expect(o.gate.changed).toBe(false);
    // The speed and the seed are no change of the scene.
    o.app.settings.speed = 960;
    o.runAgain();
    await frame(20);
    expect(o.gate.changed).toBe(false);
    o.app.settings.growthMax = 20;
    await frame(READY, [100, 100]);
    expect([o.gate.changed, o.gate.verdict, o.tally('11').right]).toEqual([true, 'right', 0]);
    // The mark stays for the run, also when the value goes back.
    o.app.settings.growthMax = 16;
    await frame(READY + 200);
    expect(o.gate.changed).toBe(true);
    run.restarts++;
    await frame(0, [0, 0]);
    expect(o.gate.changed).toBe(false);
    o.disturbed();
    await frame(READY, [100, 100]);
    expect([o.gate.changed, o.tally('11').right]).toEqual([true, 0]);
  });

  it('is not read while the engine loads or in another scene', async () => {
    run.busy = true;
    await frame(500);
    run.busy = false;
    o.loadPreset('maze');
    await frame(500);
    expect(asked).toBe(0);
  });
});
