// The second count of the circuits. Not a test of the app: run.sh starts it with a list of jobs (jobs.ts).
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../../src/engine/engine';
import { WebGl2Backend } from '../../../src/engine/gl/backend';
import type { AgentState, Backend, Stroke } from '../../../src/engine/types';
import { WebGpuBackend } from '../../../src/engine/webgpu';
import { constrain, type Settings } from '../../../src/model/params';
import type { CheckJob, Hand } from './jobs';
import { around, hop, thinned, through } from './reader';
import { lightOf, paint, poured, truth, type Book, type Plate } from './world';

const disk = commands as unknown as {
  jobs(): Promise<CheckJob[]>;
  book(): Promise<Book>;
  row(text: string): Promise<void>;
  put(name: string, base64: string): Promise<void>;
};

function random(a: number) {
  return () => {
    a = (a + 0x9e3779b9) | 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t ^= t >>> 15;
    t = Math.imul(t, 0x735a2d97);
    return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
  };
}
const settingsOf = (book: Book, lattice: [number, number], seed: number, layout: Settings['layout']): Settings => {
  const { strain, ...rest } = book.settings;
  return constrain({ ...rest, strains: [strain], lattice, seed, layout });
};
async function go(sim: Engine['sim'], to: number) {
  while (sim.step < to) {
    sim.run(Math.min(25, to - sim.step));
    await sim.finish();
  }
}
/** Everything about one copy at one moment. */
function look(p: Plate, trail: Float32Array, agents: Uint8Array | undefined, env: Uint8Array) {
  const [w, h] = p.lattice;
  const from = around(w, h, p.battery);
  const to = p.lampPlaces.map((l) => around(w, h, l));
  const middle = p.lampPlaces.map(([x, y]) => around(w, h, [x!, y!, 1.5]));
  const water = poured(p, env, from);
  // The slime that is joined to the battery at the claimed threshold, against poured water, over the unlit open cells.
  const good = Uint8Array.from(trail, (v) => Number(v >= 0.08));
  const live = new Uint8Array(w * h);
  const todo = from.filter((k) => good[k]);
  for (const k of todo) live[k] = 1;
  while (todo.length) {
    const k = todo.pop()!;
    for (const n of [k - 1, k + 1, k - w, k + w])
      if (good[n] && !live[n]) {
        live[n] = 1;
        todo.push(n);
      }
  }
  let [open, filled, both, either] = [0, 0, 0, 0];
  for (let k = 0; k < w * h; k++) {
    if (env[k * 4] || env[k * 4 + 2]) continue;
    if (water[k] && live[k]) both++;
    if (water[k] || live[k]) either++;
    if (water[k]) open++;
    if (water[k] && good[k]) filled++;
  }
  return {
    side: through(trail, w, h, from, to, false),
    corner: through(trail, w, h, from, to, true),
    middle: through(trail, w, h, around(w, h, [p.battery[0]!, p.battery[1]!, 1.5]), middle, false),
    band5: through(thinned(trail, w, h, 2), w, h, from, to, false),
    ...(agents ? { hop: hop(agents, w, h, from, to) } : {}),
    filled: +(filled / open).toFixed(4),
    same: +(both / either).toFixed(4),
  };
}
function part(W: number, trail: Float32Array, [w, h]: [number, number], ox: number, oy: number, top: number) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = trail[((oy + y) * W + ox + x) * 4]! / top;
  return out;
}
function living(list: AgentState[], W: number, H: number) {
  const out = new Uint8Array(W * H);
  for (const a of list) if (a.bits & 4) out[Math.floor(a.y) * W + Math.floor(a.x)] = 1;
  return out;
}

async function tiles(job: CheckJob, book: Book) {
  const p = book.circuits.find((c) => c.name === job.plate)!;
  const [w, h] = p.lattice;
  const many = job.paths.length;
  const cols = Math.min(many, Math.max(1, Math.round(Math.sqrt((many * h) / w))));
  const [W, H] = [cols * w, Math.ceil(many / cols) * h];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [64, 64];
  const backend = await WebGpuBackend.create(canvas);
  const s = settingsOf(book, [W, H], job.seed, 'empty');
  const engine = await Engine.create(canvas, s, undefined, backend);
  const sim = engine.sim as Engine['sim'] & {
    agentBuffer: GPUBuffer;
    rebuildOccupancy(): void;
    countAlive(): void;
    writeEnv(b: Uint8Array): void;
  };
  if (sim.width !== W || sim.height !== H) throw new Error(`grid ${sim.width} x ${sim.height}`);
  const { device } = (backend as unknown as { gpu: { device: GPUDevice } }).gpu;
  const at = (t: number) => [(t % cols) * w, Math.floor(t / cols) * h] as const;
  const envs = new Map<string, Uint8Array>();
  const envFor = (light: string) => {
    if (!envs.has(light)) envs.set(light, paint(p, light));
    return envs.get(light)!;
  };
  const dark = '0'.repeat(p.switches.length);
  const lights = job.paths.map((path) => [dark, ...path.map((bits) => lightOf(p, bits))]);
  const shine = (phase: number) => {
    const env = new Uint8Array(W * H * 4);
    for (let t = 0; t < many; t++) {
      const [ox, oy] = at(t);
      const one = envFor(lights[t]![phase]!);
      for (let y = 0; y < h; y++) env.set(one.subarray(y * w * 4, (y + 1) * w * 4), ((oy + y) * W + ox) * 4);
    }
    sim.writeEnv(env);
  };
  // 40 agents in the disc of the battery of each copy, one to a cell; everything else is dead.
  const R = random(job.seed);
  const v = new DataView(new ArrayBuffer(sim.agents * 16));
  for (let k = 0; k < sim.agents; k++) v.setUint32(k * 16 + 12, (k << 3) >>> 0, true);
  let k = 0;
  for (let t = 0; t < many; t++) {
    const [ox, oy] = at(t);
    const cells = around(w, h, p.battery);
    for (let i = 0; i < 40; i++) {
      const [c] = cells.splice(Math.floor(R() * cells.length), 1) as [number];
      v.setFloat32(k * 16, ox + (c % w) + 0.5, true);
      v.setFloat32(k * 16 + 4, oy + Math.floor(c / w) + 0.5, true);
      v.setFloat32(k * 16 + 8, R() * 2 * Math.PI, true);
      v.setUint32(k * 16 + 12, ((k << 3) | 4) >>> 0, true);
      k++;
    }
  }
  shine(0);
  device.queue.writeBuffer(sim.agentBuffer, 0, v.buffer);
  sim.rebuildOccupancy();
  sim.countAlive();
  const top = s.strains[0]!.deposit / s.strains[0]!.decay;
  const read = async (phase: number, since: number) => {
    const trail = await sim.readTrail();
    const agents = job.agents.includes(since) ? living(await sim.readAgents(), W, H) : undefined;
    const rows: string[] = [];
    for (let t = 0; t < many; t++) {
      const [ox, oy] = at(t);
      let mine: Uint8Array | undefined;
      if (agents) {
        mine = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) mine.set(agents.subarray((oy + y) * W + ox, (oy + y) * W + ox + w), y * w);
      }
      const bits = phase ? job.paths[t]![phase - 1]! : '-';
      rows.push(
        JSON.stringify({
          job: job.name,
          plate: p.name,
          copy: `${job.seed}/${t}`,
          phase,
          bits,
          from: phase > 1 ? job.paths[t]![phase - 2] : '-',
          since,
          want: phase ? truth(p, bits) : '1'.repeat(p.lamps.length),
          ...look(p, part(W, trail, [w, h], ox, oy, top), mine, envFor(lights[t]![phase]!)),
        }),
      );
    }
    await disk.row(rows.join('\n'));
  };
  const phases = job.paths[0]!.length;
  await go(sim, job.grow);
  await read(0, job.grow);
  for (let i = 1; i <= phases; i++) {
    shine(i);
    for (const since of job.reads) {
      await go(sim, job.grow + (i - 1) * job.hold + since);
      await read(i, since);
    }
    await go(sim, job.grow + i * job.hold);
  }
  engine.destroy();
  backend.destroy();
}

/** A stroke that a person might make for a patch: `lines` lines along the channel, each end off by up to `off` cells. */
function byHand(l: number[], how: Hand, on: boolean, R: () => number) {
  const [x0, y0, x1, y1] = l as [number, number, number, number];
  const [mx, my, len] = [(x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0)];
  const [ex, ey] = [(x1 - x0) / len, (y1 - y0) / len];
  const shake = () => (2 * R() - 1) * how.off;
  return Array.from({ length: how.lines }, (_, i): Stroke => {
    const side = how.lines > 1 ? (i / (how.lines - 1) - 0.5) * 14 : 0;
    const p = (a: number): [number, number] => [mx + ex * a - ey * side + shake(), my + ey * a + ex * side + shake()];
    const from = p(-how.long / 2);
    return { kind: on ? 'light' : 'erase', from, to: how.long ? p(how.long / 2) : from, radius: how.r };
  });
}

async function scenes(job: CheckJob, book: Book) {
  const p = book.circuits.find((c) => c.name === job.plate)!;
  const [w, h] = p.lattice;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1200, Math.round((1200 * h) / w)];
  const backend = (
    job.kind === 'webgl2' ? WebGl2Backend.create(canvas) : await WebGpuBackend.create(canvas)
  ) as Backend;
  const s0 = settingsOf(book, [w, h], job.seed, 'food');
  const engine = await Engine.create(canvas, s0, undefined, backend);
  const top = s0.strains[0]!.deposit / s0.strains[0]!.decay;
  for (const [n, path] of job.paths.entries()) {
    const seed = job.seed + n;
    await engine.load({ ...s0, seed }, p.env);
    engine.fitView();
    const { sim } = engine;
    if (sim.width !== w || sim.height !== h) throw new Error(`grid ${sim.width} x ${sim.height}`);
    const R = random(seed);
    let light = '0'.repeat(p.switches.length);
    const turn = async (to: string) => {
      const strokes: Stroke[] = [];
      p.switches.forEach((sw, i) => {
        if (light[i] === to[i]) return;
        const on = to[i] === '1';
        const { hand } = job;
        if (hand) strokes.push(...sw.light.flatMap((l) => byHand(l, on ? hand.light : hand.erase, on, R)));
        else
          for (const [x0, y0, x1, y1, radius] of on ? sw.light : sw.eraser)
            strokes.push({ kind: on ? 'light' : 'erase', from: [x0!, y0!], to: [x1!, y1!], radius: radius! });
      });
      if (strokes.length) sim.paint(strokes);
      light = to;
      // `walls`: wall cells that are gone. `odd`: cells that differ from the painter of world.ts.
      const [is, should] = [await sim.readEnv(), paint(p, light)];
      let [odd, walls] = [0, 0];
      for (let q = 0; q < is.length; q += 4) {
        if (is[q] !== should[q]) walls++;
        const lit = !should[q] && Math.abs(is[q + 2]! - should[q + 2]!) > 1;
        if (is[q] !== should[q] || is[q + 1] !== should[q + 1] || lit) odd++;
      }
      return { odd, walls };
    };
    const read = async (phase: number, since: number, more: object) => {
      const bits = phase ? path[phase - 1]! : '-';
      const agents = job.agents.includes(since) ? living(await sim.readAgents(), w, h) : undefined;
      await disk.row(
        JSON.stringify({
          job: job.name,
          plate: p.name,
          copy: `${seed}`,
          phase,
          bits,
          from: phase > 1 ? path[phase - 2] : '-',
          since,
          want: phase ? truth(p, bits) : '1'.repeat(p.lamps.length),
          ...look(p, part(w, await sim.readTrail(), [w, h], 0, 0, top), agents, paint(p, light)),
          ...more,
        }),
      );
    };
    await go(sim, job.grow);
    await read(0, job.grow, {});
    for (const [i, bits] of path.entries()) {
      const more = await turn(lightOf(p, bits));
      for (const since of job.reads) {
        await go(sim, job.grow + i * job.hold + since);
        await read(i + 1, since, more);
      }
      await go(sim, job.grow + (i + 1) * job.hold);
      if (n > 0 || !job.pics?.includes(i + 1)) continue;
      const levels = await backend.settle(sim, engine.settings);
      const img = await backend.capture(sim, engine.settings, engine.view, canvas.width, canvas.height, levels);
      const c = new OffscreenCanvas(img.width, img.height);
      c.getContext('2d')!.putImageData(img, 0, 0);
      const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
      let text = '';
      for (let q = 0; q < bytes.length; q += 0x8000) text += String.fromCharCode(...bytes.subarray(q, q + 0x8000));
      await disk.put(`${job.name.replaceAll(/\W+/g, '-')}-${i + 1}-${bits}.png`, btoa(text));
    }
  }
  engine.destroy();
  backend.destroy();
}

it('counts again', async () => {
  const book = await disk.book();
  for (const job of await disk.jobs())
    try {
      await (job.way === 'scene' ? scenes(job, book) : tiles(job, book));
    } catch (e) {
      await disk.row(JSON.stringify({ job: job.name, error: String(e).slice(0, 400) }));
    }
}, 36_000_000);
