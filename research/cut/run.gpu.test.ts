// Runs scenes in the real engine with a rule of the cut (rules.ts), draws them with the renderer of the app and measures
// the colonies. Not a test of the app. go.sh starts it with a list of jobs.ts, which holds the values.
//
// VITE_CUT_JOBS: a JSON list of jobs. The tool is held for `hold` steps from step `at` on, and its centre goes in a
// straight line from `from` to `to`, in shares of the grid. `after`: the steps after the last step of the tool at which
// the run is measured and drawn, 0 for just after it. The measures stand in README.md.
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../src/engine/engine';
import { WebGl2Backend } from '../../src/engine/gl/backend';
import { AgentToolKind, type AgentTool } from '../../src/engine/pack';
import { plasmLevels } from '../../src/engine/slime';
import type { Simulation } from '../../src/engine/sim';
import type { Backend } from '../../src/engine/types';
import { WebGpuBackend } from '../../src/engine/webgpu';
import { constrain, type Settings } from '../../src/model/params';
import { presetById } from '../../src/model/presets';
import { bindTrails, useRule } from './patch';
import type { Rule } from './rules';

export interface Job {
  name: string;
  scene: string;
  rule: Rule;
  kind?: 'webgpu' | 'webgl2';
  seed: number;
  patch?: Partial<Settings>;
  at: number;
  hold: number;
  /** Cells; 0: no tool, the control. */
  radius: number;
  /** The radius of the wound that the control is measured in. */
  mark?: number;
  from: [number, number];
  to: [number, number];
  after: number[];
  /** A disc in cells, x, y and radius: the log then holds the share of the agents in it. */
  region?: [number, number, number];
  /** A wall painted at `at` instead of the cut, with the stroke `from` to `to`. */
  wall?: boolean;
  size: [number, number];
  /** Pictures only at these steps of `after` and before (-1); without it at all. */
  pics?: number[];
  /** The sort of the agent buffer: 0 keeps slot = id, which the rule `agent` needs on WebGPU. */
  sort?: number;
}

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const JOBS = JSON.parse(env.VITE_CUT_JOBS ?? '[]') as Job[];
const OUT = 'research/worlds/out/cut/';
const { save } = commands as unknown as { save: (path: string, text: string, binary: boolean) => Promise<void> };

function b64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) parts.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  return btoa(parts.join(''));
}

/** The errors of the graphics card in the run of now. */
let seen: string[] = [];
const TILE = 8;
const ALIVE = 4;

/** Agents of each strain per tile of 8 x 8 cells. */
interface Tiles {
  tw: number;
  th: number;
  strains: Float64Array[];
  alive: number[];
  digest: string;
  stacked: number;
}

function tilesOf(
  agents: { x: number; y: number; heading: number; bits: number }[],
  w: number,
  h: number,
  n: number,
): Tiles {
  const [tw, th] = [Math.ceil(w / TILE), Math.ceil(h / TILE)];
  const strains = Array.from({ length: n }, () => new Float64Array(tw * th));
  const alive = new Array<number>(n).fill(0);
  const cell = new Uint32Array(w * h);
  const f = new Float32Array(2);
  const u = new Uint32Array(f.buffer);
  let [a, b] = [0x811c9dc5, 0];
  let stacked = 0;
  for (const g of agents) {
    f[0] = g.x;
    f[1] = g.y;
    a = Math.imul(a ^ u[0]! ^ (g.bits << 7), 0x01000193) >>> 0;
    b = (Math.imul(b, 31) + u[1]!) >>> 0;
    if ((g.bits & ALIVE) === 0) continue;
    const s = g.bits & 3;
    alive[s]!++;
    const c = Math.floor(g.y) * w + Math.floor(g.x);
    if (++cell[c]! > 1) stacked++;
    strains[s]![Math.floor(g.y / TILE) * tw + Math.floor(g.x / TILE)]!++;
  }
  return { tw, th, strains, alive, digest: a.toString(16) + b.toString(16), stacked };
}

/** The pieces of the tiles with at least `least` agents; two tiles belong together up to 2 tiles apart. */
function pieces(t: Float64Array, tw: number, th: number, least: number, wrap: boolean) {
  const of = new Int32Array(t.length);
  const agents: number[] = [0];
  const stack: number[] = [];
  for (let i = 0; i < t.length; i++) {
    if (of[i] !== 0 || t[i]! < least) continue;
    const id = agents.length;
    agents.push(0);
    of[i] = id;
    stack.push(i);
    while (stack.length > 0) {
      const c = stack.pop()!;
      agents[id]! += t[c]!;
      const [x, y] = [c % tw, (c / tw) | 0];
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          let [q, r] = [x + dx, y + dy];
          if (wrap) [q, r] = [(q + tw) % tw, (r + th) % th];
          else if (q < 0 || r < 0 || q >= tw || r >= th) continue;
          const o = r * tw + q;
          if (of[o] === 0 && t[o]! >= least) {
            of[o] = id;
            stack.push(o);
          }
        }
    }
  }
  return { of, agents };
}

/**
 * The separate colonies: pieces of cells that hold living slime of one strain (trail from its low level on, over the
 * sides and the corners of the cells) with at least 60 cells. `apart`: those that lie wholly outside `old`.
 */
function colonies(
  trail: Float32Array,
  w: number,
  h: number,
  lows: number[],
  wrap: boolean,
  old: Uint8Array[],
  tw: number,
) {
  let [count, apart, living] = [0, 0, 0];
  const cells: number[] = [];
  for (let s = 0; s < lows.length; s++) {
    const seen = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) if (trail[i * 4 + s]! < lows[s]!) seen[i] = 1;
    const stack: number[] = [];
    let mine = 0;
    for (let i = 0; i < w * h; i++) {
      if (seen[i] === 1) continue;
      let [size, inside] = [0, false];
      seen[i] = 1;
      stack.push(i);
      while (stack.length > 0) {
        const c = stack.pop()!;
        const [x, y] = [c % w, (c / w) | 0];
        size++;
        if (old[s]![((y / TILE) | 0) * tw + ((x / TILE) | 0)] === 1) inside = true;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            let [q, r] = [x + dx, y + dy];
            if (wrap) [q, r] = [(q + w) % w, (r + h) % h];
            else if (q < 0 || r < 0 || q >= w || r >= h) continue;
            const o = r * w + q;
            if (seen[o] === 0) {
              seen[o] = 1;
              stack.push(o);
            }
          }
      }
      mine += size;
      if (size < 60) continue;
      count++;
      if (!inside) apart++;
    }
    living += mine;
    cells.push(+(mine / (w * h)).toFixed(4));
  }
  return { count, apart, living, cells };
}

async function run(j: Job) {
  const t0 = performance.now();
  useRule({ ...j.rule, painted: j.at });
  const preset = presetById(j.scene);
  if (!preset) throw new Error(`no scene ${j.scene}`);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1280, 800];
  const backend: Backend = j.kind === 'webgl2' ? WebGl2Backend.create(canvas) : await WebGpuBackend.create(canvas);
  const errors: string[] = [];
  seen = errors;
  bindTrails(backend);
  if (backend instanceof WebGpuBackend)
    backend.gpu.device.addEventListener('uncapturederror', (e) => errors.push(e.error.message.slice(0, 900)));
  const settings = constrain({ ...preset.settings(), seed: j.seed, ...j.patch });
  const engine = await Engine.create(canvas, settings, undefined, backend);
  await engine.load(settings, preset.env ?? []);
  engine.fitView();
  const sim = engine.sim as unknown as Simulation;
  if (j.sort !== undefined) sim.sortInterval = j.sort;
  const [w, h] = [sim.width, sim.height];
  const n = settings.strains.length;
  const wrap = settings.boundary === 'wrap';
  const log = [JSON.stringify({ name: j.name, w, h, agents: sim.agents, job: j })];
  const write = () => save(`${OUT}runs/${j.name}.jsonl`, log.join('\n') + '\n', false);

  const shoot = async (label: string) => {
    const levels = await backend.settle(sim, engine.settings);
    const view = { center: [w / 2, h / 2] as [number, number], scale: Math.max(w / j.size[0], h / j.size[1]) };
    const img = await backend.capture(sim, engine.settings, view, j.size[0], j.size[1], levels);
    const c = new OffscreenCanvas(img.width, img.height);
    c.getContext('2d')?.putImageData(img, 0, 0);
    const jpg = await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
    await save(`${OUT}pics/${j.name}-${label}.jpg`, b64(new Uint8Array(await jpg.arrayBuffer())), true);
  };

  const [tw, th] = [Math.ceil(w / TILE), Math.ceil(h / TILE)];
  const centre = (k: number): [number, number] => {
    const f = j.hold > 1 ? k / (j.hold - 1) : 0;
    return [(j.from[0] + f * (j.to[0] - j.from[0])) * w, (j.from[1] + f * (j.to[1] - j.from[1])) * h];
  };
  const reach = (x: number, y: number, [cx, cy]: [number, number]) => {
    let [dx, dy] = [x - cx, y - cy];
    if (wrap) [dx, dy] = [dx - w * Math.round(dx / w), dy - h * Math.round(dy / h)];
    return Math.hypot(dx, dy);
  };
  let least: number[] = [];
  let old: Uint8Array[] = [];
  const wound = new Uint8Array(tw * th);
  const mark = j.radius > 0 ? j.radius : (j.mark ?? 35);
  for (let k = 0; k < j.hold; k++)
    for (let i = 0; i < tw * th; i++)
      if (reach(((i % tw) + 0.5) * TILE, (((i / tw) | 0) + 0.5) * TILE, centre(k)) < mark) wound[i] = 1;
  const measure = async (label: string) => {
    const agents = await sim.readAgents();
    const t = tilesOf(agents, w, h, n);
    const trail = await sim.readTrail();
    let mass = 0;
    for (let i = 0; i < trail.length; i++) if (i % 4 < n) mass += trail[i]!;
    if (label === 'before') {
      // A tile is occupied from a tenth of the density that the mean agent sees around it.
      least = t.strains.map(
        (m) =>
          (0.1 * m.reduce((a, v) => a + v * v, 0)) /
          Math.max(
            1,
            m.reduce((a, v) => a + v, 0),
          ),
      );
      old = t.strains.map((m, s) => {
        const own = new Uint8Array(tw * th);
        const big = pieces(m, tw, th, least[s]!, wrap);
        const total = m.reduce((a, v) => a + v, 0);
        for (let i = 0; i < m.length; i++) {
          if (big.agents[big.of[i]!]! < 0.01 * total || big.of[i] === 0) continue;
          for (let dy = -2; dy <= 2; dy++)
            for (let dx = -2; dx <= 2; dx++) {
              const [q, r] = [((i % tw) + dx + tw) % tw, (((i / tw) | 0) + dy + th) % th];
              own[r * tw + q] = 1;
            }
        }
        return own;
      });
    }
    const line: Record<string, unknown> = {
      label,
      step: sim.step,
      alive: t.alive,
      mass: Math.round(mass),
      digest: t.digest,
      stacked: t.stacked,
    };
    let [outside, strays, parts, fresh, freshAgents, inWound, full, room] = [0, 0, 0, 0, 0, 0, 0, 0];
    const all = t.alive.reduce((a, v) => a + v, 0);
    for (let s = 0; s < n; s++) {
      const m = t.strains[s]!;
      const p = pieces(m, tw, th, least[s]!, wrap);
      const touches = new Uint8Array(p.agents.length);
      for (let i = 0; i < m.length; i++) {
        if (old[s]![i] === 1) touches[p.of[i]!] = 1;
        else outside += m[i]!;
        if (wound[i] === 1 && old[s]![i] === 1) inWound += m[i]!;
      }
      const total = t.alive[s]!;
      for (let i = 1; i < p.agents.length; i++) {
        if (p.agents[i]! < 0.0005 * total) continue;
        if (touches[i] === 1) parts++;
        else {
          fresh++;
          freshAgents += p.agents[i]!;
        }
      }
      for (let i = 0; i < m.length; i++) if (p.of[i] === 0 && old[s]![i] === 0) strays += m[i]!;
    }
    for (let i = 0; i < tw * th; i++) {
      if (wound[i] !== 1 || !old.some((o) => o[i] === 1)) continue;
      room++;
      if (t.strains.some((m, s) => m[i]! >= least[s]!)) full++;
    }
    const c = colonies(trail, w, h, plasmLevels(settings), wrap, old, tw);
    if (j.region) {
      const [x, y, r] = j.region;
      const within = agents.filter((a) => a.bits & ALIVE && Math.hypot(a.x - x, a.y - y) < r).length;
      line.region = +(within / all).toFixed(4);
    }
    Object.assign(line, {
      colonies: c.count,
      apart: c.apart,
      living: c.cells,
      outside: +(outside / all).toFixed(4),
      strays: +(strays / all).toFixed(4),
      parts,
      fresh,
      freshAgents: +(freshAgents / all).toFixed(4),
      inWound: +(inWound / all).toFixed(4),
      filled: +(full / Math.max(1, room)).toFixed(3),
      seconds: Math.round((performance.now() - t0) / 1000),
    });
    log.push(JSON.stringify(line));
    await write();
    if (!j.pics || j.pics.includes(label === 'before' ? -1 : Number(label))) await shoot(label.padStart(5, '0'));
  };
  const to = async (step: number) => {
    while (sim.step < step) {
      sim.run(Math.min(16, step - sim.step));
      await sim.finish();
    }
  };
  await to(j.at);
  await measure('before');
  if (j.wall) {
    const [x0, y0] = centre(0);
    const [x1, y1] = centre(j.hold - 1);
    sim.paint([{ kind: 'wall', from: [x0, y0], to: [x1, y1], radius: j.radius }]);
  }
  for (let k = 0; k < j.hold; k++) {
    const [x, y] = centre(k);
    const tool: AgentTool | undefined =
      j.radius > 0 && !j.wall ? { kind: AgentToolKind.cut, x, y, radius: j.radius, strain: 0, revive: 0 } : undefined;
    sim.run(1, tool);
  }
  await sim.finish();
  const end = sim.step;
  for (const a of j.after) {
    await to(end + a);
    await measure(String(a));
    if (errors.length > 0) break;
  }
  engine.destroy();
  backend.destroy();
  if (errors.length > 0) throw new Error(`GPU errors in ${j.name}: ${errors.slice(0, 2).join(' | ')}`);
}

it('runs the jobs', async () => {
  for (const j of JOBS)
    await run(j).catch((e: unknown) => {
      throw new Error(`${j.name}: ${String(e)} ${seen.slice(0, 2).join(' | ')}`);
    });
}, 36_000_000);
