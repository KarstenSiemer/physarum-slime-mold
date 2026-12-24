// The light of the agents (ADR 0117, exposure-trace.ts) on both backends against its CPU reference, in Chromium with real
// GPU APIs (ADR 0010). The first tests drive the passes with agents of their own, so that agents die, are born and
// jump at a known step; the others draw with a real simulation.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { hexToLinear } from '../model/color';
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import { AgentLight, AgentTrace } from './agent-light';
import { TRACE, traceLight, tracePlaces, traceTarget, type TraceArena, type TracedAgent } from './exposure-trace';
import { GlAgentLight, GlTrace } from './gl/agent-light';
import { WebGl2Backend } from './gl/backend';
import { destroyTarget, type GL, readTarget, target, writeTarget } from './gl/gl';
import { type Programs, whenBuilt } from './gl/programs';
import { agentsPixel } from './look-reference';
import { BACKGROUND } from './render';
import type { Backend, Sim, View } from './types';
import { WebGpuBackend } from './webgpu';

const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};

type States = readonly (readonly TracedAgent[])[];
interface Sight {
  center: readonly [number, number];
  scale: number;
}

/** A half float as a number. */
function half(h: number): number {
  const [e, m] = [(h >> 10) & 31, h & 1023];
  const v = e === 0 ? m * 2 ** -24 : e === 31 ? Infinity : (1 + m / 1024) * 2 ** (e - 15);
  return h & 0x8000 ? -v : v;
}

/**
 * The light after the last of `states`, by the passes of `backend`: 4 lanes a pixel, from the top left. Only for a view
 * smaller than a periodic arena: lightAt() of the render pass repeats the arena. `start`: the steps before the first of
 * `states`.
 */
async function drawn(
  backend: Backend,
  states: States,
  a: TraceArena,
  view: Sight,
  canvas: [number, number],
  start = 0,
) {
  const slots = states[0]?.length ?? 0;
  const scene = { grid: [a.width, a.height], wrap: a.wrap, strains: a.strains } as const;
  const input = { canvas, view, slots, ...scene };
  // The target holds some pixels more on each side of the canvas.
  const [w, h] = traceTarget({ ...input, places: tracePlaces(slots), head: 0 });
  const cut = (full: Float32Array) => {
    const [x0, y0] = [(w - canvas[0]) / 2, (h - canvas[1]) / 2];
    const out = new Float32Array(canvas[0] * canvas[1] * 4);
    for (let y = 0; y < canvas[1]; y++) {
      const from = ((y + y0) * w + x0) * 4;
      out.set(full.subarray(from, from + canvas[0] * 4), y * canvas[0] * 4);
    }
    return out;
  };
  if (backend instanceof WebGpuBackend) {
    const { device } = backend.gpu;
    const agents = device.createBuffer({ size: slots * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const [trace, light] = [new AgentTrace(device, slots), new AgentLight(device)];
    await Promise.all([light.wait(), trace.made]);
    states.forEach((state, step) => {
      const data = new DataView(new ArrayBuffer(slots * 16));
      state.forEach((agent, id) => {
        // The sort moves agents between slots: here each step turns the order around.
        const at = 16 * (step % 2 === 0 ? id : slots - 1 - id);
        data.setFloat32(at, agent.x, true);
        data.setFloat32(at + 4, agent.y, true);
        data.setUint32(at + 12, agent.bits | (id << 3), true);
      });
      device.queue.writeBuffer(agents, 0, data);
      const enc = device.createCommandEncoder();
      trace.record(enc, agents, start + step, [Math.ceil(slots / 256), 1], scene);
      device.queue.submit([enc.finish()]);
    });
    const row = Math.ceil((w * 8) / 256) * 256;
    const copy = device.createBuffer({ size: row * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = device.createCommandEncoder();
    light.run(enc, trace, input);
    const { texture } = (light as unknown as { light: { texture: GPUTexture } }).light;
    enc.copyTextureToBuffer({ texture }, { buffer: copy, bytesPerRow: row }, [w, h]);
    device.queue.submit([enc.finish()]);
    await copy.mapAsync(GPUMapMode.READ);
    const bits = new Uint16Array(copy.getMappedRange());
    const out = Float32Array.from({ length: w * h * 4 }, (_, i) =>
      half(bits[Math.floor(i / (w * 4)) * (row / 2) + (i % (w * 4))] ?? 0),
    );
    for (const b of [agents, copy, trace, light]) b.destroy();
    return cut(out);
  }
  const { gl, prog } = backend as unknown as { gl: GL; prog: Programs };
  await whenBuilt(gl, [prog.later.light]);
  const programs = prog.later.light();
  const cols = slots > 4096 ? 1024 : 32;
  const rows = Math.ceil(slots / cols);
  const agents = target(gl, cols, rows, gl.RGBA32F);
  const [trace, light] = [new GlTrace(gl, programs.remember, slots, cols, rows), new GlAgentLight(gl)];
  states.forEach((state, step) => {
    const data = new Float32Array(cols * rows * 4);
    state.forEach((agent, id) => {
      data.set([agent.x, agent.y, 0, agent.bits], id * 4);
    });
    writeTarget(gl, agents, 0, 0, cols, rows, data);
    trace.record(agents.texture, start + step, scene);
  });
  const up = readTarget(gl, light.run(programs, trace, input));
  const out = new Float32Array(up.length);
  for (let y = 0; y < h; y++) out.set(up.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  destroyTarget(gl, agents);
  trace.destroy();
  light.destroy();
  return cut(out);
}

/** A lane of light as the byte that the picture shows of a white agent at an Exposure of 0. */
const byte = (light: number) => {
  const v = 1 - Math.exp(-light);
  return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
};

/** The farthest that two lights lie apart: in bytes of the picture, and as a share where there is much light. */
function apart(a: ArrayLike<number>, b: ArrayLike<number>) {
  let [bytes, share] = [0, 0];
  for (let i = 0; i < a.length; i++) {
    const [x, y] = [a[i] ?? 0, b[i] ?? 0];
    bytes = Math.max(bytes, Math.abs(byte(x) - byte(y)));
    if (y > 0.5) share = Math.max(share, Math.abs(x - y) / y);
  }
  return { bytes, share };
}

const [GW, GH] = [96, 64];

/**
 * Agents that walk for `steps` steps: some rest, a block of them is dense, some die, are born, and some die and are born
 * elsewhere within one step.
 */
function walk(steps: number, wrap: boolean): States {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const inside = (v: number, n: number) => (wrap ? ((v % n) + n) % n : Math.min(Math.max(v, 0.01), n - 0.01));
  const agents = Array.from({ length: 700 }, (_, i) => {
    const block = i < 256;
    return {
      x: block ? 40.5 + (i % 16) : rnd() * GW,
      y: block ? 20.5 + Math.floor(i / 16) : rnd() * GH,
      heading: rnd() * 7,
      bits: 4 | (block ? 0 : i % 3),
    };
  });
  return Array.from({ length: steps }, (_, step) =>
    agents.map((a, i) => {
      if (step > 0 && i >= 256) {
        a.heading += (rnd() - 0.5) * 1.2;
        if (i % 5 > 0) [a.x, a.y] = [inside(a.x + Math.cos(a.heading), GW), inside(a.y + Math.sin(a.heading), GH)];
        if (i % 7 === 0 && rnd() < 0.1) a.bits ^= 4;
        if (i % 11 === 0 && rnd() < 0.1) [a.x, a.y] = [rnd() * GW, rnd() * GH];
      }
      return { x: a.x, y: a.y, bits: a.bits };
    }),
  );
}

/** The bits of a living agent of strain 0, and of a dead one. */
const [ALIVE, DEAD] = [4, 0];

describe.each(Object.entries(BACKENDS))('the light of the agents on %s', (_, create) => {
  let backend: Backend;
  const live: Sim[] = [];
  beforeAll(async () => {
    backend = await create(document.createElement('canvas'));
  }, 600_000);
  afterEach(() => {
    for (const s of live.splice(0)) s.destroy();
  });
  afterAll(() => {
    backend.destroy();
  });

  it.each([
    ['a closed arena', false, [47.3, 28.8], [0.5, 1, 7.5, 16.5, 30]],
    // The view lies over the corner of the arena, where agents cross both edges.
    ['a periodic arena', true, [0.4, 63.1], [7.5, 16.5, 30]],
  ] as const)(
    'is that of the CPU reference in %s, also where agents die, are born and jump',
    async (_name, wrap, center, zooms) => {
      const a: TraceArena = { width: GW, height: GH, wrap, strains: [1, 1, 1].map((stepSize) => ({ stepSize })) };
      const states = walk(tracePlaces(700) + 3, wrap);
      for (const px of zooms) {
        const view: Sight = { center, scale: 1 / px };
        const canvas: [number, number] = [150, 110];
        const got = await drawn(backend, states, a, view, canvas);
        const want = traceLight(states, a, view, canvas);
        const d = apart(got, want);
        const name = `${String(px)} pixels per cell`;
        expect(want.filter((v) => v > 0.2).length, name).toBeGreaterThan(100);
        // Many small lights add up in half floats, and each sum rounds down: the light of a crowd falls short.
        expect(d.bytes, name).toBeLessThan(3);
        expect(d.share, name).toBeLessThan(0.08);
      }
    },
    120_000,
  );

  // Three networks holds 262,144 slots. With so many an agent keeps 8 places, or 5 in 6 layers at the limit, and two of
  // them share a point of the crowd.
  it.each([
    [2 ** 18, 8],
    [TRACE.slots, 5],
  ])(
    'is that of the CPU reference with %i slots',
    async (slots, places) => {
      expect(tracePlaces(slots)).toBe(places);
      const a: TraceArena = {
        width: GW,
        height: GH,
        wrap: false,
        strains: [1, 1, 1].map((stepSize) => ({ stepSize })),
      };
      // The agents of the other tests, spread over all slots to the last one. The other slots are dead.
      const dead: TracedAgent = { x: 0, y: 0, bits: DEAD };
      const states = walk(places + 3, false).map((few) => {
        const all = Array<TracedAgent>(slots).fill(dead);
        few.forEach((agent, i) => (all[slots - 1 - i * Math.floor(slots / few.length)] = agent));
        return all;
      });
      // Zoomed out several steps share a part of a line. Closer than 7.5 no line has more parts with so many slots.
      for (const px of [1.5, 7.5]) {
        const view: Sight = { center: [47.3, 28.8], scale: 1 / px };
        const got = await drawn(backend, states, a, view, [150, 110]);
        const want = traceLight(states, a, view, [150, 110]);
        const d = apart(got, want);
        const name = `${String(px)} pixels per cell`;
        expect(want.filter((v) => v > 0.2).length, name).toBeGreaterThan(100);
        expect(d.bytes, name).toBeLessThan(3);
        expect(d.share, name).toBeLessThan(0.08);
      }
    },
    120_000,
  );

  // The style can be chosen at any step, also at a pause: the memory then knows only the present places.
  it.each([0, 1, 1500])('is that of the CPU reference when its memory starts at step %i', async (start) => {
    const a: TraceArena = { width: GW, height: GH, wrap: false, strains: [1, 1, 1].map((stepSize) => ({ stepSize })) };
    const view: Sight = { center: [47.3, 28.8], scale: 1 / 7.5 };
    const lights: number[] = [];
    for (const steps of [1, 4]) {
      const states = walk(steps, false);
      const got = await drawn(backend, states, a, view, [150, 110], start);
      const d = apart(got, traceLight(states, a, view, [150, 110], start));
      expect(d.bytes, String(steps)).toBeLessThan(3);
      expect(d.share, String(steps)).toBeLessThan(0.08);
      lights.push(got.reduce((x, y) => x + y, 0));
    }
    // An agent that is new shows its dot, and one that counts as rested the light of its line too.
    const fresh = await drawn(backend, walk(1, false), a, view, [150, 110]);
    const whole = fresh.reduce((x, y) => x + y, 0);
    if (start === 0) expect(lights[0]).toBeCloseTo(whole, 3);
    else expect(lights[0]).toBeGreaterThan(whole * 1.02);
  });

  it('draws no line of an agent that is dead, new or was born elsewhere, and a line over the edge', async () => {
    const strains = [{ stepSize: 1 }];
    const at = (x: number, bits: number): TracedAgent => ({ x, y: 10.5, bits });
    const steps = 6;
    // One agent in a row of 40 cells, by its place at each step.
    const lit = async (path: (step: number) => TracedAgent, wrap = false) => {
      const states = Array.from({ length: steps }, (_, k) => [path(k)]);
      const a: TraceArena = { width: 40, height: 20, wrap, strains };
      const got = await drawn(backend, states, a, { center: [20, 10], scale: 1 / 10 }, [400, 200]);
      // The cells of the row that show light.
      const cells = [...Array(40).keys()].filter((c) => {
        let sum = 0;
        for (let x = c * 10; x < c * 10 + 10; x++) sum += got[(105 * 400 + x) * 4] ?? 0;
        return sum > 0.1;
      });
      return cells.join(' ');
    };
    // The first state counts as a rest. The line goes from there to the present place.
    expect(await lit((k) => at(20.5 + k, ALIVE))).toBe('20 21 22 23 24 25');
    expect(await lit((k) => at(20.5 + k, k === steps - 1 ? DEAD : ALIVE))).toBe('');
    // Dead, then alive at its last two places.
    expect(await lit((k) => at(20.5 + k, k < 4 ? DEAD : ALIVE))).toBe('24 25');
    // Died and was born 12 cells away within one step.
    expect(await lit((k) => at(k < 4 ? 8.5 + k : 20.5 + k, ALIVE))).toBe('24 25');
    expect(await lit((k) => at((37.5 + k) % 40, ALIVE), true)).toBe('0 1 2 37 38 39');
  }, 60_000);

  // ---- With a real simulation --------------------------------------------------------------------------------------

  const settings = (patch: Partial<Settings>): Settings => ({
    ...defaultSettings(),
    layout: 'mixed',
    model: 'jones',
    growth: false,
    seed: 7,
    bloom: 0,
    collisions: true,
    density: 0.12,
    strains: [defaultStrain(0), defaultStrain(1)],
    style: 'agents',
    ...patch,
  });
  const make = async (s: Settings, w = GW, h = GH) => {
    const sim = await backend.createSim(s, w, h, Math.round(w * h * s.density));
    live.push(sim);
    return sim;
  };
  const without = async <T>(draw: () => Promise<T>): Promise<T> => {
    const parts = backend as unknown as { renderer: { traces: boolean }; traces: boolean };
    const drawer = backend instanceof WebGpuBackend ? parts.renderer : parts;
    drawer.traces = false;
    try {
      return await draw();
    } finally {
      drawer.traces = true;
    }
  };
  const traceOf = (sim: Sim) => (sim as unknown as { trace?: { revision: number } }).trace;
  /** The textures that the light of the look holds beside the simulation. */
  const lightOf = () => {
    const parts = backend as unknown as { renderer?: { light?: AgentLight }; light?: GlAgentLight };
    const { maps, light } = ((parts.renderer ?? parts).light ?? {}) as unknown as { maps?: unknown; light?: unknown };
    return [maps, light].filter((x) => x !== undefined).length;
  };

  it('repeats a periodic arena in the picture as the CPU reference does', async (ctx) => {
    if (!backend.supportsCollisions) ctx.skip('WebGL2 without float blending has no collision mode');
    const s = settings({ boundary: 'wrap' });
    const sim = await make(s);
    const arena: TraceArena = { width: GW, height: GH, wrap: true, strains: s.strains };
    // The first frame starts the memory of the places.
    await backend.capture(sim, s, { center: [GW / 2, GH / 2], scale: 1 }, 32, 32);
    const states = [await sim.readAgents()];
    for (let k = 0; k < 18; k++) {
      sim.run(1);
      states.push(await sim.readAgents());
    }
    const colors = s.strains.map((x) => hexToLinear(x.color));
    // At whole pixels per cell a copy lies where the reference has it. 340 × 100 pixels: three arenas and a half beside
    // each other at 1 pixel per cell, and one that the canvas cuts at 2.
    for (const px of [1, 2])
      for (const center of [
        [GW / 2, GH / 2],
        [90.5, 3],
      ] as [number, number][]) {
        const view = { center, scale: 1 / px };
        const img = await backend.capture(sim, s, view, 340, 100);
        const want = traceLight(states, arena, view, [340, 100]);
        let [worst, lit] = [0, 0];
        for (let i = 0; i < 340 * 100; i++) {
          const rgb = agentsPixel([...want.subarray(i * 4, i * 4 + 4)], colors, hexToLinear(BACKGROUND.agents), 1);
          if (rgb[0] + rgb[1] + rgb[2] > 120) lit++;
          rgb.forEach((v, k) => (worst = Math.max(worst, Math.abs(v - (img.data[i * 4 + k] ?? 0)))));
        }
        expect(lit).toBeGreaterThan(1000);
        expect(worst, `${String(px)} pixels per cell around ${center.join(', ')}`).toBeLessThanOrEqual(3);
      }
  }, 120_000);

  it('holds the last places only while the look is on, and draws the tent of ADR 0114 above its slots', async (ctx) => {
    if (!backend.supportsCollisions) ctx.skip('WebGL2 without float blending has no collision mode');
    const view: View = { center: [GW / 2, GH / 2], scale: 0.5 };
    const s = settings({});
    const sim = await make(s);
    const shot = (x: Settings) => backend.capture(sim, x, view, 64, 64);
    for (const off of [{ style: 'gel' }, { collisions: false }] as const) {
      sim.update({ ...s, ...off });
      sim.run(2);
      await shot({ ...s, ...off });
      expect(traceOf(sim), JSON.stringify(off)).toBeUndefined();
      expect(lightOf(), JSON.stringify(off)).toBe(0);
      sim.update(s);
      await shot(s);
      expect(traceOf(sim)).toBeDefined();
      expect(lightOf()).toBe(2);
    }
    const [light, tent] = [await shot(s), await without(() => shot(s))];
    expect(Math.max(...light.data.map((v, i) => Math.abs(v - (tent.data[i] ?? 0))))).toBeGreaterThan(30);
    // More slots than the look allows.
    const crowd = await backend.createSim({ ...s, density: 0.4 }, 1024, 1024, TRACE.slots + 1);
    live.push(crowd);
    await backend.capture(crowd, { ...s, density: 0.4 }, view, 64, 64);
    expect(traceOf(crowd)).toBeUndefined();
  }, 120_000);

  it('draws a new simulation with its light from the first picture on', async (ctx) => {
    if (!backend.supportsCollisions) ctx.skip('WebGL2 without float blending has no collision mode');
    const view: View = { center: [GW / 2, GH / 2], scale: 0.5 };
    const s = settings({});
    // The passes are built for the first scene of the style.
    await backend.capture(await make(s), s, view, 64, 64);
    backend.forget();
    const sim = await make(s);
    let pictures = 0;
    for (let k = 0; k < 500 && pictures < 3; k++) {
      // Without a picture the canvas keeps the scene before. A picture without the memory is the tent, which flashes.
      if (backend.draw(sim, s, view, false) !== 'none') {
        pictures++;
        expect(traceOf(sim)?.revision).toBe(1);
      }
      await new Promise((r) => setTimeout(r, 2));
    }
    expect(pictures).toBe(3);
  }, 60_000);

  it('gives its memory back when the engine asks, and stays off until the settings leave the look', async (ctx) => {
    if (!backend.supportsCollisions) ctx.skip('WebGL2 without float blending has no collision mode');
    const view: View = { center: [GW / 2, GH / 2], scale: 0.5 };
    const s = settings({});
    const draw = async (x: Settings) => {
      const sim = await make(x);
      await backend.capture(sim, x, view, 64, 64);
      return [traceOf(sim) !== undefined, lightOf()];
    };
    expect(await draw(s)).toEqual([true, 2]);
    // Before a new simulation: the next picture makes it again.
    expect(backend.freeLook?.()).toBe(true);
    expect(lightOf()).toBe(0);
    expect(backend.freeLook?.(true)).toBe(false); // it holds none, so it was not in the way
    expect(await draw(s)).toEqual([true, 2]);
    expect(backend.freeLook?.(true)).toBe(true);
    backend.forget();
    expect(await draw(s)).toEqual([false, 0]);
    expect(await draw({ ...s, style: 'gel' })).toEqual([false, 0]);
    expect(await draw(s)).toEqual([true, 2]);
  }, 60_000);

  it('changes no byte of the simulation', async (ctx) => {
    if (!backend.supportsCollisions) ctx.skip('WebGL2 without float blending has no collision mode');
    const ends = await Promise.all(
      (['agents', 'gel'] as const).map(async (style) => {
        const s = settings({ style });
        const sim = await make(s);
        for (let k = 0; k < 6; k++) {
          await backend.capture(sim, s, { center: [GW / 2, GH / 2], scale: 1 }, 32, 32);
          sim.run(5);
        }
        expect(traceOf(sim) !== undefined).toBe(style === 'agents');
        return [await sim.readAgents(), await sim.readTrail()];
      }),
    );
    expect(ends[0]).toEqual(ends[1]);
  }, 120_000);

  it('draws the tent, and never asks for a smaller grid, when there is no memory for the light', async (ctx) => {
    if (!backend.supportsCollisions) ctx.skip('WebGL2 without float blending has no collision mode');
    const view: View = { center: [GW / 2, GH / 2], scale: 0.5 };
    const s = settings({});
    let asked = 0;
    backend.onOutOfMemory = () => asked++;
    // The memory of the places, then the textures of the light.
    for (const part of ['places', 'light'] as const) {
      const sim = await make(s);
      sim.run(3);
      const shot = async () => {
        const { data } = await backend.capture(sim, s, view, 64, 64);
        // Without the dither, which differs from frame to frame.
        return data;
      };
      const tent = await without(shot);
      const restore = noMemory(backend, part);
      try {
        const got = await shot();
        expect(Math.max(...got.map((v, i) => Math.abs(v - (tent[i] ?? 0)))), part).toBeLessThanOrEqual(2);
        // The simulation goes on.
        sim.run(2);
        expect(sim.step).toBe(5);
        expect((await sim.alive()).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
      } finally {
        restore();
      }
      backend.forget();
    }
    expect(asked).toBe(0);
    backend.onOutOfMemory = undefined;
  }, 120_000);
});

/** Lets every allocation of a part of the look fail as on a GPU without memory, until the returned call. */
function noMemory(backend: Backend, part: 'places' | 'light'): () => void {
  // The own methods stand before those of the prototype: without them the shipped ones are back.
  const over = <T extends object>(target: T, methods: Partial<T>) => {
    Object.assign(target, methods);
    return () => {
      for (const key of Object.keys(methods)) Reflect.deleteProperty(target, key);
    };
  };
  let failed = false;
  if (backend instanceof WebGpuBackend) {
    const { device } = backend.gpu;
    const own = GPUDevice.prototype;
    return over(device, {
      createBuffer: (d) => {
        failed ||= part === 'places' && d.usage === GPUBufferUsage.STORAGE;
        return own.createBuffer.call(device, d);
      },
      createTexture: (d) => {
        failed ||= part === 'light' && d.format === 'rgba16float';
        return own.createTexture.call(device, d);
      },
      popErrorScope: () => {
        const fails = failed;
        failed = false;
        const err = own.popErrorScope.call(device);
        return fails ? err.then(() => new GPUOutOfMemoryError('test')) : err;
      },
    });
  }
  const { gl } = backend as unknown as { gl: GL };
  const own = WebGL2RenderingContext.prototype;
  return over(gl, {
    texStorage2D: (target, levels, format, width, height) => {
      failed ||= format === (part === 'places' ? gl.RG32UI : gl.RGBA16F);
      own.texStorage2D.call(gl, target, levels, format, width, height);
    },
    getError: () => {
      const err = failed ? gl.OUT_OF_MEMORY : own.getError.call(gl);
      failed = false;
      return err;
    },
  });
}
