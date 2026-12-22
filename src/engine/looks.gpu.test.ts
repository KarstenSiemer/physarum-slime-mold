// The looks of ADR 0113 and ADR 0114 on both backends, in Chromium with real GPU APIs (ADR 0010): Balance strains,
// Detail from agents, Gel depth and Clear thin gel, and the agents style with one agent per cell, each against a
// picture that it must equal, against the CPU references of look-reference.ts, or against the other backend.
import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { hexToLinear } from '../model/color';
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import { levelWithin, strainWhites } from './exposure';
import { WebGl2Backend } from './gl/backend';
import heightFrag from './gl/glsl/height.frag?raw';
import renderFrag from './gl/glsl/render.frag?raw';
import { agentsPixel, agentsTent, meanReference } from './look-reference';
import { AGENT_CELL, BACKGROUND, MEAN_SHARE } from './render';
import renderWgsl from './shaders/render.wgsl?raw';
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

function once(source: string, from: string, to: string) {
  if (source.split(from).length !== 2) throw new Error(`Not found once: ${from}`);
  return source.replace(from, to);
}

/** `source` with each pair [from, to] of `edits` replaced, each found once. */
const edited = (source: string, edits: [string, string][]) => edits.reduce((t, [a, b]) => once(t, a, b), source);

/**
 * The render shaders without the code of the looks of ADR 0113: the lines of main before them, as far as the gel, the
 * glow and paper draw them. The gains of Balance strains, the mix of the mean of the agents, Gel depth and Clear thin
 * gel are gone. The bloom keeps its factor of the strains, which is exactly 1 there while Balance strains is off.
 */
const WITHOUT_LOOKS = {
  wgsl: edited(renderWgsl, [
    ['  var v = levels(raw * V.gains);', '  var v = levels(raw);'],
    [
      '  let t = trailAt(c) * V.gains;\n  var y = (t.x + t.y + t.z + t.w - V.fx.y) * V.exposure;\n' +
        '  if (V.look.x > 0.0) { y = mix(y, meanSmooth(c) * V.look.y, V.look.x); }\n  return y * V.look.z;',
      '  let t = trailAt(c);\n  return (t.x + t.y + t.z + t.w - V.fx.y) * V.exposure;',
    ],
    [
      '  let hides = mix(mix(V.gelFx.y, 1.0, full), 1.0 - exp(-GEL_OPACITY * thick(here)), V.look.w);\n' +
        '  return mix(base, lit, body * hides) + spec * body;',
      '  return mix(base, lit, body * mix(V.gelFx.y, 1.0, full)) + spec * body;',
    ],
    [
      '  var g = v;\n  if (V.look.x > 0.0) { g = mix(v, meanFiltered(p) * (V.look.y / V.exposure), V.look.x); }',
      '  let g = v;',
    ],
    ['    let t = trailAt(vec2i(floor(q + 0.5))) * V.gains;', '    let t = trailAt(vec2i(floor(q + 0.5)));'],
  ]),
  glsl: edited(renderFrag, [
    ['  vec4 v = levels(raw * V.gains);', '  vec4 v = levels(raw);'],
    [
      '  float hides = mix(mix(V.gelFx.y, 1.0, full), 1.0 - exp(-GEL_OPACITY * thick(here)), V.look.w);\n' +
        '  return mix(base, lit, body * hides) + spec * body;',
      '  return mix(base, lit, body * mix(V.gelFx.y, 1.0, full)) + spec * body;',
    ],
    ['  vec4 g = V.look.x > 0.0 ? mix(v, meanFiltered(p) * (V.look.y / V.exposure), V.look.x) : v;', '  vec4 g = v;'],
    ['    vec4 t = trailAt(ivec2(floor(q + 0.5))) * V.gains;', '    vec4 t = trailAt(ivec2(floor(q + 0.5)));'],
  ]),
  height: edited(heightFrag, [
    [
      '  vec4 t = trailAt(c) * V.gains;\n  float y = (t.x + t.y + t.z + t.w - V.fx.y) * V.exposure;\n' +
        '  if (V.look.x > 0.0) y = mix(y, meanSmooth(c) * V.look.y, V.look.x);\n  return y * V.look.z;',
      '  vec4 t = trailAt(c);\n  return (t.x + t.y + t.z + t.w - V.fx.y) * V.exposure;',
    ],
  ]),
};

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

  it('lifts a weak strain below the black level with Balance strains, in the height and the colour', async () => {
    // Strain 1 lays a tenth of the trail of strain 0, from 0.05 to 0.1, all below the black level 0.3. Each strain is
    // scaled first and the black level goes off after (ADR 0113): with a factor of 10 on strain 1 the right half must
    // be the picture of a trail of strain 1 as strong as that of strain 0, in the colour of every style, in the height
    // of the gel and in the bloom. Black off first drew a relief without colour.
    const levels: Levels = { gain: 0.5, black: 0.3, strand: 1, whites: [1, 0.1, 0, 0] };
    const weak = await make(scene({}));
    weak.writeTrail(halves(1, 0.1));
    const strong = await make(scene({}));
    strong.writeTrail(halves(1, 1));
    await Promise.all([weak.finish(), strong.finish()]);
    for (const patch of [
      { style: 'glow' },
      { style: 'glow', bloom: 1 },
      { style: 'gel' },
      { style: 'paper' },
    ] as Partial<Settings>[]) {
      const name = JSON.stringify(patch);
      const off = await backend.capture(weak, scene(patch), view, SIZE, SIZE, levels);
      const balanced = await backend.capture(weak, scene({ ...patch, balance: 1 }), view, SIZE, SIZE, levels);
      const want = await backend.capture(strong, scene(patch), view, SIZE, SIZE, levels);
      // Without Balance strains the weak strain lies below the black level: the right half is bare ground.
      expect(Math.abs(band(off, 100, 150) - band(off, 152, 158)), name).toBeLessThan(1);
      expect(Math.abs(band(balanced, 100, 150) - band(off, 100, 150)), name).toBeGreaterThan(10);
      // The dither of a frame differs by a step at most; the edge between the halves mixes both strains.
      expect(maxDiff(balanced, want, 90, SIZE), name).toBeLessThanOrEqual(2);
      // Balance strains 0 changes nothing but the dither of the frame on WebGPU.
      expect(
        maxDiff(await backend.capture(weak, scene({ ...patch, balance: 0 }), view, SIZE, SIZE, levels), off),
        name,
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

  it('draws the pixels of the shaders without the looks while they are at their defaults', async () => {
    // Against the render shaders without the code of the looks (WITHOUT_LOOKS): a path that does not run it. Two
    // strains, a wall and food (the variant with the environment), collisions (presence), the bloom, and three zooms.
    const levels: Levels = { gain: 0.5, black: 0.05, strand: 1, whites: [1, 0.3, 0, 0] };
    const cases: { sim: Sim; settings: Settings; view: View }[] = [];
    for (const painted of [false, true]) {
      const s = scene({ bloom: 1, collisions: backend.supportsCollisions });
      const sim = await make(s, 400);
      sim.writeTrail(halves(1, 0.3));
      if (painted)
        sim.paint([
          { kind: 'wall', from: [40, 30], to: [60, 34], radius: 1.5 },
          { kind: 'food', from: [110, 60], to: [110, 60], radius: 6 },
        ]);
      for (let i = 0; i < 400; i++)
        sim.writeAgent(i, { x: 20.5 + ((i * 37) % 120), y: 10.5 + ((i * 11) % 80), heading: 0, bits: 4 | (i % 2) });
      sim.update(s);
      await sim.finish();
      expect(sim.hasEnvironment).toBe(painted);
      for (const style of ['glow', 'gel', 'paper', 'agents'] as const)
        for (const scale of [1 / 4, 1, 2])
          cases.push({ sim, settings: { ...s, style }, view: { center: [W / 2 + 0.3, H / 2 - 0.2], scale } });
    }
    const captures = async () => {
      const out: ImageData[] = [];
      for (const c of cases) out.push(await backend.capture(c.sim, c.settings, c.view, 64, 48, levels));
      return out;
    };
    const hook = backend as WebGpuBackend | WebGl2Backend;
    onTestFinished(() => {
      hook.renderFrom();
    });
    // A new WebGPU renderer counts frames from 0, so both runs dither alike; WebGL2 captures keep the frame.
    if (hook instanceof WebGpuBackend) hook.renderFrom(WITHOUT_LOOKS.wgsl);
    else hook.renderFrom(WITHOUT_LOOKS.glsl, WITHOUT_LOOKS.height);
    const before = await captures();
    hook.renderFrom();
    const now = await captures();
    const apart = now.map((img, i) => maxDiff(img, before[i] ?? img));
    expect(Math.max(...apart), apart.join(' ')).toBe(0);
  }, 240_000);

  it('changes the gel with Gel depth and Clear thin gel', async () => {
    const levels: Levels = { gain: 0.5, black: 0, strand: 1 };
    const sim = await make(scene({}));
    sim.writeTrail(halves(1, 0.3));
    await sim.finish();
    const gel = (patch: Partial<Settings>) =>
      backend.capture(sim, scene({ style: 'gel', ...patch }), view, SIZE, SIZE, levels);
    const base = await gel({});
    expect(maxDiff(await gel({ gelDepth: 0.5 }), base)).toBeGreaterThan(8);
    expect(maxDiff(await gel({ clearGel: 1 }), base)).toBeGreaterThan(8);
  }, 120_000);

  it('keeps the mean of the agents per cell as the CPU reference does', async () => {
    // Two strains of agents that move each step; each frame with Detail from agents takes the agents of its step once.
    // The mean is rgba16float: a half float holds 11 bits, so each frame rounds by 2^-11 of the value at most, and
    // at a share of MEAN_SHARE the rounding of the last frames adds up to 1 / MEAN_SHARE such steps at most. The frames
    // reach that share after the plain mean of their first 1 / MEAN_SHARE frames.
    const s = scene({ style: 'glow', detail: 1 });
    const sim = await make(s, 6000);
    for (let i = 0; i < 6000; i++)
      sim.writeAgent(i, {
        x: 5.5 + ((i * 7919) % 150),
        y: 5.5 + ((i * 104729) % 90),
        heading: (i * 2.39996) % (2 * Math.PI),
        bits: 4 | (i % 2),
      });
    const frames: Float32Array[] = [];
    const last = Math.round(1 / MEAN_SHARE) + 5;
    for (let f = 0; f <= last; f++) {
      sim.run(1);
      await sim.finish();
      frames.push(await sim.readCounts());
      await backend.capture(sim, s, view, 16, 16);
      // A second frame of the same step takes nothing.
      if (f === 3) await backend.capture(sim, s, view, 16, 16);
      if (f === 0 || f === 3 || f === last) {
        const gpu = await (backend as WebGpuBackend | WebGl2Backend).readAgentMean();
        const want = meanReference(frames);
        expect(gpu?.length, `frame ${String(f)}`).toBe(want.length);
        let worst = 0;
        let held = 0;
        for (let i = 0; i < want.length; i++) {
          const w = want[i] ?? 0;
          worst = Math.max(worst, Math.abs((gpu?.[i] ?? 0) - w) / Math.max(1, Math.abs(w)));
          if (w > 0) held++;
        }
        expect(held, `frame ${String(f)}`).toBeGreaterThan(1000);
        expect(worst, `frame ${String(f)}`).toBeLessThanOrEqual(2 ** -11 / MEAN_SHARE);
      }
    }
  }, 120_000);

  it('draws the agents with one agent per cell as the tent filter of the CPU reference', async () => {
    if (!backend.supportsCollisions) return; // WebGL2 without float blending has no collision mode
    // Agents in a pattern of rows and gaps, of strain 0, at about a third of the cells, and a full block.
    const cells = new Float32Array(CELLS * 4);
    const placed: [number, number][] = [];
    for (let y = 4; y < H - 4; y++)
      for (let x = 4; x < W - 4; x++) {
        const row = Math.floor(y / 6) % 2 === 0;
        const block = x > 120 && y > 60;
        if (block || (row && (x * 31 + y * 17) % 3 === 0)) placed.push([x, y]);
      }
    const base = scene({ boundary: 'box' });
    const sim = await make(base, placed.length);
    placed.forEach(([x, y], i) => {
      sim.writeAgent(i, { x: x + 0.5, y: y + 0.5, heading: 0, bits: 4 });
      cells[(y * W + x) * 4] = 1;
    });
    const rule = { ...base, collisions: true, style: 'agents' as const };
    sim.update(rule); // switching the rule on builds the occupancy
    await sim.finish();
    const color = hexToLinear(rule.strains[0]?.color ?? '#ffffff');
    const ground = hexToLinear(BACKGROUND.agents);
    for (const scale of [1 / 4, 1, 2, 5]) {
      const v: View = { center: [W / 2 + 0.37, H / 2 - 0.21], scale };
      const img = await backend.capture(sim, rule, v, SIZE, SIZE);
      let worst = 0;
      let lit = 0;
      for (let py = 0; py < SIZE; py++)
        for (let px = 0; px < SIZE; px++) {
          const p: [number, number] = [
            (px + 0.5 - SIZE / 2) * scale + v.center[0],
            (py + 0.5 - SIZE / 2) * scale + v.center[1],
          ];
          // Away from the edge of the box, which the picture ramps over a pixel.
          if (Math.min(p[0], p[1], W - p[0], H - p[1]) < 2 * Math.max(scale, 1)) continue;
          const want = agentsPixel(agentsTent(cells, W, H, p, scale), [color], ground, AGENT_CELL);
          for (let k = 0; k < 3; k++)
            worst = Math.max(worst, Math.abs((img.data[(py * SIZE + px) * 4 + k] ?? 0) - (want[k] ?? 0)));
          if (want[0] + want[1] + want[2] > 120) lit++;
        }
      expect(lit, `scale ${String(scale)}`).toBeGreaterThan(200);
      // The dither moves a channel by 1 at most, and the byte rounds.
      expect(worst, `scale ${String(scale)}`).toBeLessThanOrEqual(2);
    }
  }, 120_000);
});

describe('the looks on both backends', () => {
  const backends: Backend[] = [];
  const live: Sim[] = [];

  beforeAll(async () => {
    for (const create of Object.values(BACKENDS)) backends.push(await create(document.createElement('canvas')));
  }, 600_000);
  afterEach(() => {
    for (const s of live.splice(0)) s.destroy();
  });
  afterAll(() => {
    for (const b of backends) b.destroy();
  });

  it('draws the same pictures on WebGPU and WebGL2 with the looks on', async () => {
    const [gpu, gl] = backends as [Backend, Backend];
    if (!gl.supportsCollisions) return; // WebGL2 without float blending has no collision mode
    // Two strains of trail, and agents that the occupancy holds (collisions): the mean takes them at the first frame.
    const s = scene({ collisions: true, bloom: 1 });
    const sims: Sim[] = [];
    for (const b of backends) {
      const sim = await b.createSim(s, W, H, 3000);
      live.push(sim);
      sim.writeTrail(halves(1, 0.1));
      for (let i = 0; i < 3000; i++)
        sim.writeAgent(i, { x: 2.5 + ((i * 7919) % 156), y: 2.5 + ((i * 104729) % 96), heading: 0, bits: 4 | (i % 2) });
      sim.update(s);
      await sim.finish();
      sims.push(sim);
    }
    const [a, b] = sims as [Sim, Sim];
    expect(await a.readCounts()).toEqual(await b.readCounts());
    const levels: Levels = { gain: 0.5, black: 0.03, strand: 1, whites: [1, 0.1, 0, 0] };
    const looks: Partial<Settings>[] = [
      { style: 'gel', detail: 0.6, balance: 1, gelDepth: 0.5, clearGel: 1 },
      { style: 'gel', detail: 0.4 },
      { style: 'glow', detail: 0.6, balance: 1 },
      { style: 'paper', balance: 1 },
      { style: 'agents' },
    ];
    for (const look of looks)
      for (const scale of [1 / 4, 1, 2]) {
        const v: View = { center: [W / 2 + 0.3, H / 2 - 0.2], scale };
        const name = `${JSON.stringify(look)} at ${String(scale)}`;
        const pictures = [
          await gpu.capture(a, { ...s, ...look }, v, SIZE, SIZE, levels),
          await gl.capture(b, { ...s, ...look }, v, SIZE, SIZE, levels),
        ] as const;
        // Each backend dithers by 1 of 255 in its own way, and rounds a byte (front.gpu.test.ts).
        expect(maxDiff(pictures[0], pictures[1]), name).toBeLessThanOrEqual(3);
      }
  }, 240_000);
});
