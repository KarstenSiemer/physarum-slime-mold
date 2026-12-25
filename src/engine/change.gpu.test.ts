// The memory over many changes of the scene (ADR 0126): the show without end runs for hours, so each change must give back
// what the scene before it took. WebGL2 has a count of its own (gl/sim.gpu.test.ts).
import { afterEach, expect, it, vi } from 'vitest';
import type { Settings } from '../model/params';
import { presetById } from '../model/presets';
import { Engine } from './engine';
import { WebGpuBackend } from './webgpu';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Counts the buffers and textures that are made and not destroyed, and the bytes of the buffers. */
function counted() {
  const held = { buffers: 0, textures: 0, bytes: 0 };
  const watch = (made: GPUBuffer | GPUTexture, kind: 'buffers' | 'textures', bytes: number) => {
    const destroy = made.destroy.bind(made);
    let left = false;
    held[kind]++;
    held.bytes += bytes;
    made.destroy = () => {
      if (!left) {
        held[kind]--;
        held.bytes -= bytes;
      }
      left = true;
      destroy();
    };
  };
  /* eslint-disable-next-line @typescript-eslint/unbound-method -- each call below gives its device */
  const { createBuffer, createTexture } = GPUDevice.prototype;
  vi.spyOn(GPUDevice.prototype, 'createBuffer').mockImplementation(function (this: GPUDevice, d) {
    const buffer = createBuffer.call(this, d);
    watch(buffer, 'buffers', buffer.size);
    return buffer;
  });
  vi.spyOn(GPUDevice.prototype, 'createTexture').mockImplementation(function (this: GPUDevice, d) {
    const texture = createTexture.call(this, d);
    watch(texture, 'textures', 0);
    return texture;
  });
  return held;
}

/**
 * Scenes with different rules and grids, each on a small grid. All the time of this test goes into the first round, which
 * builds the passes: SwiftShader needs over a minute for the picture of the Maze alone. So the Maze runs without its
 * looks. The show with all looks was counted by hand (ADR 0126).
 */
const SCENES: [string, Partial<Settings>][] = [
  ['closed-rim', { lattice: [160, 90] }],
  ['maze', { resolution: 256, showSlime: false, showTubes: false, showFront: false }],
  ['siege', { lattice: [128, 128] }],
  ['two-of-three', {}],
];

it('holds the same buffers and textures after each round of scenes', async () => {
  const held = counted();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [320, 180];
  const backend = await WebGpuBackend.create(canvas);
  const scene = (i: number) => {
    const [id, patch] = SCENES[i % SCENES.length] ?? ['maze', {}];
    const p = presetById(id);
    if (!p) throw new Error(`no scene ${id}`);
    return [{ ...p.settings(), ...patch }, p.env ?? []] as const;
  };
  const engine = await Engine.create(canvas, scene(0)[0], undefined, backend);
  const rounds: (typeof held)[] = [];
  for (let i = 0; i < 4 * SCENES.length; i++) {
    await engine.load(...scene(i));
    // Until each part of the picture is there: a pass that comes late brings its textures late.
    do {
      await engine.prepared();
      engine.frame(0, 2);
      await new Promise((next) => setTimeout(next)); // a pass comes in a task of its own
    } while (!engine.whole);
    await engine.settle();
    engine.frame(60, 1);
    await engine.sim.finish();
    if (i % SCENES.length === SCENES.length - 1) rounds.push({ ...held });
  }
  // The first round builds what all scenes share.
  expect(rounds[1]?.buffers).toBeGreaterThan(5);
  expect(rounds.slice(2)).toEqual([rounds[1], rounds[1]]);
  engine.destroy();
}, 480_000);
