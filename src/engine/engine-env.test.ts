// The engine keeps food, light and walls across new simulations (ADR 0019), checked in Node with a CPU backend
// whose painting mirrors the shaders (paint-reference.ts; sim.gpu.test.ts compares it with both GPU backends).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawingOf } from '../model/link';
import {
  defaultSettings,
  defaultStrain,
  FOOD_START,
  ruleSet,
  sameLattice,
  strainLike,
  toJones,
  type Boundary,
  type Lattice,
  type Settings,
} from '../model/params';
import { beforeMove } from '../model/before';
import { presetById, PRESETS, shapesAt, type EnvShape, type Preset } from '../model/presets';
import { decodeLink, encodeLink } from '../model/url';
import { BrushDrag } from '../ui/drag';
import { CpuBackend, CpuSim, hold } from './cpu-backend';
import { instance } from './instance';
import { NO_CELL } from './sites';
import { Engine } from './engine';
import { fromFrame, fromShape, fromStroke, strokeOn, type EnvEdit } from './environment';
import { OutOfMemoryError } from './gpu';
import {
  BYTES_PER_AGENT,
  BYTES_PER_AGENT_GL,
  BYTES_PER_CELL,
  BYTES_PER_CELL_HALF_FLOAT,
  FLUX_BYTES_PER_CELL,
  memoryBudget,
  SLIME_BYTES_PER_CELL as SLIME,
  TUBE_MAP_BYTES_PER_CELL_GL,
} from './sizing';
import { compact, Placement, sweep } from './sweep';
import { paintReference } from './paint-reference';
import { stampOf } from './slime';
import { slimePaint } from './slime-reference';
import { TERRITORY } from './territory';
import type { Backend, Stroke } from './types';

// 16:10, like a laptop window: a 512 grid has 512 × 320 cells.
const canvas = (width = 1600, height = 1000) => ({ width, height }) as HTMLCanvasElement;
/**
 * A scene of Jones from before it moved to Slime mold (ADR 0147), on a grid shaped like the screen, as after a pick in
 * the panel: its lattice keeps its cells on every screen (ADR 0026), and these tests change the screen's shape.
 */
const onScreen = (p: Preset | undefined, resolution: number): Preset | undefined =>
  p && { ...p, settings: () => ({ ...p.settings(), lattice: null, resolution }) };
// The Maze from before it moved to Slime mold (ADR 0147): the model Extended on a grid shaped like the screen.
const maze = beforeMove('maze');
const three = presetById('three-strains');
const shrinking = onScreen(beforeMove('shrinking'), 512);
if (!maze.env || !three || !shrinking?.env) throw new Error('presets missing');
const mazeEnv = maze.env;
const shrinkingEnv = shrinking.env;
/**
 * Revision 0 of Shrinking plasmodium's shapes, its 8 foods before ADR 0027, which old links still paint: the tests of
 * the sweep erase its food 6.
 */
const shrinking8 = shapesAt(shrinking, 0) ?? [];

/** The cells whose centre lies within `r` cells of `at`: every cell of a whole food dab there, on a w × h grid. */
const disc = ([x, y]: [number, number], r: number, w: number, h: number) => {
  let n = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (Math.hypot(i + 0.5 - x, j + 0.5 - y) <= r) n++;
  return n;
};

async function engineWith(settings: Settings, env = mazeEnv, c = canvas(), backend = new CpuBackend()) {
  const engine = await Engine.create(c, settings, undefined, backend);
  await engine.load(settings, env);
  return { engine, backend, sim: () => instance(engine.sim, CpuSim) };
}

const count = (env: Uint8Array, channel: number) => env.filter((v, i) => i % 4 === channel && v !== 0).length;
/** Bytes that differ (a readable failure instead of a diff of millions of bytes). */
const differing = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length ? a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0) : Infinity;
const empty = (env: Uint8Array) => count(env, 0) + count(env, 1) + count(env, 2) === 0;
const edits = (e: Engine) => (e as unknown as { edits: EnvEdit[] }).edits;
/** Food cells whose centre lies within `r` cells of `at`. */
const foodNear = (sim: CpuSim, [x, y]: [number, number], r: number) => {
  let n = 0;
  for (let j = 0; j < sim.height; j++)
    for (let i = 0; i < sim.width; i++)
      if ((sim.env[(j * sim.width + i) * 4 + 1] ?? 0) > 0 && Math.hypot(i + 0.5 - x, j + 0.5 - y) <= r) n++;
  return n;
};

describe('food, light and walls on a new simulation', () => {
  it('survive a grid change and come back byte for byte on the old grid', async () => {
    const { engine, sim } = await engineWith(maze.settings());
    expect([sim().width, sim().height]).toEqual([512, 320]);
    const before = sim().env.slice();
    expect(count(before, 0)).toBeGreaterThan(1000);
    expect(count(before, 1)).toBeGreaterThan(100);
    // The grid select in the panel, and the startup check, which lowers the grid the same way (App.svelte).
    await engine.apply({ ...engine.settings, resolution: 1024 });
    expect(sim().width).toBe(1024);
    // The same as loading the maze on this grid.
    const fresh = await engineWith({ ...maze.settings(), resolution: 1024 });
    expect(differing(sim().env, fresh.sim().env)).toBe(0);
    await engine.apply({ ...engine.settings, resolution: 512 });
    expect(differing(sim().env, before)).toBe(0);
  });

  it('survive density changes and the density cap of collision mode', async () => {
    const { engine, sim } = await engineWith(maze.settings());
    const before = sim().env.slice();
    const first = sim();
    await engine.apply({ ...engine.settings, density: 0.3 });
    expect(sim()).not.toBe(first); // a new simulation
    expect(differing(sim().env, before)).toBe(0);

    // Three strains: 3 agents per cell; collisions cap that at 1, which needs a new simulation.
    const t = await engineWith(three.settings(), []);
    t.engine.paint({ kind: 'food', from: [700, 400], to: [800, 450], radius: 9 });
    t.engine.frame(0, 0);
    const painted = t.sim().env.slice();
    expect(count(painted, 1)).toBeGreaterThan(100);
    const old = t.sim();
    await t.engine.apply({ ...t.engine.settings, collisions: true });
    expect(t.engine.settings.density).toBe(1);
    expect(t.sim()).not.toBe(old);
    expect(differing(t.sim().env, painted)).toBe(0);
  });

  it('survive the step-down after an out-of-memory error', async () => {
    const { engine, backend, sim } = await engineWith(maze.settings());
    backend.before = () => Promise.reject(new OutOfMemoryError('test'));
    await engine.apply({ ...engine.settings, resolution: 1024 });
    expect(engine.settings.resolution).toBe(768);
    const fresh = await engineWith({ ...maze.settings(), resolution: 768 });
    expect(differing(sim().env, fresh.sim().env)).toBe(0);
  });

  // ADR 0028, amendment of 2026-11-14: a pass that makes a buffer or texture at its first use (the flow, growth, the
  // picture of the tubes, the view) is outside the scopes of createSim(). The WebGPU device reports such an error
  // (Backend.onOutOfMemory), and a WebGL2 step or draw throws it. Before, the WebGPU error went to the console and the
  // run went on with textures that held nothing; the WebGL2 error stopped the app.
  describe('after an allocation that runs out of memory after the start', () => {
    it('survive the step-down when the device reports it', async () => {
      const { engine, backend, sim } = await engineWith({ ...maze.settings(), resolution: 1024 });
      const before = sim();
      backend.onOutOfMemory?.('test');
      expect(engine.busy).toBe(true);
      await engine.apply(engine.settings); // the rebuild on its way
      expect(engine.settings.resolution).toBe(768);
      expect(sim()).not.toBe(before);
      const fresh = await engineWith({ ...maze.settings(), resolution: 768 });
      expect(differing(sim().env, fresh.sim().env)).toBe(0);
    });

    it('survive the step-down when a step throws it', async () => {
      const { engine, sim } = await engineWith({ ...maze.settings(), resolution: 1024 });
      sim().run = () => {
        throw new OutOfMemoryError('test');
      };
      engine.frame(0, 1);
      expect(engine.busy).toBe(true);
      await engine.apply(engine.settings);
      expect(engine.settings.resolution).toBe(768);
      expect([sim().width, sim().height]).toEqual([768, 480]);
    });

    // ADR 0117: the light of the agents is a look, and the grid must not shrink for it.
    it('keep the grid when a look can give its memory back, and step down when it holds none', async () => {
      const { engine, backend, sim } = await engineWith({ ...maze.settings(), resolution: 1024 });
      const look = { held: true, refused: false };
      const calls: string[] = [];
      const make = backend.createSim.bind(backend);
      Object.assign(backend, {
        freeLook: (refuse = false) => {
          calls.push('free');
          const { held } = look;
          look.held = false;
          look.refused ||= refuse && held;
          return held;
        },
        createSim: (...args: Parameters<typeof make>) => {
          calls.push('create');
          return make(...args);
        },
      });
      const before = sim();
      backend.onOutOfMemory?.('test');
      await engine.apply(engine.settings);
      expect(engine.settings.resolution).toBe(1024);
      expect(sim()).not.toBe(before);
      expect(look).toEqual({ held: false, refused: true });
      // Without the light the memory is still too small.
      backend.onOutOfMemory?.('test');
      await engine.apply(engine.settings);
      expect(engine.settings.resolution).toBe(768);
      // A new simulation is made only once the light is gone.
      calls.length = 0;
      await engine.apply({ ...engine.settings, resolution: 512 });
      expect(calls).toEqual(['free', 'create']);
    });

    it('leave the grid alone when it comes while a new simulation is built', async () => {
      const { engine, backend } = await engineWith({ ...maze.settings(), resolution: 1024 });
      const release = hold(backend);
      const rebuilt = engine.apply({ ...engine.settings, resolution: 512 });
      // The new simulation allocates afresh. Stepping down from the old grid of 1024 would set 768.
      backend.onOutOfMemory?.('test');
      release();
      await rebuilt;
      expect(engine.settings.resolution).toBe(512);
    });

    it('report it when no grid with fewer cells is left', async () => {
      vi.stubGlobal('cancelAnimationFrame', () => undefined); // Engine.stop() in Node
      const { engine, backend } = await engineWith({ ...maze.settings(), resolution: 256 });
      const errors: unknown[] = [];
      engine.onError = (err) => errors.push(err);
      backend.onOutOfMemory?.('test');
      expect(engine.busy).toBe(false);
      expect(errors).toEqual([expect.any(OutOfMemoryError)]);
      vi.unstubAllGlobals();
    });
  });

  it('survive the memory fit, also when the canvas changed shape before a later setting change', async () => {
    // 1000 bytes per cell: the 512 MiB budget holds 768 × 480 but not 1024 × 640, nor 768 × 768.
    const backend = new CpuBackend();
    backend.bytesPerCell = 1000;
    const c = canvas();
    const { engine, sim } = await engineWith(maze.settings(), mazeEnv, c, backend);
    await engine.apply({ ...engine.settings, resolution: 1024 });
    expect([sim().width, sim().height]).toEqual([768, 480]);
    const fresh = await engineWith({ ...maze.settings(), resolution: 768 });
    expect(differing(sim().env, fresh.sim().env)).toBe(0);
    // The window turns square. Nothing is rebuilt until a setting changes; then the fit lowers the grid to 512.
    [c.width, c.height] = [1000, 1000];
    await engine.apply({ ...engine.settings, speed: 60 });
    expect([sim().width, sim().height]).toEqual([512, 512]);
    const square = await engineWith(maze.settings(), mazeEnv, canvas(1000, 1000));
    expect(differing(sim().env, square.sim().env)).toBe(0);
  });

  // ADR 0022: WebGL2 without float blending needs 1 B more per cell while covered food is on (sizing.ts). The first
  // version counted it always, which gave smaller grids than on main with covered food off.
  it('count the bytes of covered food only while it is on, and rebuild when they lower the grid', async () => {
    // 1000 B per cell fit 768 × 480 into the 512 MiB budget; with 500 more, only 512 × 320 fits.
    const backend = new CpuBackend();
    backend.bytesPerCell = 1000;
    backend.coveredBytesPerCell = 500;
    const { engine, sim } = await engineWith({ ...maze.settings(), resolution: 768 }, mazeEnv, canvas(), backend);
    expect([sim().width, sim().height]).toEqual([768, 480]);
    const before = sim();
    await engine.apply({ ...engine.settings, speed: 60 });
    expect(sim()).toBe(before);
    await engine.apply({ ...engine.settings, coveredFood: true });
    expect([sim().width, sim().height]).toEqual([512, 320]);
    expect(engine.settings.resolution).toBe(512);
    const fresh = await engineWith({ ...maze.settings(), resolution: 512 });
    expect(differing(sim().env, fresh.sim().env)).toBe(0);
  });

  // ADR 0029: the flow in the tubes holds 84 B more per cell (sizing.ts flowBytesPerCell()), only while it runs.
  it('count the bytes of the flow in the tubes only while it runs, and rebuild when they lower the grid', async () => {
    // 1400 B per cell fit 768 × 480 into the 512 MiB budget; with 84 more, only 512 × 320 fits.
    const backend = new CpuBackend();
    backend.bytesPerCell = 1400;
    const off = { ...maze.settings(), flow: false, resolution: 768 };
    const { engine, sim } = await engineWith(off, mazeEnv, canvas(), backend);
    expect([sim().width, sim().height]).toEqual([768, 480]);
    const before = sim();
    await engine.apply({ ...engine.settings, flowStrength: 4 });
    expect(sim()).toBe(before);
    await engine.apply({ ...engine.settings, flow: true });
    expect([sim().width, sim().height]).toEqual([512, 320]);
    expect(engine.settings.resolution).toBe(512);
    const fresh = await engineWith({ ...maze.settings(), resolution: 512 });
    expect(differing(sim().env, fresh.sim().env)).toBe(0);
  });

  // ADR 0031: every strain has a flow of its own, so a second strain doubles the bytes of the flow.
  it('count the bytes of the flow of every strain, and rebuild when a new strain lowers the grid', async () => {
    // 1305 B per cell, 15 for the slime field and its picture (ADR 0055, ADR 0057, ADR 0060) and 80 for the flow of
    // one strain fit 768 × 480; with 160 for two strains, only 512 × 320 fits.
    const backend = new CpuBackend();
    backend.bytesPerCell = 1305;
    const one = { ...maze.settings(), resolution: 768 };
    expect(one.flow).toBe(true);
    const { engine, sim } = await engineWith(one, mazeEnv, canvas(), backend);
    expect([sim().width, sim().height]).toEqual([768, 480]);
    const [first] = engine.settings.strains;
    if (!first) throw new Error('the Maze has a strain');
    await engine.apply({ ...engine.settings, strains: [first, { ...defaultStrain(1) }] });
    expect([sim().width, sim().height]).toEqual([512, 320]);
  });

  it('survive a switch between the dish and another arena, which changes the agent count', async () => {
    const { engine, sim } = await engineWith(shrinking.settings(), shrinking.env);
    const before = sim().env.slice();
    const agents = sim().agents;
    expect(agents).toBe(Math.round(0.5 * 320 * 320)); // the dish counts the square of the short side
    await engine.apply({ ...engine.settings, boundary: 'box' });
    expect(sim().agents).toBe(Math.round(0.5 * 512 * 320));
    // Painted under the dish's boundary, the food stays as it was.
    expect(differing(sim().env, before)).toBe(0);
    await engine.apply({ ...engine.settings, boundary: 'dish' });
    expect(sim().agents).toBe(agents);
    expect(differing(sim().env, before)).toBe(0);
  });

  it('move painted strokes with the grid, by the ratio of the short sides', async () => {
    const { engine, sim } = await engineWith(maze.settings(), []);
    const stroke: Stroke = { kind: 'wall', from: [100.25, 40.5], to: [300.75, 200.25], radius: 3 };
    engine.paint(stroke);
    engine.frame(0, 0);
    await engine.apply({ ...engine.settings, resolution: 1024 });
    const expected = new Uint8Array(1024 * 640 * 4);
    paintReference(expected, 1024, 640, { ...stroke, from: [200.5, 81], to: [601.5, 400.5], radius: 6 }, 'box');
    expect(differing(sim().env, expected)).toBe(0);
  });

  it('turn painted strokes and preset shapes with the screen, and back', async () => {
    const c = canvas();
    const { engine, sim } = await engineWith(maze.settings(), mazeEnv, c);
    engine.paint({ kind: 'food', from: [60, 250], to: [90, 260], radius: 5 });
    engine.frame(0, 0);
    const wide = sim().env.slice();
    [c.width, c.height] = [1000, 1600]; // a phone turned upright: the next grid is 320 × 512
    await engine.apply({ ...engine.settings, density: 0.2 });
    expect([sim().width, sim().height]).toEqual([320, 512]);
    const expected = new Uint8Array(320 * 512 * 4);
    for (const e of mazeEnv) {
      const s = strokeOn(fromShape(e, 'box'), 320, 512);
      if (s) paintReference(expected, 320, 512, s, 'box');
    }
    const food = strokeOn(
      fromStroke({ kind: 'food', from: [60, 250], to: [90, 260], radius: 5 }, [512, 320], 'box'),
      320,
      512,
    );
    if (food) paintReference(expected, 320, 512, food, 'box');
    expect(differing(sim().env, expected)).toBe(0);
    [c.width, c.height] = [1600, 1000];
    await engine.apply({ ...engine.settings, density: 0.12 });
    expect(differing(sim().env, wide)).toBe(0);
  });

  it('skip an edit outside the new grid and paint it again where it fits', async () => {
    const c = canvas(1000, 1000);
    const { engine, sim } = await engineWith(maze.settings(), [], c);
    expect([sim().width, sim().height]).toEqual([512, 512]);
    // A dab over the left edge of a square box. On a 2:1 grid its centre keeps its place along the long side while
    // its radius shrinks with the short side, so it no longer reaches into the grid.
    engine.paint({ kind: 'food', from: [-6, 256], to: [-6, 256], radius: 8 });
    engine.frame(0, 0);
    const square = sim().env.slice();
    expect(count(square, 1)).toBeGreaterThan(0);
    [c.width, c.height] = [2000, 1000];
    await engine.apply({ ...engine.settings, density: 0.2 });
    expect([sim().width, sim().height]).toEqual([512, 256]);
    expect(empty(sim().env)).toBe(true);
    [c.width, c.height] = [1000, 1000];
    await engine.apply({ ...engine.settings, density: 0.12 });
    expect(differing(sim().env, square)).toBe(0);
  });

  it('keep an edit near the edge of a box at that edge on a square screen, and back', async () => {
    const c = canvas();
    const { engine, sim } = await engineWith(maze.settings(), [], c);
    engine.paint({ kind: 'food', from: [6, 100], to: [6, 100], radius: 4 }); // near the left edge of 512 × 320
    engine.frame(0, 0);
    const wide = sim().env.slice();
    [c.width, c.height] = [1000, 1000];
    await engine.apply({ ...engine.settings, density: 0.2 });
    expect([sim().width, sim().height]).toEqual([512, 512]);
    // The box stretches with the grid: x keeps its 6 cells of 512, y its fraction of the height, the radius grows
    // with the short side from 320 to 512 cells.
    const expected = new Uint8Array(512 * 512 * 4);
    paintReference(expected, 512, 512, { kind: 'food', from: [6, 160], to: [6, 160], radius: 6.4 }, 'box');
    expect(count(expected, 1)).toBeGreaterThan(0);
    expect(differing(sim().env, expected)).toBe(0);
    [c.width, c.height] = [1600, 1000];
    await engine.apply({ ...engine.settings, density: 0.12 });
    expect(differing(sim().env, wide)).toBe(0);
  });

  it('keep a wall drawn edge to edge in a box at both edges on a wider screen, also after a dish preset', async () => {
    const c = canvas();
    const { engine, sim } = await engineWith(shrinking.settings(), shrinking.env, c);
    await engine.apply({ ...engine.settings, boundary: 'box' });
    engine.paint({ kind: 'wall', from: [-1, 100], to: [513, 100], radius: 3 });
    engine.frame(0, 0);
    [c.width, c.height] = [1280, 600];
    await engine.apply({ ...engine.settings, density: 0.4 });
    expect([sim().width, sim().height]).toEqual([512, 240]);
    // The wall still splits the box: a wall cell in the first and in the last column of its row, 100/320 down.
    const row = Math.floor((100 / 320) * 240);
    const wall = (x: number) => (sim().env[(row * 512 + x) * 4] ?? 0) >= 128;
    expect([wall(0), wall(511)]).toEqual([true, true]);
  });

  it('keep the bytes when the arena switches back and forth on the same grid', async () => {
    const c = canvas(1280, 720);
    const { engine, sim } = await engineWith(maze.settings(), mazeEnv, c);
    engine.paint({ kind: 'food', from: [300, 100], to: [330, 120], radius: 5 });
    engine.frame(0, 0);
    const before = sim().env.slice();
    await engine.apply({ ...engine.settings, boundary: 'dish' });
    await engine.apply({ ...engine.settings, boundary: 'box' });
    expect(differing(sim().env, before)).toBe(0);
  });

  it('record no stroke that paints no cell, so it cannot appear later on another grid or arena', async () => {
    const c = canvas();
    const { engine, sim } = await engineWith(maze.settings(), mazeEnv, c);
    await engine.apply({ ...engine.settings, boundary: 'dish' });
    // Left of the dish, which has a radius of 159 cells around (256, 160): nothing is painted.
    const before = sim().env.slice();
    engine.paint({ kind: 'food', from: [40, 160], to: [40, 160], radius: 6 });
    engine.frame(0, 0);
    expect(differing(sim().env, before)).toBe(0);
    await engine.apply({ ...engine.settings, boundary: 'box' });
    // A square box, where the dab would lie inside the dish's circle, under whose boundary it was painted.
    [c.width, c.height] = [1000, 1000];
    await engine.apply({ ...engine.settings, density: 0.1 });
    const fresh = await engineWith(maze.settings(), mazeEnv, canvas(1000, 1000));
    expect(differing(sim().env, fresh.sim().env)).toBe(0);
  });

  it('record no light stroke whose cells all round to byte 0, so it lights no other grid', async () => {
    const c = canvas();
    const { engine, sim } = await engineWith({ ...three.settings(), resolution: 512, boundary: 'box' }, [], c);
    expect([sim().width, sim().height]).toEqual([512, 320]);
    // Column 0 lies 9.9 to 10 cells from the centre, inside the radius, where the soft edge rounds to byte 0.
    engine.paint({ kind: 'light', from: [-9.4, 160.5], to: [-9.4, 160.5], radius: 10 });
    engine.frame(0, 0);
    expect(empty(sim().env)).toBe(true);
    // On a square screen the box's frame would have put 110 lit cells there (review of ADR 0019).
    [c.width, c.height] = [1000, 1000];
    await engine.apply({ ...engine.settings, density: 0.2 });
    expect(empty(sim().env)).toBe(true);
  });

  it('get back a thin stroke exactly after an arena switch on a coarse grid', async () => {
    const { engine, sim } = await engineWith(three.settings(), []);
    await engine.apply({ ...engine.settings, resolution: 1024 });
    engine.paint({ kind: 'food', from: [400, 300], to: [420, 300], radius: 1 });
    engine.frame(0, 0);
    const fine = sim().env.slice();
    await engine.apply({ ...engine.settings, resolution: 256 });
    // Painted with MIN_RADIUS on 256 × 160. The edit keeps its own grid and radius, so 1024 gets it back exactly.
    await engine.apply({ ...engine.settings, boundary: 'dish' });
    await engine.apply({ ...engine.settings, resolution: 1024, boundary: 'wrap' });
    expect(differing(sim().env, fine)).toBe(0);
  });

  // Moved or zoomed out, the view shows copies of a periodic grid around it, and the brush paints on them.
  it('keep a stroke painted on a copy of a periodic grid, also on other grids', async () => {
    const { engine, sim } = await engineWith(three.settings(), []);
    await engine.apply({ ...engine.settings, resolution: 512 });
    expect([sim().width, sim().height, engine.settings.boundary]).toEqual([512, 320, 'wrap']);
    // Left of the grid: the copy shows the grid's right edge there.
    const copy: Stroke = { kind: 'food', from: [-30.25, 100.5], to: [-20.75, 104.5], radius: 4 };
    engine.paint(copy);
    engine.frame(0, 0);
    const own = sim().env.slice();
    const expected = new Uint8Array(512 * 320 * 4);
    paintReference(expected, 512, 320, copy, 'wrap');
    expect(differing(own, expected)).toBe(0);
    await engine.apply({ ...engine.settings, resolution: 1024 });
    const fine = new Uint8Array(1024 * 640 * 4);
    const moved = { ...copy, from: [2 * 481.75, 201], to: [2 * 491.25, 209], radius: 8 } satisfies Stroke;
    paintReference(fine, 1024, 640, moved, 'wrap');
    expect(count(fine, 1)).toBeGreaterThan(3.5 * count(own, 1));
    expect(differing(sim().env, fine)).toBe(0);
    await engine.apply({ ...engine.settings, resolution: 512 });
    expect(differing(sim().env, own)).toBe(0);
  });

  // The startup check lowers the grid in the first seconds, maybe while the user drags a brush (App.svelte).
  it('follow a drag across a rebuild: no segment from cells of the old grid to cells of the new one', async () => {
    const { engine, backend, sim } = await engineWith(maze.settings(), []);
    expect([sim().width, sim().height]).toEqual([512, 320]);
    const drag = new BrushDrag();
    // Along canvas row 500, the middle row of the 1600 × 1000 canvas. The brush is 18.75 pixels, as App.svelte
    // brushCells() makes it: 6 cells on 512 × 320, 12 on 1024 × 640.
    const move = (x: number) => {
      drag.to(engine, [x, 500], 'food', 18.75 * engine.view.scale);
    };
    for (let x = 300; x <= 700; x += 10) move(x);
    const release = hold(backend);
    const rebuilt = engine.apply({ ...engine.settings, resolution: 1024 });
    for (let x = 710; x <= 800; x += 10) move(x); // still the old grid on screen
    release();
    await rebuilt;
    for (let x = 810; x <= 1300; x += 10) move(x); // the new grid
    drag.end();
    engine.frame(0, 0);
    const { width: w, height: h, env } = sim();
    expect([w, h]).toEqual([1024, 640]);
    // Row 500 is grid row 320 of 1024 × 640, and the drag 640 cells long there, with 12 cells on each side.
    let [on, off] = [0, 0];
    for (let c = 0; c < w * h; c++) {
      if (!env[c * 4 + 1]) continue;
      if (Math.abs(Math.floor(c / w) + 0.5 - h / 2) <= 13) on++;
      else off++;
    }
    expect(on).toBeGreaterThan(640 * 22);
    expect(off).toBe(0);
  });

  it('put a stroke drawn while the new grid is allocated where it was drawn', async () => {
    const { engine, backend, sim } = await engineWith(maze.settings(), []);
    const release = hold(backend);
    const rebuilt = engine.apply({ ...engine.settings, resolution: 1024 });
    // The view still shows the 512 × 320 grid: this is its centre.
    engine.paint({ kind: 'food', from: [256, 160], to: [256, 160], radius: 4 });
    release();
    await rebuilt;
    const expected = new Uint8Array(1024 * 640 * 4);
    paintReference(expected, 1024, 640, { kind: 'food', from: [512, 320], to: [512, 320], radius: 8 }, 'box');
    expect(differing(sim().env, expected)).toBe(0);
  });

  it('stay cleared when they are cleared during a rebuild', async () => {
    const { engine, backend, sim } = await engineWith(maze.settings());
    const release = hold(backend);
    const rebuilt = engine.apply({ ...engine.settings, resolution: 1024 });
    engine.clearEnvironment();
    release();
    await rebuilt;
    expect(empty(sim().env)).toBe(true);
    await engine.apply({ ...engine.settings, resolution: 512 });
    expect(empty(sim().env)).toBe(true);
  });

  it('are not painted after Clear when the stroke came in the same frame before it', async () => {
    const { engine, sim } = await engineWith(maze.settings(), []);
    engine.paint({ kind: 'wall', from: [100, 100], to: [300, 100], radius: 3 });
    engine.clearEnvironment();
    engine.frame(0, 0);
    expect(empty(sim().env)).toBe(true);
  });

  it('keep the boundary they were painted under', async () => {
    // The maze is a closed box: its walls end at the top and bottom edge instead of wrapping around.
    const { engine, sim } = await engineWith(maze.settings());
    const before = sim().env.slice();
    await engine.apply({ ...engine.settings, boundary: 'wrap' });
    await engine.apply({ ...engine.settings, resolution: 1024 });
    await engine.apply({ ...engine.settings, resolution: 512 });
    expect(differing(sim().env, before)).toBe(0);
  });

  it('are painted before the agents are placed when a preset loads', async () => {
    const paintedFirst = (calls: string[]) =>
      calls.lastIndexOf('paint') >= 0 && calls.lastIndexOf('paint') < calls.lastIndexOf('reset');
    // From the 1536 grid of the start scene: a new simulation.
    const { engine, sim } = await engineWith(three.settings(), []);
    await engine.load(maze.settings(), mazeEnv);
    expect(paintedFirst(sim().calls)).toBe(true);
    // Same grid and density: the simulation is reused.
    const reused = sim();
    await engine.load(maze.settings(), mazeEnv);
    expect(sim()).toBe(reused);
    expect(paintedFirst(sim().calls)).toBe(true);
  });

  // The scene card follows the list through onEdits (state.svelte.ts): a load replaces the list (mutant EN11).
  it('report a preset load to onEdits', async () => {
    const { engine } = await engineWith(maze.settings());
    let calls = 0;
    engine.onEdits = () => calls++;
    await engine.load(three.settings(), []);
    expect(calls).toBe(1);
    await engine.load(maze.settings(), mazeEnv);
    expect([calls, engine.matches(mazeEnv, 'box')]).toEqual([2, true]);
  });

  // A load starts the sweep's placement over: the list of the same length on the same grid is another list
  // (mutant EN7).
  it('are judged by the sweep as loaded, after a load of as many shapes', async () => {
    const { engine } = await engineWith({ ...three.settings(), resolution: 512, boundary: 'box' }, [
      { kind: 'food', at: [-0.5, 0], r: 0.02 },
    ]);
    await engine.load(engine.settings, [{ kind: 'food', at: [0.5, 0], r: 0.02 }]);
    // Over all of the second food (at 416, 160 on 512 × 320, radius 6.4).
    engine.paint({ kind: 'erase', from: [416, 160], to: [416, 160], radius: 10 });
    expect(edits(engine)).toEqual([]);
  });

  // Engine.matches: the scene's shapes in the scene's arena, and no stroke for a shape (mutants EN9, EN10).
  it('match a scene only with its own shapes in its own arena', async () => {
    const shape = { kind: 'food' as const, at: [0, 0] as [number, number], r: 0.75 };
    const { engine } = await engineWith({ ...three.settings(), resolution: 512, boundary: 'box' }, [shape]);
    expect([engine.matches([shape], 'box'), engine.matches([shape], 'dish')]).toEqual([true, false]);
    // A stroke with the shape's numbers, in cells: at the grid's corner with radius 0.75.
    engine.clearEnvironment();
    engine.paint({ kind: 'food', from: [0, 0], to: [0, 0], radius: 0.75 });
    expect(edits(engine)).toHaveLength(1);
    expect(engine.matches([shape], 'box')).toBe(false);
  });

  it('are replaced by a preset load, also one chosen during a rebuild', async () => {
    const { engine, backend, sim } = await engineWith(three.settings(), []);
    engine.paint({ kind: 'wall', from: [10, 10], to: [500, 10], radius: 4 });
    engine.frame(0, 0);
    const release = hold(backend);
    const rebuilt = engine.apply({ ...engine.settings, resolution: 1024 });
    const loaded = engine.load(maze.settings(), mazeEnv);
    release();
    await Promise.all([rebuilt, loaded]);
    const fresh = await engineWith(maze.settings());
    expect(differing(sim().env, fresh.sim().env)).toBe(0);
  });

  it('are kept by reset, seed, layout, boundary and collision changes, which reuse the simulation', async () => {
    const { engine, sim } = await engineWith(maze.settings());
    const first = sim();
    const before = first.env.slice();
    engine.reset();
    await engine.apply({ ...engine.settings, seed: engine.settings.seed + 1 });
    await engine.apply({ ...engine.settings, layout: 'center' });
    await engine.apply({ ...engine.settings, boundary: 'wrap' });
    await engine.apply({ ...engine.settings, collisions: false });
    expect(sim()).toBe(first);
    expect(differing(sim().env, before)).toBe(0);
  });

  it('keep every stroke drawn on several grids, each exact on its own grid', async () => {
    const { engine, sim } = await engineWith(maze.settings(), []);
    engine.paint({ kind: 'food', from: [100.3, 100.7], to: [130.1, 90.2], radius: 2.5 });
    engine.frame(0, 0);
    await engine.apply({ ...engine.settings, resolution: 256 });
    engine.paint({ kind: 'wall', from: [20.6, 30.1], to: [200.4, 30.9], radius: 1.1 });
    engine.frame(0, 0);
    const coarse = sim().env.slice();
    await engine.apply({ ...engine.settings, resolution: 1024 });
    await engine.apply({ ...engine.settings, resolution: 256 });
    expect(differing(sim().env, coarse)).toBe(0);
  });

  // The renderer draws food, light and walls only while Sim.hasEnvironment is true (ADR 0009, item 9): every new
  // simulation that replays any of them must say so, and Clear ends it.
  it('mark every new simulation that replays food, light or walls as painted, and none after Clear', async () => {
    const { engine, sim } = await engineWith(maze.settings());
    expect(sim().hasEnvironment).toBe(true);
    const first = sim();
    await engine.apply({ ...engine.settings, resolution: 1024 });
    expect(sim()).not.toBe(first);
    expect(sim().hasEnvironment).toBe(true);
    await engine.apply({ ...engine.settings, boundary: 'dish' });
    expect(sim().hasEnvironment).toBe(true);
    engine.clearEnvironment();
    expect(sim().hasEnvironment).toBe(false);
    await engine.apply({ ...engine.settings, resolution: 512 });
    expect(sim().hasEnvironment).toBe(false);
    // An eraser alone leaves nothing to draw, also when a new simulation replays it.
    engine.paint({ kind: 'erase', from: [250, 160], to: [270, 160], radius: 5 });
    engine.frame(0, 0);
    expect(sim().hasEnvironment).toBe(false);
    await engine.apply({ ...engine.settings, resolution: 256 });
    expect(sim().hasEnvironment).toBe(false);
    engine.paint({ kind: 'light', from: [120, 80], to: [120, 80], radius: 4 });
    engine.frame(0, 0);
    expect(sim().hasEnvironment).toBe(true);
    await engine.apply({ ...engine.settings, resolution: 512 });
    expect(sim().hasEnvironment).toBe(true);
  });

  it('do not throw when a stroke comes before the first simulation, which has nothing to paint on', async () => {
    const backend = new CpuBackend();
    // No grid is on screen yet: the engine as Engine.create makes it, before the first allocation.
    const engine = new (Engine as unknown as new (b: Backend, c: HTMLCanvasElement, s: Settings) => Engine)(
      backend,
      canvas(),
      defaultSettings(),
    );
    expect(() => {
      engine.paint({ kind: 'wall', from: [10, 10], to: [20, 20], radius: 2 });
    }).not.toThrow();
    await engine.rebuild();
    expect(empty(instance(engine.sim, CpuSim).env)).toBe(true);
  });
});

// Every edit maps through the canonical frame of the arena it was painted in, whatever arena the simulation runs in
// (ADR 0019). The screens here are not 16:10: there every frame is the same, and a test could not tell them apart.
describe('food, light and walls after an arena switch', () => {
  it("keep a dish scene's foods where the dish puts them, as if the arena had never switched", async () => {
    const c = canvas(1000, 1000);
    const { engine, sim } = await engineWith(shrinking.settings(), shrinkingEnv, c);
    expect([sim().width, sim().height, engine.settings.boundary]).toEqual([512, 512, 'dish']);
    await engine.apply({ ...engine.settings, boundary: 'box' });
    for (const [w, h, density] of [
      [1280, 720, 0.4],
      [1600, 1000, 0.45],
    ] as const) {
      [c.width, c.height] = [w, h];
      await engine.apply({ ...engine.settings, density });
      const fresh = await engineWith(shrinking.settings(), shrinkingEnv, canvas(w, h));
      expect(differing(sim().env, fresh.sim().env), `${w} × ${h}`).toBe(0);
      // Each of the 19 foods at the place of the dish's frame, with all its cells.
      const short = Math.min(sim().width, sim().height);
      shrinkingEnv.forEach((e, i) => {
        const at = fromFrame(e.at, [sim().width, sim().height], 'dish');
        const cells = foodNear(sim(), at, 2 + e.r * short);
        expect(cells, `food ${i} on ${w} × ${h}`).toBe(foodNear(fresh.sim(), at, 2 + e.r * short));
        expect(cells, `food ${i} on ${w} × ${h}`).toBe(disc(at, e.r * short, sim().width, sim().height));
      });
    }
  });

  it('give the Maze back byte for byte after the dish, a square screen, the box and 16:10 again', async () => {
    const c = canvas();
    const { engine, sim } = await engineWith(maze.settings(), mazeEnv, c);
    const wide = sim().env.slice();
    await engine.apply({ ...engine.settings, boundary: 'dish' });
    [c.width, c.height] = [1000, 1000];
    await engine.apply({ ...engine.settings, density: 0.1 });
    expect([sim().width, sim().height]).toEqual([512, 512]);
    await engine.apply({ ...engine.settings, boundary: 'box' });
    // The Maze of a square screen: its long walls at a quarter and three quarters of the width, both foods.
    const square = await engineWith(maze.settings(), mazeEnv, canvas(1000, 1000));
    expect(differing(sim().env, square.sim().env)).toBe(0);
    [c.width, c.height] = [1600, 1000];
    await engine.apply({ ...engine.settings, density: 0.12 });
    expect(differing(sim().env, wide)).toBe(0);
  });

  it('keep a periodic stroke at its place on the grid in a dish on a squarer screen', async () => {
    const c = canvas();
    const { engine, sim } = await engineWith({ ...three.settings(), resolution: 512 }, [], c);
    expect([sim().width, sim().height, engine.settings.boundary]).toEqual([512, 320, 'wrap']);
    engine.paint({ kind: 'food', from: [20, 160], to: [20, 160], radius: 6 });
    engine.frame(0, 0);
    await engine.apply({ ...engine.settings, boundary: 'dish' });
    [c.width, c.height] = [1000, 1000];
    await engine.apply({ ...engine.settings, density: 0.1 });
    expect([sim().width, sim().height]).toEqual([512, 512]);
    // The periodic grid's frame keeps 20 of 512 cells of the width: the dab stays at the left edge, where it was
    // painted, instead of on the other side of the dish.
    const all = count(sim().env, 1);
    expect(all).toBeGreaterThan(100);
    expect(foodNear(sim(), [20, 256], 11)).toBe(all);
  });

  // The known limit of ADR 0019: strokes on top of each other that were painted in different arenas map through
  // different frames on another screen shape. Nothing changes for good: on the shape of the switch they meet again.
  it('keep two dabs painted in different arenas in their own frames, apart on a square screen and together on 16:9', async () => {
    const c = canvas(1280, 720);
    const { engine, sim } = await engineWith({ ...three.settings(), resolution: 512 }, [], c);
    expect([sim().width, sim().height, engine.settings.boundary]).toEqual([512, 288, 'wrap']);
    engine.paint({ kind: 'food', from: [150, 90], to: [150, 90], radius: 3.6 });
    engine.frame(0, 0);
    await engine.apply({ ...engine.settings, boundary: 'dish' });
    // The same dab once more, painted in the dish where the first one is on screen.
    engine.paint({ kind: 'food', from: [150, 90], to: [150, 90], radius: 3.6 });
    engine.frame(0, 0);
    const together = sim().env.slice();
    [c.width, c.height] = [1000, 1000];
    await engine.apply({ ...engine.settings, density: 0.1 });
    expect([sim().width, sim().height]).toEqual([512, 512]);
    // The periodic grid stretches: (150, 160). The dish scales both axes by the short sides: (256 − 106 · 512/288, 160).
    expect(foodNear(sim(), [150, 160], 7)).toBeGreaterThan(100);
    expect(foodNear(sim(), [256 - (106 * 512) / 288, 160], 7)).toBeGreaterThan(100);
    [c.width, c.height] = [1280, 720];
    await engine.apply({ ...engine.settings, density: 0.2 });
    expect(differing(sim().env, together)).toBe(0);
  });

  // App.svelte's startScene() loads a scene under the panel's boundary: the shapes keep the scene's own arena.
  it("load a scene's shapes in the scene's own arena under another boundary, as a load and a switch would", async () => {
    const steiner = onScreen(beforeMove('steiner'), 256);
    if (!steiner?.env) throw new Error('no Steiner tree');
    for (const [p, other] of [
      [steiner, 'box'],
      [maze, 'dish'],
    ] as const)
      for (const [w, h] of [
        [1280, 720],
        [1000, 1000],
      ] as const) {
        const env = p.env ?? [];
        const switched = await engineWith(p.settings(), env, canvas(w, h));
        await switched.engine.apply({ ...switched.engine.settings, boundary: other });
        const settings = { ...p.settings(), boundary: other };
        const started = await Engine.create(canvas(w, h), settings, undefined, new CpuBackend());
        await started.load(settings, env, p.settings().boundary);
        expect(started.settings.boundary).toBe(other);
        expect(differing(instance(started.sim, CpuSim).env, switched.sim().env), `${p.id} on ${w} × ${h}`).toBe(0);
        // Steiner's foods of 0.0135 short sides (ADR 0027) have about 11 cells each on 256 × 144.
        expect(count(switched.sim().env, 1), `${p.id} on ${w} × ${h}`).toBeGreaterThan(30);
      }
  });

  it("place a preset's shapes as on screen when the boundary changes after the load", async () => {
    const steiner = onScreen(beforeMove('steiner'), 256);
    if (!steiner?.env) throw new Error('no Steiner tree');
    const own = await engineWith(steiner.settings(), steiner.env, canvas(1000, 1000));
    expect([own.sim().width, own.sim().height]).toEqual([256, 256]);
    const { engine, sim } = await engineWith(steiner.settings(), steiner.env, canvas(1000, 1000));
    await engine.apply({ ...steiner.settings(), boundary: 'box' });
    // The four foods lie inside the dish, so painting them in a box gives the same bytes: a square.
    expect(differing(sim().env, own.sim().env)).toBe(0);
  });
});

// A long sweep pauses after a few hundred rows of work and goes on in the next frames: a deletion changes no byte on
// screen (Engine.sweepFor()).
// ADR 0029, decision 17: a food site is a food stroke of the list, a dab or every segment of one drag, with the cells
// that it paints. The engine tells the simulation the sites after every change of the list of edits that it holds.
describe('the food sites of the flow in the tubes', () => {
  const frame = (x: number, y: number, w: number, h: number) => fromFrame([x, y], [w, h], 'box');
  /**
   * The cell nearest a point of the grid, x and y: on the edge between two cells the lower one, which has the lower
   * index (sites.ts).
   */
  const cellAt = ([x, y]: [number, number]) => [Math.ceil(x) - 1, Math.ceil(y) - 1];
  const firstCells = (sim: CpuSim) => sim.sites.list.map((s) => [s.x, s.y]);
  /** Every food cell of the simulation belongs to one site, and every cell of a site holds food. */
  const coversFood = (sim: CpuSim) => {
    const cells = [...sim.sites.cells].filter((c) => c !== NO_CELL).sort((a, b) => a - b);
    const food: number[] = [];
    for (let c = 0; c < sim.width * sim.height; c++) if (sim.env[c * 4 + 1]) food.push(c);
    expect(cells).toEqual(food);
  };

  it('are the food strokes of the list on the grid, in its order, each with the cells that it paints', async () => {
    const { engine, sim } = await engineWith(maze.settings());
    // The Maze's foods lie at (−0.64, −0.4) and (0.64, 0.4) of the frame of a box: two dabs.
    const two = [cellAt(frame(-0.64, -0.4, 512, 320)), cellAt(frame(0.64, 0.4, 512, 320))];
    expect(firstCells(sim())).toEqual(two);
    coversFood(sim());
    // A food stroke gives one site, with its first cell at its start; a wall gives none.
    engine.paint({ kind: 'food', from: [100.5, 200.5], to: [120, 200], radius: 3 });
    engine.paint({ kind: 'wall', from: [10, 10], to: [20, 10], radius: 2 });
    engine.frame(0, 0);
    expect(firstCells(sim())).toEqual([...two, [100, 200]]);
    coversFood(sim());
    // Before the frame paints a stroke, the simulation does not hold it: no site yet.
    engine.paint({ kind: 'food', from: [300.5, 40.5], to: [300.5, 40.5], radius: 3 });
    expect(sim().sites.list.length).toBe(3);
    engine.frame(0, 0);
    expect(firstCells(sim())).toEqual([...two, [100, 200], [300, 40]]);
    expect(sim().sites.list.map((s) => s.stroke)).toEqual([0, 1, 2, 3]);
  });

  it('make one site of a drag of the brush, however many segments it records', async () => {
    const { engine, sim } = await engineWith(maze.settings(), []);
    const drag = new BrushDrag();
    // Along canvas row 500 and down again, with a brush of 6 cells on 512 × 320 (App.svelte brushCells()).
    for (let x = 300; x <= 900; x += 10) drag.to(engine, [x, 500 + (x % 200)], 'food', 6);
    drag.end();
    engine.frame(0, 0);
    expect(edits(engine).length).toBeGreaterThan(30);
    expect(sim().sites.list.length).toBe(1);
    coversFood(sim());
    // Its first cell is at the start of the drag.
    expect(firstCells(sim())).toEqual([cellAt(engine.toGrid(300, 600))]);
    // A second drag is a second site; a dab beside it a third.
    for (let x = 300; x <= 600; x += 10) drag.to(engine, [x, 200], 'food', 6);
    drag.end();
    drag.to(engine, [1200, 800], 'food', 6);
    drag.end();
    engine.frame(0, 0);
    expect(sim().sites.list.length).toBe(3);
    coversFood(sim());
  });

  it('give a shared link the sites of its list', async () => {
    const { engine, sim } = await engineWith(maze.settings(), []);
    const drag = new BrushDrag();
    for (let x = 300; x <= 900; x += 10) drag.to(engine, [x, 500], 'food', 6);
    drag.end();
    engine.frame(0, 0);
    const { hash } = await encodeLink(engine.settings, drawingOf(engine.envList(), '', [], 'box', [0]));
    const opened = await engineWith(maze.settings(), []);
    const decoded = await decodeLink(hash);
    if (!decoded) throw new Error('no link');
    await opened.engine.load(decoded.settings, [], 'box', decoded.drawing?.strokes ?? []);
    expect(opened.sim().sites).toEqual(sim().sites);
    expect(opened.sim().sites.list.length).toBe(1);
  });

  it('lose a food that an erase removes from the list, and follow the foods to a new grid', async () => {
    const { engine, sim } = await engineWith(maze.settings());
    engine.paint({ kind: 'food', from: [100, 200], to: [100, 200], radius: 3 });
    engine.frame(0, 0);
    expect(sim().sites.list.length).toBe(3);
    engine.paint({ kind: 'erase', from: [100, 200], to: [100, 200], radius: 8 });
    engine.frame(0, 0);
    expect(firstCells(sim())).toEqual([cellAt(frame(-0.64, -0.4, 512, 320)), cellAt(frame(0.64, 0.4, 512, 320))]);
    await engine.apply({ ...engine.settings, resolution: 768 });
    expect([sim().width, sim().height]).toEqual([768, 480]);
    expect(firstCells(sim())).toEqual([cellAt(frame(-0.64, -0.4, 768, 480)), cellAt(frame(0.64, 0.4, 768, 480))]);
    coversFood(sim());
  });

  it('are none after Clear, and those of the scene after a load', async () => {
    const { engine, sim } = await engineWith(maze.settings());
    engine.clearEnvironment();
    expect(sim().sites.list).toEqual([]);
    // Tokyo's seven food sources and the 35 other cities, on the scene's lattice; the first is Tokyo station. The
    // seven dabs of Tokyo touch, and stay seven sites. So on the lattice of before the move (ADR 0147), and of now.
    for (const [tokyo, side] of [
      [beforeMove('tokyo'), 512],
      [presetById('tokyo'), 1024],
    ] as const) {
      if (!tokyo?.env) throw new Error('no Tokyo');
      await engine.load(tokyo.settings(), tokyo.env);
      expect([sim().width, sim().height]).toEqual([side, side]);
      expect(sim().sites.list.length).toBe(42);
      const station = tokyo.env[0];
      expect(firstCells(sim())[0]).toEqual(cellAt(fromFrame(station?.at ?? [0, 0], [side, side], 'dish')));
      coversFood(sim());
      engine.clearEnvironment();
      expect(sim().sites.list).toEqual([]);
    }
  });

  it('of the Tokyo scene with light are those of the scene without it: light makes no site (ADR 0042)', async () => {
    const { engine, sim } = await engineWith(maze.settings());
    // On one lattice: Tokyo rail network moved to a finer one with Slime mold, and the scene with light did not (ADR 0147).
    const [dark, lit] = [beforeMove('tokyo'), presetById('tokyo-light')];
    if (!dark.env || !lit?.env) throw new Error('no Tokyo scene');
    await engine.load(dark.settings(), dark.env);
    const sites = structuredClone(sim().sites);
    await engine.load(lit.settings(), lit.env);
    expect(sim().sites.list.length).toBe(42);
    expect(sim().sites).toEqual(sites);
  });
});

// The start layout Food puts each strain on a food stroke of its own (ADR 0032), a dab or a whole drag, as a site of
// the flow is one (ADR 0029, decision 17).
describe('the colonies of the start layout Food', () => {
  it('start each strain on a food stroke of its own, at its start, also after a drag', async () => {
    const strains = [defaultStrain(0), defaultStrain(1)];
    const settings = { ...maze.settings(), layout: 'food' as const, strains };
    const drag = [100, 110, 120, 130].map((x, i): EnvEdit => {
      const s = { kind: 'food' as const, from: [i === 0 ? x : x - 10, 200], to: [x, 200], radius: 4 };
      return fromStroke(s as Stroke, [512, 320], 'box');
    });
    const dab = fromStroke({ kind: 'food', from: [300, 100], to: [300, 100], radius: 4 }, [512, 320], 'box');
    const engine = await Engine.create(canvas(), settings, undefined, new CpuBackend());
    await engine.load(settings, [], 'box', [...drag, dab]);
    const tools = instance(engine.sim, CpuSim).tools;
    // Strain A at the start of the drag, strain B on the dab: not on the second segment of the drag.
    expect(tools.map((t) => [t.strain, t.x, t.y])).toEqual([
      [0, 100, 200],
      [1, 300, 100],
    ]);
  });
});

// ADR 0066: a start spot of a scene takes the place of the food of a strain, as Reid et al. 2012 set a plasmodium on
// agar without food. It is an edit of the list that paints nothing: the sweep keeps it, Clear removes it, and a link
// of the scene holds it by the bit of its shape.
// ADR 0068 (ADR 0067, decision 4): while the rules of stage 4 run, every strain gets its start territory, the disc of
// the start layout Food and a rim of 3 cells, before the step that places its colony.
describe('the start territory of the rules of stage 4', () => {
  const yMaze = beforeMove('y-maze');
  if (!yMaze.env) throw new Error('no Y-maze');
  const yEnv = yMaze.env;
  const [first] = yMaze.settings().strains;
  if (!first) throw new Error('no strain');
  // The scene ran the rules (ADR 0088) until it moved to Slime mold (ADR 0147), which has none of them. The cases here
  // turn them on and off themselves.
  const two = { ...yMaze.settings(), territory: false, strains: [first, strainLike(first, 1)] };
  const radius = Math.sqrt((2 * FOOD_START) / Math.PI) + TERRITORY.rim;
  /** The discs of the start territory, and the start of every colony with the step of its tool. */
  const startsOf = (sim: CpuSim) => ({
    discs: sim.territories,
    colonies: sim.tools.map((t, step) => ({ strain: t.strain, x: t.x, y: t.y, radius, step })),
  });

  it('is the disc of the start of each strain with a rim of 3 cells, before the step of its colony', async () => {
    const { sim } = await engineWith({ ...two, territory: true }, yEnv);
    const { discs, colonies } = startsOf(sim());
    expect(colonies).toHaveLength(2);
    expect(discs).toEqual(colonies);
  });

  it('is not written while the rules do not run', async () => {
    for (const patch of [{ territory: false }, { territory: true, flow: false }, { territory: true, growth: false }]) {
      const { sim } = await engineWith({ ...two, ...patch }, yEnv);
      expect(sim().tools, JSON.stringify(patch)).toHaveLength(2);
      expect(sim().territories, JSON.stringify(patch)).toEqual([]);
    }
  });

  it('restarts the run when the rules start or stop, also by the flow', async () => {
    const { engine, sim } = await engineWith(two, yEnv);
    const restarts = engine.restarts;
    await engine.apply({ ...engine.settings, territory: true });
    expect(engine.restarts).toBe(restarts + 1);
    expect(sim().territories).toHaveLength(2);
    // The setting stays on, but without the flow the rules stop: a new run without a start territory.
    await engine.apply({ ...engine.settings, flow: false });
    expect(engine.restarts).toBe(restarts + 2);
    expect(sim().territories).toHaveLength(2);
    // With the flow again they start again, with their start territory.
    await engine.apply({ ...engine.settings, flow: true });
    expect(engine.restarts).toBe(restarts + 3);
    expect(sim().territories).toHaveLength(4);
    // A change that the rules do not need restarts nothing.
    await engine.apply({ ...engine.settings, flowStrength: 4 });
    expect(engine.restarts).toBe(restarts + 3);
  });
});

// The Y-maze of before it moved to Slime mold (ADR 0147), and of now: the same shapes on a lattice 7 times as fine.
describe.each([
  ['of Extended', beforeMove('y-maze'), 'extended', [129, 90]],
  ['of Slime mold', presetById('y-maze'), 'joined', [903, 630]],
] as const)('the start spots of a scene %s', (_, yMaze, model, [width, height]) => {
  if (!yMaze?.env) throw new Error('no Y-maze');
  const yEnv = yMaze.env;
  const [first] = yMaze.settings().strains;
  if (!first) throw new Error('no strain');
  /** Where strokeOn() puts shape `i` of the Y-maze on its lattice. */
  const cellOf = (i: number) => {
    const shape = yEnv[i];
    return shape && strokeOn(fromShape(shape, 'box'), width, height)?.from;
  };
  const toolsOf = (engine: Engine) => instance(engine.sim, CpuSim).tools.map((t) => [t.strain, t.x, t.y]);

  it('start strain A on the start spot, and a strain without one on its own food', async () => {
    expect(yEnv.map((e) => e.kind).filter((k) => k !== 'wall' && k !== 'slime')).toEqual(['start', 'food', 'food']);
    const settings = { ...yMaze.settings(), strains: [first, strainLike(first, 1)] };
    const engine = await Engine.create(canvas(), settings, undefined, new CpuBackend());
    await engine.load(settings, yEnv);
    expect([engine.sim.width, engine.sim.height]).toEqual([width, height]);
    expect(ruleSet(engine.settings)).toBe(model);
    // Strain A on the middle of the base (yMaze().start), strain B on the second food stroke: the food of the right
    // arm, as the start layout Food gives it.
    const [start, right] = [cellOf(0), cellOf(2)];
    expect(start?.[0]).toBeCloseTo((64.5 / 129) * width, 9);
    expect(start?.[1]).toBeCloseTo((74.5 / 90) * height, 9);
    expect(toolsOf(engine)).toEqual([
      [0, start?.[0], start?.[1]],
      [1, right?.[0], right?.[1]],
    ]);
    // Without the start layout Food, no colony: the inoculate tool runs in no step.
    const before = toolsOf(engine).length;
    await engine.apply({ ...engine.settings, layout: 'mixed' });
    expect(toolsOf(engine)).toHaveLength(before);
  });

  it('paint nothing: the environment, the slime field and the paint calls are those of the list without it', async () => {
    const settings = yMaze.settings();
    const [withStart, without] = [
      await engineWith(settings, yEnv),
      await engineWith(
        settings,
        yEnv.filter((e) => e.kind !== 'start'),
      ),
    ];
    expect(differing(withStart.sim().env, without.sim().env)).toBe(0);
    const [a, b] = [await withStart.sim().readSlime(), await without.sim().readSlime()];
    expect(a.filter((v) => v !== 0).length).toBeGreaterThan(1000); // the slime of the left arm
    expect(Buffer.compare(Buffer.from(a.buffer), Buffer.from(b.buffer))).toBe(0);
    expect(withStart.sim().calls).toEqual(without.sim().calls);
    expect(withStart.sim().revision).toBe(without.sim().revision);
    // The list holds it, so the drawing of the scene matches the scene.
    expect(edits(withStart.engine)).toHaveLength(yEnv.length);
    expect(withStart.engine.matches(yEnv, 'box')).toBe(true);
  });

  it('stay under an erase, go with Clear, and come back with a link of the scene', async () => {
    const settings = yMaze.settings();
    const { engine } = await engineWith(settings, yEnv);
    const start = cellOf(0) ?? [0, 0];
    // An erase over the base clears no edit that paints: the sweep deletes the erase and keeps the start spot.
    engine.paint({ kind: 'erase', from: start, to: start, radius: 9 });
    engine.frame(0, 0);
    expect(edits(engine)).toHaveLength(yEnv.length);
    expect(edits(engine)[0]?.kind).toBe('start');
    engine.reset();
    expect(toolsOf(engine).at(-1)).toEqual([0, start[0], start[1]]);
    // The link of the scene names every shape, the start spot too, and the colony of the receiver starts there.
    const { hash, dropped } = await encodeLink(
      engine.settings,
      drawingOf(engine.envList(), 'y-maze', yEnv, 'box', [0]),
    );
    expect(dropped).toBe(false);
    const link = await decodeLink(hash);
    const d = link?.drawing;
    if (!link || !d) throw new Error('no drawing in the link');
    expect(d.shapes.every(Boolean)).toBe(true);
    const receiver = await Engine.create(canvas(), link.settings, undefined, new CpuBackend());
    await receiver.load(
      link.settings,
      yEnv.filter((_, i) => d.shapes[i]),
      'box',
      d.strokes,
    );
    expect(toolsOf(receiver)).toEqual([[0, start[0], start[1]]]);
    // Clear removes the start spot with the rest: a reset then starts no colony.
    const placed = toolsOf(engine).length;
    engine.clearEnvironment();
    engine.reset();
    expect(edits(engine)).toEqual([]);
    expect(toolsOf(engine)).toHaveLength(placed);
  });
});

describe('the food sites while the flow is off, and after a load without shapes', () => {
  it('are not kept while the flow is off, and are those of the list when it turns on', async () => {
    const { engine, sim } = await engineWith({ ...maze.settings(), flow: false });
    // Only the flow reads the sites: a paint does not map the list of edits again (review of 2026-11-13).
    expect(sim().sites.list).toEqual([]);
    engine.paint({ kind: 'food', from: [100.5, 200.5], to: [120, 200], radius: 3 });
    engine.frame(0, 0);
    expect(sim().sites.list).toEqual([]);
    await engine.apply({ ...engine.settings, flow: true });
    expect(sim().sites.list.length).toBe(3);
    expect([sim().sites.list[2]?.x, sim().sites.list[2]?.y]).toEqual([100, 200]);
    // Off again: the list stays, and nobody reads it. On again: the list of that moment.
    await engine.apply({ ...engine.settings, flow: false });
    engine.paint({ kind: 'food', from: [300, 40], to: [300, 40], radius: 3 });
    engine.frame(0, 0);
    expect(sim().sites.list.length).toBe(3);
    await engine.apply({ ...engine.settings, flow: true });
    expect(sim().sites.list.length).toBe(4);
  });

  it('are none after a load without shapes on the same grid', async () => {
    const { engine, sim } = await engineWith(maze.settings());
    const first = sim();
    expect(first.sites.list.length).toBe(2);
    // The same settings without the scene's shapes: the engine keeps the simulation, which held the two foods.
    await engine.load(maze.settings(), []);
    expect(sim()).toBe(first);
    expect(sim().sites.list).toEqual([]);
  });
});

describe('a long sweep', () => {
  /**
   * 3,000 food dabs on 512 × 320, each painted, and an erase over most of them; while its sweep waits, an erase over a
   * few others, apart from the first, and a food beside them.
   */
  const waiting = async () => {
    const { engine, sim } = await engineWith({ ...three.settings(), resolution: 512, boundary: 'box' }, []);
    let seed = 5;
    const rand = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 2 ** 32;
    };
    for (let k = 0; k < 3000; k++) {
      const p: [number, number] = [8 + rand() * 300, 8 + rand() * 304];
      engine.paint({ kind: 'food', from: p, to: p, radius: 2 + rand() * 4 });
    }
    engine.frame(0, 0);
    const before = edits(engine).slice();
    engine.paint({ kind: 'erase', from: [150, 160], to: [150, 160], radius: 120 });
    engine.paint({ kind: 'erase', from: [300, 300], to: [300, 300], radius: 8 });
    engine.paint({ kind: 'food', from: [450, 160], to: [450, 160], radius: 5 });
    // What a sweep at once after each erase deletes.
    const [first, second, food] = edits(engine).slice(-3);
    let all = [...before];
    for (const erase of [first, second]) {
      if (!erase) throw new Error('no erase');
      all = [...all, erase];
      compact(all, sweep(new Placement(512, 320, all)));
    }
    if (!food) throw new Error('no food');
    return { engine, sim, all: [...all, food] };
  };

  it('deletes over frames what a sweep at once deletes, with the simulation holding its list', async () => {
    const { engine, sim, all } = await waiting();
    expect(engine.swept).toBe(false);
    // The scene card hears of every change, the last one too.
    const heard: number[] = [];
    engine.onEdits = () => heard.push(edits(engine).length);
    while (!engine.swept) engine.frame(0, 0);
    expect(edits(engine)).toEqual(all);
    expect(heard.at(-1)).toBe(all.length);
    engine.frame(0, 0);
    const expected = new Uint8Array(512 * 320 * 4);
    for (const e of edits(engine)) {
      const s = strokeOn(e, 512, 320);
      if (s) paintReference(expected, 512, 320, s, e.boundary);
    }
    expect(differing(sim().env, expected)).toBe(0);
  });

  it('is dropped by a Clear and by a preset load', async () => {
    const first = await waiting();
    first.engine.clearEnvironment();
    expect([first.engine.swept, edits(first.engine)]).toEqual([true, []]);
    const second = await waiting();
    await second.engine.load(maze.settings(), mazeEnv);
    expect(second.engine.swept).toBe(true);
    expect(second.engine.matches(mazeEnv, 'box')).toBe(true);
  });

  it('finishes on the grid on screen before a new grid comes', async () => {
    const { engine, sim, all } = await waiting();
    await engine.apply({ ...engine.settings, resolution: 256 });
    expect([sim().width, engine.swept]).toEqual([256, true]);
    expect(edits(engine)).toEqual(all);
  });
});

// A stroke that later strokes cleared completely on the grid on screen leaves the list (sweep.ts, ADR 0019), and so
// does an erase that clears nothing there any more.
describe('the sweep', () => {
  // Food 6 of revision 0 of Shrinking's shapes (shrinking8) at (−0.368, −0.05) of the dish's frame, radius 0.012
  // short sides: on 512 × 320 at (138.24, 144) with a radius of 3.84 cells.
  const food6: [number, number] = [256 - 0.368 * 320, 160 - 0.05 * 320];
  const others = shrinking8.filter((_, i) => i !== 6);

  it('deletes a food erased completely in a box, with its erases, so it stays gone on a square screen', async () => {
    for (const drag of [false, true]) {
      const c = canvas();
      const { engine, sim } = await engineWith(shrinking.settings(), shrinking8, c);
      await engine.apply({ ...engine.settings, boundary: 'box' });
      expect(foodNear(sim(), food6, 5)).toBeGreaterThan(40);
      if (drag) {
        // Two rows of segments over it, each with a brush smaller than the food.
        for (const y of [food6[1] - 2, food6[1] + 2])
          for (let x = food6[0] - 6; x < food6[0] + 6; x += 2)
            engine.paint({ kind: 'erase', from: [x, y], to: [x + 2, y], radius: 3 });
      } else engine.paint({ kind: 'erase', from: food6, to: food6, radius: 8 });
      expect(edits(engine), drag ? 'drag' : 'dab').toEqual(others.map((e) => fromShape(e, 'dish')));
      engine.frame(0, 0);
      expect(foodNear(sim(), food6, 12)).toBe(0);
      // Strokes after the sweep reach the simulation.
      engine.paint({ kind: 'food', from: [400, 60], to: [400, 60], radius: 3 });
      engine.frame(0, 0);
      expect(foodNear(sim(), [400, 60], 4)).toBeGreaterThan(20);
      // On a square screen the dish's frame would put the food at (67.6, 230.4) and the box's frame the erases at
      // x = 138: without the sweep the food came back there.
      [c.width, c.height] = [1000, 1000];
      await engine.apply({ ...engine.settings, density: 0.2 });
      expect(foodNear(sim(), fromFrame([-0.368, -0.05], [512, 512], 'dish'), 12)).toBe(0);
      const fresh = await engineWith(shrinking.settings(), others, canvas(1000, 1000));
      fresh.engine.paint({ kind: 'food', from: [400, 96], to: [400, 96], radius: 4.8 });
      fresh.engine.frame(0, 0);
      expect(differing(sim().env, fresh.sim().env), drag ? 'drag' : 'dab').toBe(0);
    }
  });

  // The known limit of ADR 0019: strokes painted in different arenas shift against each other on another screen.
  it('keeps a food erased in part and its erase, each in its own frame on a square screen', async () => {
    const c = canvas();
    const { engine, sim } = await engineWith(shrinking.settings(), shrinking8, c);
    await engine.apply({ ...engine.settings, boundary: 'box' });
    const before = foodNear(sim(), food6, 5);
    engine.paint({ kind: 'erase', from: [food6[0] - 3, food6[1]], to: [food6[0] - 3, food6[1]], radius: 2 });
    engine.frame(0, 0);
    const wide = sim().env.slice();
    expect(foodNear(sim(), food6, 5)).toBeLessThan(before);
    expect(foodNear(sim(), food6, 5)).toBeGreaterThan(0);
    expect(edits(engine)).toHaveLength(9);
    [c.width, c.height] = [1000, 1000];
    await engine.apply({ ...engine.settings, density: 0.2 });
    // The food in the dish's frame, whole; the erase in the box's frame, beside it.
    const fresh = await engineWith(shrinking.settings(), shrinking8, canvas(1000, 1000));
    expect(differing(sim().env, fresh.sim().env)).toBe(0);
    [c.width, c.height] = [1600, 1000];
    await engine.apply({ ...engine.settings, density: 0.45 });
    expect(differing(sim().env, wide)).toBe(0);
  });

  it('deletes food and light that a wall covers completely, but no wall under a wall and no food under food', async () => {
    const { engine } = await engineWith({ ...three.settings(), resolution: 512, boundary: 'box' }, []);
    const dab = (kind: Stroke['kind'], at: [number, number], radius: number) => {
      engine.paint({ kind, from: at, to: at, radius });
    };
    dab('food', [100, 100], 3);
    dab('wall', [100, 100], 6); // covers the food
    dab('wall', [200, 100], 3);
    dab('wall', [200, 100], 6); // a wall does not clear walls
    dab('food', [300, 100], 3);
    dab('food', [300, 100], 6); // nor food food
    dab('light', [400, 100], 8);
    dab('wall', [400, 100], 6); // the light's soft edge reaches 7.86 cells: lit cells stay beside the wall
    const kinds = () => edits(engine).map((e) => `${e.kind} ${e.from[0]} ${e.radius}`);
    expect(kinds()).toEqual([
      'wall 100 6',
      'wall 200 3',
      'wall 200 6',
      'food 300 3',
      'food 300 6',
      'light 400 8',
      'wall 400 6',
    ]);
    // A wider wall covers every lit cell.
    dab('wall', [400, 100], 9);
    expect(kinds()).toEqual([
      'wall 100 6',
      'wall 200 3',
      'wall 200 6',
      'food 300 3',
      'food 300 6',
      'wall 400 6',
      'wall 400 9',
    ]);
  });

  // On 512 × 256 the dab over the left edge of the square box lies outside the grid (the box's frame keeps its
  // place along the long side and shrinks its radius with the short side): that grid cannot judge it.
  it('keeps an edit that lies outside the grid on screen, under an erase there', async () => {
    const c = canvas(1000, 1000);
    const { engine, sim } = await engineWith(maze.settings(), [], c);
    engine.paint({ kind: 'food', from: [-6, 256], to: [-6, 256], radius: 8 });
    engine.frame(0, 0);
    const square = sim().env.slice();
    [c.width, c.height] = [2000, 1000];
    await engine.apply({ ...engine.settings, density: 0.2 });
    expect([sim().width, sim().height]).toEqual([512, 256]);
    engine.paint({ kind: 'erase', from: [0, 128], to: [12, 128], radius: 10 });
    expect(edits(engine).map((e) => e.kind)).toEqual(['food']);
    [c.width, c.height] = [1000, 1000];
    await engine.apply({ ...engine.settings, density: 0.12 });
    expect(differing(sim().env, square)).toBe(0);
  });

  // A dab at the rim of the 512 × 512 dish lies beyond the rim of the 256 × 256 one, whose margin of one cell is a
  // larger share of the dish: on that grid it paints no cell, so that grid cannot judge it either.
  it('keeps an edit that paints no cell of the grid on screen, under an erase beside it there', async () => {
    const c = canvas(1000, 1000);
    const { engine, sim } = await engineWith({ ...three.settings(), resolution: 512, boundary: 'dish' }, [], c);
    expect([sim().width, sim().height]).toEqual([512, 512]);
    // Just outside the rim of radius 241.92 (ADR 0027): it reaches cell (496, 278), 0.37 cells inside the rim.
    engine.paint({ kind: 'food', from: [497.125, 278.5], to: [497.125, 278.5], radius: 0.75 });
    engine.frame(0, 0);
    const fine = sim().env.slice();
    expect(count(fine, 1)).toBeGreaterThan(0);
    await engine.apply({ ...engine.settings, resolution: 256 });
    expect([sim().width, sim().height, count(sim().env, 1)]).toEqual([256, 256, 0]);
    // On 256 × 256 the dab lies at (248.6, 139.25) with radius 0.375: its one cell, (248, 139), lies 0.09 cells outside
    // the rim of radius 120.96. Just inside the rim, beside it: the erase clears nothing and goes, the dab stays.
    engine.paint({ kind: 'erase', from: [245.5, 139.25], to: [245.5, 139.25], radius: 2.5 });
    expect(edits(engine).map((e) => e.kind)).toEqual(['food']);
    await engine.apply({ ...engine.settings, resolution: 512 });
    expect(differing(sim().env, fine)).toBe(0);
  });

  // The GPU computes in float32: a cell this close to the edge of a brush may go either way there. Engine.paint() puts
  // positions and radii on whole steps of 1/16 cell (STEP), so the probes lie on them too.
  it('deletes a stroke only when its cells lie inside the clearing strokes by SLACK', async () => {
    const { engine } = await engineWith({ ...three.settings(), resolution: 512, boundary: 'box' }, []);
    const dab = (kind: Stroke['kind'], radius: number, at: [number, number] = [100.5, 100.5]) => {
      engine.paint({ kind, from: at, to: at, radius });
    };
    // An erase with a segment of its own paints every cell of the food, but one of them lies only 0.004 cells inside
    // its edge: it does not clear that cell by SLACK.
    dab('food', 3);
    dab('erase', 3.9375, [99.6875, 101.25]);
    expect(edits(engine)).toHaveLength(2);
    engine.clearEnvironment();
    // Twelve cells lie 0.0086 cells outside the food on the CPU, within SLACK of its brush. An erase one step beside
    // it clears every cell the food paints by 0.06 cells, but leaves one of the twelve 0.008 cells outside its edge.
    dab('food', 7.0625);
    dab('erase', 7.125, [100.4375, 100.5]);
    expect(edits(engine)).toHaveLength(2);
    // Cleared well inside.
    dab('erase', 7.25);
    expect(edits(engine)).toHaveLength(0);
    // An erase along the food's middle row clears its rows 98 to 102; the cells (100, 97) and (100, 103) lie exactly 3
    // cells from the food's centre, outside every row the erase clears: both stay.
    dab('food', 3);
    engine.paint({ kind: 'erase', from: [90.5, 100.5], to: [110.5, 100.5], radius: 2.875 });
    expect(edits(engine).map((e) => e.kind)).toEqual(['food', 'erase']);
    engine.clearEnvironment();
    // An erase that reaches the food's cell (102, 100) only on its own edge still erases it on the GPU: it stays as
    // long as the food does.
    dab('food', 2);
    dab('erase', 3, [105.5, 100.5]);
    expect(edits(engine).map((e) => e.kind)).toEqual(['food', 'erase']);
  });

  // Both paint passes decide every cell of every kind by the same distance and `d > radius` (paint.wgsl, paint.frag):
  // a later stroke with the same segment, at least the radius and an arena that holds the edit's clears every cell the
  // edit paints, also the cells exactly on the brush's edge, where SLACK alone kept both (review of ADR 0019: an Erase
  // click on a Food click with the same brush kept both in 13 of 24 trials).
  it('deletes a stroke that a later one with the same segment, at least its radius and an arena that holds it clears', async () => {
    const at: [number, number] = [200.5, 160.5]; // inside the dish of 512 × 320; 12 cells lie exactly 5 cells away
    type Segment = [[number, number], [number, number]];
    const pair = async (
      [sk, sb, rs]: [Stroke['kind'], Boundary, number],
      [ck, cb, rc]: [Stroke['kind'], Boundary, number],
      [from, to]: Segment = [at, at],
      [cfrom, cto]: Segment = [from, to],
    ) => {
      const { engine } = await engineWith({ ...three.settings(), resolution: 512, boundary: sb }, []);
      engine.paint({ kind: sk, from, to, radius: rs });
      if (cb !== sb) await engine.apply({ ...engine.settings, boundary: cb });
      engine.paint({ kind: ck, from: cfrom, to: cto, radius: rc });
      return edits(engine).map((e) => e.kind);
    };
    // The kinds: an erase clears every kind, a wall food and light.
    expect(await pair(['food', 'box', 5], ['erase', 'box', 5])).toEqual([]);
    expect(await pair(['wall', 'box', 5], ['erase', 'box', 5])).toEqual([]);
    expect(await pair(['light', 'box', 5], ['erase', 'box', 5])).toEqual([]);
    expect(await pair(['food', 'box', 5], ['wall', 'box', 5])).toEqual(['wall']);
    expect(await pair(['light', 'box', 5], ['wall', 'box', 5.3])).toEqual(['wall']);
    expect(await pair(['wall', 'box', 5], ['wall', 'box', 5])).toEqual(['wall', 'wall']);
    // A segment whose band edge lies on the centres of two rows of cells.
    const band: Segment = [
      [180.5, 160.5],
      [220.5, 160.5],
    ];
    expect(await pair(['food', 'box', 3], ['erase', 'box', 3], band)).toEqual([]);
    // A dab at the band's start shares its start, not its segment.
    expect(await pair(['food', 'box', 3], ['erase', 'box', 30], band, [band[0], band[0]])).toEqual(['food', 'erase']);
    // A radius one step (STEP) smaller leaves the edge cells.
    expect(await pair(['food', 'box', 5], ['erase', 'box', 4.9375])).toEqual(['food', 'erase']);
    // Arenas: a box or a periodic erase holds a dish edit, a periodic one a box edit; not the other way round.
    expect(await pair(['food', 'dish', 5], ['erase', 'box', 5])).toEqual([]);
    expect(await pair(['food', 'dish', 5], ['erase', 'wrap', 5])).toEqual([]);
    expect(await pair(['food', 'box', 5], ['erase', 'wrap', 5])).toEqual([]);
    expect(await pair(['food', 'box', 5], ['erase', 'dish', 5])).toEqual(['food', 'erase']);
    expect(await pair(['food', 'wrap', 5], ['erase', 'box', 5])).toEqual(['food', 'erase']);
    // A periodic stroke longer than half the grid is painted in parts, each its own segment.
    const long: Segment = [
      [10.5, 160.5],
      [300.5, 160.5],
    ];
    expect(await pair(['food', 'box', 3], ['erase', 'wrap', 3], long)).toEqual(['food', 'erase']);
    expect(await pair(['food', 'box', 3], ['erase', 'box', 3], long)).toEqual([]);
  });

  // The sweep remembers a cell that an edit leaves open, and skips the edit while a new stroke leaves that cell open.
  // A stroke with the edit's segment and radius clears a cell on the edge of the edit's brush, but judged with SLACK,
  // that cell stays open under it. So the same-segment rule must come before the remembered cell (mutant SS7).
  it('deletes a stroke under a later one with its segment, also after an erase left a cell of it open', async () => {
    const { engine } = await engineWith({ ...three.settings(), resolution: 512, boundary: 'box' }, []);
    const open = () => (engine as unknown as { placement: Placement }).placement.open(0);
    const dab = (kind: Stroke['kind'], at: [number, number], radius: number) => {
      engine.paint({ kind, from: at, to: at, radius });
    };
    dab('food', [100.5, 100.5], 5);
    // Over the food's right part. The sweep remembers the cell (95, 100), exactly 5 cells left of the food's centre.
    dab('erase', [104.5, 100.5], 3);
    expect([edits(engine).map((e) => e.kind), open()]).toEqual([['food', 'erase'], 100 * 512 + 95]);
    // The food's own brush clears every cell of it, (95, 100) too: the food goes, and both erases with it.
    dab('erase', [100.5, 100.5], 5);
    expect(edits(engine)).toEqual([]);
  });

  // Spread into Math.min, V8 throws from about 125,000 arguments: an erase over 130,000 edits threw out of
  // Engine.paint and stayed unswept (review of ADR 0019).
  it('sweeps an erase over 130,000 edits', async () => {
    const { engine } = await engineWith({ ...three.settings(), resolution: 512, boundary: 'box' }, []);
    let seed = 3;
    const rand = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 2 ** 32;
    };
    for (let k = 0; k < 130_000; k++) {
      const p: [number, number] = [8 + rand() * 496, 8 + rand() * 304];
      engine.paint({ kind: 'food', from: p, to: p, radius: 1.5 });
    }
    expect(edits(engine)).toHaveLength(130_000);
    engine.paint({ kind: 'erase', from: [256, 160], to: [256, 160], radius: 400 });
    // A sweep this long goes on in the frames after the stroke.
    while (!engine.swept) engine.frame(0, 0);
    expect(edits(engine)).toHaveLength(0);
  }, 60_000);

  // Rule 2 looks at the erases over an edit that went, not at every erase nearby: an erase that clears nothing only on
  // this screen shape stays for the others (deviation 3 of the review of ADR 0019, mutant SW17), until an edit under it
  // goes there.
  it('keeps an erase that clears nothing only on this screen shape until an edit under it goes there', async () => {
    const c = canvas();
    const { engine, sim } = await engineWith(shrinking.settings(), shrinking8, c);
    await engine.apply({ ...engine.settings, boundary: 'box' });
    // Over a part of food 6 here; on a square screen the box's frame puts it 67 cells beside the food.
    engine.paint({ kind: 'erase', from: [food6[0] - 3, food6[1]], to: [food6[0] - 3, food6[1]], radius: 2 });
    engine.frame(0, 0);
    const erased = foodNear(sim(), food6, 5);
    const whole = await engineWith(shrinking.settings(), shrinking8, canvas());
    await whole.engine.apply({ ...whole.engine.settings, boundary: 'box' });
    expect(erased).toBeLessThan(foodNear(whole.sim(), food6, 5));
    const square = async () => {
      [c.width, c.height] = [1000, 1000];
      await engine.apply({ ...engine.settings, density: engine.settings.density === 0.2 ? 0.25 : 0.2 });
    };
    const wide = async () => {
      [c.width, c.height] = [1600, 1000];
      await engine.apply({ ...engine.settings, density: 0.45 });
    };
    await square();
    // There the erase lies at (135.24, 230.4) with radius 3.2: its box spans columns 131 to 139. Two dabs on both sides
    // of it, and one erase over both: their boxes span it, but neither box meets its box (the right one starts at
    // column 140). First where the erase's tile of the index holds nothing that stays, then with a food in it 20 cells
    // beside the erase.
    const y = fromFrame([-0.05, -0.05], [512, 512], 'box')[1];
    const beside = () => {
      for (const x of [food6[0] - 15, 144.5]) engine.paint({ kind: 'food', from: [x, y], to: [x, y], radius: 3 });
      engine.paint({ kind: 'erase', from: [food6[0] - 15, y], to: [144.5, y], radius: 5 });
    };
    beside();
    expect(edits(engine)).toHaveLength(9);
    engine.paint({ kind: 'food', from: [155, 250], to: [155, 250], radius: 2 });
    beside();
    expect(edits(engine)).toHaveLength(10);
    await wide();
    expect(foodNear(sim(), food6, 5)).toBe(erased);
    // A newer food over the erase there, erased completely, goes: now an edit under the erase went, and the erase,
    // which clears nothing there, goes too. Back here food 6 is whole again.
    await square();
    engine.paint({ kind: 'food', from: [food6[0] - 3, y], to: [food6[0] - 3, y], radius: 2 });
    engine.paint({ kind: 'erase', from: [food6[0] - 3, y], to: [food6[0] - 3, y], radius: 4 });
    expect(edits(engine)).toHaveLength(9);
    await wide();
    expect(foodNear(sim(), food6, 5)).toBe(foodNear(whole.sim(), food6, 5));
  });

  // Only older edits keep an erase: a newer food over it does not (mutant SW12). Kept, the erase would erase what it
  // reaches only on another screen shape, here food 6 on a square one.
  it('deletes an erase over an edit that went when only a newer edit lies under it', async () => {
    const c = canvas();
    const { engine, sim } = await engineWith(shrinking.settings(), shrinking8, c);
    await engine.apply({ ...engine.settings, boundary: 'box' });
    // On a square screen x stays and y spreads by 1.6 about the centre, in the box's frame and the dish's: at x = 67.6
    // these strokes lie over food 6 there, 70 cells beside it here.
    const x = fromFrame([-0.368, 0], [512, 512], 'dish')[0];
    const dab = (kind: Stroke['kind'], y: number, radius: number) => {
      engine.paint({ kind, from: [x, y], to: [x, y], radius });
    };
    dab('food', 147, 3);
    dab('erase', 143.5, 2); // over the top of that food
    dab('food', 140, 2); // over the top of the erase
    dab('erase', 148.5, 4.6); // over all of the first food, beside the second
    const kept = edits(engine);
    expect(kept.map((e) => e.kind)).toEqual([...shrinking8.map(() => 'food'), 'food']);
    [c.width, c.height] = [1000, 1000];
    await engine.apply({ ...engine.settings, density: 0.2 });
    const fresh = await engineWith(shrinking.settings(), shrinking8, canvas(1000, 1000));
    await fresh.engine.apply({ ...fresh.engine.settings, boundary: 'box' });
    const newer = kept.at(-1);
    if (!newer) throw new Error('no newer food');
    const s = strokeOn(newer, 512, 512);
    if (!s) throw new Error('outside');
    fresh.engine.paint(s);
    fresh.engine.frame(0, 0);
    engine.frame(0, 0);
    expect(differing(sim().env, fresh.sim().env)).toBe(0);
  });
});

// Engine.paint() records strokes on whole steps of 1/16 cell (STEP), so a shared link can hold them exactly.
describe('strokes on whole steps', () => {
  it('records strokes on whole steps of 1/16 cell, as painted', async () => {
    const { engine, sim } = await engineWith({ ...three.settings(), resolution: 512, boundary: 'box' }, []);
    engine.paint({ kind: 'food', from: [100.3, 100.71], to: [130.1, 90.2], radius: 2.53 });
    expect(edits(engine)[0]).toMatchObject({ from: [100.3125, 100.6875], to: [130.125, 90.1875], radius: 2.5 });
    engine.frame(0, 0);
    const expected = new Uint8Array(512 * 320 * 4);
    paintReference(
      expected,
      512,
      320,
      { kind: 'food', from: [100.3125, 100.6875], to: [130.125, 90.1875], radius: 2.5 },
      'box',
    );
    expect(differing(sim().env, expected)).toBe(0);
  });
});

// A shared link holds the edit list exactly (docs/adr/0021): on the sender's grid it paints the sender's bytes, and on
// another grid what the sender's list paints there.
describe('a shared link', () => {
  /** mulberry32: a seeded random source, so a failure repeats. */
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };

  it("paints the sender's bytes on the sender's grid and the sender's list on other grids", async () => {
    const r = random(11);
    const kinds = ['food', 'light', 'wall', 'erase', 'anode', 'cathode'] as const;
    for (let trial = 0; trial < 4; trial++) {
      const c = canvas();
      const sender = await engineWith(maze.settings(), mazeEnv, c);
      // Strokes of every kind, across the edges, in the box, the dish and the periodic grid, on two grids, with sweeps.
      for (let i = 0; i < 120; i++) {
        if (i === 40) await sender.engine.apply({ ...sender.engine.settings, boundary: 'dish' });
        if (i === 60) await sender.engine.apply({ ...sender.engine.settings, resolution: 768 });
        if (i === 80) await sender.engine.apply({ ...sender.engine.settings, boundary: 'wrap' });
        const [w, h] = [sender.sim().width, sender.sim().height];
        const from: [number, number] = [r() * w * 1.2 - 0.1 * w, r() * h * 1.2 - 0.1 * h];
        const to: [number, number] = r() < 0.3 ? from : [from[0] + (r() - 0.5) * 80, from[1] + (r() - 0.5) * 80];
        const kind = kinds[Math.floor(r() * kinds.length)] ?? 'food';
        sender.engine.paint({ kind, from, to, radius: 0.5 + r() * 14 });
        if (i % 7 === 0) sender.engine.frame(0, 0);
      }
      sender.engine.frame(0, 0);
      const list = sender.engine.envList();
      const { hash, dropped } = await encodeLink(sender.engine.settings, drawingOf(list, 'maze', mazeEnv, 'box', [0]));
      expect(dropped).toBe(false);
      const link = await decodeLink(hash);
      const d = link?.drawing;
      if (!link || !d) throw new Error('no drawing in the link');
      const rc = canvas();
      const receiver = await Engine.create(rc, link.settings, undefined, new CpuBackend());
      await receiver.load(
        link.settings,
        mazeEnv.filter((_, i) => d.shapes[i]),
        'box',
        d.strokes,
      );
      expect(receiver.envList()).toEqual(list);
      const env = () => instance(receiver.sim, CpuSim).env;
      expect([receiver.sim.width, receiver.sim.height]).toEqual([sender.sim().width, sender.sim().height]);
      expect(differing(env(), sender.sim().env), `trial ${trial}, the sender's grid`).toBe(0);
      // Another screen shape and grid for both: a square, then a phone turned upright.
      for (const [width, height, resolution] of [
        [1000, 1000, 512],
        [1000, 1600, 256],
      ] as const) {
        for (const x of [c, rc]) [x.width, x.height] = [width, height];
        await sender.engine.apply({ ...sender.engine.settings, resolution });
        await receiver.apply({ ...receiver.settings, resolution });
        expect(differing(env(), sender.sim().env), `trial ${trial}, ${width} × ${height}`).toBe(0);
        expect(count(env(), 0) + count(env(), 1) + count(env(), 2)).toBeGreaterThan(0);
      }
    }
  });
});

// ADR 0026: a scene of Jones runs on the lattice of its figure, which keeps its cells on every screen; the app's scenes
// get a grid shaped like the screen. A scene that moved to Slime mold has a lattice too (ADR 0147): the cases here take its
// version of before, but for the one that names the scenes of now. Screens: 16:9, a square and a phone held upright.
describe('lattices', () => {
  const screens = [
    [1280, 720],
    [1000, 1000],
    [390, 844],
  ] as const;
  const jones = beforeMove;

  it('keep a scene of Jones on the lattice of its figure on every screen, with the same bytes', async () => {
    for (const [id, side, agents] of [
      ['shrinking', 300, 45_000], // %p 50 on 300 × 300 (p. 147)
      ['steiner', 200, 800], // %p 2 on 200 × 200 (Fig. 19)
      ['network', 200, 6000], // %p 15 on 200 × 200 (Fig. 4)
      ['wound', 300, 9000], // %p 10 on 300 × 300 (Fig. 22)
    ] as const) {
      const p = jones(id);
      const runs = [];
      for (const [w, h] of screens) {
        const run = await engineWith(p.settings(), p.env ?? [], canvas(w, h));
        expect([run.sim().width, run.sim().height, run.sim().agents], `${id} on ${w} × ${h}`).toEqual([
          side,
          side,
          agents,
        ]);
        runs.push(run);
      }
      for (const r of runs.slice(1)) expect(differing(r.sim().env, runs[0]?.sim().env ?? new Uint8Array())).toBe(0);
    }
    // All 19 foods of Shrinking plasmodium lie in Jones' dish (radius 141.75 cells), each with its cells.
    const { sim } = await engineWith(jones('shrinking').settings(), shrinkingEnv, canvas(390, 844));
    shrinkingEnv.forEach((e, i) => {
      const at = fromFrame(e.at, [300, 300], 'dish');
      expect(Math.hypot(at[0] - 150, at[1] - 150), `food ${i}`).toBeLessThan(141.75 - e.r * 300);
      expect(foodNear(sim(), at, 2 + e.r * 300), `food ${i}`).toBe(disc(at, e.r * 300, 300, 300));
    });
  });

  it('keep a scene that moved to Slime mold on its lattice on every screen, with the same bytes', async () => {
    for (const [id, width, height, agents] of [
      ['maze', 768, 480, 442_368], // 1.2 agents on every cell of the box
      ['y-maze', 903, 630, 682_668],
      ['shrinking', 600, 600, 432_000], // a dish counts the square around it
    ] as const) {
      const p = presetById(id);
      if (!p) throw new Error(id);
      const runs = [];
      for (const [w, h] of screens) {
        const run = await engineWith(p.settings(), p.env ?? [], canvas(w, h));
        expect([run.sim().width, run.sim().height], `${id} on ${w} × ${h}`).toEqual([width, height]);
        // The model has room for 1.68 agents per cell, and 1.2 live at the start.
        expect([run.sim().start, run.sim().agents], id).toEqual([agents, Math.round(1.68 * width * height)]);
        runs.push(run);
      }
      for (const r of runs.slice(1)) expect(differing(r.sim().env, runs[0]?.sim().env ?? new Uint8Array())).toBe(0);
    }
  });

  // ADR 0026, decision 4: a lattice that is not square keeps its width and height on every screen; it never turns.
  it('keep the width and the height of a lattice that is not square on every screen', async () => {
    for (const lattice of [
      [400, 150],
      [150, 400],
    ] as const)
      for (const [w, h] of screens) {
        const { sim } = await engineWith({ ...jones('wound').settings(), lattice: [...lattice] }, [], canvas(w, h));
        expect([sim().width, sim().height], `${lattice.join(' × ')} on ${w} × ${h}`).toEqual(lattice);
      }
  });

  it('give the app’s scenes a grid shaped like the screen', async () => {
    for (const id of ['three-strains', 'maze', 'foraging-maze', 'cyclones']) {
      const p = jones(id);
      for (const [w, h] of screens) {
        const { sim } = await engineWith(p.settings(), p.env ?? [], canvas(w, h));
        const r = p.settings().resolution;
        const expected = w >= h ? [r, Math.round((r * h) / w)] : [Math.round((r * w) / h), r];
        expect([sim().width, sim().height], `${id} on ${w} × ${h}`).toEqual(expected);
      }
    }
  });

  it('keep the dish’s and the box’s frames on a square lattice: the foods lie where the dish puts them', async () => {
    const p = jones('shrinking');
    const dish = await engineWith(p.settings(), shrinkingEnv, canvas(1280, 720));
    for (const [w, h] of screens) {
      const { engine, sim } = await engineWith(p.settings(), shrinkingEnv, canvas(w, h));
      await engine.apply({ ...engine.settings, boundary: 'box' });
      expect([sim().width, sim().height, sim().agents]).toEqual([300, 300, 45_000]);
      // The foods lie inside the dish, so a box gives the dish's bytes on every screen.
      expect(differing(sim().env, dish.sim().env), `${w} × ${h}`).toBe(0);
      await engine.apply({ ...engine.settings, boundary: 'wrap' });
      expect(differing(sim().env, dish.sim().env), `${w} × ${h}`).toBe(0);
    }
  });

  it('build a lattice again for its density and arena, not for the resolution or a new screen shape', async () => {
    const p = jones('wound');
    const c = canvas(1280, 720);
    const { engine, backend, sim } = await engineWith(p.settings(), [], c);
    const built = backend.built.length;
    await engine.apply({ ...engine.settings, resolution: 1024 });
    [c.width, c.height] = [390, 844];
    await engine.apply({ ...engine.settings, speed: 60 });
    expect(backend.built.length).toBe(built);
    expect([sim().width, sim().height]).toEqual([300, 300]);
    await engine.apply({ ...engine.settings, density: 0.2 });
    expect([backend.built.length, sim().agents]).toEqual([built + 1, 18_000]);
    // Off the lattice: a grid of the resolution, shaped like the screen; back on it, the lattice.
    await engine.apply({ ...engine.settings, lattice: null });
    expect([sim().width, sim().height]).toEqual([473, 1024]);
    await engine.apply({ ...engine.settings, lattice: [300, 300] });
    expect([sim().width, sim().height]).toEqual([300, 300]);
  });

  it('give back the bytes of a stroke on the lattice after a grid shaped like the screen', async () => {
    const p = jones('steiner');
    const c = canvas(1280, 720);
    const { engine, sim } = await engineWith(p.settings(), p.env ?? [], c);
    engine.paint({ kind: 'food', from: [60, 70], to: [90, 75], radius: 3 });
    engine.paint({ kind: 'wall', from: [120, 40], to: [130, 160], radius: 2 });
    engine.frame(0, 0);
    const before = sim().env.slice();
    await engine.apply({ ...engine.settings, lattice: null, resolution: 512 });
    expect([sim().width, sim().height]).toEqual([512, 288]);
    expect(count(sim().env, 1)).toBeGreaterThan(count(before, 1));
    await engine.apply({ ...engine.settings, lattice: [200, 200] });
    expect(differing(sim().env, before)).toBe(0);
  });

  it('turn a lattice that the device cannot hold into a grid shaped like the screen, and say so', async () => {
    // 10,000 bytes per cell: the 512 MiB budget holds 256 × 144 cells, not 300 × 300 nor 512 × 288.
    const backend = new CpuBackend();
    backend.bytesPerCell = 10_000;
    const told: [string, number, unknown][] = [];
    const s = jones('shrinking').settings();
    const engine = await Engine.create(canvas(1280, 720), s, (m, r, l) => told.push([m, r, l]), backend);
    expect([engine.settings.lattice, engine.settings.resolution]).toEqual([null, 256]);
    expect([engine.sim.width, engine.sim.height]).toEqual([256, 144]);
    expect(told).toEqual([
      [
        'Without Full power the app cannot hold a lattice of 300\u00a0×\u00a0300 cells. The scene runs on a grid of 256 cells on the long side. The switch is under Scene.',
        256,
        [300, 300],
      ],
    ]);
    // A smaller lattice fits and runs as it is, without a message.
    told.length = 0;
    await engine.apply({ ...s, lattice: [100, 100] });
    expect([engine.sim.width, engine.sim.height, told]).toEqual([100, 100, []]);
  });

  // ADR 0025, decisions 12 and 16: while growth is on, the fit counts 34 B more per cell and 6 B more per agent, and
  // it counts every agent that the simulation holds (the capacity), also for a lattice (ADR 0026).
  it('count the bytes of growth and the capacity when they decide whether a lattice fits', async () => {
    const s = jones('shrinking').settings(); // 300 × 300 cells, a dish with 45,000 agents (0.5 · 300²)
    const growth = { ...s, growth: true };
    const cells = 300 * 300;
    const budget = memoryBudget(); // Node has no device memory hint
    // The most bytes per cell of the backend at which 300 × 300 cells still fit.
    const most = (agents: number, perAgent: number, extra: number) =>
      Math.floor((budget - agents * perAgent) / cells) - extra;
    for (const [what, settings, bytesPerCell, rule] of [
      ['growth off', s, most(45_000, BYTES_PER_AGENT, 0), true],
      ['growth on', growth, most(45_000, BYTES_PER_AGENT + 6, 34), true],
      ['growth on, Capacity 1', { ...growth, capacity: 1 }, most(cells, BYTES_PER_AGENT + 6, 34), true],
      // A backend without the rule (WebGL2 without float blending) runs Capacity 2 as 2 agents per cell, and no growth.
      // It runs the scene on the extended model (constrain()), which holds the slime field (ADR 0055).
      ['no rule here, Capacity 2', { ...growth, capacity: 2 }, most(2 * cells, BYTES_PER_AGENT, SLIME), false],
    ] as const) {
      for (const [more, holds] of [
        [0, true],
        [1, false],
      ] as const) {
        const backend = new CpuBackend();
        backend.bytesPerCell = bytesPerCell + more;
        if (!rule) Object.defineProperty(backend, 'supportsCollisions', { value: false });
        const told: string[] = [];
        const engine = await Engine.create(canvas(1280, 720), settings, (m) => told.push(m), backend);
        const at = `${what}, ${bytesPerCell + more} B per cell`;
        expect(engine.settings.lattice, at).toEqual(holds ? [300, 300] : null);
        expect([engine.sim.width, engine.sim.height], at).toEqual(holds ? [300, 300] : [256, 144]);
        expect(told.length, at).toBe(holds ? 0 : 1);
      }
    }
    // Each case lies on its own boundary: without the 6 B per agent, with the start population in place of the
    // capacity, or with the rule's capacity of 1 on a backend without the rule, the case's second grid would hold.
    expect(most(cells, BYTES_PER_AGENT, 34)).toBeGreaterThan(most(cells, BYTES_PER_AGENT + 6, 34));
    expect(most(45_000, BYTES_PER_AGENT + 6, 34)).toBeGreaterThan(most(cells, BYTES_PER_AGENT + 6, 34));
    expect(most(cells, BYTES_PER_AGENT, 0)).toBeGreaterThan(most(2 * cells, BYTES_PER_AGENT, 0));
    expect(most(2 * cells, BYTES_PER_AGENT, 0)).toBeGreaterThan(most(2 * cells, BYTES_PER_AGENT, SLIME));
  });

  // ADR 0028: WebGL2 holds the order of its point passes, 22 B more per agent (BYTES_PER_AGENT_GL). The fit counts the
  // bytes per agent of the backend.
  it('count the bytes per agent of the backend when they decide whether a lattice fits', async () => {
    const s = jones('shrinking').settings(); // 300 × 300 cells, a dish with 45,000 agents
    const cells = 300 * 300;
    const budget = memoryBudget();
    for (const perAgent of [BYTES_PER_AGENT, BYTES_PER_AGENT_GL]) {
      const most = Math.floor((budget - 45_000 * perAgent) / cells);
      for (const [more, holds] of [
        [0, true],
        [1, false],
      ] as const) {
        const backend = new CpuBackend();
        backend.bytesPerAgent = perAgent;
        backend.bytesPerCell = most + more;
        const engine = await Engine.create(canvas(1280, 720), s, undefined, backend);
        const at = `${perAgent} B per agent, ${most + more} B per cell`;
        expect(engine.settings.lattice, at).toEqual(holds ? [300, 300] : null);
      }
    }
    // The second case lies on its own boundary: with the bytes per agent of WebGPU it would hold.
    expect(Math.floor((budget - 45_000 * BYTES_PER_AGENT) / cells)).toBeGreaterThan(
      Math.floor((budget - 45_000 * BYTES_PER_AGENT_GL) / cells),
    );
  });

  // ADR 0025, decision 12, and ADR 0026: a new capacity rebuilds the simulation, on the same lattice.
  it('rebuild on the same lattice when the capacity that runs changes, and only then', async () => {
    const engine = await Engine.create(canvas(1280, 720), jones('shrinking').settings(), undefined, new CpuBackend());
    const first = engine.sim;
    expect([first.width, first.height, first.agents]).toEqual([300, 300, 45_000]);
    await engine.apply({ ...engine.settings, capacity: 0.3 }); // below Agents per cell 0.5: it holds 0.5 per cell
    expect(engine.sim).toBe(first);
    await engine.apply({ ...engine.settings, capacity: 1 });
    expect(engine.sim).not.toBe(first);
    expect([engine.settings.lattice, engine.sim.width, engine.sim.height, engine.sim.agents]).toEqual([
      [300, 300],
      300,
      300,
      90_000,
    ]);
  });

  // ADR 0026: out of memory steps a lattice down to the largest grid shaped like the screen with fewer cells.
  it('step a lattice down to a grid shaped like the screen with fewer cells after an out-of-memory error', async () => {
    const run = async (id: string, w: number, h: number, lattice?: [number, number]) => {
      const backend = new CpuBackend();
      backend.before = () => Promise.reject(new OutOfMemoryError('test'));
      const told: [string, number, unknown][] = [];
      const s = { ...jones(id).settings(), ...(lattice ? { lattice } : {}) };
      const engine = await Engine.create(canvas(w, h), s, (m, r, l) => told.push([m, r, l]), backend);
      return { engine, told };
    };
    const nb = (t: string) => t.replaceAll(' ', '\u00a0');
    for (const [id, side, w, h, grid] of [
      ['shrinking', 300, 1280, 720, [256, 144]], // 36,864 cells of 90,000
      ['steiner', 200, 1280, 720, [256, 144]], // 36,864 of 40,000: no resolution lies below 200
      ['network', 200, 390, 844, [118, 256]], // a phone: 30,208 of 40,000
    ] as const) {
      const { engine, told } = await run(id, w, h);
      expect([engine.settings.lattice, engine.settings.resolution], id).toEqual([null, 256]);
      expect([engine.sim.width, engine.sim.height], id).toEqual(grid);
      expect(told, id).toEqual([
        [
          `The GPU ran out of memory for a lattice of ${nb(`${side} × ${side}`)} cells. The scene runs on a grid of 256 cells on the long side.`,
          256,
          [side, side],
        ],
      ]);
    }
    // A wide lattice goes by its cells, not by its long side: 1000 × 100 cells step down to 512 × 288 (147,456 cells),
    // not to 768 × 432.
    const wide = await run('wound', 1280, 720, [1000, 100]);
    expect([wide.engine.sim.width, wide.engine.sim.height]).toEqual([256, 144]);
    // On a square screen no grid shaped like it has fewer cells than 200 × 200 (256 × 256 has 65,536): the error
    // stands, as for the smallest grid shaped like the screen.
    vi.stubGlobal('cancelAnimationFrame', () => undefined); // Engine.stop() in Node
    await expect(run('steiner', 1000, 1000)).rejects.toThrow(OutOfMemoryError);
    vi.unstubAllGlobals();
  });
});

// ADR 0027: the view of a step that moves first holds a third trail and scent from two diffusion passes on, and the
// memory fit counts them. 2048 × 1280 cells with 2.7 agents per cell fit 512 MiB at 102 + 15 + 86.4 B per cell (the
// cells, the slime field with its picture, the agents), not with 24 B more.
describe('the memory fit of the view', () => {
  it('counts the third trail and scent of a step that moves first with two passes', async () => {
    const engine = await Engine.create(canvas(), defaultSettings(), undefined, new CpuBackend());
    const s = { ...defaultSettings(), resolution: 2048, density: 2.7, diffusion: 2 };
    expect(engine.fit({ ...s, stepOrder: 'sense-first' }).resolution).toBe(2048);
    expect(engine.fit({ ...s, stepOrder: 'move-first' }).resolution).toBe(1536);
    expect(engine.fit({ ...s, stepOrder: 'move-first', diffusion: 1 }).resolution).toBe(2048);
  });
});

// ADR 0110: Closed rim has the largest lattice of the scenes, 1536 × 1536 cells, and 2.8 million agents. They need 350 to
// 454 MiB, so a browser without a memory hint (512 MiB) holds them on every backend. A device with a hint of 2 GB
// (256 MiB) or less runs the scene on the largest grid shaped like its screen that fits, with as many agents per cell.
// The rows are the table of the ADR: the windows 16:9, 16:10, 4:3, a square and a phone, with 2, 1 and 0.5 GB.
describe('the memory fit of the scene Closed rim', () => {
  const rim = presetById('closed-rim');
  if (!rim) throw new Error('no preset closed-rim');
  const windows = [canvas(1600, 900), canvas(), canvas(1600, 1200), canvas(1000, 1000), canvas(390, 844)];
  it.each([
    [
      'WebGPU',
      BYTES_PER_CELL,
      BYTES_PER_AGENT,
      { 2: [1536, 1536, 1024, 1024, 1536], 1: [1024, 1024, 1024, 768, 1024], 0.5: [768, 768, 512, 512, 768] },
    ],
    [
      'WebGL2',
      BYTES_PER_CELL,
      BYTES_PER_AGENT_GL,
      { 2: [1536, 1536, 1024, 1024, 1536], 1: [1024, 1024, 768, 768, 1024], 0.5: [768, 768, 512, 512, 768] },
    ],
    [
      'WebGL2 without float blending',
      BYTES_PER_CELL_HALF_FLOAT,
      BYTES_PER_AGENT_GL,
      { 2: [1536, 1024, 1024, 1024, 1536], 1: [1024, 1024, 768, 768, 1024], 0.5: [768, 512, 512, 512, 768] },
    ],
  ])('holds the lattice on %s, and a grid shaped like the screen with 2 GB or less', async (_, cell, agent, small) => {
    const backend = new CpuBackend();
    backend.bytesPerCell = cell;
    backend.bytesPerAgent = agent;
    const fit = async (c: HTMLCanvasElement) => {
      const engine = await Engine.create(c, defaultSettings(), undefined, backend);
      const { lattice, resolution, density } = engine.fit(rim.settings());
      return { lattice, resolution, density };
    };
    vi.stubGlobal('navigator', {});
    for (const c of windows) expect((await fit(c)).lattice).toEqual([1536, 1536]);
    for (const [deviceMemory, sides] of Object.entries(small)) {
      vi.stubGlobal('navigator', { deviceMemory: Number(deviceMemory) });
      for (const [i, c] of windows.entries())
        expect(await fit(c), `${deviceMemory} GB, ${String(c.width)} × ${String(c.height)}`).toEqual({
          lattice: null,
          resolution: sides[i],
          density: 1.2,
        });
    }
    vi.unstubAllGlobals();
  });
});

// ADR 0143: with the joined rules a lattice that does not fit becomes a smaller one of the same shape, whatever the screen.
// The lattices of the scenes that moved to the model (ADR 0147) are here too, and a larger one. Their Supply reach follows in
// the app (deviceAdjusted()).
describe('the memory fit of a lattice with the joined rules', () => {
  const dish = presetById('living-dish')?.settings();
  if (!dish) throw new Error('no preset living-dish');
  const lattices: Lattice[] = [
    [896, 896],
    [768, 480],
    [903, 630],
    [936, 936],
    [960, 640],
    [416, 416],
    [600, 600],
    [768, 768],
    [1024, 1024],
    [1183, 1183],
    [1304, 1252],
  ];
  const windows = [canvas(1600, 900), canvas(1000, 1000), canvas(390, 844)];
  afterEach(() => vi.unstubAllGlobals());

  it('has the lattice of every scene of Slime mold in its list', () => {
    const scenes = PRESETS.map((p) => p.settings()).filter((s) => ruleSet(s) === 'joined');
    expect(scenes).toHaveLength(23);
    for (const s of scenes) expect(lattices).toContainEqual(s.lattice);
  });

  it.each([
    ['WebGPU', BYTES_PER_CELL, BYTES_PER_AGENT, 0, { 8: 896, 4: 896, 2: 800 }],
    ['WebGL2', BYTES_PER_CELL, BYTES_PER_AGENT_GL, TUBE_MAP_BYTES_PER_CELL_GL, { 8: 896, 4: 896, 2: 768 }],
    [
      'WebGL2 without float blending',
      BYTES_PER_CELL_HALF_FLOAT,
      BYTES_PER_AGENT_GL,
      TUBE_MAP_BYTES_PER_CELL_GL,
      { 8: 896, 4: 896, 2: 752 },
    ],
  ])('keeps the shape on %s with 2, 4 and 8 GB', async (_, cell, agent, map, sides) => {
    const backend = Object.assign(new CpuBackend(), { bytesPerCell: cell, bytesPerAgent: agent });
    Object.assign(backend, { tubeMapBytesPerCell: map });
    for (const [deviceMemory, side] of Object.entries(sides))
      for (const c of windows) {
        vi.stubGlobal('navigator', { deviceMemory: Number(deviceMemory) });
        const engine = await Engine.create(c, defaultSettings(), undefined, backend);
        expect(engine.fit(dish), `${deviceMemory} GB`).toEqual({ ...dish, lattice: [side, side] });
        for (const lattice of lattices) {
          const s = { ...dish, lattice };
          const got = engine.fit(s).lattice;
          if (!got) throw new Error(`no lattice for ${lattice.join(' × ')}`);
          expect(engine.bytesOf({ ...s, lattice: got })).toBeLessThanOrEqual(Number(deviceMemory) * 2 ** 27);
          if (sameLattice(got, lattice)) continue;
          const [long, short] = [Math.max(...lattice), Math.min(...lattice)];
          expect(Math.abs(Math.min(...got) - (Math.max(...got) * short) / long)).toBeLessThanOrEqual(4);
          // No step of 8 cells more fits.
          const by = (Math.max(...got) + 8) / long;
          const next: Lattice = [Math.round((lattice[0] * by) / 8) * 8, Math.round((lattice[1] * by) / 8) * 8];
          expect(engine.bytesOf({ ...s, lattice: next })).toBeGreaterThan(Number(deviceMemory) * 2 ** 27);
        }
      }
  });

  it('names both lattices, and gives the old way below 256 cells and to every other model', async () => {
    const said: unknown[][] = [];
    const backend = new CpuBackend();
    const made: Lattice[] = [];
    const start = async (s: Settings) => {
      said.length = 0;
      const engine = await Engine.create(canvas(1600, 900), s, (...args) => said.push(args), backend);
      made.push([engine.sim.width, engine.sim.height]);
      return engine.settings;
    };
    backend.maxBufferBytes = FLUX_BYTES_PER_CELL * 400 * 200;
    const wide: Settings = { ...dish, boundary: 'box', lattice: [640, 320] };
    expect((await start(wide)).lattice).toEqual([400, 200]);
    expect(said).toEqual([
      [
        'This device cannot hold a lattice of 640\u00a0×\u00a0320 cells. The scene runs on 400\u00a0×\u00a0200 cells.',
        dish.resolution,
        [640, 320],
        [400, 200],
      ],
    ]);
    // A lattice that fits says nothing.
    expect((await start({ ...wide, lattice: [400, 200] })).lattice).toEqual([400, 200]);
    expect(said).toEqual([]);
    // 256 × 256 cells do not fit: a grid of 256 cells on the long side in the shape of the screen does.
    backend.maxBufferBytes = FLUX_BYTES_PER_CELL * 256 * 150;
    expect(await start(dish)).toMatchObject({ lattice: null, resolution: 256 });
    expect(said).toEqual([
      [expect.stringMatching(/runs on a grid of 256 cells on the long side\.$/), 256, [896, 896], undefined],
    ]);
    // Growth on the trail off is the model Extended.
    backend.maxBufferBytes = 16 * 512 * 320;
    expect(await start({ ...wide, trailGrowth: 0 })).toMatchObject({ lattice: null, resolution: 512 });
    expect(made.at(-1)).toEqual([512, 288]);
  });

  it('goes down in its shape when the card runs out of memory, by a quarter of the memory each time', async () => {
    const said: string[] = [];
    const { engine, backend, sim } = await engineWith({ ...dish, lattice: [480, 320], boundary: 'box' }, []);
    engine.onAdjust = (message) => said.push(message.replaceAll('\u00a0', ' '));
    const before = engine.bytesOf(engine.settings);
    backend.onOutOfMemory?.('test');
    await engine.apply(engine.settings);
    expect([sim().width, sim().height]).toEqual([408, 272]);
    expect(engine.bytesOf(engine.settings)).toBeLessThanOrEqual(0.75 * before);
    expect(said).toEqual([
      'The GPU ran out of memory for a lattice of 480 × 320 cells. The scene runs on 408 × 272 cells.',
    ]);
    for (const side of [352, 304, 256]) {
      backend.onOutOfMemory?.('test');
      await engine.apply(engine.settings);
      expect(sim().width).toBe(side);
    }
    // No lattice of 256 cells or more is left: a grid shaped like the screen, with fewer cells.
    backend.onOutOfMemory?.('test');
    await engine.apply(engine.settings);
    expect(engine.settings).toMatchObject({ lattice: null, resolution: 256 });
  });
});

// ADR 0112: Siege has the lattice of the owner's run, 2048 × 2048 cells, with 4,194,304 agents. They need 596 to 764
// MiB, so only a browser with a memory hint of 8 GB (a budget of 1 GiB) holds them. Without a hint (512 MiB) or with
// 4 GB or less the scene runs on the largest grid shaped like the screen that fits, with as many agents per cell, and
// its dish is smaller on a screen that is not square. The rows: the windows 16:9, 16:10, 4:3, a square and a phone.
describe('the memory fit of the scene Siege', () => {
  const siege = presetById('siege');
  if (!siege) throw new Error('no preset siege');
  const windows = [canvas(1600, 900), canvas(), canvas(1600, 1200), canvas(1000, 1000), canvas(390, 844)];
  it.each([
    [
      'WebGPU',
      BYTES_PER_CELL,
      BYTES_PER_AGENT,
      { 4: [2048, 2048, 2048, 1536, 2048], 2: [1536, 1536, 1536, 1024, 2048], 1: [1024, 1024, 1024, 768, 1024] },
    ],
    [
      'WebGL2',
      BYTES_PER_CELL,
      BYTES_PER_AGENT_GL,
      { 4: [2048, 2048, 2048, 1536, 2048], 2: [1536, 1536, 1024, 1024, 1536], 1: [1024, 1024, 1024, 768, 1024] },
    ],
    [
      'WebGL2 without float blending',
      BYTES_PER_CELL_HALF_FLOAT,
      BYTES_PER_AGENT_GL,
      { 4: [2048, 2048, 1536, 1536, 2048], 2: [1536, 1536, 1024, 1024, 1536], 1: [1024, 1024, 768, 768, 1024] },
    ],
  ])(
    'holds the lattice on %s with 8 GB, and a grid shaped like the screen with less',
    async (_, cell, agent, small) => {
      const backend = new CpuBackend();
      backend.bytesPerCell = cell;
      backend.bytesPerAgent = agent;
      const fit = async (c: HTMLCanvasElement) => {
        const engine = await Engine.create(c, defaultSettings(), undefined, backend);
        const { lattice, resolution, density } = engine.fit(siege.settings());
        return { lattice, resolution, density };
      };
      vi.stubGlobal('navigator', { deviceMemory: 8 });
      for (const c of windows) expect((await fit(c)).lattice).toEqual([2048, 2048]);
      // No hint is a budget of 512 MiB, as with 4 GB.
      for (const [deviceMemory, sides] of [['none', small[4]] as const, ...Object.entries(small)]) {
        vi.stubGlobal('navigator', deviceMemory === 'none' ? {} : { deviceMemory: Number(deviceMemory) });
        for (const [i, c] of windows.entries())
          expect(await fit(c), `${deviceMemory} GB, ${String(c.width)} × ${String(c.height)}`).toEqual({
            lattice: null,
            resolution: sides[i],
            density: 1,
          });
      }
      vi.unstubAllGlobals();
    },
  );
});

// ADR 0055, decision 9, ADR 0057 and ADR 0060: the slime field and its picture hold 15 B per cell on both backends. The fit of
// the grid counts them in the extended model, with a Slime life time above 0 and with 0, so that the setting changes
// no grid.
describe('the memory fit of the slime field', () => {
  // Shrinking plasmodium from before it moved to Slime mold (ADR 0147).
  const jones = beforeMove('shrinking').settings(); // 300 × 300 cells, a dish with 45,000 agents
  const extended: Settings = { ...jones, model: 'extended' };
  const cells = 300 * 300;
  /** The most bytes per cell of the backend at which 300 × 300 cells still fit, with `extra` bytes more per cell. */
  const most = (extra: number) => Math.floor((memoryBudget() - 45_000 * BYTES_PER_AGENT) / cells) - extra;

  it('counts 15 B per cell in the extended model, whatever the life time, and none in the Jones model', async () => {
    expect([jones.model, jones.lattice, SLIME]).toEqual(['jones', [300, 300], 15]);
    for (const [what, settings, extra] of [
      ['the Jones model', jones, 0],
      ['the extended model', extended, SLIME],
      ['the extended model without slime', { ...extended, slimeLife: 0 }, SLIME],
      ['the extended model with the longest life time', { ...extended, slimeLife: 240 }, SLIME],
    ] as const)
      for (const [more, holds] of [
        [0, true],
        [1, false],
      ] as const) {
        const backend = new CpuBackend();
        backend.bytesPerCell = most(extra) + more;
        const engine = await Engine.create(canvas(1280, 720), settings, undefined, backend);
        const at = `${what}, ${most(extra) + more} B per cell`;
        expect(engine.settings.model, at).toBe(settings.model);
        expect(engine.settings.lattice, at).toEqual(holds ? [300, 300] : null);
      }
    expect(most(0)).toBe(most(SLIME) + 15);
  });

  it('keeps the simulation and its grid when the life time changes: no restart, no rebuild', async () => {
    const backend = new CpuBackend();
    backend.bytesPerCell = most(SLIME);
    const engine = await Engine.create(canvas(1280, 720), extended, undefined, backend);
    const [sim, restarts] = [engine.sim, engine.restarts];
    engine.frame(0, 3);
    for (const slimeLife of [0, 18, 240, 144]) {
      await engine.apply({ ...engine.settings, slimeLife });
      expect(engine.settings.slimeLife).toBe(slimeLife);
      expect(engine.settings.lattice).toEqual([300, 300]);
    }
    expect(engine.sim).toBe(sim);
    expect(engine.restarts).toBe(restarts);
    expect(engine.sim.step).toBe(3);
  });

  it('lowers the grid when a switch to the extended model adds the field to a grid that just fits', async () => {
    const backend = new CpuBackend();
    backend.bytesPerCell = most(0);
    const told: string[] = [];
    const engine = await Engine.create(canvas(1280, 720), jones, (m) => told.push(m), backend);
    expect([engine.settings.lattice, told.length]).toEqual([[300, 300], 0]);
    await engine.apply(extended);
    expect([engine.settings.model, engine.settings.lattice, told.length]).toEqual(['extended', null, 1]);
  });
});

// ADR 0055, decision 7: a brush paints slime. The edit list holds its strokes, as it holds food and walls, and the
// simulation holds the field. A reset clears every stamp, so the engine paints the slime of the list again after it.
// The CPU backend paints the field with the reference of the brush (slime-reference.ts), one stroke after another;
// slime.gpu.test.ts compares that reference with both GPU backends.
describe('painted slime', () => {
  /**
   * The Maze from before its move (ADR 0147): the extended model in a box of 512 × 320 cells, with walls, and without
   * colonies that take steps.
   */
  const mazeSettings = maze.settings();
  const stamps = (sim: CpuSim) => sim.slime ?? new Uint32Array(sim.width * sim.height);
  const stamped = (field: Uint32Array) => field.reduce((n, v) => n + (v === 0 ? 0 : 1), 0);
  /**
   * The field of a list on the grid of a simulation, one edit after another: its environment first, then what it does
   * with the field. Every stamp is the one of `step`.
   */
  function fieldOf(list: readonly EnvEdit[], sim: CpuSim, boundary: Boundary, step = 0) {
    const { width, height } = sim;
    const env = new Uint8Array(width * height * 4);
    const field = new Uint32Array(width * height);
    for (const e of list) {
      const stroke = strokeOn(e, width, height);
      if (!stroke) continue;
      paintReference(env, width, height, stroke, e.boundary);
      slimePaint({ width, height, boundary, env }, { model: 'extended' }, step, field, stroke);
    }
    return field;
  }
  /** A coat of slime across the middle of the Maze, over three of its walls, in the frame of the box. */
  const coat: EnvShape = { kind: 'slime', at: [-0.5, 0.02], to: [0.5, 0.02], r: 0.12 };

  it('of a scene is there after the reset of a load, with the stamp of step 0, before a colony takes a step', async () => {
    expect([mazeSettings.model, mazeSettings.boundary, mazeSettings.slimeLife]).toEqual(['extended', 'box', 144]);
    // The start layout Food places its colony with one step after the reset (seedAtFood()).
    const settings: Settings = { ...mazeSettings, layout: 'food' };
    const { engine, sim } = await engineWith(settings, [...mazeEnv, coat]);
    // The load paints the shapes, resets, and paints the slime again: the reset cleared it.
    const { calls } = sim();
    expect(calls.slice(calls.lastIndexOf('clear'))).toEqual([
      'clear',
      ...mazeEnv.map(() => 'paint'),
      'paint',
      'reset',
      'slime',
    ]);
    expect([sim().tools.length, sim().step]).toEqual([1, 1]);
    const field = stamps(sim());
    expect(field).toEqual(fieldOf(edits(engine), sim(), 'box'));
    expect(new Set(field)).toEqual(new Set([0, stampOf(0)]));
    // The coat is 320 cells long and 76.8 cells wide, less the cells of the walls that it crosses.
    const walls = [...field.keys()].filter((c) => (sim().env[c * 4] ?? 0) >= 128);
    const whole = fieldOf([fromShape(coat, 'box')], sim(), 'box');
    expect(stamped(whole)).toBeGreaterThan(28_000);
    expect(stamped(field)).toBeLessThan(stamped(whole) - 300);
    expect(walls.filter((c) => field[c] !== 0)).toEqual([]);
    expect(walls.filter((c) => whole[c] !== 0).length).toBe(stamped(whole) - stamped(field));

    // Five steps later a stroke of the tool has the stamp of the next step, the seventh, and the coat keeps its own.
    // The cell (256, 166) lies in the middle wall of the Maze.
    engine.frame(0, 5);
    engine.paint({ kind: 'slime', from: [60, 40], to: [90, 40], radius: 6 });
    engine.frame(0, 0);
    expect(sim().step).toBe(6);
    const at = (x: number, y: number) => stamps(sim())[y * 512 + x];
    expect([at(75, 40), at(300, 166), at(256, 166)]).toEqual([stampOf(6), stampOf(0), 0]);
    // A reset of the run: the reset clears every stamp, and both are slime of the age 0 at the start again.
    engine.reset();
    expect(stamps(sim())).toEqual(fieldOf(edits(engine), sim(), 'box'));
    expect([at(75, 40), at(300, 166), at(256, 166), sim().step]).toEqual([stampOf(0), stampOf(0), 0, 1]);
    expect(sim().calls.slice(-2)).toEqual(['reset', 'slime']);
    // A scene without painted slime paints nothing after its reset.
    const plain = await engineWith(settings, mazeEnv);
    expect(plain.sim().calls.at(-1)).toBe('reset');
    expect(plain.sim().slime).toBeUndefined();
  });

  it('is the field of the strokes in their order after a reset, on a new simulation and after the Jones model', async () => {
    const { engine, sim } = await engineWith(mazeSettings, mazeEnv);
    // Slime across walls of the Maze, a new wall and an erase over it, slime again over both, and food on it. A frame
    // after every stroke: the simulation paints one stroke after another.
    const strokes: Stroke[] = [
      { kind: 'slime', from: [100, 160], to: [400, 170], radius: 30 },
      { kind: 'wall', from: [200, 120], to: [200, 210], radius: 3 },
      { kind: 'erase', from: [150, 165], to: [260, 165], radius: 12 },
      { kind: 'slime', from: [180, 150], to: [230, 150], radius: 9 },
      { kind: 'food', from: [300, 165], to: [300, 165], radius: 6 },
      { kind: 'erase', from: [330, 100], to: [330, 240], radius: 5 },
      { kind: 'slime', from: [330, 170], to: [330, 170], radius: 4 },
    ];
    for (const stroke of strokes) {
      engine.paint(stroke);
      engine.frame(0, 0);
    }
    const inOrder = stamps(sim()).slice();
    expect(inOrder).toEqual(fieldOf(edits(engine), sim(), 'box'));
    expect(stamped(inOrder)).toBeGreaterThan(10_000);
    const at = (field: Uint32Array, x: number, y: number) => field[y * 512 + x];
    // Under the first erase and beside the second slime; on the new wall; on the erased part of the wall under the
    // second slime; under the second erase; on the last dab.
    expect([at(inOrder, 160, 172), at(inOrder, 200, 200), at(inOrder, 200, 158), at(inOrder, 330, 120)]).toEqual([
      0, 0, 1, 0,
    ]);
    expect(at(inOrder, 331, 171)).toBe(1);
    expect([sim().env[(200 * 512 + 200) * 4], sim().env[(158 * 512 + 200) * 4]]).toEqual([255, 0]);

    // A reset clears the field, and the engine paints the slime of the list against the walls of now.
    engine.reset();
    expect(stamps(sim())).toEqual(inOrder);
    // A new simulation paints every edit, resets, and paints the slime again.
    const old = sim();
    await engine.apply({ ...engine.settings, density: 0.3 });
    expect(sim()).not.toBe(old);
    expect(stamps(sim())).toEqual(inOrder);
    expect(sim().calls.slice(-2)).toEqual(['reset', 'slime']);

    // The Jones model has no slime: the field is gone, and strokes paint none. The strokes stay in the list.
    engine.frame(0, 4);
    const [same, restarts, list] = [sim(), engine.restarts, edits(engine).length];
    await engine.apply(toJones(engine.settings));
    expect([engine.settings.model, sim(), engine.restarts]).toEqual(['jones', same, restarts]);
    expect(sim().slime).toBeUndefined();
    engine.paint({ kind: 'slime', from: [60, 280], to: [120, 280], radius: 8 });
    engine.paint({ kind: 'erase', from: [100, 160], to: [140, 160], radius: 10 });
    engine.frame(0, 0);
    engine.reset();
    expect(sim().slime).toBeUndefined();
    expect(sim().calls.at(-1)).toBe('reset');
    expect(edits(engine).length).toBe(list + 2);
    // Back in the extended model, without a reset: the painted slime only, with the stamp of the current step.
    engine.frame(0, 3);
    const calls = sim().calls.length;
    await engine.apply({ ...engine.settings, model: 'extended' });
    expect([engine.settings.model, sim(), engine.restarts, sim().step]).toEqual(['extended', same, restarts + 1, 3]);
    expect(sim().calls.slice(calls)).toEqual(['slime']);
    const back = fieldOf(edits(engine), sim(), 'box', 3);
    expect(stamps(sim())).toEqual(back);
    expect(new Set(back)).toEqual(new Set([0, stampOf(3)]));
    // The strokes of the time in the Jones model are in it: the new slime, and the erase over the old one.
    expect([at(back, 90, 280), at(back, 110, 160), at(back, 380, 170)]).toEqual([stampOf(3), 0, stampOf(3)]);
  });

  it('leaves the list with an erase that the sweep deletes, and that erase still clears the slime of the colony', async () => {
    const { engine, sim } = await engineWith(mazeSettings, []);
    const cells = 512 * 320;
    /** The slime that a colony left everywhere, which the CPU backend cannot make: the test writes its stamps. */
    const colony = () => (sim().slime = new Uint32Array(cells).fill(stampOf(7)));
    colony();
    let calls = sim().calls.length;
    // An erase over no edit: the sweep deletes it in paint(), before a frame painted it.
    engine.paint({ kind: 'erase', from: [100, 100], to: [140, 100], radius: 8 });
    expect(edits(engine)).toEqual([]);
    // The simulation got it first: its cells hold no stamp.
    expect(sim().calls.slice(calls)).toEqual(['paint']);
    const cleared = cells - stamped(stamps(sim()));
    // A capsule of 40 by 16 cells with two half discs of radius 8.
    expect(Math.abs(cleared - (40 * 16 + Math.PI * 64))).toBeLessThan(12);
    expect([stamps(sim())[100 * 512 + 120], stamps(sim())[100 * 512 + 160]]).toEqual([0, stampOf(7)]);
    engine.frame(0, 0);
    expect(sim().calls.slice(calls)).toEqual(['paint']);

    // A wall and an erase over all of it, before a frame: both leave the list, and both cleared stamps first.
    colony();
    calls = sim().calls.length;
    engine.paint({ kind: 'wall', from: [300, 200], to: [340, 200], radius: 3 });
    engine.paint({ kind: 'erase', from: [300, 200], to: [340, 200], radius: 3 });
    expect(edits(engine)).toEqual([]);
    expect(sim().calls.slice(calls)).toEqual(['paint', 'paint']);
    expect(count(sim().env, 0)).toBe(0);
    expect([stamps(sim())[200 * 512 + 320], stamps(sim())[210 * 512 + 320]]).toEqual([0, stampOf(7)]);

    // Painted slime under an erase goes with it, and a later reset paints none.
    engine.paint({ kind: 'slime', from: [400, 60], to: [430, 60], radius: 6 });
    engine.frame(0, 0);
    expect(stamps(sim())[60 * 512 + 415]).toBe(stampOf(0));
    engine.paint({ kind: 'erase', from: [400, 60], to: [430, 60], radius: 6 });
    expect(edits(engine)).toEqual([]);
    expect(stamps(sim())[60 * 512 + 415]).toBe(0);
    engine.reset();
    expect(stamped(stamps(sim()))).toBe(0);
    expect(sim().calls.at(-1)).toBe('reset');

    // The Jones model has no field: an erase that clears no edit leaves the list without a paint, as before.
    const jones = await engineWith(toJones(mazeSettings), []);
    const before = jones.sim().calls.length;
    jones.engine.paint({ kind: 'erase', from: [100, 100], to: [140, 100], radius: 8 });
    expect(edits(jones.engine)).toEqual([]);
    jones.engine.frame(0, 0);
    expect(jones.sim().calls.length).toBe(before);
  });

  it('goes with Clear, the painted slime and the slime of the colony, and stays gone after a reset', async () => {
    const { engine, sim } = await engineWith(mazeSettings, [...mazeEnv, coat]);
    engine.paint({ kind: 'slime', from: [60, 40], to: [90, 40], radius: 6 });
    engine.frame(0, 0);
    const field = stamps(sim());
    // A cell that only the colony reached.
    field[300 * 512 + 20] = stampOf(4);
    expect(stamped(field)).toBeGreaterThan(20_000);
    engine.clearEnvironment();
    expect(stamped(stamps(sim()))).toBe(0);
    expect(edits(engine)).toEqual([]);
    engine.reset();
    expect(stamped(stamps(sim()))).toBe(0);
    expect(sim().calls.at(-1)).toBe('reset');
  });

  it('comes with a shared link, on the grid of the sender and on another grid', async () => {
    const c = canvas();
    const sender = await engineWith(mazeSettings, mazeEnv, c);
    const strokes: Stroke[] = [
      { kind: 'slime', from: [100, 160], to: [400, 170], radius: 30 },
      { kind: 'wall', from: [200, 120], to: [200, 210], radius: 3 },
      { kind: 'erase', from: [150, 165], to: [260, 165], radius: 12 },
      { kind: 'slime', from: [180, 150], to: [230, 150], radius: 9 },
      { kind: 'slime', from: [500, 300], to: [530, 330], radius: 14 }, // across the corner of the box
    ];
    for (const stroke of strokes) sender.engine.paint(stroke);
    sender.engine.frame(0, 0);
    const list = sender.engine.envList();
    expect(list.filter((e) => e.kind === 'slime')).toHaveLength(3);
    const { hash, dropped } = await encodeLink(sender.engine.settings, drawingOf(list, 'maze', mazeEnv, 'box', [0]));
    expect(dropped).toBe(false);
    const link = await decodeLink(hash);
    const d = link?.drawing;
    if (!link || !d) throw new Error('no drawing in the link');
    // The link holds the Slime life time, so the receiver has slime, and the strokes as they were recorded.
    expect([link.settings.model, link.settings.slimeLife]).toEqual(['extended', 144]);
    expect(d.strokes).toEqual(list.slice(mazeEnv.length));
    const rc = canvas();
    const receiver = await Engine.create(rc, link.settings, undefined, new CpuBackend());
    await receiver.load(
      link.settings,
      mazeEnv.filter((_, i) => d.shapes[i]),
      'box',
      d.strokes,
    );
    const field = () => stamps(instance(receiver.sim, CpuSim));
    expect(field()).toEqual(stamps(sender.sim()));
    expect(stamped(field())).toBeGreaterThan(10_000);
    // A square screen with a coarser grid for both.
    for (const x of [c, rc]) [x.width, x.height] = [1000, 1000];
    await sender.engine.apply({ ...sender.engine.settings, resolution: 256 });
    await receiver.apply({ ...receiver.settings, resolution: 256 });
    expect([receiver.sim.width, receiver.sim.height]).toEqual([256, 256]);
    expect(field()).toEqual(stamps(sender.sim()));
    expect(stamped(field())).toBeGreaterThan(2_000);
  });
});
