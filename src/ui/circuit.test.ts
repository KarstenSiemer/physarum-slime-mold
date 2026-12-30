// The slime circuits in the app (ADR 0122): the switches change the light while the run goes on, their list and link do
// not grow, and the reading leads to the lamps, the phase and the ticks of the rows.
import { describe, expect, it, vi } from 'vitest';
import { CpuBackend, CpuSim } from '../engine/cpu-backend';
import { Engine } from '../engine/engine';
import { circuitOf, planOf, toShape } from '../model/circuits';
import { fromFrame } from '../engine/environment';
import { presetById } from '../model/presets';
import { decodeLink, encodeLink } from '../model/url';
import { PATIENCE } from '../model/wire';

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

  it('do not pile up: after six flips of each switch the list and the link are as short as before', async () => {
    const o = await open('adds-0-to-3');
    const engine = await withEngine(o);
    const [list, hash, env] = [engine.envList().length, await hashOf(o), sim(engine).env.slice()];
    for (let i = 0; i < 24; i++) o.flip(i % 4);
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

  it('come back after the user erased or added light on their patches', async () => {
    const o = await open('two-of-three');
    const engine = await withEngine(o);
    const { width, height } = engine.sim;
    const c = circuitOf('two-of-three');
    const [plan, start] = [planOf(c), sim(engine).env.slice()];
    const patch = plan.patches.findIndex((p) => p.input === 1);
    const [x, y] = plan.patches[patch]?.at ?? [0, 0];
    const at = (dx: number): [number, number] => [((x + dx) / plan.lattice[0]) * width, (y / plan.lattice[1]) * height];
    for (const kind of ['erase', 'light'] as const) {
      o.setSwitches(kind === 'erase' ? '101' : '111');
      engine.paint({ kind, from: at(-22), to: at(22), radius: 15 });
      engine.frame(performance.now(), 0);
      await look(o, engine);
      expect(o.patchNow(patch), kind).toEqual({
        ...(kind === 'erase' ? { lit: false, text: 'light erased' } : { lit: true, text: 'light added' }),
        differs: true,
      });
      expect(o.spoiled(), kind).toEqual(['B']);
      o.flip(1);
      o.flip(1);
      await look(o, engine);
      expect([o.spoiled(), o.currentDrawing().strokes], kind).toEqual([[], []]);
    }
    o.setSwitches('101');
    expect(Buffer.compare(sim(engine).env, start)).toBe(0);
    o.setEngine(undefined);
  });

  it('put the light on the ground that a sweep of cleared edits has judged first', async () => {
    const o = await open();
    const engine = await withEngine(o);
    const finish = vi.spyOn(engine, 'finishSweep');
    const swap = vi.spyOn(engine, 'swap');
    o.flip(0);
    expect(finish).toHaveBeenCalledBefore(swap);
    // The simulation holds the whole new list: a reading may start.
    expect(engine.allPainted).toBe(true);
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
    // In a small picture a finger may land beside the channel: up to 22 CSS pixels from its middle, at a ratio of 2.
    engine.zoomAt(800, 500, 0.25);
    const [first] = plan.patches;
    if (!first) throw new Error('no patch');
    const [x0, y0] = engine.toCanvas(...fromFrame(toShape(plan, first.at), [270, 100], 'box'));
    expect([36, 60].map((d) => o.patchUnder(engine, [x0, y0 - d]))).toEqual([first.input, undefined]);
    o.setEngine(undefined);
  });
});

/** Lets the app read the run once, without a step. */
async function look(o: Open, engine: Engine) {
  void o.watchCircuit(engine);
  await new Promise((done) => setTimeout(done));
}

describe('the reading of a circuit', () => {
  /** Lets the run go on by `steps`, with a reading as often as the app takes one. */
  async function go(o: Open, engine: Engine, steps: number, trail: (cell: number) => number) {
    const s = sim(engine);
    for (let k = 0; k < steps; k += 10) {
      s.run(10);
      s.trail = Float32Array.from({ length: s.width * s.height }, (_, i) => trail(i));
      void o.watchCircuit(engine);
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

  it('says nothing about a new row or a new scene before it has read it', async () => {
    const o = await open('one-plus-one');
    o.forgetCircuit(true);
    const engine = await withEngine(o);
    const says = () => {
      const now = o.shown();
      return [o.circuitNow()?.says(o.switches()?.row ?? '', now.answer), now.word];
    };
    expect(says()).toEqual(['1 + 1 = ?', 'Growing']);
    await go(o, engine, 160, filled(o));
    expect(says()).toEqual(['1 + 1 = 2', '✓ Right']);
    o.flip(0);
    // The lamps are still those of the slime, but they are no answer to the new row.
    expect([says(), o.shown().lamps, o.wire.touched]).toEqual([['0 + 1 = ?', 'Switching'], [true, false], true]);
    o.app.paused = true;
    expect(says()).toEqual(['0 + 1 = ?', 'Paused']);
    o.app.paused = false;
    // Back before a reading: the old answer holds.
    o.flip(0);
    expect(says()).toEqual(['1 + 1 = 2', '✓ Right']);
    o.app.paused = true;
    expect(says()).toEqual(['1 + 1 = 2', '✓ Right']);
    o.app.paused = false;
    o.loadPreset('stair-light');
    expect([says(), o.shown().lamps]).toEqual([['Lamp …', 'Growing'], []]);
    // The engine builds the new scene: the tube and the lamps of the old one are gone at the next frame.
    void o.watchCircuit({
      restarts: engine.restarts,
      sim: engine.sim,
      settings: engine.settings,
      busy: true,
      allPainted: true,
    });
    expect([o.field.ground, o.wire.lamps, o.wire.touched]).toEqual([undefined, [], false]);
    // A row of the same digits in another scene has no tick.
    expect(o.triedRow('11')).toBe(false);
    await vi.waitFor(() => {
      expect(engine.busy).toBe(false);
    });
    o.setEngine(undefined);
  });

  it('counts a cell from a tenth of deposit / decay on', async () => {
    const o = await open();
    o.forgetCircuit(true);
    const engine = await withEngine(o);
    const strain = engine.settings.strains[0];
    if (!strain) throw new Error('no strain');
    const level = (0.1 * strain.deposit) / strain.decay;
    expect(level).toBe(2);
    await go(o, engine, 10, (cell) => (o.field.ground?.way[cell] ?? 1) * 0.99 * level);
    expect(o.field.joined?.includes(1)).toBe(false);
    await go(o, engine, 10, (cell) => (o.field.ground?.way[cell] ?? 1) * 1.01 * level);
    expect(o.field.joined?.includes(1)).toBe(true);
    o.setEngine(undefined);
  });

  it('dims a lamp while its tube is cut and the lamp still waits', async () => {
    const o = await open();
    o.forgetCircuit(true);
    const engine = await withEngine(o);
    await go(o, engine, 160, filled(o));
    expect([o.shown().lamps, o.shown().dim]).toEqual([[true], [false]]);
    o.setSwitches('11');
    await look(o, engine);
    await go(o, engine, 20, filled(o));
    expect([o.shown().lamps, o.shown().dim]).toEqual([[true], [true]]);
    await go(o, engine, 60, filled(o));
    expect([o.shown().lamps, o.shown().dim]).toEqual([[false], [false]]);
    o.setEngine(undefined);
  });

  it('is one at a time, and none before the ground holds every edit', async () => {
    const o = await open();
    const engine = await withEngine(o);
    const trail = vi.spyOn(sim(engine), 'strainTrail');
    const [busy, allPainted] = [false, false];
    void o.watchCircuit({ restarts: engine.restarts, sim: engine.sim, settings: engine.settings, busy, allPainted });
    expect(trail).not.toHaveBeenCalled();
    void o.watchCircuit(engine);
    sim(engine).run(10);
    void o.watchCircuit(engine);
    expect(trail).toHaveBeenCalledTimes(1);
    await new Promise((done) => setTimeout(done));
    void o.watchCircuit(engine);
    expect(trail).toHaveBeenCalledTimes(2);
    o.setEngine(undefined);
  });

  it('counts nothing when the run starts again meanwhile', async () => {
    const o = await open();
    o.forgetCircuit(true);
    const engine = await withEngine(o);
    await go(o, engine, 160, filled(o));
    const count = o.field.count;
    sim(engine).run(10);
    void o.watchCircuit(engine);
    engine.restarts++;
    await new Promise((done) => setTimeout(done));
    expect(o.field.count).toBe(count);
    engine.restarts--;
    o.setEngine(undefined);
  });

  it('of a paused run moves no lamp', async () => {
    const o = await open();
    o.forgetCircuit(true);
    const engine = await withEngine(o);
    await go(o, engine, 160, filled(o));
    // A cut by hand while the run is paused: a new ground, the same step.
    sim(engine).trail = new Float32Array(engine.sim.width * engine.sim.height);
    for (let i = 0; i < 4; i++) {
      o.app.envVersion++;
      await look(o, engine);
    }
    expect(o.field.joined?.includes(1)).toBe(false);
    expect([o.shown().phase, o.shown().dim]).toEqual(['right', [false]]);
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

  it('says that a lamp waits for the slime, and that slime which is cut off dies', async () => {
    const o = await open();
    o.forgetCircuit(true);
    const engine = await withEngine(o);
    await go(o, engine, 160, filled(o));
    expect([o.shown().phase, o.beside()]).toEqual(['right', undefined]);
    // B on: the light cuts the lamp off, and slime lives on in every dark cell.
    o.setSwitches('11');
    expect([o.shown().phase, o.beside()]).toEqual(['switching', undefined]);
    const dark = (cell: number) => ((o.field.ground?.light[cell] ?? 0) < 128 ? 10 : 0);
    await go(o, engine, 160, dark);
    expect([o.shown().phase, o.beside(), o.starves()]).toEqual(['right', 'dies', true]);
    await go(o, engine, 20, filled(o));
    expect([o.shown().phase, o.beside()]).toEqual(['right', undefined]);
    o.setSwitches('10');
    // At once, before the first reading of the new row.
    expect([o.shown().phase, o.beside()]).toEqual(['switching', 'waits']);
    await go(o, engine, 160, filled(o));
    expect([o.shown().phase, o.beside()]).toEqual(['right', undefined]);
    // A food on a lamp feeds the slime there, as in an old link: then the app must not say that it dies.
    const { width, height } = engine.sim;
    const lamp = planOf(circuitOf('stair-light')).lamps[0] ?? [0, 0];
    const at: [number, number] = [(lamp[0] / 270) * width, (lamp[1] / 100) * height];
    engine.paint({ kind: 'food', from: at, to: at, radius: 5 });
    engine.frame(performance.now(), 0);
    o.setSwitches('11');
    await go(o, engine, 160, dark);
    expect([o.shown().phase, o.beside(), o.starves()]).toEqual(['right', undefined, false]);
    o.setEngine(undefined);
  });

  it('says at once that painted light shuts the way, and that the slime grows once it is erased', async () => {
    const o = await open();
    o.forgetCircuit(true);
    const engine = await withEngine(o);
    await go(o, engine, 400, filled(o));
    const { width, height } = engine.sim;
    // Across the upper channel, between its two patches.
    const [x, y] = [0.5 * width, 0.15 * height];
    const stroke = { from: [x, y - 14] as [number, number], to: [x, y + 14] as [number, number], radius: 6 };
    engine.paint({ kind: 'light', ...stroke });
    engine.frame(performance.now(), 0);
    await go(o, engine, 40, filled(o));
    expect([o.shown().phase, o.beside(), o.spoiled()]).toEqual(['wrong', 'shut', []]);
    await go(o, engine, 700, filled(o));
    engine.paint({ kind: 'erase', ...stroke });
    engine.frame(performance.now(), 0);
    // The tube is there again, except beside the lamp.
    const back = (cell: number) => (cell % width < 0.8 * width ? filled(o)(cell) : 0);
    await go(o, engine, 100, back);
    expect([o.shown().phase, o.beside()]).toEqual(['growing', undefined]);
    await go(o, engine, 100, filled(o));
    expect(o.shown().phase).toBe('right');
    o.setSwitches('11');
    await go(o, engine, 160, filled(o));
    expect(o.shown().phase).toBe('right');
    // Two holes in the wall beside a lit patch: a dark way leads around it, so the lamp cannot stay off.
    const p = planOf(circuitOf('stair-light')).patches[1]?.at ?? [0, 0];
    for (const dx of [-30, 30]) {
      const hole: [number, number] = [((p[0] + dx) / 270) * width, ((p[1] - 11) / 100) * height];
      engine.paint({ kind: 'erase', from: hole, to: hole, radius: 6 });
    }
    engine.frame(performance.now(), 0);
    await go(o, engine, 100, filled(o));
    expect([o.shown().phase, o.beside(), o.spoiled()]).toEqual(['wrong', 'open', []]);
    o.setEngine(undefined);
  });

  it('waits anew for the slime after a change of the ground by hand', async () => {
    const o = await open();
    const engine = await withEngine(o);
    const { width } = engine.sim;
    // The slime stands still before the lamp.
    const short = (cell: number) => (cell % width < 0.8 * width ? filled(o)(cell) : 0);
    await go(o, engine, PATIENCE - 100, short);
    expect(o.shown().phase).toBe('growing');
    // A dot of wall beside the channels: it changes the ground, but not the way.
    engine.paint({ kind: 'wall', from: [3, 3], to: [3, 3], radius: 1 });
    engine.frame(performance.now(), 0);
    await go(o, engine, 300, short);
    expect([o.shown().phase, o.beside()]).toEqual(['growing', undefined]);
    await go(o, engine, PATIENCE, short);
    expect(o.shown().phase).toBe('wrong');
    o.setEngine(undefined);
  });

  it('starts again with a new run, and does nothing in another scene', async () => {
    const o = await open();
    const engine = await withEngine(o);
    await go(o, engine, 160, filled(o));
    expect(o.wire.phase).toBe('right');
    await engine.load(structuredClone(o.app.settings), presetById('stair-light')?.env);
    void o.watchCircuit(engine);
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
