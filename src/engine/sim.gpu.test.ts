// Runs in Chromium with real GPU APIs (Metal locally, SwiftShader in CI). See ADR 0010.
// Every model test runs against both backends, so WGSL and GLSL cannot drift apart (ADR 0003).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { beforeMove } from '../model/before';
import { hexToLinear } from '../model/color';
import {
  BOUNDARIES,
  defaultSettings,
  defaultStrain,
  emissionScale,
  GEL_COLORS,
  LAYOUTS,
  MODELS,
  STEP_ORDERS,
  STYLES,
  type Boundary,
  type Settings,
  type StepOrder,
} from '../model/params';
import { at } from './at';
import { dishRadius, outlineBox, paintBox, paintsCell, paintSegments, type Rect } from './brush';
import { landing, outsideCut, type Ground } from './cut-reference';
import { CellKind, meanGrid, meanStep } from './diffuse-reference';
import { WebGl2Backend } from './gl/backend';
import { destroyTarget, program, readTarget, target, textures, uniformBlock, writeTarget } from './gl/gl';
import agentsFrag from './gl/glsl/agents.frag?raw';
import commonGlsl from './gl/glsl/common.glsl?raw';
import diffuseFrag from './gl/glsl/diffuse.frag?raw';
import fullscreenVert from './gl/glsl/fullscreen.vert?raw';
import initFrag from './gl/glsl/init.frag?raw';
import renderFrag from './gl/glsl/render.frag?raw';
import viewGlsl from './gl/glsl/view.glsl?raw';
import wallsFrag from './gl/glsl/walls.frag?raw';
import {
  agentsProgram,
  compile,
  diffuseProgram,
  initProgram,
  ORDER_TILE,
  type Programs,
  type Walled,
} from './gl/programs';
import { GlSim } from './gl/sim';
import { grid, growthStep, occupancy, rngSeed, stream } from './growth-reference';
import { instance } from './instance';
import { AgentToolKind, startEnds, strainAgents, strainEnds, type AgentTool } from './pack';
import { outlineModel, POLE_SCHEME, refreshModel } from './outline-reference';
import { paintReference } from './paint-reference';
import { readBuffer } from './readback';
import { BACKGROUND, GEL_FX, LATTICE_COPIES, TRAIL_LEVELS_MAX, trailLevel } from './render';
import {
  levelSize,
  SCENT_LOW,
  scentGlow,
  scentLevel,
  scentLevelSize,
  scentLine,
  scentOver,
  scentSensors,
} from './scent';
import agentsWgsl from './shaders/agents.wgsl?raw';
import bloomWgsl from './shaders/bloom.wgsl?raw';
import brushWgsl from './shaders/brush.wgsl?raw';
import common from './shaders/common.wgsl?raw';
import diffuseWgsl from './shaders/diffuse.wgsl?raw';
import flowWgsl from './shaders/flow.wgsl?raw';
import growthWgsl from './shaders/growth.wgsl?raw';
import histogramWgsl from './shaders/histogram.wgsl?raw';
import initWgsl from './shaders/init.wgsl?raw';
import paintWgsl from './shaders/paint.wgsl?raw';
import renderWgsl from './shaders/render.wgsl?raw';
import amountWgsl from './shaders/amount.wgsl?raw';
import slimePaintWgsl from './shaders/slime-paint.wgsl?raw';
import slimeWgsl from './shaders/slime.wgsl?raw';
import sortWgsl from './shaders/sort.wgsl?raw';
import territoryWgsl from './shaders/territory.wgsl?raw';
import tubesWgsl from './shaders/tubes.wgsl?raw';
import { variant } from './shaders/variant';
import wallsWgsl from './shaders/walls.wgsl?raw';
import {
  GROWTH_BINDINGS,
  GROWTH_FLOW_BINDINGS,
  GROWTH_TERRITORY_BINDINGS,
  GROWTH_TERRITORY_UNUSED,
  Simulation,
} from './sim';
import { equilibrium } from './sizing';
import { plasmLevels } from './slime';
import { SHAPE_RANGE, type AgentState, type Backend, type Sim, type Stroke, type View } from './types';
import { WebGpuBackend } from './webgpu';

const lane = (a: Float32Array, l = 0) => Float64Array.from({ length: a.length / 4 }, (_, i) => a[i * 4 + l] ?? 0);
const total = (a: ArrayLike<number>) => Array.from(a).reduce((s, v) => s + v, 0);

/** Rec. 709 luma of an sRGB pixel, averaged over the square of side 2r + 1 around it. */
function luma(img: ImageData, x: number, y: number, r = 1) {
  let sum = 0;
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const i = ((y + dy) * img.width + x + dx) * 4;
      sum += 0.2126 * (img.data[i] ?? 0) + 0.7152 * (img.data[i + 1] ?? 0) + 0.0722 * (img.data[i + 2] ?? 0);
    }
  return sum / (2 * r + 1) ** 2;
}

/** Sum over R, G and B of the difference between two captures, averaged over the square of side 2r + 1. */
function colorDiff(a: ImageData, b: ImageData, x: number, y: number, r = 1) {
  let sum = 0;
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const i = ((y + dy) * a.width + x + dx) * 4;
      for (let k = 0; k < 3; k++) sum += Math.abs((a.data[i + k] ?? 0) - (b.data[i + k] ?? 0));
    }
  return sum / (2 * r + 1) ** 2;
}

/** The largest difference of one channel between two captures. */
function maxDiff(a: ImageData, b: ImageData) {
  let max = 0;
  for (let i = 0; i < a.data.length; i++)
    if (i % 4 !== 3) max = Math.max(max, Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0)));
  return max;
}

/** The largest float32 below x > 0. */
function below(x: number) {
  const bits = new Uint32Array(Float32Array.of(x).buffer);
  bits.set([(bits[0] ?? 1) - 1]);
  return new Float32Array(bits.buffer)[0] ?? x;
}

/**
 * Walls in the way of many sensors, on a grid of 64 × 48 cells or larger: a column at the wrap seam, a diagonal one
 * cell thick, a short thick dash and a ring.
 */
const WALLS: Stroke[] = [
  { kind: 'wall', from: [0.5, 10], to: [0.5, 40], radius: 0.5 },
  { kind: 'wall', from: [10, 6], to: [40, 30], radius: 0.6 },
  { kind: 'wall', from: [50, 20], to: [52, 20], radius: 1.5 },
  ...Array.from({ length: 12 }, (_, k): Stroke => {
    const [a, b] = [k, k + 1].map((j) => (j / 12) * 2 * Math.PI) as [number, number];
    return {
      kind: 'wall',
      from: [30 + 8 * Math.cos(a), 36 + 8 * Math.sin(a)],
      to: [30 + 8 * Math.cos(b), 36 + 8 * Math.sin(b)],
      radius: 0.75,
    };
  }),
];

describe('WGSL', () => {
  it('compiles without errors or warnings', async () => {
    const backend = await WebGpuBackend.create(document.createElement('canvas'));
    const { device } = backend.gpu;
    // agents.wgsl and growth.wgsl hold the lines of the flow in the tubes between markers (variant.ts, ADR 0029): the
    // passes compile from the source without them, and with the flow from the source with them. So with the lines of
    // the territory, which come with those of the flow (ADR 0068).
    const sources = {
      agents: common + variant(agentsWgsl),
      agentsFlow: common + variant(agentsWgsl, ['FLOW']),
      agentsTerritory: common + variant(agentsWgsl, ['FLOW', 'TERRITORY']),
      // Thick trail and uneven steps, where agents share cells: without and with the flow, never with the territory.
      agentsThick: common + variant(agentsWgsl, ['THICK']),
      agentsFlowThick: common + variant(agentsWgsl, ['FLOW', 'THICK']),
      growth: common + variant(growthWgsl),
      growthFlow: common + variant(growthWgsl, ['FLOW']),
      growthTerritory: common + variant(growthWgsl, ['FLOW', 'TERRITORY']),
      territory: common + territoryWgsl,
      flow: common + variant(flowWgsl),
      // The update and the pressure that take the sinks of the rules of stage 4 (ADR 0070).
      flowSinks: common + variant(flowWgsl, ['TERRITORY']),
      // The flow over 8 neighbours (ADR 0086), without and with the sinks, and the picture of the tubes with its stream
      // over 4 and over 8 neighbours.
      flowEight: common + variant(flowWgsl, ['EIGHT']),
      flowSinksEight: common + variant(flowWgsl, ['TERRITORY', 'EIGHT']),
      tubes: common + variant(tubesWgsl),
      tubesEight: common + variant(tubesWgsl, ['EIGHT']),
      init: common + initWgsl,
      diffuse: common + variant(diffuseWgsl),
      diffuseCrowd: common + variant(diffuseWgsl, ['CROWD']),
      // The brush on the environment and the brush on the slime field share the segment of brush.wgsl (ADR 0055).
      paint: common + brushWgsl + paintWgsl,
      // The passes of the slime field come with the amount of slime (amount.wgsl, ADR 0057), as sim.ts builds them.
      slime: common + amountWgsl + slimeWgsl,
      slimePaint: common + brushWgsl + amountWgsl + slimePaintWgsl,
      sort: common + sortWgsl,
      walls: common + wallsWgsl,
      render: renderWgsl,
      bloom: bloomWgsl,
      histogram: histogramWgsl,
    };
    for (const [name, code] of Object.entries(sources)) {
      const info = await device.createShaderModule({ code }).getCompilationInfo();
      expect(info.messages.map((m) => `${name}:${m.lineNum}: ${m.type}: ${m.message}`)).toEqual([]);
    }
    backend.destroy();
  });
});

type Vec3 = [number, number, number];

/**
 * The styles on the CPU without food, light and walls, as render.wgsl drew them before PR 3 (ef7f2af): the trail
 * filtered bilinearly, levels(), then glow (without bloom), paper or gel; the agents style draws the agent counts of
 * the cell under each pixel. Zoomed out, the trail is the mean over the square of the pixel, from the coarse map of the
 * level that trailLevel() gives (ADR 0028; before, four bilinear taps). The gel is that of ADR 0009, amendment
 * 2026-11-14. Its lighting runs a trail filter for every height lookup, as before its height pre-pass: zoomed out the
 * four taps, which the height field still takes. The box edge and the dish rim fade over one pixel into the outside
 * colour, as render.wgsl draws them now. `stream`: the stream of the plasm of the state, 4 values per cell, and the
 * phases of the pattern of its grains and of their swing (ADR 0034, amendments of 2026-11-14). Returns sRGB bytes
 * without the dither.
 */
function styleReference(
  {
    trail,
    counts,
    stream,
  }: { trail: Float32Array; counts?: Float32Array; stream?: { field: Float32Array; phase: number; swing: number } },
  [w, h]: [number, number],
  settings: Settings,
  view: View,
  { exposure, black }: { exposure: number; black: number },
  [cw, ch]: [number, number],
) {
  const { style, boundary } = settings;
  const wrap = boundary === 'wrap';
  const colors = settings.strains.map((st) => hexToLinear(st.color));
  const bg = hexToLinear(BACKGROUND[style]);
  const cellOf = (x: number, y: number) => {
    if (wrap) [x, y] = [((x % w) + w) % w, ((y % h) + h) % h];
    else if (x < 0 || y < 0 || x >= w || y >= h) return -1;
    return y * w + x;
  };
  const trailAt = (x: number, y: number, s: number) => {
    const i = cellOf(x, y);
    return i < 0 ? 0 : (trail[i * 4 + s] ?? 0);
  };
  const bilinear = (px: number, py: number) => {
    const [qx, qy] = [px - 0.5, py - 0.5];
    const [x0, y0] = [Math.floor(qx), Math.floor(qy)];
    const [fx, fy] = [qx - x0, qy - y0];
    return [0, 1, 2, 3].map((s) => {
      const a = trailAt(x0, y0, s) * (1 - fx) + trailAt(x0 + 1, y0, s) * fx;
      const b = trailAt(x0, y0 + 1, s) * (1 - fx) + trailAt(x0 + 1, y0 + 1, s) * fx;
      return a * (1 - fy) + b * fy;
    });
  };
  // The coarse map of the trail: each texel the mean over the cells it covers, each by the share it covers.
  const level = trailLevel(view.scale);
  const [nx, ny] = level > 0 ? [levelSize(w, level), levelSize(h, level)] : [w, h];
  const coarse = new Float64Array(level > 0 ? nx * ny * 4 : 0);
  if (level > 0) {
    const [spanX, spanY] = [w / nx, h / ny];
    for (let ty = 0; ty < ny; ty++)
      for (let tx = 0; tx < nx; tx++) {
        const [x0, x1, y0, y1] = [tx * spanX, (tx + 1) * spanX, ty * spanY, (ty + 1) * spanY];
        for (let y = Math.floor(y0); y < y1 && y < h; y++)
          for (let x = Math.floor(x0); x < x1 && x < w; x++) {
            const share = (Math.min(x1, x + 1) - Math.max(x0, x)) * (Math.min(y1, y + 1) - Math.max(y0, y));
            for (let s = 0; s < 4; s++)
              coarse[(ty * nx + tx) * 4 + s] =
                (coarse[(ty * nx + tx) * 4 + s] ?? 0) + (share * (trail[(y * w + x) * 4 + s] ?? 0)) / (spanX * spanY);
          }
      }
  }
  const texel = (x: number, y: number, s: number) => {
    if (wrap) [x, y] = [((x % nx) + nx) % nx, ((y % ny) + ny) % ny];
    else if (x < 0 || y < 0 || x >= nx || y >= ny) return 0;
    return (level > 0 ? coarse[(y * nx + x) * 4 + s] : trail[(y * w + x) * 4 + s]) ?? 0;
  };
  /** The mean over the square of the pixel at (px, py), view.scale cells wide: at most 3 × 3 texels of the map. */
  const area = (px: number, py: number) => {
    const [rx, ry] = [nx / w, ny / h];
    const [hx, hy] = [0.5 * view.scale * rx, 0.5 * view.scale * ry];
    const [lx, ly, ux, uy] = [px * rx - hx, py * ry - hy, px * rx + hx, py * ry + hy];
    const [col, row] = [Math.floor(lx), Math.floor(ly)];
    const share = (lo: number, hi: number, i: number) => Math.max(Math.min(hi, i + 1) - Math.max(lo, i), 0);
    const [ax, ay] = [0, 1, 2].reduce(([a, b], j) => [a + share(lx, ux, col + j), b + share(ly, uy, row + j)], [0, 0]);
    return [0, 1, 2, 3].map((s) => {
      let sum = 0;
      for (let j = 0; j < 3; j++)
        for (let c = 0; c < 3; c++) sum += share(lx, ux, col + c) * share(ly, uy, row + j) * texel(col + c, row + j, s);
      return sum / (ax * ay);
    });
  };
  const filtered = (px: number, py: number) => (view.scale <= 1 ? bilinear(px, py) : area(px, py));
  const tapped = (px: number, py: number) => {
    if (view.scale <= 1) return bilinear(px, py);
    const o = 0.25 * view.scale;
    const taps = [
      bilinear(px - o, py - o),
      bilinear(px + o, py - o),
      bilinear(px - o, py + o),
      bilinear(px + o, py + o),
    ];
    return [0, 1, 2, 3].map((s) => 0.25 * taps.reduce((sum, t) => sum + (t[s] ?? 0), 0));
  };
  const levels = (v: number[]) => {
    const t = v.reduce((a, b) => a + b, 0);
    return v.map((x) => (x * Math.max(t - black, 0)) / Math.max(t, 1e-20));
  };
  const tint = (v: number[]) =>
    [0, 1, 2].map((k) => colors.reduce((sum, col, s) => sum + (v[s] ?? 0) * (col[k] ?? 0), 0));
  const glow = (v: number[]) => {
    const t = tint(v);
    return bg.map((b, k) => b + (1 - b) * (1 - Math.exp(-(t[k] ?? 0) * exposure)));
  };
  const paper = (v: number[]) =>
    bg.map((b, k) => {
      const absorb = colors.reduce((sum, col, s) => sum + (v[s] ?? 0) * (0.15 + 0.85 * (1 - (col[k] ?? 0))), 0);
      return b * Math.exp(-absorb * exposure);
    });
  /**
   * The trail at (px, py) as a quadratic B-spline of the 3 × 3 cells around it (heightSmooth() in render.wgsl, ADR
   * 0060): the height of the gel while a cell is a pixel wide or more.
   */
  const smooth = (px: number, py: number) => {
    const [cx, cy] = [Math.floor(px), Math.floor(py)];
    const weights = (u: number) => [0.5 * (0.5 - u) ** 2, 0.75 - u * u, 0.5 * (0.5 + u) ** 2];
    const [wx, wy] = [weights(px - cx - 0.5), weights(py - cy - 0.5)];
    return [0, 1, 2, 3].map((s) => {
      let sum = 0;
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < 3; i++) sum += (wx[i] ?? 0) * (wy[j] ?? 0) * trailAt(cx + i - 1, cy + j - 1, s);
      return sum;
    });
  };
  /** The height field at (px, py), at least 0. */
  const heightOf = (px: number, py: number) =>
    levels(view.scale <= 1 ? smooth(px, py) : tapped(px, py)).reduce((a, b) => a + b, 0) * exposure;
  /** thick() over the height field in render.wgsl, at two points. */
  const thick = (ax: number, ay: number, bx: number, by: number): [number, number] => {
    const [ya, yb] = [heightOf(ax, ay), heightOf(bx, by)];
    return [ya / (1 + 0.25 * ya), yb / (1 + 0.25 * yb)];
  };
  const norm = (v: Vec3): Vec3 => {
    const l = Math.hypot(...v);
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const light = norm([-0.45, -0.6, 0.65]);
  const half = norm([light[0], light[1], light[2] + 1]);
  const gel = (px: number, py: number, v: number[]) => {
    const [a, b] = [1.25 * Math.max(view.scale, 1), 0.5 * Math.max(view.scale, 1)];
    const east = thick(px + a, py + b, px + a, py - b);
    const west = thick(px - a, py + b, px - a, py - b);
    const south = thick(px + b, py + a, px - b, py + a);
    const north = thick(px + b, py - a, px - b, py - a);
    const rise = [east[0] + east[1] - west[0] - west[1], south[0] + south[1] - north[0] - north[1]].map(
      (r) => r / (4 * a),
    );
    const n = norm([-4 * (rise[0] ?? 0), -4 * (rise[1] ?? 0), 1]);
    const diffuse = Math.min(1, Math.max(0, (dot(n, light) + 0.35) / 1.35));
    const shine = Math.max(dot(n, half), 0);
    const spec = 0.9 * shine ** 120 + 0.1 * shine ** 14;
    const total = v.reduce((x, y) => x + y, 0);
    const albedo = total > 1e-6 ? tint(v).map((t) => t / total) : (colors[0] ?? bg);
    const here = heightOf(px, py);
    const full = smoothstep(0.05, 0.5, Math.max(here / (1 + 0.25 * here), ...east, ...west, ...south, ...north));
    const body = smoothstep(0.02, 0.14, here);
    // The colour of thin gel that the settings choose.
    const [pale, film] = GEL_FX[settings.gelColor];
    const cover = body * (film + (1 - film) * full);
    return albedo.map((x, k) => {
      const lit = (x + (1 - x) * pale * (1 - full)) * (0.3 + 0.8 * diffuse);
      return (bg[k] ?? 0) * (1 - cover) + lit * cover + spec * body;
    });
  };
  // The grains of the stream (streaming() in render.wgsl): a pattern of squares of 2.2 cells with a round grain in each,
  // shifted along the stream by up to 10 cells in a period, in two copies that take turns, and by 12 cells to each side in
  // a swing.
  const grainBits = (i: number, j: number) => {
    let x = (Math.imul(i, 1664525) + Math.imul(j, 1013904223)) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
    return (x ^ (x >>> 16)) >>> 0;
  };
  const grains = (gx: number, gy: number) => {
    let most = 0;
    for (let j = Math.floor(gy) - 1; j <= Math.floor(gy) + 1; j++)
      for (let i = Math.floor(gx) - 1; i <= Math.floor(gx) + 1; i++) {
        const b = grainBits(i, j);
        const d = Math.hypot(i + (b & 1023) / 1024 - gx, j + ((b >>> 10) & 1023) / 1024 - gy);
        most = Math.max(most, (1 - 0.9 * d) * (0.55 + (0.45 * (b >>> 20)) / 4096));
      }
    return most;
  };
  const streaming = (px: number, py: number) => {
    if (!stream) return 0;
    const [qx, qy] = [px - 0.5, py - 0.5];
    const [x0, y0] = [Math.floor(qx), Math.floor(qy)];
    const [fx, fy] = [qx - x0, qy - y0];
    const at = (x: number, y: number, k: number) => {
      const i = cellOf(x, y);
      return i < 0 ? 0 : (stream.field[i * 4 + k] ?? 0);
    };
    const [vx = 0, vy = 0] = [0, 1].map(
      (k) =>
        (at(x0, y0, k) * (1 - fx) + at(x0 + 1, y0, k) * fx) * (1 - fy) +
        (at(x0, y0 + 1, k) * (1 - fx) + at(x0 + 1, y0 + 1, k) * fx) * fy,
    );
    const speed = Math.hypot(vx, vy);
    if (speed <= 0) return 0;
    const t = stream.phase;
    const swing = 12 * Math.sin(2 * Math.PI * stream.swing);
    const copy = (phase: number, shift: number) => {
      const along = 10 * (phase - 0.5) + swing;
      return grains((px - vx * along) / 2.2 + shift * 37, (py - vy * along) / 2.2 + shift * 17);
    };
    const first = 1 - Math.abs(2 * t - 1);
    const n = copy((t + 0.5) % 1, 1) * (1 - first) + copy(t, 0) * first;
    return Math.sqrt(speed) * smoothstep(0.45, 0.8, n) * Math.min(1, Math.max(0, 3 - 2 * view.scale));
  };
  const srgb = (c: number) => {
    const x = Math.min(1, Math.max(0, c));
    return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
  };
  const outside = bg.map((b) => b * (style === 'paper' ? 0.92 : 0.55));
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const [px, py] = [
        (x + 0.5 - cw / 2) * view.scale + view.center[0],
        (y + 0.5 - ch / 2) * view.scale + view.center[1],
      ];
      // The share of the pixel inside the arena: a ramp one pixel wide across the box edge and the dish rim.
      const ramp = (sd: number) => smoothstep(-0.5 * view.scale, 0.5 * view.scale, sd);
      const inside = wrap
        ? 1
        : boundary === 'box'
          ? ramp(Math.min(px, py, w - px, h - py))
          : ramp(dishRadius(w, h) - Math.hypot(px - w / 2, py - h / 2));
      let c = outside;
      if (inside > 0) {
        let lit: number[];
        if (style === 'agents') {
          const i = cellOf(Math.floor(px), Math.floor(py));
          lit = glow([0, 1, 2, 3].map((s) => (i < 0 ? 0 : (counts?.[i * 4 + s] ?? 0))));
        } else {
          // A grain is more plasm: more trail in the glow and on paper, a darker gel.
          const grain = streaming(px, py);
          const v = levels(filtered(px, py)).map((x) => x * (1 + 1.5 * grain));
          lit =
            style === 'glow'
              ? glow(v)
              : style === 'paper'
                ? paper(v)
                : gel(px, py, v).map((x) => x * (1 - 0.3 * grain));
        }
        c = inside >= 1 ? lit : lit.map((l, k) => (outside[k] ?? 0) * (1 - inside) + l * inside);
      }
      for (let k = 0; k < 3; k++) out[(y * cw + x) * 4 + k] = Math.round(srgb(c[k] ?? 0) * 255);
      out[(y * cw + x) * 4 + 3] = 255;
    }
  return out;
}

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** `source` with the one match of `from` replaced by `to`. */
function once(source: string, from: string, to: string) {
  if (source.split(from).length !== 2) throw new Error(`Not found once: ${from}`);
  return source.replace(from, to);
}

/** `source` without the text from the one match of `start` up to the next match of `end`. */
function cutSpan(source: string, start: string, end: string) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  if (a < 0 || b < 0 || source.includes(start, a + 1)) throw new Error(`Not found once: ${start}`);
  return source.slice(0, a) + source.slice(b);
}

/**
 * The render shaders without the scent view (ADR 0009, amendment 2026-11-11). These gave the files of main (f81c4a3)
 * byte for byte, on both backends, except the fields of the scent view in the uniform, which no code of main reads.
 */
const WITHOUT_SCENT = {
  wgsl: cutSpan(
    cutSpan(
      // The members of the scent view stay in the uniform: the slime and the looks of ADR 0113 lie after them.
      once(
        once(
          renderWgsl,
          '// The scent view (ADR 0009, amendment 2026-11-11), compiled in only while it is on (render.ts).\noverride SCENT: bool = false;\n',
          '',
        ),
        '  }\n  // The view lies below the flake of food and the walls.\n  if (SCENT) { c = mix(scentView(p, c, near, cells), c, f.cover); }\n  if (near) {\n',
        '',
      ),
      '@group(0) @binding(9) var scent',
      '\n@vertex',
    ),
    '// ---- Scent view (SCENT) ---',
    '@fragment\nfn fs',
  ),
  glsl: cutSpan(
    cutSpan(renderFrag, '  }\n#endif\n#ifdef SCENT\n  // The view lies below', '    c = walls(c, e);'),
    '#ifdef SCENT\n// ---- Scent view',
    'vec3 scene(vec2 p, vec2 s) {',
  ),
};

/** sRGB byte → linear light. */
const fromByte = (b: number) => {
  const x = b / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
/** Linear light → sRGB byte, without the dither. */
const toByte = (c: number) => {
  const x = Math.min(1, Math.max(0, c));
  return Math.round((x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055) * 255);
};

/**
 * The scent at grid position p on the CPU, as render.wgsl `scentView` reads it, from `scent` (2 values per cell), with
 * its gradient and the weight of the cells that hold scent among those read. Up to 2 cells per pixel: bilinear at p,
 * wrapped on the periodic grid, clamped to the box, and outside the dish from the cell inside the rim on the way to the
 * centre; without the cells that `wall` marks, which hold no scent; in a box within half a cell of the edge, the scent
 * of the outer cells' centres going on with its log slope. Zoomed out further, bilinear on the coarse map of
 * scentLevel(), each texel the mean of the cells it covers that hold scent. `kink`: p lies within 0.001 of a sample
 * point, where the bilinear gradient jumps, so float32 on the GPU may take the other side.
 */
function scentLookup(
  scent: Float32Array,
  [w, h]: [number, number],
  boundary: Boundary,
  wall: (x: number, y: number) => boolean,
  [px, py]: [number, number],
  scale: number,
) {
  let kink: boolean;
  let weight = 0; // of the cells that hold scent among those read (render.wgsl Scent.w)
  type Layer = [number, number, number]; // value, gradient x, gradient y
  // The bilinear mix of corners [value of each layer, weight] at fraction (fx, fy), with its gradient per step.
  const mix = (corners: [number[], number][], fx: number, fy: number): Layer[] => {
    const bil = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
    const bx = [fy - 1, 1 - fy, -fy, fy];
    const by = [fx - 1, -fx, 1 - fx, fx];
    let [total, totalX, totalY] = [0, 0, 0];
    const [sum, sumX, sumY] = [
      [0, 0],
      [0, 0],
      [0, 0],
    ];
    corners.forEach(([v, open], i) => {
      const [wt, wx, wy] = [(bil[i] ?? 0) * open, (bx[i] ?? 0) * open, (by[i] ?? 0) * open];
      [total, totalX, totalY] = [total + wt, totalX + wx, totalY + wy];
      for (const k of [0, 1]) {
        sum[k] = (sum[k] ?? 0) + (v[k] ?? 0) * wt;
        sumX[k] = (sumX[k] ?? 0) + (v[k] ?? 0) * wx;
        sumY[k] = (sumY[k] ?? 0) + (v[k] ?? 0) * wy;
      }
    });
    weight = total;
    return [0, 1].map((k): Layer => {
      if (total <= 0) return [0, 0, 0];
      const v = (sum[k] ?? 0) / total;
      return [v, ((sumX[k] ?? 0) - v * totalX) / total, ((sumY[k] ?? 0) - v * totalY) / total];
    });
  };
  const near = (f: number) => Math.min(f, 1 - f) < 1e-3;
  const at = (x: number, y: number) => [scent[(y * w + x) * 2] ?? 0, scent[(y * w + x) * 2 + 1] ?? 0];
  const rim = dishRadius(w, h);
  let layers: Layer[];
  const level = scentLevel(scale);
  if (level > 0) {
    // The coarse map: n texels per side, each the mean over the cells it covers, by the share it covers.
    const n = [scentLevelSize(w, level), scentLevelSize(h, level)] as const;
    const span = [w / n[0], h / n[1]] as const;
    const open = (x: number, y: number) =>
      wall(x, y) || (boundary === 'dish' && Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) > rim) ? 0 : 1;
    const texel = (i: number, j: number): [number[], number] => {
      const [lo, hi] = [
        [i * span[0], j * span[1]],
        [(i + 1) * span[0], (j + 1) * span[1]],
      ] as const;
      const sum = [0, 0, 0];
      for (let y = Math.floor(lo[1]); y < hi[1] && y < h; y++)
        for (let x = Math.floor(lo[0]); x < hi[0] && x < w; x++) {
          const wt =
            (Math.min(hi[0], x + 1) - Math.max(lo[0], x)) * (Math.min(hi[1], y + 1) - Math.max(lo[1], y)) * open(x, y);
          const v = at(x, y);
          sum[0] = (sum[0] ?? 0) + wt * (v[0] ?? 0);
          sum[1] = (sum[1] ?? 0) + wt * (v[1] ?? 0);
          sum[2] = (sum[2] ?? 0) + wt;
        }
      const share = (sum[2] ?? 0) / (span[0] * span[1]);
      return [share > 0 ? [(sum[0] ?? 0) / (sum[2] ?? 1), (sum[1] ?? 0) / (sum[2] ?? 1)] : [0, 0], share];
    };
    const [qx, qy] = [(px * n[0]) / w - 0.5, (py * n[1]) / h - 0.5];
    const [i, j] = [Math.floor(qx), Math.floor(qy)];
    const [fx, fy] = [qx - i, qy - j];
    kink = near(fx) || near(fy);
    const index = (v: number, m: number) => (boundary === 'wrap' ? ((v % m) + m) % m : Math.min(Math.max(v, 0), m - 1));
    const corners = [
      [i, j],
      [i + 1, j],
      [i, j + 1],
      [i + 1, j + 1],
    ].map(([x = 0, y = 0]) => texel(index(x, n[0]), index(y, n[1])));
    layers = mix(corners, fx, fy).map(([v, gx, gy]) => [v, (gx * n[0]) / w, (gy * n[1]) / h]);
  } else {
    const texel = (x: number, y: number): [number, number] => {
      if (boundary === 'wrap') return [((x % w) + w) % w, ((y % h) + h) % h];
      let q: [number, number] = [Math.min(Math.max(x, 0), w - 1), Math.min(Math.max(y, 0), h - 1)];
      if (boundary === 'dish') {
        const [mx, my] = [x + 0.5 - w / 2, y + 0.5 - h / 2];
        const d2 = mx * mx + my * my;
        if (d2 > rim * rim) {
          const k = (rim - 0.75) / Math.sqrt(d2);
          q = [Math.floor(w / 2 + mx * k), Math.floor(h / 2 + my * k)];
        }
      }
      return q;
    };
    // In a box, within half a cell of the edge: the scent at the outer cells' centres, going on with its log slope.
    const [ex, ey] =
      boundary === 'box' ? [Math.min(Math.max(px, 0.5), w - 0.5), Math.min(Math.max(py, 0.5), h - 0.5)] : [px, py];
    const [qx, qy] = [ex - 0.5, ey - 0.5];
    const [i, j] = [Math.floor(qx), Math.floor(qy)];
    const [fx, fy] = [qx - i, qy - j];
    kink = (ex === px && near(fx)) || (ey === py && near(fy));
    const corners = [
      [i, j],
      [i + 1, j],
      [i, j + 1],
      [i + 1, j + 1],
    ].map(([x = 0, y = 0]): [number[], number] => {
      const [tx, ty] = texel(x, y);
      return [at(tx, ty), wall(tx, ty) ? 0 : 1];
    });
    layers = mix(corners, fx, fy).map(([v, gx, gy]) => {
      const k = v > 0 ? Math.exp((gx * (px - ex) + gy * (py - ey)) / v) : 1;
      return [v * k, gx * k, gy * k];
    });
  }
  return { layers, weight, kink };
}

/** No line: no strand measured, or no strain that follows food (scentSensors()). */
const NO_SENSORS = { half: [0, 0, 0, 0], holds: [0, 0, 0, 0] };

/** scentSensors() in float32, as the uniform holds it. */
const sensorsOf = (s: Settings, strand: number) => {
  const { half, holds } = scentSensors(s, strand);
  return { half: half.map(Math.fround), holds: holds.map(Math.fround) };
};

/**
 * The food's difference across sensors `half` cells up and down the gradient at p (render.wgsl `scentSensorLine`),
 * with its change along the gradient, per cell; undefined where the gradient is flat or a sensor senses no food (no
 * cell that holds scent: in a wall). `kink`: a sensor point lies within 0.001 of a sample point.
 */
function sensorDifference(
  scent: Float32Array,
  size: [number, number],
  boundary: Boundary,
  wall: (x: number, y: number) => boolean,
  p: [number, number],
  scale: number,
  half: number,
) {
  const [, gx = 0, gy = 0] = scentLookup(scent, size, boundary, wall, p, scale).layers[0] ?? [];
  const slope = Math.hypot(gx, gy);
  if (!(slope > 0)) return undefined;
  const n = [gx / slope, gy / slope] as const;
  const at = (k: number) =>
    scentLookup(scent, size, boundary, wall, [p[0] + k * half * n[0], p[1] + k * half * n[1]], scale);
  const [up, down] = [at(1), at(-1)];
  if (up.weight <= 0 || down.weight <= 0) return undefined;
  const [u = [0, 0, 0], d = [0, 0, 0]] = [up.layers[0], down.layers[0]];
  return {
    difference: u[0] - d[0],
    change: (u[1] - d[1]) * n[0] + (u[2] - d[2]) * n[1],
    slope,
    kink: up.kink || down.kink,
  };
}

/**
 * The scent view's opacities at grid position p on the CPU (scentLookup()): the glow of the food scent and of the
 * repellent if `repellent`, and the line where the food steers across the sensors as hard as a strand holds
 * (`sensors`, scentSensors()): for each pair the difference across the sensors over the hold, the line where the
 * largest is 1 (render.wgsl `scentSensorLine`, with its shortcut where the gradient puts the ratio more than 20 times
 * off). `kink`: p, or a sensor point of the line, lies within 0.001 of a sample point.
 */
function scentAt(
  scent: Float32Array,
  size: [number, number],
  boundary: Boundary,
  wall: (x: number, y: number) => boolean,
  p: [number, number],
  scale: number,
  repellent = true,
  sensors: { half: number[]; holds: number[] } = NO_SENSORS,
) {
  const here = scentLookup(scent, size, boundary, wall, p, scale);
  const [food = [0, 0, 0], light = [0, 0, 0]] = here.layers;
  let [best, change, kink] = [0, 0, here.kink];
  sensors.half.forEach((half, j) => {
    const hold = sensors.holds[j] ?? 0;
    if (!(half > 0) || !(hold > 0)) return;
    const guess = (Math.hypot(food[1], food[2]) * 2 * half) / hold;
    if (guess < 0.05 || guess > 20) return;
    const d = sensorDifference(scent, size, boundary, wall, p, scale, half);
    if (!d) return;
    kink ||= d.kink;
    if (d.difference / hold > best) [best, change] = [d.difference / hold, d.change / hold];
  });
  const line = scentLine(best, Math.abs(change), scale);
  return {
    food: scentGlow(food[0]),
    line,
    repellent: repellent ? scentGlow(light[0]) : 0,
    /** The scent of both layers at p. */
    values: [food[0], light[0]] as const,
    kink: here.kink || (kink && line > 0.01),
  };
}

/**
 * `s` with the food weight of its one strain that puts the view's line at p: the hold of a strand (scentSensors())
 * equals the food's difference across the strain's sensors there (sensorDifference(), the grid's cells).
 */
function aimLine(
  s: Settings,
  strand: number,
  scent: Float32Array,
  size: [number, number],
  boundary: Boundary,
  wall: (x: number, y: number) => boolean,
  p: [number, number],
): Settings {
  const st = s.strains[0] ?? defaultStrain(0);
  const half = st.sensorOffset * Math.sin((st.sensorAngle * Math.PI) / 180);
  const d = sensorDifference(scent, size, boundary, wall, p, 1, half);
  if (!d || !(d.difference > 0)) throw new Error(`no difference across the sensors at ${p.join(', ')}`);
  const hold = scentSensors(s, strand).holds[0] ?? 0;
  return { ...s, strains: [{ ...st, food: (st.food * hold) / d.difference }] };
}

/** The share of the pixel at grid position p inside the arena, as render.wgsl `fs` draws the box edge and the rim. */
function insideArena(boundary: Boundary, [w, h]: [number, number], [px, py]: [number, number], scale: number) {
  const ramp = (sd: number) => smoothstep(-0.5 * scale, 0.5 * scale, sd);
  if (boundary === 'wrap') return 1;
  if (boundary === 'box') return ramp(Math.min(px, py, w - px, h - py));
  return ramp(dishRadius(w, h) - Math.hypot(px - w / 2, py - h / 2));
}

const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  // Creating the backend compiles and links every GLSL program; errors throw here.
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};

// One backend per API for all model tests: on SwiftShader (CI) a WebGPU device with its pipelines takes
// tens of seconds to start.
describe.each(Object.entries(BACKENDS))('%s', (kind, create) => {
  let backend: Backend;
  /** The canvas of the backend: on WebGL2, getContext() hands back the backend's own context. */
  const canvas = document.createElement('canvas');
  const live: Sim[] = [];

  beforeAll(async () => {
    backend = await create(canvas);
    console.info('backend', backend.description);
    // The first simulation compiles the pipelines: here, under a long timeout, and not in the first test.
    (await backend.createSim(defaultSettings(), 16, 16, 1)).destroy();
  }, 360_000);
  afterEach(() => {
    for (const s of live.splice(0)) s.destroy();
  });
  afterAll(() => {
    backend.destroy();
  });

  async function make(patch: Partial<Settings>, w: number, h: number, agents: number) {
    const sim = await backend.createSim({ ...defaultSettings(), ...patch }, w, h, agents);
    live.push(sim);
    return sim;
  }

  /**
   * The first step after a reset moves the agents without sensing (Jones' order, ADR 0027). A test that writes a trail
   * and agents to see them sense in one step runs this step first. With the layout `empty` no agent lives then, and on
   * a trail of zeros without food the step changes nothing but the step count.
   */
  const pastFirstStep = (sim: Sim) => {
    sim.run(1);
  };

  // wrapCell() wraps with comparisons up to one period outside the grid and with remainders beyond (ADR 0028). Each
  // copy of it, in the simulation shaders and in the view shaders, gives the cell of the integer remainder: at both
  // ends of the range of the comparisons, at the edges of the grid, and far outside. The sides hold 33, 47, 246 and
  // 480, where a float division was not exact on an Apple M3 Pro (ADR 0023), and the smallest sides.
  describe('cell wraps at the edges of a period (ADR 0028)', () => {
    const SIDES = [1, 2, 3, 16, 33, 47, 246, 480, 512, 1536, 4096];
    /** Per axis: around the ends of the range of the comparisons [−n, 2n), around the grid's edges, and far out. */
    const around = (n: number) => [
      ...[-n - 1, -n, -n + 1, -1, 0, 1, n - 1, n, n + 1, 2 * n - 1, 2 * n, 2 * n + 1],
      ...[-2 * n - 1, -7 * n - 3, 9 * n + 5, 1_000_003, -1_000_003, 3 * n, -3 * n],
    ];
    // Each case: a cell (x, y) and a grid of (nx, ny) cells. x runs over the values of nx while y takes those of ny in
    // another order, so both axes meet every value on every side.
    const CASES = SIDES.flatMap((nx, i) => {
      const ny = at(SIDES, (i + 3) % SIDES.length);
      const [xs, ys] = [around(nx), around(ny)];
      return xs.map((x, j) => [x, at(ys, (j + 5) % ys.length), nx, ny] as const);
    });
    const mod = (v: number, n: number) => ((v % n) + n) % n;
    const expected = CASES.map(([x, y, nx, ny]) => [mod(x, nx), mod(y, ny)]);

    const WGSL_ENTRY = `
      @group(0) @binding(20) var<storage, read> wrapIn: array<vec4i>;
      @group(0) @binding(21) var<storage, read_write> wrapOut: array<vec4i>;
      @compute @workgroup_size(64)
      fn wrapTest(@builtin(global_invocation_id) g: vec3u) {
        if (g.x >= arrayLength(&wrapIn)) { return; }
        let v = wrapIn[g.x];
        wrapOut[g.x] = vec4i(wrapCell(v.xy, v.zw), 0, 0);
      }`;
    const GLSL_ENTRY = `
      uniform sampler2D wrapIn;
      void main() {
        vec4 v = texelFetch(wrapIn, ivec2(gl_FragCoord.xy), 0);
        result = vec4(vec2(wrapCell(ivec2(v.xy), ivec2(v.zw))), 0.0, 1.0);
      }`;
    const SOURCES =
      kind === 'webgpu'
        ? { 'common.wgsl': common + WGSL_ENTRY, 'render.wgsl': renderWgsl + WGSL_ENTRY }
        : {
            'common.glsl': commonGlsl + 'out vec4 result;\n' + GLSL_ENTRY,
            'view.glsl': '#define ENV 0\n' + viewGlsl + GLSL_ENTRY,
          };

    async function wrappedOnWebGpu(code: string): Promise<number[][]> {
      const { device } = instance(backend, WebGpuBackend).gpu;
      device.pushErrorScope('validation');
      const data = new Int32Array(CASES.flat());
      const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
      const [input, output] = [0, 1].map(() => device.createBuffer({ size: data.byteLength, usage }));
      if (!input || !output) throw new Error('no buffers');
      device.queue.writeBuffer(input, 0, data);
      const pipeline = await device.createComputePipelineAsync({
        layout: 'auto',
        compute: { module: device.createShaderModule({ code }), entryPoint: 'wrapTest' },
      });
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 20, resource: { buffer: input } },
            { binding: 21, resource: { buffer: output } },
          ],
        }),
      );
      pass.dispatchWorkgroups(Math.ceil(CASES.length / 64));
      pass.end();
      device.queue.submit([enc.finish()]);
      const out = new Int32Array(await readBuffer(device, output));
      input.destroy();
      output.destroy();
      expect((await device.popErrorScope())?.message).toBeUndefined();
      return CASES.map((_, i) => [out[i * 4] ?? NaN, out[i * 4 + 1] ?? NaN]);
    }

    function wrappedOnWebGl2(frag: string): number[][] {
      const gl = canvas.getContext('webgl2');
      if (!gl) throw new Error('no WebGL2 context');
      const version = '#version 300 es\n';
      const p = program(gl, version + 'precision highp float;\n' + fullscreenVert, version + frag);
      // The uniform block of the shader (Params or View, std140) is active also while no code reads it: a draw needs
      // a buffer behind it.
      const block = uniformBlock(gl, 1024, 0);
      // The cases as floats: every value is a whole number below 2^24, so a float holds it exactly.
      const [input, output] = [0, 1].map(() => target(gl, CASES.length, 1, gl.RGBA32F));
      if (!input || !output) throw new Error('no targets');
      writeTarget(gl, input, 0, 0, CASES.length, 1, new Float32Array(CASES.flat()));
      gl.bindFramebuffer(gl.FRAMEBUFFER, output.fbo);
      gl.viewport(0, 0, CASES.length, 1);
      gl.useProgram(p);
      textures(gl, p, { wrapIn: input.texture });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const out = readTarget(gl, output);
      destroyTarget(gl, input);
      destroyTarget(gl, output);
      gl.deleteProgram(p);
      gl.deleteBuffer(block);
      expect(gl.getError()).toBe(gl.NO_ERROR);
      return CASES.map((_, i) => [out[i * 4] ?? NaN, out[i * 4 + 1] ?? NaN]);
    }

    it.each(Object.entries(SOURCES))('wrapCell() of %s gives the cell of the integer remainder', async (_, code) => {
      const got = kind === 'webgpu' ? await wrappedOnWebGpu(code) : wrappedOnWebGl2(code);
      const wrong = CASES.flatMap((c, i) => {
        const [g, e] = [got[i], expected[i]];
        return g?.[0] === e?.[0] && g?.[1] === e?.[1] ? [] : [`(${c.join(', ')}): ${String(g)}, not ${String(e)}`];
      });
      expect(wrong).toEqual([]);
    });
  });

  // While the scent holds only zeros and `env` holds no food and no light, the passes read the scent from one texel
  // of zeros (`scentless`, ADR 0028). That changes no byte: the same passes run on the same values.
  describe('scent of zeros from one texel (ADR 0028)', () => {
    const [W, H] = [48, 33];
    const scentless = (sim: Sim) => (sim as Simulation | GlSim).scentless;
    // Strains that weigh food and light, so a scent that was not zero would steer them.
    const strains = [0, 1].map((i) => ({ ...defaultStrain(i), food: 3, light: 2, sensorOffset: 5 + 30 * i }));
    const food: Stroke = { kind: 'food', from: [10, 10], to: [20, 14], radius: 3 };
    const all = async (sim: Sim) => ({
      agents: await sim.readAgents(),
      trail: Array.from(await sim.readTrail()),
      scent: Array.from(await sim.readScent()),
      view: Array.from(await sim.readView()),
      viewScent: Array.from(await sim.readViewScent()),
    });

    it('reads one texel only while no scent can exist', async () => {
      const sim = await make({ strains }, W, H, 500);
      expect(scentless(sim)).toBe(true);
      sim.paint([{ kind: 'wall', from: [5, 5], to: [9, 5], radius: 1 }]);
      sim.paint([{ kind: 'erase', from: [5, 5], to: [9, 5], radius: 2 }]);
      sim.run(2);
      expect(scentless(sim), 'walls and the eraser add no scent').toBe(true);
      sim.paint([food]);
      expect(scentless(sim), 'a food').toBe(false);
      sim.run(2);
      sim.clearEnvironment();
      expect(scentless(sim), 'the scent of the food stays after a clear').toBe(false);
      sim.reset();
      expect(scentless(sim), 'a reset without sources').toBe(true);
      sim.paint([{ kind: 'light', from: [30, 20], to: [30, 20], radius: 4 }]);
      sim.reset();
      expect(scentless(sim), 'a reset with a light').toBe(false);
      sim.clearEnvironment();
      sim.reset();
      sim.writeScent(new Float32Array(W * H * 2));
      expect(scentless(sim), 'a written scent').toBe(false);
      sim.reset();
      sim.writeEnv(new Uint8Array(W * H * 4).fill(200, 5, 6)); // one food byte
      expect(scentless(sim), 'a written food').toBe(false);
      sim.reset();
      expect(scentless(sim), 'a reset with a written food').toBe(false);
      sim.writeEnv(new Uint8Array(W * H * 4).fill(255, 4, 5)); // one wall byte
      sim.reset();
      expect(scentless(sim), 'a reset with a written wall only').toBe(true);
    });

    it.each(
      STEP_ORDERS.flatMap((stepOrder) =>
        [false, true].flatMap((collisions) => [1, 3].map((diffusion) => ({ stepOrder, collisions, diffusion }))),
      ),
    )(
      'gives the bytes of the passes that read the scent ($stepOrder, collisions $collisions, $diffusion passes)',
      async (patch) => {
        const settings = { seed: 5, strains, density: patch.collisions ? 0.4 : 2, ...patch };
        const n = Math.round(settings.density * W * H);
        const [one, full] = [await make(settings, W, H, n), await make(settings, W, H, n)];
        // A written scent of zeros: the same state, read from the grid's textures.
        full.writeScent(new Float32Array(W * H * 2));
        expect([scentless(one), scentless(full)]).toEqual([true, false]);
        for (const sim of [one, full]) sim.run(12);
        const quiet = await all(one);
        expect(quiet).toEqual(await all(full));
        expect(quiet.scent.every((v) => v === 0) && quiet.viewScent.every((v) => v === 0)).toBe(true);
        // With a food both read the grid's textures, from the same zeros on.
        for (const sim of [one, full]) {
          sim.paint([food]);
          sim.run(8);
        }
        const fed = await all(one);
        expect(fed).toEqual(await all(full));
        expect(Math.max(...fed.scent)).toBeGreaterThan(0);
        // Without the food, after a reset, one texel again: the bytes of a simulation that never had a food.
        const fresh = await make(settings, W, H, n);
        one.clearEnvironment();
        one.reset();
        expect(scentless(one)).toBe(true);
        for (const sim of [one, fresh]) sim.run(12);
        expect(await all(one)).toEqual(await all(fresh));
      },
      // Up to 12.0 s on SwiftShader on an M3 Pro with twice the steps: 120 s keeps it under a quarter (ADR 0010).
      120_000,
    );
  });

  describe('diffusion and decay', () => {
    // 47 and 246 are sides where a float floor(c / side) was not exact on an Apple M3 Pro (WebGL2 on Metal): there
    // GLSL's cellAt took the cell right of the seam from the next row and the row above the top from outside the
    // grid (ADR 0023).
    it.each([
      [32, 16],
      [47, 246],
    ])('apply a periodic 3×3 mean, then × (1 − decay) (Jones 2010, p. 132; %i × %i cells)', async (w, h) => {
      const strains = [0, 1, 2, 3].map((i) => defaultStrain(i));
      const sim = await make({ layout: 'empty', strains }, w, h, 1);
      const trail = Float32Array.from({ length: w * h * 4 }, (_, i) => ((i * 7919) % 101) / 10);
      sim.writeTrail(trail);
      sim.run(1);
      const out = await sim.readTrail();
      let maxErr = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          for (let c = 0; c < 4; c++) {
            let s = 0;
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) s += trail[(((y + dy + h) % h) * w + ((x + dx + w) % w)) * 4 + c] ?? 0;
            maxErr = Math.max(maxErr, Math.abs((s / 9) * 0.9 - (out[(y * w + x) * 4 + c] ?? 0)));
          }
      expect(maxErr).toBeLessThan(1e-5);
    });

    // ADR 0027: the rounding of each order, bit for bit on a periodic grid. Moving first, the last pass takes the mean
    // and the decay as one factor, (1 − decay) / 9 (decision 23); sensing first, it rounds the mean and then the decay,
    // as the code before ADR 0027 did, so the scenes that sense first keep its bytes. The mean is the f32 sum of the 9
    // cells, row by row, times the f32 of 1 / 9 or over 9, whichever the backend computes (Metal multiplies).
    it.each(STEP_ORDERS.flatMap((stepOrder) => [1, 2].map((diffusion) => [stepOrder, diffusion] as const)))(
      'round the mean and the decay of the last pass as the order says (%s, %i passes)',
      async (stepOrder, diffusion) => {
        const [w, h] = [32, 16];
        const strains = [0, 1, 2, 3].map((i) => defaultStrain(i));
        const sim = await make({ layout: 'empty', strains, stepOrder, diffusion }, w, h, 1);
        const trail = Float32Array.from({ length: w * h * 4 }, (_, i) => Math.fround(((i * 7919) % 1013) / 7.3));
        sim.writeTrail(trail);
        sim.run(1);
        const gpu = await sim.readTrail();
        const f = Math.fround;
        const keep = f(0.9);
        const sum = (src: Float32Array, c: number) => {
          const [x, y, lane] = [Math.floor(c / 4) % w, Math.floor(c / 4 / w), c % 4];
          let S = 0;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++)
              S = f(S + (src[(((y + dy + h) % h) * w + ((x + dx + w) % w)) * 4 + lane] ?? 0));
          return S;
        };
        // One step with a mean of `rcp` (× f32(1 / 9)) or of a division, and a last pass that `fuses` the decay.
        const emulate = (rcp: boolean, fuses: boolean) => {
          const mean = (S: number) => (rcp ? f(S * f(1 / 9)) : f(S / 9));
          const factor = rcp ? f(keep * f(1 / 9)) : f(keep / 9);
          let v = trail;
          for (let pass = 0; pass < diffusion; pass++) {
            const last = pass === diffusion - 1;
            const src = v;
            v = src.map((_, c) => {
              const S = sum(src, c);
              if (!last) return mean(S);
              return fuses ? f(S * factor) : f(mean(S) * keep);
            });
          }
          return v;
        };
        const equal = (cpu: Float32Array) => cpu.every((v, i) => v === gpu[i]);
        const fuses = stepOrder === 'move-first';
        expect(equal(emulate(true, fuses)) || equal(emulate(false, fuses)), 'the rounding of the order').toBe(true);
        expect(equal(emulate(true, !fuses)) || equal(emulate(false, !fuses)), 'the other order').toBe(false);
      },
    );

    // ADR 0027: moving first, the step's deposits come after its diffusion, for the sensors of the next step; sensing
    // first, they diffuse and decay in their own step.
    it.each(STEP_ORDERS)('balance mass with deposits (%s)', async (stepOrder) => {
      const sim = await make({ density: 0.5, stepOrder }, 64, 64, 2048);
      sim.run(10);
      const before = total(lane(await sim.readTrail()));
      sim.run(1);
      const after = total(lane(await sim.readTrail()));
      const moved = total(lane(await sim.readCounts()));
      expect(moved).toBe(2048);
      // Σ trail′ = keep · Σ trail + deposit · Σ counts moving first, keep · (Σ trail + deposit · Σ counts) sensing first.
      const expected = stepOrder === 'move-first' ? 0.9 * before + 5 * moved : 0.9 * (before + 5 * moved);
      expect(Math.abs(after - expected) / expected).toBeLessThan(1e-5);
    });

    // ADR 0049: a new simulation builds no diffusion pass and no outline pass. A step builds the diffusion passes it
    // runs, and a stroke the outline pass it takes, each once. Built at the start, the ten diffusion passes took most
    // of a start of the app on SwiftShader. The simulation here gets pipelines of its own, also in a repeated run: no
    // other test or run can have built them already.
    let runs = 0;
    it.runIf(kind === 'webgpu')(
      'build the diffusion and outline passes at their first use, and each once',
      async () => {
        const { device } = instance(backend, WebGpuBackend).gpu;
        const now = vi.spyOn(device, 'createComputePipeline');
        const later = vi.spyOn(device, 'createComputePipelineAsync');
        onTestFinished(() => {
          now.mockRestore();
          later.mockRestore();
        });
        /** The constants of each pipeline built so far of this entry point: of the plain passes, without VIEW or COVERED. */
        const built = (entryPoint: string) =>
          [...now.mock.calls, ...later.mock.calls]
            .map(([d]) => d.compute)
            .filter((c) => c.entryPoint === entryPoint && !c.constants?.VIEW && !c.constants?.COVERED)
            .map((c) => {
              const k = c.constants ?? {};
              return Object.keys(k)
                .sort()
                .map((name) => `${name}=${String(k[name])}`)
                .join(' ');
            })
            .sort();
        const pass = (first: number, last: number, senseFirst: number) =>
          `BLUR=1 FIRST=${first} LAST=${last} SENSE_FIRST=${senseFirst}`;
        const settings = {
          ...defaultSettings(),
          layout: 'empty' as const,
          diffusion: 3,
          stepOrder: 'sense-first' as const,
        };
        device.pushErrorScope('validation');
        const sim = await Simulation.create(
          device,
          settings,
          32,
          16,
          1,
          agentsWgsl,
          `${diffuseWgsl}\n// Run ${++runs} of one test.\n`,
        );
        live.push(sim);
        expect([built('diffuse'), built('outline')], 'at the start').toEqual([[], []]);

        sim.run(2);
        const three = [pass(0, 0, 1), pass(0, 1, 1), pass(1, 0, 1)];
        expect(built('diffuse'), 'three passes sensing first').toEqual(three);
        // Two passes run the first and the last of the three: none is built again.
        sim.update({ ...settings, diffusion: 2 });
        sim.run(2);
        expect(built('diffuse'), 'two passes').toEqual(three);
        sim.update({ ...settings, diffusion: 2, stepOrder: 'move-first' });
        sim.run(2);
        expect(built('diffuse'), 'two passes moving first').toEqual([...three, pass(0, 1, 0), pass(1, 0, 0)].sort());

        // Food takes the outline pass without the tile of `env`, a wall the one with it.
        const food: Stroke = { kind: 'food', from: [4, 4], to: [12, 6], radius: 2 };
        sim.paint([food]);
        sim.paint([{ ...food, from: [20, 8], to: [24, 8] }]);
        const foods = built('outline');
        expect(foods.length, 'food').toBeGreaterThan(0);
        for (const c of foods) expect(c, 'food').toContain('TILED=0');
        sim.paint([{ kind: 'wall', from: [16, 2], to: [16, 12], radius: 1 }]);
        sim.run(1);
        await sim.finish();
        const all = built('outline');
        expect(all.filter((c) => !c.includes('TILED=0')).length, 'a wall').toBeGreaterThan(0);
        expect(new Set(all).size, 'each once').toBe(all.length);
        expect((await device.popErrorScope())?.message).toBeUndefined();
      },
      120_000,
    );
  });

  // Moving first (Jones 2010, p. 133): every agent moves and deposits, then every agent senses and turns, then the
  // trail map diffuses (ADR 0027). A step here senses for the moves before it, moves, diffuses, and then adds the
  // deposits of its moves: the trail holds the map as the next sensors read it. Sensing first (Jones 2011, p. 1350;
  // Fogleman), a step senses the map after the last diffusion, moves, and diffuses with its deposits.
  describe('the order of a step (ADR 0027)', () => {
    const MOVE_FIRST = 'move-first' as const;
    const RA = 30;
    // SA 10° and SO 9 from (32.5, 32.5), heading +x: sensor cells F (41, 32), FL (41, 30), FR (41, 34).
    const strains = [{ ...defaultStrain(0), sensorAngle: 10, rotationAngle: RA, sensorOffset: 9 }];
    const deg = (a: { heading: number } | undefined) => Math.round(((a?.heading ?? 0) * 180) / Math.PI + 360) % 360;

    it.each([false, true])(
      'adds the deposits of a step after its diffusion, so the trail holds them undiffused (collisions %s)',
      async (collisions) => {
        const [w, h] = [32, 32];
        const settings = { ...defaultSettings(), layout: 'empty' as const, strains, collisions, stepOrder: MOVE_FIRST };
        const sim = await make(settings, w, h, 1);
        pastFirstStep(sim);
        sim.writeAgent(0, { x: 10.5, y: 10.5, heading: 0, bits: 4 });
        if (collisions) sim.update({ ...settings, collisions: true });
        sim.run(1);
        const trail = lane(await sim.readTrail());
        // The agent moved into cell (11, 10): the deposit there, and nothing in the cells around it.
        expect(trail[10 * w + 11]).toBe(5);
        expect(total(trail)).toBe(5);
        // The next step diffuses and decays it, then adds the next deposit, in cell (12, 10).
        sim.run(1);
        const next = lane(await sim.readTrail());
        expect(next[10 * w + 12]).toBeCloseTo(5 + (0.9 * 5) / 9, 5);
        expect(next[9 * w + 11]).toBeCloseTo((0.9 * 5) / 9, 5);
        expect(total(next)).toBeCloseTo(0.9 * 5 + 5, 4);
      },
    );

    /**
     * Agent A at (31.5, 32.5) and agent B at `b`, both heading +x on a map without trail: in the first sensing step both
     * read 0 and move one cell, so A reaches (32.5, 32.5) and B deposits in the cell ahead of it. Returns A's turn in
     * the next step, in degrees.
     */
    async function turnAfter(b: [number, number], collisions: boolean) {
      const settings = { ...defaultSettings(), layout: 'empty' as const, strains, collisions, stepOrder: MOVE_FIRST };
      const sim = await make(settings, 64, 64, 2);
      pastFirstStep(sim);
      sim.writeAgent(0, { x: 31.5, y: 32.5, heading: 0, bits: 4 });
      sim.writeAgent(1, { x: b[0], y: b[1], heading: 0, bits: 4 });
      if (collisions) sim.update({ ...settings, collisions: true });
      sim.run(1);
      expect(total(lane(await sim.readCounts())), 'both moved').toBe(2);
      sim.run(1);
      return deg((await sim.readAgents())[0]);
    }

    it.each([false, true])(
      'senses the deposits of the last moves before they diffuse (collisions %s)',
      async (collisions) => {
        // B deposits in FL's cell (41, 30): A turns left toward it.
        expect(await turnAfter([40.5, 30.5], collisions)).toBe(360 - RA);
        // B deposits in cell (41, 31), between F and FL. Undiffused, no sensor reads it and A keeps its heading. After
        // a diffusion F and FL would read the same and FR less, and A would turn left.
        expect(await turnAfter([40.5, 31.5], collisions)).toBe(0);
      },
    );

    // Sensing first (Jones 2011, Fogleman; ADR 0027): every agent senses, moves and deposits, then the map diffuses.
    it.each([false, true])(
      "senses in every step and diffuses the step's deposits, sensing first (collisions %s)",
      async (collisions) => {
        const [w, h] = [64, 64];
        const settings = {
          ...defaultSettings(),
          layout: 'empty' as const,
          strains,
          collisions,
          stepOrder: 'sense-first' as const,
        };
        const sim = await make(settings, w, h, 1);
        // Only the right sensor reads trail: the first step senses it.
        const trail = new Float32Array(w * h * 4);
        trail[(34 * w + 41) * 4] = 100;
        sim.writeTrail(trail);
        sim.writeAgent(0, { x: 32.5, y: 32.5, heading: 0, bits: 4 });
        if (collisions) sim.update({ ...settings, collisions: true });
        sim.run(1);
        const [a] = await sim.readAgents();
        expect(deg(a)).toBe(RA);
        // The deposit went into the step's diffusion: 0.9 · 5 / 9 in the 3 × 3 around the new cell.
        const cell = [Math.floor(a?.x ?? 0), Math.floor(a?.y ?? 0)] as const;
        const out = lane(await sim.readTrail());
        expect(out[cell[1] * w + cell[0]]).toBeCloseTo((0.9 * 5) / 9, 5);
        expect(out[(cell[1] + 1) * w + cell[0] + 1]).toBeCloseTo((0.9 * 5) / 9, 5);
      },
    );

    it.each([false, true])(
      'moves with the start heading in the first step after a reset, and senses from the second (collisions %s)',
      async (collisions) => {
        const [w, h] = [64, 64];
        const settings = { ...defaultSettings(), layout: 'empty' as const, strains, collisions, stepOrder: MOVE_FIRST };
        const sim = await make(settings, w, h, 1);
        // Only the right sensor reads trail, here and one cell further on.
        const trail = new Float32Array(w * h * 4);
        for (const x of [41, 42]) trail[(34 * w + x) * 4] = 100;
        sim.writeTrail(trail);
        sim.writeAgent(0, { x: 32.5, y: 32.5, heading: 0, bits: 4 });
        if (collisions) sim.update({ ...settings, collisions: true });
        sim.run(1);
        const [first] = await sim.readAgents();
        expect([first?.x, first?.y, deg(first)]).toEqual([33.5, 32.5, 0]);
        sim.run(1);
        expect(deg((await sim.readAgents())[0])).toBe(RA);
      },
    );
  });

  // ADR 0027 (owner, 2026-11-12, "Weich"): the view draws the map after the step's diffusion in either order. Moving
  // first the view runs the step's diffusion passes without its sources into textures that the simulation does not
  // read; sensing first the trail is that map, and the view draws it without a pass.
  describe('the view (ADR 0027)', () => {
    const viewOf = (sim: Sim) =>
      kind === 'webgpu' ? instance(sim, Simulation).viewTexture : instance(sim, GlSim).viewTrail();
    const trailOf = (sim: Sim) =>
      kind === 'webgpu' ? instance(sim, Simulation).current.trail : instance(sim, GlSim).currentTrail;
    const bits = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
    const state = async (sim: Sim) => ({
      agents: await sim.readAgents(),
      trail: Array.from(await sim.readTrail()),
      scent: Array.from(await sim.readScent()),
    });
    const WALL: Stroke[] = [
      { kind: 'wall', from: [20, 4], to: [20, 30], radius: 1.5 },
      { kind: 'wall', from: [2, 38], to: [30, 38], radius: 1 }, // at the bottom edge
    ];

    // Without agents and sources a step is its diffusion and decay: the view of a state is the trail after the next
    // step, bit for bit, in both models, with one and two diffusion passes, in a box with walls, and again after it.
    // With agents and food the next step adds its deposits: the view is that trail wherever no agent moved in.
    it.each([
      ['jones', 1, false],
      ['extended', 1, false],
      ['extended', 2, false],
      ['jones', 1, true],
      ['extended', 2, true],
    ] as const)(
      "draws the trail and scent after the step's diffusion, moving first (%s model, %i passes, agents %s)",
      async (model, diffusion, agents) => {
        const [w, h] = [48, 40];
        const settings: Settings = {
          ...defaultSettings(),
          seed: 6,
          layout: agents ? 'mixed' : 'empty',
          density: 0.2,
          model,
          collisions: model === 'jones',
          boundary: 'box',
          diffusion,
          foodStrength: 0.05,
          stepOrder: 'move-first',
          strains: [defaultStrain(0)],
        };
        const sim = await make(settings, w, h, agents ? Math.round(0.2 * w * h) : 1);
        sim.paint(agents ? [...WALL, { kind: 'food', from: [8, 8], to: [12, 30], radius: 3 }] : WALL);
        sim.reset();
        let r = 3;
        const rnd = () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
        // The view of the map before: a new trail or scent makes it anew.
        await sim.readView();
        sim.writeTrail(Float32Array.from({ length: w * h * 4 }, () => Math.fround(100 * rnd())));
        await sim.readViewScent();
        sim.writeScent(Float32Array.from({ length: w * h * 2 }, () => Math.fround(100 * rnd())));
        const env = await sim.readEnv();
        for (let k = 0; k < 3; k++) {
          const raw = await sim.readTrail();
          const rawScent = await sim.readScent();
          const view = await sim.readView();
          const viewScent = await sim.readViewScent();
          expect(viewOf(sim)).not.toBe(trailOf(sim));
          // The trail the simulation senses is unchanged by the view's passes.
          expect(bits(await sim.readTrail(), raw), 'the trail stays').toBe(true);
          sim.run(1);
          const next = await sim.readTrail();
          const counts = await sim.readCounts();
          const moved = counts.reduce((n, c) => n + c, 0);
          expect(moved > 0, 'agents moved').toBe(agents);
          for (let i = 0; i < next.length; i++) {
            const deposit = (counts[i] ?? 0) * 5;
            if (deposit === 0) expect(Object.is(next[i], view[i]), `step ${k}, value ${i}`).toBe(true);
            else
              expect(Math.abs((next[i] ?? 0) - deposit - (view[i] ?? 0)), `step ${k}, value ${i}`).toBeLessThan(1e-3);
          }
          expect(bits(view, raw)).toBe(false);
          // The scent likewise, wherever no food adds its source (no light is painted).
          const nextScent = await sim.readScent();
          for (let i = 0; i < nextScent.length; i++)
            if ((env[(i >> 1) * 4 + 1] ?? 0) === 0)
              expect(Object.is(nextScent[i], viewScent[i]), `step ${k}, scent ${i}`).toBe(true);
          expect(bits(viewScent, rawScent)).toBe(false);
        }
      },
      // Up to 7.2 s on SwiftShader on an M3 Pro, 28.8 s at the four times of CI: 120 s keeps it under a quarter (ADR 0010).
      120_000,
    );

    // Sensing first the textures hold the map after the step's diffusion: the view draws them, and runs no pass.
    it.each([1, 2])('draws the trail itself, sensing first (%i passes)', async (diffusion) => {
      const [w, h] = [48, 40];
      const settings: Settings = { ...defaultSettings(), seed: 4, density: 0.5, diffusion, foodStrength: 0.05 };
      const sim = await make(settings, w, h, Math.round(0.5 * w * h));
      sim.paint([{ kind: 'food', from: [10, 10], to: [30, 20], radius: 3 }]);
      sim.run(5);
      expect(viewOf(sim)).toBe(trailOf(sim));
      expect(bits(await sim.readView(), await sim.readTrail())).toBe(true);
    });

    // The view's passes change nothing the simulation reads: agents, trail and scent after 12 steps with the view made
    // after each step equal those of a run without it, with one and two passes, with agents, food and walls.
    it.each([1, 2])(
      'leaves the simulation as it runs without the view, moving first (%i passes)',
      async (diffusion) => {
        const [w, h] = [48, 40];
        const settings: Settings = {
          ...defaultSettings(),
          seed: 9,
          density: 0.3,
          boundary: 'box',
          diffusion,
          foodStrength: 0.05,
          stepOrder: 'move-first',
        };
        const run = async (view: boolean) => {
          const sim = await make(settings, w, h, Math.round(0.3 * w * h));
          sim.paint([...WALL, { kind: 'food', from: [8, 8], to: [12, 30], radius: 3 }]);
          sim.reset();
          for (let k = 0; k < 12; k++) {
            sim.run(1);
            if (view) await sim.readView();
          }
          return state(sim);
        };
        expect(await run(true)).toEqual(await run(false));
      },
    );
  });

  // ADR 0046: the Jones model takes the mean of its one map over a window of 3 to 15 cells a side, as Jones' later
  // papers do (5 × 5 as a rule; 15 × 15 in Tsuda, Jones et al. 2011). The window has the rules of the 3 × 3 mean
  // (ADR 0027): a cell outside a closed arena counts 0 and holds 0, a wall of the Jones model is a site of the lattice,
  // and the divisor is the number of cells of the window. The CPU reference (diffuse-reference.ts) sums the window
  // as the papers state it; the passes sum its rows and then its columns.
  describe('the mean window (ADR 0046)', () => {
    const WINDOWS = [3, 5, 15] as const;
    const relError = (gpu: Float32Array, cpu: Float64Array) => {
      const scale = Math.max(...Array.from(cpu, Math.abs), 1e-30);
      return Math.max(...Array.from(cpu, (v, i) => Math.abs((gpu[i] ?? 0) - v))) / scale;
    };
    const laneOf = (data: Float32Array, stride: number, l: number) =>
      Float32Array.from({ length: data.length / stride }, (_, c) => data[c * stride + l] ?? 0);
    const jones = (patch: Partial<Settings>): Settings => ({
      ...defaultSettings(),
      model: 'jones',
      collisions: true,
      foodStrength: 0.05,
      strains: [defaultStrain(0)],
      ...patch,
    });
    /** Runs `body` and expects no validation error of the device: a pipeline of the window is built at its first use. */
    async function valid<T>(body: () => Promise<T>): Promise<T> {
      if (kind !== 'webgpu') return body();
      const { device } = instance(backend, WebGpuBackend).gpu;
      device.pushErrorScope('validation');
      const out = await body();
      expect((await device.popErrorScope())?.message).toBeUndefined();
      return out;
    }
    const state = async (sim: Sim) => ({
      agents: await sim.readAgents(),
      trail: Array.from(await sim.readTrail()),
      scent: Array.from(await sim.readScent()),
    });
    const bits = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
    /** Food along and across the edges and beside the walls, and walls across the middle and at the bottom edge. */
    const SCENE: Stroke[] = [
      { kind: 'food', from: [1, 4], to: [1, 36], radius: 2.5 },
      { kind: 'food', from: [46, 30], to: [50, 33], radius: 3 },
      { kind: 'food', from: [20, 10], to: [20, 10], radius: 3 },
      { kind: 'light', from: [30, 1], to: [40, 2], radius: 3 },
      { kind: 'wall', from: [24, 5], to: [24, 30], radius: 1 },
      { kind: 'wall', from: [10, 39], to: [16, 39], radius: 1.5 },
    ];

    // A random trail, food and walls, 6 steps without agents against the float64 reference, for the windows 3, 5 and
    // 15 in every arena and each order of a step. The reference of another window is far off.
    it.each(
      WINDOWS.flatMap((window) =>
        BOUNDARIES.flatMap((boundary) => STEP_ORDERS.map((stepOrder) => [window, boundary, stepOrder] as const)),
      ),
    )(
      'takes the mean of trail and scent over the window as the CPU reference does (%i cells, %s, %s)',
      async (window, boundary, stepOrder) => {
        const [w, h] = [48, 40];
        const settings = jones({ layout: 'empty', boundary, stepOrder, meanWindow: window, lightStrength: 0.2 });
        const steps = 6;
        const [gpuTrail, gpuScent, env, trail] = await valid(async () => {
          const sim = await make(settings, w, h, 1);
          sim.paint(SCENE);
          let r = 5;
          const rnd = () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
          const start = Float32Array.from({ length: w * h * 4 }, () => Math.fround(100 * rnd()));
          sim.writeTrail(start);
          sim.run(steps);
          return [await sim.readTrail(), await sim.readScent(), await sim.readEnv(), start] as const;
        });
        const g = meanGrid(env, w, h, boundary, true);
        const food = (c: number) => ((env[c * 4 + 1] ?? 0) / 255) * 255 * 0.05;
        const none = () => 0;
        const run = (lane: Float64Array, source: (c: number) => number, side: number, grid = g) => {
          let v = lane;
          for (let k = 0; k < steps; k++) v = meanStep(v, grid, side, 0.9, source, stepOrder);
          return v;
        };
        const lane0 = Float64Array.from({ length: w * h }, (_, c) => trail[c * 4] ?? 0);
        const zero = new Float64Array(w * h);
        const [gpuLane, gpuFood] = [laneOf(gpuTrail, 4, 0), laneOf(gpuScent, 2, 0)];
        expect(relError(gpuLane, run(lane0, none, window)), 'trail').toBeLessThan(1e-5);
        expect(relError(gpuFood, run(zero, food, window)), 'food').toBeLessThan(1e-5);
        // The repellent of the Jones model (ADR 0044) takes the same window: drawn light is its source.
        const light = (c: number) => ((env[c * 4 + 2] ?? 0) / 255) * 255 * 0.2;
        const gpuLight = laneOf(gpuScent, 2, 1);
        expect(Math.max(...gpuLight), 'repellent').toBeGreaterThan(0);
        expect(relError(gpuLight, run(zero, light, window)), 'repellent').toBeLessThan(1e-5);
        for (const other of WINDOWS.filter((o) => o !== window)) {
          expect(relError(gpuLane, run(lane0, none, other)), `trail, ${other}`).toBeGreaterThan(1e-3);
          expect(relError(gpuFood, run(zero, food, other)), `food, ${other}`).toBeGreaterThan(1e-3);
        }
        // Walls as sinks, the rule of the extended model, are far off: the window of the Jones model reads its walls.
        expect(relError(gpuLane, run(lane0, none, window, meanGrid(env, w, h, boundary, false)))).toBeGreaterThan(1e-3);
        // A wall holds trail, and a cell outside the dish holds none.
        const kinds = Array.from(g.kinds);
        const held = (kindOf: number) =>
          kinds.reduce((sum, k, c) => sum + (k === kindOf ? (gpuTrail[c * 4] ?? 0) : 0), 0);
        expect(held(CellKind.wall)).toBeGreaterThan(0);
        expect(held(CellKind.sink)).toBe(0);
        expect(kinds.includes(CellKind.sink)).toBe(boundary === 'dish');
      },
      120_000,
    );

    // The sources of a step enter the mean over the window as they enter the 3 × 3 mean: after the decay moving first,
    // before the mean sensing first, and food with the covered-food factor where an agent covers it.
    it.each(WINDOWS.slice(1).flatMap((window) => STEP_ORDERS.map((stepOrder) => [window, stepOrder] as const)))(
      'adds the deposits and the covered food of a step to the mean over the window (%i cells, %s)',
      async (window, stepOrder) => {
        const [w, h] = [64, 48];
        const settings = jones({
          seed: 5,
          density: 0.08,
          stepOrder,
          meanWindow: window,
          coveredFood: true,
          coveredFoodFactor: 0.001,
        });
        const [before, after, env, counts, agents] = await valid(async () => {
          const sim = await make(settings, w, h, Math.round(0.08 * w * h));
          sim.paint([
            { kind: 'food', from: [6, 6], to: [58, 40], radius: 3 },
            { kind: 'food', from: [0.5, 4], to: [0.5, 44], radius: 2.5 }, // across the x seam
          ]);
          sim.reset();
          sim.run(20);
          const start = { trail: await sim.readTrail(), scent: await sim.readScent() };
          sim.run(1);
          const end = { trail: await sim.readTrail(), scent: await sim.readScent() };
          return [start, end, await sim.readEnv(), await sim.readCounts(), await sim.readAgents()] as const;
        });
        const g = meanGrid(env, w, h, 'wrap', true);
        const alive = new Uint8Array(w * h);
        for (const a of agents) if ((a.bits & 4) !== 0) alive[Math.floor(a.y) * w + Math.floor(a.x)] = 1;
        const coveredAt = (c: number) => {
          const [x, y] = [c % w, Math.floor(c / w)];
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) if (alive[((y + dy + h) % h) * w + ((x + dx + w) % w)] === 1) return true;
          return false;
        };
        const food = (factor: number) => (c: number) =>
          ((env[c * 4 + 1] ?? 0) / 255) * 255 * 0.05 * (coveredAt(c) ? factor : 1);
        const deposit = (c: number) => (counts[c * 4] ?? 0) * 5;
        const lane = (data: Float32Array, stride: number) => Float64Array.from(laneOf(data, stride, 0));
        const step = (map: Float64Array, source: (c: number) => number) =>
          meanStep(map, g, window, 0.9, source, stepOrder);
        const [trail, scent] = [laneOf(after.trail, 4, 0), laneOf(after.scent, 2, 0)];
        expect(relError(trail, step(lane(before.trail, 4), deposit)), 'trail').toBeLessThan(1e-5);
        expect(relError(scent, step(lane(before.scent, 2), food(0.001))), 'scent').toBeLessThan(1e-4);
        // Agents moved and cover some food: the references without the deposits and without covered food are far off.
        expect(counts.reduce((n, c) => n + c, 0)).toBeGreaterThan(100);
        expect(
          relError(
            trail,
            step(lane(before.trail, 4), () => 0),
          ),
        ).toBeGreaterThan(1e-3);
        expect(relError(scent, step(lane(before.scent, 2), food(1)))).toBeGreaterThan(1e-3);
      },
      120_000,
    );

    // The extended model always runs the 3 × 3 mean (meanWindowOf()): a window that reached its settings past
    // constrain() changes nothing, with one pass and with two. In the Jones model the window changes the run.
    it('runs the 3 × 3 mean in the extended model whatever the window says', async () => {
      const [w, h] = [48, 40];
      const run = async (patch: Partial<Settings>) => {
        const settings = { ...jones({ seed: 3, density: 0.2, boundary: 'box' }), ...patch };
        const sim = await make(settings, w, h, Math.round(0.2 * w * h));
        sim.paint(SCENE);
        sim.reset();
        sim.run(12);
        return state(sim);
      };
      for (const diffusion of [1, 2]) {
        const three = await run({ model: 'extended', diffusion });
        expect(await run({ model: 'extended', diffusion, meanWindow: 5 }), `${diffusion}`).toEqual(three);
      }
      expect(await valid(() => run({ meanWindow: 5 }))).not.toEqual(await run({}));
    }, 120_000);

    // ADR 0027: moving first the view draws the map after the step's diffusion. With a window above 3 × 3 the view runs
    // the two dispatches of the window into the free pair and the third pair: without agents it is the trail after the
    // next step, bit for bit, and the scent after the next step without the source of the food. The map that the agents
    // sense stays as it is.
    it.each(WINDOWS.slice(1))(
      "draws the trail and scent after the step's mean over the window, moving first (%i cells)",
      async (window) => {
        const [w, h] = [48, 40];
        const settings = jones({ layout: 'empty', boundary: 'dish', stepOrder: 'move-first', meanWindow: window });
        await valid(async () => {
          const sim = await make(settings, w, h, 1);
          sim.paint(SCENE);
          const env = await sim.readEnv();
          // The source of each lane: food in lane 0, and in lane 1 the repellent of drawn light (ADR 0044).
          const food = (i: number) =>
            i % 2 === 0
              ? ((env[(i >> 1) * 4 + 1] ?? 0) / 255) * 255 * 0.05
              : ((env[(i >> 1) * 4 + 2] ?? 0) / 255) * 255 * settings.lightStrength;
          let r = 3;
          const rnd = () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
          sim.writeTrail(Float32Array.from({ length: w * h * 4 }, () => Math.fround(100 * rnd())));
          sim.writeScent(Float32Array.from({ length: w * h * 2 }, () => Math.fround(100 * rnd())));
          for (let k = 0; k < 3; k++) {
            const [raw, rawScent] = [await sim.readTrail(), await sim.readScent()];
            const [view, viewScent] = [await sim.readView(), await sim.readViewScent()];
            expect(bits(await sim.readTrail(), raw), 'the trail stays').toBe(true);
            expect(bits(await sim.readScent(), rawScent), 'the scent stays').toBe(true);
            expect(bits(view, raw)).toBe(false);
            sim.run(1);
            expect(bits(await sim.readTrail(), view), `trail, step ${k}`).toBe(true);
            const nextScent = await sim.readScent();
            let fed = 0;
            for (let i = 0; i < nextScent.length; i++) {
              const [next, drawn] = [nextScent[i] ?? 0, viewScent[i] ?? 0];
              if (food(i) === 0) expect(Object.is(next, drawn), `scent ${i}, step ${k}`).toBe(true);
              else expect(Math.abs(next - food(i) - drawn), `source ${i}, step ${k}`).toBeLessThan(1e-3);
              if (food(i) > 0) fed++;
            }
            expect(fed).toBeGreaterThan(20);
          }
        });
      },
      120_000,
    );

    // The view's dispatches change nothing that the simulation reads, with agents, food and walls.
    it('leaves the simulation as it runs without the view, moving first with a window of 5 cells', async () => {
      const [w, h] = [48, 40];
      const settings = jones({ seed: 9, density: 0.2, boundary: 'box', stepOrder: 'move-first', meanWindow: 5 });
      const run = async (view: boolean) => {
        const sim = await make(settings, w, h, Math.round(0.2 * w * h));
        sim.paint(SCENE);
        sim.reset();
        for (let k = 0; k < 12; k++) {
          sim.run(1);
          if (view) await sim.readView();
        }
        return state(sim);
      };
      expect(await valid(() => run(true))).toEqual(await run(false));
    }, 120_000);
  });

  // ADR 0047: the Electrode tool. Tsuda, Jones et al. 2011 (p. 10) model a current in Jones' one map: a current sink
  // (the cathode) projects +255 and a current source (the anode) −255 at every step, and the map takes the mean of
  // 15 × 15 cells. The poles lie in the fourth byte of a cell of `env`. The cathode releases into the food scent and
  // the anode into the repellent, so in the Jones model trail + food scent − repellent is that map.
  describe('the electrode tool (ADR 0047)', () => {
    const relError = (gpu: Float32Array, cpu: Float64Array) => {
      const scale = Math.max(...Array.from(cpu, Math.abs), 1e-30);
      return Math.max(...Array.from(cpu, (v, i) => Math.abs((gpu[i] ?? 0) - v))) / scale;
    };
    const laneOf = (data: Float32Array, stride: number, l: number) =>
      Float32Array.from({ length: data.length / stride }, (_, c) => data[c * stride + l] ?? 0);
    const jones = (patch: Partial<Settings>): Settings => ({
      ...defaultSettings(),
      model: 'jones',
      collisions: true,
      strains: [defaultStrain(0)],
      ...patch,
    });
    /** 1 where cell c holds the pole: the cathode byte 255, the anode byte 128. */
    const poleAt = (env: Uint8Array, c: number, pole: 'cathode' | 'anode') =>
      (env[c * 4 + 3] ?? 0) === (pole === 'cathode' ? 255 : 128) ? 1 : 0;
    /** Both poles, beside and across a wall, over food and light, at the edges and across the seam. */
    const SCENE: Stroke[] = [
      { kind: 'wall', from: [24, 5], to: [24, 30], radius: 1 },
      { kind: 'food', from: [12, 10], to: [12, 10], radius: 3 },
      { kind: 'light', from: [36, 30], to: [36, 30], radius: 4 },
      { kind: 'cathode', from: [10, 12], to: [14, 12], radius: 2 }, // over a part of the food
      { kind: 'cathode', from: [0.3, 30], to: [0.3, 34], radius: 2 }, // across the x seam, at the edge of the box
      { kind: 'anode', from: [38, 28], to: [38, 28], radius: 2.5 }, // over a part of the light
      { kind: 'anode', from: [20, 20.2], to: [28, 20.2], radius: 1.5 }, // across the wall
      { kind: 'anode', from: [30, 38.3], to: [34, 38.3], radius: 2 }, // across the y seam
    ];

    it('paints the poles into the fourth byte as the CPU reference does, and a wall and an erase clear them', async () => {
      const [w, h] = [48, 40];
      const strokes: Stroke[] = [
        ...SCENE,
        { kind: 'anode', from: [11.37, 12.21], to: [11.37, 12.21], radius: 1.13 }, // over a cathode: the cell changes
        { kind: 'cathode', from: [38.29, 27.63], to: [38.29, 27.63], radius: 1.21 }, // over an anode
        { kind: 'wall', from: [0.5, 31.9], to: [3.3, 31.9], radius: 0.75 }, // over a cathode: clears it
        { kind: 'erase', from: [32.21, 38.37], to: [32.21, 38.37], radius: 1.37 }, // clears an anode
        { kind: 'food', from: [20.3, 20.4], to: [20.3, 20.4], radius: 1.9 }, // over an anode: both stay
      ];
      for (const boundary of BOUNDARIES) {
        const ref = new Uint8Array(w * h * 4);
        const margin = { min: Infinity };
        for (const s of strokes) paintReference(ref, w, h, s, boundary, margin);
        expect(margin.min).toBeGreaterThan(1e-3);
        const one = await make({ layout: 'empty', boundary }, w, h, 1);
        for (const s of strokes) one.paint([s]);
        const all = await make({ layout: 'empty', boundary }, w, h, 1);
        all.paint(strokes);
        for (const sim of [one, all]) {
          const env = await sim.readEnv();
          const wrong: string[] = [];
          for (let i = 0; i < ref.length; i++)
            if (Math.abs((env[i] ?? 0) - (ref[i] ?? 0)) > (i % 4 === 2 ? 1 : 0))
              wrong.push(`${boundary} cell ${Math.floor(i / 4)} byte ${i % 4}: ${env[i] ?? '-'} ≠ ${ref[i] ?? '-'}`);
          expect(wrong).toEqual([]);
          expect(sim.hasElectrodes).toBe(true);
        }
        const env = await all.readEnv();
        const at = (x: number, y: number) => Array.from(env.subarray((y * w + x) * 4, (y * w + x) * 4 + 4));
        const bytes = new Set(Array.from(env).filter((_, i) => i % 4 === 3));
        expect([...bytes].sort((a, b) => a - b)).toEqual([0, 128, 255]);
        expect(at(13, 12)).toEqual([0, 255, 0, 255]); // a cathode on food
        expect(at(11, 12)).toEqual([0, 255, 0, 128]); // the anode painted over it
        expect(at(38, 27)[3]).toBe(255); // a cathode painted over the anode, on light
        expect(at(38, 27)[2]).toBeGreaterThan(0);
        expect(at(20, 20)).toEqual([0, 255, 0, 128]); // food painted over an anode
        expect(at(24, 20)).toEqual([255, 0, 0, 128]); // an anode painted over a wall cell
        expect(at(27, 20)).toEqual([0, 0, 0, 128]);
        if (boundary !== 'dish') expect(at(1, 32)).toEqual([255, 0, 0, 0]); // the wall cleared the cathode
        if (boundary !== 'dish') expect(at(32, 38)).toEqual([0, 0, 0, 0]); // the erase cleared the anode
      }
    }, 120_000);

    // The poles have their outlines in a buffer of their own: the bytes that the renderer reads for walls, food and
    // light stay as they are without the poles, whether the poles come in one call with the other strokes or in calls
    // of their own.
    it('leaves the outlines of walls, food and light as they are without the poles', async () => {
      const [w, h] = [48, 40];
      const without = await make({ layout: 'empty', boundary: 'box' }, w, h, 1);
      without.paint(SCENE.filter((s) => s.kind !== 'cathode' && s.kind !== 'anode'));
      const want = Array.from(await without.readShape());
      expect(without.hasElectrodes).toBe(false);
      const all = await make({ layout: 'empty', boundary: 'box' }, w, h, 1);
      all.paint(SCENE);
      expect(Array.from(await all.readShape())).toEqual(want);
      const one = await make({ layout: 'empty', boundary: 'box' }, w, h, 1);
      for (const s of SCENE) one.paint([s]);
      expect(Array.from(await one.readShape())).toEqual(want);
      // A clear takes the poles away, and bytes written bring them back.
      const env = await all.readEnv();
      all.clearEnvironment();
      expect([all.hasElectrodes, all.hasEnvironment]).toEqual([false, false]);
      expect((await all.readEnv()).some((v) => v > 0)).toBe(false);
      all.writeEnv(Uint8Array.from(env, (v, i) => (i % 4 === 3 ? v : 0)));
      expect([all.hasElectrodes, all.hasEnvironment]).toEqual([true, true]);
    }, 120_000);

    // No agents: 6 steps of the map against the float64 reference. Lane 0 of the scent takes the food and the
    // cathodes, lane 1 the repellent of drawn light and the anodes, each pole with 255 · Electrode strength. A pole on
    // a wall cell releases nothing: a wall of the Jones model takes no source.
    it.each(
      ([3, 15] as const).flatMap((window) =>
        BOUNDARIES.flatMap((boundary) => STEP_ORDERS.map((stepOrder) => [window, boundary, stepOrder] as const)),
      ),
    )(
      'releases ±255 · Electrode strength into Jones’ one map as the CPU reference does (window %i, %s, %s)',
      async (window, boundary, stepOrder) => {
        const [w, h] = [48, 40];
        const strength = window === 15 ? 1 : 0.4;
        const settings = jones({
          layout: 'empty',
          boundary,
          stepOrder,
          meanWindow: window,
          foodStrength: 0.05,
          lightStrength: 0.2,
          electrodeStrength: strength,
        });
        const steps = 6;
        const sim = await make(settings, w, h, 1);
        sim.paint(SCENE);
        sim.run(steps);
        const [scent, env] = [await sim.readScent(), await sim.readEnv()];
        const g = meanGrid(env, w, h, boundary, true);
        const run = (source: (c: number) => number, grid = g) => {
          let v: Float64Array = new Float64Array(w * h);
          for (let k = 0; k < steps; k++) v = meanStep(v, grid, window, 0.9, source, stepOrder);
          return v;
        };
        const food = (c: number) => ((env[c * 4 + 1] ?? 0) / 255) * 255 * 0.05;
        const light = (c: number) => ((env[c * 4 + 2] ?? 0) / 255) * 255 * 0.2;
        const pole = (kind: 'cathode' | 'anode') => (c: number) => poleAt(env, c, kind) * 255 * strength;
        const [attract, repel] = [laneOf(scent, 2, 0), laneOf(scent, 2, 1)];
        expect(
          relError(
            attract,
            run((c) => food(c) + pole('cathode')(c)),
          ),
          'cathode',
        ).toBeLessThan(1e-5);
        expect(
          relError(
            repel,
            run((c) => light(c) + pole('anode')(c)),
          ),
          'anode',
        ).toBeLessThan(1e-5);
        // Without the poles, with the poles in the other lane, and with the strength of the food, the map is far off.
        expect(relError(attract, run(food))).toBeGreaterThan(1e-2);
        expect(relError(repel, run(light))).toBeGreaterThan(1e-2);
        expect(
          relError(
            attract,
            run((c) => food(c) + pole('anode')(c)),
          ),
        ).toBeGreaterThan(1e-2);
        expect(
          relError(
            repel,
            run((c) => light(c) + pole('cathode')(c)),
          ),
        ).toBeGreaterThan(1e-2);
        expect(
          relError(
            attract,
            run((c) => food(c) + poleAt(env, c, 'cathode') * 255 * 0.05),
          ),
        ).toBeGreaterThan(1e-2);
        // The anode across the wall holds wall cells, and they release nothing.
        const walled = Array.from(g.kinds).filter((k, c) => k === CellKind.wall && poleAt(env, c, 'anode') === 1);
        expect(walled.length).toBeGreaterThan(2);
        const open = { ...g, kinds: g.kinds.map((k) => (k === CellKind.wall ? CellKind.open : k)) };
        expect(
          relError(
            repel,
            run((c) => light(c) + pole('anode')(c), open),
          ),
        ).toBeGreaterThan(1e-3);
        // The trail stays 0: an electrode deposits none.
        expect(Math.max(...Array.from(await sim.readTrail()))).toBe(0);
      },
      120_000,
    );

    // Tsuda's field (p. 10): every cell (1 − d) times the mean of 15 × 15 cells, −255 at a source and +255 at a sink in
    // every step, from a field of zeros. One float64 map with both signs against food scent − repellent.
    it.each(STEP_ORDERS)(
      'builds the field of Tsuda et al. 2011 between a source and a sink (%s)',
      async (stepOrder) => {
        const [w, h] = [64, 48];
        const d = 0.01;
        const settings = jones({
          layout: 'empty',
          boundary: 'box',
          stepOrder,
          meanWindow: 15,
          strains: [{ ...defaultStrain(0), decay: d }],
          scentDecay: d,
        });
        const sim = await make(settings, w, h, 1);
        sim.paint([
          { kind: 'cathode', from: [12, 24], to: [12, 24], radius: 1.5 },
          { kind: 'anode', from: [50, 24], to: [50, 24], radius: 1.5 },
        ]);
        sim.run(40);
        const [scent, env] = [await sim.readScent(), await sim.readEnv()];
        const g = meanGrid(env, w, h, 'box', true);
        const source = (c: number) => 255 * (poleAt(env, c, 'cathode') - poleAt(env, c, 'anode'));
        let map: Float64Array = new Float64Array(w * h);
        for (let k = 0; k < 40; k++) map = meanStep(map, g, 15, 1 - d, source, stepOrder);
        const field = Float32Array.from({ length: w * h }, (_, c) => (scent[c * 2] ?? 0) - (scent[c * 2 + 1] ?? 0));
        expect(relError(field, map)).toBeLessThan(1e-5);
        // Above 0 at the sink, below 0 at the source, and falling from the one to the other along the row between.
        const at = (x: number) => field[24 * w + x] ?? 0;
        expect(at(12)).toBeGreaterThan(10);
        expect(at(50)).toBeLessThan(-10);
        for (let x = 15; x <= 47; x++) expect(at(x), `x ${x}`).toBeLessThan(at(x - 1));
      },
      120_000,
    );

    // The extended model (this app's reading): the same two lanes, with the source factor g of the food and the light
    // and the scent decay, and walls as sinks. The strain weighs them with Food attraction and Light avoidance.
    it.each(STEP_ORDERS)(
      'releases the poles with the source factor of the extended model (%s)',
      async (stepOrder) => {
        const [w, h] = [48, 40];
        const scentDecay = 0.04;
        const settings: Settings = {
          ...defaultSettings(),
          layout: 'empty',
          boundary: 'box',
          stepOrder,
          scentDecay,
          foodStrength: 0.05,
          lightStrength: 0.2,
          electrodeStrength: 0.6,
          // Past constrain(): the extended model runs the 3 × 3 mean whatever the window says.
          meanWindow: 15,
        };
        const steps = 6;
        const sim = await make(settings, w, h, 1);
        sim.paint(SCENE);
        sim.run(steps);
        const [scent, env] = [await sim.readScent(), await sim.readEnv()];
        const g = meanGrid(env, w, h, 'box', false);
        const scale = emissionScale(scentDecay, stepOrder);
        const run = (source: (c: number) => number, factor = scale) => {
          let v: Float64Array = new Float64Array(w * h);
          for (let k = 0; k < steps; k++) v = meanStep(v, g, 3, 1 - scentDecay, (c) => factor * source(c), stepOrder);
          return v;
        };
        const cathode = (c: number) =>
          ((env[c * 4 + 1] ?? 0) / 255) * 255 * 0.05 + poleAt(env, c, 'cathode') * 255 * 0.6;
        const anode = (c: number) => ((env[c * 4 + 2] ?? 0) / 255) * 255 * 0.2 + poleAt(env, c, 'anode') * 255 * 0.6;
        expect(Math.abs(scale - 1)).toBeGreaterThan(0.5);
        expect(relError(laneOf(scent, 2, 0), run(cathode))).toBeLessThan(1e-5);
        expect(relError(laneOf(scent, 2, 1), run(anode))).toBeLessThan(1e-5);
        // The factor 1 of the Jones model is far off.
        expect(relError(laneOf(scent, 2, 0), run(cathode, 1))).toBeGreaterThan(1e-2);
        expect(relError(laneOf(scent, 2, 1), run(anode, 1))).toBeGreaterThan(1e-2);
      },
      120_000,
    );

    // Covered food (ADR 0022) reduces what a food cell releases while an agent covers it. A cathode is no food: it
    // releases all of its source under agents too, also where it lies on food.
    it.each(STEP_ORDERS)(
      'releases a covered cathode in full, and reduces only the food under it (%s)',
      async (stepOrder) => {
        const [w, h] = [64, 48];
        const settings = jones({
          seed: 5,
          density: 0.3,
          stepOrder,
          foodStrength: 0.05,
          electrodeStrength: 0.5,
          coveredFood: true,
          coveredFoodFactor: 0.001,
        });
        const sim = await make(settings, w, h, Math.round(0.3 * w * h));
        sim.paint([
          { kind: 'food', from: [6, 6], to: [58, 40], radius: 3 },
          { kind: 'cathode', from: [6, 40], to: [58, 6], radius: 3 }, // crosses the food
        ]);
        sim.reset();
        sim.run(20);
        const before = await sim.readScent();
        sim.run(1);
        const [after, env, agents] = [await sim.readScent(), await sim.readEnv(), await sim.readAgents()];
        const g = meanGrid(env, w, h, 'wrap', true);
        const alive = new Uint8Array(w * h);
        for (const a of agents) if ((a.bits & 4) !== 0) alive[Math.floor(a.y) * w + Math.floor(a.x)] = 1;
        const coveredAt = (c: number) => {
          const [x, y] = [c % w, Math.floor(c / w)];
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) if (alive[((y + dy + h) % h) * w + ((x + dx + w) % w)] === 1) return true;
          return false;
        };
        const source = (foodFactor: number, poleFactor: number) => (c: number) =>
          ((env[c * 4 + 1] ?? 0) / 255) * 255 * 0.05 * (coveredAt(c) ? foodFactor : 1) +
          poleAt(env, c, 'cathode') * 255 * 0.5 * (coveredAt(c) ? poleFactor : 1);
        const start = Float64Array.from(laneOf(before, 2, 0));
        const lane = laneOf(after, 2, 0);
        const step = (s: (c: number) => number) => meanStep(start, g, 3, 0.9, s, stepOrder);
        expect(relError(lane, step(source(0.001, 1)))).toBeLessThan(1e-4);
        // Agents cover cells of the cathode, also on food: a cathode reduced as food, and food released in full, are
        // off.
        const cells = Array.from({ length: w * h }, (_, c) => c);
        const covered = cells.filter((c) => poleAt(env, c, 'cathode') === 1 && coveredAt(c));
        expect(covered.length).toBeGreaterThan(50);
        expect(covered.some((c) => (env[c * 4 + 1] ?? 0) > 0)).toBe(true);
        expect(relError(lane, step(source(0.001, 0.001)))).toBeGreaterThan(1e-2);
        expect(relError(lane, step(source(1, 1)))).toBeGreaterThan(1e-4);
      },
      120_000,
    );

    // The agents: in the Jones model a strain that follows its trail moves to the cathodes and away from the anodes,
    // and a strain that flees its trail moves the other way (one map, ADR 0044). In the extended model the strain
    // follows a cathode with Food attraction and flees an anode with Light avoidance; with both weights 0 the poles
    // change nothing.
    it('moves the agents toward the cathode and away from the anode, by the weights of the strain', async () => {
      const [w, h] = [96, 48];
      const meanX = async (patch: Partial<Settings>, poles: boolean) => {
        const settings = { ...jones({ seed: 4, density: 0.05, boundary: 'box', meanWindow: 15 }), ...patch };
        const sim = await make(settings, w, h, Math.round(0.05 * w * h));
        if (poles)
          sim.paint([
            { kind: 'cathode', from: [12, 6], to: [12, 42], radius: 1.5 },
            { kind: 'anode', from: [84, 6], to: [84, 42], radius: 1.5 },
          ]);
        sim.reset();
        sim.run(300);
        const state = await sim.readAgents();
        const alive = state.filter((a) => (a.bits & 4) !== 0);
        return { x: alive.reduce((sum, a) => sum + a.x, 0) / alive.length, state };
      };
      const flee = { ...defaultStrain(0), food: -1, light: -1, attraction: [-1, 0, 0, 0] };
      // The Jones model: the mean x starts near the middle (48) and goes to the cathodes at x = 12.
      expect((await meanX({}, false)).x).toBeGreaterThan(40);
      expect((await meanX({}, true)).x).toBeLessThan(30);
      // A strain that flees its trail goes to the anodes at x = 84.
      expect((await meanX({ strains: [flee] }, true)).x).toBeGreaterThan(60);
      // The extended model, 3 × 3 mean: the weights of the strain decide.
      const extended = (food: number, light: number): Partial<Settings> => ({
        model: 'extended',
        meanWindow: 3,
        scentDecay: 0.01,
        strains: [{ ...defaultStrain(0), food, light }],
      });
      const none = await meanX(extended(0, 0), false);
      expect((await meanX(extended(0, 0), true)).state).toEqual(none.state);
      expect((await meanX(extended(1, 1), true)).x).toBeLessThan(none.x - 5);
      expect((await meanX(extended(-1, -1), true)).x).toBeGreaterThan(none.x + 5);
      // Electrode strength 0: the poles release nothing, and the run is the run without them.
      const off = await meanX({ ...extended(1, 1), electrodeStrength: 0 }, true);
      expect(off.state).toEqual((await meanX(extended(1, 1), false)).state);
    }, 240_000);

    // The start layout Vertical line (init.wgsl LINE): the agents start in a strip through the middle of the grid,
    // 0.75 of its height, as wide as all agents need at 0.75 agents per cell, each in a cell of its own.
    it.each(BOUNDARIES)(
      'starts the agents in a vertical line through the middle (%s)',
      async (boundary) => {
        const [w, h] = [250, 240];
        const n = 1500;
        const sim = await make(jones({ seed: 2, layout: 'line', boundary, density: n / (w * h) }), w, h, n);
        const alive = (await sim.readAgents()).filter((a) => (a.bits & 4) !== 0);
        expect(alive).toHaveLength(n);
        // 180 rows, and ⌈1500 / (0.75 · 180)⌉ = 12 columns around the middle.
        for (const a of alive) {
          expect(a.x >= 119 && a.x < 131, `x ${a.x}`).toBe(true);
          expect(a.y >= 30 && a.y < 210, `y ${a.y}`).toBe(true);
        }
        expect(new Set(alive.map((a) => Math.floor(a.y) * w + Math.floor(a.x))).size).toBe(n);
        const xs = new Set(alive.map((a) => Math.floor(a.x)));
        const ys = new Set(alive.map((a) => Math.floor(a.y)));
        expect([xs.size, ys.size]).toEqual([12, 180]);
        // Without the rule the agents share cells, in the same strip; a strip never gets wider than the grid.
        const loose = await make(
          { layout: 'line', boundary, density: 2, collisions: false, strains: [defaultStrain(0)] },
          32,
          24,
          1536,
        );
        const many = (await loose.readAgents()).filter((a) => (a.bits & 4) !== 0);
        expect(many).toHaveLength(1536);
        for (const a of many) expect(a.x >= 0 && a.x < 32 && a.y >= 3 && a.y < 21, `${a.x}, ${a.y}`).toBe(true);
      },
      120_000,
    );

    // The view: a pole is a stud over everything else, the cathode blue and the anode red, in every style. Its top is
    // flat from 1.5 cells inside its outline on (POLE_RIM in render.wgsl): there the light of the picture falls on it
    // from above, as on the flat top of a wall. A pixel on the middle of a cell deep inside a pole has that colour, and
    // one far from every pole the ground.
    it.each(['glow', 'gel', 'paper'] as const)(
      'draws the cathode blue and the anode red (%s)',
      async (style) => {
        const [w, h] = [64, 48];
        const settings: Settings = {
          ...defaultSettings(),
          style,
          layout: 'empty',
          strains: [defaultStrain(0)],
          bloom: 0,
        };
        backend.forget();
        const sim = await make(settings, w, h, 1);
        const view = { center: [32.4375, 24.4375] as [number, number], scale: 1 / 8 };
        const [cw, ch] = [512, 192];
        const bare = await backend.capture(sim, settings, view, cw, ch);
        sim.paint([
          { kind: 'cathode', from: [16, 24], to: [16, 24], radius: 5 },
          { kind: 'anode', from: [48, 24], to: [48, 24], radius: 5 },
        ]);
        const img = await backend.capture(sim, settings, view, cw, ch);
        // 8 pixels per cell; the pixel 8c, 8r − 96 has its centre on the centre of cell c, r.
        const pixel = (of: ImageData, c: number, r: number) => {
          const i = ((8 * r - 96) * cw + 8 * c) * 4;
          return [of.data[i] ?? 0, of.data[i + 1] ?? 0, of.data[i + 2] ?? 0];
        };
        const near = (got: number[], want: number[]) => got.every((v, i) => Math.abs(v - (want[i] ?? 0)) <= 2);
        // The flat top of a stud (studAt() in render.wgsl): the light from above, and what is left of the highlight.
        const sun = Math.hypot(-0.45, -0.6, 0.65);
        const half = Math.hypot(-0.45 / sun, -0.6 / sun, 0.65 / sun + 1);
        const top = (pole: number[]) =>
          pole.map((v) => toByte(v * (0.5 + 0.7 * (0.65 / sun)) + 0.6 * ((0.65 / sun + 1) / half) ** 60));
        // The pole covers the ground: the cells 12 to 19 and 44 to 51 of the row lie 1.5 cells or more inside.
        for (const c of [13, 16, 18]) {
          expect(near(pixel(img, c, 24), top([0.05, 0.32, 1])), `cathode ${String(pixel(img, c, 24))}`).toBe(true);
          expect(near(pixel(img, c + 32, 24), top([1, 0.08, 0.04])), `anode ${String(pixel(img, c + 32, 24))}`).toBe(
            true,
          );
        }
        expect(near(pixel(img, 32, 24), pixel(bare, 32, 24))).toBe(true);
        // Blue has the most blue and red the most red.
        const [cathode, anode] = [pixel(img, 16, 24), pixel(img, 48, 24)];
        expect((cathode[2] ?? 0) - (cathode[0] ?? 0)).toBeGreaterThan(100);
        expect((anode[0] ?? 0) - (anode[2] ?? 0)).toBeGreaterThan(100);
        // The slope of the stud: its side toward the light (top left) is brighter than its top, and its side away
        // from the light is darker. On the diagonal of the light, 0.9 cells inside the outline; the middle of the
        // cathode, the grid position 16, 24, lies in the pixel 124, 92.
        const lumaAt = (cells: number) =>
          luma(img, 124 + Math.round(8 * 0.6 * cells), 92 + Math.round(8 * 0.8 * cells));
        const [lit, flat, shaded] = [lumaAt(-4.1), lumaAt(0), lumaAt(4.1)];
        expect(lit - flat, `the lit side ${String(lit)} against the top ${String(flat)}`).toBeGreaterThan(8);
        expect(flat - shaded, `the top ${String(flat)} against the shaded side ${String(shaded)}`).toBeGreaterThan(10);
        // Far from the poles the picture is the picture without them, but for the dither of each frame.
        let far = 0;
        for (let y = 0; y < ch; y++)
          for (let x = 0; x < 64; x++)
            for (let k = 0; k < 3; k++) {
              const i = (y * cw + x) * 4 + k;
              far = Math.max(far, Math.abs((img.data[i] ?? 0) - (bare.data[i] ?? 0)));
            }
        expect(far).toBeLessThanOrEqual(2);
      },
      120_000,
    );

    // The outline of a pole comes from the distance to its strokes (paint.wgsl POLES), as the outlines of food and
    // walls: a dab is a disc, at any zoom. Before, the outline followed the cells of `env`: a block of 2 × 2 or 3 × 3
    // cells for the dabs of the scene Electrotaxis, and flat sides several cells long on a wide dab. Walking in from
    // outside along 72 directions, the first pixel that the pole covers lies on a circle. Measured on Metal on
    // 2026-11-17, as the distance from the brush circle in cells, inside it below 0: −0.17 to +0.01 for the dabs of the
    // scene (1.5 cells) at three places against the grid, −0.07 to −0.04 at 2.5 cells, −0.05 to −0.02 at 4 and −0.07
    // to +0.01 at 10. The spline of the view draws a small dab a little smaller than its brush, as it draws food and
    // walls. The rule of before, the bilinear mix of the cells of a pole, gives −0.50 to +0.33 for the same dabs of 1.5
    // cells, −0.50 to +0.03 at 2.5, −0.40 to +0.43 at 4 and −0.44 to +0.44 at 10 (computed on the CPU). The limits
    // leave a pixel for another GPU. In the glow style: its ground is dark, so the shadow of the pole changes no pixel
    // as much as the pole does.
    it.each(['cathode', 'anode'] as const)(
      'draws a dab of the %s as a disc on the circle of its brush',
      async (kind) => {
        const settings: Settings = {
          ...defaultSettings(),
          style: 'glow',
          layout: 'empty',
          strains: [defaultStrain(0)],
          bloom: 0,
        };
        const size = 512;
        const rows: string[] = [];
        // The centre on a corner of four cells (the scene), on the centre of a cell, and between; pixels per cell.
        for (const [cx, cy, r, px, off] of [
          [32, 24, 1.5, 32, 0.22],
          [32.5, 24.5, 1.5, 32, 0.22],
          [32.3, 24.2, 1.5, 32, 0.22],
          [32, 24, 2.5, 32, 0.12],
          [32.4, 24.2, 4, 32, 0.12],
          [32.4, 24.2, 10, 20, 0.12],
        ] as const) {
          backend.forget();
          const sim = await make(settings, 64, 48, 1);
          const view = { center: [cx, cy] as [number, number], scale: 1 / px };
          const bare = await backend.capture(sim, settings, view, size, size);
          sim.paint([{ kind, from: [cx, cy], to: [cx, cy], radius: r }]);
          const img = await backend.capture(sim, settings, view, size, size);
          const changed = (x: number, y: number) => {
            const i = (y * size + x) * 4;
            return [0, 1, 2].some((k) => Math.abs((img.data[i + k] ?? 0) - (bare.data[i + k] ?? 0)) > 24);
          };
          const found: number[] = [];
          for (let k = 0; k < 72; k++) {
            const [dx, dy] = [Math.cos((k / 72) * 2 * Math.PI), Math.sin((k / 72) * 2 * Math.PI)];
            let at = NaN;
            for (let t = size / 2 - 2; t > 0 && Number.isNaN(at); t -= 0.25) {
              const [x, y] = [Math.round(size / 2 + dx * t - 0.5), Math.round(size / 2 + dy * t - 0.5)];
              if (changed(x, y)) at = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / px;
            }
            found.push(at - r);
          }
          const [least, most] = [Math.min(...found), Math.max(...found)];
          if (!(least >= -off && most <= 0.06))
            rows.push(`r ${String(r)} at ${String(cx)}, ${String(cy)}: ${least.toFixed(3)} to ${most.toFixed(3)}`);
        }
        expect(rows).toEqual([]);
      },
      240_000,
    );
  });

  describe('agent rule (Jones 2010, Fig. 3)', () => {
    const RA = 30;
    // Agent at the centre of a 64² grid, heading +x. SO 9, SA 45°: sensor cells F (41,32), FL (38,26), FR (38,38).
    async function turn(f: number, fl: number, fr: number) {
      const [w, h] = [64, 64];
      const strains = [{ ...defaultStrain(0), sensorAngle: 45, rotationAngle: RA, sensorOffset: 9 }];
      const sim = await make({ layout: 'empty', strains }, w, h, 1);
      pastFirstStep(sim);
      const trail = new Float32Array(w * h * 4);
      for (const [x, y, v] of [
        [41, 32, f],
        [38, 26, fl],
        [38, 38, fr],
      ] as const)
        trail[(y * w + x) * 4] = v;
      sim.writeTrail(trail);
      sim.writeAgent(0, { x: 32.5, y: 32.5, heading: 0, bits: 4 });
      sim.run(1);
      const [a] = await sim.readAgents();
      if (!a) throw new Error('no agent');
      return { ...a, deg: Math.round((a.heading * 180) / Math.PI) % 360 };
    }

    it('keeps the heading when the front sensor is strongest', async () => {
      expect((await turn(10, 1, 1)).deg).toBe(0);
    });
    it('turns right by RA toward a stronger right sensor', async () => {
      expect((await turn(1, 1, 10)).deg).toBe(RA);
    });
    it('turns left by RA toward a stronger left sensor', async () => {
      expect((await turn(1, 10, 1)).deg).toBe(360 - RA);
    });
    it('turns randomly left or right when the front is weakest', async () => {
      expect([RA, 360 - RA]).toContain((await turn(1, 10, 10)).deg);
    });
    it('keeps the heading when all sensors are equal', async () => {
      expect((await turn(0, 0, 0)).deg).toBe(0);
    });
    it('moves one step along the new heading', async () => {
      const a = await turn(1, 1, 10);
      expect(a.x).toBeCloseTo(32.5 + Math.cos((RA * Math.PI) / 180), 3);
      expect(a.y).toBeCloseTo(32.5 + Math.sin((RA * Math.PI) / 180), 3);
    });

    // The wall holds the cells (33, 31), (32, 32) to (34, 32) and (33, 33). Before ADR 0038 the agent stood in the wall
    // cell (32, 32); now an agent there is placed off the wall, so it stands in the open cell west of it.
    it('is blocked by a wall: no move, no deposit, new random heading', async () => {
      const sim = await make({ layout: 'empty' }, 64, 64, 1);
      sim.paint([{ kind: 'wall', from: [33.5, 32.5], to: [33.5, 32.5], radius: 1.2 }]);
      sim.writeAgent(0, { x: 31.5, y: 32.5, heading: 0, bits: 4 });
      sim.run(1);
      const [a] = await sim.readAgents();
      expect(a?.x).toBe(31.5);
      expect(a?.y).toBe(32.5);
      expect(a?.heading).not.toBe(0);
      expect(total(await sim.readCounts())).toBe(0);
    });

    // A step longer than a wall is thick must not jump it: a move checks every cell it crosses (clearPath in
    // agents.wgsl and agents.frag). A one-cell wall in column `wall`, 96 agents in the three columns before it,
    // heading up to 60° off +x; column 1 makes the moves cross the wrap seam.
    it.each([
      [24, false],
      [24, true],
      [1, false],
      [1, true],
    ])('never lets a step of 3 cells cross a one-cell wall (column %i, collisions %s)', async (wall, collisions) => {
      const [w, h, n] = [48, 32, 96];
      const strains = [{ ...defaultStrain(0), sensorAngle: 0, sensorOffset: 1, stepSize: 3 }];
      const beyond = async (painted: boolean) => {
        const sim = await make({ layout: 'empty', strains }, w, h, n);
        if (painted) sim.paint([{ kind: 'wall', from: [wall + 0.5, 0], to: [wall + 0.5, h], radius: 0.5 }]);
        for (let i = 0; i < n; i++) {
          const x = (wall - 3 + (i % 3) + 0.25 + (0.5 * ((i * 7) % 11)) / 11 + w) % w;
          const heading = ((((i * 37) % 121) - 60) * Math.PI) / 180;
          sim.writeAgent(i, { x, y: Math.floor(i / 3) + 0.5, heading, bits: 4 });
        }
        // The occupancy is built from the agents written above when the rule is switched on.
        if (collisions) sim.update({ ...defaultSettings(), layout: 'empty', strains, collisions: true });
        sim.run(1);
        const agents = await sim.readAgents();
        expect(agents.every((a) => a.bits & 4)).toBe(true);
        // Columns from the wall on, in the direction of the moves.
        return agents.filter((a) => (Math.floor(a.x) - wall + w) % w < w / 2).length;
      };
      expect(await beyond(false)).toBeGreaterThan(20); // without the wall, many moves end at or past its column
      expect(await beyond(true)).toBe(0);
    });

    it('cannot slip through two wall cells that touch at a corner, nor touch a wall at a corner', async () => {
      // A move from (11.5, 2.5) to (12.5, 1.5) passes exactly through the grid corner (12, 2).
      const strains = [{ ...defaultStrain(0), sensorAngle: 0, sensorOffset: 1, stepSize: Math.SQRT2 }];
      const move = async (walls: [number, number][]) => {
        const sim = await make({ layout: 'empty', strains }, 32, 32, 1);
        const env = new Uint8Array(32 * 32 * 4);
        for (const [x, y] of walls) env[(y * 32 + x) * 4] = 255;
        sim.writeEnv(env);
        sim.writeAgent(0, { x: 11.5, y: 2.5, heading: -Math.PI / 4, bits: 4 });
        sim.run(1);
        const [a] = await sim.readAgents();
        return [Math.floor(a?.x ?? -1), Math.floor(a?.y ?? -1)];
      };
      expect(await move([])).toEqual([12, 1]);
      expect(await move([[13, 13]])).toEqual([12, 1]); // a wall elsewhere turns the walk on
      expect(
        await move([
          [11, 1],
          [12, 2],
        ]),
      ).toEqual([11, 2]); // the destination is free, the way is not
      expect(await move([[12, 2]])).toEqual([11, 2]); // the segment touches this wall cell at its corner
      expect(await move([[11, 1]])).toEqual([11, 2]); // and this one: float32 walks into the other one first
    });

    // Both cells beside the corner count, in every diagonal direction: float32 rounding decides which of them a
    // plain walk enters, so each one alone must block (agents.wgsl and agents.frag clearPath, CORNER).
    it('counts both cells beside a corner the move passes, in every diagonal direction', async () => {
      const strains = [{ ...defaultStrain(0), sensorAngle: 0, sensorOffset: 1, stepSize: Math.SQRT2 }];
      const results: string[] = [];
      for (const [sx, sy] of [
        [1, -1],
        [1, 1],
        [-1, 1],
        [-1, -1],
      ] as const) {
        for (const side of [
          [11 + sx, 2],
          [11, 2 + sy],
        ] as const) {
          const sim = await make({ layout: 'empty', strains }, 32, 32, 1);
          const env = new Uint8Array(32 * 32 * 4);
          env[(side[1] * 32 + side[0]) * 4] = 255;
          sim.writeEnv(env);
          sim.writeAgent(0, { x: 11.5, y: 2.5, heading: Math.atan2(sy, sx), bits: 4 });
          sim.run(1);
          const [a] = await sim.readAgents();
          results.push(`${sx},${sy} wall ${side.join(',')}: ${Math.floor(a?.x ?? -1)},${Math.floor(a?.y ?? -1)}`);
        }
      }
      expect(results).toEqual([
        '1,-1 wall 12,2: 11,2',
        '1,-1 wall 11,1: 11,2',
        '1,1 wall 12,2: 11,2',
        '1,1 wall 11,3: 11,2',
        '-1,1 wall 10,2: 11,2',
        '-1,1 wall 11,3: 11,2',
        '-1,-1 wall 10,2: 11,2',
        '-1,-1 wall 11,1: 11,2',
      ]);
    });

    // The longest step the panel allows: a move of 8 cells enters up to 13 cells, so the wall can be the fourth
    // or a later one on the way (the walk in clearPath enters up to WALK = 92 cells).
    it('never lets a step of 8 cells cross a one-cell wall, also where the wall is far along the move', async () => {
      const [w, h, n, wall] = [64, 40, 128, 32];
      const strains = [{ ...defaultStrain(0), sensorAngle: 0, sensorOffset: 1, stepSize: 8 }];
      const beyond = async (painted: boolean) => {
        const sim = await make({ layout: 'empty', strains }, w, h, n);
        if (painted) sim.paint([{ kind: 'wall', from: [wall + 0.5, 0], to: [wall + 0.5, h], radius: 0.5 }]);
        for (let i = 0; i < n; i++) {
          // 4 to 7 cells before the wall, off the cell centres, heading up to 60° off +x.
          const x = wall - 7 + (i % 4) + 0.1 + (0.8 * ((i * 7) % 11)) / 11;
          const heading = ((((i * 37) % 121) - 60) * Math.PI) / 180;
          sim.writeAgent(i, { x, y: 4.3 + 0.25 * Math.floor(i / 4), heading, bits: 4 });
        }
        sim.run(1);
        const agents = await sim.readAgents();
        expect(agents.every((a) => a.bits & 4)).toBe(true);
        return agents.filter((a) => a.x >= wall).length;
      };
      expect(await beyond(false)).toBeGreaterThan(40);
      expect(await beyond(true)).toBe(0);
    });

    // In a dish only a wall byte inside the dish is a wall (wallIn in agents.wgsl and agents.frag, as cellAt() for
    // the cell of a move). On a 64 × 64 dish a move of 4.21 cells from (22.5, 3.5) at −18° ends in cell (26, 2) and
    // enters cell (24, 2) on its way, whose centre lies 30.44 cells from the centre of the dish, outside its radius
    // of 30.24 (ADR 0027). A wall byte there does not block the move; one in cell (25, 2), also on the way, does.
    it.each([false, true])('lets a move pass a wall byte outside the dish (collisions %s)', async (collisions) => {
      const strains = [{ ...defaultStrain(0), sensorAngle: 0, sensorOffset: 1, stepSize: 4.21 }];
      const settings = { ...defaultSettings(), layout: 'empty' as const, boundary: 'dish' as const, strains };
      const move = async ([x, y]: [number, number]) => {
        const sim = await make(settings, 64, 64, 1);
        const env = new Uint8Array(64 * 64 * 4);
        env[(y * 64 + x) * 4] = 255;
        sim.writeEnv(env);
        sim.writeAgent(0, { x: 22.5, y: 3.5, heading: (-18 * Math.PI) / 180, bits: 4 });
        // The occupancy is built from the agent written above when the rule is switched on.
        if (collisions) sim.update({ ...settings, collisions: true });
        sim.run(1);
        const [a] = await sim.readAgents();
        return [Math.floor(a?.x ?? -1), Math.floor(a?.y ?? -1)];
      };
      expect(await move([24, 2])).toEqual([26, 2]);
      expect(await move([25, 2])).toEqual([22, 3]);
    });
  });

  // A sensor reads BLOCKED where a wall lies between the agent and the sensor (sense in agents.wgsl and agents.frag,
  // ADR 0020): the segment's cells go through the walk of the moves (clearPath). One agent with SA 45°, RA 30° and
  // trail 10 only in the cell of its front-right sensor turns right by RA toward it. With a wall on the way the sensor
  // reads BLOCKED, the lowest value, and the agent turns left, away from it. A sensor that read the trail behind the
  // wall would turn it right, one that read 0 would keep its heading. The cells on each sensor's way were listed with
  // a float32 copy of the walk, so every wall below lies on the front-right sensor's way only, or on no sensor's way.
  describe('walls block sensors (ADR 0020)', () => {
    const RA = 30;
    interface Probe {
      size: [number, number];
      at: [number, number];
      /** Degrees. */
      heading: number;
      sensorOffset: number;
      /** The cell of the front-right sensor, which gets the trail. */
      trail: [number, number];
      /** In this order: strokes painted, wall cells written with writeEnv, strokes painted. */
      before?: Stroke[];
      walls?: [number, number][];
      strokes?: Stroke[];
      /** The periodic grid if not given. */
      boundary?: Boundary;
      collisions: boolean;
    }

    /** The turn of the agent in one step, in whole degrees: RA to the right, 360 − RA to the left, 0 none. */
    async function turn(o: Probe) {
      const [w, h] = o.size;
      const strains = [{ ...defaultStrain(0), sensorAngle: 45, rotationAngle: RA, sensorOffset: o.sensorOffset }];
      const settings = { ...defaultSettings(), layout: 'empty' as const, boundary: o.boundary ?? 'wrap', strains };
      const sim = await make(settings, w, h, 1);
      pastFirstStep(sim);
      if (o.before) sim.paint(o.before);
      if (o.walls) {
        const env = new Uint8Array(w * h * 4);
        for (const [x, y] of o.walls) env[(y * w + x) * 4] = 255;
        sim.writeEnv(env);
      }
      if (o.strokes) sim.paint(o.strokes);
      const trail = new Float32Array(w * h * 4);
      trail[(o.trail[1] * w + o.trail[0]) * 4] = 10;
      sim.writeTrail(trail);
      const heading = (o.heading * Math.PI) / 180;
      sim.writeAgent(0, { x: o.at[0], y: o.at[1], heading, bits: 4 });
      // The occupancy is built from the agent written above when the rule is switched on.
      if (o.collisions) sim.update({ ...settings, collisions: true });
      sim.run(1);
      const [a] = await sim.readAgents();
      if (!a) throw new Error('no agent');
      // A blocked move would give a random heading: every move here must succeed.
      expect(total(await sim.readCounts()), 'the agent moved').toBe(1);
      return (Math.round((a.heading * 180) / Math.PI - o.heading) + 720) % 360;
    }

    for (const collisions of [false, true]) {
      // From (32.3, 32.6) the front-right sensor's way to cell (38, 38) enters cells (35, 35) and (35, 36).
      it(`do not let a sensor read the trail behind a wall one cell thick (collisions ${collisions})`, async () => {
        const probe: Probe = {
          size: [64, 64],
          at: [32.3, 32.6],
          heading: 0,
          sensorOffset: 9,
          trail: [38, 38],
          collisions,
        };
        const wall: Stroke = { kind: 'wall', from: [35.5, 33.5], to: [35.5, 36.5], radius: 0.5 };
        expect(await turn(probe)).toBe(RA);
        expect(await turn({ ...probe, strokes: [wall] })).toBe(360 - RA);
        // Beside the way, and past the sensor's cell: no wall on the way.
        expect(await turn({ ...probe, walls: [[34, 36]] })).toBe(RA);
        expect(await turn({ ...probe, walls: [[39, 39]] })).toBe(RA);
        // Erased again: the clearance follows (Sim.paint), and the trail is read again.
        expect(await turn({ ...probe, strokes: [wall, { ...wall, kind: 'erase', radius: 1 }] })).toBe(RA);
        // A wall far away gives the agent's tile a clearance above the sensor's way; the wall added next must lower it.
        const far: Stroke = { kind: 'wall', from: [2.5, 2.5], to: [2.5, 2.5], radius: 0.5 };
        expect(await turn({ ...probe, walls: [[2, 2]], strokes: [wall] })).toBe(360 - RA);
        expect(await turn({ ...probe, before: [far], walls: [[35, 35]] })).toBe(360 - RA);
      });

      // From the centre of cell (16, 16) at 45° the way to cell (16 + 4·sx, 16 + 4·sy) runs through grid corners. At the
      // middle one it touches the cells (16 + 2·sx, 16 + sy) and (16 + sx, 16 + 2·sy): float32 rounding decides which a
      // plain walk would enter, so each one alone blocks (CORNER). (16 + 3·sx, 16 + sy) lies beside the way.
      it(`count both cells beside a corner the sensor's way passes, in every direction (collisions ${collisions})`, async () => {
        const results: string[] = [];
        for (const heading of [0, 90, 180, 270]) {
          const r = ((heading + 45) * Math.PI) / 180;
          const [sx, sy] = [Math.sign(Math.round(Math.cos(r) * 2)), Math.sign(Math.round(Math.sin(r) * 2))];
          const probe: Probe = {
            size: [32, 32],
            at: [16.5, 16.5],
            heading,
            sensorOffset: 4 * Math.SQRT2,
            trail: [16 + 4 * sx, 16 + 4 * sy],
            collisions,
          };
          const turns = [];
          for (const wall of [
            undefined,
            [16 + 2 * sx, 16 + sy],
            [16 + sx, 16 + 2 * sy],
            [16 + 3 * sx, 16 + sy],
          ] as const)
            turns.push(await turn(wall ? { ...probe, walls: [[wall[0], wall[1]]] } : probe));
          results.push(`${heading}°: ${turns.join(' ')}`);
        }
        const [right, left] = [RA, 360 - RA];
        expect(results).toEqual([0, 90, 180, 270].map((hd) => `${hd}°: ${right} ${left} ${left} ${right}`));
      });

      // A corner on the wrap seam of a 32 × 32 periodic grid: from (30.5, 30.5) at 45° the way to the sensor's cell
      // (34, 34), wrapped (2, 2), passes the grid corner (32, 32), which is (0, 0). The two cells beside it, (0, 31) and
      // (31, 0), and the cell past it, (0, 0), each block alone; (2, 0) lies beside the way. From (1.5, 1.5) at 225° the
      // way to (29, 29) passes the same corner in the other direction: beside it (31, 0) and (0, 31), past it (31, 31),
      // and (29, 31) beside the way. The walk wraps these cells step by step (stepAxis in agents.wgsl).
      it(`count the cells at a corner on the wrap seam, in both directions (collisions ${collisions})`, async () => {
        const results: string[] = [];
        for (const { at, heading, trail, walls } of [
          {
            at: [30.5, 30.5],
            heading: 0,
            trail: [2, 2],
            walls: [
              [0, 31],
              [31, 0],
              [0, 0],
              [2, 0],
            ],
          },
          {
            at: [1.5, 1.5],
            heading: 180,
            trail: [29, 29],
            walls: [
              [31, 0],
              [0, 31],
              [31, 31],
              [29, 31],
            ],
          },
        ] as const) {
          const probe: Probe = {
            size: [32, 32],
            at: [at[0], at[1]],
            heading,
            sensorOffset: 4 * Math.SQRT2,
            trail: [trail[0], trail[1]],
            collisions,
          };
          const turns = [await turn(probe)];
          for (const [x, y] of walls) turns.push(await turn({ ...probe, walls: [[x, y]] }));
          results.push(`${heading}°: ${turns.join(' ')}`);
        }
        const [right, left] = [RA, 360 - RA];
        expect(results).toEqual([0, 180].map((hd) => `${hd}°: ${right} ${left} ${left} ${left} ${right}`));
      });

      // In a dish only a wall byte inside the dish is a wall (wallIn). On a 64 × 64 dish, from (22.5, 60.5) at −27°,
      // the front-right sensor's way to cell (26, 61) enters cell (24, 61), whose centre lies 30.44 cells from the
      // centre of the dish, outside its radius of 30.24 (ADR 0027). A wall byte there does not block the sensor; one in
      // cell (25, 61), also on the way, does.
      it(`count no wall byte outside the dish on a sensor's way (collisions ${collisions})`, async () => {
        const probe: Probe = {
          size: [64, 64],
          at: [22.5, 60.5],
          heading: -27,
          sensorOffset: 4.21,
          trail: [26, 61],
          boundary: 'dish',
          collisions,
        };
        expect(await turn(probe)).toBe(RA);
        expect(await turn({ ...probe, walls: [[24, 61]] })).toBe(RA);
        expect(await turn({ ...probe, walls: [[25, 61]] })).toBe(360 - RA);
      });

      // The longest sensor distance, 64 cells, at 45° and off the grid corners: the way enters 89 cells, and the wall
      // is the last one before the sensor's cell (65, 105). A walk of fewer cells than WALK would miss it.
      it(`block a sensor 64 cells away at the last cell before it (collisions ${collisions})`, async () => {
        const probe: Probe = {
          size: [128, 128],
          at: [20.3, 60.6],
          heading: 0,
          sensorOffset: 64,
          trail: [65, 105],
          collisions,
        };
        expect(await turn(probe)).toBe(RA);
        expect(await turn({ ...probe, walls: [[64, 105]] })).toBe(360 - RA);
        expect(await turn({ ...probe, walls: [[20, 61]] })).toBe(360 - RA); // and at the first one
      });

      // On the periodic grid the way crosses the seam: from (W − 3.7, 16.6) to the sensor's cell (2, 22) through cell
      // (1, 21) on the far side, and from (3.7, 16.6), heading 180°, to cell (W − 3, 10) through cell (W − 2, 11).
      // 264 cells make 33 clearance tiles. WebGL2 wrapped the tiles with a float floor(tile / 33), which gave 0 for
      // tile 33 on an Apple M3 Pro: the tiles beside the seam missed the wall and skipped the walk (ADR 0023).
      it.each([64, 264])(
        `block a sensor whose way crosses the wrap seam at a wall on the far side (W %i, collisions ${collisions})`,
        async (w) => {
          for (const [at, heading, trail, wall] of [
            [[w - 3.7, 16.6], 0, [2, 22], [1, 21]],
            [[3.7, 16.6], 180, [w - 3, 10], [w - 2, 11]],
          ] as const) {
            const probe: Probe = {
              size: [w, 32],
              at: [at[0], at[1]],
              heading,
              sensorOffset: 9,
              trail: [trail[0], trail[1]],
              collisions,
            };
            expect(await turn(probe), `${heading}°`).toBe(RA);
            expect(await turn({ ...probe, walls: [[wall[0], wall[1]]] }), `${heading}°`).toBe(360 - RA);
          }
        },
      );
    }

    // Two runs with one seed and walls in the way of many sensors give the same agents and trails; another seed not.
    it.each([false, true])('give identical agents and trails for one seed (collisions %s)', async (collisions) => {
      const run = async (seed: number) => {
        const strains = [9, 30, 64].map((sensorOffset, i) => ({ ...defaultStrain(i), sensorOffset }));
        const sim = await make({ seed, collisions, density: collisions ? 0.5 : 1, strains }, 64, 48, 3072);
        sim.paint(WALLS);
        sim.reset();
        sim.run(30);
        return [await sim.readAgents(), Array.from(await sim.readTrail())];
      };
      expect(await run(42)).toEqual(await run(42));
      expect(await run(43)).not.toEqual(await run(42));
    });

    // Built at the start, the passes for walls made the app reach its engine 2.6 s later on SwiftShader (CI, ADR 0020).
    // The simulation here gets pipelines or programs of its own, also in a repeated run: no other test or run can have
    // built them already.
    let runs = 0;
    it('build the passes for walls at the first wall, and none without walls', async () => {
      const [w, h, n] = [64, 48, 1500];
      const settings = { ...defaultSettings(), seed: 3 };
      let sim: Sim;
      /** The passes for walls built so far: the clearance passes and the agent passes that check for walls. */
      let walled: () => string[];
      let errors = async (during: () => Promise<void>) => during();
      if (kind === 'webgpu') {
        const { device } = instance(backend, WebGpuBackend).gpu;
        const now = vi.spyOn(device, 'createComputePipeline');
        const later = vi.spyOn(device, 'createComputePipelineAsync');
        onTestFinished(() => {
          now.mockRestore();
          later.mockRestore();
        });
        walled = () =>
          [...now.mock.calls, ...later.mock.calls]
            .map(([d]) => d.compute)
            .filter(
              (c) => c.entryPoint === 'markWalls' || c.entryPoint === 'measureClearance' || c.constants?.SENSE_WALLS,
            )
            .map((c) => `${c.entryPoint ?? ''}${c.constants?.SENSE_WALLS ? ' with the check' : ''}`)
            .sort();
        errors = async (during) => {
          device.pushErrorScope('validation');
          await during();
          expect((await device.popErrorScope())?.message).toBeUndefined();
        };
        device.pushErrorScope('validation');
        sim = await Simulation.create(device, settings, w, h, n, `${agentsWgsl}\n// Run ${++runs} of one test.\n`);
        expect((await device.popErrorScope())?.message).toBeUndefined();
      } else {
        const context = document.createElement('canvas').getContext('webgl2');
        if (!context?.getExtension('EXT_color_buffer_float'))
          throw new Error('WebGL2 with float render targets needed');
        onTestFinished(() => context.getExtension('WEBGL_lose_context')?.loseContext());
        const sources = vi.spyOn(context, 'shaderSource');
        walled = () =>
          sources.mock.calls
            .map(([, source]) => source)
            .filter((s) => s.includes(wallsFrag) || s.includes('#define SENSE_WALLS 1'))
            .map((s) => (s.includes(wallsFrag) ? 'walls.frag' : 'agents.frag with the check'))
            .sort();
        sim = new GlSim(context, compile(context), settings, w, h, n, context.getExtension('EXT_float_blend') !== null);
      }
      live.push(sim);
      const food: Stroke = { kind: 'food', from: [10, 10], to: [30, 12], radius: 3 };
      const wall: Stroke = { kind: 'wall', from: [40, 10], to: [40, 30], radius: 1 };
      const erase = (s: Stroke): Stroke => ({ ...s, kind: 'erase', radius: s.radius + 1 });
      /** An environment with 255 in the given byte of the given cells: 0 a wall, 1 food. */
      const env = (cells: [number, number, number][]) => {
        const data = new Uint8Array(w * h * 4);
        for (const [x, y, byte] of cells) data[(y * w + x) * 4 + byte] = 255;
        return data;
      };

      // Food, light and erasing, written food, and both agent rules: no pass for walls.
      sim.paint([food, { kind: 'light', from: [50, 30], to: [50, 30], radius: 4 }, erase(food)]);
      sim.writeEnv(env([[5, 5, 1]]));
      sim.run(3);
      sim.update({ ...settings, collisions: true });
      sim.run(3);
      sim.clearEnvironment();
      sim.paint([erase(wall)]);
      sim.run(1);
      await sim.finish();
      expect(walled(), 'without walls').toEqual([]);

      await errors(async () => {
        sim.paint([wall]);
        sim.run(2);
        await sim.finish();
      });
      const all =
        kind === 'webgpu'
          ? ['advance with the check', 'claim with the check', 'markWalls', 'measureClearance']
          : ['agents.frag with the check', 'walls.frag'];
      expect(walled(), 'at the first wall').toEqual(all);
      // Built once: more walls, erased walls and written walls build none again.
      sim.paint([erase(wall), wall]);
      sim.writeEnv(env([[20, 20, 0]]));
      sim.clearEnvironment();
      sim.paint([wall]);
      sim.update({ ...settings, collisions: false });
      sim.run(2);
      await sim.finish();
      expect(walled(), 'after more walls').toEqual(all);
    }, 120_000);
  });

  // The passes from the shipped shaders against the same passes from another version of agents.wgsl or agents.frag, on
  // the same device or context. `noSensorCheck`: the shipped source with the wall check cut out of sense(). Where no
  // wall is painted, the passes built without the check (the override SENSE_WALLS, in agents.frag the #define) must
  // give the bytes of that source: a check that is built in but never runs changed the float rounding on an M3 Pro.
  // The version keeps every other change of ADR 0020 (the clearance, the walk with wallIn and stepAxis), so it is not
  // the code before ADR 0020, and a change in the code that both share does not show here. ADR 0020 records the
  // comparison with the code before it. `everyWalk`: without the clearance skip (walls.wgsl), so every walk runs to its
  // end.
  describe('agent passes against other versions of the agent shader', () => {
    const edit = (source: string, from: string, to: string) => {
      if (source.split(from).length !== 2) throw new Error(`Not found once in the agent shader: ${from}`);
      return source.replace(from, to);
    };
    const VERSIONS = {
      noSensorCheck: {
        wgsl: edit(agentsWgsl, '(!habitable(c) || (SENSE_WALLS && !clearPath(pos, p, clear)))', '(!habitable(c))'),
        glsl: edit(
          agentsFrag,
          '  if (!habitable(c) || !clearPath(pos, p, clear)) return BLOCKED;\n#else',
          '  if (!habitable(c)) return BLOCKED;\n#else',
        ),
      },
      everyWalk: {
        wgsl: edit(agentsWgsl, ' || max(span.x, span.y) < clear)', ')'),
        glsl: edit(agentsFrag, ' || max(span.x, span.y) < clear)', ')'),
      },
    };
    type Version = keyof typeof VERSIONS;
    let gl: { gl: WebGL2RenderingContext; floatBlend: boolean; shipped: Programs; versions: Record<Version, Programs> };

    // Every version compiles every pipeline once: on SwiftShader (CI) that takes seconds per version.
    beforeAll(async () => {
      if (kind === 'webgpu') {
        for (const v of Object.values(VERSIONS)) (await variant(v.wgsl, defaultSettings(), 16, 16, 1)).destroy();
        return;
      }
      const context = document.createElement('canvas').getContext('webgl2');
      if (!context?.getExtension('EXT_color_buffer_float')) throw new Error('WebGL2 with float render targets needed');
      const shipped = compile(context);
      const programs = (glsl: string): Programs => {
        let walled: Walled | undefined;
        return {
          ...shipped,
          agents: agentsProgram(context, glsl, false),
          walled: () =>
            (walled ??= {
              agents: agentsProgram(context, glsl, true),
              walls: shipped.walled().walls,
            }),
        };
      };
      gl = {
        gl: context,
        floatBlend: context.getExtension('EXT_float_blend') !== null,
        shipped,
        versions: {
          noSensorCheck: programs(VERSIONS.noSensorCheck.glsl),
          everyWalk: programs(VERSIONS.everyWalk.glsl),
        },
      };
    }, 180_000);

    /** A WebGPU simulation from another agent shader; a validation error fails the test. */
    async function variant(wgsl: string, s: Settings, w: number, h: number, n: number) {
      const { device } = instance(backend, WebGpuBackend).gpu;
      device.pushErrorScope('validation');
      const sim = await Simulation.create(device, s, w, h, n, wgsl);
      expect((await device.popErrorScope())?.message).toBeUndefined();
      return sim;
    }

    /** A simulation from the shipped shaders and one from `version`, with the same settings and walls. */
    async function pair(version: Version, patch: Partial<Settings>, w: number, h: number, n: number, walls: Stroke[]) {
      const s = { ...defaultSettings(), ...patch };
      const sims: [Sim, Sim] =
        kind === 'webgpu'
          ? [await backend.createSim(s, w, h, n), await variant(VERSIONS[version].wgsl, s, w, h, n)]
          : [
              new GlSim(gl.gl, gl.shipped, s, w, h, n, gl.floatBlend),
              new GlSim(gl.gl, gl.versions[version], s, w, h, n, gl.floatBlend),
            ];
      live.push(...sims);
      // The pipelines for walls are built at the first step after a wall (Kernels.clearance in sim.ts).
      const device = kind === 'webgpu' ? instance(backend, WebGpuBackend).gpu.device : undefined;
      device?.pushErrorScope('validation');
      for (const sim of sims) {
        sim.paint(walls);
        sim.reset();
      }
      expect((await device?.popErrorScope())?.message).toBeUndefined();
      return sims;
    }

    const state = async (sim: Sim) => ({ agents: await sim.readAgents(), trail: Array.from(await sim.readTrail()) });
    const strains = [0, 1, 2].map((i) => ({
      ...defaultStrain(i),
      sensorAngle: 35,
      rotationAngle: 40,
      sensorOffset: 18,
      stepSize: 1.4,
      decay: 0.6,
      attraction: [0, 1, 2].map((j) => (j === i ? 1 : -0.7)),
    }));

    // Three strains that flee each other, as in the scene of that name, and Jones' agents with one agent per cell. A wall check
    // that is built into the passes but never runs can change how the compiler rounds the sensor positions. On an M3
    // Pro the three strains then gave other agents by step 4 on both backends; on 96 × 64 cells, and in the other
    // scene, they did not within 64 steps. SwiftShader (CI) gave the same agents in both scenes.
    const SCENES = [
      ['three strains', { seed: 7, density: 3, diffusion: 2, layout: 'sectors', strains }, [160, 144], 8],
      ['one agent per cell', { seed: 7, density: 0.5, collisions: true }, [96, 64], 64],
    ] as const;

    it.each(SCENES)(
      'give the agents and trail of the source without the sensor check while no wall is painted (%s)',
      async (_, patch, [w, h], steps) => {
        const n = Math.round(patch.density * w * h);
        const [shipped, unchecked] = await pair('noSensorCheck', patch, w, h, n, []);
        for (const sim of [shipped, unchecked]) sim.run(steps);
        expect(await state(shipped)).toEqual(await state(unchecked));
        // With walls, sensors see them only in the shipped passes.
        const [walled, blind] = await pair('noSensorCheck', patch, w, h, n, WALLS);
        for (const sim of [walled, blind]) sim.run(steps);
        expect(await state(walled)).not.toEqual(await state(blind));
      },
      // Up to 27.6 s on SwiftShader in CI (#28): 120 s keeps it under a quarter (ADR 0010).
      120_000,
    );

    // Sensors of 9, 30 and 64 cells and walls at every distance from the agents: the clearance skips only walks
    // that cannot meet a wall, on the periodic grid, in a box and in a dish.
    it.each(BOUNDARIES.flatMap((b) => [false, true].map((c) => [b, c] as const)))(
      'skip only walks that cannot meet a wall (%s, collisions %s)',
      async (boundary, collisions) => {
        const [w, h] = [96, 64];
        const far = [9, 30, 64].map((sensorOffset, i) => ({ ...defaultStrain(i), sensorOffset, stepSize: 1 + 3 * i }));
        const patch = { seed: 3, boundary, collisions, density: collisions ? 0.4 : 1, strains: far };
        const [shipped, every] = await pair('everyWalk', patch, w, h, Math.round(patch.density * w * h), WALLS);
        for (const sim of [shipped, every]) sim.run(48);
        expect(await state(shipped)).toEqual(await state(every));
      },
    );
  });

  // The model switch (ADR 0022): the scaled sources of the extended model, covered food and the saturating trail
  // perception, each against a CPU reference, and the passes without them against the sources without them.
  describe('model switch (ADR 0022)', () => {
    /** `source` with the one match of `from` replaced by `to`. */
    const cut = (source: string, from: RegExp, to: string) => {
      if ((source.match(new RegExp(from.source, 'g')) ?? []).length !== 1)
        throw new Error(`Not found once in the shader: ${from.source}`);
      return source.replace(from, to);
    };
    // The shipped sources with the saturation and covered food cut out: the code of sense() and of the sources
    // before ADR 0022. The patterns match whatever the saturating and covering branches hold.
    const PLAIN = {
      agentsWgsl: cut(
        agentsWgsl,
        / {2}var t = textureLoad\(trail, q, 0\);\n {2}if \(SATURATE\) \{[^\n]*\}\n {2}return dot\(t, P\.attraction\[s\]\)/,
        '  return dot(textureLoad(trail, q, 0), P.attraction[s])',
      ),
      diffuseWgsl: cut(
        diffuseWgsl,
        / {2}if \(COVERED\) \{\n[\s\S]*?\n {2}\} else \{\n {4}(\*s \+= vec2f\(e\.y \* P\.scent\.x, e\.z \* P\.scent\.y\);)\n {2}\}/,
        '  $1',
      ),
      agentsFrag: cut(
        agentsFrag,
        /#if SATURATE\n[\s\S]*?#else\n( {2}return dot\(texelFetch\(trail, q, 0\)[^\n]*)\n#endif/,
        '$1',
      ),
      diffuseFrag: cut(
        diffuseFrag,
        /#if COVERED\n {2}float food[\s\S]*?#else\n( {2}s \+= vec2\(e\.g \* P\.scent\.x, e\.b \* P\.scent\.y\);)\n#endif/,
        '$1',
      ),
    };
    let plainGl: { gl: WebGL2RenderingContext; floatBlend: boolean; shipped: Programs; plain: Programs } | undefined;

    beforeAll(async () => {
      if (kind === 'webgpu') {
        const { device } = instance(backend, WebGpuBackend).gpu;
        (await Simulation.create(device, defaultSettings(), 16, 16, 1, PLAIN.agentsWgsl, PLAIN.diffuseWgsl)).destroy();
        return;
      }
      const context = document.createElement('canvas').getContext('webgl2');
      if (!context?.getExtension('EXT_color_buffer_float')) throw new Error('WebGL2 with float render targets needed');
      const shipped = compile(context);
      const plain: Programs = {
        ...shipped,
        agents: agentsProgram(context, PLAIN.agentsFrag, false),
        diffuse: diffuseProgram(context, PLAIN.diffuseFrag, false),
      };
      plainGl = { gl: context, floatBlend: context.getExtension('EXT_float_blend') !== null, shipped, plain };
    }, 180_000);

    /** A simulation from the shipped shaders, or with `plain` from the sources without saturation and covered food. */
    async function build(s: Settings, w: number, h: number, n: number, plain = false) {
      let sim: Sim;
      if (kind === 'webgpu') {
        const { device } = instance(backend, WebGpuBackend).gpu;
        device.pushErrorScope('validation');
        sim = plain
          ? await Simulation.create(device, s, w, h, n, PLAIN.agentsWgsl, PLAIN.diffuseWgsl)
          : await backend.createSim(s, w, h, n);
        expect((await device.popErrorScope())?.message).toBeUndefined();
      } else {
        const g = plainGl;
        if (!g) throw new Error('no WebGL2 context');
        sim = new GlSim(g.gl, plain ? g.plain : g.shipped, s, w, h, n, g.floatBlend);
      }
      live.push(sim);
      return sim;
    }

    const state = async (sim: Sim) => ({
      agents: await sim.readAgents(),
      trail: Array.from(await sim.readTrail()),
      scent: Array.from(await sim.readScent()),
    });
    const FOOD: Stroke[] = [
      { kind: 'food', from: [20, 20], to: [60, 30], radius: 4 },
      { kind: 'light', from: [80, 40], to: [80, 40], radius: 6 },
    ];
    const rivals = [0, 1, 2].map((i) => ({
      ...defaultStrain(i),
      sensorAngle: 35,
      rotationAngle: 40,
      sensorOffset: 18,
      stepSize: 1.4,
      decay: 0.6,
      attraction: [0, 1, 2].map((j) => (j === i ? 1 : -0.7)),
    }));
    // The scenes of the comparison with other versions of the agent shader (above), with food and light.
    const SCENES = [
      ['three strains', { seed: 7, density: 3, diffusion: 2, layout: 'sectors', strains: rivals }, [160, 144], 8],
      ['one agent per cell', { seed: 7, density: 0.5, collisions: true }, [96, 64], 64],
    ] as const;

    // Overrides that are off build the passes from the shipped sources: in both models they must give the bytes of
    // the sources without saturation and covered food. The GPU runs what packParams() packs, the same for both.
    it.each(SCENES)(
      'give the agents, trail and scent of the sources without the switch while it changes nothing (%s)',
      async (_, patch, [w, h], steps) => {
        const n = Math.round(patch.density * w * h);
        const run = async (s: Settings, plain = false) => {
          const sim = await build(s, w, h, n, plain);
          sim.paint(FOOD);
          sim.reset();
          sim.run(steps);
          return state(sim);
        };
        for (const model of MODELS) {
          const s: Settings = { ...defaultSettings(), ...patch, model, trailSaturation: 0 };
          const expected = await run(s, true);
          expect(await run(s), model).toEqual(expected);
          // A K that reached the settings past sanitize(): the Jones model never saturates (pack.ts trailSaturation()).
          if (model === 'jones') expect(await run({ ...s, trailSaturation: 20 }), 'Jones with K').toEqual(expected);
        }
        // K and covered food change them.
        const ext: Settings = { ...defaultSettings(), ...patch, model: 'extended', trailSaturation: 0 };
        const expected = await run(ext, true);
        for (const more of [{ trailSaturation: 20 }, { coveredFood: true }])
          expect(await run({ ...ext, ...more }), JSON.stringify(more)).not.toEqual(expected);
      },
      // Up to 62.8 s on SwiftShader in CI (#28): 300 s keeps it under a quarter (ADR 0010).
      300_000,
    );

    /**
     * One step of one lane of the map on the CPU after the moves, with the boundaries of ADR 0027: the 3 × 3 mean of
     * 9 cells at every site of the arena, a cell outside it counting 0; a wall diffuses where `wallsDiffuse` (the
     * Jones model) and is a sink holding 0 otherwise; then the decay; `source` at the cells that are no wall, after the
     * decay moving first and before the mean sensing first.
     */
    const siteStep = (
      map: Float64Array,
      env: Uint8Array,
      w: number,
      cellAt: (x: number, y: number) => number,
      wallsDiffuse: boolean,
      keep: number,
      source: (c: number) => number,
      reflective = false,
      stepOrder: StepOrder = 'move-first',
    ) => {
      const wall = (c: number) => (env[c * 4] ?? 0) >= 128;
      const site = (c: number) => c >= 0 && (wallsDiffuse || !wall(c));
      const first = stepOrder === 'sense-first';
      const before = (q: number) => (map[q] ?? 0) + (first && !wall(q) ? source(q) : 0);
      return map.map((_, c) => {
        const [x, y] = [c % w, Math.floor(c / w)];
        if (!site(cellAt(x, y))) return 0;
        let [sum, n] = [0, 0];
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const q = cellAt(x + dx, y + dy);
            if (site(q)) [sum, n] = [sum + before(q), n + 1];
          }
        // `reflective`: the mean over the sites only, the rule before ADR 0027 (for the tests that it is gone).
        return (keep * sum) / (reflective ? n : 9) + (first || wall(c) ? 0 : source(c));
      });
    };

    const cellAtFor = (boundary: Boundary, w: number, h: number) => (x: number, y: number) => {
      if (boundary === 'wrap') return (((y % h) + h) % h) * w + (((x % w) + w) % w);
      if (x < 0 || y < 0 || x >= w || y >= h) return -1;
      if (boundary === 'dish' && Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) > dishRadius(w, h)) return -1;
      return y * w + x;
    };

    // Jones 2010, p. 144: food goes into the one trail map and diffuses and decays with it. The app keeps food in a
    // scent field of its own (ADR 0007); the Jones model gives it the strain's decay (pack.ts), so trail + scent must
    // be Jones' map. A repellent is a source below 0 of the same map (Jones and Adamatzky 2015, Sec. 4.1; ADR 0044):
    // the app keeps it above 0 in a second lane of the scent, so trail + food scent − repellent must be that map. CPU
    // reference of that one map, stepped with the deposits that the GPU's agents made in each step.
    it.each(
      (
        [
          ['attraction, closed box with a wall', 1, 'box', 0.05],
          ['chemorepulsion, periodic grid', -1, 'wrap', 0.1],
          ['attraction, dish', 1, 'dish', 0.2],
        ] as const
      ).flatMap((c) => STEP_ORDERS.map((o) => [...c, o] as const)),
    )(
      'keep trail + scent − repellent equal to Jones’ one trail map (%s, %s, %s, %s)',
      async (_, self, boundary, decay, stepOrder) => {
        const [w, h] = [48, 40];
        const strain = { ...defaultStrain(0), decay, food: self, attraction: [self, 0, 0, 0] };
        const repellent = 0.08;
        const settings: Settings = {
          ...defaultSettings(),
          seed: 3,
          model: 'jones',
          collisions: true,
          density: 0.15,
          boundary,
          foodStrength: 0.05,
          lightStrength: repellent,
          // Past constrain(): packParams() must bind the scent to the strain's decay itself.
          scentDecay: 0.1,
          strains: [strain],
          stepOrder,
        };
        const cells = boundary === 'dish' ? Math.min(w, h) ** 2 : w * h;
        const sim = await build(settings, w, h, Math.round(0.15 * cells));
        sim.paint([
          { kind: 'food', from: [10, 12], to: [30, 14], radius: 3 },
          { kind: 'food', from: [1, 30], to: [1, 30], radius: 2 }, // across the seam of the periodic grid
          { kind: 'wall', from: [24, 20], to: [24, 34], radius: 1 },
          { kind: 'light', from: [34, 24], to: [38, 26], radius: 3 }, // a repellent source, beside the wall
        ]);
        sim.reset();
        const env = await sim.readEnv();
        const cellAt = cellAtFor(boundary, w, h);
        const keep = 1 - decay;
        // Moving first (p. 133, ADR 0027): the map diffuses and decays, then takes the deposits of the next moves and
        // the food (p. 144), and the agents sense it; sensing first, the deposits and the food enter before the mean.
        // The mean runs at every site of the lattice, the wall too, and the outside of a closed arena holds 0.
        let map = new Float64Array(w * h);
        for (let k = 0; k < 40; k++) {
          sim.run(1);
          const counts = await sim.readCounts();
          // The one map takes the deposits, the food above 0 and the repellent below 0.
          const source = (c: number) =>
            (counts[c * 4] ?? 0) * strain.deposit +
            ((env[c * 4 + 1] ?? 0) / 255) * 255 * 0.05 -
            ((env[c * 4 + 2] ?? 0) / 255) * 255 * repellent;
          map = siteStep(map, env, w, cellAt, true, keep, source, false, stepOrder);
        }
        const [trail, scent] = [await sim.readTrail(), await sim.readScent()];
        const sum = Float32Array.from(
          { length: w * h },
          (_, c) => (trail[c * 4] ?? 0) + (scent[c * 2] ?? 0) - (scent[c * 2 + 1] ?? 0),
        );
        expect(maxRelError(sum, map)).toBeLessThan(1e-5);
        // Food, agents and the repellent all count: the map without one of them is far off, and it falls below 0.
        const lane = (k: number) => Array.from(scent).filter((_, i) => i % 2 === k);
        expect(Math.max(...lane(0))).toBeGreaterThan(1);
        expect(Math.max(...lane(1))).toBeGreaterThan(1);
        expect(Math.max(...Array.from(trail))).toBeGreaterThan(1);
        expect(Math.min(...Array.from(map))).toBeLessThan(-1);
      },
      // Up to 20.4 s on SwiftShader in CI (#28): 120 s keeps it under a quarter (ADR 0010).
      120_000,
    );

    // ADR 0044: the sensors of the Jones model weigh the repellent as the strain weighs its own trail, and subtract
    // it. The extended model with Jones' values (scent decay 0.1, where its source factor is 1; food and light weighed
    // as the own trail) computes the same, so the agents, the trail and the scent of the two runs are equal bit for
    // bit. The Jones settings hold other values past constrain(): packParams() must bind them itself.
    it.each(
      (
        [
          ['attraction', 1],
          ['chemorepulsion', -1],
        ] as const
      ).flatMap((c) => STEP_ORDERS.map((o) => [...c, o] as const)),
    )(
      'run a repellent in the Jones model as the extended model with Jones’ values does (%s, %s)',
      async (_, self, stepOrder) => {
        const [w, h] = [96, 64];
        const strain = { ...defaultStrain(0), decay: 0.1, attraction: [self, 0, 0, 0] };
        const base: Settings = {
          ...defaultSettings(),
          seed: 9,
          collisions: true,
          density: 0.3,
          foodStrength: 0.05,
          lightStrength: 0.1,
          stepOrder,
        };
        const run = async (s: Settings) => {
          const sim = await build(s, w, h, Math.round(0.3 * w * h));
          sim.paint(FOOD);
          sim.reset();
          sim.run(60);
          return state(sim);
        };
        const jones: Settings = {
          ...base,
          model: 'jones',
          scentDecay: 0.3,
          strains: [{ ...strain, food: 0.3, light: 2 }],
        };
        const extended: Settings = {
          ...base,
          model: 'extended',
          scentDecay: 0.1,
          strains: [{ ...strain, food: self, light: self }],
        };
        const expected = await run(extended);
        expect(await run(jones)).toEqual(expected);
        // The repellent steers the agents: without its source the run is another one.
        expect((await run({ ...jones, lightStrength: 0 })).agents).not.toEqual(expected.agents);
      },
      120_000,
    );

    // Jones and Adamatzky 2015, Sec. 5.1: a repellent pushes a network away. A strain that follows its trail leaves
    // the disc of a repellent source, which lies below 0 in Jones' map. A strain that flees its trail goes toward
    // low values of the map, so it gathers on the source. The agents in the disc after 300 steps, with the source
    // and without it, from the same start.
    it.each([
      ['attraction', 1],
      ['chemorepulsion', -1],
    ] as const)(
      'move the agents of the Jones model off a repellent source (%s)',
      async (_, self) => {
        const [w, h] = [96, 64];
        const [cx, cy, r] = [48, 32, 10];
        const inDisc = async (lightStrength: number) => {
          const s: Settings = {
            ...defaultSettings(),
            seed: 4,
            model: 'jones',
            collisions: true,
            density: 0.2,
            lightStrength,
            strains: [{ ...defaultStrain(0), food: self, light: self, attraction: [self, 0, 0, 0] }],
          };
          const sim = await build(s, w, h, Math.round(0.2 * w * h));
          sim.paint([{ kind: 'light', from: [cx, cy], to: [cx, cy], radius: r }]);
          sim.reset();
          sim.run(300);
          return (await sim.readAgents()).filter((a) => Math.hypot(a.x - cx, a.y - cy) < r).length;
        };
        const [without, withSource] = [await inDisc(0), await inDisc(0.2)];
        expect(without).toBeGreaterThan(20);
        if (self > 0) expect(withSource).toBeLessThan(without / 4);
        else expect(withSource).toBeGreaterThan(without * 1.5);
      },
      120_000,
    );

    // ADR 0027: trail and scent that leave a closed arena are lost (Jones 2011, p. 1353), and the mean runs at every
    // site of the lattice (Jones and Adamatzky 2014, p. 23; Jones 2015, p. 14). In the Jones model walls are such sites;
    // in the extended model they are sinks. Food and light follow the trail's rule. A random trail, food along
    // and across the edges and beside the walls, light, and walls across the middle and at the edge; 20 steps without
    // agents against a float64 CPU reference, in both models and every arena.
    it.each(
      MODELS.flatMap((model) =>
        BOUNDARIES.flatMap((boundary) => STEP_ORDERS.map((stepOrder) => [model, boundary, stepOrder] as const)),
      ),
    )(
      'diffuse trail, food and light at the edges and walls as the CPU reference does (%s model, %s, %s)',
      async (model, boundary, stepOrder) => {
        const [w, h] = [48, 40];
        const jones = model === 'jones';
        const settings: Settings = {
          ...defaultSettings(),
          layout: 'empty',
          model,
          collisions: jones,
          boundary,
          foodStrength: 0.05,
          lightStrength: 0.2,
          strains: [defaultStrain(0)],
          stepOrder,
        };
        const sim = await build(settings, w, h, 1);
        sim.paint([
          { kind: 'food', from: [1, 4], to: [1, 36], radius: 2.5 }, // along the left edge
          { kind: 'food', from: [46, 30], to: [50, 33], radius: 3 }, // across the right edge
          { kind: 'food', from: [20, 10], to: [20, 10], radius: 3 }, // beside the wall
          { kind: 'light', from: [30, 1], to: [40, 2], radius: 3 }, // along the top edge
          { kind: 'wall', from: [24, 5], to: [24, 30], radius: 1 },
          { kind: 'wall', from: [10, 39], to: [16, 39], radius: 1.5 }, // at the bottom edge
        ]);
        const env = await sim.readEnv();
        let r = 5;
        const rnd = () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
        const trail = Float32Array.from({ length: w * h * 4 }, () => Math.fround(100 * rnd()));
        sim.writeTrail(trail);
        const steps = 20;
        sim.run(steps);
        const [gpuTrail, gpuScent] = [await sim.readTrail(), await sim.readScent()];
        const cellAt = cellAtFor(boundary, w, h);
        const keep = 1 - 0.1;
        const g = jones ? 1 : emissionScale(settings.scentDecay, settings.stepOrder);
        const food = (c: number) => ((env[c * 4 + 1] ?? 0) / 255) * 255 * 0.05 * g;
        const light = (c: number) => ((env[c * 4 + 2] ?? 0) / 255) * 255 * 0.2 * g;
        const run = (lane: Float64Array, source: (c: number) => number, walls: boolean, reflective = false) => {
          let v = lane;
          for (let k = 0; k < steps; k++) v = siteStep(v, env, w, cellAt, walls, keep, source, reflective, stepOrder);
          return v;
        };
        // The lane of the one strain (the others have no decay of a strain and keep nothing).
        const lanes = [0].map((l) => Float64Array.from({ length: w * h }, (_, c) => trail[c * 4 + l] ?? 0));
        const zero = new Float64Array(w * h);
        const none = () => 0;
        const expected = {
          trail: lanes.map((lane) => run(lane, none, jones)),
          food: run(zero, food, jones),
          light: run(zero, light, jones),
        };
        const gpu = (data: Float32Array, stride: number, l: number) =>
          Float32Array.from({ length: w * h }, (_, c) => data[c * stride + l] ?? 0);
        expected.trail.forEach((cpu, l) => {
          expect(maxRelError(gpu(gpuTrail, 4, l), cpu), `trail lane ${l}`).toBeLessThan(1e-5);
        });
        expect(maxRelError(gpu(gpuScent, 2, 0), expected.food), 'food').toBeLessThan(1e-5);
        // The light is a repellent source in the Jones model too (ADR 0044).
        expect(maxRelError(gpu(gpuScent, 2, 1), expected.light), 'light').toBeLessThan(1e-5);
        expect(Math.max(...gpu(gpuScent, 2, 1))).toBeGreaterThan(1);
        // The rule of the other model at walls, and the reflective mean of before, are far off. On the periodic grid of
        // the Jones model every neighbour is a site, so there the reflective mean is the same.
        expect(maxRelError(gpu(gpuTrail, 4, 0), run(lanes[0] ?? zero, none, !jones))).toBeGreaterThan(1e-3);
        expect(maxRelError(gpu(gpuScent, 2, 0), run(zero, food, !jones))).toBeGreaterThan(1e-3);
        if (!jones || boundary !== 'wrap') {
          expect(maxRelError(gpu(gpuTrail, 4, 0), run(lanes[0] ?? zero, none, jones, true))).toBeGreaterThan(1e-3);
          expect(maxRelError(gpu(gpuScent, 2, 0), run(zero, food, jones, true))).toBeGreaterThan(1e-3);
        }
        // Outside a closed arena and in a wall of the extended model no trail stays; in the Jones model a wall holds it.
        const wallCells = Array.from({ length: w * h }, (_, c) => c).filter((c) => (env[c * 4] ?? 0) >= 128);
        const inWalls = wallCells.reduce((sum, c) => sum + (gpuTrail[c * 4] ?? 0), 0);
        if (jones) expect(inWalls).toBeGreaterThan(0);
        else expect(inWalls).toBe(0);
        if (boundary === 'dish')
          for (let c = 0; c < w * h; c++)
            if (cellAt(c % w, Math.floor(c / w)) < 0) expect(gpuTrail[c * 4] ?? 0, `cell ${c}`).toBe(0);
      },
    );

    // Jones does not say what a sensor reads behind a wall (ADR 0020): only the extended model's sensors check the
    // cells on the way for walls, and the Jones model reads the sensor's cell (ADR 0022). Without walls both agree.
    it('check the sensors for walls on the way in the extended model only', async () => {
      const [w, h] = [64, 48];
      const settings: Settings = {
        ...defaultSettings(),
        seed: 7,
        model: 'jones',
        collisions: true,
        density: 0.3,
        strains: [{ ...defaultStrain(0), sensorOffset: 12 }],
      };
      const run = async (model: Settings['model'], walls: boolean) => {
        const sim = await build({ ...settings, model }, w, h, Math.round(0.3 * w * h));
        if (walls) sim.paint(WALLS);
        sim.reset();
        sim.run(48);
        return state(sim);
      };
      expect(await run('jones', false)).toEqual(await run('extended', false));
      expect(await run('jones', true)).not.toEqual(await run('extended', true));
    });

    // Jones 2010, p. 148: the wound loses its agents, which go elsewhere. The extended model also clears its chemicals.
    it('clear the trail and scent in a cut in the extended model only', async () => {
      const [w, h] = [64, 48];
      const settings: Settings = {
        ...defaultSettings(),
        seed: 4,
        model: 'jones',
        collisions: true,
        density: 0.3,
      };
      const inWound = async (model: Settings['model']) => {
        const sim = await build({ ...settings, model }, w, h, Math.round(0.3 * w * h));
        sim.paint([{ kind: 'food', from: [32, 24], to: [32, 24], radius: 4 }]);
        sim.reset();
        sim.run(30);
        const cut: AgentTool = { kind: AgentToolKind.cut, x: 32, y: 24, radius: 8, strain: 0, revive: 0 };
        sim.run(1, cut);
        const [trail, scent] = [await sim.readTrail(), await sim.readScent()];
        const c = 24 * w + 32;
        return { trail: trail[c * 4] ?? 0, scent: scent[c * 2] ?? 0 };
      };
      const jones = await inWound('jones');
      const ext = await inWound('extended');
      expect(jones.scent).toBeGreaterThan(1);
      expect(jones.trail).toBeGreaterThan(0);
      expect([ext.trail, ext.scent]).toEqual([0, 0]);
    });

    /**
     * One step of the scent on the CPU, on a periodic grid (ADR 0027): moving first the 3 × 3 means, the decay, then the
     * sources; sensing first the sources, the means, then the decay (food × `covered` factor; with `coverLight` the
     * light too, which the shaders must not do). The scent of the Jones model decays with the strain's decay, and its
     * sources have the factor 1: the food, and the light as a repellent source (pack.ts, ADR 0044).
     */
    function scentStep(
      s: Float64Array,
      env: Uint8Array,
      [w, h]: [number, number],
      settings: Settings,
      coveredAt: (c: number) => boolean = () => false,
      coverLight = false,
    ) {
      const jones = settings.model === 'jones';
      const g = jones ? 1 : emissionScale(settings.scentDecay, settings.stepOrder);
      const decay = jones ? (settings.strains[0]?.decay ?? 0) : settings.scentDecay;
      const factor = settings.coveredFood ? settings.coveredFoodFactor : 1;
      const sources = (m: Float64Array) => {
        for (let c = 0; c < w * h; c++) {
          const food = ((env[c * 4 + 1] ?? 0) / 255) * 255 * settings.foodStrength * g;
          const f = coveredAt(c) && (env[c * 4 + 1] ?? 0) > 0 ? factor : 1;
          m[c * 2] = (m[c * 2] ?? 0) + food * f;
          const light = ((env[c * 4 + 2] ?? 0) / 255) * 255 * settings.lightStrength * g;
          m[c * 2 + 1] = (m[c * 2 + 1] ?? 0) + light * (coverLight ? f : 1);
        }
      };
      const first = settings.stepOrder === 'sense-first';
      let cur = Float64Array.from(s);
      if (first) sources(cur);
      for (let pass = 0; pass < settings.diffusion; pass++) {
        const next = new Float64Array(cur.length);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++)
            for (let k = 0; k < 2; k++) {
              let sum = 0;
              for (let dy = -1; dy <= 1; dy++)
                for (let dx = -1; dx <= 1; dx++) sum += cur[(((y + dy + h) % h) * w + ((x + dx + w) % w)) * 2 + k] ?? 0;
              next[(y * w + x) * 2 + k] = sum / 9;
            }
        cur = next;
      }
      cur = cur.map((v) => v * (1 - decay));
      if (!first) sources(cur);
      return cur;
    }

    const maxRelError = (gpu: Float32Array, cpu: Float64Array) => {
      const scale = Math.max(...Array.from(cpu, Math.abs), 1e-30);
      return Math.max(...Array.from(cpu, (v, i) => Math.abs((gpu[i] ?? 0) - v))) / scale;
    };

    // A food and a light disc on a periodic grid, 30 steps: the GPU scent within 1e-4 of the CPU reference, in both
    // models and at three decays. In the Jones model the decay is the strain's, Scent decay stays at 0.1, and the
    // light releases the repellent of Jones' map with the factor 1 (ADR 0044).
    it.each(
      MODELS.flatMap((model) =>
        [0.1, 0.01, 0.001].flatMap((d) => STEP_ORDERS.map((stepOrder) => [model, d, stepOrder] as const)),
      ),
    )(
      'release food and light scent as the CPU reference does (%s model, scent decay %s, %s)',
      async (model, d, stepOrder) => {
        const [w, h] = [48, 32];
        const jones = model === 'jones';
        const settings: Settings = {
          ...defaultSettings(),
          layout: 'empty',
          model,
          scentDecay: jones ? 0.1 : d,
          lightStrength: 0.2,
          strains: [{ ...defaultStrain(0), decay: jones ? d : 0.1 }],
          stepOrder,
        };
        const sim = await build(settings, w, h, 1);
        sim.paint([
          { kind: 'food', from: [12, 10], to: [12, 10], radius: 3.5 },
          { kind: 'light', from: [34, 20], to: [38, 22], radius: 2.5 },
        ]);
        const env = await sim.readEnv();
        let cpu = new Float64Array(w * h * 2);
        for (let k = 0; k < 30; k++) cpu = scentStep(cpu, env, [w, h], settings);
        sim.run(30);
        const scent = await sim.readScent();
        expect(maxRelError(scent, cpu)).toBeLessThan(1e-4);
        expect(Math.max(...Array.from(scent).filter((_, i) => i % 2 === 1))).toBeGreaterThan(1);
      },
    );

    // Food on every cell: no gradient, so the scent follows s′ = (1 − d) · s + source exactly (moving first, ADR 0027),
    // with or without the blur, which runs here not at all, so that no rounding of the 3 × 3 sums adds up over 1200
    // steps. At decay 0.1 the extended model releases the bytes of the Jones model; at every decay it tends to the
    // plateau of decay 0.1.
    it('keep the plateau of a large food at every scent decay in the extended model, moving first', async () => {
      const [w, h] = [16, 16];
      const steps = 1200;
      const env = new Uint8Array(w * h * 4);
      for (let c = 0; c < w * h; c++) env[c * 4 + 1] = 255;
      const run = async (patch: Partial<Settings>) => {
        const s: Settings = { ...defaultSettings(), layout: 'empty', diffusion: 0, stepOrder: 'move-first', ...patch };
        const sim = await build(s, w, h, 1);
        sim.writeEnv(env);
        sim.run(steps);
        return sim.readScent();
      };
      expect(await run({ model: 'extended' })).toEqual(await run({ model: 'jones' }));
      const plateau = (255 * 0.05) / 0.1;
      for (const d of [0.1, 0.01, 0.001]) {
        const keep = 1 - d;
        const source = 255 * 0.05 * emissionScale(d, 'move-first');
        expect(source / d / plateau, `plateau at ${d}`).toBeCloseTo(1, 12);
        const expected = (source * (1 - keep ** steps)) / d;
        const scent = await run({ model: 'extended', scentDecay: d });
        for (let c = 0; c < w * h; c++) expect(Math.abs((scent[c * 2] ?? 0) / expected - 1), `${d}`).toBeLessThan(1e-4);
      }
    }, 120_000); // Up to 25.5 s on SwiftShader in CI (#28): 120 s keeps it under a quarter (ADR 0010).

    // Sensing first, the sources enter before the decay, s′ = (1 − d) · (s + source), and the textures hold the map
    // after the diffusion, which the agents sense. Its factor keeps that plateau, 255 · 0.05 · 9, at every decay.
    it('keep the plateau of a large food at every scent decay in the extended model, sensing first', async () => {
      const [w, h] = [16, 16];
      const steps = 1200;
      const env = new Uint8Array(w * h * 4);
      for (let c = 0; c < w * h; c++) env[c * 4 + 1] = 255;
      const run = async (patch: Partial<Settings>) => {
        const s: Settings = { ...defaultSettings(), layout: 'empty', diffusion: 0, stepOrder: 'sense-first', ...patch };
        const sim = await build(s, w, h, 1);
        sim.writeEnv(env);
        sim.run(steps);
        return sim.readScent();
      };
      for (const d of [0.1, 0.01, 0.001]) {
        const keep = 1 - d;
        const source = 255 * 0.05 * emissionScale(d, 'sense-first');
        expect((source * keep) / d / (255 * 0.05 * 9), `plateau at ${d}`).toBeCloseTo(1, 12);
        const expected = (source * keep * (1 - keep ** steps)) / d;
        const scent = await run({ model: 'extended', scentDecay: d });
        for (let c = 0; c < w * h; c++) expect(Math.abs((scent[c * 2] ?? 0) / expected - 1), `${d}`).toBeLessThan(1e-4);
      }
    }, 120_000);

    // Agents near and on food: a food cell releases `coveredFoodFactor` of its scent while the 3 × 3 window around it
    // holds an alive agent after the step's moves (Adamatzky and Jones 2010, ADR 0022). With and without the rule of
    // one agent per cell, with 1 and 2 blur passes. Food lies across both seams of the periodic grid, light lies on
    // food, and shrinkage leaves dead agents: the references with an unwrapped window, with dead agents and with
    // covered light are each far off, so a pass that did any of these would fail.
    it.each(
      [false, true].flatMap((collisions) =>
        [1, 2].flatMap((diffusion) => STEP_ORDERS.map((stepOrder) => [collisions, diffusion, stepOrder] as const)),
      ),
    )(
      'release the covered-food factor of the scent where an agent covers it (collisions %s, diffusion %s, %s)',
      async (collisions, diffusion, stepOrder) => {
        const [w, h] = [64, 48];
        // Two blur passes with the factor of Jones and Adamatzky 2014 and the extended model at decay 0.003 (g ≠ 1),
        // one with the default of 2010.
        const coveredFoodFactor = diffusion === 2 ? 0.01 : 0.001;
        const settings: Settings = {
          ...defaultSettings(),
          seed: 5,
          density: 0.08,
          collisions,
          diffusion,
          shrink: 0.02,
          lightStrength: 0.2,
          scentDecay: diffusion === 2 ? 0.003 : 0.1,
          coveredFood: true,
          coveredFoodFactor,
          // Agents that ignore light also cover the lit food.
          strains: [{ ...defaultStrain(0), light: 0 }],
          stepOrder,
        };
        const sim = await build(settings, w, h, Math.round(0.08 * w * h));
        sim.paint([
          { kind: 'food', from: [6, 6], to: [58, 40], radius: 3 },
          { kind: 'food', from: [6, 40], to: [58, 6], radius: 1.5 },
          { kind: 'food', from: [0.5, 4], to: [0.5, 44], radius: 2.5 }, // across the x seam
          { kind: 'food', from: [8, 0.5], to: [56, 0.5], radius: 2 }, // across the y seam
          { kind: 'light', from: [6, 6], to: [58, 40], radius: 2 }, // on the first food stroke
        ]);
        sim.reset();
        sim.run(20);
        const env = await sim.readEnv();
        const before = Float64Array.from(await sim.readScent());
        sim.run(1);
        const after = await sim.readScent();
        const agents = await sim.readAgents();
        const [alive, dead] = [new Uint8Array(w * h), new Uint8Array(w * h)];
        for (const a of agents) ((a.bits & 4) !== 0 ? alive : dead)[Math.floor(a.y) * w + Math.floor(a.x)] = 1;
        const windowOf = (held: (c: number) => boolean, wrap: boolean) => (c: number) => {
          const [x, y] = [c % w, Math.floor(c / w)];
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const [nx, ny] = [x + dx, y + dy];
              if (!wrap && (nx < 0 || ny < 0 || nx >= w || ny >= h)) continue;
              if (held(((ny + h) % h) * w + ((nx + w) % w))) return true;
            }
          return false;
        };
        const coveredAt = windowOf((c) => alive[c] === 1, true);
        const cpu = scentStep(before, env, [w, h], settings, coveredAt);
        expect(maxRelError(after, cpu)).toBeLessThan(1e-4);
        // Some food is covered and some is not: the reference without the rule is far off.
        const foodCells = Array.from({ length: w * h }, (_, c) => c).filter((c) => (env[c * 4 + 1] ?? 0) > 0);
        const covered = foodCells.filter(coveredAt).length;
        expect(covered).toBeGreaterThan(10);
        expect(foodCells.length - covered).toBeGreaterThan(10);
        const far = (other: Float64Array) => {
          expect(maxRelError(after, other)).toBeGreaterThan(1e-3);
        };
        far(scentStep(before, env, [w, h], { ...settings, coveredFood: false }));
        // The window wraps at the seams: some food cells are covered only through a seam.
        const unwrapped = windowOf((c) => alive[c] === 1, false);
        expect(foodCells.filter((c) => coveredAt(c) !== unwrapped(c)).length).toBeGreaterThan(0);
        far(scentStep(before, env, [w, h], settings, unwrapped));
        // Dead agents cover nothing.
        const withDead = windowOf((c) => alive[c] === 1 || dead[c] === 1, true);
        expect(foodCells.filter((c) => coveredAt(c) !== withDead(c)).length).toBeGreaterThan(0);
        far(scentStep(before, env, [w, h], settings, withDead));
        // Light keeps its full source on covered food.
        expect(foodCells.filter((c) => coveredAt(c) && (env[c * 4 + 2] ?? 0) > 0).length).toBeGreaterThan(0);
        far(scentStep(before, env, [w, h], settings, coveredAt, true));
      },
      // Up to 3.9 s on SwiftShader on an M3 Pro, 15.6 s at the four times of CI: 120 s keeps it under a quarter (ADR 0010).
      120_000,
    );

    // WebGL2 without float blending counts the deposits that cover a food in another way (gl/sim.ts).
    it.runIf(kind === 'webgl2')(
      'release the covered-food factor of the scent where an agent covers it without float blending',
      async () => {
        const g = plainGl;
        if (!g) throw new Error('no WebGL2 context');
        const [w, h] = [64, 48];
        const settings = { ...defaultSettings(), seed: 5, density: 0.08, diffusion: 1, coveredFood: true };
        const make = (cover: boolean) => {
          const sim = new GlSim(
            g.gl,
            g.shipped,
            { ...settings, coveredFood: cover },
            w,
            h,
            Math.round(0.08 * w * h),
            false,
          );
          live.push(sim);
          sim.paint([{ kind: 'food', from: [6, 6], to: [58, 40], radius: 3 }]);
          sim.reset();
          sim.run(20);
          return sim;
        };
        const sim = make(true);
        const env = await sim.readEnv();
        const before = Float64Array.from(await sim.readScent());
        sim.run(1);
        const held = new Uint8Array(w * h);
        for (const a of await sim.readAgents()) if (a.bits & 4) held[Math.floor(a.y) * w + Math.floor(a.x)] = 1;
        const coveredAt = (c: number) => {
          const [x, y] = [c % w, Math.floor(c / w)];
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) if (held[((y + dy + h) % h) * w + ((x + dx + w) % w)]) return true;
          return false;
        };
        expect(maxRelError(await sim.readScent(), scentStep(before, env, [w, h], settings, coveredAt))).toBeLessThan(
          1e-4,
        );
      },
    );

    // PCG and the random stream of agents.wgsl, for the random turn of an agent whose front sensor is weakest.
    const pcg = (v: number) => {
      const state = (Math.imul(v >>> 0, 747796405) + 2891336453) >>> 0;
      const word = Math.imul(((state >>> ((state >>> 28) + 4)) ^ state) >>> 0, 277803737) >>> 0;
      return ((word >>> 22) ^ word) >>> 0;
    };
    const firstDraw = (id: number, step: number, seed: number) => {
      const s = pcg((id ^ pcg((step ^ pcg((seed ^ 0) >>> 0)) >>> 0)) >>> 0);
      return (pcg(s) >>> 8) / 16777216;
    };

    // Two strains with weights on both trails, on a random trail: every agent's turn in one step against the CPU
    // reference of sense() and steer() with t / (1 + t / K) per lane. Agents whose sensors lie within 1e-3 of a cell
    // edge or whose two strongest sensors differ by less than 1e-4 are left out: float rounding could decide them.
    // With a wall painted, the passes whose sensors check for walls (SENSE_WALLS) saturate too; agents near the wall
    // are left out, so no sensor of the rest meets it.
    it.each([false, true].flatMap((collisions) => [false, true].map((walls) => [collisions, walls] as const)))(
      'saturate the trail per lane as the CPU reference does (collisions %s, walls %s)',
      async (collisions, walls) => {
        const [w, h] = [64, 64];
        const K = 120;
        const RA = 30;
        const strains = [
          { ...defaultStrain(0, 2), sensorAngle: 40, rotationAngle: RA, sensorOffset: 7, attraction: [1, 0.6, 0, 0] },
          { ...defaultStrain(1, 2), sensorAngle: 40, rotationAngle: RA, sensorOffset: 7, attraction: [-0.5, 1, 0, 0] },
        ];
        const n = 400;
        // Collisions are switched on after the agents are written: the switch builds the occupancy from them.
        const settings = {
          ...defaultSettings(),
          seed: 11,
          layout: 'empty' as const,
          density: n / (w * h),
          model: 'extended' as const,
          trailSaturation: K,
          strains,
        };
        const sim = await build(settings, w, h, n);
        pastFirstStep(sim);
        const wall = { x: 30, y: 30, r: 2 };
        if (walls) sim.paint([{ kind: 'wall', from: [wall.x, wall.y], to: [wall.x, wall.y], radius: wall.r }]);
        let r = 99;
        const rnd = () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
        const trail = Float32Array.from({ length: w * h * 4 }, (_, i) =>
          i % 4 < 2 ? Math.fround(1 + 2000 * rnd() ** 2) : 0,
        );
        sim.writeTrail(trail);
        const placed = Array.from({ length: n }, (_, i) => ({
          x: Math.floor(rnd() * w) + 0.5,
          y: Math.floor(rnd() * h) + 0.5,
          heading: Math.fround(rnd() * 2 * Math.PI),
          bits: 4 | (i % 2),
        }));
        // At most one agent per cell, so that no claim fails for lack of a free cell.
        const taken = new Set<number>();
        const agents = placed.filter((a) => {
          const c = Math.floor(a.y) * w + Math.floor(a.x);
          return taken.has(c) ? false : (taken.add(c), true);
        });
        agents.forEach((a, i) => {
          sim.writeAgent(i, a);
        });
        if (collisions) sim.update({ ...settings, collisions: true });
        sim.run(1);
        const after = await sim.readAgents();
        const DEG = Math.PI / 180;
        const sat = (t: number) => t / (1 + t / K);
        let checked = 0;
        let changedByK = 0;
        agents.forEach((a, i) => {
          const st = strains[a.bits & 1];
          const b = after[i];
          if (!st || !b) return;
          // In collision mode a blocked agent takes a random heading: only agents that moved show their turn.
          if (collisions && b.x === a.x && b.y === a.y) return;
          if (walls && Math.hypot(a.x - wall.x, a.y - wall.y) < wall.r + st.sensorOffset + 3) return;
          const near = { edge: false };
          const read = (angle: number, saturate: boolean) => {
            const [px, py] = [a.x + st.sensorOffset * Math.cos(angle), a.y + st.sensorOffset * Math.sin(angle)];
            const [fx, fy] = [px - Math.floor(px), py - Math.floor(py)];
            if (Math.min(fx, 1 - fx, fy, 1 - fy) < 1e-3) near.edge = true;
            const c = (((Math.floor(py) % h) + h) % h) * w + (((Math.floor(px) % w) + w) % w);
            let v = 0;
            for (let k = 0; k < 2; k++) {
              const t = trail[c * 4 + k] ?? 0;
              v += (saturate ? sat(t) : t) * (st.attraction[k] ?? 0);
            }
            return v;
          };
          const turn = (saturate: boolean) => {
            const sa = st.sensorAngle * DEG;
            const [f, l, rr] = [
              read(a.heading, saturate),
              read(a.heading - sa, saturate),
              read(a.heading + sa, saturate),
            ];
            const gap = Math.min(Math.abs(f - l), Math.abs(f - rr), Math.abs(l - rr));
            const close = gap / Math.max(1, Math.abs(f), Math.abs(l), Math.abs(rr)) < 1e-4;
            if (f > l && f > rr) return { by: 0, close };
            if (f < l && f < rr) return { by: firstDraw(i, 1, settings.seed) < 0.5 ? RA : -RA, close };
            return { by: l < rr ? RA : rr < l ? -RA : 0, close };
          };
          const withK = turn(true);
          const withoutK = turn(false);
          if (near.edge || withK.close) return;
          checked++;
          if (withK.by !== withoutK.by) changedByK++;
          const expected = a.heading + withK.by * DEG;
          const diff = Math.abs(((b.heading - expected + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
          expect(diff, `agent ${i}`).toBeLessThan(1e-4);
        });
        expect(checked).toBeGreaterThan(0.4 * agents.length);
        expect(changedByK).toBeGreaterThan(0.1 * checked);
      },
    );
  });

  describe('environment', () => {
    it('paints food, light and walls, and erases them', async () => {
      const sim = await make({ layout: 'empty' }, 64, 64, 1);
      sim.paint([{ kind: 'food', from: [10, 10], to: [20, 10], radius: 3 }]);
      sim.paint([{ kind: 'light', from: [40, 40], to: [40, 40], radius: 6 }]);
      sim.paint([{ kind: 'wall', from: [10, 50], to: [50, 50], radius: 1.5 }]);
      const env = await sim.readEnv();
      const at = (x: number, y: number, ch: number) => env[(y * 64 + x) * 4 + ch] ?? 0;
      expect(at(15, 10, 1)).toBe(255); // food
      expect(at(40, 40, 2)).toBeGreaterThan(200); // light, soft edge
      expect(at(30, 50, 0)).toBe(255); // wall
      expect(at(5, 30, 1) + at(5, 30, 0)).toBe(0);
      sim.paint([{ kind: 'erase', from: [15, 10], to: [15, 10], radius: 2 }]);
      expect((await sim.readEnv())[(10 * 64 + 15) * 4 + 1]).toBe(0);
    });

    /** Bytes that differ from the CPU reference (light, a soft edge rounded to 8 bits from float32, by more than 1). */
    function unlike(env: Uint8Array, ref: Uint8Array) {
      const wrong: string[] = [];
      for (let i = 0; i < ref.length; i++) {
        const tolerance = i % 4 === 2 ? 1 : 0;
        if (Math.abs((env[i] ?? 0) - (ref[i] ?? 0)) > tolerance)
          wrong.push(`cell ${Math.floor(i / 4)} byte ${i % 4}: ${env[i] ?? '-'} ≠ ${ref[i] ?? '-'}`);
      }
      return wrong;
    }

    // The engine tests in Node paint with this CPU reference (engine-env.test.ts), so it must match both shaders.
    // WebGL2 scissors each stroke to its cells (brush.ts): the strokes cross the edges of the grid. One call with
    // every stroke must paint what one call per stroke paints.
    it('paints like the CPU reference, across the edges and under each stroke’s own boundary', async () => {
      const [w, h] = [48, 32];
      const strokes: Stroke[] = [
        { kind: 'wall', from: [2.31, 3.13], to: [40.72, 29.41], radius: 0.75 },
        { kind: 'food', from: [46.63, 16.21], to: [46.63, 16.21], radius: 3.33, boundary: 'wrap' }, // wraps to x = 0
        { kind: 'light', from: [24.23, 1.17], to: [30.41, 1.17], radius: 5.23, boundary: 'wrap' }, // and to the bottom
        { kind: 'food', from: [0.37, 0.41], to: [0.37, 0.41], radius: 4.11, boundary: 'wrap' }, // into all four corners
        { kind: 'erase', from: [20.13, 15.37], to: [22.61, 17.93], radius: 1.91 },
        { kind: 'food', from: [5.43, 30.61], to: [9.37, 30.61], radius: 4.27 }, // clipped by the box
        { kind: 'wall', from: [30.23, 20.31], to: [44.17, 9.23], radius: 2.21, boundary: 'dish' },
      ];
      const ref = new Uint8Array(w * h * 4);
      const margin = { min: Infinity };
      for (const s of strokes) paintReference(ref, w, h, s, 'box', margin);
      // No cell centre within 0.001 cells of a brush edge, where float32 could round it the other way.
      expect(margin.min).toBeGreaterThan(1e-3);
      const one = await make({ layout: 'empty', boundary: 'box' }, w, h, 1);
      for (const s of strokes) one.paint([s]);
      const all = await make({ layout: 'empty', boundary: 'box' }, w, h, 1);
      all.paint(strokes);
      for (const sim of [one, all]) {
        const env = await sim.readEnv();
        expect(unlike(env, ref)).toEqual([]);
        // The strokes reach every corner and both sides of the wrap seam.
        for (const c of [0, w - 1, (h - 1) * w, h * w - 1]) expect(env[c * 4 + 1], `corner cell ${c}`).toBe(255);
      }
    });

    // A view zoomed out over a periodic grid shows many copies of it, and a fast drag there gives a stroke longer
    // than the grid; a stroke mapped from a coarse grid to a fine one can be a brush larger than the grid. Both
    // passes paint them as segments (brush.ts paintSegments), WebGPU over a box of at most one grid (paintBox).
    it.each([
      [
        'far copies and strokes longer than the grid',
        [
          { kind: 'food', from: [-2 * 64 + 10.31, 20.73], to: [-2 * 64 + 13.17, 21.41], radius: 3.34 }, // two periods left
          { kind: 'food', from: [40.23, 3 * 48 + 5.43], to: [40.23, 3 * 48 + 5.43], radius: 2.71 }, // three periods down
          { kind: 'wall', from: [-70.31, 10.63], to: [140.77, -60.41], radius: 0.98 }, // over three periods
          { kind: 'light', from: [5.31, 40.37], to: [5.31, 40.37], radius: 41.22 }, // wider than the grid
          { kind: 'erase', from: [-20.17, 30.29], to: [100.43, 31.61], radius: 2.21 }, // longer than the grid
          { kind: 'food', from: [33.11, 2.37], to: [-90.71, 8.13], radius: 1.28, boundary: 'box' }, // cut by the box
        ],
      ],
      [
        'brushes larger than a closed arena',
        [
          { kind: 'light', from: [20.17, 25.41], to: [20.17, 25.41], radius: 300.29, boundary: 'dish' },
          { kind: 'food', from: [10.29, 10.37], to: [70.29, 10.37], radius: 130.43, boundary: 'box' },
          { kind: 'erase', from: [-500, 5.5], to: [500, 5.5], radius: 2.21, boundary: 'box' },
        ],
      ],
    ] satisfies [string, Stroke[]][])('paints %s like the CPU reference', async (_, strokes) => {
      const [w, h] = [64, 48];
      const ref = new Uint8Array(w * h * 4);
      const margin = { min: Infinity };
      for (const s of strokes) paintReference(ref, w, h, s, 'wrap', margin);
      expect(margin.min).toBeGreaterThan(1e-3);
      for (const split of [false, true]) {
        const sim = await make({ layout: 'empty' }, w, h, 1);
        if (split) for (const s of strokes) sim.paint([s]);
        else sim.paint(strokes);
        expect(unlike(await sim.readEnv(), ref), split ? 'one call per stroke' : 'one call').toEqual([]);
      }
    });

    // WebGPU paints 4096 strokes per submission: 5000 strokes cross that edge. Strokes that pass a cell centre
    // within float32 rounding of their edge are drawn again.
    it('paints 5000 strokes in one call like the CPU reference', async () => {
      const [w, h] = [64, 48];
      let seed = 3;
      const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
      const kinds = ['food', 'wall', 'light', 'erase'] as const;
      const ref = new Uint8Array(w * h * 4);
      const strokes: Stroke[] = [];
      while (strokes.length < 5000) {
        const [x, y] = [rnd() * w, rnd() * h];
        const kind = kinds[strokes.length % 4] ?? 'food';
        const s: Stroke = { kind, from: [x, y], to: [x + 2 * rnd(), y + 2 * rnd()], radius: 0.75 + 2 * rnd() };
        const margin = { min: Infinity };
        paintReference(new Uint8Array(w * h * 4), w, h, s, 'wrap', margin);
        if (margin.min < 1e-3) continue;
        paintReference(ref, w, h, s, 'wrap');
        strokes.push(s);
      }
      const sim = await make({ layout: 'empty' }, w, h, 1);
      sim.paint(strokes);
      expect(unlike(await sim.readEnv(), ref)).toEqual([]);
    }, 120_000);

    // One threshold in every shader that reads walls (isWall in common.wgsl and common.glsl): a wall byte of
    // 128 or more. Row 2 + k holds wall byte BYTES[k] in columns 11 to 20.
    describe('wall bytes from 128 on are walls', () => {
      const BYTES = [0, 1, 64, 127, 128, 129, 200, 255];
      const [w, h] = [32, 16];
      const env = new Uint8Array(w * h * 4);
      BYTES.forEach((b, k) => {
        for (let x = 11; x <= 20; x++) env[((2 + k) * w + x) * 4] = b;
      });
      const wall = BYTES.map((b) => b >= 128);

      it('for moves', async () => {
        // All three sensors on the next cell: they read the same value, so the agent keeps its heading.
        const strains = [{ ...defaultStrain(0), sensorAngle: 0, sensorOffset: 1 }];
        const sim = await make({ layout: 'empty', strains }, w, h, BYTES.length);
        sim.writeEnv(env);
        BYTES.forEach((_, k) => {
          sim.writeAgent(k, { x: 10.5, y: 2.5 + k, heading: 0, bits: 4 });
        });
        sim.run(1);
        expect((await sim.readAgents()).map((a) => Math.floor(a.x) === 10)).toEqual(wall);
      });

      // A wall cell takes no source in either model, and in the extended model it is a sink that holds no trail; in
      // the Jones model the trail diffuses into it (ADR 0027).
      it.each(MODELS)('for diffusion (%s model)', async (model) => {
        // Moving first, the first step's sources stay in their cells (sensing first they diffuse at once: the
        // boundaries test checks that order).
        const settings = {
          layout: 'empty' as const,
          model,
          collisions: model === 'jones',
          stepOrder: 'move-first' as const,
        };
        const sim = await make(settings, w, h, 1);
        const food = env.slice();
        for (let c = 0; c < w * h; c++) food[c * 4 + 1] = 255;
        sim.writeEnv(food);
        // The first step adds the sources to a map of zeros; the next one diffuses a trail of ones.
        sim.run(1);
        const scent = await sim.readScent();
        sim.writeTrail(new Float32Array(w * h * 4).fill(1));
        sim.run(1);
        const trail = await sim.readTrail();
        const kinds = BYTES.map((_, k) => {
          const c = (2 + k) * w + 15;
          const source = (scent[c * 2] ?? 0) > 0;
          const t = trail[c * 4] ?? 0;
          return `${source ? 'source' : 'none'} ${t > 0 ? 'trail' : 'no trail'}`;
        });
        expect(kinds).toEqual(
          wall.map((x) => (x ? `none ${model === 'jones' ? 'trail' : 'no trail'}` : 'source trail')),
        );
      });

      it('for start positions', async () => {
        const sim = await make({ layout: 'mixed', density: 8 }, w, h, 8 * w * h);
        sim.writeEnv(env);
        sim.reset();
        const inRow = BYTES.map(() => 0);
        for (const a of await sim.readAgents()) {
          const [x, y] = [Math.floor(a.x), Math.floor(a.y)];
          if (a.bits & 4 && x >= 11 && x <= 20 && y >= 2 && y < 2 + BYTES.length)
            inRow[y - 2] = (inRow[y - 2] ?? 0) + 1;
        }
        // 80 agents per row on average; none in a wall.
        expect(inRow.map((n) => n > 20)).toEqual(wall.map((x) => !x));
        expect(inRow.filter((_, k) => wall[k])).toEqual([0, 0, 0, 0]);
      });
    });
  });

  // The renderer's outlines (paint.wgsl `outline`, gl/glsl/shape.frag, ADR 0009): signed distances that the
  // simulation never reads. At every cell centre they must agree with `env`, which the simulation reads.
  describe('outline distances for the renderer', () => {
    const [W, H] = [64, 48];
    // Overlapping strokes, walls over food, light under a wall, two erasers, and strokes across the edges
    // and a corner of the grid.
    const strokes: Stroke[] = [
      { kind: 'wall', from: [6, 6], to: [50, 9], radius: 2.56 },
      { kind: 'food', from: [16, 8], to: [24, 16], radius: 5.2 },
      { kind: 'wall', from: [20, 2], to: [21, 34], radius: 1.7 },
      { kind: 'food', from: [1, 26], to: [1, 26], radius: 6 },
      { kind: 'food', from: [W - 3, 30], to: [W + 2, 31], radius: 3.3 },
      { kind: 'light', from: [40, 30], to: [40, 30], radius: 7 },
      { kind: 'erase', from: [18, 12], to: [22, 14], radius: 3.1 },
      { kind: 'wall', from: [W - 4, H - 3], to: [W + 3, H + 2], radius: 2 },
      { kind: 'food', from: [30, H - 1], to: [34, H - 1], radius: 2.2 },
      { kind: 'erase', from: [3, 26], to: [3, 26], radius: 2.4 },
      { kind: 'light', from: [8, 40], to: [12, 44], radius: 5 },
      { kind: 'wall', from: [36, 28], to: [44, 32], radius: 1.1 },
    ];

    /** Cells the simulation has: every cell of a periodic grid or a box, the cells inside the dish (common.wgsl). */
    const inArena = (boundary: string, w: number, h: number, x: number, y: number) =>
      boundary !== 'dish' || Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) <= dishRadius(w, h);

    /** Index of a cell of the arena (wrapped on the periodic grid), or −1, as common.wgsl `cellAt`. */
    const cellAt = (boundary: string, w: number, h: number, x: number, y: number) => {
      if (boundary === 'wrap') return (((y % h) + h) % h) * w + (((x % w) + w) % w);
      if (x < 0 || y < 0 || x >= w || y >= h || !inArena(boundary, w, h, x, y)) return -1;
      return y * w + x;
    };

    /** The drop shadow byte of a cell from a wall test per cell index (paint.wgsl `shadowByte`). */
    function shadowByte(isWall: (i: number) => boolean, boundary: string, w: number, h: number, x: number, y: number) {
      const [sx, sy] = [x + 0.5 - 1.08, y + 0.5 - 1.44];
      const [kx, ky] = [Math.floor(sx), Math.floor(sy)];
      let [sum, all] = [0, 0];
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const weight = Math.max(1 - Math.hypot(kx + dx + 0.5 - sx, ky + dy + 0.5 - sy) / 1.5, 0);
          all += weight;
          const c = cellAt(boundary, w, h, kx + dx, ky + dy);
          if (c >= 0 && isWall(c)) sum += weight;
        }
      return Math.round((sum / all) * 255);
    }

    /**
     * Cells whose outline bytes disagree with `env`: wall or food on the other side, another light, or a drop
     * shadow other than the one of its walls. Cells outside the arena keep their bytes, which are 0 in a new
     * simulation, unless strokes under another boundary painted there (`outside` false: not checked).
     */
    async function disagreements(sim: Sim, boundary: string, outside = true) {
      const [env, shape] = [await sim.readEnv(), await sim.readShape()];
      const { width: w, height: h } = sim;
      const isWall = (i: number) => (env[i * 4] ?? 0) >= 128;
      const wrong: string[] = [];
      const cells = [0, 0];
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          if (!inArena(boundary, w, h, x, y)) {
            if (outside && shape.subarray(i, i + 4).some((v) => v !== 0)) wrong.push(`outside the arena at ${x},${y}`);
            continue;
          }
          const shadow = shadowByte(isWall, boundary, w, h, x, y);
          if (Math.abs((shape[i + 3] ?? 0) - shadow) > 1)
            wrong.push(`shadow at ${x},${y}: ${shape[i + 3]}, not ${shadow}`);
          for (const ch of [0, 1]) {
            const painted = (env[i + ch] ?? 0) >= 128;
            if (painted) cells[ch] = (cells[ch] ?? 0) + 1;
            if (painted !== (shape[i + ch] ?? 0) >= 128)
              wrong.push(`${ch ? 'food' : 'wall'} at ${x},${y}: env ${env[i + ch]}, outline ${shape[i + ch]}`);
          }
          if (shape[i + 2] !== env[i + 2]) wrong.push(`light at ${x},${y}: env ${env[i + 2]}, outline ${shape[i + 2]}`);
        }
      return { wrong, walls: cells[0] ?? 0, food: cells[1] ?? 0 };
    }

    it.each(BOUNDARIES)('agree with the environment at every cell centre (%s)', async (boundary) => {
      const sim = await make({ layout: 'empty', boundary }, W, H, 1);
      for (const stroke of strokes) sim.paint([stroke]);
      const { wrong, walls, food } = await disagreements(sim, boundary);
      expect(wrong).toEqual([]);
      expect(walls).toBeGreaterThan(80);
      expect(food).toBeGreaterThan(80);
    });

    // On WebGPU the brush pass visits a cell twice when its box is wider than the periodic grid.
    it('agree under brushes larger than a small periodic grid', async () => {
      const sim = await make({ layout: 'empty' }, 24, 16, 1);
      sim.paint([{ kind: 'light', from: [5, 5], to: [30, 9], radius: 20 }]);
      sim.paint([{ kind: 'food', from: [3, 3], to: [40, 3], radius: 6.5 }]);
      sim.paint([{ kind: 'wall', from: [-10, 12], to: [50, 12.4], radius: 1.3 }]);
      sim.paint([{ kind: 'erase', from: [12, 8], to: [14, 9], radius: 4.4 }]);
      const { wrong, walls, food } = await disagreements(sim, 'wrap');
      expect(wrong).toEqual([]);
      expect(walls).toBeGreaterThan(20);
      expect(food).toBeGreaterThan(20);
    });

    // The outline bytes on the CPU: outlineModel() in outline-reference.ts.
    it.each(BOUNDARIES)('hold the distances of all strokes, as unions and subtractions (%s)', async (boundary) => {
      const sim = await make({ layout: 'empty', boundary }, W, H, 1);
      for (const stroke of strokes) sim.paint([stroke]);
      const shape = await sim.readShape();
      const model = outlineModel(strokes, boundary, W, H);
      let worst = 0;
      for (let i = 0; i < W * H; i++)
        for (const ch of [0, 1]) worst = Math.max(worst, Math.abs((shape[i * 4 + ch] ?? 0) - (model[i * 2 + ch] ?? 0)));
      expect(worst).toBeLessThanOrEqual(1);
    });

    // Random strokes of every kind, also thin, across the edges and beside the rim: unions and subtractions next to
    // each other, so that holds come from every ring and direction. Strokes with a cell centre within 0.001 cells of
    // the brush edge are left out, where float32 could paint it the other way.
    it.each(BOUNDARIES)('hold the distances of random strokes as the CPU model does (%s)', async (boundary) => {
      const [w, h] = [64, 48];
      let state = 17;
      const rnd = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
      const kinds = ['food', 'wall', 'erase', 'food', 'wall', 'light'] as const;
      const list: Stroke[] = [];
      while (list.length < 160) {
        const [x, y] = [-6 + (w + 12) * rnd(), -6 + (h + 12) * rnd()];
        const a = 2 * Math.PI * rnd();
        const length = 6 * rnd();
        const s: Stroke = {
          kind: kinds[Math.floor(rnd() * kinds.length)] ?? 'food',
          from: [x, y],
          to: [x + length * Math.cos(a), y + length * Math.sin(a)],
          radius: 0.75 + 6 * rnd() ** 2,
        };
        const margin = { min: Infinity };
        paintReference(new Uint8Array(w * h * 4), w, h, s, boundary, margin);
        if (margin.min >= 1e-3) list.push(s);
      }
      const sim = await make({ layout: 'empty', boundary }, w, h, 1);
      sim.paint(list);
      const shape = await sim.readShape();
      const model = outlineModel(list, boundary, w, h);
      const wrong: string[] = [];
      for (let i = 0; i < w * h; i++)
        for (const ch of [0, 1]) {
          const [gpu, cpu] = [shape[i * 4 + ch] ?? 0, model[i * 2 + ch] ?? 0];
          if (Math.abs(gpu - cpu) > 1) wrong.push(`layer ${ch} at ${i % w},${Math.floor(i / w)}: ${gpu}, not ${cpu}`);
        }
      expect(wrong).toEqual([]);
    });

    // Erasers wide enough that whole workgroups of the outline pass lie deep inside them (paint.wgsl `eraserCore`):
    // those write 0 without reading `env`. Food over the whole grid, so that every byte near the erasers' edges is
    // above 0, walls with their shadows, light, and erasers across the edges, in rounds on fresh food.
    it.each(BOUNDARIES)('hold the distances under wide erasers as the CPU model does (%s)', async (boundary) => {
      const [w, h] = [96, 64];
      let state = 29;
      const rnd = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
      const wrong: string[] = [];
      let erasers = 0;
      for (let round = 0; round < 8; round++) {
        const list: Stroke[] = [{ kind: 'food', from: [0.31, 0.37], to: [95.63, 63.71], radius: 60.17 }];
        for (let i = 0; i < 9; i++) {
          const [x, y, a] = [rnd() * w, rnd() * h, 2 * Math.PI * rnd()];
          const kind = i % 3 === 2 ? 'light' : 'wall';
          list.push({ kind, from: [x, y], to: [x + 30 * Math.cos(a), y + 30 * Math.sin(a)], radius: 1 + 4 * rnd() });
        }
        for (let i = 0; i < 2; i++) {
          const [x, y] = [rnd() * w - 10, rnd() * h - 10];
          list.push({ kind: 'erase', from: [x, y], to: [x + 20 * rnd(), y + 20 * rnd()], radius: 18 + 16 * rnd() });
        }
        // Without strokes that pass a cell centre within 0.001 cells of their edge, where float32 could round it.
        const kept = list.filter((s) => {
          const margin = { min: Infinity };
          paintReference(new Uint8Array(w * h * 4), w, h, s, boundary, margin);
          return margin.min >= 1e-3;
        });
        erasers += kept.filter((s) => s.kind === 'erase').length;
        const sim = await make({ layout: 'empty', boundary }, w, h, 1);
        sim.paint(kept);
        const shape = await sim.readShape();
        const model = outlineModel(kept, boundary, w, h);
        for (let i = 0; i < w * h; i++)
          for (const ch of [0, 1]) {
            const [gpu, cpu] = [shape[i * 4 + ch] ?? 0, model[i * 2 + ch] ?? 0];
            if (Math.abs(gpu - cpu) > 1)
              wrong.push(`round ${round}, layer ${ch} at ${i % w},${Math.floor(i / w)}: ${gpu}, not ${cpu}`);
          }
        wrong.push(...(await disagreements(sim, boundary)).wrong.map((s) => `round ${round}: ${s}`));
      }
      expect(wrong).toEqual([]);
      expect(erasers).toBeGreaterThan(12);
    });

    // The nearest cell of a layer 5 cells away along a row, or along a column: an eraser takes the near cells, and
    // the byte between is held to that cell (paint.wgsl searches rows, then columns).
    it.each(BOUNDARIES)(
      'hold a byte to the cell of its layer 5 cells away along a row or a column (%s)',
      async (boundary) => {
        const found: string[] = [];
        for (const kind of ['food', 'wall'] as const)
          for (const [axis, near, far, probe] of [
            ['row', [20.5, 24.5], [32.5, 24.5], [25, 24]],
            ['column', [32.5, 12.5], [32.5, 24.5], [32, 17]],
          ] as const) {
            const sim = await make({ layout: 'empty', boundary }, W, H, 1);
            sim.paint([
              { kind, from: [...near], to: [...near], radius: 2.9 },
              { kind, from: [...far], to: [...far], radius: 2.9 },
              { kind: 'erase', from: [...near], to: [...near], radius: 4 },
            ]);
            const [env, shape] = [await sim.readEnv(), await sim.readShape()];
            const i = (probe[1] * W + probe[0]) * 4 + (kind === 'food' ? 1 : 0);
            // The byte of 3.5 cells outside the outline, as distanceByte(1.5 − 5).
            found.push(`${kind} ${axis}: env ${env[i]}, outline ${shape[i]}`);
          }
        expect(found).toEqual([
          'food row: env 0, outline 16',
          'food column: env 0, outline 16',
          'wall row: env 0, outline 16',
          'wall column: env 0, outline 16',
        ]);
      },
    );

    /** The byte that a cell may hold at most for a layer the environment does not hold there (paint.wgsl `holdByte`). */
    function holdBound(env: Uint8Array, boundary: string, w: number, h: number, x: number, y: number, ch: number) {
      const holds = (cx: number, cy: number) => {
        if (boundary === 'wrap') [cx, cy] = [((cx % w) + w) % w, ((cy % h) + h) % h];
        else if (cx < 0 || cy < 0 || cx >= w || cy >= h) return false;
        return (env[(cy * w + cx) * 4 + ch] ?? 0) >= 128;
      };
      for (let k = 1; k <= 5; k++)
        for (let dy = -k; dy <= k; dy++)
          for (let dx = -k; dx <= k; dx++)
            if (Math.max(Math.abs(dx), Math.abs(dy)) === k && holds(x + dx, y + dy))
              return Math.round((Math.min(1, Math.max(-1, (1.5 - k) / SHAPE_RANGE)) * 0.5 + 0.5) * 255);
      return 0;
    }

    /**
     * The byte that a cell may hold at least for a layer the environment does not hold there (paint.wgsl `floorByte`):
     * the byte of d cells outside, with the nearest cell of the layer in the arena d cells away.
     */
    function floorBound(env: Uint8Array, boundary: string, w: number, h: number, x: number, y: number, ch: number) {
      let near = Infinity;
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          const c = dx === 0 && dy === 0 ? -1 : cellAt(boundary, w, h, x + dx, y + dy);
          if (c >= 0 && (env[c * 4 + ch] ?? 0) >= 128) near = Math.min(near, Math.hypot(dx, dy));
        }
      return Math.round((Math.min(1, Math.max(-1, -near / SHAPE_RANGE)) * 0.5 + 0.5) * 255);
    }

    /** Bytes of arena cells without their layer that lie above the hold of `env` (holdBound()). */
    async function overHold(sim: Sim, boundary: string, label: string) {
      const [env, shape] = [await sim.readEnv(), await sim.readShape()];
      const { width: w, height: h } = sim;
      const wrong: string[] = [];
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          for (const ch of [0, 1]) {
            const i = (y * w + x) * 4 + ch;
            if (!inArena(boundary, w, h, x, y) || (env[i] ?? 0) >= 128) continue;
            const bound = holdBound(env, boundary, w, h, x, y, ch);
            if ((shape[i] ?? 0) > bound) wrong.push(`${label}, layer ${ch} at ${x},${y}: ${shape[i]} > ${bound}`);
          }
      return wrong;
    }

    // After erasers every byte that `env` does not hold stays within the hold of the cells of its layer near it: no
    // outline nearer than the cells of `env` allow. An eraser can take the last cells of a layer within 5 rings of a
    // byte that lies more than SHAPE_RANGE from its brush; it holds every byte of its outline box.
    it.each(BOUNDARIES)('hold every byte that erasers leave without its layer (%s)', async (boundary) => {
      const wrong: string[] = [];
      for (let seed = 1; seed <= 6; seed++) {
        let state = seed;
        const rnd = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
        const list: Stroke[] = [];
        for (let i = 0; i < 9; i++) {
          const kind = i % 3 === 2 ? 'wall' : 'food';
          list.push({ kind, from: [rnd() * W, rnd() * H], to: [rnd() * W, rnd() * H], radius: 1.5 + 4 * rnd() });
        }
        for (let i = 0; i < 30; i++) {
          const [x, y] = [rnd() * W, rnd() * H];
          list.push({ kind: 'erase', from: [x, y], to: [x + 3 * rnd(), y + 3 * rnd()], radius: 0.75 + 5 * rnd() });
        }
        // One call, which gives the bytes of one call per stroke (tests below) and is one submission on SwiftShader.
        const sim = await make({ layout: 'empty', boundary }, W, H, 1);
        sim.paint(list);
        wrong.push(...(await overHold(sim, boundary, `seed ${seed}`)));
      }
      expect(wrong).toEqual([]);
    });

    // Beside the edge of a box or the rim of the dish a stroke can pass near cells of the arena and paint none of
    // them: a fast drag that leaves a box at a shallow angle paints cells near where it leaves, and then runs on
    // outside. A union holds its bytes to the cells it paints, so it draws no line along the edge. Strokes along the
    // edges and the rim, some of them painting no cell at all.
    it.each(BOUNDARIES)('hold the bytes of unions beside the edges to the cells they paint (%s)', async (boundary) => {
      const [w, h] = [97, 61];
      let state = 7;
      const rnd = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
      const wrong: string[] = [];
      for (let round = 0; round < 4; round++) {
        const list: Stroke[] = [];
        for (let n = 0; n < 40; n++) {
          // Within 3 cells of an edge or the rim (start x, y and direction), along it at a shallow angle.
          const [t, off, side] = [rnd(), -3 + 6 * rnd(), Math.floor(rnd() * 4)];
          const [a, r] = [2 * Math.PI * t, dishRadius(w, h) + off];
          const sides: [number, number, number, number][] = [
            [t * w, off, 1, 0],
            [t * w, h + off, 1, 0],
            [off, t * h, 0, 1],
            [w + off, t * h, 0, 1],
          ];
          const [x, y, dx, dy]: [number, number, number, number] =
            boundary === 'dish'
              ? [w / 2 + r * Math.cos(a), h / 2 + r * Math.sin(a), -Math.sin(a), Math.cos(a)]
              : (sides[side] ?? [0, 0, 1, 0]);
          const [length, turn] = [5 + 60 * rnd(), (rnd() - 0.5) * 0.3];
          const [ux, uy] = [dx * Math.cos(turn) - dy * Math.sin(turn), dx * Math.sin(turn) + dy * Math.cos(turn)];
          list.push({
            kind: rnd() < 0.5 ? 'food' : 'wall',
            from: [x, y],
            to: [x + length * ux, y + length * uy],
            radius: 0.75 + 3 * rnd() ** 2,
          });
        }
        const sim = await make({ layout: 'empty', boundary }, w, h, 1);
        sim.paint(list);
        wrong.push(...(await overHold(sim, boundary, `round ${round}`)));
      }
      expect(wrong).toEqual([]);
    });

    // A stroke beside a box or the dish that paints no cell changes nothing on screen (ADR 0019): no byte of `env` and
    // no outline byte, also where its outline box reaches food and walls along the edge. A replay can map an edit
    // there on another grid. Food, walls and light along the edges first, then such strokes of every kind.
    it.each(['box', 'dish'] as const)(
      'change no outline byte with a stroke that paints no cell (%s)',
      async (boundary) => {
        const [w, h] = [97, 61];
        const [cx, cy, rim] = [w / 2, h / 2, dishRadius(w, h)];
        // A point at angle a, `out` cells outside the box edge or the dish rim (inside where negative).
        const at = (a: number, out: number): [number, number] => {
          if (boundary === 'dish') return [cx + (rim + out) * Math.cos(a), cy + (rim + out) * Math.sin(a)];
          const [dx, dy] = [Math.cos(a), Math.sin(a)];
          const t = Math.min(cx / Math.abs(dx || 1e-9), cy / Math.abs(dy || 1e-9));
          const [ex, ey] = [cx + t * dx, cy + t * dy];
          return Math.abs(ex - cx) >= cx - 1e-9 ? [ex + Math.sign(dx) * out, ey] : [ex, ey + Math.sign(dy) * out];
        };
        let state = 13;
        const rnd = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
        const base: Stroke[] = [];
        for (let k = 0; k < 24; k++) {
          const a = 2 * Math.PI * rnd();
          base.push({
            kind: (['food', 'wall', 'light'] as const)[k % 3] ?? 'food',
            from: at(a, -2),
            to: at(a + 0.1, -2),
            radius: 2 + 2 * rnd(),
          });
        }
        const quiet: Stroke[] = [];
        const kinds = ['food', 'wall', 'erase', 'light'] as const;
        while (quiet.length < 40) {
          const a = 2 * Math.PI * rnd();
          const s: Stroke = {
            kind: kinds[quiet.length % 4] ?? 'food',
            from: at(a, 0.3 + 2 * rnd()),
            to: at(a + 0.05 * rnd(), 0.3 + 2 * rnd()),
            radius: 0.75 + rnd(),
          };
          const margin = { min: Infinity };
          paintReference(new Uint8Array(w * h * 4), w, h, s, boundary, margin);
          // Paints no cell, by a margin, and still has an outline box in the grid.
          if (margin.min < 1e-2 || paintsCell(s, w, h, boundary) || !paintBox(s, w, h, false)) continue;
          quiet.push(s);
        }
        const sim = await make({ layout: 'empty', boundary }, w, h, 1);
        sim.paint(base);
        const [env, shape] = [await sim.readEnv(), await sim.readShape()];
        sim.paint(quiet);
        const [env2, shape2] = [await sim.readEnv(), await sim.readShape()];
        expect(differing(env2, env), 'env').toBe(0);
        expect(differing(shape2, shape), 'outlines').toBe(0);
      },
    );

    // Inside the dish too: a thin stroke just inside the rim paints one cell (53, 30), and cells 2 to 5 rows above it
    // lie nearer the stroke than that cell allows. The search can be skipped only where the brush lies in the dish
    // (paint.wgsl `ownHeld`), not wherever the nearest point of the stroke does.
    it.each(['food', 'wall'] as const)('hold the bytes of a thin %s just inside the rim of the dish', async (kind) => {
      const sim = await make({ layout: 'empty', boundary: 'dish' }, W, H, 1);
      sim.paint([{ kind, from: [54.31, 29.42], to: [54.18, 30.65], radius: 0.75 }]);
      const env = await sim.readEnv();
      const ch = kind === 'food' ? 1 : 0;
      expect(Array.from({ length: W * H }, (_, i) => i).filter((i) => (env[i * 4 + ch] ?? 0) >= 128)).toEqual([
        30 * W + 53,
      ]);
      expect(await overHold(sim, 'dish', kind)).toEqual([]);
    });

    // A stroke changes no byte outside its outline box (brush.ts outlineBox), on WebGL2 as on WebGPU: also a stroke
    // longer than a closed arena, whose box is cut at the grid, and one beside the grid. Food under the periodic
    // boundary at x = −0.3 paints cell 63 and leaves bytes at x = 0 that the box does not hold until the next readback
    // (ADR 0009, item 10); a later food dab at x = 1 lets them stay.
    it('change no byte outside the outline box of a stroke longer than a box or beside it', async () => {
      const lead: Stroke[] = [{ kind: 'food', from: [-0.3, 20], to: [-0.3, 28], radius: 0.75, boundary: 'wrap' }];
      const tail: Stroke[] = [{ kind: 'food', from: [1.5, 24.5], to: [1.5, 24.5], radius: 0.75 }];
      const middle: Stroke[] = [
        { kind: 'erase', from: [30, 24], to: [200, 24], radius: 1 },
        { kind: 'wall', from: [36, 44], to: [-300, 46], radius: 1.2 }, // across the box, far from row 24
        { kind: 'erase', from: [70, 24], to: [400, 24], radius: 1 },
      ];
      const results: Uint8Array[] = [];
      for (const list of [
        [...lead, ...tail],
        [...lead, ...middle, ...tail],
      ]) {
        const sim = await make({ layout: 'empty', boundary: 'box' }, W, H, 1);
        sim.paint(list);
        results.push(await sim.readShape());
      }
      const [without, beside] = results;
      const boxes = middle.map((s): Rect => outlineBox(s, W, H, false) ?? [0, 0, 0, 0]);
      const changed: string[] = [];
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          if (boxes.some(([bx, by, bw, bh]) => x >= bx && x < bx + bw && y >= by && y < by + bh)) continue;
          for (let k = 0; k < 4; k++)
            if (without?.[(y * W + x) * 4 + k] !== beside?.[(y * W + x) * 4 + k]) changed.push(`${x},${y} byte ${k}`);
        }
      expect(changed).toEqual([]);
      // The bytes the test is about: food bytes at x = 0 above 0, held by the dab.
      expect(without?.[24 * W * 4 + 1]).toBeGreaterThan(100);
    });

    // A drag that paints food near the top edge of a box and then runs on just outside it: the food's outline ends
    // with the food, no line runs on along the edge (as far as 5 rings, the hold of the last food cell).
    it('end the outline of a stroke that runs on outside a box with its last painted cell', async () => {
      const [w, h] = [256, 48];
      const sim = await make({ layout: 'empty', boundary: 'box' }, w, h, 1);
      sim.paint([{ kind: 'food', from: [20, 0.3], to: [420, -3.7], radius: 0.75 }]);
      const [env, shape] = [await sim.readEnv(), await sim.readShape()];
      const food = Array.from({ length: w }, (_, x) => env[x * 4 + 1] ?? 0);
      const last = food.lastIndexOf(255);
      expect(last).toBeGreaterThan(60); // the stroke paints row 0 up to here
      expect(Array.from({ length: w - last - 6 }, (_, k) => shape[(last + 6 + k) * 4 + 1]).every((v) => v === 0)).toBe(
        true,
      );
      expect(await overHold(sim, 'box', 'edge')).toEqual([]);
    });

    // The boundary can change while `env` stays (Engine.apply: update, then reset). A dish counts only the cells
    // inside it and the periodic grid has neighbours across its edges, so after the change `shape` is held to
    // `env` again: signs, light, the walls' shadow, and no outline nearer or farther than the cells of `env` allow.
    // Farther: a wall along the right edge of a box, or a wall or food that the dish clipped at its rim, has cells
    // beside it that the old boundary did not count, with bytes of 4 cells or more outside.
    it.each([
      ['dish', 'box'],
      ['box', 'dish'],
      ['wrap', 'box'],
      ['box', 'wrap'],
      ['wrap', 'dish'],
      ['dish', 'wrap'],
    ] as const)('follow the environment after the boundary changes from %s to %s', async (from, to) => {
      const settings = (boundary: Settings['boundary']): Settings => ({
        ...defaultSettings(),
        layout: 'empty',
        style: 'paper',
        strains: [defaultStrain(0)],
        boundary,
      });
      const sim = await make(settings('box'), W, H, 1);
      // Food and light painted before, under the box: an eraser under the dish crosses the rim over them.
      sim.paint([{ kind: 'food', from: [5, 24], to: [5, 24], radius: 5 }]);
      sim.paint([{ kind: 'light', from: [6, 6], to: [6, 6], radius: 8 }]);
      sim.update(settings(from));
      sim.reset();
      const before = await sim.readShape();
      // Across the dish rim (left at x = 9, top at y = 1), walls at the right and bottom edges (their shadow falls
      // across the edge of the periodic grid), and an eraser across the rim.
      for (const stroke of [
        { kind: 'food', from: [8, 30], to: [8, 30], radius: 5 },
        { kind: 'wall', from: [24, 1.5], to: [40, 1.5], radius: 2 },
        { kind: 'wall', from: [W - 1, 10], to: [W - 1, 20], radius: 1.5 },
        { kind: 'wall', from: [44, H - 1], to: [52, H - 1], radius: 1.5 },
        { kind: 'erase', from: [6, 24], to: [6, 24], radius: 3 },
        { kind: 'food', from: [15, 14], to: [15, 14], radius: 2 },
      ] as Stroke[])
        sim.paint([stroke]);
      // The dish paints no `env` outside itself, so its strokes leave the bytes there as other boundaries left them
      // (the food under the eraser stays whole for the box).
      if (from === 'dish') {
        const after = await sim.readShape();
        let changed = 0;
        for (let i = 0; i < W * H; i++)
          if (
            !inArena('dish', W, H, i % W, Math.floor(i / W)) &&
            after.subarray(i * 4, i * 4 + 4).some((v, k) => v !== before[i * 4 + k])
          )
            changed++;
        expect(changed, 'cells outside the dish that its strokes changed').toBe(0);
      }
      sim.update(settings(to));
      sim.reset();
      const [env, shape] = [await sim.readEnv(), await sim.readShape()];
      const isWall = (i: number) => (env[i * 4] ?? 0) >= 128;
      const wrong: string[] = [];
      const bounded = [0, 0];
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          if (!inArena(to, W, H, x, y)) continue;
          const i = (y * W + x) * 4;
          const shadow = shadowByte(isWall, to, W, H, x, y);
          if (Math.abs((shape[i + 3] ?? 0) - shadow) > 1)
            wrong.push(`shadow at ${x},${y}: ${shape[i + 3]}, not ${shadow}`);
          if (shape[i + 2] !== env[i + 2]) wrong.push(`light at ${x},${y}: env ${env[i + 2]}, outline ${shape[i + 2]}`);
          for (const ch of [0, 1]) {
            const [e, s] = [env[i + ch] ?? 0, shape[i + ch] ?? 0];
            if (e >= 128 !== s >= 128) wrong.push(`${ch ? 'food' : 'wall'} at ${x},${y}: env ${e}, outline ${s}`);
            else if (e < 128 && s > holdBound(env, to, W, H, x, y, ch))
              wrong.push(`${ch ? 'food' : 'wall'} at ${x},${y}: outline ${s} nearer than env allows`);
            else if (e < 128 && s < floorBound(env, to, W, H, x, y, ch))
              wrong.push(`${ch ? 'food' : 'wall'} at ${x},${y}: outline ${s} farther than env allows`);
            if (e < 128 && floorBound(env, to, W, H, x, y, ch) > 0) bounded[ch] = (bounded[ch] ?? 0) + 1;
          }
        }
      expect(wrong).toEqual([]);
      // The cells that the lower bound is about, beside the cells of each layer.
      expect(bounded[0]).toBeGreaterThan(20);
      expect(bounded[1]).toBeGreaterThan(20);
    });

    /**
     * Random strokes for the batched paint: drags of one kind (runs whose outlines overlap), kinds that change at the
     * same place (food, then a wall or an eraser over it, light under walls), strokes across the edges of the grid and
     * longer than half of it (cut into segments on the periodic grid), dabs and thin brushes. `kinds`: the kinds of
     * the strokes, the first one at the start.
     */
    function mixedStrokes(
      seed: number,
      w: number,
      h: number,
      n: number,
      kinds: readonly Stroke['kind'][] = ['food', 'wall', 'erase', 'light'],
    ): Stroke[] {
      let state = seed;
      const rnd = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
      const out: Stroke[] = [];
      let [x, y] = [rnd() * w, rnd() * h];
      let kind: Stroke['kind'] = kinds[0] ?? 'food';
      while (out.length < n) {
        const roll = rnd();
        if (roll < 0.25) kind = kinds[Math.floor(rnd() * kinds.length)] ?? 'food';
        if (roll > 0.9) [x, y] = [rnd() * w, rnd() * h];
        const radius = 0.75 + 7 * rnd() ** 2;
        const a = rnd() * 2 * Math.PI;
        const length = rnd() < 0.08 ? (0.6 + rnd()) * w : 0.6 * radius * rnd();
        const to: [number, number] = [x + length * Math.cos(a), y + length * Math.sin(a)];
        out.push({ kind, from: [x, y], to, radius });
        // The drag goes on from there, a few cells past the edges at most.
        [x, y] = [
          ((to[0] + 4) % (w + 8)) - 4 + (to[0] < -4 ? w + 8 : 0),
          ((to[1] + 4) % (h + 8)) - 4 + (to[1] < -4 ? h + 8 : 0),
        ];
      }
      return out;
    }

    /** Bytes that differ (a readable failure instead of a diff of thousands of bytes). */
    const differing = (a: Uint8Array, b: Uint8Array) =>
      a.length === b.length ? a.reduce((k, v, i) => k + (v === b[i] ? 0 : 1), 0) : Infinity;

    // Sim.paint with a list must give the bytes of one call per stroke, and of one call per segment (brush.ts
    // paintSegments): WebGPU outlines every segment right after its paint, WebGL2 in runs (gl/sim.ts paint()).
    it.each(BOUNDARIES)('give one call the bytes of one call per stroke and per segment (%s)', async (boundary) => {
      const [w, h] = [64, 48];
      const list = mixedStrokes(11, w, h, 400);
      const segments = list.flatMap((s) => paintSegments(s, w, h, boundary === 'wrap'));
      if (boundary === 'wrap') expect(segments.length).toBeGreaterThan(list.length + 20);
      const ways = ['one call', 'one call per stroke', 'one call per segment'] as const;
      const results: { env: Uint8Array; shape: Uint8Array }[] = [];
      for (const way of ways) {
        const sim = await make({ layout: 'empty', boundary }, w, h, 1);
        if (way === 'one call') sim.paint(list);
        else for (const s of way === 'one call per stroke' ? list : segments) sim.paint([s]);
        results.push({ env: await sim.readEnv(), shape: await sim.readShape() });
        if (way === 'one call') {
          const { wrong, walls, food } = await disagreements(sim, boundary);
          expect(wrong).toEqual([]);
          expect(walls).toBeGreaterThan(50);
          expect(food).toBeGreaterThan(50);
        }
      }
      const [first] = results;
      if (!first) throw new Error('no result');
      results.slice(1).forEach((r, k) => {
        expect(differing(r.env, first.env), `env, ${ways[k + 1]}`).toBe(0);
        expect(differing(r.shape, first.shape), `outlines, ${ways[k + 1]}`).toBe(0);
      });
    });

    // A replay paints every edit under the boundary it was painted under (ADR 0019): the outlines follow `env` under
    // the boundary on screen at the next readback, after one call and after one call per stroke alike.
    it.each(BOUNDARIES)(
      'give one call the bytes of one call per stroke under mixed boundaries (%s)',
      async (boundary) => {
        const [w, h] = [64, 48];
        let state = 5;
        const rnd = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
        const list = mixedStrokes(23, w, h, 300).map((s): Stroke => ({
          ...s,
          boundary: BOUNDARIES[Math.floor(rnd() * 3)] ?? 'box',
        }));
        const results: Uint8Array[][] = [];
        for (const split of [false, true]) {
          const sim = await make({ layout: 'empty', boundary }, w, h, 1);
          if (split) for (const s of list) sim.paint([s]);
          else sim.paint(list);
          results.push([await sim.readEnv(), await sim.readShape()]);
          const { wrong } = await disagreements(sim, boundary, false);
          expect(wrong).toEqual([]);
        }
        const [[env1, shape1] = [], [env2, shape2] = []] = results;
        if (!env1 || !shape1 || !env2 || !shape2) throw new Error('no result');
        expect(differing(env2, env1), 'env').toBe(0);
        expect(differing(shape2, shape1), 'outlines').toBe(0);
      },
    );

    // Sim.writeEnv (tests only) writes bytes, whose outline distances nobody knows: the outlines are then held to
    // them, so their sides, the light and the shadow follow `env`, and the simulation counts as painted.
    it.each(BOUNDARIES)('follow an environment written as bytes (%s)', async (boundary) => {
      const sim = await make({ layout: 'empty', boundary }, W, H, 1);
      sim.paint([{ kind: 'food', from: [30, 20], to: [36, 22], radius: 6 }]);
      const env = new Uint8Array(W * H * 4);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          if (x >= 8 && x < 40 && y >= 10 && y < 13) env[i] = x % 3 ? 255 : 128; // walls, from 128 on
          // The bytes of the wall threshold test: below 128 no wall, as isWall() in common.wgsl and common.glsl.
          if (x >= 8 && x < 40 && y === 20) env[i] = [1, 64, 127, 129][x % 4] ?? 0;
          if (Math.hypot(x - 50, y - 30) < 6) env[i + 1] = 255;
          if (x === 20 && y >= 30) env[i + 1] = 127; // not food
          env[i + 2] = Math.hypot(x - 15, y - 35) < 5 ? 200 : 0;
        }
      sim.writeEnv(env);
      expect(sim.hasEnvironment).toBe(true);
      const { wrong, walls, food } = await disagreements(sim, boundary);
      expect(wrong).toEqual([]);
      expect(walls).toBeGreaterThan(50);
      expect(food).toBeGreaterThan(50);
      sim.writeEnv(new Uint8Array(W * H * 4));
      expect(sim.hasEnvironment).toBe(false);
      expect((await sim.readShape()).every((v) => v === 0)).toBe(true);
    });

    it('mark the simulation as painted until the environment is cleared, but not after erasing only', async () => {
      const sim = await make({ layout: 'empty' }, W, H, 1);
      const nonzero = async () => (await sim.readShape()).filter((v) => v !== 0).length;
      expect(sim.hasEnvironment).toBe(false);
      sim.paint([{ kind: 'erase', from: [10, 10], to: [20, 10], radius: 5 }]);
      expect(sim.hasEnvironment).toBe(false);
      expect(await nonzero()).toBe(0);
      sim.paint([{ kind: 'light', from: [10, 10], to: [10, 10], radius: 3 }]);
      expect(sim.hasEnvironment).toBe(true);
      expect(await nonzero()).toBeGreaterThan(0);
      sim.clearEnvironment();
      expect(sim.hasEnvironment).toBe(false);
      expect(await nonzero()).toBe(0);
    });

    // The outlines of the electrodes (paint.wgsl POLES, Sim.readPoles(); ADR 0058): a buffer of their own in the format
    // of the outlines of walls and food, the cathodes in its first byte and the anodes in its second. A cell holds one
    // pole, the one painted last. A pole unites with its own layer and takes its cells from the other one, an erase and
    // a wall take them from both, and food and light change no byte. A pole and a wall fill the cells that they take:
    // the pole below them ends where their rounded union begins. The CPU model of the pass has this rule as
    // POLE_SCHEME (outline-reference.ts).
    describe('of the electrode tool (ADR 0047)', () => {
      type Pole = 'cathode' | 'anode';
      const POLE_KINDS = ['cathode', 'anode', 'erase', 'wall', 'cathode', 'anode', 'food', 'light'] as const;
      /** Whether cell i of `env` holds the pole: its byte above 191 is the cathode, any other above 0 the anode. */
      const holdsPole = (env: Uint8Array, i: number, pole: Pole) => {
        const b = env[i * 4 + 3] ?? 0;
        return pole === 'cathode' ? b > 191 : b > 0 && b <= 191;
      };
      /** Whether cell c of `env` holds a layer of the poles: 0 the cathode, 1 the anode. */
      const holdsLayer = (env: Uint8Array) => (c: number, layer: number) =>
        holdsPole(env, c, layer === 0 ? 'cathode' : 'anode');
      /** The two layers of the outlines of the electrodes, 2 bytes per cell, as the CPU model holds them. */
      const layersOf = (poles: Uint8Array) => poles.filter((_, i) => i % 4 < 2);
      /**
       * The cells of the arena that lie on another side of an outline than `env` says, and the cells whose other two
       * bytes are not 0. With a `model` (2 bytes per cell): also the cells whose bytes are more than `slack` from it.
       * And the number of cells of each pole.
       */
      async function apart(sim: Sim, boundary: Boundary, model?: Uint8Array, slack = 0) {
        const [env, poles] = [await sim.readEnv(), await sim.readPoles()];
        const { width: w, height: h } = sim;
        const wrong: string[] = [];
        const cells = [0, 0];
        for (let i = 0; i < w * h; i++) {
          const at = `${String(i % w)},${String(Math.floor(i / w))}`;
          for (const layer of [0, 1]) {
            const gpu = poles[i * 4 + layer] ?? 0;
            if (model && Math.abs(gpu - (model[i * 2 + layer] ?? 0)) > slack)
              wrong.push(`layer ${String(layer)} at ${at}: ${String(gpu)}, not ${String(model[i * 2 + layer])}`);
            if (!inArena(boundary, w, h, i % w, Math.floor(i / w))) continue;
            const held = holdsLayer(env)(i, layer);
            if (held) cells[layer] = (cells[layer] ?? 0) + 1;
            if (held !== gpu >= 128)
              wrong.push(`layer ${String(layer)} at ${at}: env ${String(env[i * 4 + 3])}, ${String(gpu)}`);
          }
          if (poles[i * 4 + 2] !== 0 || poles[i * 4 + 3] !== 0) wrong.push(`bytes 2 and 3 at ${at}`);
        }
        return { wrong, cathode: cells[0] ?? 0, anode: cells[1] ?? 0, poles };
      }

      // WebGPU outlines every segment right after its paint, WebGL2 in runs (gl/sim.ts paint()): one call gives the
      // bytes of one call per stroke. Then the boundary changes, and the bytes of both follow `env` under the new one
      // (paint.wgsl `refresh`).
      it.each(BOUNDARIES)(
        'give one call the bytes of one call per stroke, also after a change of boundary (%s)',
        async (boundary) => {
          const [w, h] = [64, 48];
          const list = mixedStrokes(31, w, h, 400, POLE_KINDS);
          for (const kind of new Set(POLE_KINDS))
            expect(list.filter((s) => s.kind === kind).length, kind).toBeGreaterThan(15);
          const settings = (b: Boundary) => ({ ...defaultSettings(), layout: 'empty' as const, boundary: b });
          const [all, one] = [await make(settings(boundary), w, h, 1), await make(settings(boundary), w, h, 1)];
          all.paint(list);
          for (const s of list) one.paint([s]);
          expect(all.hasElectrodes).toBe(true);
          const first = await apart(all, boundary);
          expect(first.wrong).toEqual([]);
          expect(first.cathode).toBeGreaterThan(50);
          expect(first.anode).toBeGreaterThan(50);
          expect(differing(await one.readPoles(), first.poles), 'one call per stroke').toBe(0);
          for (const to of BOUNDARIES.filter((b) => b !== boundary)) {
            for (const sim of [all, one]) sim.update(settings(to));
            const then = await apart(all, to);
            expect(then.wrong, `${boundary} to ${to}`).toEqual([]);
            expect(differing(await one.readPoles(), then.poles), `${boundary} to ${to}`).toBe(0);
          }
        },
        120_000,
      );

      // A replay paints every edit under the boundary it was painted under (ADR 0019): the bytes follow `env` under
      // the boundary on screen at the next readback, after one call and after one call per stroke alike.
      it.each(BOUNDARIES)(
        'give one call the bytes of one call per stroke under mixed boundaries (%s)',
        async (boundary) => {
          const [w, h] = [64, 48];
          let state = 7;
          const rnd = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
          const list = mixedStrokes(37, w, h, 300, POLE_KINDS).map((s): Stroke => ({
            ...s,
            boundary: BOUNDARIES[Math.floor(rnd() * 3)] ?? 'box',
          }));
          const results: Uint8Array[] = [];
          for (const split of [false, true]) {
            const sim = await make({ layout: 'empty', boundary }, w, h, 1);
            if (split) for (const s of list) sim.paint([s]);
            else sim.paint(list);
            const { wrong, poles, cathode, anode } = await apart(sim, boundary);
            expect(wrong).toEqual([]);
            expect(cathode + anode).toBeGreaterThan(100);
            results.push(poles);
          }
          const [together, split] = results;
          if (!together || !split) throw new Error('no result');
          expect(differing(split, together)).toBe(0);
        },
        120_000,
      );

      // The rule that the outlines of the electrodes do not share with those of walls and food. A pole and a wall fill
      // the cells that they take from a pole, and the view draws them from the rounded byte of their union. So the pole
      // below gets the complement of that byte: it ends where the stroke begins, and no ground shows between the two.
      // An erase fills nothing: the pole below gets the complement of the plain distance of the stroke. A thin line
      // through the middle of a wide cathode, and the cells within 3 cells of the middle part of the line.
      it.each(BOUNDARIES)(
        'end the pole below a pole or a wall where the union of that stroke begins (%s)',
        async (boundary) => {
          const wide: Stroke = { kind: 'cathode', from: [32, 24], to: [32, 24], radius: 19 };
          const [from, to]: [[number, number], [number, number]] = [
            [22.3, 19.2],
            [41.7, 27.9],
          ];
          const toByte = (sd: number) => Math.round((Math.min(1, Math.max(-1, sd / SHAPE_RANGE)) * 0.5 + 0.5) * 255);
          for (const radius of [0.75, 1, 1.5, 2])
            for (const kind of ['anode', 'wall', 'erase'] as const) {
              const sim = await make({ layout: 'empty', boundary }, W, H, 1);
              sim.paint([wide, { kind, from, to, radius }]);
              const [poles, shape] = [await sim.readPoles(), await sim.readShape()];
              const wrong: string[] = [];
              let [cells, rounded] = [0, 0];
              for (let y = 0; y < H; y++)
                for (let x = 0; x < W; x++) {
                  const [px, py] = [x + 0.5, y + 0.5];
                  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
                  const t = ((px - from[0]) * dx + (py - from[1]) * dy) / (dx * dx + dy * dy);
                  const d = Math.hypot(px - from[0] - t * dx, py - from[1] - t * dy);
                  if (t < 0.2 || t > 0.8 || d > radius + 3) continue;
                  cells++;
                  const i = (y * W + x) * 4;
                  const below = poles[i] ?? 0;
                  const plain = 255 - toByte(radius - d);
                  // The byte of the union of the stroke: of the anode in the second layer, of the wall in `shape`.
                  const union = kind === 'anode' ? (poles[i + 1] ?? 0) : kind === 'wall' ? (shape[i] ?? 0) : undefined;
                  const want = union === undefined ? plain : 255 - union;
                  if (Math.abs(below - want) > (union === undefined ? 1 : 0))
                    wrong.push(
                      `${kind} of ${String(radius)} at ${String(x)},${String(y)}: ${String(below)}, not ${String(want)}`,
                    );
                  if (Math.abs(want - plain) > 1) rounded++;
                }
              expect(wrong).toEqual([]);
              expect(cells).toBeGreaterThan(60);
              // Below 2.25 cells the rounded byte of a union is another one than the plain byte near its outline.
              if (kind !== 'erase') expect(rounded > 10, `${kind} of ${String(radius)}`).toBe(true);
            }
        },
        120_000,
      );

      // The simulation holds the outlines from the first pole on, and a clear frees them. Before the first pole an
      // erase and a wall have nothing to take from them.
      it('hold no byte before the first pole and after a clear', async () => {
        const sim = await make({ layout: 'empty', boundary: 'box' }, W, H, 1);
        const nonzero = async () => (await sim.readPoles()).filter((v) => v !== 0).length;
        const others: Stroke[] = [
          { kind: 'wall', from: [10, 10], to: [30, 12], radius: 2 },
          { kind: 'food', from: [40, 30], to: [40, 30], radius: 5 },
          { kind: 'light', from: [20, 30], to: [20, 30], radius: 6 },
          { kind: 'erase', from: [12, 10], to: [12, 10], radius: 3 },
        ];
        sim.paint(others);
        expect([sim.hasEnvironment, sim.hasElectrodes]).toEqual([true, false]);
        expect(await nonzero()).toBe(0);
        const poles: Stroke[] = [
          { kind: 'cathode', from: [20, 11], to: [20, 11], radius: 4 },
          { kind: 'anode', from: [44, 28], to: [50, 28], radius: 3 },
        ];
        sim.paint(poles);
        expect(sim.hasElectrodes).toBe(true);
        const held = await sim.readPoles();
        expect(held.filter((v) => v !== 0).length).toBeGreaterThan(200);
        // The strokes before the first pole change nothing: the poles alone give the same bytes.
        const alone = await make({ layout: 'empty', boundary: 'box' }, W, H, 1);
        alone.paint(poles);
        expect(differing(await alone.readPoles(), held)).toBe(0);
        // An erase and a wall take their cells from the poles.
        sim.paint([
          { kind: 'erase', from: [20, 11], to: [20, 11], radius: 2 },
          { kind: 'wall', from: [47, 20], to: [47, 36], radius: 1 },
        ]);
        const cut = await sim.readPoles();
        expect(cut[(11 * W + 20) * 4]).toBeLessThan(128);
        expect(held[(11 * W + 20) * 4]).toBeGreaterThanOrEqual(128);
        expect(cut[(28 * W + 47) * 4 + 1]).toBeLessThan(128);
        expect(held[(28 * W + 47) * 4 + 1]).toBeGreaterThanOrEqual(128);
        sim.clearEnvironment();
        expect([sim.hasEnvironment, sim.hasElectrodes]).toEqual([false, false]);
        expect(await nonzero()).toBe(0);
        sim.paint(others);
        expect(await nonzero()).toBe(0);
        sim.paint(poles);
        expect(differing(await sim.readPoles(), held)).toBe(0);
      });

      // The tests below hold the bytes to the CPU model itself (outline-reference.ts), with the rule of the two poles
      // (POLE_SCHEME).

      /**
       * Random strokes of the kinds of POLE_KINDS, also thin, across the edges and beside the rim. Strokes with a cell
       * centre within 0.001 cells of the brush edge are left out, where float32 could paint it the other way.
       */
      function poleStrokes(seed: number, w: number, h: number, n: number, boundary: Boundary): Stroke[] {
        let state = seed;
        const rnd = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
        const list: Stroke[] = [];
        while (list.length < n) {
          const [x, y] = [-6 + (w + 12) * rnd(), -6 + (h + 12) * rnd()];
          const a = 2 * Math.PI * rnd();
          const length = 6 * rnd();
          const s: Stroke = {
            kind: POLE_KINDS[Math.floor(rnd() * POLE_KINDS.length)] ?? 'cathode',
            from: [x, y],
            to: [x + length * Math.cos(a), y + length * Math.sin(a)],
            radius: 0.75 + 6 * rnd() ** 2,
          };
          const margin = { min: Infinity };
          paintReference(new Uint8Array(w * h * 4), w, h, s, boundary, margin);
          if (margin.min >= 1e-3) list.push(s);
        }
        return list;
      }

      // Unions and subtractions of both poles next to each other, so that holds come from every ring and direction. The
      // bytes may differ from the model by 1, as those of walls and food: float32 rounds a distance at a half otherwise.
      it.each(BOUNDARIES)(
        'hold the distances of random strokes as the CPU model of the two poles does (%s)',
        async (boundary) => {
          const [w, h] = [64, 48];
          const list = poleStrokes(43, w, h, 200, boundary);
          for (const kind of new Set(POLE_KINDS))
            expect(list.filter((s) => s.kind === kind).length, kind).toBeGreaterThan(8);
          const sim = await make({ layout: 'empty', boundary }, w, h, 1);
          sim.paint(list);
          const { wrong, cathode, anode } = await apart(
            sim,
            boundary,
            outlineModel(list, boundary, w, h, POLE_SCHEME),
            1,
          );
          expect(wrong).toEqual([]);
          expect(cathode).toBeGreaterThan(40);
          expect(anode).toBeGreaterThan(40);
          // The rule of walls and food on the same strokes gives other bytes: the model tells the two rules apart.
          const other = outlineModel(list, boundary, w, h);
          expect((await apart(sim, boundary, other, 1)).wrong.length).toBeGreaterThan(100);
        },
      );

      // Wide strokes: an erase wide enough that whole workgroups of the outline pass lie deep inside it writes zeros
      // there (paint.wgsl `eraserCore`), and a wide pole takes every cell of the other pole below it.
      it.each(BOUNDARIES)(
        'hold the distances under wide strokes as the CPU model of the two poles does (%s)',
        async (boundary) => {
          const [w, h] = [96, 64];
          let state = 47;
          const rnd = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
          const wrong: string[] = [];
          let [cells, erasers] = [0, 0];
          for (let round = 0; round < 4; round++) {
            const list: Stroke[] = [{ kind: 'cathode', from: [0.31, 0.37], to: [95.63, 63.71], radius: 60.17 }];
            for (let i = 0; i < 8; i++) {
              const [x, y] = [rnd() * w - 10, rnd() * h - 10];
              const kind = (['anode', 'erase', 'cathode', 'wall'] as const)[(i + round) % 4] ?? 'erase';
              list.push({ kind, from: [x, y], to: [x + 20 * rnd(), y + 20 * rnd()], radius: 18 + 16 * rnd() });
              const [u, v, a] = [rnd() * w, rnd() * h, 2 * Math.PI * rnd()];
              list.push({
                kind: i % 2 ? 'cathode' : 'anode',
                from: [u, v],
                to: [u + 30 * Math.cos(a), v + 30 * Math.sin(a)],
                radius: 1 + 4 * rnd(),
              });
            }
            const kept = list.filter((s) => {
              const margin = { min: Infinity };
              paintReference(new Uint8Array(w * h * 4), w, h, s, boundary, margin);
              return margin.min >= 1e-3;
            });
            // An eraser from 14.66 cells on has such workgroups (CORE_RADIUS in sim.ts).
            erasers += kept.filter((s) => s.kind === 'erase' && s.radius > 14.66).length;
            const sim = await make({ layout: 'empty', boundary }, w, h, 1);
            sim.paint(kept);
            const found = await apart(sim, boundary, outlineModel(kept, boundary, w, h, POLE_SCHEME), 1);
            wrong.push(...found.wrong.map((s) => `round ${String(round)}: ${s}`));
            cells += found.cathode + found.anode;
          }
          expect(wrong).toEqual([]);
          expect(cells).toBeGreaterThan(300);
          expect(erasers).toBeGreaterThan(2);
        },
      );

      // The boundary can change while `env` stays. The bytes are then held to `env` under the new boundary (paint.wgsl
      // `refresh` with POLES): the model of that pass from the bytes before, byte for byte. Three boundaries in a row,
      // so that the second change starts from bytes that a change left.
      it.each([
        ['wrap', 'box', 'dish'],
        ['box', 'dish', 'wrap'],
        ['dish', 'wrap', 'box'],
      ] as const)(
        'follow the environment after the boundary changes from %s to %s to %s, as the CPU model does',
        async (...order) => {
          const [w, h] = [64, 48];
          const [first] = order;
          const settings = (boundary: Boundary): Settings => ({ ...defaultSettings(), layout: 'empty', boundary });
          const list = poleStrokes(53, w, h, 120, first);
          const sim = await make(settings(first), w, h, 1);
          sim.paint(list);
          const start = await apart(sim, first, outlineModel(list, first, w, h, POLE_SCHEME), 1);
          expect(start.wrong).toEqual([]);
          const env = await sim.readEnv();
          let bytes = layersOf(start.poles);
          let changed = 0;
          for (const to of order.slice(1)) {
            sim.update(settings(to));
            sim.reset();
            const want = refreshModel(bytes, holdsLayer(env), to, w, h);
            changed += differing(want, bytes);
            const found = await apart(sim, to, want, 0);
            expect(found.wrong, `to ${to}`).toEqual([]);
            bytes = layersOf(found.poles);
          }
          // The pass has work to do: bytes change with the boundary.
          expect(changed).toBeGreaterThan(20);
          expect(differing(await sim.readEnv(), env)).toBe(0);
        },
      );

      // Sim.writeEnv (tests only) writes bytes, whose outline distances nobody knows. The outlines of the poles are
      // cleared and held to the bytes: the model of that pass from zeros, byte for byte. With the bytes around the
      // threshold between the two poles: up to 191 an anode, above it a cathode.
      it.each(BOUNDARIES)('follow an environment written as bytes as the CPU model does (%s)', async (boundary) => {
        const sim = await make({ layout: 'empty', boundary }, W, H, 1);
        sim.paint([{ kind: 'cathode', from: [30, 20], to: [36, 22], radius: 6 }]);
        const env = new Uint8Array(W * H * 4);
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4;
            if (x >= 8 && x < 40 && y >= 10 && y < 13) env[i + 3] = 255;
            if (x >= 8 && x < 40 && y === 20) env[i + 3] = [1, 128, 191, 192][x % 4] ?? 0;
            if (Math.hypot(x - 50, y - 30) < 6) env[i + 3] = 128;
            if (x === 20 && y >= 30) env[i] = 255;
            if (Math.hypot(x - 15, y - 35) < 5) env[i + 1] = 255;
          }
        sim.writeEnv(env);
        const want = refreshModel(new Uint8Array(W * H * 2), holdsLayer(env), boundary, W, H);
        const { wrong, cathode, anode } = await apart(sim, boundary, want, 0);
        expect(wrong).toEqual([]);
        expect(cathode).toBeGreaterThan(50);
        expect(anode).toBeGreaterThan(50);
        // The bytes 1, 128 and 191 are an anode, and 192 is a cathode.
        const row = (x: number) => Array.from(want.subarray((20 * W + x) * 2, (20 * W + x) * 2 + 2), (b) => b >= 128);
        expect([row(12), row(13), row(14), row(15)]).toEqual([
          [false, true],
          [false, true],
          [false, true],
          [true, false],
        ]);
        // Bytes without a pole: the simulation holds no outlines of poles.
        sim.writeEnv(Uint8Array.from(env, (v, k) => (k % 4 === 3 ? 0 : v)));
        expect([sim.hasEnvironment, sim.hasElectrodes]).toEqual([true, false]);
        expect((await sim.readPoles()).every((v) => v === 0)).toBe(true);
      });

      // A reset, steps and a switch of the model leave `env`, and both models have the electrodes: the outlines stay
      // as they are, byte for byte.
      it('keep every byte over a reset, over steps and over a switch of the model', async () => {
        const [w, h] = [64, 48];
        const extended: Settings = { ...defaultSettings(), layout: 'mixed', density: 0.05, boundary: 'box', seed: 3 };
        const jones: Settings = { ...extended, model: 'jones', collisions: true, strains: [defaultStrain(0)] };
        const list = poleStrokes(59, w, h, 60, 'box');
        const sim = await make(extended, w, h, Math.round(0.05 * w * h));
        sim.paint(list);
        const held = await sim.readPoles();
        expect((await apart(sim, 'box', outlineModel(list, 'box', w, h, POLE_SCHEME), 1)).wrong).toEqual([]);
        const same = async (after: string) => {
          expect(sim.hasElectrodes, after).toBe(true);
          expect(differing(await sim.readPoles(), held), after).toBe(0);
        };
        sim.reset();
        await same('a reset');
        sim.run(20);
        await same('20 steps');
        if (backend.supportsCollisions) {
          sim.update(jones);
          sim.reset();
          sim.run(5);
          await same('a switch to the Jones model');
          sim.update(extended);
          sim.reset();
          await same('a switch back');
        }
      });

      // The work of a stroke, as the number of passes that the GPU runs for it: dispatches on WebGPU, draws on WebGL2.
      // A stroke before the first pole of a simulation runs no pass on the outlines of the poles, so a long list with
      // one pole at its end does not pay twice for every wall and erase before it. From the first pole on, an erase
      // and a wall run one more pass each on WebGPU.
      it('run no pass on the outlines of the poles for a stroke before the first pole', async () => {
        const count = (work: () => void) => {
          const spy =
            kind === 'webgpu'
              ? vi.spyOn(GPUComputePassEncoder.prototype, 'dispatchWorkgroups')
              : vi.spyOn((backend as unknown as { gl: WebGL2RenderingContext }).gl, 'drawArrays');
          try {
            work();
            return spy.mock.calls.length;
          } finally {
            spy.mockRestore();
          }
        };
        const fresh = () => make({ layout: 'empty', boundary: 'box' }, W, H, 1);
        // Far from each other: no outline box of one kind meets one of another kind, so WebGL2 draws them as one run.
        const others: Stroke[] = [
          { kind: 'food', from: [40, 36], to: [40, 36], radius: 3 },
          { kind: 'wall', from: [8, 36], to: [14, 36], radius: 1.5 },
          { kind: 'erase', from: [10, 10], to: [12, 10], radius: 2 },
        ];
        const pole: Stroke = { kind: 'cathode', from: [54, 9], to: [54, 9], radius: 2 };
        const [alone, before, both] = [await fresh(), await fresh(), await fresh()];
        const [ofOthers, ofPole] = [
          count(() => {
            before.paint(others);
          }),
          count(() => {
            alone.paint([pole]);
          }),
        ];
        expect(ofOthers).toBeGreaterThan(3);
        expect(ofPole).toBeGreaterThan(1);
        expect(
          count(() => {
            both.paint([...others, pole]);
          }),
          'the others, then the first pole',
        ).toBe(ofOthers + ofPole);
        expect(differing(await both.readPoles(), await alone.readPoles())).toBe(0);
        // After the first pole the erase and the wall take their cells from the poles: more passes than before it.
        expect(
          count(() => {
            both.paint(others);
          }),
          'the others after the first pole',
        ).toBeGreaterThan(ofOthers);
      });

      // WebGL2 draws a subtraction from a pole only after a stroke of that pole (gl/sim.ts `poleLayers`): its bytes
      // are all 0 until then. So the first cathode draws its cells and its union, and a cathode after an anode also
      // draws the subtraction from the anodes and its hold.
      it.runIf(kind === 'webgl2')('draw no subtraction from a pole that no stroke painted', async () => {
        const gl = (backend as unknown as { gl: WebGL2RenderingContext }).gl;
        const draws = (sim: Sim, strokes: Stroke[]) => {
          const spy = vi.spyOn(gl, 'drawArrays');
          try {
            sim.paint(strokes);
            return spy.mock.calls.length;
          } finally {
            spy.mockRestore();
          }
        };
        const cathode: Stroke = { kind: 'cathode', from: [20, 20], to: [20, 20], radius: 3 };
        const anode: Stroke = { kind: 'anode', from: [44, 20], to: [44, 20], radius: 3 };
        const [first, second] = [
          await make({ layout: 'empty', boundary: 'box' }, W, H, 1),
          await make({ layout: 'empty', boundary: 'box' }, W, H, 1),
        ];
        expect(draws(first, [cathode])).toBe(2);
        second.paint([anode]);
        expect(draws(second, [cathode])).toBe(4);
        // The bytes of the cathode are the same in both: the anode lies far from it.
        const [a, b] = [await first.readPoles(), await second.readPoles()];
        expect(a.filter((_, i) => i % 4 === 0)).toEqual(b.filter((_, i) => i % 4 === 0));
      });
    });
  });

  describe('determinism and collisions', () => {
    it('gives identical agents and trails for one seed, different ones for another', async () => {
      const run = async (seed: number) => {
        const sim = await make({ density: 1, seed }, 64, 64, 4096);
        sim.run(30);
        return [await sim.readAgents(), Array.from(await sim.readTrail())];
      };
      expect(await run(42)).toEqual(await run(42));
      expect(await run(43)).not.toEqual(await run(42));
    });

    it('collision mode keeps at most one agent per cell and loses none (ADR 0008)', async () => {
      const [w, h, n] = [64, 64, 2048];
      const sim = await make({ collisions: true, density: 0.5 }, w, h, n);
      sim.run(40);
      const agents = await sim.readAgents();
      const cells = agents
        .filter((a) => a.bits & 4)
        .map((a) => (((Math.floor(a.y) % h) + h) % h) * w + (((Math.floor(a.x) % w) + w) % w));
      expect(cells).toHaveLength(n);
      expect(new Set(cells).size).toBe(n);
    });

    /** Alive agents, the cells holding more than one, and alive agents in a wall or outside the arena. */
    async function starts(sim: Sim, boundary: Settings['boundary']) {
      const { width: w, height: h } = sim;
      const env = await sim.readEnv();
      const per = new Map<number, number>();
      let [alive, blocked] = [0, 0];
      for (const a of await sim.readAgents()) {
        if (!(a.bits & 4)) continue;
        alive++;
        const [x, y] = [Math.floor(a.x), Math.floor(a.y)];
        const inside =
          x >= 0 &&
          y >= 0 &&
          x < w &&
          y < h &&
          (boundary !== 'dish' || Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) <= dishRadius(w, h));
        const c = y * w + x;
        if (!inside || (env[c * 4] ?? 0) >= 128) blocked++;
        per.set(c, (per.get(c) ?? 0) + 1);
      }
      return { alive, shared: [...per.values()].filter((k) => k > 1).length, blocked };
    }

    // Every layout and arena, with a wall across the middle: 20 agents fit every layout's region (the centre
    // spot holds about 46 cells on this grid), so all of them start alive, each in a cell of its own (ADR 0008).
    // 'empty' and 'food' start every agent dead (the engine places the colony of 'food', ADR 0025).
    it.each(
      LAYOUTS.filter((l) => l !== 'empty' && l !== 'food').flatMap((l) => BOUNDARIES.map((b) => [l, b] as const)),
    )('starts every agent of the %s layout in a %s on a free cell of its own', async (layout, boundary) => {
      const sim = await make({ layout, boundary, collisions: true, seed: 5 }, 64, 48, 20);
      sim.paint([{ kind: 'wall', from: [0, 23.5], to: [64, 25.5], radius: 1.5 }]);
      sim.reset();
      expect(await starts(sim, boundary)).toEqual({ alive: 20, shared: 0, blocked: 0 });
    });

    it('keeps the region of a layout: the centre spot, a colony, the ring', async () => {
      const [w, h] = [64, 48];
      const m = Math.min(w, h);
      for (const [layout, near, far] of [
        ['center', 0, 0.08 * m + 1],
        ['colonies', 0, 0.1 * m + 1],
        ['ring', 0.3 * m - 2, 0.3 * m + 2],
      ] as const) {
        const sim = await make({ layout, collisions: true, seed: 5 }, w, h, 20);
        for (const a of await sim.readAgents()) {
          const r = Math.hypot(a.x - w / 2, a.y - h / 2);
          expect(r, layout).toBeGreaterThanOrEqual(near);
          expect(r, layout).toBeLessThanOrEqual(far);
        }
      }
    });

    // Shrinking plasmodium on Jones: 0.71 agents per cell of his dish (ADR 0027), and 0.5 % more agents than the dish
    // has free cells for.
    it('fills a dish to 71 % with every agent on a cell of its own, and starts the rest dead when it is full', async () => {
      const [w, h] = [64, 48];
      const cells = Array.from({ length: w * h }, (_, c) => [c % w, Math.floor(c / w)] as const).filter(
        ([x, y]) => Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) <= dishRadius(w, h),
      ).length;
      const dense = await make({ boundary: 'dish', collisions: true, seed: 3 }, w, h, Math.round(0.71 * cells));
      expect(await starts(dense, 'dish')).toEqual({ alive: Math.round(0.71 * cells), shared: 0, blocked: 0 });
      const full = await make({ boundary: 'dish', collisions: true, seed: 3 }, w, h, cells + 8);
      const s = await starts(full, 'dish');
      expect([s.shared, s.blocked]).toEqual([0, 0]);
      expect(s.alive).toBeGreaterThan(0.97 * cells);
      expect(s.alive).toBeLessThanOrEqual(cells);
    });

    // Jones places every agent on a free cell (p. 132). Shrinking plasmodium on Jones fills 0.71 of his dish (ADR
    // 0027): with 32 claim rounds seed 6 left 2 of its 45,000 agents dead on both backends, with 64 none
    // (pack.ts START_ROUNDS).
    it('places every agent of Shrinking plasmodium on a cell of its own in Jones’ dish', async () => {
      const jones = beforeMove('shrinking').settings(); // its version on Jones (ADR 0147)
      const sim = await make({ ...jones, seed: 6 }, 300, 300, 45_000);
      expect(await starts(sim, 'dish')).toEqual({ alive: 45_000, shared: 0, blocked: 0 });
    });

    // An offset just below 1 rounds into the next cell from coordinate 256 on (f32): with seed 7 the old start
    // shared one cell here. The clamp keeps every agent of the permutation in its own cell.
    it('keeps every agent of the mixed layout inside its own cell on a 512 × 288 grid', async () => {
      const sim = await make({ collisions: true, seed: 7 }, 512, 288, Math.round(0.2 * 512 * 288));
      expect(await starts(sim, 'wrap')).toEqual({ alive: Math.round(0.2 * 512 * 288), shared: 0, blocked: 0 });
    });

    // Every strain draws again in its own region: its band, its sector, its colony (init.wgsl and init.frag start()).
    it.each(['bands', 'sectors', 'colonies'] as const)(
      'keeps every strain of the %s layout in its own region when its agents draw again',
      async (layout) => {
        const [w, h] = [64, 48];
        const m = Math.min(w, h);
        const strains = [1, 0.5, 0.75].map((share, i) => ({ ...defaultStrain(i), share }));
        const sim = await make({ layout, strains, collisions: true, seed: 11 }, w, h, 108);
        sim.paint([{ kind: 'wall', from: [0, 23.5], to: [64, 25.5], radius: 1.5 }]);
        sim.reset();
        const inside = (x: number, y: number, s: number) => {
          const [dx, dy] = [x - w / 2, y - h / 2];
          if (layout === 'bands') return x >= (s / 3) * w - 1e-3 && x <= ((s + 1) / 3) * w + 1e-3;
          if (layout === 'sectors') {
            // How far past the start of its own sector the angle lies, in sectors (3 make a turn).
            const past = ((((Math.atan2(dy, dx) / (2 * Math.PI)) * 3 - s) % 3) + 3) % 3;
            return Math.hypot(dx, dy) <= 0.45 * m + 1e-3 && (past <= 1 + 1e-3 || past >= 3 - 1e-3);
          }
          const c = (s / 3) * 2 * Math.PI - Math.PI / 2;
          return Math.hypot(dx - 0.28 * m * Math.cos(c), dy - 0.28 * m * Math.sin(c)) <= 0.1 * m + 1e-3;
        };
        const agents = await sim.readAgents();
        const strayed = agents.filter((a) => a.bits & 4 && !inside(a.x, a.y, a.bits & 3));
        expect(strayed).toEqual([]);
        expect(await starts(sim, 'wrap')).toEqual({ alive: 108, shared: 0, blocked: 0 });
      },
    );

    // Without the rule an agent may share a cell, but one that drew a wall or a cell outside the dish draws again
    // in its region, up to 32 times (init.wgsl and init.frag, ROUNDS). The wall covers about half the centre spot.
    it.each([
      ['center', 'box'],
      ['mixed', 'dish'],
    ] as const)(
      'starts the %s layout in a %s without the rule on open cells of its region',
      async (layout, boundary) => {
        const [w, h] = [64, 48];
        const sim = await make({ layout, boundary, seed: 13 }, w, h, 300);
        sim.paint([{ kind: 'wall', from: [0, 24], to: [64, 24], radius: 1.5 }]);
        sim.reset();
        const s = await starts(sim, boundary);
        expect([s.alive, s.blocked]).toEqual([300, 0]);
        if (layout === 'center')
          for (const a of await sim.readAgents())
            expect(Math.hypot(a.x - w / 2, a.y - h / 2)).toBeLessThanOrEqual(0.08 * 48 + 1e-3);
      },
    );

    // A move that ends a hair left of x = 0 on the periodic grid: wrapped in float32, its position rounded up to
    // x = W, in cell 0, while WebGPU counted the move and the occupancy in cell W − 1 (wrapPos in common.wgsl and
    // common.glsl). Agent 1 then walked into cell 0 as well.
    it('keeps an agent that crosses the wrap seam inside the grid, in the cell its move counted', async () => {
      const [w, h] = [512, 8];
      const straight = { sensorAngle: 0, sensorOffset: 1, randomTurn: 0 };
      const strains = [
        { ...defaultStrain(0), ...straight, stepSize: 0.500001 },
        { ...defaultStrain(1), ...straight, stepSize: 1 },
      ];
      const sim = await make({ layout: 'empty', strains }, w, h, 2);
      sim.writeAgent(0, { x: 0.5, y: 0.5, heading: Math.PI, bits: 4 });
      sim.writeAgent(1, { x: 2.5, y: 0.5, heading: Math.PI, bits: 4 | 1 });
      // The occupancy is built from the agents written above when the rule is switched on.
      sim.update({ ...defaultSettings(), layout: 'empty', strains, collisions: true });
      const cells = async () => (await sim.readAgents()).map((a) => Math.floor(a.y) * w + Math.floor(a.x));
      sim.run(1);
      const [a] = await sim.readAgents();
      expect(a?.x).toBeLessThan(w);
      const counts = await sim.readCounts();
      const counted = Array.from({ length: w * h }, (_, c) => c).filter((c) => (counts[c * 4] ?? 0) > 0);
      expect(counted).toEqual([w - 1]);
      expect(await cells()).toEqual([w - 1, 1]);
      sim.run(1);
      expect(await cells()).toEqual([w - 1, 0]);
    });

    // x = 0.999999 − 2 = −1.000001 lies in cell −2, which is cell W − 2 on the periodic grid, and the move counts
    // there. Wrapped in float32 the position rounded up to 511.0, into cell W − 1, where another agent could
    // claim the same cell (wrapPos in common.wgsl and common.glsl).
    it.each([false, true])(
      'lands a move that ends just below x = −1 in the cell it counted (collisions %s)',
      async (collisions) => {
        const [w, h] = [512, 8];
        const straight = { sensorAngle: 0, sensorOffset: 1, randomTurn: 0, stepSize: 2 };
        const strains = [{ ...defaultStrain(0), ...straight }];
        const sim = await make({ layout: 'empty', strains }, w, h, 1);
        sim.writeAgent(0, { x: 0.999999, y: 0.5, heading: Math.PI, bits: 4 });
        if (collisions) sim.update({ ...defaultSettings(), layout: 'empty', strains, collisions: true });
        sim.run(1);
        const [a] = await sim.readAgents();
        const counts = await sim.readCounts();
        const counted = Array.from({ length: w * h }, (_, c) => c).filter((c) => (counts[c * 4] ?? 0) > 0);
        expect([Math.floor(a?.x ?? -1), Math.floor(a?.y ?? -1)]).toEqual([w - 2, 0]);
        expect(counted).toEqual([w - 2]);
      },
    );

    // A move across the seam lands in the cell of its floor, wrapped with whole periods from integers and rounded
    // once to float32 (wrapPos in common.wgsl and common.glsl, ADR 0023). On these sides a float division was not
    // exact on an Apple M3 Pro: on 33, 47 and 246, x = W wrapped to 0.99999994 on WebGPU, and WebGL2's cellAt put
    // cell W in the next row and row H outside the grid. On 480, x = 479.99997 wrapped to −0.00003 and landed at
    // 479.0. Each agent moves half a cell in a row or column of its own; along +x the move and its result are exact.
    describe.each([33, 47, 246, 480])('a move across the seam of a side of %i cells', (side) => {
      const STEP = 0.5;
      /** p wrapped into [0, n) in the cell of its floor, rounded once, as wrapPos() does it. */
      const wrapped = (p: number, n: number) => {
        const c = Math.floor(p);
        const lo = ((c % n) + n) % n;
        return Math.min(Math.fround(p - (c - lo)), below(lo + 1));
      };
      // Into the first cell: exactly onto the seam and past it; staying in the last cell: a hair below the seam,
      // and below it; and a move inside the grid.
      const starts = [side - STEP, side - 0.25, below(side) - STEP, side - 0.75, 0.25].map(Math.fround);

      async function moved(axis: 'x' | 'y', collisions: boolean) {
        const [w, h] = axis === 'x' ? [side, 16] : [16, side];
        const straight = { sensorAngle: 0, sensorOffset: 1, randomTurn: 0, stepSize: STEP };
        const strains = [{ ...defaultStrain(0), ...straight }];
        const sim = await make({ layout: 'empty', strains }, w, h, starts.length);
        starts.forEach((v, i) => {
          const across = 3 * i + 0.5;
          const [x, y] = axis === 'x' ? [v, across] : [across, v];
          sim.writeAgent(i, { x, y, heading: axis === 'x' ? 0 : Math.PI / 2, bits: 4 });
        });
        if (collisions) sim.update({ ...defaultSettings(), layout: 'empty', strains, collisions: true });
        sim.run(1);
        const agents = await sim.readAgents();
        const counts = await sim.readCounts();
        const counted = Array.from({ length: w * h }, (_, c) => c).filter((c) => (counts[c * 4] ?? 0) > 0);
        const cells = agents.map((a) => Math.floor(a.y) * w + Math.floor(a.x)).sort((a, b) => a - b);
        return { agents, counted, cells, w };
      }

      it.each([false, true])(
        'along +x: the exact float32 result, in the cell it counted (collisions %s)',
        async (c) => {
          const { agents, counted, cells } = await moved('x', c);
          expect(agents.map((a) => a.x)).toEqual(starts.map((v) => wrapped(Math.fround(v + STEP), side)));
          expect(agents.map((a) => a.y)).toEqual(starts.map((_, i) => 3 * i + 0.5));
          expect(counted).toEqual(cells);
        },
      );

      it.each([false, true])(
        'along +y: in row 0 past the top seam, in the cell it counted (collisions %s)',
        async (c) => {
          const { agents, counted, cells, w } = await moved('y', c);
          const rows = starts.map((v) => Math.floor(wrapped(Math.fround(v + STEP), side)));
          expect(agents.map((a) => Math.floor(a.y))).toEqual(rows);
          for (const [i, a] of agents.entries()) {
            expect(a.y, `agent ${i}`).toBeLessThan(side);
            expect(Math.abs(a.y - wrapped(Math.fround((starts[i] ?? 0) + STEP), side)), `agent ${i}`).toBeLessThan(
              1e-4,
            );
            expect(Math.floor(a.x), `agent ${i}`).toBe(3 * i);
          }
          expect(counted).toEqual(cells);
          expect(cells.every((c) => c < w * side)).toBe(true);
        },
      );
    });

    // A box does not wrap, but the float division ran there too: x = 479.99997 in a box 480 cells wide landed at
    // 479.0 (ADR 0023).
    it.each([false, true])(
      'keeps a move that ends a hair below the edge of a box where it ends (collisions %s)',
      async (c) => {
        const end = below(480); // 479.99997
        const straight = { sensorAngle: 0, sensorOffset: 1, randomTurn: 0, stepSize: 1 };
        const strains = [{ ...defaultStrain(0), ...straight }];
        const sim = await make({ layout: 'empty', boundary: 'box', strains }, 480, 16, 1);
        sim.writeAgent(0, { x: end - 1, y: 8.5, heading: 0, bits: 4 });
        if (c) sim.update({ ...defaultSettings(), layout: 'empty', boundary: 'box', strains, collisions: true });
        sim.run(1);
        const [a] = await sim.readAgents();
        expect([a?.x, a?.y]).toEqual([end, 8.5]);
      },
    );

    it('places the same agents again for the same seed', async () => {
      const place = async () => {
        const sim = await make({ layout: 'center', boundary: 'dish', collisions: true, seed: 9 }, 64, 48, 30);
        return sim.readAgents();
      };
      expect(await place()).toEqual(await place());
    });

    // The app reads the alive count to know whether the inoculate tool has dead agents left (ADR 0023). On WebGPU only
    // the steps counted them: a new simulation gave 0, and after a reset the count stayed that of the last step before
    // it, until the next step.
    it.each([false, true])(
      'counts the alive agents of a new population before its first step (collisions %s)',
      async (collisions) => {
        const n = 300;
        const patch = { layout: 'mixed', collisions, density: 0.2 } as const;
        const sim = await make(patch, 64, 48, n);
        expect(await sim.alive()).toEqual([n]);
        sim.run(2);
        expect(await sim.alive()).toEqual([n]);
        sim.update({ ...defaultSettings(), ...patch, layout: 'empty' });
        sim.reset();
        expect(await sim.alive()).toEqual([0]);
        sim.update({ ...defaultSettings(), ...patch });
        sim.reset();
        expect(await sim.alive()).toEqual([n]);
      },
    );
  });

  // Inoculate places dead agents only, and with one agent per cell a placed or moved agent claims a free cell like
  // a move (ADR 0008, ADR 0023). A tool acts on every step of a run() call; the frames here have 2 steps each, as at
  // 120 steps per second on a 60 Hz display.
  describe('agent tools (ADR 0023)', () => {
    const inoculate = (x: number, y: number, radius: number, strain: number, revive: number): AgentTool => ({
      kind: AgentToolKind.inoculate,
      ...{ x, y, radius, strain, revive },
    });
    const cut = (x: number, y: number, radius: number): AgentTool => ({
      kind: AgentToolKind.cut,
      ...{ x, y, radius, strain: 0, revive: 0 },
    });

    /** The agents with their ids, the alive ones, the most alive agents in one cell, and alive agents in a wall. */
    async function census(sim: Sim, env: Uint8Array) {
      const { width: w, height: h } = sim;
      const agents = (await sim.readAgents()).map((a, id) => ({ ...a, id }));
      const alive = agents.filter((a) => a.bits & 4);
      const per = new Map<number, number>();
      let walled = 0;
      for (const a of alive) {
        const [x, y] = [Math.floor(a.x), Math.floor(a.y)];
        const c = y * w + x;
        if (x < 0 || y < 0 || x >= w || y >= h || (env[c * 4] ?? 0) >= 128) walled++;
        per.set(c, (per.get(c) ?? 0) + 1);
      }
      return { agents, alive, most: Math.max(0, ...per.values()), walled };
    }

    // 300 frames at one spot of a box, through a wall: the brush fills, its agents walk off, and dead agents take
    // the cells they leave. Strain 0 is never placed: the tool places its own strain only.
    async function inoculation(check: boolean) {
      const strains = [defaultStrain(0), defaultStrain(1)];
      const patch = { layout: 'empty', boundary: 'box', collisions: true, strains, shrink: 0.002, seed: 21 } as const;
      const sim = await make(patch, 64, 48, 1500);
      sim.paint([{ kind: 'wall', from: [20, 24], to: [44, 24], radius: 1.5 }]);
      const env = await sim.readEnv();
      let most = 0;
      let placed = 0;
      for (let step = 0; step < 600; step++) {
        sim.run(1, inoculate(32, 24, 10, 1, 0.05));
        if (!check) continue;
        const c = await census(sim, env);
        most = Math.max(most, c.most);
        expect(c.most, `step ${step}`).toBeLessThanOrEqual(1);
        expect(c.walled, `step ${step}`).toBe(0);
        expect(c.alive.filter((a) => (a.bits & 3) === 0)).toEqual([]);
        placed = Math.max(placed, c.alive.length);
      }
      return { sim, most, placed };
    }

    it('places agents on free cells only: one agent per cell after every step of a 300-frame hold', async () => {
      const { sim, most, placed } = await inoculation(true);
      expect(most).toBe(1);
      // About 250 open cells in the brush; agents walk off and others take their cells.
      expect(placed).toBeGreaterThan(200);
      const again = (await inoculation(false)).sim;
      expect(await again.readAgents()).toEqual(await sim.readAgents());
      expect(Array.from(await again.readTrail())).toEqual(Array.from(await sim.readTrail()));
    }, 120_000); // Up to 24.0 s on SwiftShader in CI (#28): 120 s keeps it under a quarter (ADR 0010).

    // Agents that never leave their cell (step 0), half of them dead, and a brush across the wrap seam. Before,
    // the tool also moved living agents of its strain from anywhere into the brush.
    it.each([false, true])(
      'takes dead agents only: the living agents outside the brush stay where they are (collisions %s)',
      async (collisions) => {
        const [w, h] = [64, 48];
        const strains = [{ ...defaultStrain(0), stepSize: 0 }];
        const patch = { layout: 'mixed', collisions, strains, shrink: 0.5, seed: 4 } as const;
        const sim = await make(patch, w, h, 900);
        sim.run(1);
        sim.update({ ...defaultSettings(), ...patch, shrink: 0 });
        const [cx, cy, r] = [2, 24, 9];
        const near = (d: number, n: number) => Math.abs((((d % n) + 1.5 * n) % n) - n / 2);
        // A hair past the rim: a float32 position placed on the rim can read as just outside it.
        const outside = (a: { x: number; y: number }) => Math.hypot(near(a.x - cx, w), near(a.y - cy, h)) > r + 0.01;
        const where = (list: { id: number; x: number; y: number; bits: number }[]) =>
          list.filter(outside).map(({ id, x, y, bits }) => ({ id, x, y, bits }));
        const env = await sim.readEnv();
        const start = await census(sim, env);
        const before = where(start.alive);
        expect(before.length).toBeGreaterThan(300);
        expect(start.agents.length - start.alive.length).toBeGreaterThan(300);
        for (let step = 0; step < 600; step++) {
          sim.run(1, inoculate(cx, cy, r, 0, 0.05));
          const c = await census(sim, env);
          expect(where(c.alive), `step ${step}`).toEqual(before);
          if (collisions) expect(c.most, `step ${step}`).toBeLessThanOrEqual(1);
        }
        const end = await census(sim, env);
        expect(end.alive.length - start.alive.length).toBeGreaterThan(100);
      },
    );

    it('moves the agents of a cut to free cells: one agent per cell after every step', async () => {
      const [w, h, n] = [64, 48, 1843];
      const sim = await make({ layout: 'mixed', boundary: 'box', collisions: true, density: 0.6, seed: 6 }, w, h, n);
      sim.run(10);
      const env = await sim.readEnv();
      const wound = (a: { x: number; y: number }) => Math.hypot(a.x - 32, a.y - 24) < 8;
      const inside = (await census(sim, env)).alive.filter(wound).length;
      expect(inside).toBeGreaterThan(100);
      let left = inside;
      for (let step = 0; step < 300; step++) {
        sim.run(1, cut(32, 24, 8));
        const c = await census(sim, env);
        expect(c.most, `step ${step}`).toBe(1);
        expect(c.alive.length, `step ${step}`).toBe(n);
        expect(c.walled, `step ${step}`).toBe(0);
        left = c.alive.filter(wound).length;
      }
      // Agents keep walking in, and each step moves them out again.
      expect(left).toBeLessThan(inside / 4);
    });

    // An alive agent whose cell is a wall at the start of its step, because a wall was painted onto it, is placed as the
    // cut places its agents, also with no tool held (ADR 0038). In the Jones model: at the first of 8 random points of
    // the grid whose cell is open (Jones 2010, Sec. 4.3), drawn from the stream of the tools. On a 64 × 64 grid the
    // points are exact in float32, so the test draws them on the CPU.
    describe('agents under a painted wall in the Jones model (ADR 0038)', () => {
      const [w, h] = [64, 64];
      const TOOL = 1; // the stream of the tools in agents.wgsl and tools.glsl
      const BLOCK = 3; // the stream of the heading of a blocked move
      const cellOf = (a: { x: number; y: number }) => Math.floor(a.y) * w + Math.floor(a.x);
      /** The spot of agent `id` in step `step`: the first of its 8 points whose cell is open (placement()). */
      const spotOf = (id: number, step: number, seed: number, open: (c: number) => boolean) => {
        const draw = stream(rngSeed(id, TOOL, step, seed));
        for (let k = 0; k < 8; k++) {
          const [x, y] = [Math.fround(draw() * w), Math.fround(draw() * h)];
          if (open(Math.floor(y) * w + Math.floor(x))) return { x, y };
        }
        return undefined;
      };

      // A wall 17 cells thick over a fifth of the grid, painted onto a running population: about 800 agents stand
      // under it at a density of 1, and about 80 at 0.1 with one agent per cell. With one agent per cell a placement
      // claims its cell like a move, and the loser stays where it was (model.md 7.6); it draws again in the next step.
      it.each([false, true])(
        'places every agent under the wall off it at once, with its heading (collisions %s)',
        async (collisions) => {
          if (collisions && !backend.supportsCollisions) return; // WebGL2 without float blending has no collision mode
          const [seed, density] = [9, collisions ? 0.1 : 1];
          const patch = { model: 'jones', layout: 'mixed', collisions, density, seed } as const;
          const sim = await make(patch, w, h, Math.round(density * w * h));
          sim.run(4);
          sim.paint([{ kind: 'wall', from: [16, 32], to: [48, 32], radius: 8.5 }]);
          const env = await sim.readEnv();
          const wall = (c: number) => (env[c * 4] ?? 0) >= 128;
          const before = await census(sim, env);
          const under = before.alive.filter((a) => wall(cellOf(a)));
          expect(under.length).toBeGreaterThan(collisions ? 50 : 600);
          // With the rule the cell of a spot must also be empty at the start of the step (openCell()).
          const taken = new Set(before.alive.map(cellOf));
          const open = (c: number) => !wall(c) && !(collisions && taken.has(c));
          const step = sim.step;
          sim.run(1);
          const after = await census(sim, env);
          expect(after.alive.length).toBe(before.alive.length);
          let lost = 0;
          for (const a of under) {
            const b = after.agents[a.id];
            const spot = spotOf(a.id, step, seed, open);
            expect(spot, `agent ${a.id}`).toBeDefined();
            expect(b?.heading, `agent ${a.id}`).toBe(a.heading);
            if (collisions && b?.x === a.x && b.y === a.y) lost++;
            else expect([b?.x, b?.y], `agent ${a.id}`).toEqual([spot?.x, spot?.y]);
          }
          expect(after.walled).toBe(lost);
          if (!collisions) return;
          expect(after.most).toBe(1);
          expect(lost).toBeLessThan(under.length / 4);
          sim.run(3);
          const later = await census(sim, env);
          expect(later.walled).toBe(0);
          expect(later.alive.length).toBe(before.alive.length);
          expect(later.most).toBe(1);
        },
      );

      // While the cut is held, an agent under the wall lands outside the wound too, as the cut's own agents do. The wound
      // (radius 14 at (32, 4), across the edge of the torus) does not touch the wall. A point within 0.001 of its rim is
      // skipped: float32 and the CPU can put it on either side.
      it('places an agent under the wall outside the wound of a held cut', async () => {
        const seed = 11;
        const sim = await make({ model: 'jones', layout: 'mixed', seed }, w, h, w * h);
        sim.run(4);
        sim.paint([{ kind: 'wall', from: [16, 32], to: [48, 32], radius: 8.5 }]);
        const env = await sim.readEnv();
        const wall = (c: number) => (env[c * 4] ?? 0) >= 128;
        const [cx, cy, r] = [32, 4, 14];
        const near = (d: number, n: number) => d - n * Math.round(d / n);
        const rim = (x: number, y: number) => Math.hypot(near(x - cx, w), near(y - cy, h)) - r;
        const before = await census(sim, env);
        const under = before.alive.filter((a) => wall(cellOf(a)));
        expect(under.length).toBeGreaterThan(600);
        const step = sim.step;
        sim.run(1, cut(cx, cy, r));
        const after = await census(sim, env);
        expect(after.walled).toBe(0);
        let [checked, wounded] = [0, 0];
        for (const a of under) {
          const draw = stream(rngSeed(a.id, TOOL, step, seed));
          let spot: { x: number; y: number } | undefined;
          let [unsure, first] = [false, true];
          for (let k = 0; k < 8 && !spot; k++) {
            const [x, y] = [Math.fround(draw() * w), Math.fround(draw() * h)];
            if (wall(Math.floor(y) * w + Math.floor(x))) continue;
            unsure ||= Math.abs(rim(x, y)) < 1e-3;
            if (rim(x, y) >= 0) spot = { x, y };
            else if (first) wounded++; // the first open point lies in the wound
            first = false;
          }
          if (unsure || !spot) continue;
          checked++;
          const b = after.agents[a.id];
          expect([b?.x, b?.y, b?.heading], `agent ${a.id}`).toEqual([spot.x, spot.y, a.heading]);
        }
        expect(checked).toBeGreaterThan(under.length - 10);
        // Without the wound, these agents would land elsewhere.
        expect(wounded).toBeGreaterThan(50);
      });

      // An agent beside the wall keeps its step: the rule reads its own cell, not the cells around it. Each agent stands
      // in an open cell beside the wall; with sensor angle 0 its three sensors read the same and it keeps its heading.
      // Toward the wall the move is blocked: it stays and takes the heading of the stream of a blocked move. Away
      // from the wall it moves one cell.
      it.each([false, true])('leaves an agent beside the wall to its move (collisions %s)', async (collisions) => {
        if (collisions && !backend.supportsCollisions) return; // WebGL2 without float blending has no collision mode
        const seed = 3;
        const strains = [{ ...defaultStrain(0), sensorAngle: 0, sensorOffset: 1 }];
        const settings = { ...defaultSettings(), model: 'jones' as const, layout: 'empty' as const, strains, seed };
        const tau = Math.fround(6.28318530717959);
        /** One step of four agents beside a wall of radius 4.5 cells, each heading into the wall or away from it. */
        const besides = async (away: boolean) => {
          const sim = await make(settings, w, h, 4);
          sim.paint([{ kind: 'wall', from: [32, 32], to: [32, 32], radius: 4.5 }]);
          const env = await sim.readEnv();
          const wall = (x: number, y: number) => (env[(y * w + x) * 4] ?? 0) >= 128;
          // The open cells west, east, north and south of the wall (cells 28 to 35 of its middle row and column), with
          // the heading into the wall.
          const cells: [number, number, number][] = [
            [27, 32, 0],
            [36, 32, Math.PI],
            [32, 27, Math.PI / 2],
            [32, 36, (3 * Math.PI) / 2],
          ];
          const agents = cells.map(([x, y, into]) => {
            const [dx, dy] = [Math.round(Math.cos(into)), Math.round(Math.sin(into))];
            expect(wall(x, y), `cell ${x}, ${y}`).toBe(false);
            expect(wall(x + dx, y + dy), `the wall beside ${x}, ${y}`).toBe(true);
            return { x: x + 0.5, y: y + 0.5, heading: Math.fround(away ? (into + Math.PI) % (2 * Math.PI) : into) };
          });
          agents.forEach((a, i) => {
            sim.writeAgent(i, { ...a, bits: 4 });
          });
          // The occupancy is built from the agents written above when the rule is switched on.
          if (collisions) sim.update({ ...settings, collisions: true });
          const step = sim.step;
          sim.run(1);
          return { agents, step, out: await sim.readAgents(), counts: total(await sim.readCounts()) };
        };
        // Into the wall: blocked, so no move, no deposit, and the heading of the stream of a blocked move.
        const into = await besides(false);
        into.out.forEach((a, i) => {
          expect([a.x, a.y], `agent ${i}`).toEqual([into.agents[i]?.x, into.agents[i]?.y]);
          expect(a.heading, `agent ${i}`).toBe(Math.fround(stream(rngSeed(i, BLOCK, into.step, seed))() * tau));
        });
        expect(into.counts).toBe(0);
        // Away from the wall: one cell along the heading, and a deposit each.
        const away = await besides(true);
        away.out.forEach((a, i) => {
          const start = away.agents[i];
          if (!start) throw new Error('no agent');
          expect(a.x, `agent ${i}`).toBeCloseTo(start.x + Math.cos(start.heading), 4);
          expect(a.y, `agent ${i}`).toBeCloseTo(start.y + Math.sin(start.heading), 4);
          expect(a.heading, `agent ${i}`).toBe(start.heading);
        });
        expect(away.counts).toBe(4);
      });
    });

    // Without growth in the extended model, an alive agent in the wound of a held cut or under a painted wall goes back
    // into its colony: to plasm of its strain near it (ADR 0131). The CPU copy (cut-reference.ts) says where.
    describe('the cut and a painted wall bring the agents back into their colony (ADR 0131)', () => {
      const [w, h] = [96, 80];
      const cellOf = (a: { x: number; y: number }) => Math.floor(a.y) * w + Math.floor(a.x);
      const across = (d: number, n: number) => d - n * Math.round(d / n); // the shorter way around the torus

      /**
       * One step of `sim`, held against the CPU copy: each placed agent lands where the copy says, with its heading, and
       * no other agent of the cut or the wall is placed. With one agent per cell an agent can lose the claim of its cell:
       * then it stays, and another agent took the cell. `painted`: the wall over the agents. Gives the counts of the agents
       * by what the copy says.
       */
      async function step(
        sim: Sim,
        s: Settings,
        held?: { x: number; y: number; radius: number },
        painted?: Ground['painted'],
      ) {
        const env = await sim.readEnv();
        const before = await census(sim, env);
        const taken = new Set(before.alive.map(cellOf));
        const wall = (c: number) => (env[c * 4] ?? 0) >= 128;
        const g: Ground = {
          ...{ w, h, boundary: s.boundary, seed: s.seed, step: sim.step, painted, wall },
          trail: await sim.readTrail(),
          low: plasmLevels(s),
          open: (c) => !wall(c) && !(s.collisions && taken.has(c)),
          cut: held,
        };
        sim.run(1, held && cut(held.x, held.y, held.radius));
        const after = await census(sim, env);
        expect(after.alive.length).toBe(before.alive.length);
        if (s.collisions) expect(after.most).toBe(1);
        const cells = new Set(after.alive.map(cellOf));
        const n = { reached: 0, placed: 0, lost: 0, none: 0, unsure: 0 };
        const wrong: string[] = [];
        for (const a of before.alive) {
          const spot = landing(g, a.id, a.bits & 3, a.x, a.y);
          if (!spot) continue;
          n.reached++;
          const b = after.agents[a.id];
          if (!b) throw new Error('agent missing');
          expect(b.bits).toBe(a.bits);
          if (spot.unsure || Math.abs(outsideCut(g, a.x, a.y)) < 1e-3) n.unsure++;
          else if (!spot.to) {
            n.none++; // it moves as usual: a step at most
            const by = Math.hypot(across(b.x - a.x, w), across(b.y - a.y, h));
            if (by > 1.001) wrong.push(`agent ${a.id} went ${by} cells`);
          } else if (b.heading === a.heading && Math.hypot(b.x - spot.to.x, b.y - spot.to.y) < 1e-3) n.placed++;
          else if (s.collisions && b.x === a.x && b.y === a.y && cells.has(cellOf(spot.to))) n.lost++;
          else wrong.push(`agent ${a.id} at ${a.x}, ${a.y}: ${b.x}, ${b.y}, not ${spot.to.x}, ${spot.to.y}`);
        }
        expect(wrong.slice(0, 3)).toEqual([]);
        return n;
      }

      const two = [defaultStrain(0), defaultStrain(1)];
      const settingsOf = (patch: Partial<Settings>): Settings => ({
        ...defaultSettings(),
        ...{ layout: 'colonies', strains: two, seed: 5, density: patch.collisions ? 0.1 : 1 },
        ...patch,
      });
      const start = async (s: Settings) => {
        const sim = await make(s, w, h, Math.round(s.density * w * h));
        sim.run(40);
        return sim;
      };

      // A colony of each strain, one above the other. The cut lies in the first one, across an edge of the grid, and moves
      // between the steps: the second wound covers a part that the first one cleared. The last cut is narrow: its squares are
      // those of a radius of 8 cells. With four strains each has its own low level of the trail.
      const four = [0.1, 0.05, 0.15, 0.08].map((decay, i) => ({ ...defaultStrain(i), decay, deposit: 3 + i }));
      it.each<[string, Partial<Settings>]>([
        ['on a torus', { boundary: 'wrap' }],
        ['in a box', { boundary: 'box' }],
        ['in a dish', { boundary: 'dish' }],
        ['with one agent per cell on a torus', { collisions: true, boundary: 'wrap' }],
        ['with one agent per cell in a box', { collisions: true, boundary: 'box' }],
        ['when the agents move first', { stepOrder: 'move-first' }],
        ['with four strains', { layout: 'mixed', strains: four }],
      ])('land where the CPU copy says %s', async (_, patch) => {
        if (patch.collisions && !backend.supportsCollisions) return; // WebGL2 without float blending has no collision mode
        const s = settingsOf(patch);
        const sim = await start(s);
        const n = await step(sim, s, { x: 45.3, y: 8.2, radius: 11 });
        expect(n.placed).toBeGreaterThan(20);
        expect(n.unsure).toBeLessThan(n.reached / 10);
        for (const x of [51.3, 57.3, 45.3]) await step(sim, s, { x, y: 14.2, radius: 11 });
        const narrow = await step(sim, s, { x: 48.3, y: 28.2, radius: 3 });
        expect(narrow.placed).toBeGreaterThan(patch.collisions ? 1 : 10);
      });

      // A wall over nearly the whole torus, which is full of plasm: open ground is left above and below it. An agent in its
      // middle lies more than 32 cells from every open cell, so it comes out only with the third square, 16 steps after
      // the wall was painted. A narrow wall some steps before it counts no more. A cut is held beside the wall in one step:
      // its square is wider than the first one under the wall.
      it.each([false, true])('come out from deep under a wide wall (collisions %s)', async (collisions) => {
        if (collisions && !backend.supportsCollisions) return; // WebGL2 without float blending has no collision mode
        const s = settingsOf({ collisions, layout: 'mixed', density: collisions ? 0.04 : 1 });
        const sim = await start(s);
        sim.paint([{ kind: 'wall', from: [5, 40], to: [5, 40], radius: 3 }]);
        sim.run(20);
        const radius = 36;
        sim.paint([{ kind: 'wall', from: [30, 40], to: [66, 40], radius }]);
        const env = await sim.readEnv();
        const under = async () => (await census(sim, env)).walled;
        const all = await under();
        expect(all).toBeGreaterThan(collisions ? 150 : 4000);
        const first = await step(sim, s, undefined, { radius, age: 0 });
        expect(first.none).toBeGreaterThan(all / 3);
        await step(sim, s, { x: 12.3, y: 6.2, radius: 14 }, { radius, age: 1 });
        sim.run(5);
        await step(sim, s, undefined, { radius, age: 7 });
        await step(sim, s, undefined, { radius, age: 8 });
        sim.run(7);
        const deep = await step(sim, s, undefined, { radius, age: 16 });
        expect(deep.placed).toBeGreaterThan(collisions ? 2 : 20);
        sim.run(15);
        expect(await under()).toBeLessThan(all / 20);
      });

      // A stroke of the cut through both colonies, a step at a time, with one agent per cell.
      it('keep one agent per cell under a cut that moves', async () => {
        if (!backend.supportsCollisions) return; // WebGL2 without float blending has no collision mode
        const s = settingsOf({ collisions: true, boundary: 'box', density: 0.2 });
        const sim = await start(s);
        let placed = 0;
        for (let k = 0; k < 24; k++) placed += (await step(sim, s, { x: 47.3, y: 3 * k + 5.1, radius: 9 })).placed;
        expect(placed).toBeGreaterThan(200);
      });

      // No plasm lies outside a cut over the whole grid: each agent makes the move that it makes without a tool. The cut
      // clears the trail only after the moves.
      it.each([false, true])('stay and walk on under a cut over everything (collisions %s)', async (collisions) => {
        if (collisions && !backend.supportsCollisions) return; // WebGL2 without float blending has no collision mode
        const s = settingsOf({ collisions, boundary: 'box' });
        const [held, free] = [await start(s), await start(s)];
        held.run(1, cut(w / 2, h / 2, 70));
        free.run(1);
        expect(await held.readAgents()).toEqual(await free.readAgents());
        const alive = total(await free.alive());
        expect(alive).toBeGreaterThan(400);
        held.run(9, cut(w / 2, h / 2, 70));
        expect(total(await held.alive())).toBe(alive);
      });

      // Two colonies of one strain, 100 cells apart. In 40 steps no agent can walk from one to the other, and the squares
      // of the cut reach 32 cells: so each colony keeps its agents.
      it('stay in their own colony of two of one strain', async () => {
        const s = settingsOf({ boundary: 'box', layout: 'empty', strains: [defaultStrain(0)] });
        const sim = await make(s, 160, 60, 1200);
        const draw = stream(77);
        for (let i = 0; i < 1200; i++) {
          const [r, phi] = [10 * Math.sqrt(draw()), 2 * Math.PI * draw()];
          const x = (i % 3 === 0 ? 130 : 30) + r * Math.cos(phi);
          sim.writeAgent(i, { x, y: 30 + r * Math.sin(phi), heading: 2 * Math.PI * draw(), bits: 4 });
        }
        sim.run(20);
        const wounded = (a: AgentState) => Math.hypot(a.x - 26, a.y - 30) < 8;
        const inside = (await sim.readAgents()).filter(wounded).length;
        expect(inside).toBeGreaterThan(100);
        sim.run(20, cut(26, 30, 8));
        const agents = await sim.readAgents();
        expect(agents.filter((a) => a.x < 80).length).toBe(800);
        expect(agents.filter((a) => a.bits & 4).length).toBe(1200);
        expect(agents.filter(wounded).length).toBeLessThan(inside / 4);
      });

      // A wall over one of two colonies of one strain. The square under it reaches 4 radii, and the other colony lies
      // farther away: so the agents wait. After the search a hole in the wall takes in the agents beside it alone. With the
      // wide square of before, the whole colony would go through the hole.
      it('wait under a wall, away from another colony and from a hole far away', async () => {
        const s = settingsOf({ boundary: 'box', layout: 'empty', strains: [defaultStrain(0)] });
        const sim = await make(s, 240, 60, 1200);
        const draw = stream(78);
        for (let i = 0; i < 1200; i++) {
          const near = i % 3 !== 0;
          const [r, phi] = [(near ? 20 : 8) * Math.sqrt(draw()), 2 * Math.PI * draw()];
          const [x, y] = [(near ? 30 : 210) + r * Math.cos(phi), 30 + r * Math.sin(phi)];
          sim.writeAgent(i, { x, y, heading: 2 * Math.PI * draw(), bits: 4 });
        }
        sim.run(4);
        sim.paint([{ kind: 'wall', from: [30, 30], to: [30, 30], radius: 29 }]);
        const left = async () => (await sim.readAgents()).flatMap(({ x, y }) => (x < 75 ? [[x, y] as const] : []));
        const before = await left();
        expect(before.length).toBe(800);
        sim.run(48);
        expect(await left()).toEqual(before);
        sim.paint([{ kind: 'erase', from: [14, 30], to: [14, 30], radius: 3 }]);
        sim.run(60);
        const after = await left();
        expect(after.length).toBe(800);
        // The hole ends at x = 17, and the square reaches 16 cells: from x = 33 on nobody can reach it.
        const deep = (list: Awaited<ReturnType<typeof left>>) => list.filter(([x]) => x >= 34.5);
        expect(deep(before).length).toBeGreaterThan(200);
        expect(deep(after)).toEqual(deep(before));
        expect(after.filter(([x, y]) => Math.hypot(x - 14, y - 30) < 4.5).length).toBeGreaterThan(100);
      });

      // A wall over the whole colony: no plasm is left outside, so every agent stays where it is, alive. When the wall is
      // erased, they walk on from there.
      it.each([false, true])('wait under a wall over the whole colony (collisions %s)', async (collisions) => {
        if (collisions && !backend.supportsCollisions) return; // WebGL2 without float blending has no collision mode
        const s = settingsOf({ collisions, layout: 'center', strains: [defaultStrain(0)], density: 0.05 });
        const sim = await make(s, w, h, collisions ? 100 : 400);
        sim.run(10);
        sim.paint([{ kind: 'wall', from: [48, 40], to: [48, 40], radius: 32 }]);
        const env = await sim.readEnv();
        const before = await census(sim, env);
        expect(before.walled).toBe(sim.agents);
        sim.run(20);
        const during = await census(sim, env);
        expect(during.alive.map(({ x, y }) => [x, y])).toEqual(before.alive.map(({ x, y }) => [x, y]));
        expect(total(await sim.readCounts())).toBe(0);
        sim.paint([{ kind: 'erase', from: [48, 40], to: [48, 40], radius: 34 }]);
        sim.run(5);
        const after = await census(sim, await sim.readEnv());
        expect([after.alive.length, after.walled]).toEqual([sim.agents, 0]);
        if (collisions) expect(after.most).toBe(1);
        expect(total(await sim.readCounts())).toBeGreaterThan(sim.agents / 4);
        for (const a of after.alive) {
          const b = before.agents[a.id];
          expect(Math.hypot(a.x - (b?.x ?? 0), a.y - (b?.y ?? 0)), `agent ${a.id}`).toBeLessThan(5.01);
        }
      });
    });

    // While growth runs (the rule, growth on and Gf > 0), the cut and a painted wall take the plasm away (ADR 0039): an
    // alive agent in the wound of a held cut or under a wall dies, as an agent that shrinkage kills, and growth fills
    // the wound from its margin. Without growth both place the agent elsewhere (the tests above). The colony runs in a
    // box with a closed room in its corner, where only a placement can put an agent.
    describe('the cut and a painted wall while growth runs (ADR 0039)', () => {
      const [w, h] = [64, 48];
      const cellOf = (a: { x: number; y: number }) => Math.floor(a.y) * w + Math.floor(a.x);
      /**
       * Growth every 5 steps with Gmax 40, so that the colony divides wherever a neighbour is free, and shrinkage tests
       * that kill no agent (Smax 225): between the growth steps only the cut and the wall change the population.
       */
      const GROWS: Partial<Settings> = {
        layout: 'mixed',
        boundary: 'box',
        collisions: true,
        model: 'extended',
        growth: true,
        growthEvery: 5,
        growthMax: 40,
        shrinkEvery: 3,
        shrinkMax: 225,
        density: 0.3,
        seed: 23,
      };
      /** The wall of the room: 19 × 19 open cells in the corner of the box, behind a wall 3 cells thick. */
      const ROOM: Stroke[] = [
        { kind: 'wall', from: [20.5, -2], to: [20.5, 20.5], radius: 1 },
        { kind: 'wall', from: [-2, 20.5], to: [20.5, 20.5], radius: 1 },
      ];
      /** The wound: a point within 0.001 of its rim counts as unsure, as float32 and the CPU can put it on either side. */
      const [cx, cy, r] = [44.37, 27.61, 8.13];
      const rim = (a: { x: number; y: number }) => Math.hypot(a.x - cx, a.y - cy) - r;
      const inWound = (a: { x: number; y: number }) => rim(a) < -1e-3;
      const outside = (a: { x: number; y: number }) => rim(a) > 1e-3;
      const supported = () => backend.supportsCollisions; // WebGL2 without float blending has no rule, so no growth

      // The passes of growth and of walls, built here under a long timeout, as in the tests of growth below.
      beforeAll(async () => {
        if (!supported()) return;
        const sim = await backend.createSim({ ...defaultSettings(), ...GROWS, density: 0.05 }, 32, 32, 51);
        sim.paint([{ kind: 'wall', from: [2, 2], to: [8, 2], radius: 1 }]);
        sim.run(2, cut(16, 16, 4));
        await sim.finish();
        sim.destroy();
      }, 180_000);

      /**
       * A colony in the box after one step, with the settings `patch` from then on: half of its agents alive, so that
       * growth has dead agents to take (a capacity of twice the density). The agents that the start put into the room
       * or under its wall are written dead, and the step gives the occupancy of the others.
       */
      async function colony(patch: Partial<Settings>) {
        const s: Settings = { ...defaultSettings(), ...GROWS, ...patch };
        const n = Math.round(s.density * w * h);
        const sim = await backend.createSim({ ...s, growth: false }, w, h, 2 * n, n);
        live.push(sim);
        sim.paint(ROOM);
        const env = await sim.readEnv();
        const open = (c: number) => (env[c * 4] ?? 0) < 128;
        // The room: the open cells that cell (0, 0) reaches through its 8 neighbours. A move reaches no more.
        const room = new Set([0]);
        for (const c of room)
          for (const [dx, dy] of [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy] as const))) {
            const [x, y] = [(c % w) + dx, Math.floor(c / w) + dy];
            if (x >= 0 && y >= 0 && x < w && y < h && open(y * w + x)) room.add(y * w + x);
          }
        expect(room.size).toBeGreaterThan(300);
        expect(room.size).toBeLessThan(450);
        (await sim.readAgents()).forEach((a, id) => {
          if (a.bits & 4 && (room.has(cellOf(a)) || !open(cellOf(a)))) sim.writeAgent(id, { ...a, bits: a.bits & 3 });
        });
        sim.run(1);
        sim.update(s);
        const start = await census(sim, env);
        expect(start.alive.filter((a) => room.has(cellOf(a)))).toEqual([]);
        expect(start.walled).toBe(0);
        return { sim, env, room, start };
      }

      it('kills the alive agents in the wound of a held cut: none lands elsewhere, and growth takes them again', async () => {
        if (!supported()) return;
        const { sim, env, room, start } = await colony({});
        const wounded = start.alive.filter(inWound);
        expect(wounded.length).toBeGreaterThan(40);
        // The first step of the cut runs no growth test: only the cut changes the population.
        expect(sim.step % 5).not.toBe(0);
        sim.run(1, cut(cx, cy, r));
        const first = await census(sim, env);
        // Each agent of the wound is dead where it was, as shrinkage leaves an agent: its strain, position and heading.
        for (const a of wounded) expect(first.agents[a.id], `agent ${a.id}`).toEqual({ ...a, bits: a.bits & 3 });
        const died = start.alive.filter((a) => !((first.agents[a.id]?.bits ?? 0) & 4));
        expect(died.filter(outside)).toEqual([]);
        expect(died.length).toBeLessThanOrEqual(start.alive.filter((a) => !outside(a)).length);
        expect(first.alive.length).toBe(start.alive.length - died.length);
        expect(total(await sim.alive())).toBe(first.alive.length);
        const killed = new Set(died.map((a) => a.id));
        let before = first;
        for (let k = 0; k < 40; k++) {
          const step = sim.step;
          sim.run(1, cut(cx, cy, r));
          const c = await census(sim, env);
          expect(
            c.alive.filter((a) => room.has(cellOf(a))),
            `step ${step}`,
          ).toEqual([]);
          expect(c.most, `step ${step}`).toBe(1);
          expect(c.walled, `step ${step}`).toBe(0);
          // An agent alive in the wound at the start of the step dies. A growth step can take it again as a child of
          // a neighbour: then it lies elsewhere.
          for (const a of before.alive.filter(inWound)) {
            killed.add(a.id);
            const b = c.agents[a.id];
            if (step % 5 !== 0) expect(b, `agent ${a.id}, step ${step}`).toEqual({ ...a, bits: a.bits & 3 });
            else expect(!((b?.bits ?? 0) & 4) || b?.x !== a.x || b.y !== a.y, `agent ${a.id}, step ${step}`).toBe(true);
          }
          if (step % 5 !== 0) {
            const gone = before.alive.filter(inWound).length;
            const unsure = before.alive.filter((a) => !inWound(a) && !outside(a)).length;
            expect(c.alive.length, `step ${step}`).toBeLessThanOrEqual(before.alive.length - gone);
            expect(c.alive.length, `step ${step}`).toBeGreaterThanOrEqual(before.alive.length - gone - unsure);
          }
          before = c;
        }
        expect(total(await sim.alive())).toBe(before.alive.length);
        // Released, the colony closes the wound: growth brings the dead agents of the cut back to life beside the
        // colony, and still none in the room.
        sim.run(60);
        const end = await census(sim, env);
        expect(end.alive.filter((a) => room.has(cellOf(a)))).toEqual([]);
        expect(end.alive.filter((a) => killed.has(a.id)).length).toBeGreaterThan(killed.size / 4);
        expect(end.alive.filter(inWound).length).toBeGreaterThan(wounded.length / 4);
      });

      // Without growth the cut places the agents of its wound elsewhere: the population stays. So does the switch Growth
      // and shrinkage with no growth test (Gf 0): nothing would bring the agents back. In the Jones model they go to
      // random open points (ADR 0023), also into the room. In the extended model they go back into the colony (ADR
      // 0131), and the room holds no plasm.
      it.each([
        ['growth off', 'jones', { growth: false }],
        ['growth off', 'extended', { growth: false }],
        ['the growth test off (Gf 0)', 'jones', { growthEvery: 0 }],
        ['the growth test off (Gf 0)', 'extended', { growthEvery: 0 }],
      ] as const)('places the agents of the wound elsewhere with %s in the %s model', async (_, model, patch) => {
        if (!supported()) return;
        const { sim, env, room, start } = await colony({ ...patch, model });
        expect(start.alive.filter(inWound).length).toBeGreaterThan(40);
        let placed = 0;
        for (let k = 0; k < 10; k++) {
          sim.run(1, cut(cx, cy, r));
          const c = await census(sim, env);
          expect(c.alive.length, `step ${k}`).toBe(start.alive.length);
          expect(c.most, `step ${k}`).toBe(1);
          placed = Math.max(placed, c.alive.filter((a) => room.has(cellOf(a))).length);
        }
        expect(total(await sim.alive())).toBe(start.alive.length);
        if (model === 'jones') expect(placed).toBeGreaterThan(5);
        else expect(placed).toBe(0);
        expect((await census(sim, env)).alive.filter(inWound).length).toBeLessThan(20);
      });

      // A wall painted over the colony while growth runs: every alive agent under it dies at the next step, where it
      // is, with or without the cut, in the Jones model too. With the cut held over a part of the wall, the agents of
      // the wound die as well, and an agent under the wall in the wound dies once.
      it.each([false, true])('kills an alive agent under a painted wall (the cut held: %s)', async (held) => {
        if (!supported()) return;
        const { sim } = await colony({ model: 'jones' });
        sim.paint([{ kind: 'wall', from: [30, 30], to: [58, 30], radius: 4.5 }]);
        const env = await sim.readEnv();
        const wall = (a: { x: number; y: number }) => (env[cellOf(a) * 4] ?? 0) >= 128;
        const before = await census(sim, env);
        const under = before.alive.filter(wall);
        expect(under.length).toBeGreaterThan(40);
        expect(under.filter(inWound).length).toBeGreaterThan(10);
        const wounded = held ? before.alive.filter((a) => inWound(a) && !wall(a)) : [];
        if (held) expect(wounded.length).toBeGreaterThan(10);
        expect(sim.step % 5).not.toBe(0);
        sim.run(1, held ? cut(cx, cy, r) : undefined);
        const after = await census(sim, env);
        for (const a of [...under, ...wounded])
          expect(after.agents[a.id], `agent ${a.id}`).toEqual({ ...a, bits: a.bits & 3 });
        expect(after.walled).toBe(0);
        const died = before.alive.filter((a) => !((after.agents[a.id]?.bits ?? 0) & 4));
        const unsure = held ? before.alive.filter((a) => !wall(a) && !inWound(a) && !outside(a)).length : 0;
        expect(died.length).toBeGreaterThanOrEqual(under.length + wounded.length);
        expect(died.length).toBeLessThanOrEqual(under.length + wounded.length + unsure);
        expect(total(await sim.alive())).toBe(before.alive.length - died.length);
      });
    });
  });

  describe('growth and shrinkage (ADR 0025)', () => {
    /** Growth and shrinkage on, with the rule, the extended model for two strains, and no random shrinkage. */
    const GROWTH: Partial<Settings> = {
      layout: 'empty',
      collisions: true,
      model: 'extended',
      growth: true,
      shrink: 0,
      seed: 17,
    };
    const two = [defaultStrain(0, 2), { ...defaultStrain(1, 2), share: 0.6 }];

    // The passes of growth, the start passes of a capacity and the passes for walls, built here under a long timeout:
    // the first test would pay for them, up to 12.8 s of its 60 s on SwiftShader (logic review of 2026-11-11, ADR 0010).
    beforeAll(async () => {
      const s = { ...defaultSettings(), ...GROWTH, layout: 'center' as const, density: 0.05 };
      const sim = await backend.createSim(s, 32, 32, 200, 50);
      sim.paint([{ kind: 'wall', from: [2, 2], to: [8, 2], radius: 1 }]);
      sim.run(1);
      await sim.finish();
      sim.destroy();
    }, 180_000);

    /** Alive agents, the most in one cell, the alive count per strain, and alive agents in a wall or outside. */
    async function census(sim: Sim, boundary: Boundary) {
      const { width: w, height: h } = sim;
      const env = await sim.readEnv();
      const agents = await sim.readAgents();
      const occ = occupancy(agents, w, h, boundary);
      const perStrain = [0, 0, 0, 0];
      let blocked = 0;
      for (const a of agents) {
        if (!(a.bits & 4)) continue;
        perStrain[a.bits & 3] = (perStrain[a.bits & 3] ?? 0) + 1;
        const [x, y] = [Math.floor(a.x), Math.floor(a.y)];
        const inside = x >= 0 && y >= 0 && x < w && y < h && (env[(y * w + x) * 4] ?? 0) < 128;
        if (!inside) blocked++;
      }
      return { agents, most: Math.max(0, ...occ), perStrain, blocked };
    }

    /**
     * Agents written cell by cell, with a density that rises from left to right, so that the left grows and the
     * right shrinks: each a strain by its id, as the strains own their ids (pack.ts strainEnds()).
     */
    function seedAgents(sim: Sim, s: Settings, rnd: () => number, env: Uint8Array) {
      const { width: w, height: h, agents: n } = sim;
      const ends = strainEnds(s.strains, n);
      const next = s.strains.map((_, i) => (i > 0 ? (ends[i - 1] ?? 0) : 0));
      const { cellAt } = grid(w, h, s.boundary);
      for (let c = 0; c < w * h; c++) {
        const x = c % w;
        const open = cellAt(x, Math.floor(c / w)) >= 0 && (env[c * 4] ?? 0) < 128;
        if (rnd() > 0.04 + 0.7 * (x / w) || !open) continue;
        const strain = rnd() < 0.5 ? 0 : 1;
        const id = next[strain] ?? 0;
        if (id >= (ends[strain] ?? 0)) continue;
        next[strain] = id + 1;
        const [fx, fy] = [Math.fround(0.05 + 0.9 * rnd()), Math.fround(0.05 + 0.9 * rnd())];
        sim.writeAgent(id, {
          x: x + fx,
          y: Math.floor(c / w) + fy,
          heading: Math.fround(rnd() * 6.28),
          bits: strain | 4,
        });
      }
    }

    // One step that tests growth and shrinkage, against the CPU copy of the passes (growth-reference.ts) stepped
    // from the state after the moves: a twin without growth runs the same moves. On the periodic grid with a wall
    // across its seams, in a box with a wall at its edge, and in a dish, so that windows meet the grid's edges, the
    // seam, walls and the rim. With walls, also single wall cells that touch only at their corners, where the colony
    // grows: a diagonal line across the seam of the periodic grid and from the edge of the box, and a lattice of
    // diamonds. 10 to 11 dividing agents then have an empty diagonal neighbour between two walls, and 16 to 18 one past
    // the corner of one wall cell (ADR 0025, decision 35): the CPU copy without the corner rule, and with the rule that
    // either wall blocks, fails each case with walls.
    it.each([
      ['wrap', true],
      ['box', true],
      ['dish', false],
    ] as const)('divide and die as the CPU copy of the passes does (%s, walls %s)', async (boundary, walls) => {
      const [w, h] = [64, 48];
      const n = w * h;
      const s: Settings = {
        ...defaultSettings(),
        ...GROWTH,
        boundary,
        strains: two,
        density: 1,
        growthWindow: 7,
        growthMin: 2,
        growthMax: 14,
        shrinkWindow: 3,
        shrinkMax: 5,
      };
      const plain = { ...s, growth: false, collisions: false };
      const [a, b] = [await make(plain, w, h, n), await make(plain, w, h, n)];
      let r = 5;
      const rnd = () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
      const trail = Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 < 2 ? Math.fround(400 * rnd()) : 0));
      const wall: Stroke[] = walls
        ? [
            { kind: 'wall', from: [-4, 30], to: [70, 34], radius: 1.2 },
            { kind: 'wall', from: [40, -3], to: [40, 10], radius: 1 },
          ]
        : [];
      for (const sim of [a, b]) {
        sim.paint(wall);
        if (walls) {
          const bytes = await sim.readEnv();
          for (let k = 0; k < 24; k++) bytes[(((36 + k) % h) * w + 4 + k) * 4] = 255;
          // A lattice of diamonds left of x = 24 and above y = 28, where the colony is thin and grows.
          for (let y = 0; y < 28; y++)
            for (let x = 0; x < 24; x++) if ((x + y) % 8 === 0 || (x - y + 64) % 8 === 0) bytes[(y * w + x) * 4] = 255;
          sim.writeEnv(bytes);
        }
        r = 5;
        seedAgents(sim, s, rnd, await sim.readEnv());
        sim.writeTrail(trail);
        // The rule is switched on after the agents are written: the switch builds the occupancy from them.
        sim.update({ ...s, growth: sim === a });
      }
      const env = await a.readEnv();
      a.run(1);
      b.run(1);
      const moved = await b.readAgents();
      const expected = growthStep({
        kind: kind as 'webgpu' | 'webgl2',
        settings: s,
        ...{ w, h, env, step: 0, agents: moved, counts: await b.readCounts() },
      });
      expect(Array.from(await a.readWindows())).toEqual(Array.from(expected.windows));
      const got = await a.readAgents();
      // A child is an agent that was dead after the moves, or one that shrinkage deleted and a birth took again: it
      // lies elsewhere now. Growth moves no other agent.
      const child = (g: AgentState, id: number) => {
        const m = moved[id];
        return !!(g.bits & 4) && (!m || !(m.bits & 4) || m.x !== g.x || m.y !== g.y);
      };
      const born = got.filter(child).length;
      const died = got.filter((g, id) => !(g.bits & 4) && (moved[id]?.bits ?? 0) & 4).length;
      // Both rules act in this step, and the GPU agrees with the copy on every agent.
      expect(born).toBeGreaterThan(20);
      expect(died).toBeGreaterThan(20);
      expect(got).toEqual(expected.agents);
      // Each child lies in a cell that was empty and habitable after the moves, next to a parent of its strain that
      // moved in this step, and not between two wall cells that touch at the corner between them.
      const occ = occupancy(moved, w, h, boundary);
      const counts = await b.readCounts();
      const cellIndex = (x: number, y: number) => {
        const [u, v] = boundary === 'wrap' ? [((x % w) + w) % w, ((y % h) + h) % h] : [x, y];
        return u < 0 || v < 0 || u >= w || v >= h ? -1 : v * w + u;
      };
      const isWall = (x: number, y: number) => {
        const c = cellIndex(x, y);
        return c >= 0 && (env[c * 4] ?? 0) >= 128;
      };
      const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy] as const));
      /** From cell (x, y), the neighbour at (dx, dy) is diagonal, and `n` of the two cells beside the corner are walls. */
      const beside = (x: number, y: number, [dx, dy]: readonly [number, number], n: number) =>
        dx !== 0 && dy !== 0 && Number(isWall(x + dx, y)) + Number(isWall(x, y + dy)) === n;
      for (const [id, g] of got.entries()) {
        if (!child(g, id)) continue;
        const [x, y] = [Math.floor(g.x), Math.floor(g.y)];
        expect(occ[y * w + x], `child ${id}`).toBe(0);
        expect(env[(y * w + x) * 4] ?? 0, `child ${id}`).toBeLessThan(128);
        const parents = around.filter(([dx, dy]) => {
          const c = cellIndex(x + dx, y + dy);
          return c >= 0 && (occ[c] ?? 0) > 0 && (counts[c * 4 + (g.bits & 3)] ?? 0) > 0 && !beside(x, y, [dx, dy], 2);
        });
        expect(parents.length, `child ${id}`).toBeGreaterThan(0);
      }
      // The corner rule acts: survivors that divide and have an empty diagonal neighbour between two wall cells, which
      // the rule leaves out, and ones with an empty diagonal neighbour past the corner of one wall cell, which it keeps.
      const dividers = moved.filter((m) => {
        const c = cellIndex(Math.floor(m.x), Math.floor(m.y));
        if (!(m.bits & 4) || c < 0 || (counts[c * 4 + (m.bits & 3)] ?? 0) === 0) return false;
        const [grow, keep] = [expected.windows[c * 2] ?? 0, expected.windows[c * 2 + 1] ?? 0];
        return grow >= s.growthMin && grow <= s.growthMax && keep >= s.shrinkMin && keep <= s.shrinkMax;
      });
      const corners = (n: number) =>
        dividers.filter((m) => {
          const [x, y] = [Math.floor(m.x), Math.floor(m.y)];
          return around.some((o) => {
            const t = cellIndex(x + o[0], y + o[1]);
            return t >= 0 && occ[t] === 0 && !isWall(x + o[0], y + o[1]) && beside(x, y, o, n);
          });
        }).length;
      if (walls) {
        expect(corners(2)).toBeGreaterThan(0);
        expect(corners(1)).toBeGreaterThan(0);
      }
      expect((await census(a, boundary)).most).toBe(1);
    });

    // Light stops growth (ADR 0050): one growth step against the CPU copy, with light on the upper half of the grid:
    // full light left of x = 20, and from there a light byte that rises with x. The copy without the rule gives the
    // births that the rule stops. At the strength 1 no child is born on a cell with full light.
    it.each([0.6, 1])(
      'stop births onto lit cells as the CPU copy does (Light stops growth %s)',
      async (lightGrowth) => {
        const [w, h] = [64, 48];
        const n = w * h;
        const s: Settings = { ...defaultSettings(), ...GROWTH, strains: two, density: 1, lightGrowth };
        const s0 = { ...s, lightGrowth: 0 };
        const plain = { ...s, growth: false, collisions: false };
        const [a, b] = [await make(plain, w, h, n), await make(plain, w, h, n)];
        let r = 5;
        const rnd = () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
        for (const sim of [a, b]) {
          const bytes = await sim.readEnv();
          for (let y = 0; y < 24; y++) for (let x = 0; x < w; x++) bytes[(y * w + x) * 4 + 2] = x < 20 ? 255 : x * 3;
          sim.writeEnv(bytes);
          r = 5;
          seedAgents(sim, s, rnd, bytes);
          sim.update({ ...s, growth: sim === a });
        }
        const env = await a.readEnv();
        a.run(1);
        b.run(1);
        const moved = await b.readAgents();
        const input = {
          kind: kind as 'webgpu' | 'webgl2',
          w,
          h,
          env,
          step: 0,
          agents: moved,
          counts: await b.readCounts(),
        };
        const got = await a.readAgents();
        expect(got).toEqual(growthStep({ ...input, settings: s }).agents);
        // The children on cells with a light byte of at least `least`.
        const children = (agents: readonly AgentState[], least: number) =>
          agents.filter((g, id) => {
            const m = moved[id];
            const born = !!(g.bits & 4) && (!m || !(m.bits & 4) || m.x !== g.x || m.y !== g.y);
            return born && (env[(Math.floor(g.y) * w + Math.floor(g.x)) * 4 + 2] ?? 0) >= least;
          }).length;
        const free = growthStep({ ...input, settings: s0 }).agents;
        expect(children(free, 255)).toBeGreaterThan(5);
        expect(children(free, 1) - children(got, 1)).toBeGreaterThan(5);
        if (lightGrowth === 1) expect(children(got, 255)).toBe(0);
        else expect(children(got, 255)).toBeGreaterThan(0);
        // Light stops no birth in the dark: there the rule only frees cells that a stopped parent would have claimed.
        expect(children(got, 0) - children(got, 1)).toBeGreaterThanOrEqual(children(free, 0) - children(free, 1));
      },
    );

    // Review of 2026-11-11: one growth step from fresh buffers missed what a step leaves for the next, such as claims
    // that were not cleared. Four growth steps in a row against the CPU copy, with more births than dead agents: both
    // strains run out, one of them has no dead agent at all, and the buffer of 700 agents is no power of 4. After each
    // step the twin gets the grown agents.
    it.each([
      ['wrap', 0],
      ['box', 5],
    ] as const)(
      'divide and die as the CPU copy over four steps, beyond the dead agents (%s, %i dead of A)',
      async (boundary, spare) => {
        const [w, h, n] = [64, 48, 700];
        const s: Settings = {
          ...defaultSettings(),
          ...GROWTH,
          boundary,
          strains: two,
          density: 1,
          growthWindow: 7,
          growthMin: 2,
          growthMax: 14,
          growthEvery: 1,
          shrinkEvery: 2,
          shrinkMax: 9,
        };
        const plain = { ...s, growth: false, collisions: false };
        const [a, b] = [await make(plain, w, h, n), await make(plain, w, h, n)];
        const ends = strainEnds(two, n);
        // Every id alive but `spare` of strain A: one agent per random cell.
        let r = 11;
        const rnd = () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
        const cells = Array.from({ length: w * h }, (_, c) => [c, rnd()] as const).sort((p, q) => p[1] - q[1]);
        const endA = ends[0] ?? 0;
        const alive = Array.from({ length: n }, (_, id) => id).filter((id) => id < endA - spare || id >= endA);
        const placed = alive.map((id, k) => {
          const c = cells[k]?.[0] ?? 0;
          const strain = id < endA ? 0 : 1;
          return [
            id,
            { x: (c % w) + 0.5, y: Math.floor(c / w) + 0.5, heading: Math.fround(rnd() * 6.28), bits: strain | 4 },
          ] as const;
        });
        for (const sim of [a, b]) {
          for (const [id, agent] of placed) sim.writeAgent(id, agent);
          sim.update({ ...s, growth: sim === a });
        }
        const env = await a.readEnv();
        let born = 0;
        for (let step = 0; step < 4; step++) {
          a.run(1);
          b.run(1);
          const moved = await b.readAgents();
          const expected = growthStep({
            kind: kind as 'webgpu' | 'webgl2',
            settings: s,
            ...{ w, h, env, step, agents: moved, counts: await b.readCounts() },
          });
          const got = await a.readAgents();
          expect(got, `step ${step}`).toEqual(expected.agents);
          expect(await a.alive(), `step ${step}`).toEqual(
            [0, 1].map((k) => got.filter((x) => x.bits & 4 && (x.bits & 3) === k).length),
          );
          born += got.filter((g, id) => {
            // A child lies elsewhere than the agent of its id after the moves (NaN: no such agent).
            const [x, y] = [moved[id]?.x ?? Number.NaN, moved[id]?.y ?? Number.NaN];
            return g.bits & 4 && (x !== g.x || y !== g.y);
          }).length;
          // The twin goes on from the grown agents; the rule builds its occupancy anew when it is switched on.
          got.forEach((g, id) => {
            b.writeAgent(id, g);
          });
          b.update({ ...s, collisions: false, growth: false });
          b.update({ ...s, growth: false });
        }
        expect(born).toBeGreaterThan(20);
      },
    ); // At most 0.2 s on SwiftShader on an M3 Pro, after the hook's builds: the default 60 s (ADR 0010).

    // ADR 0025, decision 35: a child goes to a diagonal neighbour only where a move from its parent's cell could go
    // (clearPath in agents.wgsl, CORNER): not between two wall cells that touch at the corner between them (the unit
    // test of growth-reference.ts has the corner of one wall cell). Walls of single cells that touch only at their
    // corners: in a box one diagonal line, and on the periodic grid two, across the seams, which part the torus into
    // two bands. The colony starts on one side, and a move cannot cross such a wall (the test of the corners above).
    // So an agent on the other side is a child that a parent placed across a corner.
    it.each(['box', 'wrap'] as const)('places no child across the corner of a wall (%s)', async (boundary) => {
      const [w, h] = [32, 32];
      const d = (x: number, y: number) => (((x - y) % w) + w) % w;
      const isWall = (x: number, y: number) => (boundary === 'wrap' ? d(x, y) % (w / 2) === 0 : x === y);
      // The side of the colony: below the diagonal in the box, the band 0 < d < 16 on the torus.
      const near = (x: number, y: number) => !isWall(x, y) && (boundary === 'wrap' ? d(x, y) < w / 2 : x > y);
      const s: Settings = {
        ...defaultSettings(),
        ...GROWTH,
        boundary,
        density: 1,
        growthEvery: 1,
        growthWindow: 3,
        growthMin: 1,
        growthMax: 9,
        shrinkEvery: 0,
      };
      const sim = await make({ ...s, growth: false, collisions: false }, w, h, w * h);
      const env = new Uint8Array(w * h * 4);
      for (let c = 0; c < w * h; c++) if (isWall(c % w, Math.floor(c / w))) env[c * 4] = 255;
      sim.writeEnv(env);
      let r = 7;
      const rnd = () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
      let placed = 0;
      for (let c = 0; c < w * h; c++) {
        const [x, y] = [c % w, Math.floor(c / w)];
        if (!near(x, y) || rnd() > 0.35) continue;
        const [fx, fy] = [Math.fround(0.05 + 0.9 * rnd()), Math.fround(0.05 + 0.9 * rnd())];
        sim.writeAgent(placed++, { x: x + fx, y: y + fy, heading: Math.fround(rnd() * 6.28), bits: 4 });
      }
      // The rule is switched on after the agents are written: the switch builds the occupancy from them.
      sim.update(s);
      sim.run(30);
      const alive = (await sim.readAgents()).filter((a) => a.bits & 4);
      const cells = alive.map((a) => [Math.floor(a.x), Math.floor(a.y)] as const);
      // The colony grows on its own side, and no agent lies in a wall or on the other side.
      expect(placed).toBeGreaterThan(100);
      expect(cells.filter(([x, y]) => near(x, y)).length).toBeGreaterThan(placed + 50);
      expect(cells.filter(([x, y]) => !near(x, y))).toEqual([]);
    });

    // Decision 9 of ADR 0025: when dead agents run out, the births that get one spread over the grid. Checked on the
    // children themselves, not with the CPU copy of place(): 40 dead agents for a few hundred births all over a grid.
    it('spreads the births that get a dead agent over the grid', async () => {
      const [w, h] = [64, 64];
      let r = 3;
      const rnd = () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
      const cells = Array.from({ length: w * h }, (_, c) => c).filter(() => rnd() < 0.06);
      const n = cells.length + 40;
      const s: Settings = { ...defaultSettings(), ...GROWTH, density: 1, growthMax: 30, shrinkEvery: 0 };
      const sim = await make({ ...s, growth: false, collisions: false }, w, h, n);
      cells.forEach((c, id) => {
        sim.writeAgent(id, { x: (c % w) + 0.5, y: Math.floor(c / w) + 0.5, heading: rnd() * 6.28, bits: 4 });
      });
      sim.update(s);
      sim.run(1);
      const children = (await sim.readAgents()).filter((a, id) => id >= cells.length && a.bits & 4);
      expect(children).toHaveLength(40);
      // In row order all 40 would lie in the top rows.
      const top = children.filter((a) => a.y < h / 2).length;
      const left = children.filter((a) => a.x < w / 2).length;
      expect(top).toBeGreaterThan(10);
      expect(top).toBeLessThan(30);
      expect(left).toBeGreaterThan(10);
      expect(left).toBeLessThan(30);
    });

    // Review of 2026-11-11: an 'auto' layout holds only the bindings that its entry point uses, and sim.ts lists them
    // by hand (GROWTH_BINDINGS). A binding missing from the list, or one that the pass no longer uses, would make the
    // pass fail with no error in its results. Each pass must take a bind group of exactly its list.
    it('binds exactly the resources that each growth pass uses', async () => {
      if (kind !== 'webgpu') return; // WebGL2 binds its textures by name
      const { device } = instance(backend, WebGpuBackend).gpu;
      const sim = await make({ ...GROWTH }, 16, 16, 4);
      type Passes = Record<string, GPUComputePipeline>;
      const kernels = (sim as unknown as { kernels: { growth(flow: boolean, territory?: boolean): Passes } }).kernels;
      const lists = GROWTH_BINDINGS as Record<string, readonly number[]>;
      const more = GROWTH_FLOW_BINDINGS as Record<string, readonly number[]>;
      const stage4 = GROWTH_TERRITORY_BINDINGS as Record<string, readonly number[]>;
      const buffer = device.createBuffer({ size: 4096, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.UNIFORM });
      const texture = device.createTexture({
        size: [16, 16],
        format: 'rgba32float',
        usage: GPUTextureUsage.TEXTURE_BINDING,
      });
      const territory = device.createTexture({
        size: [4, 16],
        format: 'r32uint',
        usage: GPUTextureUsage.TEXTURE_BINDING,
      });
      // With the flow in the tubes, the passes that decide who divides also read the flow memory, a texture with a
      // layer per strain (ADR 0031), and the uniform block of the flow (GROWTH_FLOW_BINDINGS, ADR 0029). With the rules
      // of stage 4 they read the territory, and `test` and `rank` the sink rates and the state of the sinks with the
      // keys of the paid births (GROWTH_TERRITORY_BINDINGS, ADR 0068 and ADR 0071); only then is there a pass `rank`.
      for (const [flow, rules] of [
        [false, false],
        [true, false],
        [true, true],
      ] as const) {
        const passes = kernels.growth(flow, rules);
        const names = Object.keys(lists).filter((name) => rules || (name !== 'rank' && name !== 'jones'));
        expect(Object.keys(passes).sort()).toEqual(names.sort());
        for (const [name, pipeline] of Object.entries(passes)) {
          device.pushErrorScope('validation');
          const entries: GPUBindGroupEntry[] = (lists[name] ?? []).map((binding) => ({
            binding,
            resource: { buffer },
          }));
          if (flow)
            for (const binding of more[name] ?? [])
              entries.push({
                binding,
                resource: binding === 15 ? texture.createView({ dimension: '2d-array' }) : { buffer },
              });
          if (rules)
            for (const binding of stage4[name] ?? [])
              entries.push({ binding, resource: binding === 17 ? territory.createView() : { buffer } });
          // The bindings that the lines of the rules take out (ADR 0100): `test` claims no cell then.
          const unused = rules ? ((GROWTH_TERRITORY_UNUSED as Record<string, readonly number[]>)[name] ?? []) : [];
          const kept = entries.filter((e) => !unused.includes(e.binding));
          device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: kept });
          const at = `${name}${flow ? ' with the flow' : ''}${rules ? ' and the rules of stage 4' : ''}`;
          expect((await device.popErrorScope())?.message, at).toBeUndefined();
        }
      }
      expect(Object.keys(more).sort()).toEqual(Object.keys(lists).sort());
      expect(Object.keys(stage4).sort()).toEqual(Object.keys(lists).sort());
      buffer.destroy();
      texture.destroy();
      territory.destroy();
    });

    // A colony of 40 agents grows to fill the box with a wall in it: one agent per cell, none lost or doubled, none
    // in the wall, and the stats count the agents per strain, after every step.
    it('keeps one agent per cell and the alive count of the stats after every step', async () => {
      const [w, h] = [48, 40];
      const s: Settings = {
        ...defaultSettings(),
        ...GROWTH,
        boundary: 'box',
        strains: two,
        growthEvery: 1,
        shrinkEvery: 2,
      };
      const sim = await backend.createSim({ ...s, layout: 'center', density: 0.02 }, w, h, w * h, 40);
      live.push(sim);
      sim.paint([{ kind: 'wall', from: [10, 20], to: [38, 20], radius: 1 }]);
      sim.reset();
      let most = 0;
      let peak = 0;
      for (let step = 0; step < 150; step++) {
        sim.run(1);
        const c = await census(sim, 'box');
        most = Math.max(most, c.most);
        expect(c.most, `step ${step}`).toBeLessThanOrEqual(1);
        expect(c.blocked, `step ${step}`).toBe(0);
        expect(await sim.alive(), `step ${step}`).toEqual(c.perStrain.slice(0, 2));
        peak = Math.max(peak, (c.perStrain[0] ?? 0) + (c.perStrain[1] ?? 0));
      }
      expect(most).toBe(1);
      expect(peak).toBeGreaterThan(300);
    }, 150_000); // Up to 4.6 s on SwiftShader on an M3 Pro under load (WebGL2): see ADR 0010.

    // Growth every 3 steps and shrinkage every 5: agents come to life only on steps 0, 3, 6, … and die only on
    // steps 0, 5, 10, … (step numbers from 0).
    it('tests growth and shrinkage only on the steps of their intervals', async () => {
      const [w, h] = [48, 40];
      const s: Settings = {
        ...defaultSettings(),
        ...GROWTH,
        layout: 'center',
        density: 0.05,
        growthEvery: 3,
        shrinkEvery: 5,
        shrinkWindow: 3,
        shrinkMax: 6,
      };
      const sim = await backend.createSim(s, w, h, w * h, Math.round(0.05 * w * h));
      live.push(sim);
      let before = (await sim.readAgents()).map((a) => a.bits & 4);
      const [births, deaths] = [new Set<number>(), new Set<number>()];
      for (let step = 0; step < 60; step++) {
        sim.run(1);
        const now = (await sim.readAgents()).map((a) => a.bits & 4);
        if (now.some((v, i) => v && !before[i])) births.add(step);
        if (now.some((v, i) => !v && before[i])) deaths.add(step);
        before = now;
      }
      expect([...births].every((k) => k % 3 === 0)).toBe(true);
      expect([...deaths].every((k) => k % 5 === 0)).toBe(true);
      expect(births.size).toBeGreaterThan(10);
      expect(deaths.size).toBeGreaterThan(3);
    });

    // The same seed gives the same bits, with the agents sorted every 32 steps, every step or never (WebGPU): the
    // passes read ids, not slots (ADR 0005).
    it('gives the same agents and trail in two runs, however the agents are sorted', async () => {
      const [w, h] = [64, 48];
      const s: Settings = {
        ...defaultSettings(),
        ...GROWTH,
        boundary: 'wrap',
        strains: two,
        layout: 'colonies',
        density: 0.03,
      };
      const run = async (sort: number) => {
        const sim = await backend.createSim(s, w, h, w * h, Math.round(0.03 * w * h));
        live.push(sim);
        if (sim instanceof Simulation) sim.sortInterval = sort;
        sim.run(200);
        return { agents: await sim.readAgents(), trail: Array.from(await sim.readTrail()), alive: await sim.alive() };
      };
      const first = await run(32);
      expect(first.alive[0] ?? 0).toBeGreaterThan(200);
      expect(await run(32)).toEqual(first);
      if (kind === 'webgpu') {
        expect(await run(1)).toEqual(first);
        expect(await run(0)).toEqual(first);
      }
    });

    // The capacity (ADR 0025): the buffer holds more agents than the start population. The layout places the first
    // agents of each strain, in every arena and with and without the rule, and the rest wait dead.
    it.each([
      ['mixed', 'wrap', true],
      ['bands', 'box', true],
      ['sectors', 'dish', false],
      ['mixed', 'wrap', false],
    ] as const)(
      'starts only the start population with a higher capacity (%s, %s, rule %s)',
      async (layout, boundary, rule) => {
        const [w, h] = [64, 48];
        const strains = [defaultStrain(0, 3), { ...defaultStrain(1, 3), share: 0.5 }, defaultStrain(2, 3)];
        const s: Settings = { ...defaultSettings(), layout, boundary, collisions: rule, strains, seed: 9 };
        const [n, m] = [2000, 600];
        const sim = await backend.createSim(s, w, h, n, m);
        live.push(sim);
        const c = await census(sim, boundary);
        const starts = startEnds(strains, n, m);
        const ends = strainEnds(strains, n);
        const agents = await sim.readAgents();
        agents.forEach((a, id) => {
          const strain = ends.findIndex((e) => id < e);
          expect(a.bits & 3, `agent ${id}`).toBe(strain);
          if (id >= (starts[strain] ?? 0)) expect(a.bits & 4, `agent ${id}`).toBe(0);
        });
        expect(c.perStrain.slice(0, 3)).toEqual(strainAgents(strains, m).slice(0, 3));
        expect(await sim.alive()).toEqual(c.perStrain.slice(0, 3));
        expect(c.blocked).toBe(0);
        if (rule) expect(c.most).toBe(1);
      },
    );

    // With dead agents to spare, Inoculate places agents in a scene where all agents of the start live (ADR 0023,
    // ADR 0025), one agent per cell.
    it('gives the inoculate tool agents in a full scene when the capacity holds more', async () => {
      const [w, h] = [64, 48];
      const s: Settings = { ...defaultSettings(), layout: 'mixed', collisions: true, density: 0.3, seed: 2 };
      const m = Math.round(0.3 * w * h);
      const sim = await backend.createSim(s, w, h, 2 * m, m);
      live.push(sim);
      const tool: AgentTool = { kind: AgentToolKind.inoculate, x: 32, y: 24, radius: 8, strain: 0, revive: 0.05 };
      let most = 0;
      for (let step = 0; step < 100; step++) {
        sim.run(1, tool);
        most = Math.max(most, (await census(sim, 'wrap')).most);
      }
      expect(most).toBe(1);
      expect((await sim.alive())[0] ?? 0).toBeGreaterThan(m + 50);
    });

    // The passes without growth keep the bits of the code before (ADR 0025): the start passes with the capacity code
    // at a capacity of the start population against the start passes with it cut out.
    describe('against the start passes without the capacity', () => {
      const cutOnce = (source: string, from: RegExp, to: string) => {
        if ((source.match(new RegExp(from.source, 'g')) ?? []).length !== 1)
          throw new Error(`Not found once in the shader: ${from.source}`);
        return source.replace(from, to);
      };
      const PLAIN_INIT = {
        wgsl: cutOnce(
          cutOnce(
            cutOnce(initWgsl, /\n\/\/ The capacity holds more[\s\S]*?fn starter[^\n]*\n/, '\n'),
            / && starter\(i, s\)\) \{/,
            ') {',
          ),
          /fn waiting\(a: Agent\) -> bool \{\n[^\n]*\n\}/,
          'fn waiting(a: Agent) -> bool { return (a.bits & ALIVE) == 0u && P.extra.x != EMPTY; }',
        ),
        frag: cutOnce(
          cutOnce(initFrag, /\n\/\/ The capacity holds more[\s\S]*?#endif\n/, '\n'),
          /#if CAPACITY\n[\s\S]*?#endif\n {4}if \(waits\) \{/,
          'if (P.extra.x == EMPTY) {',
        ),
      };
      let gl: { gl: WebGL2RenderingContext; floatBlend: boolean; shipped: Programs; plain: Programs } | undefined;

      // The passes of the start sources without the capacity, built here under a long timeout: a WebGPU device
      // builds every pipeline for new sources, which takes over 16 s on SwiftShader (CI).
      beforeAll(async () => {
        if (kind === 'webgpu') {
          const { device } = instance(backend, WebGpuBackend).gpu;
          const s = defaultSettings();
          const sim = await Simulation.create(device, s, 16, 16, 1, undefined, undefined, 1, PLAIN_INIT.wgsl);
          // The passes for walls of these sources too: the first test paints a wall.
          sim.paint([{ kind: 'wall', from: [2, 2], to: [8, 2], radius: 1 }]);
          sim.run(1);
          await sim.finish();
          sim.destroy();
          return;
        }
        const context = document.createElement('canvas').getContext('webgl2');
        if (!context?.getExtension('EXT_color_buffer_float'))
          throw new Error('WebGL2 with float render targets needed');
        const shipped = compile(context);
        const plain = { ...shipped, init: initProgram(context, PLAIN_INIT.frag, false) };
        const floatBlend = context.getExtension('EXT_float_blend') !== null;
        gl = { gl: context, floatBlend, shipped, plain };
        for (const programs of [shipped, plain]) {
          const sim = new GlSim(context, programs, defaultSettings(), 16, 16, 1, floatBlend);
          sim.paint([{ kind: 'wall', from: [2, 2], to: [8, 2], radius: 1 }]);
          sim.run(1);
          await sim.finish();
          sim.destroy();
        }
      }, 180_000);

      async function build(s: Settings, w: number, h: number, n: number, plain: boolean) {
        let sim: Sim;
        if (kind === 'webgpu') {
          const { device } = instance(backend, WebGpuBackend).gpu;
          sim = plain
            ? await Simulation.create(device, s, w, h, n, undefined, undefined, n, PLAIN_INIT.wgsl)
            : await backend.createSim(s, w, h, n);
        } else {
          if (!gl) throw new Error('no WebGL2 context');
          sim = new GlSim(gl.gl, plain ? gl.plain : gl.shipped, s, w, h, n, gl.floatBlend);
        }
        live.push(sim);
        return sim;
      }

      it.each([
        ['bands', 'box', true],
        ['mixed', 'wrap', true],
        ['sectors', 'dish', false],
      ] as const)('give the agents and trail of the code before (%s, %s, rule %s)', async (layout, boundary, rule) => {
        const [w, h, n] = [96, 64, 1500];
        const s: Settings = { ...defaultSettings(), layout, boundary, collisions: rule, strains: two, seed: 3 };
        const run = async (plain: boolean) => {
          const sim = await build(s, w, h, n, plain);
          sim.paint([{ kind: 'wall', from: [10, 30], to: [80, 34], radius: 2 }]);
          sim.reset();
          sim.run(40);
          return { agents: await sim.readAgents(), trail: Array.from(await sim.readTrail()) };
        };
        const shipped = await run(false);
        expect(shipped.agents.filter((a) => a.bits & 4).length).toBeGreaterThan(1000);
        expect(await run(true)).toEqual(shipped);
      });
    });
  });

  describe('pattern formation', () => {
    // Mean length of runs of below-mean cells along rows and columns: the typical lacuna width.
    function lacunaWidth(t: Float64Array, w: number, h: number) {
      const m = total(t) / t.length;
      let runs = 0;
      let cells = 0;
      const scan = (get: (i: number) => number, n: number) => {
        let run = 0;
        for (let i = 0; i < n; i++) {
          if (get(i) < m) run++;
          else if (run > 0) {
            runs++;
            cells += run;
            run = 0;
          }
        }
      };
      for (let y = 0; y < h; y++) scan((x) => t[y * w + x] ?? 0, w);
      for (let x = 0; x < w; x++) scan((y) => t[y * w + x] ?? 0, h);
      return cells / Math.max(1, runs);
    }

    // Autocorrelation half width: the typical thickness of the paths.
    function halfWidth(t: Float64Array, w: number, h: number) {
      const m = total(t) / t.length;
      const v = total(t.map((x) => (x - m) ** 2)) / t.length;
      for (let r = 1; r < w / 2; r++) {
        let c = 0;
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const a = (t[y * w + x] ?? 0) - m;
            c += a * ((t[y * w + ((x + r) % w)] ?? 0) - m) + a * ((t[((y + r) % h) * w + x] ?? 0) - m);
          }
        if (c / (2 * t.length * v) < 0.5) return r;
      }
      return w / 2;
    }

    // Jones 2010, Fig. 10: %p 15, SA 45, RA 45, collisions, 500 steps on a 200² lattice.
    async function grow(sensorOffset: number) {
      const [size, density] = [200, 0.15];
      const strain = { ...defaultStrain(0), sensorOffset, sensorAngle: 45, rotationAngle: 45 };
      const sim = await make(
        { density, seed: 3, collisions: true, strains: [strain] },
        size,
        size,
        Math.round(density * size * size),
      );
      sim.run(500);
      const t = lane(await sim.readTrail());
      return { sensorOffset, lacuna: lacunaWidth(t, size, size), half: halfWidth(t, size, size) };
    }

    // 2000 WebGPU steps on SwiftShader (CPU) took 102 to over 240 s on GitHub runners (not profiled). On macOS
    // SwiftShader a step of this test takes 19 ms with the tiled diffuse pass and 4.1 ms without the tile; the
    // tile stays because Metal runs it faster (docs/knowledge-base/webgpu-platform.md).
    it(
      'forms networks whose scale grows with the sensor offset (Jones 2010, Fig. 10)',
      { timeout: 1_200_000 },
      async () => {
        const runs = [];
        for (const so of [3, 9, 15, 25]) runs.push(await grow(so));
        console.info('pattern scale', runs);
        for (let i = 1; i < runs.length; i++) {
          expect(runs[i]?.lacuna).toBeGreaterThan(runs[i - 1]?.lacuna ?? Infinity);
          expect(runs[i]?.half).toBeGreaterThanOrEqual(runs[i - 1]?.half ?? Infinity);
        }
        expect(runs.at(-1)?.lacuna).toBeGreaterThan(2 * (runs[0]?.lacuna ?? Infinity));
      },
    );
  });

  // How food, light and walls look (render.wgsl, gl/glsl/render.frag, ADR 0009). The captures use the
  // fallback exposure of a backend without auto levels: forget() drops them.
  describe('food, light and walls on screen', () => {
    const [W, H] = [64, 48];
    const SIZE = 192;
    const cyan = { ...defaultStrain(0), color: '#3fc1c9' };

    // The drop shadow, the light and the body of a wall against the formulas of scene() and walls(), so that a change
    // of their numbers fails a test: in the review of the scent view (2026-11-11) a paper shadow of 0.2 instead of 0.3
    // passed all of them. No trail, so the bare dish lies below the light and the walls. Each pixel looked at sits on a
    // cell centre, where the spline weighs the 3 × 3 cells 0.125, 0.75 and 0.125 per axis.
    it.each(['glow', 'gel', 'paper'] as const)(
      'draw the shadow and body of walls and the light as their formulas say (%s)',
      async (style) => {
        const settings: Settings = {
          ...defaultSettings(),
          style,
          layout: 'empty',
          strains: [defaultStrain(0)],
          bloom: 0,
        };
        backend.forget();
        const sim = await make(settings, W, H, 1);
        sim.paint([
          { kind: 'wall', from: [20, 10], to: [20, 38], radius: 7 },
          { kind: 'light', from: [46, 30], to: [46, 30], radius: 6 },
        ]);
        const shape = await sim.readShape();
        // 8 pixels per cell; the pixel 8c, 8r − 96 has its centre on the centre of cell c, r.
        const [cw, ch] = [512, 192];
        const img = await backend.capture(sim, settings, { center: [32.4375, 24.4375], scale: 1 / 8 }, cw, ch);
        const bg = hexToLinear(BACKGROUND[style]);
        const k = { glow: 0.75, gel: 0.6, paper: 0.3 }[style];
        const tint = style === 'paper' ? [-0.04, -0.03, -0.12] : [0.22, 0.2, 0.12];
        const albedo = { glow: [0.05, 0.055, 0.065], gel: [0.11, 0.1, 0.08], paper: [0.68, 0.66, 0.62] }[style];
        const specular = { glow: 0.06, gel: 0.3, paper: 0.04 }[style];
        const sun = Math.hypot(-0.45, -0.6, 0.65);
        const half = Math.hypot(-0.45 / sun, -0.6 / sun, 0.65 / sun + 1);
        // A flat top (rimNormal() is (0, 0, 1) from 1.5 cells inside the outline on): the light from above.
        const body = albedo.map((a) => a * (0.35 + 0.9 * (0.65 / sun)) + specular * ((0.65 / sun + 1) / half) ** 40);
        const CENTRE = [0.125, 0.75, 0.125];
        const spline = (c: number, r: number, lane: number) => {
          let v = 0;
          for (let j = 0; j < 3; j++)
            for (let i = 0; i < 3; i++)
              v += (CENTRE[i] ?? 0) * (CENTRE[j] ?? 0) * ((shape[((r + j - 1) * W + c + i - 1) * 4 + lane] ?? 0) / 255);
          return v;
        };
        let [worst, shadowed, lit, walls] = [0, 0, 0, 0];
        for (let r = 13; r < 35; r++)
          for (let c = 1; c < 63; c++) {
            const [x, y] = [8 * c, 8 * r - 96];
            const own = ((shape[(r * W + c) * 4] ?? 0) / 255 - 0.5) * 8;
            const wall = (spline(c, r, 0) - 0.5) * 8;
            const cover = own > 0 !== wall > 0 ? own : wall;
            let want: number[];
            if (cover < -0.1) {
              const shadow = Math.min(Math.max(spline(c, r, 3), 0), 1);
              const light = Math.min(Math.max(spline(c, r, 2), 0), 1);
              want = bg.map((b, i) => (b + light * (tint[i] ?? 0)) * (1 - k * shadow));
              if (shadow > 0.05) shadowed++;
              if (light > 0.5) lit++;
            } else if (cover > 0.1 && wall >= 1.5) {
              want = body;
              walls++;
            } else continue; // the outline and the bevel
            for (let i = 0; i < 3; i++)
              worst = Math.max(worst, Math.abs((img.data[(y * cw + x) * 4 + i] ?? 0) - toByte(want[i] ?? 0)));
          }
        expect([shadowed > 20, lit > 20, walls > 100]).toEqual([true, true, true]);
        expect(worst).toBeLessThanOrEqual(2);
      },
    );

    // With food over the trail at 90 % opacity (before), the trail changed the colour on food by a tenth of
    // what it changes on the bare dish. The gel style lets 60 % of the flake show through its trail
    // (GEL_CLEAR), so there the trail changes the colour on food by less: 23 % of the bare change on Metal.
    it.each([
      ['glow', 0.5],
      ['gel', 0.15],
      ['paper', 0.5],
    ] as const)('draw food below the trail, so the trail on food shows (%s)', async (style, share) => {
      backend.forget();
      const settings: Settings = { ...defaultSettings(), style, layout: 'empty', strains: [cyan], bloom: 0 };
      const sim = await make(settings, W, H, 1);
      sim.paint([{ kind: 'food', from: [32, 24], to: [32, 24], radius: 10 }]);
      const view: View = { center: [32, 24], scale: 1 / 4 };
      const capture = async (t: number) => {
        sim.writeTrail(Float32Array.from({ length: W * H * 4 }, (_, i) => (i % 4 === 0 ? t : 0)));
        return backend.capture(sim, settings, view, SIZE, SIZE);
      };
      const [none, some] = [await capture(0), await capture(1.5 / (0.4 / equilibrium(settings)))];
      const onFood = colorDiff(none, some, 96, 96); // the centre of the food
      const bare = colorDiff(none, some, 24, 96); // grid (14, 24)
      expect(bare).toBeGreaterThan(60);
      expect(onFood).toBeGreaterThan(share * bare);
    });

    // The gel style draws its trail as an opaque gel: food under a thick trail vanished (Shortest path, owner
    // decision D2: food B reads as food in every style). The flake now shows through it, grain and outline.
    it('show food below the thick trail of the gel style', async () => {
      backend.forget();
      const settings: Settings = { ...defaultSettings(), style: 'gel', layout: 'empty', strains: [cyan], bloom: 0 };
      const sim = await make(settings, W, H, 1);
      sim.paint([{ kind: 'food', from: [32, 24], to: [32, 24], radius: 6 }]);
      sim.paint([{ kind: 'light', from: [2, 2], to: [2, 2], radius: 1 }]); // keeps the environment pass on
      const thick = 6 / (0.4 / equilibrium(settings)); // far above the level where the gel turns opaque
      sim.writeTrail(Float32Array.from({ length: W * H * 4 }, (_, i) => (i % 4 === 0 ? thick : 0)));
      const view: View = { center: [32, 24], scale: 1 / 8 };
      const food = await backend.capture(sim, settings, view, SIZE, SIZE);
      sim.paint([{ kind: 'erase', from: [32, 24], to: [32, 24], radius: 12 }]);
      const none = await backend.capture(sim, settings, view, SIZE, SIZE);
      // The middle of the food (grid 32, 24), its outline (grid 37.5, 24) and the gel beside it (grid 40, 24).
      expect(colorDiff(food, none, 96, 96)).toBeGreaterThan(60);
      expect(colorDiff(food, none, 140, 96, 0)).toBeGreaterThan(60);
      expect(colorDiff(food, none, 160, 96, 0)).toBeLessThanOrEqual(6);
    });

    it('draw the agents on food in collision mode as trail, and only on food (presence)', async () => {
      if (!backend.supportsCollisions) return; // WebGL2 without float blending has no collision mode
      backend.forget();
      const base: Settings = { ...defaultSettings(), layout: 'empty', strains: [defaultStrain(0)], bloom: 0 };
      const sim = await make(base, W, H, 2);
      sim.paint([{ kind: 'food', from: [32, 24], to: [32, 24], radius: 10 }]);
      sim.writeAgent(0, { x: 32.5, y: 24.5, heading: 0, bits: 4 }); // on food
      sim.writeAgent(1, { x: 8.5, y: 8.5, heading: 0, bits: 4 }); // on the bare dish
      const rule = { ...base, collisions: true };
      sim.update(rule); // switching the rule on builds the occupancy
      const view: View = { center: [32, 24], scale: 1 / 4 };
      for (const style of ['glow', 'gel', 'paper'] as const) {
        const on = await backend.capture(sim, { ...rule, style }, view, SIZE, SIZE);
        const off = await backend.capture(sim, { ...base, style }, view, SIZE, SIZE);
        // One agent alone shows at about half the level (the spline spreads it over 3 × 3 cells); food packed
        // with agents shows at the full level. The dither moves each channel by at most 1 per capture.
        expect(colorDiff(on, off, 98, 98), `${style}: the agent on food`).toBeGreaterThan(30);
        expect(colorDiff(on, off, 2, 34, 0), `${style}: the agent on the bare dish`).toBeLessThanOrEqual(6);
        expect(colorDiff(on, off, 82, 98, 0), `${style}: food without an agent`).toBeLessThanOrEqual(6);
      }
    });

    it('show agents that stayed put in the agents style in collision mode, each agent once', async () => {
      if (!backend.supportsCollisions) return;
      const base: Settings = { ...defaultSettings(), layout: 'empty', boundary: 'box', strains: [defaultStrain(0)] };
      const rule = { ...base, collisions: true };
      const sim = await make(rule, W, H, 2);
      sim.writeAgent(0, { x: 0.5, y: 10.5, heading: Math.PI, bits: 4 }); // faces the box edge: blocked
      sim.writeAgent(1, { x: 30.5, y: 10.5, heading: 0, bits: 4 }); // free: moves to x = 31.5
      sim.run(1);
      expect(total(await sim.readCounts())).toBe(1);
      const view: View = { center: [16, 16], scale: 1 / 4 };
      const on = await backend.capture(sim, { ...rule, style: 'agents' }, view, SIZE, SIZE);
      const off = await backend.capture(sim, { ...base, style: 'agents' }, view, SIZE, SIZE);
      // Grid (0.5, 10.5) is pixel (34, 74), grid (31.5, 10.5) pixel (158, 74).
      expect(luma(on, 34, 74)).toBeGreaterThan(80);
      expect(luma(off, 34, 74)).toBeLessThan(4); // without the rule only agents that moved show
      expect(luma(on, 158, 74)).toBeGreaterThan(80);
      // Each agent once: the agent that stayed shows as bright as the one that moved. With the rule the style draws
      // the share of the cells near a pixel that hold an agent (ADR 0114), so its level differs from the style without.
      expect(Math.abs(luma(on, 34, 74) - luma(on, 158, 74))).toBeLessThanOrEqual(2);
    });

    // Paper: the food's rim is a dark outline on a light dish. At 16 pixels per cell, the outline must lie on
    // the brush circle, not on the cells (before, it followed their edges: up to 0.7 cells off).
    it('draw the outline of food on the brush circle, between the cells', async () => {
      const settings: Settings = { ...defaultSettings(), style: 'paper', layout: 'empty', strains: [defaultStrain(0)] };
      const sim = await make(settings, W, H, 1);
      const [cx, cy, r] = [32.4, 24.2, 5.3];
      sim.paint([{ kind: 'food', from: [cx, cy], to: [cx, cy], radius: r }]);
      const scale = 1 / 16;
      const img = await backend.capture(sim, settings, { center: [cx, cy], scale }, SIZE, SIZE);
      const dish = luma(img, 2, 2, 0);
      let worst = 0;
      for (let k = 0; k < 24; k++) {
        const [dx, dy] = [Math.cos((k / 24) * 2 * Math.PI), Math.sin((k / 24) * 2 * Math.PI)];
        // Walk in from outside the disc to the first pixel that is clearly darker than the dish.
        let found = NaN;
        for (let t = 95; t > 60; t -= 0.25) {
          const [x, y] = [Math.round(96 + dx * t - 0.5), Math.round(96 + dy * t - 0.5)];
          if (luma(img, x, y, 0) < dish - 25) {
            found = Math.hypot(x + 0.5 - 96, y + 0.5 - 96) * scale;
            break;
          }
        }
        worst = Math.max(worst, Math.abs(found - r));
      }
      expect(worst).toBeLessThan(0.1);
    });

    // Paper: the bevel of a round wall is lit by the direction of its outline. Bilinear interpolation of the
    // distances bends that direction at every cell edge, which showed as seams along the rim; the spline does
    // not. Along a circle in the middle of the bevel, neighbouring samples half a pixel apart must stay
    // within the dither of each other.
    it('light the bevel of a round wall without seams at the cell edges', async () => {
      const settings: Settings = { ...defaultSettings(), style: 'paper', layout: 'empty', strains: [defaultStrain(0)] };
      const sim = await make(settings, W, H, 1);
      const [cx, cy, r] = [32.3, 24.4, 6.2];
      sim.paint([{ kind: 'wall', from: [cx, cy], to: [cx, cy], radius: r }]);
      const scale = 1 / 12;
      const img = await backend.capture(sim, settings, { center: [cx, cy], scale }, SIZE, SIZE);
      // Luma at a canvas position, bilinear between pixel centres.
      const at = (x: number, y: number) => {
        const [x0, y0] = [Math.floor(x - 0.5), Math.floor(y - 0.5)];
        const [fx, fy] = [x - 0.5 - x0, y - 0.5 - y0];
        const l = (i: number, j: number) => luma(img, x0 + i, y0 + j, 0);
        return (l(0, 0) * (1 - fx) + l(1, 0) * fx) * (1 - fy) + (l(0, 1) * (1 - fx) + l(1, 1) * fx) * fy;
      };
      const radius = (r - 0.75) / scale;
      const n = Math.round(2 * Math.PI * radius * 2);
      const ring = Array.from({ length: n }, (_, k) => {
        const a = (k / n) * 2 * Math.PI;
        return at(96 + radius * Math.cos(a), 96 + radius * Math.sin(a));
      });
      const steps = ring.map((v, k) => Math.abs(v - (ring[(k + 1) % n] ?? v)));
      expect(Math.max(...ring) - Math.min(...ring)).toBeGreaterThan(50); // the light changes around the ring
      // Measured on Metal: at most 1.0 with the spline, 6.5 with bilinear weights (2026-11-10).
      expect(Math.max(...steps)).toBeLessThan(3);
    });

    it('repeat the grain of food with the grid, so food across the wrap seam shows no seam', async () => {
      const settings: Settings = { ...defaultSettings(), style: 'paper', layout: 'empty', strains: [defaultStrain(0)] };
      const sim = await make(settings, W, H, 1);
      sim.paint([{ kind: 'food', from: [0, 20], to: [2, 28], radius: 9 }]); // across x = 0
      const capture = (x: number, y: number) =>
        backend.capture(sim, settings, { center: [x, y], scale: 1 / 8 }, SIZE, SIZE);
      const seam = await capture(0, 24);
      expect(maxDiff(seam, await capture(W, 24))).toBeLessThanOrEqual(2);
      expect(maxDiff(seam, await capture(-W, 24 + H))).toBeLessThanOrEqual(2);
      // The grain is there: food pixels on both sides of the seam vary by more than the dither.
      const row = Array.from({ length: 64 }, (_, i) => luma(seam, 64 + i, 96, 0));
      expect(Math.max(...row) - Math.min(...row)).toBeGreaterThan(8);
    });

    // 47 and 246 are sides where a float floor(c / side) was not exact on an Apple M3 Pro: the WebGL2 view drew
    // cell W from the next row and row H from outside the grid (view.glsl and render.frag, ADR 0023). Food and trail
    // across both seams of a 47 × 246 grid look the same from every side of the seams.
    it.each(['paper', 'gel', 'glow'] as const)(
      'draw food and trail across both seams of a grid of 47 × 246 cells without a seam (%s)',
      async (style) => {
        backend.forget();
        const [w, h] = [47, 246];
        const settings: Settings = { ...defaultSettings(), style, layout: 'empty', strains: [cyan], bloom: 0 };
        const sim = await make(settings, w, h, 1);
        sim.paint([{ kind: 'food', from: [0, 0], to: [2, 1], radius: 5 }]); // across x = 0 and y = 0
        const level = 1 / (0.4 / equilibrium(settings));
        sim.writeTrail(
          Float32Array.from({ length: w * h * 4 }, (_, i) => (i % 4 ? 0 : (((i >> 2) * 37) % 11) * level)),
        );
        const capture = (x: number, y: number) =>
          backend.capture(sim, settings, { center: [x, y], scale: 1 / 8 }, SIZE, SIZE);
        const seam = await capture(0, 0);
        for (const [x, y] of [
          [w, 0],
          [0, h],
          [w, h],
          [-w, -h],
        ] as const)
          expect(maxDiff(seam, await capture(x, y)), `centre (${x}, ${y})`).toBeLessThanOrEqual(2);
      },
    );

    it('anti-alias the edge of the box and the rim of the dish', async () => {
      backend.forget();
      for (const boundary of ['box', 'dish'] as const) {
        const settings: Settings = {
          ...defaultSettings(),
          boundary,
          layout: 'empty',
          strains: [defaultStrain(0)],
          bloom: 0,
        };
        const sim = await make(settings, W, H, 1);
        sim.writeTrail(
          Float32Array.from({ length: W * H * 4 }, (_, i) => (i % 4 === 0 ? 2 / (0.4 / equilibrium(settings)) : 0)),
        );
        // The left edge of the box (x = 0) and the left of the dish rim (x = 9.32, ADR 0027) cross pixel 94 at 4 px per
        // cell.
        const x = (boundary === 'box' ? 0 : W / 2 - dishRadius(W, H)) + 0.3;
        const img = await backend.capture(sim, settings, { center: [x, 24], scale: 1 / 4 }, SIZE, SIZE);
        const [out, edge, inside] = [luma(img, 90, 96, 0), luma(img, 94, 96, 0), luma(img, 100, 96, 0)];
        expect(inside - out, boundary).toBeGreaterThan(100);
        expect(edge, boundary).toBeGreaterThan(out + 0.05 * (inside - out));
        expect(edge, boundary).toBeLessThan(out + 0.95 * (inside - out));
      }
    });

    // An eraser exactly over a stroke leaves the distance to the old outline at almost 0 along it. Without the
    // hold after subtractions, faint food outlines stayed there when zoomed out; with the shadow taken from those
    // distances instead of from env, the drop shadow of an erased wall stayed (up to 29 levels in paper).
    // The bytes held at 1.5 cells outside were covered when zoomed out past 3 cells per pixel (the coverage ramp
    // is a pixel wide): up to 35 levels at 4 cells per pixel and 108 at 8 in gel, and a larger eraser left a crease
    // 2 cells outside. Every zoom the engine allows (up to 8 cells per pixel, engine.ts zoomAt), every style.
    it('leave nothing on screen after erasing what was painted', async () => {
      for (const style of ['paper', 'glow', 'gel'] as const) {
        const settings: Settings = { ...defaultSettings(), style, layout: 'empty', strains: [defaultStrain(0)] };
        const sim = await make(settings, W, H, 1);
        const views = [1 / 2, 1 / 6, 1 / 30, 1.5, 4, 8].map((scale): View => ({ center: [32.2, 24.3], scale }));
        const empty = await Promise.all(views.map((view) => backend.capture(sim, settings, view, SIZE, SIZE)));
        const strokes: [Stroke, number][] = [
          [{ kind: 'food', from: [32.2, 24.3], to: [32.2, 24.3], radius: 4.3 }, 0],
          [{ kind: 'food', from: [31.6, 23.9], to: [31.6, 23.9], radius: 6.7 }, 0],
          [{ kind: 'wall', from: [20, 20], to: [44, 30], radius: 2 }, 0],
          [{ kind: 'food', from: [10, 40], to: [26, 41.5], radius: 3.2 }, 0],
          [{ kind: 'wall', from: [48, 8], to: [56, 12], radius: 2.5 }, 2.5],
          [{ kind: 'food', from: [12, 10], to: [12, 10], radius: 3 }, 3],
        ];
        for (const [stroke, wider] of strokes) {
          sim.paint([stroke]);
          sim.paint([{ ...stroke, kind: 'erase', radius: stroke.radius + wider }]);
        }
        expect(sim.hasEnvironment).toBe(true);
        for (const [k, view] of views.entries()) {
          const img = await backend.capture(sim, settings, view, SIZE, SIZE);
          expect(maxDiff(img, empty[k] ?? img), `${style}, ${1 / view.scale} px per cell`).toBeLessThanOrEqual(2);
        }
      }
    });

    /** The largest difference of one channel between pixels next to each other in a row. */
    function largestStep(img: ImageData) {
      let worst = 0;
      for (let y = 0; y < img.height; y++)
        for (let x = 1; x < img.width; x++)
          for (let k = 0; k < 3; k++) {
            const i = (y * img.width + x) * 4 + k;
            worst = Math.max(worst, Math.abs((img.data[i] ?? 0) - (img.data[i - 4] ?? 0)));
          }
      return worst;
    }

    // The light of a cell reaches into the cells around it through the spline. When only the cell under a pixel
    // decided whether the pass rebuilds anything, a cell next to the light that held none dropped it: the lit area
    // ended in steps along the cell edges, 57 levels in glow at 10 px per cell (Metal). The 3 × 3 cells: 8.
    it.each(['glow', 'gel'] as const)(
      'draw the edge of a small light without steps at the cell edges (%s)',
      async (style) => {
        backend.forget();
        const settings: Settings = {
          ...defaultSettings(),
          style,
          layout: 'empty',
          strains: [defaultStrain(0)],
          bloom: 0,
        };
        const sim = await make(settings, W, H, 1);
        const [cx, cy] = [32.3, 24.2];
        sim.paint([{ kind: 'light', from: [cx, cy], to: [cx, cy], radius: 3.6 }]);
        const img = await backend.capture(sim, settings, { center: [cx, cy], scale: 0.1 }, 140, 140);
        expect(largestStep(img)).toBeLessThanOrEqual(12);
      },
    );

    // The spline weighs the cell under a point 0.5625 at its centre: food or a hole thinner than about half a cell
    // came out on the other side of its outline there, unlike `env`, and so did a ring of single cells that an
    // eraser left along the edge of food. Every cell centre must be drawn as `env` holds it.
    it('draw food and holes thinner than a cell where env holds them', async () => {
      const settings: Settings = { ...defaultSettings(), style: 'paper', layout: 'empty', strains: [defaultStrain(0)] };
      const sim = await make(settings, W, H, 1);
      for (const [i, r] of [0.3, 0.45].entries()) {
        sim.paint([{ kind: 'food', from: [6.5 + 6 * i, 6.5], to: [6.5 + 6 * i, 6.5], radius: r }]);
        sim.paint([{ kind: 'food', from: [8.5 + 6 * i, 18.5], to: [8.5 + 6 * i, 18.5], radius: 4 }]);
        sim.paint([{ kind: 'erase', from: [8.5 + 6 * i, 18.5], to: [8.5 + 6 * i, 18.5], radius: r }]);
      }
      // Food of radius 10 less an eraser of radius 9.6: single cells along a ring.
      sim.paint([{ kind: 'food', from: [40.5, 24.5], to: [40.5, 24.5], radius: 10 }]);
      sim.paint([{ kind: 'erase', from: [40.5, 24.5], to: [40.5, 24.5], radius: 9.6 }]);
      const [env, shape] = [await sim.readEnv(), await sim.readShape()];
      // 16 px per cell: the centre of cell (x, y) is pixel (16x + 8, 16y + 8), a 32nd of a cell from it.
      const img = await backend.capture(sim, settings, { center: [W / 2, H / 2], scale: 1 / 16 }, W * 16, H * 16);
      const wrong: string[] = [];
      let [food, near] = [0, 0];
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          const byte = shape[i + 1] ?? 0;
          if (byte > 125 && byte < 130) continue; // the outline passes within a 32nd of a cell of the centre
          const p = ((y * 16 + 8) * W * 16 + x * 16 + 8) * 4;
          const drawn = (img.data[p] ?? 0) - (img.data[p + 2] ?? 0) > 30; // the flake is yellow, the dish grey
          const held = (env[i + 1] ?? 0) >= 128;
          if (held) food++;
          if (!held && byte > 0) near++;
          if (drawn !== held) wrong.push(`${x},${y}: env ${env[i + 1]}, byte ${byte}, drawn ${drawn}`);
        }
      expect(wrong).toEqual([]);
      expect(food).toBeGreaterThan(90);
      expect(near).toBeGreaterThan(90);
    });

    // An outline that touches the edge of a closed arena must stay whole up to it: the renderer reads the cells
    // inside instead of wrapping (box), or instead of the cells outside the dish, which a dish leaves alone. Food
    // (yellow against the grey dish) along a line a quarter cell inside the edge starts where it starts 3 cells in.
    it.each(['box', 'dish'] as const)('draw outlines whole up to the edge of the arena (%s)', async (boundary) => {
      const settings: Settings = {
        ...defaultSettings(),
        style: 'paper',
        boundary,
        layout: 'empty',
        strains: [defaultStrain(0)],
      };
      const sim = await make(settings, W, H, 1);
      // Box: down from the top edge (y = 0). Dish: from the middle out through the left of the rim (x = 9.32).
      const box = boundary === 'box';
      sim.paint([{ kind: 'food', from: box ? [32, -2] : [32, 24], to: box ? [32, 30] : [2, 24], radius: 2.56 }]);
      const centre: [number, number] = box ? [32, 2] : [11, 24];
      const img = await backend.capture(sim, settings, { center: centre, scale: 1 / 8 }, 96, 96);
      // The first pixel of food on the line `at` cells inside the edge, counted across the stroke.
      const outlineAt = (at: number) => {
        const k = Math.floor(((box ? 0 : W / 2 - dishRadius(W, H)) + at - centre[box ? 1 : 0]) * 8 + 48);
        for (let s = 0; s < 96; s++) {
          const i = ((box ? k : s) * 96 + (box ? s : k)) * 4;
          if ((img.data[i] ?? 0) - (img.data[i + 2] ?? 0) > 30) return s;
        }
        return NaN;
      };
      expect(Math.abs(outlineAt(0.25) - outlineAt(3))).toBeLessThanOrEqual(1);
    });

    // The renderer reads a cell inside the dish for each cell outside its rim (render.wgsl shapeIndex and shapeCells,
    // view.glsl shapeAt). That rim must be the dish's own, 0.945 of the short side (ADR 0027): with the rim of before,
    // the cells between both rims read their own bytes, and the outline of food bent there by 2 to 3 pixels at 32 pixels
    // per cell (up to 187 levels). At 64 pixels per cell the food's upper edge, y = 24 − 2.56, lies on its row from 0.25
    // to 2.75 cells inside the rim.
    it('draw the outline of food straight up to the rim of the dish, zoomed in', async () => {
      const settings: Settings = {
        ...defaultSettings(),
        style: 'paper',
        boundary: 'dish',
        layout: 'empty',
        strains: [defaultStrain(0)],
      };
      const sim = await make(settings, W, H, 1);
      sim.paint([{ kind: 'food', from: [32, 24], to: [2, 24], radius: 2.56 }]);
      const rim = W / 2 - dishRadius(W, H);
      const centre: [number, number] = [rim + 1.5, 24 - 2.56];
      const img = await backend.capture(sim, settings, { center: centre, scale: 1 / 64 }, 256, 128);
      const edgeAt = (at: number) => {
        const k = Math.floor((rim + at - centre[0]) * 64 + 128);
        for (let y = 0; y < 128; y++) {
          const i = (y * 256 + k) * 4;
          if ((img.data[i] ?? 0) - (img.data[i + 2] ?? 0) > 30) return y;
        }
        return NaN;
      };
      for (const at of [0.25, 0.5, 1, 2, 2.75])
        expect(Math.abs(edgeAt(at) - 64), `${at} cells inside`).toBeLessThanOrEqual(1);
    });

    // Walls hold no trail (diffuse.wgsl), and their cells step along a slanted wall. Where the wall's smooth outline
    // no longer covered a step, the trail fell to nothing towards it: a saw tooth with the period of the cells,
    // lit as dark teeth in the gel style (up to 78 levels, Metal), and in glow and paper up to 82 levels within half
    // a cell of the wall. A wall's cells now take the trail around them. On the side away from the drop shadow.
    it.each(['gel', 'glow', 'paper'] as const)(
      'draw the trail along a slanted wall without a saw tooth (%s)',
      async (style) => {
        const settings: Settings = {
          ...defaultSettings(),
          style,
          layout: 'empty',
          strains: [defaultStrain(0)],
          bloom: 0,
        };
        const sim = await make(settings, W, H, 1);
        const [a, b]: [[number, number], [number, number]] = [
          [8, 10],
          [56, 40],
        ];
        sim.paint([{ kind: 'wall', from: a, to: b, radius: 2 }]);
        // Thick trail everywhere but in the wall's cells, as diffusion leaves it.
        const env = await sim.readEnv();
        const thick = 4 / (0.4 / equilibrium(settings));
        sim.writeTrail(
          Float32Array.from({ length: W * H * 4 }, (_, i) => (i % 4 === 0 && (env[i] ?? 0) < 128 ? thick : 0)),
        );
        backend.forget();
        const scale = 1 / 8;
        const centre: [number, number] = [32, 25];
        const img = await backend.capture(sim, settings, { center: centre, scale }, SIZE, SIZE);
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const [dx, dy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
        // Over 12 cells along the wall, a quarter and a half cell outside its outline, above it.
        for (const off of [2.25, 2.5]) {
          const line: number[] = [];
          for (let t = -6; t <= 6; t += 0.05) {
            const [gx, gy] = [centre[0] + dx * t + dy * off, centre[1] + dy * t - dx * off];
            line.push(
              luma(
                img,
                Math.floor((gx - centre[0]) / scale + SIZE / 2),
                Math.floor((gy - centre[1]) / scale + SIZE / 2),
                0,
              ),
            );
          }
          expect(Math.max(...line) - Math.min(...line), `${off - 2} cells outside`).toBeLessThan(16);
        }
      },
    );

    // A thin wall's distance has a crease along its middle line, and the spline smooths a crease differently at
    // every position against the grid: the lit ridge of a thin wall showed beads with the period of the cells,
    // 9 to 14 levels along it (Metal). The outline pass rounds the distance off near that line.
    it.each(['paper', 'gel'] as const)('light the ridge of a thin wall without beads (%s)', async (style) => {
      const settings: Settings = { ...defaultSettings(), style, layout: 'empty', strains: [defaultStrain(0)] };
      const sim = await make(settings, W, H, 1);
      sim.paint([{ kind: 'wall', from: [8.2, 0.3], to: [56.2, 48.3], radius: 1 }]);
      const scale = 1 / 15;
      const centre: [number, number] = [32.2, 24.3];
      const img = await backend.capture(sim, settings, { center: centre, scale }, SIZE, SIZE);
      const ridge = Array.from({ length: 200 }, (_, k) => {
        const t = -4 + (8 * k) / 200;
        const [gx, gy] = [centre[0] + t * Math.SQRT1_2, centre[1] + t * Math.SQRT1_2];
        return luma(
          img,
          Math.floor((gx - centre[0]) / scale + SIZE / 2),
          Math.floor((gy - centre[1]) / scale + SIZE / 2),
          0,
        );
      });
      expect(Math.max(...ridge) - Math.min(...ridge)).toBeLessThanOrEqual(5);
    });

    // Without anything painted the renderer must take the pass without food, light and walls (render.ts,
    // gl/backend.ts), which never reads `shape`: with garbage in `shape` it draws as before. Once something is
    // painted, the other pass reads the garbage. Every style, collisions on (presence, gel heights).
    it('draw without the environment until something is painted', async () => {
      const collisions = backend.supportsCollisions;
      const settings: Settings = {
        ...defaultSettings(),
        layout: 'empty',
        collisions,
        density: 0.5,
        strains: [defaultStrain(0)],
      };
      const sim = await make(settings, W, H, (W * H) / 2);
      sim.run(5);
      const view: View = { center: [W / 2, H / 2], scale: 1 / 2 };
      const captures = () =>
        Promise.all(STYLES.map((style) => backend.capture(sim, { ...settings, style }, view, SIZE, SIZE)));
      const clean = await captures();
      // Every cell deep inside food.
      const garbage = Uint8Array.from({ length: W * H * 4 }, (_, i) => (i % 4 === 1 ? 255 : 0));
      if (kind === 'webgpu') {
        const s = instance(sim, Simulation);
        s.device.queue.writeBuffer(s.shape, 0, garbage);
      } else {
        const gl = canvas.getContext('webgl2');
        if (!gl) throw new Error('The WebGL2 backend has no context.');
        gl.bindTexture(gl.TEXTURE_2D, instance(sim, GlSim).shapeTexture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, garbage);
      }
      const ignored = await captures();
      for (const [i, img] of ignored.entries()) expect(maxDiff(img, clean[i] ?? img), STYLES[i]).toBeLessThanOrEqual(2);
      sim.paint([{ kind: 'light', from: [1, 1], to: [1, 1], radius: 0.8 }]);
      const read = await captures();
      for (const [i, img] of read.entries()) expect(maxDiff(img, clean[i] ?? img), STYLES[i]).toBeGreaterThan(40);
    });

    // Painted and erased again, the environment pass runs (hasEnvironment) but must draw what the pass without
    // it draws: at most the dither apart. Both bilinear paths (fit and zoomed out), every style, collisions on and
    // off. Erasing everything leaves no byte: with no cell of a layer within 5 cells, its bytes go to 0. A wall and
    // an erase also clear the slime of their cells (ADR 0055, decision 7), which the picture would show: the layer
    // of the slime is off here.
    it.each(BOUNDARIES)('draw an erased environment like none at all (%s)', async (boundary) => {
      for (const collisions of backend.supportsCollisions ? [false, true] : [false]) {
        const settings: Settings = {
          ...defaultSettings(),
          boundary,
          collisions,
          density: 0.5,
          showSlime: false,
          showFront: false,
          strains: [defaultStrain(0), defaultStrain(1)],
        };
        const sim = await make(settings, W, H, (W * H) / 2);
        sim.run(20);
        const views: View[] = [
          { center: [W / 2, H / 2], scale: 1 / 2 },
          { center: [W / 2, H / 2], scale: 1.5 },
        ];
        const captures = async () => {
          const out: ImageData[] = [];
          for (const style of STYLES)
            for (const view of views) out.push(await backend.capture(sim, { ...settings, style }, view, SIZE, SIZE));
          return out;
        };
        const before = await captures();
        sim.paint([{ kind: 'food', from: [20, 20], to: [20, 20], radius: 3 }]);
        sim.paint([{ kind: 'wall', from: [40, 30], to: [46, 33], radius: 1.5 }]);
        sim.paint([{ kind: 'light', from: [50, 12], to: [50, 12], radius: 4 }]);
        sim.paint([{ kind: 'erase', from: [20, 20], to: [20, 20], radius: 9 }]);
        sim.paint([{ kind: 'erase', from: [43, 31.5], to: [43, 31.5], radius: 8 }]);
        sim.paint([{ kind: 'erase', from: [50, 12], to: [50, 12], radius: 8 }]);
        expect(sim.hasEnvironment).toBe(true);
        expect((await sim.readShape()).every((v) => v === 0)).toBe(true);
        const after = await captures();
        expect(after).toHaveLength(before.length);
        const diffs = after.map((img, i) => maxDiff(img, before[i] ?? img));
        expect(Math.max(...diffs), `collisions ${collisions}: ${diffs.join(' ')}`).toBeLessThanOrEqual(2);
      }
    });
  });

  // The gel style's height field (render.wgsl `heightField`, gl/glsl/height.frag, ADR 0009): a blob of trail
  // around one cell, seen at 8 px per cell (one bilinear lookup per height) and at 1.5 cells per px (four
  // taps), must sit on that cell, across the wrap seam too.
  describe('gel height field', () => {
    const SIZE = 192;

    /** Centre of the pixels the gel draws (anything clearly away from the background), in canvas pixels. */
    function blobCentre(img: ImageData) {
      const bg = [img.data[0] ?? 0, img.data[1] ?? 0, img.data[2] ?? 0];
      let [n, sx, sy] = [0, 0, 0];
      for (let y = 0; y < img.height; y++)
        for (let x = 0; x < img.width; x++) {
          const i = (y * img.width + x) * 4;
          const d = Math.abs((img.data[i] ?? 0) - (bg[0] ?? 0)) + Math.abs((img.data[i + 1] ?? 0) - (bg[1] ?? 0));
          if (d > 40) [n, sx, sy] = [n + 1, sx + x + 0.5, sy + y + 0.5];
        }
      return { pixels: n, x: sx / n, y: sy / n };
    }

    it.each([
      ['wrap', 5, 9, 1 / 8],
      ['wrap', 0, 0, 1 / 8],
      ['wrap', 0, 0, 1.5],
      ['box', 0, 13, 1 / 8],
      ['box', 40, 3, 1 / 8],
      ['box', 30, 20, 1.5],
    ] as const)('is drawn in place (%s, cell %i, %i, scale %f)', async (boundary, cx, cy, scale) => {
      const [w, h] = [64, 48];
      const patch: Partial<Settings> = { style: 'gel', boundary, layout: 'empty', strains: [defaultStrain(0)] };
      const sim = await make(patch, w, h, 1);
      const trail = new Float32Array(w * h * 4);
      for (let dy = -8; dy <= 8; dy++)
        for (let dx = -8; dx <= 8; dx++) {
          const [x, y] = [cx + dx, cy + dy];
          if (boundary !== 'wrap' && (x < 0 || y < 0 || x >= w || y >= h)) continue;
          trail[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4] = 400 * Math.exp(-(dx * dx + dy * dy) / 8);
        }
      sim.writeTrail(trail);
      const view = { center: [cx + 0.5, cy + 0.5] as [number, number], scale };
      const img = await backend.capture(sim, { ...defaultSettings(), ...patch }, view, SIZE, SIZE);
      const c = blobCentre(img);
      expect(c.pixels).toBeGreaterThan(30);
      // A closed arena cuts the blob at its edge: only check the axes it does not cut. A lookup one cell
      // off moves the centre by 8 px at 8 px per cell.
      const tolerance = scale < 1 ? 1.5 : 0.75;
      if (boundary === 'wrap' || (cx > 8 && cx < w - 9)) expect(Math.abs(c.x - SIZE / 2)).toBeLessThan(tolerance);
      if (boundary === 'wrap' || (cy > 8 && cy < h - 9)) expect(Math.abs(c.y - SIZE / 2)).toBeLessThan(tolerance);
    });

    // The colours, against the CPU reference above. Every cell holds trail below the black level, which
    // must stay background, and two blobs of two strains rise above it. Fit (one lookup per height) and
    // zoomed out (four taps), across the wrap seam and the edge of a closed box.
    it.each([
      ['wrap', 16, 12, 1 / 4],
      ['wrap', 0, 0, 1 / 8],
      ['wrap', 32, 24, 1.5],
      ['box', 2, 20, 1 / 4],
      ['box', 32, 24, 1.5],
    ] as const)('matches the reference colours (%s, centre %i, %i, scale %f)', async (boundary, cx, cy, scale) => {
      const [w, h] = [64, 48];
      const strains = [defaultStrain(0), defaultStrain(1)];
      const settings: Settings = {
        ...defaultSettings(),
        style: 'gel',
        boundary,
        layout: 'empty',
        strains,
        exposure: 1,
      };
      const sim = await make(settings, w, h, 1);
      const trail = new Float32Array(w * h * 4);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const blob = (bx: number, by: number, r: number) => Math.exp(-((x - bx) ** 2 + (y - by) ** 2) / (2 * r * r));
          trail[(y * w + x) * 4] = 1 + 30 * blob(14, 14, 3) + 12 * blob(3, 22, 2);
          trail[(y * w + x) * 4 + 1] = 20 * blob(40, 28, 4);
        }
      sim.writeTrail(trail);
      const levels = await backend.settle(sim);
      expect(levels.black).toBeGreaterThan(1); // above the trail of the empty cells
      const view = { center: [cx, cy] as [number, number], scale };
      const exposure = levels.gain * 2 ** settings.exposure;
      const sizes: [number, number] = [SIZE, SIZE];
      const frames: Uint8ClampedArray[] = [];
      // Both colours of the gel (the setting of the look, ADR 0009): the candidates B and C of its amendment of
      // 2026-11-14, as the white in the colour of the thinnest gel and the ground that it hides; the mild one holds
      // less white since ADR 0107.
      expect(GEL_FX).toEqual({ mild: [0.2, 0.5], strong: [0.6, 0.35] });
      for (const gelColor of GEL_COLORS) {
        const chosen: Settings = { ...settings, gelColor };
        sim.update(chosen);
        // The levels of the frame, as with one agent per cell: shared cells draw the whole net (ADR 0145).
        const img = await backend.capture(sim, { ...chosen, collisions: true }, view, SIZE, SIZE);
        const ref = styleReference({ trail }, [w, h], chosen, view, { exposure, black: levels.black }, sizes);
        frames.push(ref);
        // The dither moves a channel by at most 1, hardware filtering of the height field by at most 2.
        let [max, sum] = [0, 0];
        for (let i = 0; i < ref.length; i++) {
          if (i % 4 === 3) continue;
          const d = Math.abs((img.data[i] ?? 0) - (ref[i] ?? 0));
          [max, sum] = [Math.max(max, d), sum + d];
        }
        expect(max, gelColor).toBeLessThanOrEqual(3);
        expect(sum / ((ref.length / 4) * 3), gelColor).toBeLessThan(0.75);
      }
      // The two colours are two pictures: thin gel is paler and clearer in the strong one. Zoomed out, 30 values
      // of the picture differ by more than 8.
      const [mild, strong] = frames;
      let apart = 0;
      for (let i = 0; i < (mild?.length ?? 0); i++) if (Math.abs((mild?.[i] ?? 0) - (strong?.[i] ?? 0)) > 8) apart++;
      expect(apart).toBeGreaterThan(20);
    });
  });

  // The grains of the stream of the plasm (render.wgsl `streaming`, gl/glsl/render.frag; ADR 0034, amendment
  // 2026-11-14): the colours of a frame against the CPU reference above. A band of tubes with a pressure that falls
  // across the grid in two lanes, so the stream has every direction and speeds below 1 and at 1. Without the picture of
  // the tubes the grains lie on the trail of the view (ADR 0095).
  describe('the stream of the plasm', () => {
    const SIZE = 192;

    it.each([
      ['box', 30, 22, 1 / 4, 5, 'with'],
      ['wrap', 0, 0, 1 / 8, 21, 'with'],
      ['wrap', 32, 24, 1.25, 12, 'with'],
      ['box', 30, 22, 1 / 4, 5, 'without'],
    ] as const)(
      'draws the grains of the reference (%s, centre %i, %i, scale %f, step %i, %s the picture of the tubes)',
      async (boundary, cx, cy, scale, step, picture) => {
        const [w, h] = [64, 48];
        const base: Settings = {
          ...defaultSettings(),
          model: 'extended',
          flow: true,
          showTubes: picture === 'with',
          boundary,
          layout: 'empty',
          strains: [defaultStrain(0), defaultStrain(1)],
          exposure: 1,
          bloom: 0,
        };
        const sim = await make(base, w, h, 1);
        const trail = new Float32Array(w * h * 4);
        const memory = new Float32Array(w * h * 4);
        const pressure = new Float32Array(w * h * 4);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const c = y * w + x;
            // A smooth trail, and tubes that conduct but have no flow memory, so they are no discs: the picture is a
            // quarter of the trail, and the trail itself without the picture of the tubes. At a steep rim of the gel
            // the height that the GPU filters decides how much the gel covers, and SwiftShader filters it a little
            // differently: there a frame is up to 5 of 255 from the reference (ADR 0010).
            const across = y - 24 - 6 * Math.sin(x / 7);
            const tube = Math.abs(across) < 6 || Math.abs(x - 2) < 3;
            trail[c * 4] = 1 + 30 * Math.exp(-(across * across) / 18) + 30 * Math.exp(-((x - 2) ** 2) / 8);
            trail[c * 4 + 1] = 20 * Math.exp(-((x - 44) ** 2 + (y - 12) ** 2) / 32);
            memory.set(tube ? [0, 1, 0.3, 0] : [0.2, 0, 0, 0], c * 4);
            pressure.set([-0.4 * x - 0.2 * y, 1.5 * Math.sin(y / 3), 0, 0], c * 4);
          }
        sim.writeTrail(trail);
        sim.writeFlow(memory);
        sim.writePressure(pressure);
        (sim as unknown as { step: number }).step = step;
        const field = await sim.readStream();
        const speeds = Array.from({ length: w * h }, (_, c) => Math.hypot(field[c * 4] ?? 0, field[c * 4 + 1] ?? 0));
        expect(speeds.filter((v) => v > 0.05 && v < 0.95).length).toBeGreaterThan(100);
        const view = { center: [cx, cy] as [number, number], scale };
        for (const style of ['glow', 'gel', 'paper'] as const) {
          const settings: Settings = { ...base, style };
          sim.update(settings);
          const levels = await backend.settle(sim);
          // The levels of the frame, as with one agent per cell: shared cells draw the whole net (ADR 0145).
          const img = await backend.capture(sim, { ...settings, collisions: true }, view, SIZE, SIZE);
          const exposure = levels.gain * 2 ** settings.exposure;
          const stream = { field, phase: (step % 32) / 32, swing: (step % 60) / 60 };
          const drawn = { trail: await sim.readPicture(), stream };
          if (picture === 'without') expect([...drawn.trail], style).toEqual([...(await sim.readView())]);
          const sizes: [number, number] = [SIZE, SIZE];
          const ref = styleReference(drawn, [w, h], settings, view, { exposure, black: levels.black }, sizes);
          let [max, sum] = [0, 0];
          for (let i = 0; i < ref.length; i++) {
            if (i % 4 === 3) continue;
            const d = Math.abs((img.data[i] ?? 0) - (ref[i] ?? 0));
            [max, sum] = [Math.max(max, d), sum + d];
          }
          // Metal filters the height field a little differently from the reference. The gel takes its full colour
          // over a short range of the thickness (ADR 0107), so there a few pixels are 4 of 255 from it (3 before,
          // with the same mean). SwiftShader (CI) gives 1.
          expect(max, style).toBeLessThanOrEqual(style === 'gel' ? 4 : 3);
          expect(sum / ((ref.length / 4) * 3), style).toBeLessThan(0.75);
          // The grains are in the frame: without them the reference is another picture in many values, at least 58
          // (the gel zoomed out).
          const plain = styleReference(
            { trail: drawn.trail },
            [w, h],
            settings,
            view,
            { exposure, black: levels.black },
            sizes,
          );
          let apart = 0;
          for (let i = 0; i < ref.length; i++) if (Math.abs((plain[i] ?? 0) - (ref[i] ?? 0)) > 8) apart++;
          expect(apart, style).toBeGreaterThan(40);
        }
      },
    );
  });

  // The scent view (ADR 0009, amendment 2026-11-11): display only, on a fixed scale, in every style and at every zoom.
  // The captures use the fallback exposure: forget() drops the levels and a readback that an earlier test started.
  describe('scent view', () => {
    beforeEach(() => {
      backend.forget();
    });
    const [W, H] = [64, 48];
    const [CW, CH] = [96, 72];
    // Food strong enough that its pull across the sensors passes the hold of a strand, so the line shows. The view
    // draws no slime (ADR 0055, decision 8; slime.gpu.test.ts), so the picture below it has none here: these tests
    // compare the picture with the view against the view over the picture without it.
    const extended = (patch: Partial<Settings>): Settings => ({
      ...defaultSettings(),
      model: 'extended',
      foodStrength: 0.5,
      scentDecay: 0.02,
      lightStrength: 0.2,
      density: 0.5,
      showSlime: false,
      showFront: false,
      ...patch,
    });
    /** Food across the seam or the edge, or at the rim of the dish, and light inside: what each view looks at. */
    const SCENES = {
      wrap: { food: [1, 24], light: [40, 12], centre: [0, 24] },
      box: { food: [2, 24], light: [40, 12], centre: [0, 24] },
      dish: { food: [32, 3.5], light: [40, 30], centre: [32, 1] },
    } as const satisfies Record<
      Boundary,
      { food: [number, number]; light: [number, number]; centre: [number, number] }
    >;
    const strokes = (b: Boundary): Stroke[] => [
      { kind: 'food', from: [...SCENES[b].food], to: [...SCENES[b].food], radius: 3 },
      { kind: 'light', from: [...SCENES[b].light], to: [...SCENES[b].light], radius: 3 },
    ];
    // Off the cell centres by a little: there the bilinear gradient jumps (scentAt `kink`), and these pixel grids would
    // put whole columns and rows on them.
    const views = (b: Boundary): View[] => [
      { center: [SCENES[b].centre[0] + 0.0137, SCENES[b].centre[1] + 0.0291], scale: 1 / 8 },
      { center: [SCENES[b].centre[0] + 0.0137, SCENES[b].centre[1] + 0.0291], scale: 0.6 },
      { center: [32.0137, 24.0291], scale: 2.5 },
      { center: [32.0137, 24.0291], scale: 6 },
    ];

    /**
     * Every pixel of a capture with the view inside the arena against the CPU reference of the view over the capture
     * without it (scentAt(), scentOver()). Outside the arena and on the flakes of `foods` (circles in cells), which lie
     * over the view, no pixel may change by more than the dither. The reference leaves out pixels at a kink and pixels
     * that the pass clamped: the pass clamps to [0, 1] after the view, so there the bytes do not tell the colour below
     * it (highlights of the gel, light over 1, light on paper takes blue below 0). The hold of a strand comes from the
     * levels the captures use. Around a periodic lattice the pass dims the copies of the grid after the view (ADR 0026): there
     * the reference is the view over the copy's picture before the dimming, dimmed as the pass dims it. Returns what
     * failed, how many pixels hold food scent, the powers of ten above 0.01 of the food scent compared (rounded down),
     * how many pixels the line covers, and how many pixels of copies were compared and hold food scent.
     */
    async function follows(
      sim: Sim,
      settings: Settings,
      view: View,
      foods: { at: [number, number]; r: number }[],
      size: [number, number] = [CW, CH],
    ) {
      const [cw, ch] = size;
      const [w, h] = [sim.width, sim.height];
      const scent = await sim.readScent();
      const env = await sim.readEnv();
      const wall = (x: number, y: number) => (env[(y * w + x) * 4] ?? 0) >= 128;
      const off = await backend.capture(sim, settings, view, cw, ch);
      const on = await backend.capture(sim, { ...settings, showScent: true }, view, cw, ch);
      const wrapped = (d: number, m: number) => (settings.boundary === 'wrap' ? d - m * Math.round(d / m) : d);
      const flake = (p: [number, number]) =>
        Math.min(...foods.map((f) => Math.hypot(wrapped(p[0] - f.at[0], w), wrapped(p[1] - f.at[1], h)) - f.r));
      const sensors = sensorsOf(settings, backend.levels().strand);
      const copies = settings.lattice && settings.boundary === 'wrap' ? LATTICE_COPIES : 1;
      const space = hexToLinear(BACKGROUND[settings.style]).map((v) => v * (settings.style === 'paper' ? 0.92 : 0.55));
      let [max, sum, n, still, arena, drawn, lined, copied, copiedFood] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      const decades = new Set<number>();
      for (let y = 0; y < ch; y++)
        for (let x = 0; x < cw; x++) {
          const p: [number, number] = [
            (x + 0.5 - cw / 2) * view.scale + view.center[0],
            (y + 0.5 - ch / 2) * view.scale + view.center[1],
          ];
          const inside = insideArena(settings.boundary, [w, h], p, view.scale);
          const i = (y * cw + x) * 4;
          const apart = () =>
            Math.max(...[0, 1, 2].map((k) => Math.abs((on.data[i + k] ?? 0) - (off.data[i + k] ?? 0))));
          if (inside <= 0 || flake(p) < -1 - view.scale) {
            still = Math.max(still, apart());
            continue;
          }
          if (inside < 1 || flake(p) < 1 + view.scale) continue; // a ramp mixes in the outside or the flake's rim
          // 0 on a copy of a periodic lattice, 1 on the lattice, a ramp one pixel wide between them.
          const edge = copies < 1 ? insideArena('box', [w, h], p, view.scale) : 1;
          if (edge > 0 && edge < 1) continue;
          arena++;
          const ref = scentAt(scent, [w, h], settings.boundary, wall, p, view.scale, true, sensors);
          if (ref.kink) continue;
          const bytes = [0, 1, 2].map((k) => off.data[i + k] ?? 0);
          if (bytes.some((b) => b >= 254) || (settings.style === 'paper' && bytes.some((b) => b <= 1))) continue;
          if (ref.food > 0) {
            drawn++;
            decades.add(Math.floor(Math.log10(ref.values[0]) - SCENT_LOW));
          }
          if (ref.line > 0.5) lined++;
          const over = (c: Vec3) => scentOver(c, settings.style, ref.food, ref.line, ref.repellent);
          let want = over(bytes.map(fromByte) as Vec3);
          if (edge === 0) {
            // A copy shows b + copies · picture, with b = (1 − copies) · space. The view is affine in the picture below
            // it, over(c) = k c + o, so over the copy's picture the pass gives b + k (copy − b) + copies · o.
            copied++;
            if (ref.food > 0) copiedFood++;
            const [o, one] = [over([0, 0, 0]), over([1, 1, 1])];
            want = [0, 1, 2].map((k) => {
              const bg = (1 - copies) * (space[k] ?? 0);
              return bg + ((one[k] ?? 0) - (o[k] ?? 0)) * (fromByte(bytes[k] ?? 0) - bg) + copies * (o[k] ?? 0);
            }) as Vec3;
          }
          for (let k = 0; k < 3; k++) {
            const d = Math.abs((on.data[i + k] ?? 0) - toByte(want[k] ?? 0));
            [max, sum, n] = [Math.max(max, d), sum + d, n + 1];
          }
        }
      const name = `${settings.style} ${settings.model} at ${view.scale}`;
      const failed = [
        // Kinks and clamped pixels leave out at most a tenth.
        n / 3 < 0.9 * arena && `${name}: ${n / 3} of ${arena} pixels compared`,
        (max > 3 || sum / n > 0.75) && `${name}: max ${max}, mean ${(sum / n).toFixed(2)}`,
        still > 2 && `${name}: ${still} apart outside the arena or on a flake`,
      ].filter((v): v is string => typeof v === 'string');
      return { failed, drawn, decades, lined, copied, copiedFood };
    }

    // The pass without the view must draw what it drew before the view existed. Against the shaders without the
    // scent code, with the same state, uniforms and dither: 0 of 255 apart. 2 × 112 captures: on SwiftShader on an
    // M3 Pro up to 11 s (WebGL2), and GitHub runs SwiftShader up to about 4 times slower (ADR 0010).
    it('draws the pixels of the shaders without the view while it is off, in every style', async () => {
      const cases: { sim: Sim; settings: Settings; view: View }[] = [];
      for (const boundary of BOUNDARIES)
        for (const painted of [false, true]) {
          const settings = extended({ boundary, strains: [defaultStrain(0), defaultStrain(1)] });
          const sim = await make(settings, W, H, (W * H) / 2);
          if (painted) sim.paint([...strokes(boundary), { kind: 'wall', from: [20, 30], to: [30, 34], radius: 1.5 }]);
          sim.run(40);
          expect(sim.hasEnvironment).toBe(painted);
          // A periodic lattice dims its copies (ADR 0026, the third value of `fx`).
          const lattices = boundary === 'wrap' && painted ? [null, [W, H] as [number, number]] : [null];
          for (const lattice of lattices)
            for (const style of STYLES)
              for (const view of views(boundary)) cases.push({ sim, settings: { ...settings, lattice, style }, view });
        }
      const captures = async () => {
        const out: ImageData[] = [];
        for (const c of cases) out.push(await backend.capture(c.sim, c.settings, c.view, 64, 48));
        return out;
      };
      const hook = backend as WebGpuBackend | WebGl2Backend;
      onTestFinished(() => {
        hook.renderFrom();
      });
      // A new WebGPU renderer counts frames from 0, so both runs dither alike; WebGL2 captures keep the frame.
      const device = kind === 'webgpu' ? instance(backend, WebGpuBackend).gpu.device : undefined;
      device?.pushErrorScope('validation');
      hook.renderFrom(kind === 'webgpu' ? WITHOUT_SCENT.wgsl : WITHOUT_SCENT.glsl);
      const before = await captures();
      hook.renderFrom();
      const now = await captures();
      expect((await device?.popErrorScope())?.message).toBeUndefined();
      const apart = now.map((img, i) => maxDiff(img, before[i] ?? img));
      expect(Math.max(...apart), apart.join(' ')).toBe(0);
    }, 240_000);

    // The view's pipelines (WebGPU) and programs (WebGL2) are built once, from its first frame on and without blocking
    // it: frames draw without the view until they are ready (ADR 0009, 2026-11-11). Before, a first press on WebGL2
    // froze a frame for 150 ms.
    it('builds the pipelines or programs of the view once', async () => {
      const settings: Settings = { ...extended({ layout: 'empty' }), showScent: true };
      const sim = await make(settings, W, H, 1);
      sim.paint(strokes('wrap'));
      const view = at(views('wrap'), 2); // zoomed out: the coarse map too
      /** The pipelines or programs of the view built so far. */
      let built: () => number;
      let ready: () => Promise<unknown>;
      let frame: () => void;
      if (kind === 'webgpu') {
        const gpu = instance(backend, WebGpuBackend);
        onTestFinished(() => {
          vi.restoreAllMocks();
          gpu.renderFrom();
        });
        gpu.renderFrom(); // a new renderer: nothing of the view is built yet
        const builds = vi.spyOn(gpu.gpu.device, 'createRenderPipelineAsync');
        // The renderer builds its render pass the same way (ADR 0105): count the passes of the view alone.
        built = () =>
          builds.mock.calls.filter(([d]) => d.fragment?.entryPoint === 'scentDown' || d.fragment?.constants?.SCENT)
            .length;
        ready = () => backend.capture(sim, settings, view, 8, 8);
        frame = () => {
          backend.draw(sim, settings, view, false);
        };
      } else {
        // Programs of their own, on the backend's context: the backend may have built its own in earlier tests.
        const gl = (backend as unknown as { gl: WebGL2RenderingContext }).gl;
        const programs = compile(gl);
        onTestFinished(() => {
          vi.restoreAllMocks();
        });
        const builds = vi.spyOn(gl, 'createProgram');
        built = () => builds.mock.calls.length;
        // A frame asks for the programs as the backend's frames do (gl/backend.ts encode()): the maps of the view, and
        // its render pass over the picture alone, since these settings show no film of the slime.
        const asked = () => [programs.scent(), programs.viewed(0)];
        ready = async () => {
          while (!asked().every(Boolean)) await new Promise((r) => setTimeout(r, 1));
        };
        frame = () => {
          asked();
        };
      }
      for (let k = 0; k < 3; k++) frame();
      await ready();
      const first = built();
      for (let k = 0; k < 5; k++) {
        frame();
        await ready();
      }
      // The view without and with food, light and walls, and the two passes of the coarse map: its fill and its sum.
      expect(first).toBe(4);
      expect(built()).toBe(first);
    });

    // Two simulations from one seed, one drawn with the view on after every few steps: the same bytes everywhere. Up
    // to 5 s on SwiftShader on an M3 Pro (WebGL2).
    it('changes no byte of the simulation', async () => {
      const settings = extended({ boundary: 'box', collisions: backend.supportsCollisions, seed: 11 });
      const on = { ...settings, showScent: true };
      const [viewed, plain] = [await make(settings, W, H, 800), await make(settings, W, H, 800)];
      for (const sim of [viewed, plain])
        sim.paint([...strokes('box'), { kind: 'wall', from: [20, 30], to: [30, 34], radius: 1.5 }]);
      for (let k = 0; k < 6; k++) {
        viewed.update(on);
        plain.update(settings);
        viewed.run(5);
        plain.run(5);
        backend.draw(viewed, on, { center: [32, 24], scale: 0.5 }, true);
        for (const style of STYLES) await backend.capture(viewed, { ...on, style }, at(views('box'), k % 3), 32, 24);
      }
      const state = async (sim: Sim) => ({
        agents: await sim.readAgents(),
        trail: Array.from(await sim.readTrail()),
        scent: Array.from(await sim.readScent()),
        env: Array.from(await sim.readEnv()),
        shape: Array.from(await sim.readShape()),
        step: sim.step,
      });
      const [a, b] = [await state(viewed), await state(plain)];
      expect(a.scent.some((v) => v > 1)).toBe(true);
      expect(a).toEqual(b);
    }, 120_000);

    // Every pixel inside the arena against the CPU reference of the view over the picture without it: across the seam
    // of the periodic grid, at the edge of the box and at the rim of the dish, zoomed in, near fit and zoomed out onto
    // the coarse maps of levels 1 and 2, with the line where the food scent equals a strand's trail. Outside the
    // arena and on the flake of food the view changes nothing. In the Jones model the view draws the repellent too: the
    // model reads it as a source below 0 of Jones' map (ADR 0044).
    it.each(BOUNDARIES)(
      'follows the scent by the scale of scent.ts, at every zoom and in every style (%s)',
      async (boundary) => {
        // Exposure −2 EV and no glow keep most of the picture below 1, where the pass does not clamp it.
        const strains = [defaultStrain(0), defaultStrain(1)];
        const settings = extended({ boundary, strains, exposure: -2, bloom: 0 });
        const sim = await make(settings, W, H, (W * H) / 2);
        sim.paint(strokes(boundary));
        sim.run(150);
        // The levels of the captures: the hold of a strand comes from them.
        expect((await backend.settle(sim)).strand).toBeGreaterThan(0);
        const foods = [{ at: [...SCENES[boundary].food] as [number, number], r: 3 }];
        const worst: string[] = [];
        let [drawn, lined] = [0, 0];
        for (const style of STYLES)
          for (const view of views(boundary)) {
            const r = await follows(sim, { ...settings, style }, view, foods);
            worst.push(...r.failed);
            [drawn, lined] = [drawn + r.drawn, lined + r.lined];
          }
        for (const view of views(boundary))
          worst.push(...(await follows(sim, { ...settings, model: 'jones' }, view, foods)).failed);
        expect(worst).toEqual([]);
        expect(drawn).toBeGreaterThan(1000); // the food scent covers much of the views
        expect(lined).toBeGreaterThan(50); // and the line shows
      },
    );

    // Around a periodic lattice the copies of the grid show at LATTICE_COPIES of their light (ADR 0026), and the pass
    // dims them after the view: the view on a copy is the view on the grid, dimmed with it. Beside a closed lattice
    // nothing shows, as beside every closed arena (the tests above: outside the arena no pixel changes).
    // The line stands for every strain that follows its trail and food (scentSensors()): with sensors of another
    // spread and another food weight a second strain steers by another difference, and the line lies where food first
    // steers one of them as hard as a strand holds it. Both pairs reach the shader, and its line follows the reference.
    it('draws the line where food steers the first of several strains', async () => {
      const strains = [defaultStrain(0, 2), { ...defaultStrain(1, 2), sensorOffset: 4, food: 2.5 }];
      const settings = extended({ boundary: 'wrap', strains, exposure: -2, bloom: 0 });
      const sim = await make(settings, W, H, (W * H) / 2);
      sim.paint(strokes('wrap'));
      sim.run(150);
      const { strand } = await backend.settle(sim);
      const { half, holds } = scentSensors(settings, strand);
      expect(half.filter((h) => h > 0).length).toBe(2);
      expect(holds[1]).toBeLessThan(holds[0] ?? 0);
      const foods = [{ at: [...SCENES.wrap.food] as [number, number], r: 3 }];
      const worst: string[] = [];
      let lined = 0;
      for (const style of ['glow', 'paper'] as const)
        for (const view of views('wrap')) {
          const r = await follows(sim, { ...settings, style }, view, foods);
          worst.push(...r.failed);
          lined += r.lined;
        }
      expect(worst).toEqual([]);
      expect(lined).toBeGreaterThan(50);
    });

    it('dims the view with the copies around a periodic lattice', async () => {
      const strains = [defaultStrain(0), defaultStrain(1)];
      const settings = extended({ boundary: 'wrap', lattice: [W, H], strains, exposure: -2, bloom: 0 });
      const sim = await make(settings, W, H, (W * H) / 2);
      sim.paint(strokes('wrap'));
      sim.run(150);
      expect((await backend.settle(sim)).strand).toBeGreaterThan(0);
      const foods = [{ at: [...SCENES.wrap.food] as [number, number], r: 3 }];
      const worst: string[] = [];
      let [copied, copiedFood, lined] = [0, 0, 0];
      for (const style of STYLES)
        for (const view of views('wrap')) {
          const r = await follows(sim, { ...settings, style }, view, foods);
          worst.push(...r.failed);
          [copied, copiedFood, lined] = [copied + r.copied, copiedFood + r.copiedFood, lined + r.lined];
        }
      expect(worst).toEqual([]);
      expect(copied).toBeGreaterThan(10_000); // every view shows copies
      expect(copiedFood).toBeGreaterThan(1000); // with the food scent across the seam on them
      expect(lined).toBeGreaterThan(50);
    });

    // The Jones model at a low decay puts food into its trail map without the extended model's normalisation, so a
    // large food passes 10,000 (ADR 0022, "Plateau"): every power of ten up to the top of the glow. A small closed box
    // gathers more than 100,000, where the glow stays at its top.
    const jones = (boundary: Boundary): Settings => ({
      ...defaultSettings(),
      model: 'jones',
      boundary,
      layout: 'empty',
      foodStrength: 0.5,
      exposure: -2,
      bloom: 0,
      strains: [{ ...defaultStrain(0), decay: 0.0001 }],
    });
    async function upTo(sim: Sim, settings: Settings, views: View[], food: { at: [number, number]; r: number }) {
      const scent = (await sim.readScent()).filter((_, i) => i % 2 === 0);
      const [worst, decades] = [[] as string[], new Set<number>()];
      for (const style of ['glow', 'paper'] as const)
        for (const view of views) {
          const r = await follows(sim, { ...settings, style }, view, [food], [128, 72]);
          worst.push(...r.failed);
          for (const d of r.decades) decades.add(d);
        }
      return { worst, decades: [...decades].sort(), max: Math.max(...scent) };
    }

    it.each(['wrap', 'box'] as const)('follows the scent up to the top of the glow (%s)', async (boundary) => {
      const settings = jones(boundary);
      const sim = await make(settings, 128, 48, 1);
      const food = { at: [24, 24] as [number, number], r: 12 };
      sim.paint([{ kind: 'food', from: food.at, to: food.at, radius: food.r }]);
      sim.run(600);
      const r = await upTo(
        sim,
        settings,
        [
          { center: [37.0137, 24.0291], scale: 1 / 8 },
          { center: [64.0137, 24.0291], scale: 1 },
          { center: [64.0137, 24.0291], scale: 2.5 },
        ],
        food,
      );
      expect(r.max).toBeGreaterThan(2e4);
      expect(r.worst).toEqual([]);
      expect(r.decades).toEqual(expect.arrayContaining([3, 4, 5, 6]));
    });

    it('keeps the glow at its top from 10,000 up', async () => {
      // On the periodic grid, where no edge takes in the scent (ADR 0027), as the box kept it before.
      const settings = jones('wrap');
      const sim = await make(settings, 32, 24, 1);
      const food = { at: [16, 12] as [number, number], r: 9 };
      sim.paint([{ kind: 'food', from: food.at, to: food.at, radius: food.r }]);
      sim.run(3000);
      const r = await upTo(
        sim,
        settings,
        [
          { center: [16.0137, 12.0291], scale: 1 / 2 },
          { center: [16.0137, 12.0291], scale: 2.5 },
        ],
        food,
      );
      expect(r.max).toBeGreaterThan(1e5);
      expect(r.worst).toEqual([]);
      expect(r.decades).toContain(7);
      expect(Math.min(...r.decades)).toBeGreaterThanOrEqual(6);
    });

    // In a box, within half a cell of the edge, the scent goes on with the slope of its logarithm, so the line keeps
    // its course up to the edge. Food beside the left edge: along its row the scent falls toward the edge, and the food
    // weight puts the line through the centre of the outer cell of that row (aimLine()), half a cell from the edge,
    // where one of the sensors lies beyond it. A lookup that holds the scent flat there drew the line across the whole half
    // cell (review of 2026-11-11). A trail of 1 far from the view gives the strand.
    it('carries the line up to the box edge', async () => {
      const base = extended({ style: 'paper', layout: 'empty', boundary: 'box' });
      const sim = await make(base, W, H, 1);
      const food: [number, number] = [9, 24];
      sim.paint([{ kind: 'food', from: food, to: food, radius: 3 }]);
      sim.run(150);
      sim.writeTrail(Float32Array.from({ length: W * H * 4 }, (_, i) => (i % 4 === 0 && (i / 4) % W >= 56 ? 1 : 0)));
      const { strand } = await backend.settle(sim);
      const scent = await sim.readScent();
      // The line through the centre of the outer cell of the food's row: one sensor beyond the edge.
      const settings = aimLine(
        { ...base, strains: [defaultStrain(0)] },
        strand,
        scent,
        [W, H],
        'box',
        () => false,
        [0.5, 24],
      );
      const sensors = sensorsOf(settings, strand);
      const bg = hexToLinear(BACKGROUND.paper);
      const [cw, ch, scale] = [96, 96, 1 / 10];
      const view: View = { center: [3.0137, 24.0291], scale };
      const on = await backend.capture(sim, { ...settings, showScent: true }, view, cw, ch);
      let [max, lined] = [0, 0];
      for (let y = 0; y < ch; y++)
        for (let x = 0; x < cw; x++) {
          const p: [number, number] = [
            (x + 0.5 - cw / 2) * scale + view.center[0],
            (y + 0.5 - ch / 2) * scale + view.center[1],
          ];
          if (insideArena('box', [W, H], p, scale) < 1 || Math.hypot(p[0] - food[0], p[1] - food[1]) < 3 + 2) continue;
          const ref = scentAt(scent, [W, H], 'box', () => false, p, scale, true, sensors);
          if (ref.kink) continue;
          if (p[0] < 0.5 && ref.line > 0.5) lined++;
          const want = scentOver(bg, 'paper', ref.food, ref.line, ref.repellent);
          for (let k = 0; k < 3; k++)
            max = Math.max(max, Math.abs((on.data[(y * cw + x) * 4 + k] ?? 0) - toByte(want[k] ?? 0)));
        }
      expect(lined).toBeGreaterThan(4);
      expect(max).toBeLessThanOrEqual(3);
    });

    // Walls hold no scent. Zoomed in, the filter leaves their cells out, so the glow does not fade and the line does
    // not bend toward a wall: without that, the value fell to half at the outline. Food up left of a long wall: along
    // the wall the scent spans several powers of ten, and the food weight puts the line through the strip beside the
    // wall (aimLine()). Over the bare paper the picture is the background times the walls'
    // shadow, so the reference is the view over the background times what the picture without the view holds there.
    it('leaves the cells of walls out of the scent, zoomed in', async () => {
      const plain = extended({ style: 'paper', layout: 'empty', boundary: 'wrap', strains: [defaultStrain(0)] });
      const sim = await make(plain, W, H, 1);
      const food: [number, number] = [24, 8];
      sim.paint([
        { kind: 'food', from: food, to: food, radius: 3 },
        { kind: 'wall', from: [32, 2], to: [32, 46], radius: 1 },
      ]);
      sim.run(150);
      sim.writeTrail(Float32Array.from({ length: W * H * 4 }, (_, i) => (i % 4 === 0 && (i / 4) % W >= 56 ? 1 : 0)));
      const { strand } = await backend.settle(sim);
      const [scent, env] = [await sim.readScent(), await sim.readEnv()];
      const wall = (x: number, y: number) => (env[(y * W + x) * 4] ?? 0) >= 128;
      expect(wall(31, 24) && wall(32, 24) && !wall(30, 24) && !wall(33, 24)).toBe(true);
      // The line through the strip beside the wall.
      const settings = aimLine(plain, strand, scent, [W, H], 'wrap', wall, [30.7, 10]);
      const sensors = sensorsOf(settings, strand);
      const bg = hexToLinear(BACKGROUND.paper);
      const [cw, ch] = [96, 288];
      const worst: string[] = [];
      // At 3 cells per pixel the view reads the map of 2 cells, whose texels weigh only the cells without a wall.
      for (const scale of [1 / 8, 1 / 2, 3]) {
        const view: View = { center: [29.0137, 24.0291], scale };
        const off = await backend.capture(sim, settings, view, cw, ch);
        const on = await backend.capture(sim, { ...settings, showScent: true }, view, cw, ch);
        let [max, n, beside, lined] = [0, 0, 0, 0];
        for (let y = 0; y < ch; y++)
          for (let x = 0; x < cw; x++) {
            const p: [number, number] = [
              (x + 0.5 - cw / 2) * scale + view.center[0],
              (y + 0.5 - ch / 2) * scale + view.center[1],
            ];
            // The wall covers the view from its outline at x = 31 and 33 inward, with a ramp of one pixel, and the
            // flake of food lies below the view; also their copies on the periodic grid when zoomed out.
            const wrapped = (d: number, n: number) => d - n * Math.round(d / n);
            if (Math.abs(wrapped(p[0] - 32, W)) < 1 + 0.5 * scale + 0.1) continue;
            if (Math.hypot(wrapped(p[0] - food[0], W), wrapped(p[1] - food[1], H)) < 3 + 2 + scale) continue;
            // The trail that sets the hold lies on columns 56 to 63, with its filter around it: not the bare paper.
            if (Math.abs(wrapped(p[0] - 60, W)) < 4 + 2 * scale) continue;
            const i = (y * cw + x) * 4;
            const { food: f, line, repellent, kink } = scentAt(scent, [W, H], 'wrap', wall, p, scale, true, sensors);
            if (kink) continue;
            if (p[0] > 30.5 && p[0] < 31) beside++;
            if (p[0] > 30 && p[0] < 31 && line > 0.5) lined++;
            const want = scentOver(bg, 'paper', f, line, repellent);
            for (let k = 0; k < 3; k++) {
              const shade = fromByte(off.data[i + k] ?? 0) / (bg[k] ?? 1);
              const d = Math.abs((on.data[i + k] ?? 0) - toByte((want[k] ?? 0) * shade));
              [max, n] = [Math.max(max, d), n + 1];
            }
          }
        if (max > 3 || (scale < 0.2 && (beside < 300 || lined < 4)))
          worst.push(`at ${scale}: max ${max} over ${n / 3} pixels, ${beside} beside the wall, ${lined} on the line`);
      }
      expect(worst).toEqual([]);
    });

    // Up to 2 cells per pixel the lookup reads the 4 cells around p and leaves out those of walls; the first version
    // did so only up to 1 cell per pixel (review of 2026-11-11), so between 1 and 2 the line hugged the walls' faces.
    // A wall of radius 1.5 marks the cells its stroke touches, 30 to 33, and draws from 30.5 to 33.5: pixels before
    // its drawing read cell 30. A long food beside it, and the line where its scent is that of cell 29.
    it('leaves the cells of walls out of the scent between 1 and 2 cells per pixel', async () => {
      const settings = extended({ style: 'paper', layout: 'empty', boundary: 'wrap', strains: [defaultStrain(0)] });
      const sim = await make(settings, W, H, 1);
      sim.paint([
        { kind: 'food', from: [22, 0], to: [22, 47], radius: 1.5 },
        { kind: 'wall', from: [32, 0], to: [32, 47], radius: 1.5 },
      ]);
      sim.run(300);
      sim.writeTrail(Float32Array.from({ length: W * H * 4 }, (_, i) => (i % 4 === 0 && (i / 4) % W >= 56 ? 1 : 0)));
      const strand = (await backend.settle(sim)).strand;
      const [scent, env] = [await sim.readScent(), await sim.readEnv()];
      const wall = (x: number, y: number) => (env[(y * W + x) * 4] ?? 0) >= 128;
      expect(wall(30, 24) && wall(33, 24) && !wall(29, 24) && !wall(34, 24)).toBe(true);
      // The line where the food's sensors beside the wall still sense it: the lower sensor of a pixel at 26 lies at
      // 29.4, beside the wall's cell 30.
      const viewed = aimLine(settings, strand, scent, [W, H], 'wrap', wall, [26, 24.5]);
      const sensors = sensorsOf(viewed, strand);
      const bg = hexToLinear(BACKGROUND.paper);
      const [cw, ch] = [96, 72];
      const worst: string[] = [];
      let read = 0;
      for (const scale of [1.01, 1.2, 1.5, 1.9]) {
        // A pixel column at 29.7, whose 4 cells hold cell 30 of the wall.
        const view: View = { center: [29.7 - 0.5 * scale, 24.0291], scale };
        const off = await backend.capture(sim, viewed, view, cw, ch);
        const on = await backend.capture(sim, { ...viewed, showScent: true }, view, cw, ch);
        let [max, n] = [0, 0];
        for (let y = 0; y < ch; y++)
          for (let x = 0; x < cw; x++) {
            const p: [number, number] = [
              (x + 0.5 - cw / 2) * scale + view.center[0],
              (y + 0.5 - ch / 2) * scale + view.center[1],
            ];
            const wrapped = (d: number) => d - W * Math.round(d / W);
            // The wall's drawing with its ramp of one pixel, the food's flake and the trail that sets the hold.
            if (Math.abs(wrapped(p[0] - 32)) < 1.5 + 0.5 * scale + 0.1) continue;
            if (Math.abs(wrapped(p[0] - 22)) < 1.5 + 2 + scale) continue;
            if (Math.abs(wrapped(p[0] - 60)) < 4 + 2 * scale) continue;
            const i = (y * cw + x) * 4;
            const { food: f, line, repellent, kink } = scentAt(scent, [W, H], 'wrap', wall, p, scale, true, sensors);
            if (kink) continue;
            if (wrapped(p[0] - 29.5) > 0 && wrapped(p[0] - 30.5) < 0) read++;
            const want = scentOver(bg, 'paper', f, line, repellent);
            for (let k = 0; k < 3; k++) {
              const shade = fromByte(off.data[i + k] ?? 0) / (bg[k] ?? 1);
              const d = Math.abs((on.data[i + k] ?? 0) - toByte((want[k] ?? 0) * shade));
              [max, n] = [Math.max(max, d), n + 1];
            }
          }
        if (max > 3) worst.push(`at ${scale}: max ${max} over ${n / 3} pixels`);
      }
      expect(worst).toEqual([]);
      expect(read).toBeGreaterThan(100); // pixels whose lookup holds a cell of the wall
    });

    // Zoomed out, each texel of the coarse map is the mean of the cells it covers that hold scent: a wall holds none,
    // and a texel that counted its cells would hold less beside it. The first version's tests did not see that (a
    // surviving mutation, review of 2026-11-11): the band that the wall covers hid most of it. Here a long food runs
    // beside a long wall, and the line lies where the food scent is that one cell before the wall's face, so a texel
    // that counts the wall moves the line beside it.
    it('leaves the cells of walls out of the coarse maps', async () => {
      const settings = extended({ style: 'paper', layout: 'empty', boundary: 'wrap', strains: [defaultStrain(0)] });
      const sim = await make(settings, W, H, 1);
      sim.paint([
        { kind: 'food', from: [22, 0], to: [22, 47], radius: 1.5 },
        { kind: 'wall', from: [32, 0], to: [32, 47], radius: 1 },
      ]);
      sim.run(300);
      sim.writeTrail(Float32Array.from({ length: W * H * 4 }, (_, i) => (i % 4 === 0 && (i / 4) % W >= 56 ? 1 : 0)));
      const strand = (await backend.settle(sim)).strand;
      let env = await sim.readEnv();
      let scent = await sim.readScent();
      const wall = (x: number, y: number) => (env[(y * W + x) * 4] ?? 0) >= 128;
      expect(wall(31, 24) && wall(32, 24) && !wall(30, 24) && !wall(33, 24)).toBe(true);
      expect(scent[(24 * W + 31) * 2]).toBe(0); // the wall holds no scent
      // The line where the food's sensors beside the wall still sense it (the lower sensor of a pixel at 26 lies
      // beside cell 30, the last before the wall's face), and the texels of the coarse maps there hold part of the wall.
      expect(scent[(24 * W + 30) * 2]).toBeGreaterThan(0.01);
      const viewed = aimLine(settings, strand, scent, [W, H], 'wrap', wall, [26, 24.5]);
      const sensors = sensorsOf(viewed, strand);
      const bg = hexToLinear(BACKGROUND.paper);
      const [cw, ch] = [96, 72];
      const worst: string[] = [];
      let near = 0;
      // After steps the map refreshes only the scent of its texels and keeps their share (SUM_ONLY in render.wgsl): a
      // capture fills a level, a step follows, and the same level again refreshes it; steps leave no scent in the wall.
      // Then the wall grows by two cells to the left while paused: the share changes, and the cells under the new wall
      // still hold scent until a step, so the map must be filled again in full. `face`: where the wall's drawing
      // begins on the left. Each entry: the scale, the steps before it, and whether the wall grows before it.
      let face = 31;
      const phases: [number[], number, boolean][] = [
        [[2.05, 2.5, 3, 4.1, 6], 0, false],
        [[6], 1, false],
        [[2.5], 0, false],
        [[2.5], 1, false],
        [[3], 2, false],
        [[4.1], 0, true],
        [[2.5, 2.05], 0, false],
      ];
      for (const [scales, steps, grow] of phases) {
        if (steps > 0) {
          sim.run(steps);
          scent = await sim.readScent();
          expect(scent[(24 * W + 31) * 2]).toBe(0);
        }
        if (grow) {
          sim.paint([{ kind: 'wall', from: [30, 0], to: [30, 47], radius: 1 }]);
          env = await sim.readEnv();
          expect(wall(29, 24) && !wall(28, 24)).toBe(true);
          expect(scent[(24 * W + 29) * 2]).toBeGreaterThan(0); // no step yet
          face = 29;
        }
        for (const scale of scales) {
          // A pixel column 1.6 cells before the wall's face, beside the texels that hold part of the wall.
          const view: View = { center: [29.4 - 0.5 * scale, 24.0291], scale };
          const off = await backend.capture(sim, viewed, view, cw, ch);
          const on = await backend.capture(sim, { ...viewed, showScent: true }, view, cw, ch);
          let [max, n] = [0, 0];
          for (let y = 0; y < ch; y++)
            for (let x = 0; x < cw; x++) {
              const p: [number, number] = [
                (x + 0.5 - cw / 2) * scale + view.center[0],
                (y + 0.5 - ch / 2) * scale + view.center[1],
              ];
              const wrapped = (d: number) => d - W * Math.round(d / W);
              // The wall with its ramp of one pixel, the food's flake and the trail that sets the hold.
              const edge = 0.5 * scale + 0.1;
              if (wrapped(p[0] - face) > -edge && wrapped(p[0] - 33) < edge) continue;
              if (Math.abs(wrapped(p[0] - 22)) < 1.5 + 2 + scale) continue;
              if (Math.abs(wrapped(p[0] - 60)) < 4 + 2 * scale) continue;
              const i = (y * cw + x) * 4;
              const { food: f, line, repellent, kink } = scentAt(scent, [W, H], 'wrap', wall, p, scale, true, sensors);
              if (kink) continue;
              if (line > 0.1 && Math.abs(wrapped(p[0] - 31)) < 3 * scale) near++;
              const want = scentOver(bg, 'paper', f, line, repellent);
              for (let k = 0; k < 3; k++) {
                const shade = fromByte(off.data[i + k] ?? 0) / (bg[k] ?? 1);
                const d = Math.abs((on.data[i + k] ?? 0) - toByte((want[k] ?? 0) * shade));
                [max, n] = [Math.max(max, d), n + 1];
              }
            }
          if (max > 3)
            worst.push(`at ${scale}, ${steps} steps, ${grow ? 'grown' : 'as painted'}: max ${max} over ${n / 3}`);
        }
      }
      expect(worst).toEqual([]);
      expect(near).toBeGreaterThan(100); // the line runs beside the wall
    });

    // A paused simulation keeps its coarse map: the first version filled it in every frame, reading every cell (review
    // of 2026-11-11: 4 ms per frame at 4096 × 2560). A step, a stroke or a new zoom level fill it again, so the view
    // never shows an old scent. The trail has a coarse map too for a view zoomed out (ADR 0028), under the same rule:
    // each change fills both maps, one pass each.
    it('fills the coarse maps again only when the scent, the trail, the shape or the level changed', async () => {
      const settings = { ...extended({ style: 'paper', layout: 'empty', strains: [defaultStrain(0)] }), bloom: 0 };
      const sim = await make(settings, W, H, 1);
      sim.paint([{ kind: 'food', from: [20, 24], to: [20, 24], radius: 3 }]);
      sim.run(100);
      await backend.settle(sim);
      const view: View = { center: [32.0137, 24.0291], scale: 3 };
      const on = { ...settings, showScent: true };
      await backend.capture(sim, on, view, 32, 24); // builds the view and fills the map
      const gl = (backend as unknown as { gl?: WebGL2RenderingContext }).gl;
      if (kind === 'webgl2' && !gl) throw new Error('no WebGL2 context');
      const passes = gl ? vi.spyOn(gl, 'drawArrays') : vi.spyOn(GPUCommandEncoder.prototype, 'beginRenderPass');
      onTestFinished(() => {
        vi.restoreAllMocks();
      });
      const count = async (v: View = view) => {
        const before = passes.mock.calls.length;
        await backend.capture(sim, on, v, 32, 24);
        return passes.mock.calls.length - before;
      };
      const kept = await count();
      expect(await count()).toBe(kept);
      sim.run(1);
      expect(await count()).toBe(kept + 2);
      expect(await count()).toBe(kept);
      sim.paint([{ kind: 'food', from: [44, 24], to: [44, 24], radius: 3 }]);
      expect(await count()).toBe(kept + 2);
      expect(await count({ ...view, scale: 6 })).toBe(kept + 2);
      expect(await count({ ...view, scale: 6 })).toBe(kept);
      // Without the scent view only the trail's map is left, and up to 2 cells per pixel a frame needs no map.
      const plain = async (scale: number) => {
        const before = passes.mock.calls.length;
        await backend.capture(sim, settings, { ...view, scale }, 32, 24);
        return passes.mock.calls.length - before;
      };
      const frame = await plain(1.5);
      expect(await plain(1.5)).toBe(frame);
      expect(await plain(6)).toBe(frame);
      sim.run(1);
      expect(await plain(1.5)).toBe(frame);
      expect(await plain(6)).toBe(frame + 1);
      expect(await plain(6)).toBe(frame);
      sim.writeTrail(await sim.readTrail());
      expect(await plain(6)).toBe(frame + 1);
      expect(await plain(3)).toBe(frame + 1);
      vi.restoreAllMocks();
      // Steps while the map was kept (the map of 4 cells refreshes only its scent), then a stroke: the view shows the
      // scent of now.
      const foods = [
        { at: [20, 24] as [number, number], r: 3 },
        { at: [44, 24] as [number, number], r: 3 },
        { at: [52, 12] as [number, number], r: 2 },
      ];
      sim.run(20);
      expect((await follows(sim, settings, { ...view, scale: 6 }, foods.slice(0, 2))).failed).toEqual([]);
      sim.paint([{ kind: 'food', from: [52, 12], to: [52, 12], radius: 2 }]);
      for (const scale of [3, 6]) expect((await follows(sim, settings, { ...view, scale }, foods)).failed).toEqual([]);
    });

    // The scent view's line needs the strand in every style. WebGPU measured auto levels only in the styles that use
    // them, so in the agents style the strand stayed 0 after a reset: no line (review of 2026-11-11). The
    // reference is the 99th percentile of the summed trail, read from the trail, not from the backend's levels.
    it.each(STYLES)('measures the strand from frames in the %s style', async (style) => {
      const settings: Settings = {
        ...extended({ style, strains: [defaultStrain(0), defaultStrain(1)] }),
        showScent: true,
      };
      const sim = await make(settings, W, H, (W * H) / 2);
      sim.run(150);
      backend.forget();
      const view: View = { center: [32, 24], scale: 0.5 };
      for (let k = 0; k < 200 && backend.levels().strand === 0; k++) {
        backend.draw(sim, settings, view, true);
        await sim.finish();
        await new Promise((r) => setTimeout(r, 2));
      }
      const trail = await sim.readTrail();
      const sums = Array.from({ length: W * H }, (_, i) =>
        [0, 1, 2, 3].reduce((t, c) => t + (trail[i * 4 + c] ?? 0), 0),
      );
      sums.sort((a, b) => a - b);
      const p99 = sums[W * H - Math.ceil(0.01 * W * H)] ?? 0;
      expect(p99).toBeGreaterThan(0);
      // Read within its log2 bin (exposure.ts levelWithin()); WebGL2 reads a grid of samples.
      expect(backend.levels().strand / p99).toBeGreaterThan(0.9);
      expect(backend.levels().strand / p99).toBeLessThan(1.1);
    });

    // An export measures its own levels (Engine.snapshot(), Backend.measured()); the levels of the frames, and with
    // them the line of the view, stay as the smoothing left them (review of 2026-11-11: the line jumped after an export).
    it('measures the levels of an export without changing those of the frames', async () => {
      const settings: Settings = { ...extended({ strains: [defaultStrain(0)] }), showScent: true };
      const sim = await make(settings, W, H, (W * H) / 2);
      sim.run(60);
      await backend.settle(sim);
      sim.run(200);
      const live = backend.levels();
      const own = await backend.measured(sim);
      expect(backend.levels()).toEqual(live);
      expect(own.strand).not.toBe(live.strand);
      const settled = await backend.settle(sim); // what a settled frame uses
      for (const k of ['gain', 'black', 'strand'] as const) expect(own[k] / settled[k]).toBeCloseTo(1, 9);
    });
  });

  // Without food, light or walls the renderer takes the pass without them (`ENV` off), which must draw the pixels
  // of ef7f2af: the reference above computes them on the CPU. The dither moves a channel by at most 1, rounding by
  // 1 more, the gel's hardware filtering of its height field by at most 2. Fit (one bilinear lookup) and zoomed
  // out (the mean under each pixel), every style, across the wrap seam, the box edge and the dish rim.
  describe('styles without food, light or walls', () => {
    const SIZE = 128;

    // Zoomed out, a pixel shows the mean of the trail over its square (ADR 0028): from the trail itself up to 2 cells
    // per pixel, above from a coarse map of the mean over 2, 4, 8 or 16 cells per side. A trail of noise from cell to
    // cell: a cell left out or counted twice shows. Sides that no power of two divides, where a texel of a map covers a
    // share of a cell; the copies of the periodic grid far from it; and the largest zoom, 8 cells per pixel.
    it.each(
      BOUNDARIES.flatMap((boundary) =>
        (
          [
            [64, 48],
            [47, 33],
          ] as const
        ).map(([w, h]) => ({ boundary, w, h })),
      ),
    )(
      'draw the mean of the trail under each pixel when zoomed out ($boundary, $w × $h)',
      async ({ boundary, w, h }) => {
        const base: Settings = {
          ...defaultSettings(),
          boundary,
          layout: 'empty',
          strains: [defaultStrain(0), defaultStrain(1)],
          exposure: 0,
          bloom: 0,
        };
        const sim = await make(base, w, h, 1);
        const trail = new Float32Array(w * h * 4);
        let r = 12345;
        const rand = () => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 2 ** 32;
        for (let i = 0; i < w * h; i++) {
          trail[i * 4] = 40 * rand() ** 3;
          trail[i * 4 + 1] = 40 * rand() ** 3;
        }
        sim.writeTrail(trail);
        const levels = await backend.settle(sim);
        expect([1.5, 2, 3.9, 4, 8, 15.9, 16, 40].map(trailLevel)).toEqual([0, 1, 1, 2, 3, 3, 4, TRAIL_LEVELS_MAX]);
        const worst: string[] = [];
        const views: View[] = [1.01, 1.5, 1.99, 2, 2.5, 3.9, 4, 5.3, 8].map((scale) => ({
          center: [w / 2 + 0.37, h / 2 - 0.21],
          scale,
        }));
        // The copies of a periodic grid, more than one period away from it.
        if (boundary === 'wrap')
          views.push({ center: [-3.3 * w, 2.7 * h], scale: 7.5 }, { center: [5.2 * w, -4 * h], scale: 2.2 });
        for (const style of ['glow', 'paper'] as const)
          for (const view of views) {
            const settings = { ...base, style };
            // The levels of the frame, as with one agent per cell: shared cells draw the whole net (ADR 0145).
            const img = await backend.capture(sim, { ...settings, collisions: true }, view, 96, 64);
            const ref = styleReference(
              { trail },
              [w, h],
              settings,
              view,
              { exposure: levels.gain, black: levels.black },
              [96, 64],
            );
            let [max, sum] = [0, 0];
            for (let i = 0; i < ref.length; i++) {
              if (i % 4 === 3) continue;
              const d = Math.abs((img.data[i] ?? 0) - (ref[i] ?? 0));
              [max, sum] = [Math.max(max, d), sum + d];
            }
            const mean = sum / ((ref.length / 4) * 3);
            // The dither moves a channel by at most 1.
            if (max > 2 || mean > 0.75) worst.push(`${style} at ${view.scale}: max ${max}, mean ${mean.toFixed(2)}`);
          }
        expect(worst).toEqual([]);
      },
    );

    it.each(BOUNDARIES)(
      'match the colours of the pass before food and walls looked like them (%s)',
      async (boundary) => {
        const [w, h] = [64, 48];
        const base: Settings = {
          ...defaultSettings(),
          boundary,
          layout: 'empty',
          strains: [defaultStrain(0), defaultStrain(1)],
          exposure: 1,
          bloom: 0,
          density: 0.5,
        };
        const sim = await make(base, w, h, (w * h) / 2);
        sim.run(3); // agents that moved, for the agents style
        const counts = await sim.readCounts();
        const trail = new Float32Array(w * h * 4);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const blob = (bx: number, by: number, r: number) =>
              Math.exp(-((x - bx) ** 2 + (y - by) ** 2) / (2 * r * r));
            trail[(y * w + x) * 4] = 1 + 30 * blob(14, 14, 3) + 12 * blob(3, 22, 2) + 9 * blob(60, 40, 3);
            trail[(y * w + x) * 4 + 1] = 20 * blob(40, 28, 4) + 6 * blob(10, 2, 2);
          }
        sim.writeTrail(trail);
        const levels = await backend.settle(sim);
        expect(sim.hasEnvironment).toBe(false);
        const worst: string[] = [];
        for (const style of STYLES)
          // Zoomed out: 1.5 cells per pixel from the trail itself, 2.5 and 5.3 from its coarse maps of 2 and 4 cells.
          for (const view of [
            { center: [14, 12], scale: 1 / 4 },
            { center: [32, 24], scale: 1.5 },
            { center: [31.3, 22.7], scale: 2.5 },
            { center: [31.3, 22.7], scale: 5.3 },
          ] as View[]) {
            const settings = { ...base, style };
            const agents = style === 'agents';
            const exposure = (agents ? 0.4 / base.density : levels.gain) * 2 ** base.exposure;
            // The levels of the frame, as with one agent per cell: shared cells draw the whole net (ADR 0145).
            const img = await backend.capture(sim, { ...settings, collisions: !agents }, view, SIZE, SIZE);
            const ref = styleReference(
              { trail, counts },
              [w, h],
              settings,
              view,
              { exposure, black: agents ? 0 : levels.black },
              [SIZE, SIZE],
            );
            let [max, sum] = [0, 0];
            for (let i = 0; i < ref.length; i++) {
              if (i % 4 === 3) continue;
              const d = Math.abs((img.data[i] ?? 0) - (ref[i] ?? 0));
              [max, sum] = [Math.max(max, d), sum + d];
            }
            const mean = sum / ((ref.length / 4) * 3);
            if (max > (style === 'gel' ? 3 : 2) || mean > 0.75)
              worst.push(`${style} at scale ${view.scale}: max ${max}, mean ${mean.toFixed(2)}`);
          }
        expect(worst).toEqual([]);
      },
    );
  });

  // The gel height field has a one-cell border, so it is two texels larger than the grid (render.ts).
  if (kind === 'webgpu')
    it.each([true, false])('draws a grid at the largest side it reports, in every style (wide %s)', async (wide) => {
      const { device } = instance(backend, WebGpuBackend).gpu;
      const side = backend.maxGridSide;
      const sim = await make({}, wide ? side : 16, wide ? 16 : side, 64);
      for (const style of STYLES) {
        device.pushErrorScope('validation');
        await backend.capture(sim, { ...defaultSettings(), style }, { center: [8, 8], scale: 1 }, 8, 8);
        expect((await device.popErrorScope())?.message, style).toBeUndefined();
      }
    });

  // WebGPU sorts the agent buffer by position now and then, into the other of two buffers (shaders/sort.wgsl);
  // the model must not notice (ADR 0005). Random streams and claim keys follow the agent id, not the slot.
  if (kind === 'webgpu')
    describe('agent sort', () => {
      const strains = [0, 1, 2].map((i) => defaultStrain(i));

      // 72 steps: sorting every 1, 8 or 32 steps makes 72, 9 or 3 sorts, so runs end on either buffer.
      async function open(collisions: boolean, sortInterval: number) {
        const patch = { seed: 7, collisions, density: collisions ? 0.5 : 2, strains };
        const sim = instance(await make(patch, 64, 48, collisions ? 1536 : 6144), Simulation);
        sim.sortInterval = sortInterval;
        sim.run(72);
        return sim;
      }

      // Every random stream: inoculate and cut draw from TOOL, shrinkage from SHRINK, and the wall and the
      // box edge block moves (BLOCK). Agent counts that are not a multiple of the workgroup size and a grid
      // that is not a multiple of the 8-cell sort tile check the bounds of the sort.
      async function arena(collisions: boolean, sortInterval: number) {
        const patch: Partial<Settings> = {
          seed: 11,
          collisions,
          density: collisions ? 0.4 : 2,
          strains,
          boundary: 'box',
          shrink: 0.01,
        };
        const sim = instance(await make(patch, 61, 45, collisions ? 1001 : 5003), Simulation);
        sim.sortInterval = sortInterval;
        sim.paint([{ kind: 'wall', from: [10, 10], to: [50, 30], radius: 1.5 }]);
        sim.run(20);
        sim.run(1, { kind: AgentToolKind.inoculate, x: 30, y: 22, radius: 8, strain: 1, revive: 0.5 });
        sim.run(15);
        sim.run(1, { kind: AgentToolKind.cut, x: 20, y: 20, radius: 6, strain: 0, revive: 0 });
        sim.run(35);
        return sim;
      }

      // Walls in the way of sensors up to 64 cells long (ADR 0020), on the periodic grid.
      async function walled(collisions: boolean, sortInterval: number) {
        const far = [9, 30, 64].map((sensorOffset, i) => ({ ...defaultStrain(i), sensorOffset }));
        const patch = { seed: 13, collisions, density: collisions ? 0.5 : 2, strains: far };
        const sim = instance(await make(patch, 64, 48, collisions ? 1536 : 6144), Simulation);
        sim.sortInterval = sortInterval;
        sim.paint(WALLS);
        sim.reset();
        sim.run(72);
        return sim;
      }

      const state = async (sim: Sim) => ({ agents: await sim.readAgents(), trail: Array.from(await sim.readTrail()) });
      const BUILDS = { wrap: open, 'box with tools and shrinkage': arena, 'walls in the way of sensors': walled };

      it.each([
        ['wrap', false],
        ['wrap', true],
        ['box with tools and shrinkage', false],
        ['box with tools and shrinkage', true],
        ['walls in the way of sensors', false],
        ['walls in the way of sensors', true],
      ] as const)(
        'gives the same agents and trails as unsorted runs (%s, collisions %s)',
        async (scene, collisions) => {
          const build = BUILDS[scene];
          const unsorted = await state(await build(collisions, 0));
          if (scene === 'box with tools and shrinkage') {
            // Shrinkage must kill a part of the agents, or its random stream would not matter.
            const dead = unsorted.agents.filter((a) => (a.bits & 4) === 0).length;
            expect(dead).toBeGreaterThan(unsorted.agents.length / 10);
            expect(dead).toBeLessThan(unsorted.agents.length);
          }
          for (const interval of [1, 8, 32]) {
            const sorted = await state(await build(collisions, interval));
            expect(sorted.trail, `sort every ${interval} steps`).toEqual(unsorted.trail);
            expect(sorted.agents, `sort every ${interval} steps`).toEqual(unsorted.agents);
          }
        },
      );

      // The engine gives the sort a turn of its own (ADR 0028): sortNow() runs the sort of the next step that sorts,
      // up to some steps ahead of it, and that step then runs without it. The agents and the trail are those of a
      // run that sorts inside its steps, and each interval still sorts once.
      it.each([false, true])(
        'sorts ahead of its step with the same agents and trail (collisions %s)',
        async (collisions) => {
          const patch = { seed: 7, collisions, density: collisions ? 0.5 : 2, strains };
          const n = collisions ? 2400 : 9600;
          const [inStep, ahead] = [
            instance(await make(patch, 80, 60, n), Simulation),
            instance(await make(patch, 80, 60, n), Simulation),
          ];
          inStep.run(70);
          let sorts = 0;
          /** Steps as the engine runs them: the sort first, in its own submission, when one of the steps holds it. */
          const turn = (steps: number) => {
            const before = ahead.agentBuffer;
            if (ahead.sortDue(steps)) {
              ahead.sortNow();
              sorts++;
              expect(ahead.agentBuffer, 'the sort writes the other buffer').not.toBe(before);
              expect(ahead.sortDue(steps), 'sorted for that step').toBe(false);
            }
            const sorted = ahead.agentBuffer;
            ahead.run(steps);
            expect(ahead.agentBuffer, 'no second sort in the steps').toBe(sorted);
          };
          for (let k = 0; k < 29; k++) turn(1); // step 0 sorts
          turn(4); // steps 29 to 32: the sort of step 32, three steps ahead
          for (let k = 0; k < 20; k++) turn(1);
          turn(17); // steps 53 to 69: the sort of step 64
          expect(ahead.step).toBe(70);
          expect(sorts).toBe(3);
          expect(await state(ahead)).toEqual(await state(inStep));
          // A reset starts over: step 0 sorts again.
          ahead.reset();
          expect(ahead.sortDue(1)).toBe(true);
          ahead.sortInterval = 0;
          expect(ahead.sortDue(100)).toBe(false);
        },
      );

      it('really reorders the buffer, and keeps every id once', async () => {
        const sim = instance(
          await make({ seed: 7, density: 2, strains: [defaultStrain(0)] }, 96, 80, 15360),
          Simulation,
        );
        sim.run(33); // two sorts: steps 0 and 32
        const raw = new Uint32Array(await readBuffer(sim.device, sim.agentBuffer));
        const ids = Array.from({ length: sim.agents }, (_, k) => (raw[k * 4 + 3] ?? 0) >>> 3);
        expect(new Set(ids).size).toBe(sim.agents);
        expect(ids.filter((id, k) => id !== k).length).toBeGreaterThan(sim.agents / 2);
      });

      // One step sorts once (buffer 1 is current), 40 steps sort twice (buffer 0).
      it.each([
        ['one sort', 1],
        ['two sorts', 40],
      ] as const)('writes an agent by id after %s, without creating a duplicate id', async (_, steps) => {
        const sim = await make({ seed: 7, density: 1, strains: [defaultStrain(0), defaultStrain(1)] }, 64, 64, 4096);
        sim.run(steps);
        const before = await sim.readAgents();
        sim.writeAgent(1234, { x: 10.5, y: 20.5, heading: 1, bits: 4 | 1 });
        const after = await sim.readAgents(); // throws if an id is missing or doubled
        expect(after[1234]).toEqual({ x: 10.5, y: 20.5, heading: 1, bits: 5 });
        expect(after.filter((_, i) => i !== 1234)).toEqual(before.filter((_, i) => i !== 1234));
        expect(() => {
          sim.writeAgent(4096, { x: 0, y: 0, heading: 0, bits: 4 });
        }).toThrow(RangeError);
      });

      it('builds the occupancy from the current buffer when collisions are switched on', async () => {
        const run = async (sortInterval: number) => {
          const settings = { ...defaultSettings(), seed: 9, density: 0.5, strains };
          const sim = instance(await make(settings, 64, 48, 1500), Simulation);
          sim.sortInterval = sortInterval;
          sim.run(1); // sorted: buffer 1 is current
          sim.update({ ...settings, collisions: true });
          sim.run(40);
          return state(sim);
        };
        expect(await run(32)).toEqual(await run(0));
      });

      it.each([false, true])('starts over from scratch after an odd number of sorts (collisions %s)', async (c) => {
        const patch = { seed: 9, collisions: c, density: 0.5, strains };
        const sim = instance(await make(patch, 64, 48, 1500), Simulation);
        sim.run(1); // sorted: buffer 1 is current
        sim.reset();
        sim.run(40);
        const fresh = await make(patch, 64, 48, 1500);
        fresh.run(40);
        expect(await state(sim)).toEqual(await state(fresh));
      });
    });

  // WebGL2 sorts by the tile of each agent's cell (gl/glsl/order.frag). With one agent per cell it draws its point passes
  // in that order (ADR 0028); while agents share cells it moves the agents themselves (ADR 0142). Each point pass sums
  // integers or takes a maximum, and every random draw follows the id, so the model must not notice the order. The grids
  // hold several tiles of ORDER_TILE cells, with sides that no tile divides, and agent counts that fill no row of the
  // agents' layout.
  if (kind === 'webgl2')
    describe('order of the point passes', () => {
      const strains = [0, 1, 2].map((i) => defaultStrain(i));
      const WIDE: Stroke = { kind: 'wall', from: [20, 60], to: [180, 60], radius: 1.5 };

      async function open(collisions: boolean, sortInterval: number) {
        const patch = { seed: 7, collisions, density: collisions ? 0.5 : 2, strains };
        const sim = instance(await make(patch, 200, 150, collisions ? 15_001 : 60_001), GlSim);
        sim.sortInterval = sortInterval;
        sim.run(72);
        return sim;
      }

      // Inoculate and cut place agents (claims of a tool's spot with collisions), shrinkage kills, and the wall and the
      // box edge block moves.
      async function arena(collisions: boolean, sortInterval: number) {
        const patch: Partial<Settings> = {
          seed: 11,
          collisions,
          density: collisions ? 0.4 : 2,
          strains,
          boundary: 'box',
          shrink: 0.01,
        };
        const sim = instance(await make(patch, 197, 141, collisions ? 1_001 : 30_003), GlSim);
        sim.sortInterval = sortInterval;
        sim.paint([WIDE]);
        sim.run(20);
        sim.run(1, { kind: AgentToolKind.inoculate, x: 100, y: 70, radius: 30, strain: 1, revive: 0.5 });
        sim.run(15);
        sim.run(1, { kind: AgentToolKind.cut, x: 60, y: 40, radius: 25, strain: 0, revive: 0 });
        sim.run(35);
        return sim;
      }

      // Covered food reads the agents per cell after the moves, a point pass, or the deposits where agents share cells (diffuse.frag COVERED).
      async function covered(collisions: boolean, sortInterval: number) {
        const patch = { seed: 13, collisions, coveredFood: true, density: collisions ? 0.5 : 2, strains };
        const sim = instance(await make(patch, 150, 130, collisions ? 9_751 : 39_000), GlSim);
        sim.sortInterval = sortInterval;
        sim.paint([{ kind: 'food', from: [30, 30], to: [120, 100], radius: 6 }]);
        sim.run(72);
        return sim;
      }

      const state = async (sim: Sim) => ({
        agents: await sim.readAgents(),
        trail: Array.from(await sim.readTrail()),
        scent: Array.from(await sim.readScent()),
        counts: Array.from(await sim.readCounts()),
      });
      const BUILDS = { wrap: open, 'box with tools and shrinkage': arena, 'covered food': covered };
      /**
       * The slot at place k of the order, of agents that moved: they lie in blocks of 32 × 32 slots, and the last blocks
       * of a row and of a column are smaller (common.glsl blockTexel()).
       */
      const slotAt = (k: number, wide: number, rows: number) => {
        const band = Math.floor(k / (32 * wide));
        const inBand = k - band * 32 * wide;
        const tall = Math.min(32, rows - band * 32);
        const column = Math.floor(inBand / (32 * tall));
        const inBlock = inBand - column * 32 * tall;
        const w = Math.min(32, wide - column * 32);
        return (band * 32 + Math.floor(inBlock / w)) * wide + column * 32 + (inBlock % w);
      };
      /** The agent id of each slot of the order. */
      const indices = (sim: GlSim) => Array.from(sim.readOrder().filter((_, i) => i % 2 === 1));

      it.each([
        ['wrap', false],
        ['wrap', true],
        ['box with tools and shrinkage', false],
        ['box with tools and shrinkage', true],
        ['covered food', false],
        ['covered food', true],
      ] as const)(
        "gives the same agents, trails, scent and counts as runs in the agents' order (%s, collisions %s)",
        async (scene, collisions) => {
          const build = BUILDS[scene];
          const plain = await build(collisions, 0);
          const unsorted = await state(plain);
          expect(indices(plain), "without a sort the points keep the agents' order").toEqual(
            indices(plain).map((_, k) => k),
          );
          expect(
            unsorted.counts.some((n) => n > 1),
            'cells with more than one agent',
          ).toBe(!collisions);
          for (const interval of [1, 8, 32]) {
            const sim = await build(collisions, interval);
            const order = indices(sim);
            expect(order.filter((i, k) => i !== k).length, `sort every ${interval} steps`).toBeGreaterThan(
              order.length / 4,
            );
            expect(await state(sim), `sort every ${interval} steps`).toEqual(unsorted);
          }
        },
        180_000, // GitHub: up to 36.0 s, PR #40 (ADR 0010)
      );

      // The keys of the sort are those of the agents at the sort: the tile of the cell of a living agent and of a dead one
      // on its way back (heading below 0), and the key after the last tile for another dead one and for a slot past the
      // last agent. Equal keys keep the order of the slots before, which the first sort finds in the order of the ids.
      // 100,003 agents fill 49 rows of slots, so the second band of blocks is 17 rows high.
      it.each([
        [true, 20_001],
        [false, 20_001],
        [false, 100_003],
      ])('orders every slot once, by the tile of its agent (collisions %s, %i agents)', async (collisions, n) => {
        const sim = instance(
          await make({ seed: 5, density: 1, strains, boundary: 'box', shrink: 0.01, collisions }, 197, 141, n),
          GlSim,
        );
        sim.sortInterval = 0;
        sim.run(64); // the next step sorts with an interval of 32
        const agents = await sim.readAgents();
        expect(agents.filter((a) => (a.bits & 4) === 0).length, 'dead agents').toBeGreaterThan(1000);
        sim.sortInterval = 32;
        expect(sim.sortDue(1)).toBe(true);
        sim.sortNow();
        const order = sim.readOrder();
        const slots = order.length / 2;
        expect(slots).toBe(sim.agentWidth * Math.ceil(sim.agents / sim.agentWidth));
        const [tilesX, tilesY] = [Math.ceil(197 / ORDER_TILE), Math.ceil(141 / ORDER_TILE)];
        const none = tilesX * tilesY;
        const key = (i: number) => {
          const a = agents[i];
          if (!a || ((a.bits & 4) === 0 && a.heading >= 0)) return none;
          return Math.floor(Math.floor(a.y) / ORDER_TILE) * tilesX + Math.floor(Math.floor(a.x) / ORDER_TILE);
        };
        const seen = new Set<number>();
        const rows = slots / sim.agentWidth;
        let [pk, pi] = [-1, -1];
        let wrong = 0;
        for (let k = 0; k < slots; k++) {
          const slot = collisions ? k : slotAt(k, sim.agentWidth, rows);
          const [kk, i] = [order[2 * slot] ?? -1, order[2 * slot + 1] ?? -1];
          seen.add(i);
          if (kk !== key(i) || !(pk < kk || (pk === kk && pi < i))) wrong++;
          [pk, pi] = [kk, i];
        }
        expect(wrong, 'places with a wrong key or in a wrong order').toBe(0);
        // The agents moved with their ids: none is lost, doubled or changed.
        expect(await sim.readAgents()).toEqual(agents);
        expect(seen.size).toBe(slots);
        expect(Math.max(...seen)).toBe(slots - 1);
        expect(new Set(Array.from({ length: none + 1 }, (_, t) => t).filter((t) => order.includes(t))).size).toBe(
          none + 1,
        );
      });

      // The engine gives the sort a turn of its own (ADR 0028), as on WebGPU: sortNow() sorts for the next step that
      // sorts, which then runs without it.
      it.each([false, true])('sorts ahead of its step with the same state (collisions %s)', async (collisions) => {
        const patch = { seed: 7, collisions, density: collisions ? 0.5 : 2, strains };
        const n = collisions ? 7_500 : 30_000;
        const [inStep, ahead] = [
          instance(await make(patch, 150, 100, n), GlSim),
          instance(await make(patch, 150, 100, n), GlSim),
        ];
        inStep.run(70);
        let sorts = 0;
        const turn = (steps: number) => {
          if (ahead.sortDue(steps)) {
            const before = indices(ahead);
            ahead.sortNow();
            sorts++;
            expect(ahead.sortDue(steps), 'sorted for that step').toBe(false);
            if (sorts > 1) expect(indices(ahead), 'a new order').not.toEqual(before);
          }
          const sorted = indices(ahead);
          ahead.run(steps);
          expect(indices(ahead), 'no second sort in the steps').toEqual(sorted);
        };
        for (let k = 0; k < 29; k++) turn(1); // step 0 sorts
        turn(4); // steps 29 to 32: the sort of step 32, three steps ahead
        for (let k = 0; k < 20; k++) turn(1);
        turn(17); // steps 53 to 69: the sort of step 64
        expect(ahead.step).toBe(70);
        expect(sorts).toBe(3);
        expect(await state(ahead)).toEqual(await state(inStep));
        // A reset starts over: the points draw in the agents' order, and step 0 sorts again.
        ahead.reset();
        expect(indices(ahead)).toEqual(indices(ahead).map((_, k) => k));
        expect(ahead.sortDue(1)).toBe(true);
        ahead.sortInterval = 0;
        expect(ahead.sortDue(100)).toBe(false);
      });

      it.each([
        ['one sort', 1],
        ['two sorts', 40],
      ] as const)('writes an agent by id after %s, and leaves the others', async (_, steps) => {
        const sim = await make(
          { seed: 7, density: 1, strains: [defaultStrain(0), defaultStrain(1)] },
          200,
          150,
          30_001,
        );
        sim.run(steps);
        const before = await sim.readAgents();
        for (const id of [0, 1234, 30_000]) {
          sim.writeAgent(id, { x: 10.5, y: 20.5, heading: 1, bits: 4 | 1 });
          before[id] = { x: 10.5, y: 20.5, heading: 1, bits: 5 };
        }
        expect(await sim.readAgents()).toEqual(before);
        expect(() => {
          sim.writeAgent(30_001, { x: 0, y: 0, heading: 0, bits: 4 });
        }).toThrow(RangeError);
      });

      // The passes of one agent per cell take the slot as the id. So a switch of that rule puts the agents back into the
      // order of their ids, and a switch back finds that order in `order`, not the one of the point passes.
      it('gives the same run when one agent per cell goes on and off again', async () => {
        const run = async (sortInterval: number) => {
          const settings = { ...defaultSettings(), seed: 9, density: 0.5, strains };
          const sim = instance(await make(settings, 200, 150, 15_001), GlSim);
          sim.sortInterval = sortInterval;
          const states = [];
          for (const collisions of [false, true, false]) {
            const before = await sim.readAgents();
            sim.update({ ...settings, collisions });
            expect(await sim.readAgents(), `collisions ${collisions}`).toEqual(before);
            sim.run(33); // steps 0, 32, 64 and 96 sort
            states.push(await state(sim));
          }
          return states;
        };
        expect(await run(32)).toEqual(await run(0));
      }, 180_000);
    });
});
