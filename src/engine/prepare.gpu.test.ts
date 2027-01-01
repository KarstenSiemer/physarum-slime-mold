// ADR 0105: an engine with `prepare` builds the passes of the steps and of the picture beside the frames, and holds the
// steps back until they are built. It asks for the picture first, and a frame shows the dish before the first step. The
// steps and frames after that build nothing more. A build at the first use blocked a start of the app for seconds.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { beforeMove } from '../model/before';
import { defaultSettings } from '../model/params';
import { presetById, type Preset } from '../model/presets';
import { Engine } from './engine';
import { WebGl2Backend } from './gl/backend';
import type { Backend } from './types';
import { WebGpuBackend } from './webgpu';

const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};

/**
 * The default settings (no scene, ''), the start of the app (living-dish, the joined rules) and scenes with
 * other passes: Three strains, which senses first, walls, the territories of stage 4, the slime field, growth and the joined rules with walls. The Maze
 * and Slime everywhere moved to Slime mold (ADR 0147), so `before` is their version on Extended, which has the passes
 * of this list. The Y-maze of today stands for the scenes that moved: the joined rules with walls and old slime.
 */
const SCENES: [name: string, scene: () => Preset | undefined][] = [
  ['', () => undefined],
  ['maze before', () => beforeMove('maze')],
  ['rival-networks', () => presetById('rival-networks')],
  ['slime-everywhere before', () => beforeMove('slime-everywhere')],
  ['crown', () => presetById('crown')],
  ['three-networks', () => presetById('three-networks')],
  ['living-dish', () => presetById('living-dish')],
  ['y-maze', () => presetById('y-maze')],
];

/** Steps after the start: more than the 32 steps between two sorts of the agents and some growth and shrink rounds. */
const STEPS = 40;

/**
 * A fresh device builds every pass of a scene. On SwiftShader in CI that is the whole time of a test: on WebGPU
 * Three strains took 112 s and the crown more than 120 s (2026-12-20), so the limit is 300 s.
 */
const LIMIT = 300_000;

/** The passes that a paint of the scene still builds at their first use, blocking (ADR 0105, Consequences). */
const AT_PAINT = ['compute outline', 'compute paintSlime'];

/** The mean difference of two pictures over their colour channels, in levels of 255. */
function meanDiff(a: ImageData, b: ImageData): number {
  let sum = 0;
  for (let i = 0; i < a.data.length; i++) if (i % 4 !== 3) sum += Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0));
  return sum / ((a.data.length / 4) * 3);
}

const engines: Engine[] = [];
afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
});

describe.each(Object.entries(BACKENDS))('%s: the passes before the first step', (kind, create) => {
  it.each(SCENES)(
    'a prepared start of %s builds nothing in its steps and frames (ADR 0105)',
    async (name, scene) => {
      const p = scene();
      if (name && !p) throw new Error(`no preset ${name}`);
      // A lattice ignores the resolution: without it every scene runs on a small grid shaped like the screen.
      const settings = { ...(p?.settings() ?? defaultSettings()), seed: 5, resolution: 256, lattice: null };
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [320, 180];
      // A backend of its own: its device or context has built nothing yet.
      const backend = await create(canvas);

      // Every build from the start of the engine on, in the order of the asks (the call order of vitest counts across
      // all spies).
      let asks: () => string[];
      if (backend instanceof WebGpuBackend) {
        const { device } = backend.gpu;
        const entry = (d: GPUComputePipelineDescriptor | GPURenderPipelineDescriptor) =>
          'compute' in d ? (d.compute.entryPoint ?? '') : (d.fragment?.entryPoint ?? '');
        const spies = {
          compute: vi.spyOn(device, 'createComputePipeline'),
          render: vi.spyOn(device, 'createRenderPipeline'),
          'compute async': vi.spyOn(device, 'createComputePipelineAsync'),
          'render async': vi.spyOn(device, 'createRenderPipelineAsync'),
        };
        asks = () =>
          Object.entries(spies)
            .flatMap(([name, spy]) =>
              spy.mock.calls.map(([d], i) => [spy.mock.invocationCallOrder[i] ?? 0, `${name} ${entry(d)}`] as const),
            )
            .sort(([a], [b]) => a - b)
            .map(([, ask]) => ask);
      } else {
        const gl = canvas.getContext('webgl2');
        if (!gl) throw new Error('no WebGL2 context');
        const sources = vi.spyOn(gl, 'shaderSource');
        asks = () => sources.mock.calls.map(([, s]) => s.split('\n').find((l) => l.startsWith('#define')) ?? s);
      }
      // The steps at which a frame drew the dish: on WebGPU a frame takes the texture of the canvas only when it draws,
      // and on WebGL2 a draw that drew more than nothing. During the build the frames draw nothing here, as on a device
      // that builds the base of the picture last: the steps must then still wait for a frame that draws the dish.
      const shown: number[] = [];
      const made: { engine?: Engine } = {};
      const hidden = { now: true };
      const context = canvas.getContext(kind === 'webgpu' ? 'webgpu' : 'webgl2');
      if (context instanceof GPUCanvasContext) {
        const texture = context.getCurrentTexture.bind(context);
        vi.spyOn(context, 'getCurrentTexture').mockImplementation(() => {
          shown.push(made.engine?.sim.step ?? -1);
          return texture();
        });
      }
      const draw = backend.draw.bind(backend);
      vi.spyOn(backend, 'draw').mockImplementation((sim, s, view, measure) => {
        if (hidden.now) return 'none';
        const drawn = draw(sim, s, view, measure);
        if (kind !== 'webgpu' && drawn !== 'none') shown.push(sim.step);
        return drawn;
      });

      const engine = await Engine.create(canvas, settings, undefined, backend, { prepare: true });
      made.engine = engine;
      engines.push(engine);
      await engine.load(settings, p?.env ?? []);
      // The frames draw while the passes are built, and run no step.
      const build = { done: false };
      void engine.prepared().then(() => (build.done = true));
      while (!build.done) {
        engine.frame(performance.now());
        expect(engine.sim.step).toBe(0);
        await new Promise((r) => setTimeout(r, 4));
      }
      hidden.now = false;
      expect(shown, `${kind}: no frame drew during the build`).toEqual([]);
      // The first frame after the build stands for a long interval, so the budget gives it steps (budget.ts). It draws
      // the dish and runs none of them. A sort in a turn of its own would take the one step of the budget.
      engine.sortOwnTurn = false;
      engine.frame(performance.now() + 100);
      expect(shown[0], `${kind}: a frame before the first step`).toBe(0);
      expect(engine.sim.step, `${kind}: no step before the dish shows`).toBe(0);

      // The seed at the food, then the steps, each with its frame. On WebGL2 the first frame that drew started the
      // build of the rest of the picture.
      const before = asks().length;
      engine.frame(performance.now());
      for (let i = 0; i < STEPS; i++) engine.frame(performance.now(), 1);
      await engine.sim.finish();
      const all = asks();
      vi.restoreAllMocks();
      expect(engine.sim.step, kind).toBeGreaterThanOrEqual(STEPS);
      expect(all.slice(before), `${kind}: builds in the steps`).toEqual([]);
      if (kind !== 'webgpu') return;
      // The start asks for the render pass of the picture before the passes of the steps (the agents' `advance`).
      const [picture, agents] = [all.indexOf('render async fs'), all.indexOf('compute async advance')];
      expect(picture, `${kind}: the render pass`).toBeGreaterThanOrEqual(0);
      expect(agents, `${kind}: the agent passes`).toBeGreaterThan(picture);
      // Blocking builds at the start: only the passes of a paint, at the paint of the scene (ADR 0049): the outline
      // pass of a stroke, and the brush of the slime in a scene that paints slime.
      const blocking = all.filter((a) => !a.includes(' async ') && !AT_PAINT.includes(a));
      expect(blocking, `${kind}: blocking builds at the start`).toEqual([]);
    },
    LIMIT,
  );
});

// ADR 0105, decision 7: an export draws the view as it was asked. The engine changes its view in place (zoomAt()), and
// a zoom out during the wait of an export asked for the coarse map of the trail, which the wait had not built: the
// export threw on WebGPU.
describe.each(Object.entries(BACKENDS))('%s: a zoom during an export (ADR 0105)', (kind, create) => {
  it('draws the view as it was asked', async () => {
    const settings = { ...defaultSettings(), seed: 5, resolution: 256, lattice: null };
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [320, 180];
    // A backend of its own: it has built no coarse map of the trail yet.
    const engine = await Engine.create(canvas, settings, undefined, await create(canvas));
    engines.push(engine);
    // A network to look at.
    engine.frame(performance.now(), 60);
    await engine.sim.finish();
    // The frame starts a measurement of the levels, and capture() draws with the levels of the moment. A readback that
    // came between two captures changed the brightness of the picture by about 20 levels, so the levels come first.
    await engine.settle();
    const scale = engine.view.scale;
    const shot = engine.capture();
    // Out by 8: the view now reads a coarse map of the trail.
    engine.zoomAt(160, 90, 1 / 8);
    expect(engine.view.scale, kind).toBeGreaterThanOrEqual(2 * Math.max(1, scale));
    const exported = await shot;
    const out = await engine.capture();
    engine.zoomAt(160, 90, 8);
    expect(engine.view.scale, kind).toBeCloseTo(scale);
    const asked = await engine.capture();
    // The export shows the view as it was asked, not the view zoomed out. On WebGPU two exports of one state differ by
    // about 0.4 levels, the two views by about 80 (2026-12-21, M3 Pro).
    expect(meanDiff(exported, asked), kind).toBeLessThan(meanDiff(exported, out) / 4);
  });

  // The test above catches a backend that reads the view after a wait only while a program of the picture is still
  // built: on WebGL2 a fast driver can draw at once. The export of the app (Engine.snapshot) waits for the levels
  // first, so a zoom right after the click always lands in that wait.
  it('draws the view of the click when the levels are measured first', async () => {
    const settings = { ...defaultSettings(), seed: 5, resolution: 256, lattice: null };
    expect(settings.style, kind).not.toBe('agents');
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [320, 180];
    const engine = await Engine.create(canvas, settings, undefined, await create(canvas));
    engines.push(engine);
    engine.frame(performance.now(), 60);
    await engine.sim.finish();
    const scale = engine.view.scale;
    const shot = engine.snapshot();
    engine.zoomAt(160, 90, 1 / 8);
    const exported = await pixels(await shot);
    const out = await pixels(await engine.snapshot());
    engine.zoomAt(160, 90, 8);
    expect(engine.view.scale, kind).toBeCloseTo(scale);
    const asked = await pixels(await engine.snapshot());
    expect(meanDiff(exported, asked), kind).toBeLessThan(meanDiff(exported, out) / 4);
  });
});

/** The pixels of a PNG. */
async function pixels(png: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(png);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D context.');
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
}
