// Writes the state of a scene at some steps, and what its solver reads in each of the next steps, for playback.c.
//   VITE_CAP="<scene> <seed> <steps, with commas> [frames]" npx vitest run --config research/solver/vitest.config.ts research/solver/capture.gpu.test.ts
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../src/engine/engine';
import { packFlow } from '../../src/engine/flow';
import type { FlowSites } from '../../src/engine/sites';
import { WebGpuBackend } from '../../src/engine/webgpu';
import { joined } from '../one-model/joined';

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const [SCENE = '', SEED = '', STEPS = '', N = '300'] = (env.VITE_CAP ?? '').split(' ');
const { append } = commands as unknown as { append: (p: string, t: string, fresh: boolean) => Promise<void> };
const b64 = (b: Uint8Array) => {
  let t = '';
  for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(t);
};
it('captures', async () => {
  const { settings, env: shapes } = joined(SCENE, { seed: Number(SEED) });
  const canvas = document.createElement('canvas');
  const backend = await WebGpuBackend.create(canvas);
  const engine = await Engine.create(canvas, settings, undefined, backend);
  await engine.load(settings, shapes);
  const { sim } = engine;
  const [w, h] = [sim.width, sim.height];
  const { sites } = sim as unknown as { sites: FlowSites };
  for (const at of STEPS.split(',').map(Number)) {
    while (sim.step < at) {
      sim.run(Math.min(16, at - sim.step));
      await sim.finish();
    }
    const dir = `research/solver/out/state/${SCENE}-${SEED}-${String(at)}/`;
    const put = async (name: string, a: ArrayBufferView, fresh = true) => {
      const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
      for (let i = 0; i < Math.max(1, bytes.length); i += 6 << 20)
        await append(dir + name, b64(bytes.subarray(i, i + (6 << 20))), fresh && i === 0);
    };
    await put('env.u8', await sim.readEnv());
    await put('uniform.f32', new Float32Array(packFlow(settings, sites, undefined, 0)));
    await put('memory.f32', await sim.readFlow());
    await put('pressure.f32', await sim.readPressure());
    await put('flux.f32', await sim.readFlux());
    await put('smell.f32', await sim.readSmell());
    await put(
      'meta.json',
      new TextEncoder().encode(JSON.stringify({ step: at, w, h, boundary: settings.boundary, frames: +N })),
    );
    for (let i = 0; i < +N; i++) {
      sim.run(1);
      const [m, s] = [await sim.readFlow(), await sim.readSmell()];
      const [on, roles, fronts]: [number[], number[], number[]] = [[], [], []];
      for (let c = 0; c < w * h; c++) {
        if ((m[c * 4 + 2] ?? 0) > 0) on.push(c);
        if ((m[c * 4 + 3] ?? 0) > 0) roles.push(c);
        else if ((s[c * 2 + 1] ?? 0) < 0) fronts.push(c);
      }
      const [n, r] = [on.length, roles.length];
      const buf = new ArrayBuffer(4 * (3 + 3 * n + 2 * r + fronts.length));
      const [u, f] = [new Uint32Array(buf), new Float32Array(buf)];
      u.set([n, r, fronts.length]);
      u.set(on, 3);
      for (const [k, c] of on.entries()) {
        f[3 + n + k] = m[c * 4] ?? 0;
        f[3 + 2 * n + k] = m[c * 4 + 2] ?? 0;
      }
      u.set(roles, 3 + 3 * n);
      for (const [k, c] of roles.entries()) f[3 + 3 * n + r + k] = m[c * 4 + 3] ?? 0;
      u.set(fronts, 3 + 3 * n + 2 * r);
      await put('frames.bin', u, i === 0);
      if (i === +N - 1) {
        await put(`pressure-${String(i + 1)}.f32`, await sim.readPressure());
        await put(`flux-${String(i + 1)}.f32`, await sim.readFlux());
      }
    }
  }
  engine.destroy();
  backend.destroy();
}, 1_800_000);
