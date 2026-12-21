// The study of the margin of the growth front (2026-12-21): a scene of the app with a patch of settings, stepped as
// the app steps it (2 steps per frame), with a dump of the fields of every strain at the dump steps. margin.ts reads
// the dumps and measures the width of the full sheet behind the rim and the veins that cross the contours behind it.
// Built from p100-ring.gpu.test.ts. Not a test of the app. research/front/margin.sh runs it. Keys:
//   VITE_NAME    the name of the run; the dumps go to research/front/out/margin/<name>/ (git ignores out/)
//   VITE_SCENE   the scene (presets.ts), 'crown' by default
//   VITE_RULES=1 the rules of the growth front with the levers of the Crown, as the switch of the panel sets them:
//                { territory: true, ...crownLevers() } (params.ts)
//   VITE_PATCH   a patch of Settings as JSON, applied after the rules
//                an unknown key stops the run
//   VITE_STRAIN  a patch of every strain as JSON (sensorOffset, sensorAngle, ...); an unknown key stops the run
//   VITE_SEED    the seed (Settings.seed)
//   VITE_STEPS   the steps of the run, 2,000 by default
//   VITE_DUMP    the dump steps, as 1000,2000; a dump comes at the first frame that reaches its step
//   VITE_FIELDS=trail  the dumps hold only the trail, the open cells and the header: a run without flow and rules of the front
//                has nothing else, and a dump of 2048 × 2048 cells takes less time and a sixth of the space
//   VITE_BACKEND 'webgl2' for WebGL2; WebGPU else
//   VITE_FRESH   a probe: another flow memory of fresh ground (FLOW.fresh, 0.2 in the app), above 0.01. It changes two
//                things at once: how well fresh ground conducts, and how fast agents starve there. At 0.05 the chance of
//                death per step is about 15 times that at 0.2, at 0.02 about 80 times, and at 0.01 and below no child is
//                born on fresh ground (agents.wgsl, growth.wgsl). So read the alive agents beside the margin.
//   VITE_TAU     a probe: other steps of the mean of the sink rate (SINKS.tau, 100 in the app)
//   VITE_VARIANT levers of rules as <name>[:<number>[x<number>...]][,<name>...], WebGPU only: margin-rules.ts has the
//                list. They rewrite the WGSL on its way to the GPU. The run stops when one does not reach its pass.
// FLOW.fresh and SINKS.tau change no file of the app: this runner sets them in the page before Engine.create. Both reach
// the passes of both backends. FLOW.fresh: packFlow() writes it to the uniform block of the flow (flow.ts), and both
// backends clear the memory to it (sim.ts, gl/sim.ts). SINKS.tau: packSinks() writes it to the slot FLOW_SINK_SLOT of
// the same block (sinks.ts), each time either backend writes the block (packTerritory() in sim.ts and gl/sim.ts), and
// the sinks pass reads it there as F.sinks.z (shaders/sinks.wgsl) and U.sinks.z (gl/glsl/sinks.frag). No other pass
// reads it; only the CPU copy (sinks-reference.ts) reads SINKS.tau itself, and this runner does not use the CPU copy.
//
// Each dump writes, with k the step in 6 digits:
//   <k>.json         the header: scene, settings after constrain(), seed, step, grid, backend, strains, the life of
//                    the slime in steps, FLOW.fresh, SINKS.tau, the variant if there is one, and the names and the
//                    formats of the fields
//   <k>-trail.f32    the trail, one plane of w · h per strain
//   <k>-D.f32        the flow memory D, one plane per strain (zeros for a strain without flow)
//   <k>-B.f32        the tube body B, one plane per strain
//   <k>-F.u32        the front stamps (readSlimeFront(), one field for all strains): the step plus 1
//   <k>-S.u32        the slime stamps (readSlime()): a front stamp counts only where the cell has slime
//   <k>-terr.u8      the territory, bit s for strain s (zeros without the rules)
//   <k>-occ.u8       the agents: bit s where an alive agent of strain s lies
//   <k>-open.u8      1 for an open cell: in the arena and no wall
//   <k>-app.png      the picture as the frames draw it
// The agents per cell come from readAgents(), the agents themselves: their cell and the bits of their strain and life.
// readOwners() holds the same bits, but only while the rules of the growth front run (it is all zeros without them).
// record.jsonl holds one line per dump with the alive agents and the time of the steps without the dumps.
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { dishRadius } from '../../src/engine/brush';
import { Engine } from '../../src/engine/engine';
import { FLOW } from '../../src/engine/flow';
import { SINKS } from '../../src/engine/sinks';
import { slimeSteps } from '../../src/engine/slime';
import { WebGpuBackend } from '../../src/engine/webgpu';
import { WebGl2Backend } from '../../src/engine/gl/backend';
import { constrain, crownLevers, type Settings } from '../../src/model/params';
import { presetById } from '../../src/model/presets';
import { installRules } from './margin-rules';

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const NAME = env.VITE_NAME ?? 'smoke';
const SCENE = env.VITE_SCENE ?? 'crown';
const RULES = env.VITE_RULES === '1';
const PATCH = JSON.parse(env.VITE_PATCH ?? '{}') as Partial<Settings>;
const STRAIN = JSON.parse(env.VITE_STRAIN ?? '{}') as Partial<Settings['strains'][number]>;
const SEED = env.VITE_SEED ? Number(env.VITE_SEED) : undefined;
const STEPS = Number(env.VITE_STEPS ?? 2000);
const DUMPS = (env.VITE_DUMP ?? '')
  .split(',')
  .filter(Boolean)
  .map(Number)
  .sort((a, b) => a - b);
const TRAIL_ONLY = env.VITE_FIELDS === 'trail';
const BACKEND = env.VITE_BACKEND === 'webgl2' ? 'webgl2' : 'webgpu';
const FRESH = env.VITE_FRESH ? Number(env.VITE_FRESH) : undefined;
const TAU = env.VITE_TAU ? Number(env.VITE_TAU) : undefined;
const VARIANT = env.VITE_VARIANT === '' ? undefined : env.VITE_VARIANT;
const OUT = `research/front/out/margin/${NAME}`;
/** The side of the canvas: the picture of the app at this size. */
const SIDE = 1000;

const b64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const write = (file: string, data: ArrayBufferView) =>
  commands.writeFile(`${OUT}/${file}`, b64(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)), 'base64');
const png = async (img: ImageData) => {
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d')?.putImageData(img, 0, 0);
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
};

it('runs a scene with dumps of the margin', { timeout: 7_200_000 }, async () => {
  if (FRESH !== undefined) {
    if (!(FRESH > 0.01)) throw new Error(`VITE_FRESH must be above 0.01: ${FRESH}`);
    (FLOW as { fresh: number }).fresh = FRESH;
  }
  if (TAU !== undefined) {
    if (!Number.isInteger(TAU) || TAU < 1) throw new Error(`VITE_TAU must be a whole number of at least 1: ${TAU}`);
    (SINKS as { tau: number }).tau = TAU;
  }
  const preset = presetById(SCENE);
  if (!preset) throw new Error(`no scene ${SCENE}`);
  const base = preset.settings();
  const rules: Partial<Settings> = RULES ? { territory: true, ...crownLevers(base) } : {};
  const seed: Partial<Settings> = SEED === undefined ? {} : { seed: SEED };
  // A key that the settings do not know would change nothing: the run would copy the baseline.
  for (const key of Object.keys(PATCH)) if (!(key in base)) throw new Error(`VITE_PATCH: no setting ${key}`);
  for (const key of Object.keys(STRAIN))
    if (!(key in base.strains[0]!)) throw new Error(`VITE_STRAIN: a strain has no ${key}`);
  const patched = { ...base, ...rules, ...PATCH, ...seed };
  const settings = constrain({ ...patched, strains: patched.strains.map((s) => ({ ...s, ...STRAIN })) });
  if (VARIANT !== undefined && BACKEND === 'webgl2') throw new Error('VITE_VARIANT runs on WebGPU only');
  const checkRules = VARIANT === undefined ? undefined : installRules(VARIANT, GPUDevice.prototype);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [SIDE, SIDE];
  const backend = BACKEND === 'webgl2' ? WebGl2Backend.create(canvas) : await WebGpuBackend.create(canvas);
  const engine = await Engine.create(canvas, settings, undefined, backend);
  await engine.load(settings, preset.env ?? []);
  const sim = engine.sim;
  const { width: w, height: h } = sim;
  const cells = w * h;
  const strains = settings.strains.length;
  const life = slimeSteps(settings);
  const lines: string[] = [];
  const dumps = [...DUMPS];
  let now = 0;
  let stepping = 0;
  let from = { step: sim.step, ms: 0 };
  let checked = false;
  while (sim.step < STEPS) {
    const t0 = performance.now();
    now += 1000 / 60;
    engine.frame(now, 2);
    await sim.finish();
    await new Promise((r) => setTimeout(r, 0));
    stepping += performance.now() - t0;
    const k = sim.step;
    // Every pass of a step was made by now: a lever that does not reach its pass stops the run here, not hours later.
    if (!checked && k >= 100) {
      await checkRules?.();
      checked = true;
    }
    if (dumps.length === 0 || k < dumps[0]!) continue;
    while (dumps.length > 0 && k >= dumps[0]!) dumps.shift();
    const name = String(k).padStart(6, '0');
    const alive = await sim.alive();
    const trail = await sim.readTrail();
    const planes = () => new Float32Array(strains * cells);
    const [T, D, B] = [planes(), planes(), planes()];
    for (let s = 0; s < strains; s++) {
      for (let c = 0; c < cells; c++) T[s * cells + c] = trail[c * 4 + s] ?? 0;
      if (TRAIL_ONLY) continue;
      const flow = await sim.readFlow(s);
      for (let c = 0; c < cells; c++) {
        D[s * cells + c] = flow[c * 4] ?? 0;
        B[s * cells + c] = flow[c * 4 + 1] ?? 0;
      }
    }
    const occ = new Uint8Array(cells);
    for (const a of TRAIL_ONLY ? [] : await sim.readAgents()) {
      if (!(a.bits & 4)) continue;
      const [x, y] = [Math.floor(a.x), Math.floor(a.y)];
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      occ[y * w + x]! |= 1 << (a.bits & 3);
    }
    const envBytes = await sim.readEnv();
    const open = new Uint8Array(cells);
    const radius = dishRadius(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c = y * w + x;
        const arena = settings.boundary !== 'dish' || Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) <= radius;
        open[c] = arena && (envBytes[c * 4] ?? 0) < 128 ? 1 : 0;
      }
    const header = {
      scene: SCENE,
      rules: RULES,
      patch: Object.keys(STRAIN).length ? { ...PATCH, strain: STRAIN } : PATCH,
      settings,
      seed: settings.seed,
      step: k,
      w,
      h,
      backend: BACKEND,
      strains,
      slimeSteps: life,
      territory: settings.territory,
      fresh: FLOW.fresh,
      tau: SINKS.tau,
      variant: VARIANT,
      alive,
      occupancy: 'readAgents',
      fields: {
        trail: 'f32 planes per strain',
        D: 'f32 planes per strain',
        B: 'f32 planes per strain',
        F: 'u32',
        S: 'u32',
        terr: 'u8 bits',
        occ: 'u8 bits',
        open: 'u8',
      },
    };
    await commands.writeFile(`${OUT}/${name}.json`, JSON.stringify(header, null, 1));
    await write(`${name}-trail.f32`, T);
    await write(`${name}-open.u8`, open);
    const steps = k - from.step;
    lines.push(
      JSON.stringify({
        step: k,
        alive,
        msSteps: Math.round(stepping),
        msPer1000: steps > 0 ? Math.round(((stepping - from.ms) / steps) * 1000) : 0,
      }),
    );
    from = { step: k, ms: stepping };
    await commands.writeFile(`${OUT}/record.jsonl`, lines.join('\n') + '\n');
    if (TRAIL_ONLY) continue;
    await write(`${name}-D.f32`, D);
    await write(`${name}-B.f32`, B);
    await write(`${name}-F.u32`, await sim.readSlimeFront());
    await write(`${name}-S.u32`, await sim.readSlime());
    await write(`${name}-terr.u8`, await sim.readTerritory());
    await write(`${name}-occ.u8`, occ);
    await write(`${name}-app.png`, await png(await engine.capture()));
  }
  await checkRules?.();
  await commands.writeFile(`${OUT}/record.jsonl`, lines.join('\n') + '\n');
});
