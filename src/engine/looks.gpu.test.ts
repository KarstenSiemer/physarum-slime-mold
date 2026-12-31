// The looks of ADR 0113, ADR 0114 and ADR 0116 on both backends, in Chromium with real GPU APIs (ADR 0010): Balance
// strains, Gel depth, Clear thin gel, Fine traces, Light and shade, and the agents style with one agent per cell, each
// against a picture that it must equal, against the CPU references of look-reference.ts, or against the other backend.
import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { hexToLinear } from '../model/color';
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import { levelWithin, strainWhites } from './exposure';
import { WebGl2Backend } from './gl/backend';
import heightFrag from './gl/glsl/height.frag?raw';
import renderFrag from './gl/glsl/render.frag?raw';
import {
  agentsPixel,
  agentsTent,
  bilinearAt,
  type Field,
  gelPixel,
  gelSheet,
  splineAt,
  traceLift,
} from './look-reference';
import { AGENT_CELL, BACKGROUND, GEL_FX } from './render';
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

/** A render shader without the line that ends `gel` where the gel is too thin to show (ADR 0142). */
const lightsAll = (code: string) => {
  const parts = code.split(/^ {2}if \(here <= .*return base;.*\n/m);
  if (parts.length !== 2) throw new Error('not one line for gel that is too thin');
  return parts.join('');
};

/**
 * The render shaders without the code of the looks of ADR 0113 and ADR 0116: the lines of main before them, as far as
 * the gel, the glow and paper draw them. Balance strains, Gel depth, Clear thin gel, Fine traces and Light and shade are
 * gone. The bloom keeps its
 * factor of the strains, which is exactly 1 there while Balance strains is off.
 */
const WITHOUT_LOOKS = {
  wgsl: edited(lightsAll(renderWgsl), [
    ['  var v = levels(raw * V.gains);', '  var v = levels(raw);'],
    [
      '  let t = trailAt(c) * V.gains;\n  return (t.x + t.y + t.z + t.w - V.fx.y) * V.exposure;',
      '  let t = trailAt(c);\n  return (t.x + t.y + t.z + t.w - V.fx.y) * V.exposure;',
    ],
    ['  return x * traceLift(c, x) * V.look.x;', '  return x;'],
    ['  } else if (V.style == 0u && V.look.z > 0.0) {\n    v *= heightFiltered(p);\n  }\n', '  }\n'],
    ['  if (relief > 0.0) { form = reliefAt(p, thick(here)); }\n', ''],
    ['-GEL_HIGH * (rise + relief * RELIEF_SLOPE * form.slope)', '-GEL_HIGH * rise'],
    ['-GEL_HIGH * (rise + relief * RELIEF_WET * form.slope)', '-GEL_HIGH * rise'],
    ['(0.9 - RELIEF_GLOSS * relief) * pow', '0.9 * pow'],
    [' * form.light;', ';'],
    [
      '  let body = smoothstep(mix(0.02, ends.x, clear), mix(0.14, ends.y, clear), here);',
      '  let body = smoothstep(0.02, 0.14, here);',
    ],
    ['V.gelFx.x * (1.0 - full) * (1.0 - clear)', 'V.gelFx.x * (1.0 - full)'],
    [
      '  return mix(base, lit, body * mix(mix(V.gelFx.y, 1.0, full), hides, clear)) + spec * body * mix(1.0, hides, clear);',
      '  return mix(base, lit, body * mix(V.gelFx.y, 1.0, full)) + spec * body;',
    ],
    ['    let t = trailAt(vec2i(floor(q + 0.5))) * V.gains;', '    let t = trailAt(vec2i(floor(q + 0.5)));'],
  ]),
  glsl: edited(lightsAll(renderFrag), [
    ['  vec4 v = levels(raw * V.gains);', '  vec4 v = levels(raw);'],
    ['  else if (V.style == 0u && V.look.z > 0.0) v *= heightFiltered(p);\n', ''],
    ['  if (relief > 0.0) form = reliefAt(p, thick(here));\n', ''],
    ['-GEL_HIGH * (rise + relief * RELIEF_SLOPE * form.slope)', '-GEL_HIGH * rise'],
    ['-GEL_HIGH * (rise + relief * RELIEF_WET * form.slope)', '-GEL_HIGH * rise'],
    ['(0.9 - RELIEF_GLOSS * relief) * pow', '0.9 * pow'],
    [' * form.light;', ';'],
    [
      '  float body = smoothstep(mix(0.02, ends.x, clear), mix(0.14, ends.y, clear), here);',
      '  float body = smoothstep(0.02, 0.14, here);',
    ],
    ['V.gelFx.x * (1.0 - full) * (1.0 - clear)', 'V.gelFx.x * (1.0 - full)'],
    [
      '  return mix(base, lit, body * mix(mix(V.gelFx.y, 1.0, full), hides, clear)) + spec * body * mix(1.0, hides, clear);',
      '  return mix(base, lit, body * mix(V.gelFx.y, 1.0, full)) + spec * body;',
    ],
    ['    vec4 t = trailAt(ivec2(floor(q + 0.5))) * V.gains;', '    vec4 t = trailAt(ivec2(floor(q + 0.5)));'],
  ]),
  height: edited(heightFrag, [
    [
      '  vec4 t = trailAt(c) * V.gains;\n  return (t.x + t.y + t.z + t.w - V.fx.y) * V.exposure;',
      '  vec4 t = trailAt(c);\n  return (t.x + t.y + t.z + t.w - V.fx.y) * V.exposure;',
    ],
    ['  return x * traceLift(c, x) * V.look.x;', '  return x;'],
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

/**
 * The picture of one agent per cell: the black level and the levels of the frame. While agents share cells the picture
 * draws the whole net in their place (ADR 0145, net.gpu.test.ts).
 */
const alone = (s: Settings): Settings => ({ ...s, collisions: true });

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

/**
 * Thin trail of strain 0 for Fine traces: lines of one and of two cells along the axes and a diagonal, a dot, and a
 * thick tube with a line beside it, on a little trail everywhere.
 */
function threads() {
  const trail = new Float32Array(CELLS * 4);
  const lay = (x: number, y: number, t: number) => (trail[(y * W + x) * 4] = t);
  for (let c = 0; c < CELLS; c++) trail[c * 4] = 0.004;
  for (let x = 10; x < 70; x++) lay(x, 20, 0.05);
  for (let x = 10; x < 70; x++) for (const y of [34, 35]) lay(x, y, 0.09);
  for (let y = 10; y < 90; y++) lay(80, y, 0.03 + 0.002 * (y % 20));
  for (let k = 0; k < 40; k++) lay(15 + k, 50 + k, 0.06);
  lay(DOT[0], DOT[1], 0.05);
  for (let y = 0; y < H; y++) for (let x = 110; x < 122; x++) lay(x, y, 1.2);
  for (let y = 0; y < H; y++) lay(130, y, 0.07);
  // A line with gaps, and a line that stands out little from the ground beside it.
  for (let x = 10; x < 70; x++) if (x % 5 < 3) lay(x, 5, 0.06);
  for (let y = 60; y < 90; y++) for (let x = 88; x < 105; x++) lay(x, y, x === 96 ? 0.05 : 0.03);
  return trail;
}
const DOT = [96, 40] as const;

/** Strain 0 of a trail as a field: above the black level times the gain, and an empty cell outside the box. */
const fieldOf =
  (trail: Float32Array, { gain, black }: Levels): Field =>
  (x, y) =>
    ((x < 0 || y < 0 || x >= W || y >= H ? 0 : (trail[(y * W + x) * 4] ?? 0)) - black) * gain;

/** How far a point lies beyond the edge of the box, in cells. */
const past: Field = (x, y) => Math.max(-x, -y, x - W, y - H);

/** The grid point under the pixel (px, py) of a picture of SIZE × SIZE pixels. */
const pointOf = (v: View, px: number, py: number): [number, number] => [
  (px + 0.5 - SIZE / 2) * v.scale + v.center[0],
  (py + 0.5 - SIZE / 2) * v.scale + v.center[1],
];

/**
 * The largest difference of a channel of `img` to `want` over the pixels whose point lies more than 2 cells inside the
 * box, or more than 2 cells before what `beyond` says.
 */
function apart(img: ImageData, v: View, want: (p: [number, number]) => readonly number[], beyond = past) {
  let worst = 0;
  for (let py = 0; py < SIZE; py++)
    for (let px = 0; px < SIZE; px++) {
      const p = pointOf(v, px, py);
      if (beyond(...p) > -2) continue;
      const w = want(p);
      for (let k = 0; k < 3; k++)
        worst = Math.max(worst, Math.abs((img.data[(py * SIZE + px) * 4 + k] ?? 0) - (w[k] ?? 0)));
    }
  return worst;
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
    // No frame with Balance strains was drawn yet: an export right after the switch must still get these levels.
    const l = await backend.measured(sim, s);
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
      const off = await backend.capture(weak, alone(scene(patch)), view, SIZE, SIZE, levels);
      const balanced = await backend.capture(weak, alone(scene({ ...patch, balance: 1 })), view, SIZE, SIZE, levels);
      const want = await backend.capture(strong, alone(scene(patch)), view, SIZE, SIZE, levels);
      // Without Balance strains the weak strain lies below the black level: the right half is bare ground.
      expect(Math.abs(band(off, 100, 150) - band(off, 152, 158)), name).toBeLessThan(1);
      expect(Math.abs(band(balanced, 100, 150) - band(off, 100, 150)), name).toBeGreaterThan(10);
      // The dither of a frame differs by a step at most; the edge between the halves mixes both strains.
      expect(maxDiff(balanced, want, 90, SIZE), name).toBeLessThanOrEqual(2);
      // Balance strains 0 changes nothing but the dither of the frame on WebGPU.
      expect(
        maxDiff(await backend.capture(weak, alone(scene({ ...patch, balance: 0 })), view, SIZE, SIZE, levels), off),
        name,
      ).toBeLessThanOrEqual(2);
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
      for (const c of cases) out.push(await backend.capture(c.sim, alone(c.settings), c.view, 64, 48, levels));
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

  // ADR 0142: gel too thin to show returns the ground before the slope and the light. It must be the pixel of the shader
  // that works them out: with every edge of the gel (Clear thin gel), with Light and shade, over food and walls, zoomed
  // in and out.
  it('draws the pixels of the shader that lights all gel, where the gel is too thin to show', async () => {
    const levels: Levels = { gain: 1, black: 0.01, strand: 1, whites: [1, 1, 0, 0] };
    const s = scene({ style: 'gel', bloom: 1 });
    const sim = await make(s);
    // From nothing to thick gel, slowly through the heights 0.02 to 0.06 where the gel ends.
    const trail = new Float32Array(CELLS * 4);
    for (let c = 0; c < CELLS; c++) trail[c * 4 + (Math.floor(c / W) % 40 < 20 ? 0 : 1)] = 0.6 * ((c % W) / W) ** 3;
    sim.writeTrail(trail);
    sim.paint([
      { kind: 'wall', from: [30, 30], to: [130, 34], radius: 1.5 },
      { kind: 'food', from: [50, 60], to: [50, 60], radius: 8 },
      { kind: 'food', from: [110, 70], to: [110, 70], radius: 8 },
    ]);
    await sim.finish();
    const cases = [0, 0.5, 1].flatMap((clearGel) =>
      [0, 1].flatMap((relief) =>
        [1 / 4, 1, 2].map((scale) => ({
          settings: { ...s, clearGel, relief },
          view: { center: [W / 2 + 0.3, H / 2 - 0.2] as [number, number], scale },
        })),
      ),
    );
    const captures = async () => {
      const out: ImageData[] = [];
      for (const c of cases) out.push(await backend.capture(sim, alone(c.settings), c.view, SIZE, SIZE, levels));
      return out;
    };
    const hook = backend as WebGpuBackend | WebGl2Backend;
    onTestFinished(() => {
      hook.renderFrom();
    });
    // As in the test before: a new WebGPU renderer counts frames from 0, so both runs dither alike.
    if (hook instanceof WebGpuBackend) hook.renderFrom(lightsAll(renderWgsl));
    else hook.renderFrom(lightsAll(renderFrag), heightFrag);
    const lit = await captures();
    hook.renderFrom();
    const now = await captures();
    const apart = now.map((img, i) => maxDiff(img, lit[i] ?? img));
    expect(Math.max(...apart), apart.join(' ')).toBe(0);
    // Open ground and thick gel both lie in the picture (scale 1).
    const whole = now[1];
    if (!whole) throw new Error('no picture');
    expect(Math.abs(band(whole, 5, 20) - band(whole, 140, 155))).toBeGreaterThan(10);
  }, 240_000);

  it('draws flat sheets of gel with Gel depth and Clear thin gel as the CPU reference', async () => {
    // Bands of a flat trail, from bare ground to thick gel, 20 cells wide: the middle of a band is a flat sheet.
    const heights = [0, 0.05, 0.1, 0.16, 0.3, 0.6, 1.2, 4];
    const trail = new Float32Array(CELLS * 4);
    for (let c = 0; c < CELLS; c++) trail[c * 4] = heights[Math.floor((c % W) / 20)] ?? 0;
    const sim = await make(scene({}));
    sim.writeTrail(trail);
    await sim.finish();
    const s = scene({ style: 'gel' });
    const color = hexToLinear(s.strains[0]?.color ?? '#ffffff');
    const ground = hexToLinear(BACKGROUND.gel);
    const levels: Levels = { gain: 1, black: 0, strand: 1 };
    for (const gelColor of ['mild', 'strong'] as const)
      for (const gelDepth of [1, 2])
        for (const clearGel of [0, 0.5, 1]) {
          const img = await backend.capture(
            sim,
            alone({ ...s, gelColor, gelDepth, clearGel }),
            view,
            SIZE,
            SIZE,
            levels,
          );
          heights.forEach((h, i) => {
            const at = ((SIZE / 2) * SIZE + 20 * i + 10) * 4;
            const want = gelSheet(h, color, ground, GEL_FX[gelColor], { gelDepth, clearGel });
            for (let k = 0; k < 3; k++)
              expect(
                Math.abs((img.data[at + k] ?? 0) - (want[k] ?? 0)),
                `${gelColor} depth ${String(gelDepth)} clear ${String(clearGel)} height ${String(h)}`,
              ).toBeLessThanOrEqual(2);
          });
        }
  }, 120_000);

  it('lifts thin lines with Fine traces as the CPU reference, and no dot and no tube', async () => {
    const trail = threads();
    const sim = await make(scene({}));
    sim.writeTrail(trail);
    await sim.finish();
    const levels: Levels = { gain: 1, black: 0.002, strand: 1 };
    const x = fieldOf(trail, levels);
    const s = scene({});
    const color = hexToLinear(s.strains[0]?.color ?? '#ffffff');
    // The CPU reference itself: a line is lifted, a dot and a tube are not.
    expect(traceLift(x, 40, 20, 1)).toBeGreaterThan(6);
    expect(traceLift(x, 35, 70, 1)).toBeGreaterThan(5);
    expect(traceLift(x, DOT[0], DOT[1], 1)).toBe(1);
    expect(traceLift(x, 116, 50, 1)).toBeLessThan(1.05);
    for (const fineTraces of [0.5, 1]) {
      const lift: Field = (i, j) => traceLift(x, i, j, fineTraces);
      // In the glow, at the centre of each cell: there the trail is that of the cell.
      const glow = await backend.capture(sim, alone({ ...s, style: 'glow', fineTraces }), view, SIZE, SIZE, levels);
      const lit = (p: [number, number]) => {
        const v = Math.max(x(Math.floor(p[0]), Math.floor(p[1])), 0) * splineAt(lift, p);
        return agentsPixel([v], [color], hexToLinear(BACKGROUND.glow), 1);
      };
      expect(apart(glow, view, lit), `glow ${String(fineTraces)}`).toBeLessThanOrEqual(2);
      // In the gel the lift is in the height, so its edge and its light follow it.
      const near: View = { center: [70.3, 40.2], scale: 1 / 2 };
      for (const v of [view, near]) {
        const look = { ...s, style: 'gel' as const, clearGel: 1, gelDepth: 1.5, fineTraces };
        const gel = await backend.capture(sim, alone(look), v, SIZE, SIZE, levels);
        const high: Field = (i, j) => x(i, j) * lift(i, j) * 1.5;
        const want = (p: [number, number]) =>
          gelPixel(high, p, color, hexToLinear(BACKGROUND.gel), GEL_FX.mild, { clearGel: 1, relief: 0, beyond: past });
        expect(apart(gel, v, want), `gel ${String(fineTraces)} at ${String(v.scale)}`).toBeLessThanOrEqual(4);
      }
    }
  }, 120_000);

  it('draws the light, the hollows and the shadow of Light and shade as the CPU reference', async () => {
    // A thick tube that slants, a thinner one across it, and a sheet between them.
    const trail = new Float32Array(CELLS * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const tube = 2.6 * Math.exp(-(((x - 60 - 0.3 * y) / 7) ** 2));
        const branch = 0.8 * Math.exp(-(((y - 62) / 5) ** 2));
        // A low tube on the side away from the light, where only the last points on the way to the light reach.
        const low = 0.7 * Math.exp(-(((x - 116 - 0.3 * y) / 4) ** 2));
        trail[(y * W + x) * 4] = 0.25 + Math.max(tube, branch, low);
      }
    const sim = await make(scene({}));
    sim.writeTrail(trail);
    await sim.finish();
    const levels: Levels = { gain: 1, black: 0, strand: 1 };
    const s = scene({ style: 'gel', clearGel: 1 });
    const color = hexToLinear(s.strains[0]?.color ?? '#ffffff');
    const ground = hexToLinear(BACKGROUND.gel);
    const off = await backend.capture(sim, alone(s), view, SIZE, SIZE, levels);
    for (const relief of [0.5, 1])
      for (const v of [view, { center: [75.3, 48.2], scale: 1 / 3 }] as View[]) {
        const img = await backend.capture(sim, alone({ ...s, relief }), v, SIZE, SIZE, levels);
        const want = (p: [number, number]) =>
          gelPixel(fieldOf(trail, levels), p, color, ground, GEL_FX.mild, { clearGel: 1, relief, beyond: past });
        expect(apart(img, v, want), `relief ${String(relief)} at ${String(v.scale)}`).toBeLessThanOrEqual(4);
        if (v === view) expect(maxDiff(img, off)).toBeGreaterThan(40);
      }
  }, 120_000);

  it('takes no slope and no shadow from walls and from the edge with Light and shade', async () => {
    // A wall 24 cells wide, across the grid from the left edge. Walls hold no trail.
    const radius = 12;
    const [y0, x1] = [48, 100];
    const wall = (x: number, y: number) => radius - Math.hypot(Math.max(x - x1, 0), y - y0);
    const sheet = (tube: number) => {
      const trail = new Float32Array(CELLS * 4);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          if (wall(x + 0.5, y + 0.5) < 0)
            trail[(y * W + x) * 4] = 1.2 + tube * Math.exp(-(((y - 24 - 0.1 * x) / 5) ** 2));
      return trail;
    };
    const sim = await make(scene({}));
    sim.paint([{ kind: 'wall', from: [-20, y0], to: [x1, y0], radius }]);
    const levels: Levels = { gain: 1, black: 0, strand: 1 };
    const s = scene({ style: 'gel', clearGel: 1 });
    const color = hexToLinear(s.strains[0]?.color ?? '#ffffff');
    const ground = hexToLinear(BACKGROUND.gel);
    // The distances as the outline holds them: a byte per cell, clamped to 4 cells, with linear filtering.
    const bytes: Field = (x, y) =>
      (Math.round((Math.min(Math.max(wall(x + 0.5, y + 0.5) / 4, -1), 1) * 0.5 + 0.5) * 255) / 255 - 0.5) * 8;
    const beyond: Field = (x, y) => Math.max(past(x, y), bilinearAt(bytes, x, y));
    for (const tube of [0, 1.5]) {
      const trail = sheet(tube);
      sim.writeTrail(trail);
      await sim.finish();
      const img = await backend.capture(sim, alone({ ...s, relief: 1 }), view, SIZE, SIZE, levels);
      const field = fieldOf(trail, levels);
      const want = (p: [number, number]) =>
        gelPixel(field, p, color, ground, GEL_FX.mild, { clearGel: 1, relief: 1, beyond });
      // From 3 cells before the wall on, where the outline and the shade of the wall do not reach.
      const clear: Field = (x, y) => beyond(x, y) + 1;
      expect(apart(img, view, want, clear), `tube ${String(tube)}`).toBeLessThanOrEqual(4);
      if (tube > 0) continue;
      // The flat sheet has one colour up to the wall and the edge.
      const flat = gelSheet(1.2, color, ground, GEL_FX.mild, { gelDepth: 1, clearGel: 1 });
      expect(apart(img, view, () => flat, clear)).toBeLessThanOrEqual(4);
    }
  }, 120_000);

  it('keeps the lift of a line right beside a wall in the glow', async () => {
    // A wall from row 36 on, and the same line in row 35 beside it and in row 20.
    const trail = new Float32Array(CELLS * 4);
    for (const y of [20, 35]) for (let x = 0; x < W; x++) trail[(y * W + x) * 4] = 0.05;
    const sim = await make(scene({}));
    sim.paint([{ kind: 'wall', from: [-20, 48], to: [W + 20, 48], radius: 12 }]);
    sim.writeTrail(trail);
    await sim.finish();
    const levels: Levels = { gain: 1, black: 0, strand: 1 };
    const img = await backend.capture(sim, alone(scene({ style: 'glow', fineTraces: 1 })), view, SIZE, SIZE, levels);
    const at = (y: number) => {
      const row = [...Array(SIZE).keys()].find((py) => Math.floor(pointOf(view, 0, py)[1]) === y) ?? -1;
      return luma(img, SIZE / 2, row);
    };
    expect(at(35)).toBeGreaterThan(at(20));
  }, 120_000);

  it('draws the agents with one agent per cell as the tent filter of the CPU reference', async (ctx) => {
    if (!backend.supportsCollisions) ctx.skip('WebGL2 without float blending has no collision mode');
    // The tent stands in for the light of the agents (agent-light.gpu.test.ts), as above its slots.
    const parts = backend as unknown as { renderer: { traces: boolean }; traces: boolean };
    const drawer = backend instanceof WebGpuBackend ? parts.renderer : parts;
    drawer.traces = false;
    onTestFinished(() => {
      drawer.traces = true;
    });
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
    // Two strains of trail, and agents that the occupancy holds (collisions). WebGL2 without float blending has no
    // collision mode: there both run without it.
    const s = scene({ collisions: gl.supportsCollisions, bloom: 1 });
    const sims: Sim[] = [];
    for (const b of backends) {
      const sim = await b.createSim(s, W, H, 3000);
      live.push(sim);
      // Tubes, a weak strain, and thin lines in its half.
      const trail = halves(1, 0.1);
      threads().forEach((t, i) => {
        if (i % 4 === 0 && t < 0.1 && i % (4 * W) >= 2 * W) trail[i + 1] = (trail[i + 1] ?? 0) * 0.02 + t;
      });
      sim.writeTrail(trail);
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
      { style: 'gel', balance: 1, gelDepth: 1.5, clearGel: 1 },
      { style: 'gel', gelDepth: 0.5, clearGel: 0.5 },
      { style: 'gel', balance: 1, clearGel: 1, fineTraces: 1, relief: 1 },
      { style: 'glow', balance: 1 },
      { style: 'glow', balance: 1, fineTraces: 1 },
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
