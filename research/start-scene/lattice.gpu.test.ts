// The start scene Three strains (`three-networks`) on a lattice of a given side, sample by sample (ADR 0106). Not a
// test of the app: it runs only when asked, with the configuration research/vitest.config.ts. It writes one file of
// JSON lines per seed to research/start-scene/out/<name>-s<seed>.jsonl, and PNG pictures as base64 text
// (<name>-s<seed>-<step>.png.b64; `node research/start-scene/pictures.mjs` turns them into PNG files).
//
//   VITE_SIDE=1024 VITE_SEEDS=1-10 VITE_STEPS=30000 npx vitest run --config research/vitest.config.ts \
//     research/start-scene/lattice.gpu.test.ts
//
// Environment variables:
// - VITE_SIDE: the side of the lattice; 0 or none: the scene's own lattice. VITE_KIND: webgpu or webgl2.
// - VITE_SEEDS: seeds, as `1-10` or `1,3,5`. VITE_STEPS: the last step.
// - VITE_EVERY: the steps between two samples (250 to step 4,000 and this from there on; default 500).
// - VITE_SNAPS: the steps of a picture, for the first seed of the list only. VITE_NAME: the start of the file names.
//
// A sample holds:
// - `ms`: the wall time of a step since the last sample, in steps of 50 with a wait for the GPU after each.
// - `alive`: the agents of each strain.
// - `covered`: the food sites that each strain covers: a cell of the site holds more than 1 of the strain's trail, as in
//   tests/pictures/scenes.spec.ts (ADR 0064).
// - `trail`: the share of the cells of the dish that hold any trail. The dish is full near 1.
// - `contact`: cells of the dish where two strains or more hold more than 1 of their trail: the meshes touch.
// - `tubes`: the cells of each strain that hold a tube body (flow memory from FLOW.bodyLow on).
// - `nets`: the parts of the tubes of each strain, 8 neighbours, with at least 30 cells.
// - `fed`: the food sites that the largest part of the tubes of each strain touches (a food cell or a neighbour).
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { dishRadius } from '../../src/engine/brush';
import { Engine } from '../../src/engine/engine';
import { FLOW } from '../../src/engine/flow';
import { WebGl2Backend } from '../../src/engine/gl/backend';
import type { Backend } from '../../src/engine/types';
import { WebGpuBackend } from '../../src/engine/webgpu';
import { constrain } from '../../src/model/params';
import { presetById } from '../../src/model/presets';

const OUT = 'research/start-scene/out/';
const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const SIDE = Number(env.VITE_SIDE ?? 0);
const KIND = env.VITE_KIND ?? 'webgpu';
const STEPS = Number(env.VITE_STEPS ?? 12000);
const EVERY = Number(env.VITE_EVERY ?? 500);
const SNAPS = (env.VITE_SNAPS ?? '').split(',').filter(Boolean).map(Number);
const NAME = env.VITE_NAME ?? `lattice-${String(SIDE || 'scene')}-${KIND}`;
const SEEDS = (env.VITE_SEEDS ?? '1').split(',').flatMap((part) => {
  const [from = 0, to = from] = part.split('-').map(Number);
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
});
/** The smallest part of the tubes of a strain that counts as a network. */
const PART = 30;

function b64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The site of each food cell (4 neighbours), or −1; and the count of sites. */
function foodSites(bytes: Uint8Array, w: number, h: number): [Int32Array, number] {
  const site = new Int32Array(w * h).fill(-1);
  let sites = 0;
  for (let c = 0; c < w * h; c++) {
    if ((bytes[c * 4 + 1] ?? 0) < 128 || site[c] !== -1) continue;
    const stack = [c];
    site[c] = sites;
    for (let k = stack.pop(); k !== undefined; k = stack.pop())
      for (const m of [k + 1, k - 1, k + w, k - w]) {
        const beside = m >= 0 && m < w * h && Math.abs((m % w) - (k % w)) <= 1;
        if (beside && (bytes[m * 4 + 1] ?? 0) >= 128 && site[m] === -1) {
          site[m] = sites;
          stack.push(m);
        }
      }
    sites++;
  }
  return [site, sites];
}

/** The parts of the cells in `on` (8 neighbours): the sizes of the parts and the part of each cell, or −1. */
function parts(on: Uint8Array, w: number, h: number): [number[], Int32Array] {
  const part = new Int32Array(w * h).fill(-1);
  const sizes: number[] = [];
  const stack = new Int32Array(w * h);
  for (let c = 0; c < w * h; c++) {
    if (!on[c] || part[c] !== -1) continue;
    const id = sizes.length;
    let top = 0;
    let size = 0;
    stack[top++] = c;
    part[c] = id;
    while (top > 0) {
      const k = stack[--top] ?? 0;
      size++;
      const [x, y] = [k % w, Math.floor(k / w)];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [nx, ny] = [x + dx, y + dy];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const m = ny * w + nx;
          if (on[m] && part[m] === -1) {
            part[m] = id;
            stack[top++] = m;
          }
        }
    }
    sizes.push(size);
  }
  return [sizes, part];
}

it('runs the start scene on a lattice and writes its samples', async () => {
  for (const seed of SEEDS) {
    const preset = presetById('three-networks');
    if (!preset) throw new Error('no scene three-networks');
    const base = preset.settings();
    const settings = constrain({ ...base, seed, ...(SIDE > 0 ? { lattice: [SIDE, SIDE] as [number, number] } : {}) });
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [1000, 1000];
    const backend: Backend = KIND === 'webgpu' ? await WebGpuBackend.create(canvas) : WebGl2Backend.create(canvas);
    const engine = await Engine.create(canvas, settings, undefined, backend);
    await engine.load(settings, preset.env ?? []);
    const sim = engine.sim;
    const { width: w, height: h } = sim;
    if (SIDE > 0 && (w !== SIDE || h !== SIDE)) throw new Error(`the grid is ${String(w)} × ${String(h)}`);
    const count = settings.strains.length;
    const R = dishRadius(w, h);
    const dish = new Uint8Array(w * h);
    let dishCells = 0;
    for (let c = 0; c < w * h; c++)
      if (Math.hypot((c % w) + 0.5 - w / 2, Math.floor(c / w) + 0.5 - h / 2) <= R) {
        dish[c] = 1;
        dishCells++;
      }
    const [site, sites] = foodSites(await sim.readEnv(), w, h);
    const rows: string[] = [];
    let ms = 0;
    const sample = async () => {
      const alive = (await sim.alive()).slice(0, count);
      const trail = await sim.readTrail();
      const covered: number[] = [];
      for (let k = 0; k < count; k++) {
        const got = new Set<number>();
        for (let c = 0; c < w * h; c++)
          if ((site[c] ?? -1) !== -1 && (trail[c * 4 + k] ?? 0) > 1) got.add(site[c] ?? 0);
        covered.push(got.size);
      }
      let [held, contact] = [0, 0];
      for (let c = 0; c < w * h; c++) {
        if (!dish[c]) continue;
        let [any, many] = [0, 0];
        for (let k = 0; k < 4; k++) any += trail[c * 4 + k] ?? 0;
        for (let k = 0; k < count; k++) if ((trail[c * 4 + k] ?? 0) > 1) many++;
        if (any > 2 ** -10) held++;
        if (many >= 2) contact++;
      }
      const tubes: number[] = [];
      const nets: number[] = [];
      const fed: number[] = [];
      for (let k = 0; k < count; k++) {
        const memory = await sim.readFlow(k);
        const on = new Uint8Array(w * h);
        let t = 0;
        for (let c = 0; c < w * h; c++)
          if ((memory[c * 4 + 1] ?? 0) >= FLOW.bodyLow) {
            on[c] = 1;
            t++;
          }
        tubes.push(t);
        const [sizes, part] = parts(on, w, h);
        nets.push(sizes.filter((s) => s >= PART).length);
        // Without a tube the strain feeds no site.
        const largest = sizes.length > 0 ? sizes.indexOf(Math.max(...sizes)) : -2;
        const touched = new Set<number>();
        for (let c = 0; c < w * h; c++) {
          const s = site[c] ?? -1;
          if (s === -1 || touched.has(s)) continue;
          const [x, y] = [c % w, Math.floor(c / w)];
          for (let dy = -1; dy <= 1 && !touched.has(s); dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const [nx, ny] = [x + dx, y + dy];
              if (nx >= 0 && ny >= 0 && nx < w && ny < h && part[ny * w + nx] === largest) {
                touched.add(s);
                break;
              }
            }
        }
        fed.push(touched.size);
      }
      rows.push(
        JSON.stringify({
          step: sim.step,
          ms: +ms.toFixed(3),
          alive,
          covered,
          sites,
          trail: +(held / dishCells).toFixed(4),
          contact,
          tubes,
          nets,
          fed,
        }),
      );
    };
    const write = () => commands.writeFile(`${OUT}${NAME}-s${String(seed)}.jsonl`, rows.join('\n') + '\n');
    await sample();
    const snaps = seed === SEEDS[0] ? SNAPS : [];
    while (sim.step < STEPS) {
      const every = sim.step < 4000 ? 250 : EVERY;
      const next = Math.min(STEPS, (Math.floor(sim.step / every) + 1) * every);
      const t0 = performance.now();
      const from = sim.step;
      while (sim.step < next) {
        sim.run(Math.min(50, next - sim.step));
        await sim.finish();
      }
      ms = (performance.now() - t0) / Math.max(1, sim.step - from);
      await sample();
      if (snaps.includes(sim.step)) {
        engine.fitView();
        const blob = await engine.snapshot();
        await commands.writeFile(
          `${OUT}${NAME}-s${String(seed)}-${String(sim.step)}.png.b64`,
          b64(new Uint8Array(await blob.arrayBuffer())),
        );
      }
      if (rows.length % 10 === 0) await write();
    }
    await write();
    engine.destroy();
  }
}, 86_400_000);
