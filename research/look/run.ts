// Starts a scene in the real engine for the scripts of this folder, as the app starts it in a square window, and runs
// it to a step. The scripts run in a browser (research/vitest.config.ts).
import { commands } from 'vitest/browser';
import { Engine } from '../../src/engine/engine';
import { WebGl2Backend } from '../../src/engine/gl/backend';
import type { Backend, Levels, View } from '../../src/engine/types';
import { WebGpuBackend } from '../../src/engine/webgpu';
import type { Settings } from '../../src/model/params';
import { presetById } from '../../src/model/presets';

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;

/** A variable of the command, `VITE_LOOK_<name>`, or `other`. */
export const option = (name: string, other: string) => env[`VITE_LOOK_${name}`] ?? other;
/** A list in a variable. */
export const list = (name: string, other: string) => option(name, other).split(',').filter(Boolean);

/** The settings of the looks at the values that draw the picture of before ADR 0113, and the bloom of before it. */
export const BEFORE: Partial<Settings> = { balance: 0, gelDepth: 1, clearGel: 0, fineTraces: 0, relief: 0 };

/** The looks of ADR 0113 without those of ADR 0116. */
export const PLAIN: Partial<Settings> = { fineTraces: 0, relief: 0 };

/** The bloom of a scene before ADR 0113, where the ADR changed it. */
export const BLOOM_BEFORE: Record<string, number> = { 'closed-rim': 1 };

export interface Run {
  engine: Engine;
  backend: Backend;
  scene: string;
  /** Runs to the step `n`. */
  to(n: number): Promise<void>;
  destroy(): void;
}

/** The style Agents only with one agent per cell: draws the tent of ADR 0114 in place of the light of ADR 0117, or not. */
export function tent(backend: Backend, on: boolean) {
  const parts = backend as unknown as { renderer?: { traces: boolean }; traces: boolean };
  (parts.renderer ?? parts).traces = !on;
}

/** The scene `id`, seed 1, in a square canvas of `side` pixels, or in one of `side[0]` × `side[1]`, at step 0. */
export async function start(
  id: string,
  side: number | readonly [number, number],
  kind = 'webgpu',
  patch: Partial<Settings> = {},
): Promise<Run> {
  const preset = presetById(id);
  if (!preset) throw new Error(`no scene ${id}`);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = typeof side === 'number' ? [side, side] : side;
  const backend: Backend = kind === 'webgpu' ? await WebGpuBackend.create(canvas) : WebGl2Backend.create(canvas);
  const settings: Settings = { ...preset.settings(), seed: 1, ...patch };
  const engine = await Engine.create(canvas, settings, undefined, backend);
  await engine.load(settings, preset.env ?? []);
  engine.fitView();
  return {
    engine,
    backend,
    scene: id,
    async to(n) {
      const { sim } = engine;
      while (sim.step < n) {
        // Short batches keep the queue of the GPU short.
        sim.run(Math.min(16, n - sim.step));
        await sim.finish();
      }
    },
    destroy() {
      engine.destroy();
      backend.destroy();
    },
  };
}

/** The levels measured for the state, with the white level of each strain. */
export async function levelsOf({ engine, backend }: Run): Promise<Levels> {
  return backend.settle(engine.sim, { ...engine.settings, balance: 1 });
}

/** Draws the settings `s` in the view, with these levels. */
export const picture = ({ engine, backend }: Run, s: Partial<Settings>, view: View, side: number, levels?: Levels) =>
  backend.capture(engine.sim, { ...engine.settings, ...s }, view, side, side, levels);

/** Writes a picture as PNG to research/look/out/. */
export async function savePng(name: string, img: ImageData) {
  const canvas = new OffscreenCanvas(img.width, img.height);
  canvas.getContext('2d')?.putImageData(img, 0, 0);
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  await commands.writeFile(`research/look/out/${name}.png`, btoa(text), 'base64');
}

/** Writes rows, one JSON object per line, to research/look/out/. */
export const saveRows = (name: string, rows: readonly object[]) =>
  commands.writeFile(`research/look/out/${name}.jsonl`, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

export const round = (x: number, digits = 3) => +x.toFixed(digits);
