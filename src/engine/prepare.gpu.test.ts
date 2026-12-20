// ADR 0105: an engine with `prepare` builds the passes of the steps and of the picture beside the frames, and holds the
// steps back until they are built. The steps and frames after that build nothing more. A build at the first use
// blocked a start of the app for seconds.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../model/params';
import { presetById } from '../model/presets';
import { Engine } from './engine';
import { WebGl2Backend } from './gl/backend';
import type { Backend } from './types';
import { WebGpuBackend } from './webgpu';

const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};

/**
 * The start of the app (no scene: the default settings) and scenes with other passes: walls, the territories of
 * stage 4, the slime field, growth, and a scene of Jones that senses first.
 */
const SCENES = ['', 'maze', 'rival-networks', 'slime-everywhere', 'crown', 'three-networks'];

/** Steps after the start: more than the 32 steps between two sorts of the agents and some growth and shrink rounds. */
const STEPS = 40;

/**
 * A fresh device builds every pass of a scene. On SwiftShader in CI that is the whole time of a test: on WebGPU the
 * start scene took 112 s and the crown more than 120 s (2026-12-20), so the limit is 300 s.
 */
const LIMIT = 300_000;

const engines: Engine[] = [];
afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
});

describe.each(Object.entries(BACKENDS))('%s: the passes before the first step', (kind, create) => {
  it.each(SCENES)(
    'a prepared start of %s builds nothing in its steps and frames (ADR 0105)',
    async (id) => {
      const p = id ? presetById(id) : undefined;
      if (id && !p) throw new Error(`no preset ${id}`);
      const settings = { ...(p?.settings() ?? defaultSettings()), seed: 5, resolution: 256 };
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [320, 180];
      // A backend of its own: its device or context has built nothing yet.
      const backend = await create(canvas);
      const engine = await Engine.create(canvas, settings, undefined, backend, { prepare: true });
      engines.push(engine);
      await engine.load(settings, p?.env ?? []);
      // The frames draw while the passes are built, and run no step.
      engine.frame(performance.now());
      expect(engine.sim.step).toBe(0);
      await engine.prepared();

      let builds: () => string[];
      if (backend instanceof WebGpuBackend) {
        const { device } = backend.gpu;
        const compute = vi.spyOn(device, 'createComputePipeline');
        const render = vi.spyOn(device, 'createRenderPipeline');
        builds = () => [
          ...compute.mock.calls.map(([d]) => `compute ${d.compute.entryPoint ?? ''}`),
          ...render.mock.calls.map(([d]) => `render ${d.fragment?.entryPoint ?? ''}`),
        ];
      } else {
        const gl = canvas.getContext('webgl2');
        if (!gl) throw new Error('no WebGL2 context');
        const sources = vi.spyOn(gl, 'shaderSource');
        builds = () => sources.mock.calls.map(([, s]) => s.split('\n').find((l) => l.startsWith('#define')) ?? s);
      }
      // The seed at the food, then the steps, each with its frame.
      engine.frame(performance.now());
      for (let i = 0; i < STEPS; i++) engine.frame(performance.now(), 1);
      await engine.sim.finish();
      vi.restoreAllMocks();
      expect(engine.sim.step, kind).toBeGreaterThanOrEqual(STEPS);
      expect(builds(), kind).toEqual([]);
    },
    LIMIT,
  );
});
