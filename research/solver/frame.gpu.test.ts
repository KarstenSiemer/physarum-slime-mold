// The time of a step and of a whole frame (one step and its picture) of a scene, in turns on one net. Run it on a quiet machine.
//   VITE_KIND=webgl2 VITE_SCENE=living-dish VITE_AT=6000,18000 npx vitest run --config research/solver/vitest.config.ts research/solver/frame.gpu.test.ts
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../src/engine/engine';
import { WebGl2Backend } from '../../src/engine/gl/backend';
import { WebGpuBackend } from '../../src/engine/webgpu';
import type { Settings } from '../../src/model/params';
import { presetById } from '../../src/model/presets';
const { append } = commands as unknown as { append: (p: string, t: string, fresh: boolean) => Promise<void> };
const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
it('frame', async () => {
  const kind = env.VITE_KIND ?? 'webgl2';
  const preset = presetById(env.VITE_SCENE ?? 'living-dish');
  if (!preset) throw new Error('no scene');
  // VITE_PATCH: settings as JSON that the scene gets in place of its own.
  const patch = JSON.parse(env.VITE_PATCH ?? '{}') as Partial<Settings>;
  const settings = { ...preset.settings(), seed: 111, ...patch };
  const canvas = document.createElement('canvas');
  const sizes: [number, number][] = [
    [1920, 1080],
    [3456, 2000],
  ];
  document.body.append(canvas);
  const backend = kind === 'webgl2' ? WebGl2Backend.create(canvas) : await WebGpuBackend.create(canvas);
  const engine = await Engine.create(canvas, settings, undefined, backend);
  await engine.load(settings, preset.env ?? []);
  const { sim } = engine;
  const mid = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;
  const text = [`${preset.id} ${kind} grid ${String(sim.width)} x ${String(sim.height)}`];
  for (const at of (env.VITE_AT ?? '6000').split(',').map(Number)) {
    while (sim.step < at) {
      sim.run(Math.min(20, at - sim.step));
      await sim.finish();
    }
    for (const size of sizes) {
      [canvas.width, canvas.height] = size;
      for (let i = 0; i < 20; i++) {
        engine.frame(performance.now(), 1);
        await sim.finish();
      }
      const got = { step: [] as number[], frame: [] as number[] };
      for (let r = 0; r < 9; r++)
        for (const k of r % 2 ? (['step', 'frame'] as const) : (['frame', 'step'] as const)) {
          const one = () => {
            if (k === 'step') sim.run(1);
            else engine.frame(performance.now(), 1);
          };
          for (let i = 0; i < 5; i++) one();
          await sim.finish();
          const [t, d] = [performance.now(), engine.draws];
          for (let i = 0; i < 40; i++) {
            one();
            if (i % 4 === 3) await sim.finish();
          }
          await sim.finish();
          got[k].push((performance.now() - t) / 40);
          if (k === 'frame' && engine.draws - d !== 40) throw new Error(`${String(engine.draws - d)} pictures`);
        }
      text.push(
        `step ${String(at)} canvas ${size.join(' x ')}: ` +
          (['step', 'frame'] as const)
            .map(
              (k) =>
                `${k} ${mid(got[k]).toFixed(2)} (${Math.min(...got[k]).toFixed(2)} to ${Math.max(...got[k]).toFixed(2)})`,
            )
            .join(', '),
      );
      await append(`research/solver/out/frame-${preset.id}-${kind}.txt`, btoa(`${text.join('\n')}\n`), true);
    }
  }
}, 1_500_000);
