// The whole net (ADR 0145) on both backends, in Chromium with real GPU APIs (ADR 0010): the glow, paper and the gel
// against the CPU reference of net-reference.ts, a thin line beside a thick tube, the trail that one agent leaves, and
// both backends against each other.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { hexToLinear } from '../model/color';
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import { WebGl2Backend } from './gl/backend';
import { agentsPixel, type Field, gelPixel, splineAt } from './look-reference';
import { netMarks, netOf } from './net';
import { NET_CLEAR, netCell } from './net-reference';
import { BACKGROUND, GEL_FX } from './render';
import type { Backend, Levels, Sim, View } from './types';
import { WebGpuBackend } from './webgpu';

const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};

const [W, H, SIZE] = [96, 96, 96];
const view: View = { center: [W / 2, H / 2], scale: 1 };
const LEVELS: Levels = { gain: 0.05, black: 4, strand: 1 };

const scene = (patch: Partial<Settings>): Settings => ({
  ...defaultSettings(),
  boundary: 'box',
  layout: 'empty',
  seed: 7,
  strains: [0, 1, 2].map((i) => ({ ...defaultStrain(i), deposit: 5, decay: 0.1 })),
  diffusion: 1,
  bloom: 0,
  ...patch,
});

/** Tubes, thin lines and dust of three strains, which cross each other: the trail of 4 strains per cell. */
function net() {
  const trail = new Float32Array(W * H * 4);
  const tube = (d: number, wide: number, high: number) => high * Math.exp(-((d / wide) ** 2));
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = (y * W + x) * 4;
      trail[c] = tube(x - 24, 4, 30) + tube(y - 20, 0.7, 3) + tube(x + y - 120, 1, 2);
      trail[c + 1] = tube(y - 60, 3, 18) + tube(x - y - 10, 0.8, 4);
      trail[c + 2] = tube(x - 70, 0.6, 2.5) + ((x * 7919 + y * 104729) % 97 < 3 ? 1.2 : 0);
    }
  return trail;
}

const fieldsOf = (trail: Float32Array): Field[] =>
  [0, 1, 2].map((i) => (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : (trail[(y * W + x) * 4 + i] ?? 0)));

const at = (img: ImageData, x: number, y: number) => {
  const i = (y * img.width + x) * 4;
  return [img.data[i] ?? 0, img.data[i + 1] ?? 0, img.data[i + 2] ?? 0] as const;
};

/** The largest difference of a channel to `want` over the pixels more than 3 cells inside the box. */
function apart(img: ImageData, want: (p: [number, number]) => readonly number[]) {
  let worst = 0;
  for (let y = 3; y < SIZE - 3; y++)
    for (let x = 3; x < SIZE - 3; x++) {
      const w = want([x + 0.5, y + 0.5]);
      at(img, x, y).forEach((v, k) => (worst = Math.max(worst, Math.abs(v - (w[k] ?? 0)))));
    }
  return worst;
}

function maxDiff(a: ImageData, b: ImageData) {
  let max = 0;
  a.data.forEach((v, i) => (max = Math.max(max, Math.abs(v - (b.data[i] ?? 0)))));
  return max;
}

const levelsOf = (s: Settings) => netOf(s, LEVELS.gain * 2 ** s.exposure, LEVELS.black, [1, 1, 1, 1]);

describe.each(Object.entries(BACKENDS))('the whole net on %s', (_kind, create) => {
  let backend: Backend;
  const live: Sim[] = [];

  beforeAll(async () => {
    backend = await create(document.createElement('canvas'));
  }, 600_000);
  afterEach(() => {
    for (const s of live.splice(0)) s.destroy();
  });
  afterAll(() => {
    backend.destroy();
  });

  async function make(trail: Float32Array, s = scene({})) {
    const sim = await backend.createSim(s, W, H, 1);
    live.push(sim);
    sim.writeTrail(trail);
    await sim.finish();
    return sim;
  }

  it('draws the glow of three strains as the CPU reference, without and with Fine traces', async () => {
    const trail = net();
    const sim = await make(trail);
    for (const fineTraces of [0, 1]) {
      const s = scene({ style: 'glow', fineTraces });
      const cells = new Map<number, number[]>();
      const cell = (x: number, y: number) => {
        const key = (y + 9) * 1000 + x + 9;
        const known = cells.get(key) ?? netCell(fieldsOf(trail), x, y, levelsOf(s));
        cells.set(key, known);
        return known;
      };
      const colors = s.strains.map((k) => hexToLinear(k.color));
      const img = await backend.capture(sim, s, view, SIZE, SIZE, LEVELS);
      const want = (p: [number, number]) =>
        agentsPixel(
          [0, 1, 2].map((i) => splineAt((x, y) => cell(x, y)[i] ?? 0, p)),
          colors,
          hexToLinear(BACKGROUND.glow),
          1,
        );
      expect(apart(img, want), `Fine traces ${String(fineTraces)}`).toBeLessThanOrEqual(2);
    }
  }, 120_000);

  it('draws the gel of one strain as the CPU reference, always clear', async () => {
    const trail = net().map((t, i) => (i % 4 === 0 ? t : 0));
    const sim = await make(trail);
    for (const [gelDepth, clearGel] of [
      [1, 0],
      [1.5, 1],
    ] as const) {
      const s = scene({ style: 'gel', gelDepth, clearGel, fineTraces: 0.5 });
      const high: Field = (x, y) => (netCell(fieldsOf(trail), x, y, levelsOf(s))[0] ?? 0) * gelDepth;
      const img = await backend.capture(sim, s, view, SIZE, SIZE, LEVELS);
      const color = hexToLinear(s.strains[0]?.color ?? '#ffffff');
      const beyond: Field = (x, y) => Math.max(-x, -y, x - W, y - H);
      const want = (p: [number, number]) =>
        gelPixel(high, p, color, hexToLinear(BACKGROUND.gel), GEL_FX.mild, {
          clearGel: 1,
          relief: 0,
          beyond,
          ends: NET_CLEAR,
        });
      expect(apart(img, want), `Gel depth ${String(gelDepth)}`).toBeLessThanOrEqual(4);
    }
  }, 120_000);

  it('shows a line below the black level beside a tube, which the levels of the frame alone do not', async () => {
    const trail = new Float32Array(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 20; x < 32; x++) trail[(y * W + x) * 4] = 30;
      trail[(y * W + 60) * 4 + 1] = 3; // the black level is 4
    }
    const sim = await make(trail);
    for (const style of ['gel', 'glow', 'paper'] as const)
      for (const scale of [1, 2, 3]) {
        const strength = async (s: Settings) => {
          const img = await backend.capture(sim, s, { ...view, scale }, SIZE, SIZE, LEVELS);
          const x = Math.round((60 - W / 2) / scale + SIZE / 2);
          const ground = at(img, Math.round((80 - W / 2) / scale + SIZE / 2), SIZE / 2);
          return Math.max(
            ...[-1, 0, 1].flatMap((d) => at(img, x + d, SIZE / 2).map((v, k) => Math.abs(v - (ground[k] ?? 0)))),
          );
        };
        const name = `${style} at ${String(scale)}`;
        expect(await strength(scene({ style })), name).toBeGreaterThan(4); // the dither and the light of the ground stay within 2
        expect(await strength(scene({ style, collisions: true })), name).toBeLessThanOrEqual(2);
      }
  }, 120_000);

  it('finds at least the mark in the cell of an agent on open ground', async () => {
    for (const diffusion of [1, 2, 3]) {
      const s = scene({ diffusion });
      const sim = await backend.createSim(s, W, H, 3);
      live.push(sim);
      for (let i = 0; i < 3; i++) sim.writeAgent(i, { x: 20.5 + 25 * i, y: 48.5, heading: 1, bits: 4 | i });
      sim.update(s);
      sim.run(1);
      await sim.finish();
      const trail = await sim.readTrail();
      const marks = netMarks(s, [1, 1, 1, 1]);
      for (const i of [0, 1, 2]) {
        let most = 0;
        for (let c = 0; c < W * H; c++) most = Math.max(most, trail[c * 4 + i] ?? 0);
        expect(most / (marks[i] ?? 0), `${String(diffusion)} passes, strain ${String(i)}`).toBeGreaterThan(0.999);
      }
    }
  }, 120_000);
});

describe('the whole net on both backends', () => {
  it('draws the same pictures on WebGPU and WebGL2, also zoomed out and beside walls and food', async () => {
    const pair = await Promise.all(Object.values(BACKENDS).map((create) => create(document.createElement('canvas'))));
    const sims: [Backend, Sim][] = [];
    try {
      for (const b of pair) {
        const sim = await b.createSim(scene({}), W, H, 1);
        sims.push([b, sim]);
        sim.writeTrail(net());
        sim.paint([
          { kind: 'wall', from: [10, 40], to: [50, 44], radius: 1.5 },
          { kind: 'food', from: [70, 70], to: [70, 70], radius: 6 },
        ]);
        await sim.finish();
      }
      for (const patch of [
        { style: 'gel' },
        { style: 'gel', fineTraces: 1, relief: 1, gelDepth: 1.5, balance: 1 },
        { style: 'glow', fineTraces: 1 },
        { style: 'glow', bloom: 1 },
        { style: 'paper' },
      ] as Partial<Settings>[])
        for (const scale of [1 / 3, 1, 2, 5]) {
          const levels: Levels = { ...LEVELS, whites: [30, 18, 3, 0] };
          const v: View = { center: [W / 2 + 0.3, H / 2 - 0.2], scale };
          const [a, b] = (await Promise.all(
            sims.map(([backend, sim]) => backend.capture(sim, scene(patch), v, SIZE, SIZE, levels)),
          )) as [ImageData, ImageData];
          expect(maxDiff(a, b), `${JSON.stringify(patch)} at ${String(scale)}`).toBeLessThanOrEqual(3);
        }
    } finally {
      for (const [, s] of sims) s.destroy();
      for (const b of pair) b.destroy();
    }
  }, 600_000);
});
