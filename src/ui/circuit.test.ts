// The slime circuits in the app (ADR 0122): the switches change the light while the run goes on, their list and link do
// not grow, and the reading leads to the lamps, the phase and the ticks of the rows.
import { describe, expect, it, vi } from 'vitest';
import { CpuBackend, CpuSim } from '../engine/cpu-backend';
import { Engine } from '../engine/engine';
import { circuitOf, planOf, toShape } from '../model/circuits';
import { fromFrame } from '../engine/environment';
import { presetById } from '../model/presets';
import { decodeLink, encodeLink } from '../model/url';

/** The modules of the app state, fresh for each test: the state lives in them. */
async function open(id = 'stair-light') {
  vi.resetModules();
  const [state, circuit, layer] = [
    await import('./state.svelte'),
    await import('./circuit.svelte'),
    await import('../model/wire'),
  ];
  if (id) state.loadPreset(id);
  return { ...state, ...circuit, wireModel: layer };
}
type Open = Awaited<ReturnType<typeof open>>;

async function withEngine(o: Open) {
  const canvas = { width: 1600, height: 1000, clientWidth: 800 } as HTMLCanvasElement;
  const engine = await Engine.create(canvas, structuredClone(o.app.settings), undefined, new CpuBackend());
  o.setEngine(engine);
  await o.startScene(engine);
  return engine;
}
const sim = (engine: Engine) => {
  if (!(engine.sim instanceof CpuSim)) throw new Error('no CPU simulation');
  return engine.sim;
};
const hashOf = async (o: Open) => (await encodeLink(structuredClone(o.app.settings), o.currentDrawing())).hash;

describe('the switches of a circuit', () => {
  it('change the light while the run goes on, to the ground of a fresh load', async () => {
    const o = await open();
    const engine = await withEngine(o);
    expect([o.switches()?.row, o.sceneChanged()]).toEqual(['10', false]);
    for (const row of ['11', '01', '00', '10']) {
      const starts = engine.restarts;
      o.setSwitches(row);
      expect([o.switches()?.row, o.sceneChanged(), engine.restarts], row).toEqual([row, false, starts]);
      const link = await decodeLink(await hashOf(o));
      if (!link) throw new Error(row);
      const other = await open('');
      other.openLink(link);
      const fresh = await withEngine(other);
      expect([other.app.scene, other.switches()?.row, other.sceneChanged()], row).toEqual(['stair-light', row, false]);
      expect(Buffer.compare(sim(engine).env, sim(fresh).env), row).toBe(0);
      other.setEngine(undefined);
    }
    o.setEngine(undefined);
  });

  it('do not pile up: after a hundred flips the list and the link are as short as before', async () => {
    const o = await open('adds-0-to-3');
    const engine = await withEngine(o);
    const [list, hash, env] = [engine.envList().length, await hashOf(o), sim(engine).env.slice()];
    for (let i = 0; i < 104; i++) o.flip(i % 4);
    expect(o.switches()?.row).toBe('0110');
    expect(engine.envList()).toHaveLength(list);
    expect(await hashOf(o)).toBe(hash);
    expect(Buffer.compare(sim(engine).env, env)).toBe(0);
    o.setEngine(undefined);
  });

  it('keep a wall that the user drew, over the light that goes and comes', async () => {
    const o = await open();
    const engine = await withEngine(o);
    const { width, height } = engine.sim;
    const p = planOf(circuitOf('stair-light')).patches[1];
    if (!p) throw new Error('no patch');
    const [x, y] = [(p.at[0] / 270) * width, (p.at[1] / 100) * height];
    engine.paint({ kind: 'wall', from: [x, y - 20], to: [x, y + 20], radius: 3 });
    expect(o.sceneChanged()).toBe(true);
    const cell = (Math.floor(y) * width + Math.floor(x)) * 4;
    for (const row of ['11', '10', '01']) {
      o.setSwitches(row);
      expect(o.currentDrawing().strokes, row).toHaveLength(1);
      expect(sim(engine).env[cell], row).toBe(255);
    }
    o.setEngine(undefined);
  });

  it('are in a link before the engine exists, and in one whose drawing is too large', async () => {
    const o = await open('two-of-three');
    o.setSwitches('011');
    const link = await decodeLink(await hashOf(o));
    if (!link) throw new Error('no link');
    const other = await open('');
    other.openLink(link);
    expect([other.app.scene, other.switches()?.row]).toEqual(['two-of-three', '011']);
    const engine = await withEngine(other);
    expect([other.switches()?.row, other.sceneChanged()]).toEqual(['011', false]);
    // More strokes than a link may hold: the link keeps the scene and its switches without them.
    const wall = { ...engine.envList()[0], kind: 'wall', radius: 3 } as never;
    const large = { ...other.currentDrawing(), strokes: Array.from({ length: 200_000 }, () => wall) };
    const { hash, dropped } = await encodeLink(structuredClone(other.app.settings), large);
    const small = await decodeLink(hash);
    if (!small) throw new Error('no small link');
    const third = await open('');
    third.openLink(small);
    expect([dropped, third.switches()?.row, third.sceneChanged()]).toEqual([true, '011', false]);
    other.setEngine(undefined);
  });

  it('turn over with a tap on their patch, and not beside the channels', async () => {
    const o = await open();
    const engine = await withEngine(o);
    engine.fitView();
    const c = o.circuitNow();
    if (!c) throw new Error('no circuit');
    const plan = planOf(c);
    const { center, scale } = engine.view;
    const pixel = (at: [number, number]): [number, number] => {
      const [x, y] = fromFrame(toShape(plan, at), [engine.sim.width, engine.sim.height], 'box');
      return [(x - center[0]) / scale + 800, (y - center[1]) / scale + 500];
    };
    for (const p of plan.patches) expect(o.patchUnder(engine, pixel(p.at))).toBe(p.input);
    // The middle of the ring and the battery hold no patch.
    expect(o.patchUnder(engine, pixel([135, 50]))).toBeUndefined();
    expect(o.patchUnder(engine, pixel(plan.battery))).toBeUndefined();
    o.setEngine(undefined);
  });
});

describe('the reading of a circuit', () => {
  /** Lets the run go on by `steps`, with a reading as often as the app takes one. */
  async function go(o: Open, engine: Engine, steps: number, trail: (cell: number) => number) {
    const s = sim(engine);
    for (let k = 0; k < steps; k += 10) {
      s.run(10);
      s.trail = Float32Array.from({ length: s.width * s.height }, (_, i) => trail(i));
      o.watchCircuit(engine);
      await new Promise((done) => setTimeout(done));
    }
  }
  /** Slime that fills the dark channels: the lamps then show the table. */
  const filled = (o: Open) => (cell: number) => (o.field.ground?.way[cell] ? 10 : 0);

  it('lights the lamp, says right and ticks the row, for every row', async () => {
    const o = await open();
    o.forgetCircuit(true);
    const engine = await withEngine(o);
    for (const [row, on] of [
      ['10', true],
      ['11', false],
      ['01', true],
      ['00', false],
    ] as const) {
      expect(o.triedRow(row)).toBe(false);
      o.setSwitches(row);
      await go(o, engine, 160, filled(o));
      expect([o.wire.phase, o.wire.lamps], row).toEqual(['right', [on]]);
      expect(o.triedRow(row)).toBe(true);
    }
    o.setEngine(undefined);
  });

  it('says that a lamp is wrong when slime stays in the light', async () => {
    const o = await open();
    o.forgetCircuit(true);
    const engine = await withEngine(o);
    await go(o, engine, 160, filled(o));
    expect(o.wire.phase).toBe('right');
    o.setSwitches('11');
    await go(o, engine, 100, () => 10);
    expect([o.wire.phase, o.wire.lamps]).toEqual(['switching', [true]]);
    await go(o, engine, 600, () => 10);
    expect([o.wire.phase, o.triedRow('11')]).toEqual(['wrong', false]);
    o.setEngine(undefined);
  });

  it('starts again with a new run, and does nothing in another scene', async () => {
    const o = await open();
    const engine = await withEngine(o);
    await go(o, engine, 160, filled(o));
    expect(o.wire.phase).toBe('right');
    await engine.load(structuredClone(o.app.settings), presetById('stair-light')?.env);
    o.watchCircuit(engine);
    expect([o.wire.phase, o.wire.lamps]).toEqual(['growing', [false]]);
    o.loadPreset('light');
    await vi.waitFor(() => {
      expect(engine.busy).toBe(false);
    });
    const read = vi.spyOn(sim(engine), 'strainTrail');
    await go(o, engine, 100, () => 10);
    expect(read).not.toHaveBeenCalled();
    expect(o.field.ground).toBeUndefined();
    o.setEngine(undefined);
  });
});
