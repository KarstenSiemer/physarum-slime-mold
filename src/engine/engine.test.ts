import { describe, expect, it, vi } from 'vitest';
import { constrain, defaultSettings, type Settings } from '../model/params';
import { presetById } from '../model/presets';
import { CpuBackend, hold } from './cpu-backend';
import { joinedOn } from './joined';
import { Engine, MAX_IN_FLIGHT, SETTLE_FRAMES, type HeldTool } from './engine';
import { AgentToolKind, stepChance } from './pack';
import {
  BLOCK_BYTES_PER_CELL,
  diffusePlan,
  equilibrium,
  FLOW_BYTES_PER_CELL,
  FLUX_BYTES_PER_CELL,
  gridSize,
  JOINED_FLOW_BYTES_PER_CELL,
  memoryBudget,
  PAID_BYTES_PER_AGENT,
  SITE_BYTES_PER_CELL,
  TERRITORY_BYTES_PER_CELL,
  TUBES_BYTES_PER_CELL,
} from './sizing';
import type { Levels } from './types';

describe('gridSize', () => {
  it('puts the resolution on the long side', () => {
    expect(gridSize(1024, 2)).toEqual([1024, 512]);
    expect(gridSize(1024, 0.5)).toEqual([512, 1024]);
    expect(gridSize(1024, 1000)).toEqual([1024, 16]);
  });
});

describe('equilibrium', () => {
  it('is deposit × density / decay for one strain', () => {
    const s = defaultSettings();
    expect(equilibrium(s)).toBeCloseTo((5 * 1) / 0.1);
  });
});

describe('diffusePlan', () => {
  it('adds deposits on the first pass and decays on the last', () => {
    expect(diffusePlan(0)).toEqual([{ first: true, last: true, blur: false }]);
    expect(diffusePlan(1)).toEqual([{ first: true, last: true, blur: true }]);
    expect(diffusePlan(3).map((p) => [p.first, p.last])).toEqual([
      [true, false],
      [false, false],
      [false, true],
    ]);
  });
});

// How Engine.frame() hands a held tool to the steps it runs (ADR 0023). The CPU backend runs no agents; the calls of
// Sim.run() show what the GPU would get.
describe('agent tools held over frames', () => {
  const RATE = 2;
  const tool: HeldTool = { kind: AgentToolKind.inoculate, x: 10, y: 10, radius: 5, strain: 0, rate: RATE };

  async function start(patch: Partial<Settings>) {
    const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
    const engine = await Engine.create(
      canvas,
      { ...defaultSettings(), resolution: 256, ...patch },
      undefined,
      new CpuBackend(),
    );
    const runs: { steps: number; revive: number | undefined }[] = [];
    const run = engine.sim.run.bind(engine.sim);
    engine.sim.run = (steps, t) => {
      runs.push({ steps, revive: t?.revive });
      run(steps, t);
    };
    engine.frame(0, 0); // the frame before the press
    return { engine, runs };
  }

  /** Frames at `fps` from the first one after the press; the tool is held in those where `held` says so. */
  function frames(engine: Engine, fps: number, n: number, steps?: number, held = (_: number) => true, t = tool) {
    for (let k = 1; k <= n; k++) {
      if (held(k)) engine.agentTool(t);
      engine.frame((k * 1000) / fps, steps);
    }
  }

  it('gives every step of a frame its share of the frame time', async () => {
    const { engine, runs } = await start({});
    frames(engine, 60, 3, 4);
    expect(runs.map((r) => r.steps)).toEqual([4, 4, 4]);
    for (const r of runs) expect(r.revive).toBeCloseTo(stepChance(RATE, 1 / 60 / 4), 12);
  });

  it('passes the time of a frame without a step on to the next step', async () => {
    // 30 steps per second at 60 Hz: every other frame runs a step (budget.ts).
    const { engine, runs } = await start({ speed: 30 });
    frames(engine, 60, 6);
    expect(runs.map((r) => r.steps)).toEqual([1, 1, 1]);
    for (const r of runs) expect(r.revive).toBeCloseTo(stepChance(RATE, 2 / 60), 12);
  });

  it('runs 60 steps per second of a tool held while paused, at any frame rate', async () => {
    for (const [fps, perFrame] of [
      [120, [0, 1, 0, 1, 0, 1]],
      [60, [1, 1, 1, 1, 1, 1]],
      [30, [2, 2, 2, 2, 2, 2]],
    ] as const) {
      const { engine, runs } = await start({});
      engine.paused = true;
      const before = engine.sim.step;
      frames(engine, fps, 6);
      expect(engine.sim.step - before, `${fps} fps`).toBe(perFrame.reduce<number>((a, b) => a + b, 0));
      for (const r of runs) expect(r.revive, `${fps} fps`).toBeCloseTo(stepChance(RATE, 1 / 60), 12);
    }
  });

  // Idle: the app knows no dead agent of the strain (ui/state.svelte.ts deadLeft()). Steps would only move the paused
  // scene.
  it('runs no step for an idle tool held while paused, and keeps none of its time', async () => {
    const { engine, runs } = await start({});
    engine.paused = true;
    frames(engine, 60, 30, undefined, () => true, { ...tool, idle: true });
    expect(runs).toEqual([]);
    // A dead agent is known again: the next frame runs one step with the time of that frame only.
    engine.agentTool(tool);
    engine.frame((31 * 1000) / 60);
    expect(runs.map((r) => r.steps)).toEqual([1]);
    expect(runs[0]?.revive).toBeCloseTo(stepChance(RATE, 1 / 60), 12);
  });

  it('runs an idle tool held while running, and a forced step of it while paused', async () => {
    const { engine, runs } = await start({});
    frames(engine, 60, 3, 2, () => true, { ...tool, idle: true });
    expect(runs.map((r) => r.steps)).toEqual([2, 2, 2]);
    for (const r of runs) expect(r.revive).toBeCloseTo(stepChance(RATE, 1 / 60 / 2), 12);
    engine.paused = true;
    engine.agentTool({ ...tool, idle: true });
    engine.frame(4000 / 60, 1);
    expect(runs.map((r) => r.steps)).toEqual([2, 2, 2, 1]);
  });

  it('runs no step for a tool held while running when the speed asks for none, and forgets its time on release', async () => {
    const { engine, runs } = await start({ speed: 30 });
    // Held in the first frame only: the step of the second frame gets no tool.
    frames(engine, 60, 2, undefined, (k) => k === 1);
    expect(runs).toEqual([{ steps: 1, revive: undefined }]);
  });
});

// The scent view (ADR 0009, amendment 2026-11-11) draws over the picture and changes nothing in the simulation: no
// restart, no new simulation, and the parameters the GPU gets stay as they were (pack.test.ts).
describe('the scent view', () => {
  it('neither restarts nor rebuilds the simulation', async () => {
    const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
    const settings = { ...defaultSettings(), resolution: 256 };
    const engine = await Engine.create(canvas, settings, undefined, new CpuBackend());
    const [sim, restarts] = [engine.sim, engine.restarts];
    engine.frame(0, 3);
    await engine.apply({ ...settings, showScent: true });
    engine.frame(16, 3);
    await engine.apply({ ...settings, showScent: false });
    expect(engine.sim).toBe(sim);
    expect(engine.restarts).toBe(restarts);
    expect(engine.sim.step).toBe(6);
  });

  // The strand belongs to a run: a restart and a new simulation start the backend's levels anew (forget()), and while a
  // new simulation is built the old one's strand is none of the new one, so the legend explains no line of the old
  // run (ADR 0009, amendment 2026-11-12). The backend here reports a strand until it forgets it.
  it('reports the strand of the running simulation only', async () => {
    const backend = new CpuBackend();
    let strand = 7;
    backend.levels = () => ({ gain: 1, black: 0, strand });
    backend.forget = () => {
      strand = 0;
    };
    const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
    const settings = { ...defaultSettings(), resolution: 256 };
    const engine = await Engine.create(canvas, settings, undefined, backend);
    strand = 7; // measured on the new run
    expect(engine.levels().strand).toBe(7);
    engine.reset();
    expect(engine.levels().strand).toBe(0);
    strand = 7;
    const release = hold(backend);
    const rebuilt = engine.apply({ ...settings, resolution: 512 });
    expect(engine.busy).toBe(true);
    expect(engine.levels()).toEqual({ gain: 1, black: 0, strand: 0 }); // the old run's strand: none of the new one
    release();
    await rebuilt;
    expect(engine.levels().strand).toBe(0); // the new run has measured none yet
  });
  // A measurement of the levels waits in the backend. A restart or a rebuild in that time starts a new run, and the
  // answer is none of the new run. So the engine asks again for the run that it holds then (Engine.settle(), and
  // snapshot() for the levels of a PNG).
  describe('a measurement of the levels while a new run starts', () => {
    /** An engine on a backend whose measurements answer when the test says so. */
    async function measuring() {
      const backend = new CpuBackend();
      const asked: unknown[] = [];
      const answers: ((levels: Levels) => void)[] = [];
      backend.settle = (sim?: unknown) => {
        asked.push(sim);
        return new Promise<Levels>((resolve) => answers.push(resolve));
      };
      const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
      const settings = { ...defaultSettings(), resolution: 256 };
      const engine = await Engine.create(canvas, settings, undefined, backend);
      return { backend, engine, settings, asked, answers, first: engine.sim };
    }
    const turn = () => new Promise((resolve) => setTimeout(resolve, 0));
    const old: Levels = { gain: 1, black: 0, strand: 1 };
    const fresh: Levels = { gain: 2, black: 0, strand: 2 };

    it('asks again when the answer comes while a rebuild is still on its way', async () => {
      const { backend, engine, settings, asked, answers, first } = await measuring();
      const settled = engine.settle();
      await turn();
      expect(asked).toEqual([first]);
      // New settings need a new simulation. The backend answers for the first one while the new one is built.
      const release = hold(backend);
      const rebuilt = engine.apply({ ...settings, resolution: 512 });
      answers[0]?.(old);
      await turn();
      expect(asked.length).toBe(1);
      release();
      await rebuilt;
      await turn();
      expect(engine.sim).not.toBe(first);
      expect(asked).toEqual([first, engine.sim]);
      answers[1]?.(fresh);
      expect(await settled).toEqual(fresh);
    });

    it('asks again when the answer comes after a rebuild that has ended', async () => {
      const { engine, settings, asked, answers, first } = await measuring();
      const settled = engine.settle();
      await turn();
      // The whole rebuild runs while the backend measures: no rebuild is on its way when the answer comes.
      await engine.apply({ ...settings, resolution: 512 });
      expect(engine.busy).toBe(false);
      expect(engine.sim).not.toBe(first);
      answers[0]?.(old);
      await turn();
      expect(asked).toEqual([first, engine.sim]);
      answers[1]?.(fresh);
      expect(await settled).toEqual(fresh);
    });

    it('asks again when the run restarted during the measurement', async () => {
      const { engine, asked, answers, first } = await measuring();
      const settled = engine.settle();
      await turn();
      // A restart keeps the simulation and starts its run anew: the backend drops a measurement of the old run.
      engine.reset();
      answers[0]?.(old);
      await turn();
      expect(asked).toEqual([first, first]);
      answers[1]?.(fresh);
      expect(await settled).toEqual(fresh);
    });

    it('asks for a picture again when a new run started while the backend drew it', async () => {
      const { backend, engine, settings, first } = await measuring();
      const drawn: unknown[] = [];
      const pictures: ((image: ImageData) => void)[] = [];
      backend.capture = (sim?: unknown) => {
        drawn.push(sim);
        return new Promise<ImageData>((resolve) => pictures.push(resolve));
      };
      const [stale, right] = [{ width: 1 }, { width: 2 }] as unknown as [ImageData, ImageData];
      const captured = engine.capture();
      await turn();
      expect(drawn).toEqual([first]);
      // The backend waits, for example for the programs of the scent view. A whole rebuild runs in that time.
      await engine.apply({ ...settings, resolution: 512 });
      pictures[0]?.(stale);
      await turn();
      expect(drawn).toEqual([first, engine.sim]);
      // And the run restarts while the backend draws the second picture.
      engine.reset();
      pictures[1]?.(stale);
      await turn();
      expect(drawn).toEqual([first, engine.sim, engine.sim]);
      pictures[2]?.(right);
      expect(await captured).toBe(right);
    });

    it('fails when the rebuild failed while the backend measured', async () => {
      vi.stubGlobal('cancelAnimationFrame', () => undefined); // Engine.stop() in Node
      try {
        const { backend, engine, settings, asked, answers } = await measuring();
        const settled = engine.settle();
        await turn();
        // The next allocation fails: the engine stops, and it holds no simulation.
        backend.before = () => Promise.reject(new Error('no memory for the test'));
        await expect(engine.apply({ ...settings, resolution: 512 })).rejects.toThrow('no memory for the test');
        answers[0]?.(old);
        await expect(settled).rejects.toThrow('No simulation runs');
        // A later measurement fails at once: the backend gets no question about a simulation that is gone.
        await expect(engine.settle()).rejects.toThrow('No simulation runs');
        expect(asked.length).toBe(1);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('asks once when the run stays', async () => {
      const { engine, settings, asked, answers, first } = await measuring();
      const settled = engine.settle();
      await turn();
      // Settings of the view need no new run.
      await engine.apply({ ...settings, showScent: true });
      answers[0]?.(old);
      expect(await settled).toEqual(old);
      expect(asked).toEqual([first]);
    });

    // A backend measures the white level of each strain only for settings that need it (Balance strains, ADR 0113).
    // Before the first frame with new settings only this argument tells it so.
    it('hands the settings of the moment to the backend, for settle() and for a PNG', async () => {
      const png = {} as Blob;
      class Canvas {
        getContext() {
          return null;
        }
        convertToBlob() {
          return Promise.resolve(png);
        }
      }
      vi.stubGlobal('OffscreenCanvas', Canvas); // Node has none
      try {
        const { backend, engine, settings } = await measuring();
        const settle = vi.spyOn(backend, 'settle').mockResolvedValue(fresh);
        const measured = vi.spyOn(backend, 'measured').mockResolvedValue(fresh);
        vi.spyOn(backend, 'capture').mockResolvedValue({ width: 1, height: 1 } as ImageData);
        await engine.apply({ ...settings, balance: 1 });
        await engine.settle();
        expect(settle).toHaveBeenLastCalledWith(engine.sim, expect.objectContaining({ balance: 1 }));
        expect(await engine.snapshot()).toBe(png);
        expect(measured).toHaveBeenLastCalledWith(engine.sim, expect.objectContaining({ balance: 1 }));
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });
});

// The picture of the tubes (ADR 0034) changes the view only, as the scent view: no restart and no new simulation, and
// its switch does not change the grid that fits the memory.
describe('the picture of the tubes', () => {
  it('neither restarts nor rebuilds the simulation', async () => {
    const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
    const settings: Settings = { ...defaultSettings(), resolution: 256, model: 'extended', flow: true };
    const engine = await Engine.create(canvas, settings, undefined, new CpuBackend());
    const [sim, restarts] = [engine.sim, engine.restarts];
    engine.frame(0, 3);
    await engine.apply({ ...settings, showTubes: false });
    engine.frame(16, 3);
    await engine.apply({ ...settings, showTubes: true });
    expect(engine.sim).toBe(sim);
    expect(engine.restarts).toBe(restarts);
    expect(engine.sim.step).toBe(6);
  });

  // The map of the tiles of the picture is counted on the backend that holds one (ADR 0034, amendment of 2026-11-15):
  // 0.5625 B per cell on WebGL2, and here a backend with 64 B, so that a lattice that fits without them does not.
  it.each([0, 64])(
    'counts the memory of the picture with the flow, whatever the switch says, with a map of %i B per cell',
    async (map) => {
      const backend = new CpuBackend();
      backend.tubeMapBytesPerCell = map;
      const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
      const base: Settings = { ...defaultSettings(), resolution: 256, model: 'extended', flow: true, density: 0.001 };
      const engine = await Engine.create(canvas, base, undefined, backend);
      const perCell = backend.bytesPerCell + FLOW_BYTES_PER_CELL + SITE_BYTES_PER_CELL + TUBES_BYTES_PER_CELL + map;
      // The largest square lattice that would fit with 16 B less per cell, and the largest that fits with 16 B more.
      const [tooLarge, small] = [-16, 16].map((more) => Math.floor(Math.sqrt(memoryBudget() / (perCell + more))));
      for (const showTubes of [true, false]) {
        const fit = (side = 0) => engine.fit({ ...base, showTubes, lattice: [side, side] }).lattice;
        expect(fit(tooLarge), `the picture ${showTubes ? 'on' : 'off'}`).toBeNull();
        expect(fit(small), `the picture ${showTubes ? 'on' : 'off'}`).toEqual([small, small]);
      }
      // Without the flow the same lattice fits: the picture has no textures then.
      expect(engine.fit({ ...base, flow: false, lattice: [tooLarge ?? 0, tooLarge ?? 0] }).lattice).not.toBeNull();
    },
  );
});

describe('the memory of the repellent of slime (ADR 0134)', () => {
  it('counts 8 B per cell in the fit of the grid while slime repels', async () => {
    const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
    const off: Settings = { ...defaultSettings(), resolution: 256, model: 'extended', density: 0.001 };
    const engine = await Engine.create(canvas, off, undefined, new CpuBackend());
    const cells = 160 * 100;
    const at = (patch: Partial<Settings>) => engine.bytesOf({ ...off, lattice: [160, 100], ...patch });
    expect(at({ slimeRepels: 0.08 }) - at({})).toBe(8 * cells);
    expect(at({ slimeRepels: 0.08, slimeLife: 0 }) - at({})).toBe(0);
  });
});

// A backend without one agent per cell (WebGL2 without float blending) runs a link that asks for it with shared cells. Growth
// on the trail, which rests behind that switch, then runs, and with it the joined rules (ADR 0143).
describe('the memory of a link whose joined rules wake on a backend without one agent per cell', () => {
  const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
  const dish = presetById('living-dish')?.settings() ?? defaultSettings();
  const link: Settings = { ...dish, lattice: [160, 100], collisions: true };
  const cells = 160 * 100;
  const setUp = async () => {
    const backend = new CpuBackend();
    Object.defineProperty(backend, 'supportsCollisions', { value: false });
    return { backend, engine: await Engine.create(canvas, link, undefined, backend) };
  };

  it('counts the flow of the joined rules', async () => {
    expect(joinedOn(link)).toBe(false);
    const { engine } = await setUp();
    expect(joinedOn(engine.settings)).toBe(true);
    expect(engine.bytesOf(link)).toBe(engine.bytesOf(engine.settings));
    const more = JOINED_FLOW_BYTES_PER_CELL - FLOW_BYTES_PER_CELL + BLOCK_BYTES_PER_CELL;
    expect(engine.bytesOf(link) - engine.bytesOf({ ...link, trailGrowth: 0 })).toBe(more * cells);
  });

  it('takes the flux as the largest buffer, also without a Supply reach, and gives it the reach of the grid that fits', async () => {
    const { backend, engine } = await setUp();
    const bare = { ...link, supplyReach: 0 };
    backend.maxBufferBytes = FLUX_BYTES_PER_CELL * cells;
    expect(engine.fit(bare).lattice).toEqual([160, 100]);
    backend.maxBufferBytes--;
    const smaller = engine.fit(bare);
    expect(smaller.lattice).toBeNull();
    expect(joinedOn(smaller)).toBe(true);
    expect(smaller.supplyReach).toBe(constrain({ ...smaller, supplyReach: 0 }).supplyReach);
  });
});

describe('the memory of the sinks (ADR 0069)', () => {
  it('counts the bytes of the sinks of the backend for every strain while the rules of stage 4 run', async () => {
    const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
    const on: Settings = {
      ...defaultSettings(),
      resolution: 256,
      model: 'extended',
      flow: true,
      growth: true,
      collisions: true,
      territory: true,
      density: 0.001,
    };
    /** The largest square lattice that fits these settings on a backend with `perStrain` B of sinks per cell. */
    const largest = async (s: Settings, perStrain: number) => {
      const backend = new CpuBackend();
      backend.sinkBytesPerCell = perStrain;
      const engine = await Engine.create(canvas, s, undefined, backend);
      let [low, high] = [16, 8192];
      while (high - low > 1) {
        const side = Math.floor((low + high) / 2);
        if (engine.fit({ ...s, lattice: [side, side] }).lattice) low = side;
        else high = side;
      }
      return low;
    };
    expect(await largest(on, 64)).toBeLessThan(await largest(on, 0));
    // Without the rules the sinks take no memory.
    const off = { ...on, territory: false };
    expect(await largest(off, 64)).toBe(await largest(off, 0));
  });

  it('counts the bytes of the drift of the backend while the rules of stage 4 run (ADR 0075)', async () => {
    const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
    const on: Settings = {
      ...defaultSettings(),
      resolution: 256,
      model: 'extended',
      flow: true,
      growth: true,
      collisions: true,
      territory: true,
      density: 0.001,
    };
    /** The largest square lattice that fits these settings on a backend with `bytes` B of the drift per cell. */
    const largest = async (s: Settings, bytes: number) => {
      const backend = new CpuBackend();
      backend.driftBytesPerCell = bytes;
      const engine = await Engine.create(canvas, s, undefined, backend);
      let [low, high] = [16, 8192];
      while (high - low > 1) {
        const side = Math.floor((low + high) / 2);
        if (engine.fit({ ...s, lattice: [side, side] }).lattice) low = side;
        else high = side;
      }
      return low;
    };
    expect(await largest(on, 64)).toBeLessThan(await largest(on, 0));
    // Without the rules the drift takes no memory.
    const off = { ...on, territory: false };
    expect(await largest(off, 64)).toBe(await largest(off, 0));
  });

  it('counts the key of the births that the flux pays per agent while the rules run (ADR 0071)', async () => {
    const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
    // One agent per cell in a box: the bytes per agent count as much as bytes per cell.
    const on: Settings = {
      ...defaultSettings(),
      model: 'extended',
      boundary: 'box',
      flow: true,
      growth: true,
      collisions: true,
      territory: true,
      density: 1,
      capacity: 1,
      lattice: [256, 256],
    };
    /** The most bytes per cell of a backend without sinks at which the lattice of `s` still fits. */
    const most = async (s: Settings) => {
      const backend = new CpuBackend();
      backend.sinkBytesPerCell = 0;
      const engine = await Engine.create(canvas, s, undefined, backend);
      let [low, high] = [0, 2 ** 16];
      while (high - low > 1) {
        const mid = Math.floor((low + high) / 2);
        backend.bytesPerCell = mid;
        if (engine.fit(s).lattice) low = mid;
        else high = mid;
      }
      return low;
    };
    // The rules take the territory and the owners per cell, and the key per agent.
    const rules = (await most({ ...on, territory: false })) - (await most(on));
    expect(rules).toBe(TERRITORY_BYTES_PER_CELL + PAID_BYTES_PER_AGENT);
  });
});

// ADR 0026: beside a closed lattice nothing may happen. A tool there reaches no cell of the arena, so it is idle, and a
// paused hold runs no step. On a periodic lattice every place shows a cell of the grid.
describe('agent tools beside a lattice', () => {
  async function paused(id: string) {
    const p = presetById(id);
    if (!p) throw new Error(id);
    const engine = await Engine.create(
      { width: 1280, height: 720 } as HTMLCanvasElement,
      p.settings(),
      undefined,
      new CpuBackend(),
    );
    engine.paused = true;
    engine.frame(now, 0);
    return engine;
  }
  let now = 0; // the frame clock runs on across holds: a frame never goes back in time (budget.ts)
  const hold = (engine: Engine, kind: HeldTool['kind'], x: number, y: number, frames = 30) => {
    const before = engine.sim.step;
    for (let k = 1; k <= frames; k++) {
      engine.agentTool({ kind, x, y, radius: 6, strain: 0, rate: 1 });
      now += 1000 / 60;
      engine.frame(now);
    }
    return engine.sim.step - before;
  };

  it('runs no step while a tool is held on the free space beside a closed lattice, and runs them on it', async () => {
    for (const id of ['steiner', 'shrinking']) {
      const engine = await paused(id);
      const side = engine.sim.width;
      for (const kind of [AgentToolKind.cut, AgentToolKind.inoculate]) {
        // Left of the lattice, above it, and in its corner outside the dish.
        expect(hold(engine, kind, -20, side / 2), `${id} left`).toBe(0);
        expect(hold(engine, kind, side / 2, -30), `${id} above`).toBe(0);
        expect(hold(engine, kind, 3, 3), `${id} corner`).toBe(0);
        expect(hold(engine, kind, side / 2, side / 2), `${id} on it`).toBe(30);
      }
    }
  });

  it('runs the steps of a tool held on a copy of a periodic lattice', async () => {
    const engine = await paused('wound');
    expect(hold(engine, AgentToolKind.cut, -100, 150)).toBe(30);
    expect(hold(engine, AgentToolKind.cut, 450, -20)).toBe(30);
  });
});

// A frame draws only what is new (ADR 0028): paused, the canvas keeps its picture and the GPU stays idle.
describe('frames that show nothing new', () => {
  async function start(patch: Partial<Settings> = {}) {
    const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
    const backend = new CpuBackend();
    const engine = await Engine.create(canvas, { ...defaultSettings(), resolution: 256, ...patch }, undefined, backend);
    let t = 0;
    /** `n` frames of the loop, 1/60 s apart; returns how many of them drew. */
    const frames = (n = 1) => {
      const before = backend.draws;
      for (let k = 0; k < n; k++) engine.frame((t += 1000 / 60));
      return backend.draws - before;
    };
    /** Frames until none draws any more. */
    const rest = () => {
      frames(SETTLE_FRAMES);
      expect(frames(5), 'at rest').toBe(0);
    };
    return { engine, backend, canvas, frames, rest };
  }

  it('draws every frame while steps run, and counts every frame', async () => {
    const { engine, frames } = await start({ speed: 60 });
    expect(frames(40)).toBe(40);
    expect(engine.draws).toBe(40);
    expect(engine.frames).toBe(40);
  });

  it('stops after the frames that let the levels settle while paused, and still counts the frames', async () => {
    const { engine, frames } = await start();
    engine.paused = true;
    expect(frames(SETTLE_FRAMES + 20)).toBe(SETTLE_FRAMES);
    expect(engine.frames).toBe(SETTLE_FRAMES + 20);
    expect(engine.sim.step).toBe(0);
  });

  it('draws slow steps only: a frame without a step shows nothing new', async () => {
    // 6 steps per second at 60 Hz: one frame in 10 runs a step, and SETTLE_FRAMES frames draw after each.
    const { engine, frames } = await start({ speed: 6 });
    const drew = frames(600);
    expect(engine.sim.step).toBeGreaterThanOrEqual(58);
    expect(drew).toBe(600);
    // 1 step in 4 s: most frames draw nothing.
    const slow = await start({ speed: 0.25 });
    expect(slow.frames(600)).toBeLessThanOrEqual(3 * SETTLE_FRAMES);
  });

  // Every input of a picture: each one makes the next frame draw, and SETTLE_FRAMES frames in all.
  const stroke = {
    kind: 'food' as const,
    from: [20, 20] as [number, number],
    to: [30, 20] as [number, number],
    radius: 4,
  };
  const INPUTS: Record<string, (e: Engine, c: HTMLCanvasElement, b: CpuBackend) => void | Promise<void>> = {
    'a pan': (e) => {
      e.panBy(3, 0);
    },
    'a zoom': (e) => {
      e.zoomAt(80, 50, 1.25);
    },
    'a fitted view after the page set the canvas size again': (e) => {
      e.fitView();
    },
    'another canvas size': (e, c) => {
      c.width = 200;
    },
    'another style': (e) => e.apply({ ...e.settings, style: 'paper' }),
    'another colour': (e) =>
      e.apply({ ...e.settings, strains: e.settings.strains.map((s, i) => (i === 0 ? { ...s, color: '#123456' } : s)) }),
    'another exposure': (e) => e.apply({ ...e.settings, exposure: 0.5 }),
    'the scent view': (e) => e.apply({ ...e.settings, showScent: true }),
    'the picture of the tubes': (e) => e.apply({ ...e.settings, showTubes: false }),
    'a restart from another seed': (e) => e.apply({ ...e.settings, seed: e.settings.seed + 1 }),
    'another grid': (e) => e.apply({ ...e.settings, resolution: 512 }),
    'a stroke': (e) => {
      e.paint(stroke);
    },
    'a reset': (e) => {
      e.reset();
    },
    'a loaded scene': (e) => e.load({ ...e.settings }, []),
    'a call of invalidate()': (e) => {
      e.invalidate();
    },
    'levels that moved': (e, c, b) => {
      b.current = { gain: 1, black: 0.1, strand: 2 };
    },
    // Balance strains (ADR 0113): the white level of each strain changes the picture alone too.
    'white levels of the strains that moved': (e, c, b) => {
      b.current = { ...b.current, whites: [1, 0.5, 0, 0] };
    },
    'a step by hand': (e) => {
      e.frame(0, 1);
    },
  };
  it.each(Object.keys(INPUTS))('draws again after %s while paused', async (name) => {
    const { engine, backend, canvas, frames, rest } = await start();
    engine.paused = true;
    rest();
    const before = backend.draws;
    await INPUTS[name]?.(engine, canvas, backend);
    expect(frames(1), 'the next frame').toBe(1);
    frames(SETTLE_FRAMES + 10);
    // A step by hand is the first of these frames.
    expect(backend.draws - before).toBe(SETTLE_FRAMES);
  });

  it('draws again after a clear of the food, light and walls', async () => {
    const { engine, frames, rest } = await start();
    engine.paused = true;
    engine.paint(stroke);
    rest();
    engine.clearEnvironment();
    expect(frames(1)).toBe(1);
  });

  it('keeps the picture while the levels move less than a picture shows', async () => {
    const { engine, backend, frames, rest } = await start();
    engine.paused = true;
    backend.current = { gain: 1, black: 0.5, strand: 3, whites: [2, 1, 0, 0] };
    rest();
    backend.current = { gain: 1.0005, black: 0.5002, strand: 3.001, whites: [2.001, 1, 0, 0] };
    expect(frames(5)).toBe(0);
    backend.current = { ...backend.current, gain: 1.002 };
    expect(frames(1)).toBe(1);
    rest();
    backend.current = { ...backend.current, whites: [2.001, 1.01, 0, 0] };
    expect(frames(1)).toBe(1);
  });

  it('goes on drawing while a part of the picture is still being built', async () => {
    const { engine, backend, frames } = await start();
    engine.paused = true;
    backend.ready = false;
    expect(frames(3 * SETTLE_FRAMES)).toBe(3 * SETTLE_FRAMES);
    backend.ready = true;
    expect(frames(3 * SETTLE_FRAMES)).toBe(SETTLE_FRAMES);
  });

  it('draws the steps of a tool held while paused, and none for an idle tool', async () => {
    const { engine, frames, rest } = await start();
    engine.paused = true;
    rest();
    const tool: HeldTool = { kind: AgentToolKind.inoculate, x: 10, y: 10, radius: 5, strain: 0, rate: 1 };
    engine.agentTool(tool);
    expect(frames(1)).toBe(1);
    expect(engine.sim.step).toBe(1);
    rest();
    engine.agentTool({ ...tool, idle: true });
    expect(frames(1)).toBe(0);
  });
});

// The loop starts no frame while MAX_IN_FLIGHT frames are on the GPU (ADR 0028).
describe('frames in flight', () => {
  async function start() {
    const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
    const engine = await Engine.create(
      canvas,
      { ...defaultSettings(), resolution: 256, speed: 960 },
      undefined,
      new CpuBackend(),
    );
    // The GPU finishes a frame when the test says so.
    const finish: (() => void)[] = [];
    engine.sim.finish = () => new Promise<void>((r) => finish.push(r));
    /** The GPU finishes its oldest frame. */
    const done = async () => {
      finish.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    };
    return { engine, done };
  }

  it('starts no frame with two in flight, and the next one runs the steps of the time since the last', async () => {
    const { engine, done } = await start();
    expect(MAX_IN_FLIGHT).toBe(2);
    expect(engine.tick(0)).toBe(true);
    expect(engine.tick(10)).toBe(true);
    expect(engine.budget.pending).toBe(2);
    const [frames, step] = [engine.frames, engine.sim.step];
    engine.budget.steps = 8;
    expect(engine.tick(20), 'two in flight').toBe(false);
    expect(engine.tick(30), 'two in flight').toBe(false);
    expect([engine.frames, engine.sim.step, engine.budget.pending]).toEqual([frames, step, 2]);
    // Each turn that started no frame told the budget that the GPU is behind.
    expect(engine.budget.steps).toBe(4.5);
    await done();
    expect(engine.budget.pending).toBe(1);
    expect(engine.tick(40)).toBe(true);
    // 30 ms at 960 steps per second ask for 28.8 steps; the budget allows 4.5.
    expect(engine.sim.step - step).toBe(4);
    expect(engine.frames).toBe(frames + 1);
  });

  it('says that a stroke is not painted yet while the loop holds the frames back', async () => {
    const { engine, done } = await start();
    engine.tick(0);
    engine.tick(10);
    expect(engine.allPainted).toBe(true);
    engine.paint({ kind: 'food', from: [100, 100], to: [100, 100], radius: 5 });
    engine.tick(20);
    engine.tick(30);
    expect(engine.allPainted, 'two in flight').toBe(false);
    await done();
    engine.tick(40);
    expect(engine.allPainted).toBe(true);
  });

  it('runs a frame asked for by hand also with two in flight', async () => {
    const { engine } = await start();
    engine.tick(0);
    engine.tick(10);
    const step = engine.sim.step;
    engine.frame(20, 1);
    expect(engine.sim.step).toBe(step + 1);
    expect(engine.budget.pending).toBe(3);
  });

  it('holds no frame back for frames that drew nothing', async () => {
    const { engine } = await start();
    engine.paused = true;
    for (let k = 0; k < SETTLE_FRAMES + 50; k++) engine.frame(k * 10);
    const pending = engine.budget.pending;
    for (let k = 0; k < 20; k++) engine.frame(1000 + k * 10);
    expect(engine.budget.pending).toBe(pending);
  });
});

// The sort of the agents takes the place of one step in its frame (ADR 0028). The CPU backend has no sort: here a
// simulation that sorts before every 4th step stands in for the WebGPU one.
describe('the sort in a turn of its own', () => {
  async function start(speed: number) {
    const canvas = { width: 160, height: 100 } as HTMLCanvasElement;
    const engine = await Engine.create(
      canvas,
      { ...defaultSettings(), resolution: 256, speed },
      undefined,
      new CpuBackend(),
    );
    const sim = engine.sim;
    const log: string[] = [];
    let sortedFor = -1;
    const next = () => Math.ceil(sim.step / 4) * 4;
    sim.sortDue = (steps) => next() < sim.step + steps && next() !== sortedFor;
    sim.sortNow = () => {
      sortedFor = next();
      log.push(`sort ${sortedFor}`);
    };
    const run = sim.run.bind(sim);
    sim.run = (steps, t) => {
      log.push(`run ${steps}`);
      run(steps, t);
    };
    return { engine, log };
  }

  it('runs the sort and one step less in a frame whose steps hold the sort', async () => {
    // One step per frame at 60 Hz: the frame of the sort runs no step.
    const one = await start(60);
    for (let k = 0; k <= 10; k++) one.engine.frame((k * 1000) / 60);
    expect(one.log).toEqual([
      'sort 0',
      'run 1',
      'run 1',
      'run 1',
      'run 1',
      'sort 4',
      'run 1',
      'run 1',
      'run 1',
      'run 1',
    ]);
    // Three steps per frame (a budget of 3, and the GPU done between the frames): the frame of the sort runs two.
    const three = await start(180);
    for (let k = 0; k <= 6; k++) {
      three.engine.budget.steps = 3;
      three.engine.frame((k * 1000) / 60);
      await Promise.resolve();
      await Promise.resolve();
    }
    // Frame 0 has no time yet. Steps 0 to 2 with the sort of step 0, 2 to 4 with that of step 4, then 5 to 7, ...
    expect(three.log).toEqual([
      'sort 0',
      'run 2',
      'sort 4',
      'run 2',
      'run 3',
      'sort 8',
      'run 2',
      'run 3',
      'sort 12',
      'run 2',
    ]);
  });

  it('runs steps asked for by hand as asked, with the sort inside its step', async () => {
    const { engine, log } = await start(60);
    engine.frame(0, 6);
    engine.frame(16, 1);
    expect(log).toEqual(['run 6', 'run 1']);
  });

  it('leaves the steps of a tool held while paused as they are', async () => {
    const { engine, log } = await start(60);
    engine.paused = true;
    const tool: HeldTool = { kind: AgentToolKind.inoculate, x: 10, y: 10, radius: 5, strain: 0, rate: 1 };
    for (let k = 0; k <= 6; k++) {
      engine.agentTool(tool);
      engine.frame((k * 1000) / 60);
    }
    expect(log).toEqual(Array<string>(6).fill('run 1'));
  });

  it('leaves the sort inside its step when switched off, and where the backend has none', async () => {
    const { engine, log } = await start(60);
    engine.sortOwnTurn = false;
    for (let k = 0; k <= 6; k++) engine.frame((k * 1000) / 60);
    expect(log).toEqual(Array<string>(6).fill('run 1'));
    const plain = await Engine.create(
      { width: 160, height: 100 } as HTMLCanvasElement,
      defaultSettings(),
      undefined,
      new CpuBackend(),
    );
    for (let k = 0; k <= 6; k++) plain.frame((k * 1000) / 60);
    expect(plain.sim.step).toBe(6);
  });
});

// A new window size keeps what the user looks at (ADR 0123). Before, it fitted the view again and lost the zoom.
describe('a canvas that gets another size', () => {
  async function start() {
    const canvas = { width: 1600, height: 1000 } as HTMLCanvasElement;
    const engine = await Engine.create(canvas, { ...defaultSettings(), resolution: 256 }, undefined, new CpuBackend());
    const resize = (w: number, h: number) => {
      const [oldW, oldH] = [canvas.width, canvas.height];
      [canvas.width, canvas.height] = [w, h];
      engine.resized(oldW, oldH);
    };
    return { engine, resize };
  }

  it('fits a view again that the user never moved', async () => {
    const { engine, resize } = await start();
    const { scale } = engine.view;
    resize(800, 500);
    expect(engine.untouched).toBe(true);
    expect(engine.view.scale).toBeCloseTo(2 * scale, 5);
    resize(1600, 1000);
    expect(engine.view.scale).toBeCloseTo(scale, 5);
  });

  it('keeps the middle and the cells along the short side of a view that the user moved', async () => {
    const { engine, resize } = await start();
    engine.zoomAt(300, 200, 3);
    const { center, scale } = engine.view;
    expect(engine.untouched).toBe(false);
    resize(3840, 2160);
    expect(engine.view.center).toEqual(center);
    expect(engine.view.scale * 2160).toBeCloseTo(scale * 1000, 5);
    engine.refit(); // no way back to the fit: the user moved it
    expect(engine.view.center).toEqual(center);
    resize(1600, 1000);
    expect(engine.view.scale).toBeCloseTo(scale, 8);
  });
});

// ADR 0124.
describe('Full power and the largest number of agents', () => {
  const canvas = { width: 1600, height: 900 } as HTMLCanvasElement;
  /** Too large for the CPU: the simulation of the test holds a few cells. */
  const small = (backend: CpuBackend) => {
    const createSim = backend.createSim.bind(backend);
    backend.createSim = async (settings, width, height, agents) => {
      const sim = await createSim(settings, 16, 16, 16);
      return Object.assign(sim, { width, height, agents });
    };
    return backend;
  };
  const shared = (patch: Partial<Settings>): Settings => ({ ...defaultSettings(), collisions: false, ...patch });
  const rim: Settings = { ...(presetById('closed-rim')?.settings() ?? shared({})), lattice: [3840, 2160] };

  it('holds a grid with a cell for each pixel of 4K only with Full power, and says so', async () => {
    const said: string[] = [];
    const engine = await Engine.create(canvas, rim, (m) => said.push(m), small(new CpuBackend()));
    expect(engine.settings.lattice).toBeNull();
    expect(said).toEqual([
      expect.stringMatching(/^Without Full power the app cannot hold.*The switch is under Scene\.$/),
    ]);
    engine.fullPower = true;
    await engine.load(rim);
    expect([engine.sim.width, engine.sim.height, said.length]).toEqual([3840, 2160, 1]);
    // Off again: the next change fits the grid to the smaller budget.
    engine.fullPower = false;
    await engine.apply(rim);
    expect([engine.settings.lattice, said.length]).toEqual([null, 2]);
    await engine.apply({ ...rim, lattice: null, resolution: 4096 });
    expect(said[2]).toMatch(
      /^Lowered the grid to \d+ cells: without Full power, under Scene, the app cannot hold more\.$/,
    );
  });

  it('names no way out that Full power does not have', async () => {
    const said: string[] = [];
    const lattice: [number, number] = [4096, 4096];
    const flow = { ...(presetById('three-networks')?.settings() ?? shared({})), lattice };
    const engine = await Engine.create(canvas, flow, (m) => said.push(m), small(new CpuBackend()));
    expect(said).toEqual([expect.stringMatching(/cells on the long side\.$/)]);
    said.length = 0;
    engine.fullPower = true;
    await engine.load(flow);
    expect(said).toEqual([expect.stringMatching(/^This device cannot hold.*cells on the long side\.$/)]);
  });

  it('says when the backend runs fewer agents than the settings ask for', async () => {
    const said: string[] = [];
    const onCut = (m: string) => said.push(m);
    const cut = shared({ lattice: [3072, 2048], density: 4 });
    const engine = await Engine.create(canvas, cut, undefined, small(new CpuBackend()), { fullPower: true, onCut });
    expect(engine.sim.agents).toBe(2 ** 24);
    const sentence = 'This scene asks for 25.2 million agents. The app runs 16.8 million, its largest number.';
    expect(said).toEqual([sentence]);
    // A load without a new simulation says it too; a grid that holds them all says nothing.
    await engine.load(cut);
    expect(said).toEqual([sentence, sentence]);
    await engine.apply({ ...cut, density: 2 });
    expect(said).toHaveLength(2);

    const gl = Object.assign(small(new CpuBackend()), { kind: 'webgl2', maxAgents: 2 ** 22 });
    said.length = 0;
    await Engine.create(canvas, shared({ lattice: [1536, 960], density: 3 }), undefined, gl, { onCut });
    expect(said).toEqual(['This scene asks for 4.4 million agents. Without WebGPU the app runs at most 4.2 million.']);
    said.length = 0;
    const colony: Settings = {
      ...(presetById('three-networks')?.settings() ?? shared({})),
      flow: false,
      boundary: 'box',
      lattice: [2560, 2048],
      capacity: 1,
      density: 0.01,
    };
    await Engine.create(canvas, colony, undefined, gl, { fullPower: true, onCut });
    expect(said).toEqual([
      'This scene asks for room for 5.2 million agents. Without WebGPU the app has room for at most 4.2 million.',
    ]);
  });
});
