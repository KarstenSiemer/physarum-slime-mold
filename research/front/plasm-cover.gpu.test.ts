// The measure behind ADR 0104: where the start scene draws its plasm pale, and where the film of the slime shows through
// the plasm. Not a test of the app.
//
// The scene 'three-networks' runs as the app runs it (2 steps per frame, the levels of the frames), for each lattice of
// VITE_LATTICES and each seed of VITE_SEEDS. At the steps of VITE_AT it records, over the cells that hold an agent:
// - the levels: the gain the frame draws with, the black level, and the white level, floor and gain of a measurement
//   of the same state (Backend.measured());
// - the light of the picture, (picture − black) × gain, and of the model, (trail − black) × gain, both summed over
//   the strains; the shares below 0.14 (the plasm hides less than all of the film, FILM_HIDES) and below 1.08 (the gel
//   is not yet of its full colour, render.wgsl gel());
// - the cover of the film by the plasm (plasmCover): as the picture gave it before ADR 0104, as the rule of ADR 0104
//   gives it, and the ideal, the larger of the cover of the picture and of the model's trail;
// - the factor of the radius of the tubes (tubes.wgsl `roots`), and the share of tube cells (a root of 0.84 or more)
//   whose light is below 1.08.
// The same counts over every cell whose plasm in the model hides some of the film (a light of 0.02 or more). And of each picture at VITE_PICS: the share of the lit
// pixels that are pale (the smallest channel at least 0.55 of the largest).
//
//   VITE_LABEL=before npx vitest run --config research/vitest.config.ts research/front/plasm-cover.gpu.test.ts
//
// The record is research/front/out/cover/<label>/record.jsonl, the pictures beside it.
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../src/engine/engine';
import type { Measured } from '../../src/engine/exposure';
import { equilibrium } from '../../src/engine/sizing';
import { TUBES } from '../../src/engine/tubes';
import type { Backend } from '../../src/engine/types';
import { WebGpuBackend } from '../../src/engine/webgpu';
import { constrain, type Settings } from '../../src/model/params';
import { presetById } from '../../src/model/presets';

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const LABEL = env.VITE_LABEL ?? 'before';
const LATTICES = (env.VITE_LATTICES ?? '384,1024').split(',').map(Number);
const SEEDS = (env.VITE_SEEDS ?? '1,2,3').split(',').map(Number);
const AT = (env.VITE_AT ?? '25,50,100,200,400,800').split(',').map(Number);
const PICS = (env.VITE_PICS ?? '100,400,1500').split(',').filter(Boolean).map(Number);
/** The seed whose pictures are taken. */
const PICTURED = Number(env.VITE_PICTURED ?? 1);
const OUT = `research/front/out/cover/${LABEL}`;
const S = TUBES.sheet;

const b64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const png = async (img: ImageData) => {
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d')?.putImageData(img, 0, 0);
  return b64(new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()));
};
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};
const cover = (light: number) => smoothstep(0.02, 0.14, light);
const sum4 = (a: Float32Array, c: number) =>
  (a[c * 4] ?? 0) + (a[c * 4 + 1] ?? 0) + (a[c * 4 + 2] ?? 0) + (a[c * 4 + 3] ?? 0);
const max4 = (a: Float32Array, c: number) =>
  Math.max(a[c * 4] ?? 0, a[c * 4 + 1] ?? 0, a[c * 4 + 2] ?? 0, a[c * 4 + 3] ?? 0);
const share = (n: number, of: number) => (of ? Number((n / of).toFixed(4)) : 0);

/** The counts over a set of cells. */
function counts(
  cells: number[],
  picture: Float32Array,
  model: Float32Array,
  roots: Float32Array,
  gain: number,
  black: number,
) {
  let [p014, p108, m014, n014, tubes, tubes108, noDisc] = [0, 0, 0, 0, 0, 0, 0];
  let [shows, over, apart] = [0, 0, 0];
  let [covOld, covNew, covIdeal] = [0, 0, 0];
  const rootsOf: number[] = [];
  for (const c of cells) {
    const [p, m] = [sum4(picture, c), sum4(model, c)];
    const P = Math.max(p - black, 0) * gain;
    const M = Math.max(m - black, 0) * gain;
    // The rule of ADR 0104 on the centre of a cell: the light of the picture over the sheet.
    const N = Math.max(p / S - black, 0) * gain;
    const [o, n, i] = [cover(P), cover(N), Math.max(cover(P), cover(M))];
    covOld += o;
    covNew += n;
    covIdeal += i;
    if (i - o > 0.1) shows++;
    if (n - i > 0.1) over++;
    if (Math.abs(n - i) > 0.01) apart++;
    if (P < 0.14) p014++;
    if (P < 1.08) p108++;
    if (M < 0.14) m014++;
    if (N < 0.14) n014++;
    if (Math.abs(p - S * m) <= 1e-6 * Math.max(m, 1e-20)) noDisc++;
    const r = roots.length ? max4(roots, c) : 0;
    rootsOf.push(r);
    if (r >= 0.84) {
      tubes++;
      if (P < 1.08) tubes108++;
    }
  }
  const k = cells.length;
  rootsOf.sort((a, b) => a - b);
  return {
    cells: k,
    picture014: share(p014, k),
    picture108: share(p108, k),
    model014: share(m014, k),
    rule014: share(n014, k),
    noDisc: share(noDisc, k),
    cover: { before: share(covOld, k), rule: share(covNew, k), ideal: share(covIdeal, k) },
    filmShowsBefore: share(shows, k),
    ruleOverIdeal: share(over, k),
    ruleApartFromIdeal: share(apart, k),
    rootMedian: Number((rootsOf[Math.floor(k / 2)] ?? 0).toFixed(3)),
    rootZero: share(rootsOf.filter((r) => r === 0).length, k),
    tubes,
    tubes108: share(tubes108, tubes),
  };
}

/** Of a picture: the lit pixels (largest channel 90 or more) and the share of them that are pale. */
function pale(img: ImageData) {
  let [lit, pales] = [0, 0];
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i] ?? 0, d[i + 1] ?? 0, d[i + 2] ?? 0];
    const hi = Math.max(r, g, b);
    if (hi < 90) continue;
    lit++;
    if (Math.min(r, g, b) >= 0.55 * hi) pales++;
  }
  return { lit, pale: share(pales, lit) };
}

it('measures the light and the cover of the plasm in the start scene', { timeout: 7_200_000 }, async () => {
  const preset = presetById('three-networks');
  if (!preset) throw new Error('no start scene');
  const lines: string[] = [];
  for (const side of LATTICES)
    for (const seed of SEEDS) {
      const settings: Settings = constrain({ ...preset.settings(), lattice: [side, side], seed });
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [1000, 1000];
      const backend: Backend = await WebGpuBackend.create(canvas);
      const engine = await Engine.create(canvas, settings, undefined, backend);
      await engine.load(settings, preset.env ?? []);
      const sim = engine.sim;
      const { width: w, height: h } = sim;
      const fallback = 0.4 / equilibrium(engine.settings);
      lines.push(JSON.stringify({ side, seed, w, h, agents: sim.agents, fallback }));
      const until = Math.max(...AT, ...(seed === PICTURED ? PICS : []));
      const due = [...new Set([...AT, ...(seed === PICTURED ? PICS : [])])].sort((a, b) => a - b);
      let now = 0;
      while (sim.step < until) {
        now += 1000 / 60;
        // The measurement of a frame lands after the frame is drawn: the frame draws with the levels of before.
        const gain = backend.levels().gain || fallback;
        const black = backend.levels().black;
        engine.frame(now, 2);
        await sim.finish();
        await new Promise((r) => setTimeout(r, 0));
        const k = sim.step;
        if (k < (due[0] ?? Infinity)) continue;
        const target = due.shift() ?? k;
        const m = (await backend.measured(sim)) as Partial<Measured>;
        const picture = await sim.readPicture();
        const model = await sim.readView();
        const roots = await sim.readTubeRoots();
        const agents = await sim.readAgents();
        const held = new Uint8Array(w * h);
        const agentCells: number[] = [];
        for (const a of agents) {
          if (!(a.bits & 4)) continue;
          const c = Math.floor(a.y) * w + Math.floor(a.x);
          if (c < 0 || c >= w * h || held[c]) continue;
          held[c] = 1;
          agentCells.push(c);
        }
        const plasmCells: number[] = [];
        // The cells whose plasm in the model hides some of the film: a light of 0.02 or more.
        for (let c = 0; c < w * h; c++) if ((sum4(model, c) - black) * gain >= 0.02) plasmCells.push(c);
        const record: Record<string, unknown> = {
          side,
          seed,
          target,
          step: k,
          gain: Number(gain.toFixed(4)),
          black: Number(black.toFixed(5)),
          measured:
            m.floor === undefined ? undefined : { gain: m.gain, white: m.white, floor: m.floor, black: m.black },
          agents: counts(agentCells, picture, model, roots, gain, black),
          plasm: counts(plasmCells, picture, model, roots, gain, black),
        };
        if (seed === PICTURED && PICS.includes(target)) {
          const img = await engine.capture();
          record.picture = pale(img);
          const name = `${OUT}/L${side}-s${seed}-${String(target).padStart(4, '0')}.png.b64`;
          await commands.writeFile(name, await png(img));
        }
        lines.push(JSON.stringify(record));
        await commands.writeFile(`${OUT}/record.jsonl`, lines.join('\n') + '\n');
      }
      engine.destroy();
    }
});
