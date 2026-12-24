// The style Agents only with one agent per cell: each agent as a long exposure of its last places. A fine line along
// its way fades with age, a fine dot marks its present place, and the crowd around it lifts the line. This file holds
// the numbers of the rule and the uniform of its passes (shaders/agent-light.wgsl, gl/glsl/agent-light.vert and
// .frag), and the CPU reference that the tests compare with (ADR 0117).
// Display only: no pass of the simulation reads any of it.

/**
 * The numbers of the look. Lengths are in cells, unless they say pixels.
 * - `places`, `fewest`, `budget`: an agent keeps its last `places` places, or fewer, down to `fewest`, where the slots
 *   times the places would pass `budget`.
 * - `slots`, `cells`: above so many slots, or so many cells of the grid, the look is off, and the style draws as before
 *   (ADR 0114). The maps of the crowd take 32 bytes per cell, and each shown step blurs them anew.
 * - `points`: the most points of the maps of the crowd. Above it, places in a row share one point, with their weight.
 * - `now`: the share of the light of an agent at its present place.
 * - `line`, `dot`, `least`: the width (sigma) of a line and of the dot, and at least so many pixels.
 * - `grow`: how much wider the oldest part of a line is.
 * - `fine`, `near`: how far the two maps of the crowd reach (sigma): N the tone of the body, D the lift of the lines.
 * - `bend`, `bends`, `quads`: the pixels of one straight part of a line, the most parts per step, and the most quads
 *   that parts above one per step may add up to. The cap makes a line less round, it never drops a place or an agent.
 * - `stretch`: zoomed out, steps that together are shorter than so many pixels share one straight part.
 * - `dotLight`, `lineLight`, `crowdLight`, `full`, `haze`, `body`, `core`: the light (agentLight()).
 * - `whole`: pixels per cell below which the light of an agent falls with the area of a cell. A line is never thinner
 *   than `least`, so far zoomed out the agents would add up to white.
 * - `jump`: an agent that moved farther than this in one step died and was born again. Its trace starts anew.
 */
export const TRACE = {
  places: 16,
  fewest: 5,
  budget: 2 ** 21,
  slots: 3 * 2 ** 17,
  cells: 2 ** 22,
  points: 2 ** 20,
  now: 0.22,
  line: 0.075,
  dot: 0.11,
  least: 0.6,
  grow: 0.05,
  fine: 1,
  near: 2,
  bend: 8,
  bends: 6,
  quads: 2 ** 21,
  stretch: 6,
  dotLight: 1.5,
  lineLight: 2.4,
  crowdLight: 200,
  full: 0.6,
  haze: 0.15,
  body: 0.7,
  core: 4,
  whole: 2,
  jump: 3,
} as const;

/** Parts of a cell in a stored place: 24 bits hold it for grids up to 16,384 cells wide, with its cell kept. */
export const PLACE_UNIT = 1024;
/** Bytes of a stored place: x and the count of places in one u32, y and the strain in the other. */
export const PLACE_BYTES = 8;
/** Bytes of `struct Light` in agent-light.wgsl, which is also the std140 block `Light` of agent-light.vert. */
export const LIGHT_BYTES = 176;

/** The settings that decide whether the look is on. */
interface TraceSettings {
  style: string;
  collisions: boolean;
}

/**
 * Whether a frame with these settings draws the traces: the style Agents only, one agent per cell, at most TRACE.slots
 * slots (alive and dead) and at most TRACE.cells cells. Else nothing is allocated, and no pass of the look runs.
 */
export const traceOn = (s: TraceSettings, slots: number, cells: number): boolean =>
  s.style === 'agents' && s.collisions && slots <= TRACE.slots && cells <= TRACE.cells;

/** K: how many places the trace of an agent holds, the present one with them. */
export function tracePlaces(slots: number): number {
  return Math.min(TRACE.places, Math.max(TRACE.fewest, Math.floor(TRACE.budget / Math.max(slots, 1))));
}

/**
 * How many places an agent holds that the memory first sees after `step` steps, all of them its present place: it
 * counts as one that rested there. An agent is not older than its run, so at the start of a run it is new. Both
 * backends then draw the same first frames, whether their memory starts before the first step or after it.
 */
export const restedPlaces = (places: number, step: number): number => Math.min(places, step + 1);

/**
 * The layers of the memory of places, one per step. WebGL2 keeps even and odd layers in two textures, as a pass must
 * not read the texture that it writes, so the count is even.
 */
export const traceLayers = (places: number): number => places + (places % 2);

/** How many places in a row share one point of the maps of the crowd, which are at least a cell wide anyway. */
export const crowdGroup = (slots: number, places: number): number =>
  Math.max(1, Math.ceil((Math.max(slots, 1) * places) / TRACE.points));

/** The weight of each place, the present one first; together 1. The older ones fade out as cos². */
export function traceWeights(places: number): number[] {
  const old = Array.from({ length: places - 1 }, (_, i) => Math.cos((Math.PI * (i + 1)) / 2 / places) ** 2);
  const sum = old.reduce((a, b) => a + b, 0);
  return [TRACE.now, ...old.map((w) => (w * (1 - TRACE.now)) / sum)];
}

/** The longest way of one step that a trace follows: TRACE.jump, or more for a strain with longer steps. */
export function traceReach(strains: readonly { stepSize: number }[]): number {
  return Math.max(TRACE.jump, ...strains.map((s) => s.stepSize + 0.5));
}

/** The straight parts of a line per step at `px` pixels per cell. */
export function traceParts(px: number, slots: number, places: number): number {
  const wanted = Math.min(TRACE.bends, Math.max(1, Math.ceil(px / TRACE.bend)));
  return Math.max(1, Math.min(wanted, Math.floor(TRACE.quads / (Math.max(slots, 1) * (places - 1)))));
}

/** The steps that one straight part of a line covers at `px` pixels per cell: 1, or more zoomed out. */
export function traceSpan(px: number, places: number): number {
  return Math.min(places - 1, Math.max(1, Math.floor(TRACE.stretch / px)));
}

/** The widths at `px` pixels per cell, in pixels, and the factors of the light that depend on the zoom. */
export function traceWidths(px: number, places: number) {
  const line = Math.max(TRACE.least, TRACE.line * px);
  return {
    line,
    /** The growth of a line per place, in pixels: its width is hypot(line, grow · age). */
    grow: (TRACE.grow * px) / places,
    dot: Math.max(TRACE.least, TRACE.dot * px),
    /** Zoomed out the lines overlap: the crowd lifts them less. */
    fit: (TRACE.line * px) / line,
    /** The light of an agent, 1 from TRACE.whole pixels per cell on. */
    far: Math.min(1, (px / TRACE.whole) ** 2),
  };
}

/** How far in cells a quad can reach from the place that it starts at: a quad farther outside the view is dropped. */
export function traceMargin(px: number, places: number, reach: number): number {
  const w = traceWidths(px, places);
  const width = 3 * Math.max(w.dot, Math.hypot(w.line, w.grow * places));
  return Math.max(2, traceSpan(px, places)) * reach + (1 + width) / px;
}

/**
 * The pixels that the target of the light holds beside the canvas, on each side. The passes draw each quad of a wrapped
 * arena once, at its place nearest to the centre of the view, and lightAt() in render.wgsl repeats them: a zoomed out
 * view draws no quad twice. A quad at the edge of that one copy reaches over it, and the picture shows that part at the
 * other edge. So the target must hold it, also beside the canvas. `pixels` and `cells`: the side of the canvas and of
 * the grid.
 */
export function tracePad(pixels: number, cells: number, px: number, places: number, step: number): number {
  const w = traceWidths(px, places);
  // A part of a spline between two places begins and ends at most a sixth of a step beside them.
  const over = 1.2 * step * traceSpan(px, places) * px + 1 + 3 * Math.max(w.dot, Math.hypot(w.line, w.grow * places));
  const beside = (cells * px - pixels) / 2;
  return beside < over ? Math.max(0, Math.ceil(over + beside)) : 0;
}

/** What a frame gives the passes of the light. */
export interface LightInput {
  /** The canvas in pixels, and the view: the grid position at its centre and the cells per pixel. */
  canvas: readonly [number, number];
  view: { readonly center: readonly number[]; readonly scale: number };
  grid: readonly [number, number];
  wrap: boolean;
  slots: number;
  places: number;
  /** The layer of the memory that holds the present places. */
  head: number;
  strains: readonly { stepSize: number }[];
}

/** The size of the target of the light: the canvas, and what tracePad() adds. */
export function traceTarget(f: LightInput): [number, number] {
  const step = Math.max(...f.strains.map((s) => s.stepSize));
  const pad = (i: 0 | 1) => (f.wrap ? tracePad(f.canvas[i], f.grid[i], 1 / f.view.scale, f.places, step) : 0);
  return [f.canvas[0] + 2 * pad(0), f.canvas[1] + 2 * pad(1)];
}

/** Fills `struct Light` and returns the quads to draw: the dots and the parts of the lines. */
export function packLight(data: ArrayBuffer, f: LightInput): number {
  const fl = new Float32Array(data);
  const u = new Uint32Array(data);
  const px = 1 / f.view.scale;
  const w = traceWidths(px, f.places);
  const parts = traceParts(px, f.slots, f.places);
  const span = traceSpan(px, f.places);
  const margin = traceMargin(px, f.places, traceReach(f.strains));
  fl.set([...traceTarget(f), f.view.center[0] ?? 0, f.view.center[1] ?? 0, ...f.grid, px], 0);
  u.set(
    [f.wrap ? 1 : 0, f.slots, f.places, traceLayers(f.places), f.head, parts, span, crowdGroup(f.slots, f.places)],
    7,
  );
  fl.set([w.line, w.grow, w.dot, w.far], 16);
  fl.set([TRACE.dotLight, TRACE.lineLight, TRACE.crowdLight * w.fit, TRACE.full], 20);
  fl.set([TRACE.haze, TRACE.body, TRACE.core, margin], 24);
  fl.fill(0, 28, 44);
  fl.set(traceWeights(f.places), 28);
  return f.slots * (1 + Math.ceil((f.places - 1) / span) * parts);
}

// ---- The CPU reference (tests only) --------------------------------------------------------------------------------

/** An agent of the reference: its place in cells, its strain (bits 0 and 1) and whether it is alive (bit 2). */
export interface TracedAgent {
  x: number;
  y: number;
  bits: number;
}

/** The arena of the reference. */
export interface TraceArena {
  width: number;
  height: number;
  wrap: boolean;
  strains: readonly { stepSize: number }[];
}

const shortWay = (d: number, n: number, wrap: boolean) => (wrap ? d - n * Math.round(d / n) : d);
const stored = (v: number) => Math.floor(Math.max(v, 0) * PLACE_UNIT) / PLACE_UNIT;

/**
 * The valid places of each agent, the present one first, from its states after each step, the oldest first. The first
 * state is that after `start` steps and fills the memory (restedPlaces()).
 */
export function traceHistory(
  states: readonly (readonly TracedAgent[])[],
  arena: TraceArena,
  start = 0,
): [number, number][][] {
  const slots = states[0]?.length ?? 0;
  const K = tracePlaces(slots);
  const reach = traceReach(arena.strains);
  const out: [number, number][][] = Array.from({ length: slots }, () => []);
  states.forEach((state, step) => {
    state.forEach((a, id) => {
      const held = out[id] ?? [];
      if ((a.bits & 4) === 0) {
        out[id] = [];
        return;
      }
      const here: [number, number] = [stored(a.x), stored(a.y)];
      const last = held[0];
      if (step === 0) out[id] = Array.from({ length: restedPlaces(K, start) }, () => here);
      else if (
        last &&
        Math.hypot(
          shortWay(here[0] - last[0], arena.width, arena.wrap),
          shortWay(here[1] - last[1], arena.height, arena.wrap),
        ) < reach
      )
        out[id] = [here, ...held].slice(0, K);
      else out[id] = [here];
    });
  });
  return out;
}

/**
 * The maps of the crowd, a lane per strain: the share of the time of the exposure in which each cell held an agent,
 * blurred by `sigma` cells. Outside a closed arena lies nothing.
 */
export function crowdMap(lattice: Float64Array, width: number, height: number, wrap: boolean, sigma: number) {
  const n = Math.ceil(3 * sigma);
  const kernel = Array.from({ length: 2 * n + 1 }, (_, i) => Math.exp(-0.5 * ((i - n) / sigma) ** 2));
  const sum = kernel.reduce((a, b) => a + b, 0);
  let from = lattice;
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
  ] as const) {
    const to = new Float64Array(from.length);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        kernel.forEach((k, i) => {
          let [cx, cy] = [x + dx * (i - n), y + dy * (i - n)];
          if (wrap) [cx, cy] = [((cx % width) + width) % width, ((cy % height) + height) % height];
          if (cx < 0 || cy < 0 || cx >= width || cy >= height) return;
          for (let s = 0; s < 4; s++) {
            const at = (y * width + x) * 4 + s;
            to[at] = (to[at] ?? 0) + (k / sum) * (from[(cy * width + cx) * 4 + s] ?? 0);
          }
        });
    from = to;
  }
  return from;
}

/** erf by Abramowitz and Stegun 7.1.28, as both shaders take it: within 3e-7. */
export function erf(v: number): number {
  const x = Math.min(Math.abs(v), 4);
  const p =
    1 +
    x *
      (0.0705230784 +
        x * (0.0422820123 + x * (0.0092705272 + x * (0.0001520143 + x * (0.0002765672 + x * 0.0000430638)))));
  return Math.sign(v) * (1 - 1 / p ** 16);
}

/**
 * The light of one part of a line at a pixel: a round Gaussian spot of the width `sigma` and the peak 1, smeared evenly
 * along the way of `length` pixels. `u`: pixels along the way from its start, `v`: beside it. The whole light is the
 * same at every length: an agent that rests is a bright spot, one that moves a fine line, and two parts join without a
 * bead. Its quad ends at 3 sigma. A Gaussian still has 1.1 % of its peak there, which a dark ground shows as a hard
 * edge, so the value at the edge is taken off, along and across the way, and the light ends at 0.
 */
export function smear(u: number, v: number, length: number, sigma: number): number {
  const across = Math.exp((-0.5 * v * v) / (sigma * sigma));
  let along = Math.exp((-0.5 * u * u) / (sigma * sigma));
  let edge = EDGE;
  if (length >= 0.05) {
    const g = Math.SQRT1_2 / sigma;
    const share = (sigma * 1.2533141) / length;
    along = share * (erf(u * g) - erf((u - length) * g));
    edge = share * (erf(3 * Math.SQRT1_2 + length * g) - erf(3 * Math.SQRT1_2));
  }
  return (Math.max(across - EDGE, 0) * Math.max(along - edge, 0)) / (1 - EDGE) ** 2;
}

/** A Gaussian at 3 sigma. */
const EDGE = Math.exp(-4.5);

/** One quad of the light: a part of a line, or the dot (`dot`), in pixels, with its peak and its width. */
export interface TracePiece {
  from: [number, number];
  to: [number, number];
  peak: number;
  sigma: number;
  dot: boolean;
}

/**
 * The quads of an agent with the valid places `held`, the present one first, in pixels from the place `held[0]`. The way
 * is a cubic B-spline through the places that starts at the present one, or straight zoomed out (traceSpan()).
 */
export function tracePieces(held: readonly [number, number][], arena: TraceArena, px: number, slots: number) {
  const K = tracePlaces(slots);
  const weights = traceWeights(K);
  const parts = traceParts(px, slots, K);
  const span = traceSpan(px, K);
  const w = traceWidths(px, K);
  const first = held[0];
  const out: TracePiece[] = [];
  if (!first) return out;
  out.push({ from: [0, 0], to: [0, 0], peak: 1, sigma: w.dot, dot: true });
  // The places without the jumps at the edge of a wrapped arena, from the present place.
  const start: [number, number] = [0, 0];
  const way = [start];
  held.slice(1).forEach((q, i) => {
    const [before, sum] = [held[i] ?? q, way[i] ?? start];
    way.push([
      sum[0] + shortWay(q[0] - before[0], arena.width, arena.wrap),
      sum[1] + shortWay(q[1] - before[1], arena.height, arena.wrap),
    ]);
  });
  // Zoomed out: straight from place to place, over `span` steps each.
  for (let a = 0; span > 1 && a + 1 < way.length; a += span) {
    const end = Math.min(a + span, way.length - 1);
    const [p1, p2] = [way[a] ?? start, way[end] ?? start];
    const sigma = Math.hypot(w.line, w.grow * (a + 0.5 * span));
    const light = weights.slice(a + 1, end + 1).reduce((sum, x) => sum + x, 0);
    const peak = light * (w.line / sigma) ** 1.5;
    out.push({ from: [p1[0] * px, p1[1] * px], to: [p2[0] * px, p2[1] * px], peak, sigma, dot: false });
  }
  for (let a = 0; span === 1 && a + 1 < way.length; a++) {
    const [p1, p2] = [way[a] ?? start, way[a + 1] ?? start];
    const p0: [number, number] = way[a - 1] ?? [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
    const p3: [number, number] = way[a + 2] ?? p2;
    const at = (t: number, k: 0 | 1) =>
      px *
      (((1 - t) ** 3 * p0[k] +
        (3 * t ** 3 - 6 * t * t + 4) * p1[k] +
        (-3 * t ** 3 + 3 * t * t + 3 * t + 1) * p2[k] +
        t ** 3 * p3[k]) /
        6);
    for (let j = 0; j < parts; j++) {
      const sigma = Math.hypot(w.line, w.grow * (a + (j + 0.5) / parts));
      const [t0, t1] = [j / parts, (j + 1) / parts];
      out.push({
        from: [at(t0, 0), at(t0, 1)],
        to: [at(t1, 0), at(t1, 1)],
        peak: ((weights[a + 1] ?? 0) / parts) * (w.line / sigma) ** 1.5,
        sigma,
        dot: false,
      });
    }
  }
  return out;
}

/**
 * The light of the agents at every pixel of a canvas, a lane per strain, before the Exposure and the tone curve: what
 * the target of the light holds. `states`: the agents after each step, the oldest first, that after `start` steps.
 */
export function traceLight(
  states: readonly (readonly TracedAgent[])[],
  arena: TraceArena,
  view: { readonly center: readonly [number, number]; readonly scale: number },
  canvas: readonly [number, number],
  start = 0,
): Float64Array {
  const { width, height, wrap } = arena;
  const now = states[states.length - 1] ?? [];
  const slots = now.length;
  const K = tracePlaces(slots);
  const weights = traceWeights(K);
  const px = 1 / view.scale;
  const w = traceWidths(px, K);
  const reach = traceReach(arena.strains);
  const histories = traceHistory(states, arena, start);
  const group = crowdGroup(slots, K);
  const lattice = new Float64Array(width * height * 4);
  histories.forEach((held, id) => {
    for (let a = 0; a < held.length; a += group) {
      const end = Math.min(a + group, held.length);
      const [x, y] = held[(a + end) >> 1] ?? held[a] ?? [0, 0];
      const at = (Math.floor(y) * width + Math.floor(x)) * 4 + ((now[id]?.bits ?? 0) & 3);
      lattice[at] = weights.slice(a, end).reduce((sum, v) => sum + v, lattice[at] ?? 0);
    }
  });
  const fine = crowdMap(lattice, width, height, wrap, TRACE.fine);
  const near = crowdMap(lattice, width, height, wrap, TRACE.near);
  // The maps as a bilinear sampler reads them, at the grid position (x, y).
  const sample = (map: Float64Array, x: number, y: number, s: number) => {
    const [i, j] = [Math.floor(x - 0.5), Math.floor(y - 0.5)];
    const [f, g] = [x - 0.5 - i, y - 0.5 - j];
    const cell = (c: number, n: number) => (wrap ? ((c % n) + n) % n : Math.min(Math.max(c, 0), n - 1));
    const at = (c: number, r: number) => map[(cell(r, height) * width + cell(c, width)) * 4 + s] ?? 0;
    return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g;
  };
  const [cw, ch] = canvas;
  const out = new Float64Array(cw * ch * 4);
  const cellAt = (i: number, j: number): [number, number] => [
    (i + 0.5 - cw / 2) / px + view.center[0],
    (j + 0.5 - ch / 2) / px + view.center[1],
  ];
  const taps = Math.min(4, Math.max(1, Math.ceil(view.scale / 2)));
  for (let j = 0; j < ch; j++)
    for (let i = 0; i < cw; i++) {
      const [x, y] = cellAt(i, j);
      for (let s = 0; s < 4; s++) {
        let [N, D] = [0, 0];
        for (let b = 0; b < taps; b++)
          for (let a = 0; a < taps; a++) {
            const [dx, dy] = [((a + 0.5) / taps - 0.5) / px, ((b + 0.5) / taps - 0.5) / px];
            N += sample(fine, x + dx, y + dy, s) / taps ** 2;
            D += sample(near, x + dx, y + dy, s) / taps ** 2;
          }
        out[(j * cw + i) * 4 + s] = TRACE.haze * N ** 2 + TRACE.body * N ** 4 + TRACE.core * D ** 10;
      }
    }
  // Here a whole trace lies on one copy, that of its present place, so the copies on both sides reach as far as a trace.
  const beside = (pixels: number, cells: number) => (wrap ? Math.ceil((pixels / 2 / px + reach * K) / cells + 0.5) : 0);
  const [nx, ny] = [beside(cw, width), beside(ch, height)];
  histories.forEach((held, id) => {
    const [first] = held;
    if (!first) return;
    const s = (now[id]?.bits ?? 0) & 3;
    const home = (v: number, middle: number, n: number) => (wrap ? v + n * Math.round((middle - v) / n) : v);
    const [hx, hy] = [home(first[0], view.center[0], width), home(first[1], view.center[1], height)];
    for (const piece of tracePieces(held, arena, px, slots))
      for (let cy = -ny; cy <= ny; cy++)
        for (let cx = -nx; cx <= nx; cx++) {
          const ox = (hx + cx * width - view.center[0]) * px + cw / 2;
          const oy = (hy + cy * height - view.center[1]) * px + ch / 2;
          const [x0, y0] = [piece.from[0] + ox, piece.from[1] + oy];
          const [x1, y1] = [piece.to[0] + ox, piece.to[1] + oy];
          const length = Math.hypot(x1 - x0, y1 - y0);
          const [ux, uy] = length < 1e-6 ? [1, 0] : [(x1 - x0) / length, (y1 - y0) / length];
          const r = 3 * piece.sigma + 2;
          for (let j = Math.max(0, Math.floor(Math.min(y0, y1) - r)); j < Math.min(ch, Math.max(y0, y1) + r); j++)
            for (let i = Math.max(0, Math.floor(Math.min(x0, x1) - r)); i < Math.min(cw, Math.max(x0, x1) + r); i++) {
              const [dx, dy] = [i + 0.5 - x0, j + 0.5 - y0];
              const value = smear(dx * ux + dy * uy, dy * ux - dx * uy, length, piece.sigma);
              if (value === 0) continue;
              const [x, y] = cellAt(i, j);
              const D = sample(near, x, y, s);
              const gain = piece.dot
                ? TRACE.dotLight * (1 - 0.5 * D)
                : TRACE.lineLight + (TRACE.crowdLight * w.fit * D * D) / (1 + (D / TRACE.full) ** 6);
              const at = (j * cw + i) * 4 + s;
              out[at] = (out[at] ?? 0) + w.far * gain * piece.peak * value;
            }
        }
  });
  return out;
}
