// SHA-256 digests of the state of every scene after some steps, to compare two checkouts: with the flow off, a branch
// gives the bytes of `main` (ADR 0029, "With the flow off"). Runs in the real engine on both backends. Not a test of
// the app: it runs only when asked, with the configuration research/vitest.config.ts (README.md has the commands). It
// writes one line per scene and backend to research/flow/out/engine/<name>.jsonl. Environment variables: VITE_KINDS
// (list), VITE_STEPS, VITE_NAME, VITE_ONLY (scene ids; 'default' is the default settings without a scene, and
// 'maze@extended' an earlier version of a scene, ADR 0138), VITE_PATCH (settings as JSON), VITE_FLOW (1: also the digests
// of the state of the flow), VITE_PREPARE (1: the engine builds the passes before the first step, as in the app, ADR 0105).
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../../src/engine/engine';
import { WebGl2Backend } from '../../../src/engine/gl/backend';
import type { Backend, Sim } from '../../../src/engine/types';
import { WebGpuBackend } from '../../../src/engine/webgpu';
import { constrain, defaultSettings, MODELS, type Settings } from '../../../src/model/params';
import { PRESETS } from '../../../src/model/presets';

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const KINDS = (env.VITE_KINDS ?? 'webgpu,webgl2').split(',');
const STEPS = Number(env.VITE_STEPS ?? 500);
const NAME = env.VITE_NAME ?? 'digest';
const ONLY = (env.VITE_ONLY ?? '').split(',').filter(Boolean);
const PATCH = JSON.parse(env.VITE_PATCH ?? '{}') as Partial<Settings>;
/** VITE_FLOW=1: also the digests of the memory and the pressure of the flow of every strain (ADR 0031). */
const FLOW_STATE = env.VITE_FLOW === '1';
/** VITE_PREPARE=1: the engine of the app, which places the colonies at the first frame after the build (ADR 0105). */
const PREPARE = env.VITE_PREPARE === '1';

/** The memory or the pressure of the flow of each of the `strains` strains of a simulation, strain by strain. */
async function flowState(sim: Sim, read: 'readFlow' | 'readPressure', strains: number): Promise<Float32Array[]> {
  const parts: Float32Array[] = [];
  for (let strain = 0; strain < strains; strain++) parts.push(await sim[read](strain));
  return parts;
}

async function sha(parts: ArrayBufferView[]): Promise<string> {
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  const all = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    all.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), at);
    at += p.byteLength;
  }
  const hash = await crypto.subtle.digest('SHA-256', all);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

it('writes the digests of every scene', async () => {
  const scenes = [
    { id: 'default', settings: () => defaultSettings(), env: [] },
    ...PRESETS.flatMap((p) => {
      const earlier = MODELS.flatMap((m) => (p.earlier?.[m] ? [{ id: `${p.id}@${m}`, settings: p.earlier[m] }] : []));
      return [{ id: p.id, settings: p.settings }, ...earlier].map((s) => ({ ...s, env: p.env ?? [] }));
    }),
  ].filter((s) => ONLY.length === 0 || ONLY.includes(s.id));
  const rows: string[] = [];
  for (const kind of KINDS)
    for (const scene of scenes) {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 800;
      const backend: Backend = kind === 'webgpu' ? await WebGpuBackend.create(canvas) : WebGl2Backend.create(canvas);
      const settings = constrain({ ...scene.settings(), seed: 12345, ...PATCH });
      const engine = await Engine.create(canvas, settings, undefined, backend, { prepare: PREPARE });
      await engine.load(settings, scene.env);
      if (PREPARE) {
        await engine.prepared();
        // The frame after the build places the colonies at the food; it runs no step of its own.
        engine.frame(performance.now(), 0);
      }
      const sim = engine.sim;
      for (let i = 0; i < STEPS; i += 50) {
        sim.run(Math.min(50, STEPS - i));
        await sim.finish();
      }
      const agents = await sim.readAgents();
      const flat = new Float32Array(agents.length * 4);
      agents.forEach((a, i) => {
        flat.set([a.x, a.y, a.heading, a.bits], i * 4);
      });
      const [trail, scent, envBytes] = [await sim.readTrail(), await sim.readScent(), await sim.readEnv()];
      const strains = settings.strains.length;
      rows.push(
        JSON.stringify({
          kind,
          id: scene.id,
          w: sim.width,
          h: sim.height,
          agents: sim.agents,
          step: sim.step,
          alive: (await sim.alive()).reduce((a, b) => a + b, 0),
          agentsSha: await sha([flat]),
          trailSha: await sha([trail]),
          scentSha: await sha([scent]),
          envSha: await sha([envBytes]),
          ...(FLOW_STATE ? { flowSha: await sha(await flowState(sim, 'readFlow', strains)) } : {}),
          ...(FLOW_STATE ? { pressureSha: await sha(await flowState(sim, 'readPressure', strains)) } : {}),
        }),
      );
      engine.destroy();
      backend.destroy();
    }
  await commands.writeFile(`research/flow/out/engine/${NAME}.jsonl`, rows.join('\n') + '\n');
}, 3_600_000);
