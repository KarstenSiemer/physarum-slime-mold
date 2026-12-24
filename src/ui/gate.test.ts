// The slime gate in the app (ADR 0121): the switches of the inputs, the readings, the verdict and the counts of a visit.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CpuBackend } from '../engine/cpu-backend';
import { Engine } from '../engine/engine';
import { READY, type Bits } from '../model/gate';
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
  beforeEach(async () => {
    o = await open();
    o.app.canCollide = true;
    [step, onFood, asked] = [0, [0, 0], 0];
    run = { busy: false, restarts: 1, settings: { seed: 5 } };
  });
  /** One animation frame of the scene at `at` with these agents on OR and AND. */
  const frame = async (at: number, agents = onFood) => {
    [step, onFood] = [at, agents];
    const sim = {
      width: 576,
      height: 224,
      step,
      agentsOn: () => {
        asked++;
        return Promise.resolve([...onFood]);
      },
    };
    o.watchGate({ ...run, sim } as unknown as Parameters<Open['watchGate']>[0]);
    for (let i = 0; i < 5; i++) await Promise.resolve();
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
