// Runs scenes in the real engine with shared cells, the flow, rule G and the rim rules. Not a test of the app
// (vitest.config.ts here). go.sh starts it with a list of jobs.ts.
//
// VITE_WG_JOBS: a JSON list of jobs, run one after the other. A job names a scene, and what differs from it:
// `patch` and `strain` go on top of the settings of the scene, `rule` on FLOW, `birth` is rule G (births.ts).
// `kind`: webgl2 for the other backend. It has no rim rules.
// `rim`: the values of RIM (maps.ts) that differ, {} for all of them; without `rim` the rules are off.
// `steps`: dumps of the trail and the flow (.f32.b64), as the measures of research/flow/engine/ read them; with `bins` also a dump as room.c
// writes it (.bin). `sizes`: a .bin dump when the radius of the colony first reaches each size, looked at every 10
// steps as in room.c, and pictures if the job has `shot`; the run ends after the last one or at `until`.
// `sha`: digests of the state at each of `steps`.
// `env`: other foods and walls than those of the scene. `flip`: the colony starts on the second food. `shot`: the size of the gel pictures in
// pixels, and the middle (cells) and the scale (cells per pixel) of the view; without them the whole grid. `zoom`: a
// second picture (-zoom-N). `dump`: the lattice of the .f32.b64 files, when the run has a finer one.
// VITE_PLAIN=1: no hook of rim.ts, to compare with: only rule G.
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../../src/engine/engine';
import { FLOW } from '../../../src/engine/flow';
import type { Simulation } from '../../../src/engine/sim';
import { WebGl2Backend } from '../../../src/engine/gl/backend';
import type { Backend } from '../../../src/engine/types';
import { WebGpuBackend } from '../../../src/engine/webgpu';
import { constrain, type Settings, type Strain } from '../../../src/model/params';
import { presetById, type EnvShape } from '../../../src/model/presets';
import { patchGlsl, patchWgsl, type Birth } from './births';
import { FAR, RIM, type Rim, type RimMaps } from './maps';
import { RimHooks, rimMaps, sumTrail } from './rim';

interface Shot {
  size: [number, number];
  center?: [number, number];
  scale?: number;
}

interface Job {
  name: string;
  scene: string;
  kind?: 'webgpu' | 'webgl2';
  seed?: number;
  steps?: number[];
  pics?: number[];
  patch?: Partial<Settings>;
  strain?: Partial<Strain>;
  rule?: Record<string, number>;
  birth?: Birth;
  rim?: Partial<Rim>;
  sizes?: number[];
  until?: number;
  sha?: boolean;
  bins?: boolean;
  dump?: [number, number];
  env?: EnvShape[];
  flip?: boolean;
  shot?: Shot;
  zoom?: Shot;
}

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const JOBS = JSON.parse(env.VITE_WG_JOBS ?? '[]') as Job[];
const OUT = `${env.VITE_OUT ?? 'research/worlds/out/joined'}/`;
const APP = { ...FLOW };
const { save } = commands as unknown as { save: (path: string, text: string, binary: boolean) => Promise<void> };

let job: Job | undefined;
const rimOf = (j?: Job): Rim | undefined => (j?.rim ? { ...RIM, ...j.rim } : undefined);
const hooks =
  env.VITE_PLAIN === '1'
    ? undefined
    : new RimHooks(
        () => rimOf(job),
        (code) => patchWgsl(code, job?.birth),
      );

if (!hooks) {
  // eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own `this` below
  const make = GPUDevice.prototype.createShaderModule;
  GPUDevice.prototype.createShaderModule = function (d) {
    return make.call(this, job?.birth ? { ...d, code: patchWgsl(d.code, job.birth) } : d);
  };
}

// eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own `this` below
const source = WebGL2RenderingContext.prototype.shaderSource;
WebGL2RenderingContext.prototype.shaderSource = function (shader, text) {
  source.call(this, shader, patchGlsl(text, job?.birth));
};

function b64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) parts.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  return btoa(parts.join(''));
}

async function sha(part: Float32Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new Float32Array(part));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The radius of the colony as room.c takes it: the median over 1,440 rays of the farthest cell with an agent. */
function radius(per: ArrayLike<number>, w: number, h: number): { r: number; closed: number } {
  const mid = Math.min(w, h) >> 1;
  const rays = new Float32Array(1440);
  for (let i = 0; i < 1440; i++) {
    const [ca, sa] = [Math.cos((i * 2 * Math.PI) / 1440), Math.sin((i * 2 * Math.PI) / 1440)];
    for (let d = mid - 2; d > 0; d--)
      if (per[Math.trunc((h >> 1) + sa * d) * w + Math.trunc((w >> 1) + ca * d)]) {
        rays[i] = d;
        break;
      }
  }
  const r = [...rays].sort((a, b) => a - b)[720]!;
  let closed = 0;
  for (let i = 0; i < 1440; i++) {
    let m = 0;
    for (let k = -20; k <= 20; k++) m = Math.max(m, rays[(i + k + 1440) % 1440]!);
    if (rays[i]! > m - 0.06 * r) closed++;
  }
  return { r, closed: closed / 1440 };
}

/** A dump as room.c writes it (snapshot()): the frame of the colony, agents per cell, 200 x the trail. */
function bin(w: number, h: number, step: number, per: ArrayLike<number>, trail: Float32Array): Uint8Array {
  if (w !== h) throw new Error('bin: the format holds one side only');
  let [x0, x1, y0, y1] = [w, 0, h, 0];
  for (let c = 0; c < w * h; c++)
    if (per[c]! > 0 || trail[c]! > 0.1) {
      const [x, y] = [c % w, (c / w) | 0];
      [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
    }
  [x0, y0, x1, y1] = [Math.max(0, x0 - 4), Math.max(0, y0 - 4), Math.min(w - 1, x1 + 4), Math.min(h - 1, y1 + 4)];
  const [n, m] = [x1 - x0 + 1, y1 - y0 + 1];
  const buf = new ArrayBuffer(32 + n * m * 4);
  new Int32Array(buf, 0, 8).set([0x57524c44, w, step, x0, y0, n, m, 0]);
  const [a, t] = [new Uint16Array(buf, 32, n * m), new Uint16Array(buf, 32 + n * m * 2, n * m)];
  for (let y = 0; y < m; y++)
    for (let x = 0; x < n; x++) {
      const c = (y + y0) * w + x + x0;
      a[y * n + x] = per[c]!;
      t[y * n + x] = Math.min(65535, trail[c]! * 200 + 0.5);
    }
  return new Uint8Array(buf);
}

async function run(j: Job) {
  job = j;
  const t0 = performance.now();
  Object.assign(FLOW, APP, j.rule ?? {});
  const preset = presetById(j.scene);
  if (!preset) throw new Error(`no scene ${j.scene}`);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1280, 800];
  hooks?.attach(undefined);
  const gl = j.kind === 'webgl2';
  if (gl && j.rim) throw new Error('WebGL2 has no rim rules');
  const backend: Backend = gl ? WebGl2Backend.create(canvas) : await WebGpuBackend.create(canvas);
  const errors: string[] = [];
  if (backend instanceof WebGpuBackend)
    backend.gpu.device.addEventListener('uncapturederror', (e) => errors.push(e.error.message.slice(0, 600)));
  const base = preset.settings();
  const settings = constrain({
    ...base,
    seed: j.seed ?? 1,
    ...j.patch,
    strains: base.strains.map((st) => ({ ...st, ...j.strain })),
  });
  const engine = await Engine.create(canvas, settings, undefined, backend);
  const shapes = [...(j.env ?? preset.env ?? [])];
  // The colony starts on the first food of the list.
  if (j.flip)
    shapes.push(
      ...shapes.splice(
        shapes.findIndex((e) => e.kind === 'food'),
        1,
      ),
    );
  await engine.load(settings, shapes);
  engine.fitView();
  const sim = engine.sim as unknown as Simulation;
  const [w, h] = [sim.width, sim.height];
  const C = w * h;
  const rim = rimOf(j);
  const maps: RimMaps | undefined = rim ? await rimMaps(engine, rim) : undefined;
  if (maps) hooks?.attach(sim);
  const [dw, dh] = j.dump ?? [w, h];
  const k = w / dw;
  const s = engine.settings;
  const strains = s.strains.length;
  const log: string[] = [
    JSON.stringify({ w, h, agents: sim.agents, collisions: s.collisions, capacity: s.capacity, seed: s.seed, rim }),
  ];
  const write = () => save(`${OUT}${j.name}.jsonl`, log.join('\n') + '\n', false);
  const sizes = [...(j.sizes ?? [])];
  const steps = j.steps ?? [];
  const stops = [...new Set([...steps, ...(j.pics ?? []), ...(j.until ? [j.until] : [])])].sort((a, b) => a - b);
  const total = new Float32Array(C);
  /** Agents that moved into each cell in the last step: every alive agent where no wall and no birth is. */
  const moved = async () => {
    const counts = await sim.readCounts();
    return sumTrail(counts, strains, new Float32Array(C));
  };
  const reach = new Float32Array(C);
  let mapMs = 0;
  let near = 0;
  let mapped = false;

  /** The pictures in the style gel, as the app draws them. */
  const shoot = async (label: string) => {
    const levels = await backend.settle(sim, engine.settings);
    for (const [part, shot] of [
      ['pic', j.shot],
      ['zoom', j.zoom],
    ] as const) {
      if (part === 'zoom' && !shot) continue;
      const [pw, ph] = shot?.size ?? [1200, 750];
      const view = {
        center: shot?.center ?? engine.view.center,
        scale: shot?.scale ?? (shot ? Math.max(w / pw, h / ph) : engine.view.scale * (canvas.width / pw)),
      };
      const img = await backend.capture(sim, { ...engine.settings, style: 'gel' }, view, pw, ph, levels);
      const c = new OffscreenCanvas(img.width, img.height);
      c.getContext('2d')?.putImageData(img, 0, 0);
      const png = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
      await save(`${OUT}${j.name}-${part}-${label}.png`, b64(png), true);
    }
  };

  for (const target of stops) {
    while (sim.step < target) {
      let next = Math.min(16, target - sim.step);
      if (maps && rim) {
        // With no edge left the maps stay as they are: ground stays reached.
        if (sim.step % rim.every === 0 && !(mapped && maps.gaps === 0)) {
          mapped = true;
          const trail = await sim.readTrail();
          const t1 = performance.now();
          maps.update(sumTrail(trail, strains, total));
          hooks?.upload(maps);
          mapMs += performance.now() - t1;
        }
        next = Math.min(next, rim.every - (sim.step % rim.every));
      } else if (sizes.length > 0) next = Math.min(next, 10 - (sim.step % 10));
      sim.run(next);
      await sim.finish();
      // The radius, as room.c looks at it; from the trail while the colony is small, which costs no second read.
      if (sizes.length > 0 && sim.step % 10 === 0) {
        const hundred = sim.step % 100 === 0;
        if (hundred || near > sizes[0]! - 40) {
          const per = await moved();
          const { r, closed } = radius(per, w, h);
          near = r;
          if (hundred) {
            let [n, a] = [0, 0];
            if (maps)
              for (let c = 0; c < C; c++)
                if (maps.D[c]! > 0 && maps.D[c]! <= 40) {
                  a++;
                  n += per[c]!;
                }
            log.push(
              JSON.stringify({ step: sim.step, radius: r, closed: +closed.toFixed(3), band40: +(n / a).toFixed(2) }),
            );
            await write();
          }
          while (sizes.length > 0 && r >= sizes[0]!) {
            const size = sizes.shift()!;
            sumTrail(await sim.readTrail(), strains, reach);
            const name = `${OUT}${j.name}-r${String(size).padStart(4, '0')}.bin`;
            await save(name, b64(bin(w, h, sim.step, per, reach)), true);
            if (j.shot) await shoot(`r${String(size)}`);
            log.push(
              JSON.stringify({ step: sim.step, size, radius: r, seconds: Math.round((performance.now() - t0) / 1000) }),
            );
            await write();
          }
          if (sizes.length === 0) break;
        }
      }
    }
    if (j.sizes && sizes.length === 0) break;
    const [trail, flow, agents] = [await sim.readTrail(), await sim.readFlow(), await sim.readAgents()];
    const [t, d] = [new Float32Array(dw * dh), new Float32Array(dw * dh)];
    const per = new Uint16Array(C);
    let [alive, top, tube, sum] = [0, 0, 0, 0];
    for (const a of agents) {
      if ((a.bits & 4) === 0) continue;
      alive++;
      per[Math.floor(a.y) * w + Math.floor(a.x)]!++;
    }
    sumTrail(trail, strains, total);
    let filled = 0;
    for (let c = 0; c < C; c++) {
      const to = Math.floor(Math.floor(c / w) / k) * dw + Math.floor((c % w) / k);
      t[to]! += total[c]! / (k * k);
      sum += total[c]!;
      top = Math.max(top, per[c]!);
      if (per[c]! > 0) filled++;
      if (flow.length > 0 && (flow[c * 4 + 1] ?? 0) >= FLOW.bodyLow) {
        tube++;
        d[to] = Math.max(d[to]!, flow[c * 4] ?? 0);
      }
    }
    if (steps.includes(target)) {
      await save(`${OUT}${j.name}-trail-${String(target)}.f32.b64`, b64(new Uint8Array(t.buffer)), false);
      await save(`${OUT}${j.name}-D-${String(target)}.f32.b64`, b64(new Uint8Array(d.buffer)), false);
      if (j.bins)
        await save(`${OUT}${j.name}-t${String(target).padStart(5, '0')}.bin`, b64(bin(w, h, target, per, total)), true);
    }
    if (j.pics?.includes(target)) await shoot(String(target));
    const flat = new Float32Array(j.sha ? agents.length * 4 : 0);
    if (j.sha) for (const [i, a] of agents.entries()) flat.set([a.x, a.y, a.heading, a.bits], i * 4);
    // Edge: agents per cell in the outer 40 cells of the colony and farther in, by the maps of the last renewal.
    let far = 0;
    const band = [0, 0, 0, 0];
    if (maps)
      for (let c = 0; c < C; c++) {
        const e = maps.D[c]!;
        if (e >= FAR) far += maps.open[c]!;
        else if (e > 0) {
          band[e <= 40 ? 0 : 2]! += per[c]!;
          band[e <= 40 ? 1 : 3]!++;
        }
      }
    log.push(
      JSON.stringify({
        step: target,
        alive: [alive],
        top,
        tube,
        filled,
        trail: +(sum / C).toFixed(3),
        ...(maps
          ? {
              gaps: maps.gaps,
              small: maps.small,
              pulled: maps.pulled,
              noEdge: far,
              edge: +(band[0]! / Math.max(1, band[1]!)).toFixed(2),
              inside: +(band[2]! / Math.max(1, band[3]!)).toFixed(2),
              passes: hooks?.bound,
              mapSeconds: Math.round(mapMs / 1000),
            }
          : {}),
        seconds: Math.round((performance.now() - t0) / 1000),
        ...(j.sha ? { trailSha: await sha(trail), agentsSha: await sha(flat), flowSha: await sha(flow) } : {}),
      }),
    );
    await write();
    if (errors.length > 0 || alive === 0) break;
  }
  hooks?.attach(undefined);
  engine.destroy();
  backend.destroy();
  if (errors.length > 0) throw new Error(`GPU errors in ${j.name}: ${errors.slice(0, 3).join(' | ')}`);
}

it('runs the jobs', async () => {
  for (const j of JOBS)
    await run(j).catch((e: unknown) => {
      throw new Error(`${j.name}: ${String(e)}`);
    });
}, 14_400_000);
