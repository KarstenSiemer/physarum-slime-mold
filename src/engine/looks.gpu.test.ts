// The looks of ADR 0113 on both backends, in Chromium with real GPU APIs (ADR 0010): Balance strains, Detail from
// agents, Gel depth and Clear thin gel, each against a picture that it must equal, or against the CPU.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import { levelWithin, strainWhites } from './exposure';
import { WebGl2Backend } from './gl/backend';
import type { Backend, Levels, Sim, View } from './types';
import { WebGpuBackend } from './webgpu';

const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};

// WebGL2 measures the levels on a grid of samples 160 wide (gl/backend.ts SAMPLES): on this grid a sample is a cell.
const [W, H] = [160, 100];
const CELLS = W * H;
const SIZE = 160;
const view: View = { center: [W / 2, H / 2], scale: 1 };

const scene = (patch: Partial<Settings>): Settings => ({
  ...defaultSettings(),
  boundary: 'box',
  layout: 'empty',
  seed: 7,
  strains: [defaultStrain(0), defaultStrain(1)],
  bloom: 0,
  ...patch,
});

function luma(img: ImageData, x: number, y: number) {
  const i = (y * img.width + x) * 4;
  return 0.2126 * (img.data[i] ?? 0) + 0.7152 * (img.data[i + 1] ?? 0) + 0.0722 * (img.data[i + 2] ?? 0);
}

/** The mean luma of the pixels of `img` in the columns [x0, x1). */
function band(img: ImageData, x0: number, x1: number) {
  let sum = 0;
  for (let y = 10; y < img.height - 10; y++) for (let x = x0; x < x1; x++) sum += luma(img, x, y);
  return sum / ((img.height - 20) * (x1 - x0));
}

function maxDiff(a: ImageData, b: ImageData, x0 = 0, x1 = a.width) {
  let max = 0;
  for (let y = 0; y < a.height; y++)
    for (let x = x0; x < x1; x++)
      for (let k = 0; k < 3; k++) {
        const i = (y * a.width + x) * 4 + k;
        max = Math.max(max, Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0)));
      }
  return max;
}

/** A trail of strain 0 at `a` in the left half of the grid, and of strain 1 at `b` in the right half. */
function halves(a: number, b: number) {
  const trail = new Float32Array(CELLS * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      // A ramp, so that the gel has a relief to light.
      const ramp = 0.5 + 0.5 * Math.sin((x * Math.PI) / 20) ** 2;
      if (x < W / 2) trail[c * 4] = a * ramp;
      else trail[c * 4 + 1] = b * ramp;
    }
  return trail;
}

describe.each(Object.entries(BACKENDS))('the looks on %s', (_kind, create) => {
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

  async function make(settings: Settings, agents = 1) {
    const sim = await backend.createSim(settings, W, H, agents);
    live.push(sim);
    return sim;
  }

  it('measures the white level of each strain as the CPU does from the trail of each strain', async () => {
    const s = scene({ balance: 1 });
    const sim = await make(s);
    sim.writeTrail(halves(4, 0.25));
    await sim.finish();
    // A frame with Balance strains turns on the histogram of each strain.
    await backend.capture(sim, s, view, SIZE, SIZE);
    const l = await backend.measured(sim);
    const picture = await sim.readPicture();
    const binOf = (t: number) => Math.min(63, Math.max(0, Math.floor((Math.log2(t) + 10) * 2)));
    const bins = [0, 1, 2, 3].map((lane) => {
      const b = new Array<number>(64).fill(0);
      for (let c = 0; c < CELLS; c++) {
        const t = picture[c * 4 + lane] ?? 0;
        if (t > 0) b[binOf(t)] = (b[binOf(t)] ?? 0) + 1;
      }
      return b;
    });
    const want = strainWhites(bins, CELLS);
    expect(want[0]).toBe(levelWithin(bins[0] ?? [], CELLS, 0.01));
    expect([want[0] ?? 0, want[1] ?? 0].every((w) => w > 0)).toBe(true);
    expect(l.whites).toEqual(want);
  }, 120_000);

  it('draws a weak strain with Balance strains as it draws a strong one without', async () => {
    // Strain 1 lays a tenth of the trail of strain 0. With a factor of 10 on strain 1 the right half must be the
    // picture of a trail of strain 1 as strong as that of strain 0.
    const levels: Levels = { gain: 0.5, black: 0, strand: 1, whites: [1, 0.1, 0, 0] };
    for (const style of ['glow', 'gel'] as const) {
      const weak = await make(scene({}));
      weak.writeTrail(halves(1, 0.1));
      const strong = await make(scene({}));
      strong.writeTrail(halves(1, 1));
      await Promise.all([weak.finish(), strong.finish()]);
      const off = await backend.capture(weak, scene({ style }), view, SIZE, SIZE, levels);
      const balanced = await backend.capture(weak, scene({ style, balance: 1 }), view, SIZE, SIZE, levels);
      const want = await backend.capture(strong, scene({ style }), view, SIZE, SIZE, levels);
      expect(band(balanced, 100, 150), style).toBeGreaterThan(band(off, 100, 150) + 10);
      // The dither of a frame differs by a step at most; the edge between the halves mixes both strains.
      expect(maxDiff(balanced, want, 90, SIZE), style).toBeLessThanOrEqual(2);
      // Balance strains 0 changes nothing but the dither of the frame on WebGPU.
      expect(
        maxDiff(await backend.capture(weak, scene({ style, balance: 0 }), view, SIZE, SIZE, levels), off),
      ).toBeLessThanOrEqual(2);
    }
  }, 120_000);

  it('draws the agents with Detail from agents where they lay no trail', async () => {
    // Agents that lay no trail, in the left half of the grid: without the detail the picture shows the ground only.
    const s = scene({ strains: [{ ...defaultStrain(0), deposit: 0, stepSize: 0.2 }] });
    const sim = await make(s, 4000);
    for (let i = 0; i < 4000; i++)
      sim.writeAgent(i, { x: 10.5 + (i % 60), y: 10.5 + Math.floor(i / 60), heading: 0, bits: 4 });
    sim.run(1);
    await sim.finish();
    const levels: Levels = { gain: 0.5, black: 0, strand: 1 };
    for (const style of ['glow', 'gel'] as const) {
      const off = await backend.capture(sim, { ...s, style }, view, SIZE, SIZE, levels);
      const on = await backend.capture(sim, { ...s, style, detail: 1 }, view, SIZE, SIZE, levels);
      // The agents lie in columns 10 to 70; no agent lies right of column 100.
      expect(band(on, 25, 55), style).toBeGreaterThan(band(off, 25, 55) + 20);
      expect(Math.abs(band(on, 110, 150) - band(off, 110, 150)), style).toBeLessThan(1);
    }
  }, 120_000);

  it('keeps the picture of the gel at Gel depth 1 and Clear thin gel 0, and changes it otherwise', async () => {
    const levels: Levels = { gain: 0.5, black: 0, strand: 1 };
    const sim = await make(scene({}));
    sim.writeTrail(halves(1, 0.3));
    await sim.finish();
    const gel = (patch: Partial<Settings>) =>
      backend.capture(sim, scene({ style: 'gel', ...patch }), view, SIZE, SIZE, levels);
    const base = await gel({});
    // The dither of a frame differs by a step at most on WebGPU.
    expect(maxDiff(await gel({ gelDepth: 1, clearGel: 0 }), base)).toBeLessThanOrEqual(2);
    expect(maxDiff(await gel({ gelDepth: 0.5 }), base)).toBeGreaterThan(8);
    expect(maxDiff(await gel({ clearGel: 1 }), base)).toBeGreaterThan(8);
  }, 120_000);
});
