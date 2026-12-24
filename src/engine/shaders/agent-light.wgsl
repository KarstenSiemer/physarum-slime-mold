// The style Agents only with one agent per cell: each agent as a long exposure of its last places. Display only.
// Prepended with common.wgsl for the Agent, its bits and its id. The rule and its numbers are in
// src/engine/exposure-trace.ts, and gl/glsl/agent-light.vert and .frag compute the same.
//   remember    after a step: the place of each agent into the memory, by its id
//   crowd       points: the weights of the places of each cell
//   blur        that map, blurred to N (1 cell) and D (2 cells)
//   ground      the light of the crowd, over the whole canvas
//   pieces      the lines and the dots, one quad each, added to it
// The render pass reads the result in place of the bloom, which this style does not use (render.wgsl lightAt).

// ---- The memory of places ------------------------------------------------------------------------------------------

struct Memory {
  slots: u32,
  layers: u32,
  layer: u32,   // the layer that this step writes
  places: u32,  // K, or with flag 1 the places that an agent counts as resting here for
  grid: vec2f,  // cells
  reach: f32,   // an agent that moved this far or farther in one step died and was born again
  flags: u32,   // 1: fill every layer with the present place, 2: the grid is periodic
}

// A place: x in 1/1024 cell << 8 | how many places in a row are valid, this one with them (0: dead);
//          y in 1/1024 cell << 8 | strain.
// Layer k holds the places of the steps whose number is k modulo the layers.
@group(0) @binding(1) var<storage, read> agentsNow: array<Agent>;
@group(0) @binding(2) var<storage, read_write> placesOut: array<vec2u>;
@group(0) @binding(3) var<uniform> M: Memory;

const PLACE_UNIT = 1024.0; // exposure-trace.ts

fn placePos(v: vec2u) -> vec2f { return vec2f(v >> vec2u(8u)) / PLACE_UNIT; }

// The short way of d on the periodic grid.
fn shortWay(d: vec2f, grid: vec2f, periodic: bool) -> vec2f {
  if (!periodic) { return d; }
  return d - grid * round(d / grid);
}

@compute @workgroup_size(256)
fn remember(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let i = gid.x + gid.y * groups.x * 256u;
  if (i >= M.slots) { return; }
  let a = agentsNow[i];
  let id = agentId(a); // the sort moves agents between slots, the id stays
  let here = vec2u(max(a.pos, vec2f(0.0)) * PLACE_UNIT) << vec2u(8u);
  let strain = a.bits & 3u;
  let alive = (a.bits & ALIVE) != 0u;
  if ((M.flags & 1u) != 0u) {
    let v = vec2u(here.x | select(0u, M.places, alive), here.y | strain);
    for (var k = 0u; k < M.layers; k++) { placesOut[k * M.slots + id] = v; }
    return;
  }
  var count = 0u;
  if (alive) {
    count = 1u;
    let last = placesOut[((M.layer + M.layers - 1u) % M.layers) * M.slots + id];
    let held = last.x & 0xffu;
    let way = shortWay(placePos(here) - placePos(last), M.grid, (M.flags & 2u) != 0u);
    if (held > 0u && length(way) < M.reach) { count = min(held + 1u, M.places); }
  }
  placesOut[M.layer * M.slots + id] = vec2u(here.x | count, here.y | strain);
}

// ---- The light -----------------------------------------------------------------------------------------------------

struct Light {
  canvas: vec2f,  // pixels of the target: the canvas, and more beside it (tracePad())
  center: vec2f,  // grid position shown at the canvas centre, cells
  grid: vec2f,    // cells
  px: f32,        // pixels per cell
  periodic: u32,  // 1: the grid is periodic
  slots: u32,
  places: u32,    // K
  layers: u32,
  head: u32,      // the layer of the present places
  parts: u32,     // straight parts of a line per step
  span: u32,      // steps that one part covers zoomed out, else 1
  group: u32,     // places in a row that share one point of the crowd
  unused: u32,
  width: vec4f,   // a line, its growth per place, the dot (pixels); the light of an agent zoomed out
  gain: vec4f,    // the dot, a line, its lift by the crowd, the crowd at which that ends
  tone: vec4f,    // the crowd: haze (N²), body (N⁴), core (D¹⁰); reach of a quad, cells
  weights: array<vec4f, 4>, // of each place, the present one first
}

@group(0) @binding(4) var<uniform> L: Light;
@group(0) @binding(5) var<storage, read> places: array<vec2u>;
@group(0) @binding(6) var fineMap: texture_2d<f32>; // N, a lane per strain
@group(0) @binding(7) var nearMap: texture_2d<f32>; // D
@group(0) @binding(8) var mapSampler: sampler;      // bilinear; repeats on the periodic grid
@group(0) @binding(9) var source: texture_2d<f32>;  // the map that `blur` reads

const NOWHERE = vec4f(2.0, 2.0, 0.0, 1.0); // outside the clip volume: dropped

fn placeOf(id: u32, age: u32) -> vec2u {
  return places[((L.head + L.layers - age) % L.layers) * L.slots + id];
}
fn weightOf(age: u32) -> f32 { return L.weights[age >> 2u][age & 3u]; }
fn laneOf(strain: u32) -> vec4f { return select(vec4f(0.0), vec4f(1.0), vec4u(0u, 1u, 2u, 3u) == vec4u(strain)); }

// Pixels from the top left to clip coordinates.
fn clipOf(p: vec2f, size: vec2f) -> vec4f {
  return vec4f(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, 0.0, 1.0);
}

struct Point {
  @builtin(position) at: vec4f,
  @location(0) @interpolate(flat) value: vec4f,
}

// One point per agent and place, or per group of places in a row, into a target of one texel per cell.
@vertex
fn crowdVs(@builtin(vertex_index) i: u32) -> Point {
  let id = i % L.slots;
  let age = i / L.slots * L.group;
  let now = placeOf(id, 0u);
  var out: Point;
  out.at = NOWHERE;
  let count = now.x & 0xffu;
  if (age >= count) { return out; }
  let end = min(age + L.group, count);
  let c = min(floor(placePos(placeOf(id, (age + end) / 2u))), L.grid - 1.0);
  out.at = clipOf(c + 0.5, L.grid);
  var weight = 0.0;
  for (var a = age; a < end; a++) { weight += weightOf(a); }
  out.value = laneOf(now.y & 3u) * weight;
  return out;
}

@fragment
fn crowdFs(p: Point) -> @location(0) vec4f { return p.value; }

@vertex
fn screenVs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

override AXIS: u32 = 0u;   // 0 along x, 1 along y
override SIGMA: f32 = 1.0; // cells

// One axis of a Gaussian blur. Outside a closed arena lies nothing, and the weights stay those of the whole kernel.
@fragment
fn blurFs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let c = vec2i(floor(frag.xy));
  let size = vec2i(textureDimensions(source));
  let n = i32(ceil(3.0 * SIGMA));
  var sum = vec4f(0.0);
  var weight = 0.0;
  for (var k = -n; k <= n; k++) {
    let x = f32(k) / SIGMA;
    let w = exp(-0.5 * x * x);
    weight += w;
    var q = c + select(vec2i(k, 0), vec2i(0, k), AXIS == 1u);
    // A grid is wider than the kernel, so one period is enough.
    if (L.periodic != 0u) { q += select(vec2i(0), size, q < vec2i(0)) - select(vec2i(0), size, q >= size); }
    if (any(q < vec2i(0)) || any(q >= size)) { continue; }
    sum += w * textureLoad(source, q, 0);
  }
  return sum / weight;
}

// The grid position, as a share of the grid, at a pixel of the canvas.
fn mapAt(pixel: vec2f) -> vec2f { return ((pixel - 0.5 * L.canvas) / L.px + L.center) / L.grid; }

// The light of the crowd. Zoomed out a pixel takes the mean of up to 4 × 4 samples, so no cell is skipped.
@fragment
fn groundFs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  // A periodic arena lies in the target once, around the centre of the view (lightAt() in render.wgsl).
  if (L.periodic != 0u) {
    let side = max(floor(L.grid * L.px + 0.5), vec2f(1.0));
    if (any(floor((frag.xy - 0.5 * L.canvas) / side + 0.5) != vec2f(0.0))) { return vec4f(0.0); }
  }
  let taps = clamp(i32(ceil(0.5 / L.px)), 1, 4);
  var n = vec4f(0.0);
  var d = vec4f(0.0);
  for (var b = 0; b < taps; b++) {
    for (var a = 0; a < taps; a++) {
      let at = mapAt(frag.xy + (vec2f(f32(a), f32(b)) + 0.5) / f32(taps) - 0.5);
      n += textureSampleLevel(fineMap, mapSampler, at, 0.0);
      d += textureSampleLevel(nearMap, mapSampler, at, 0.0);
    }
  }
  n /= f32(taps * taps);
  d /= f32(taps * taps);
  let n2 = n * n;
  let d2 = d * d;
  let d4 = d2 * d2;
  return L.tone.x * n2 + L.tone.y * n2 * n2 + L.tone.z * d4 * d4 * d2;
}

struct Piece {
  @builtin(position) at: vec4f,
  @location(0) @interpolate(flat) line: vec4f,      // the start of the way in pixels, and its direction
  @location(1) @interpolate(flat) shape: vec4f,     // length, sigma, peak, 1 for the dot
  @location(2) @interpolate(flat) strain: u32,
  @location(3) @interpolate(flat) edge: f32,        // the light at 3 sigma, taken off
}

// A point of the cubic B-spline between p1 and p2.
fn spline3(p0: vec2f, p1: vec2f, p2: vec2f, p3: vec2f, t: f32) -> vec2f {
  let s = 1.0 - t;
  let t2 = t * t;
  let t3 = t2 * t;
  return (s * s * s * p0 + (3.0 * t3 - 6.0 * t2 + 4.0) * p1 + (-3.0 * t3 + 3.0 * t2 + 3.0 * t + 1.0) * p2 + t3 * p3) /
         6.0;
}

const EDGE = 0.011108997; // a Gaussian at 3 sigma

// The quads, instanced, 4 corners each as a strip: first the dots of all agents, then part after part of the lines, the
// youngest first.
@vertex
fn pieceVs(@builtin(vertex_index) corner: u32, @builtin(instance_index) instance: u32) -> Piece {
  var out: Piece;
  out.at = NOWHERE;
  let piece = instance / L.slots;
  let id = instance % L.slots;
  let now = placeOf(id, 0u);
  let count = now.x & 0xffu;
  let periodic = L.periodic != 0u;
  if (count == 0u) { return out; }
  var age = 0u;
  if (piece > 0u) {
    age = (piece - 1u) / L.parts * L.span;
    if (age + 1u >= count) { return out; }
  }
  let p1 = placePos(placeOf(id, age)); // cells
  // On a periodic grid the place nearest to the centre of the view. A quad beside the target ends here.
  let origin = shortWay(p1 - L.center, L.grid, periodic);
  if (any(abs(origin) > 0.5 * L.canvas / L.px + L.tone.w)) { return out; }
  var from_ = vec2f(0.0);  // pixels from p1
  var to_ = vec2f(0.0);
  var sigma = L.width.z;
  var peak = 1.0;
  if (piece > 0u && L.span > 1u) {
    let end = min(age + L.span, count - 1u);
    to_ = shortWay(placePos(placeOf(id, end)) - p1, L.grid, periodic) * L.px;
    sigma = length(vec2f(L.width.x, L.width.y * (f32(age) + 0.5 * f32(L.span))));
    peak = 0.0;
    for (var a = age + 1u; a <= end; a++) { peak += weightOf(a); }
    peak *= pow(L.width.x / sigma, 1.5);
  } else if (piece > 0u) {
    let part = f32((piece - 1u) % L.parts);
    // The places around the part, as ways from p1: no jump at the edge of a periodic grid.
    let p2 = shortWay(placePos(placeOf(id, age + 1u)) - p1, L.grid, periodic);
    var p0 = -p2;
    if (age > 0u) { p0 = shortWay(placePos(placeOf(id, age - 1u)) - p1, L.grid, periodic); }
    var p3 = p2;
    if (age + 2u < count) {
      let next = placePos(placeOf(id, age + 2u)) - p1;
      p3 = p2 + shortWay(next - p2, L.grid, periodic);
    }
    let parts = f32(L.parts);
    from_ = spline3(p0, vec2f(0.0), p2, p3, part / parts) * L.px;
    to_ = spline3(p0, vec2f(0.0), p2, p3, (part + 1.0) / parts) * L.px;
    sigma = length(vec2f(L.width.x, L.width.y * (f32(age) + (part + 0.5) / parts)));
    peak = weightOf(age + 1u) / parts * pow(L.width.x / sigma, 1.5);
  }
  let way = to_ - from_;
  let len = length(way);
  var along = vec2f(1.0, 0.0);
  if (len > 1e-6) { along = way / len; }
  let r = 3.0 * sigma + 0.1; // a GPU moves corners up to 1/16 pixel, and no pixel with light may fall off
  let u = select(-r, len + r, (corner & 1u) != 0u);
  let v = select(-r, r, (corner & 2u) != 0u);
  let start = origin * L.px + 0.5 * L.canvas + from_;
  let pixel = start + along * u + vec2f(-along.y, along.x) * v;
  out.at = clipOf(pixel, L.canvas);
  out.line = vec4f(start, along);
  out.shape = vec4f(len, sigma, peak * L.width.w, select(0.0, 1.0, piece == 0u));
  out.strain = now.y & 3u;
  out.edge = EDGE;
  if (len >= 0.05) { out.edge = sigma * 1.2533141 / len * (erf(2.1213203 + len * 0.70710678 / sigma) - erf(2.1213203)); }
  return out;
}

// erf by Abramowitz and Stegun 7.1.28, within 3e-7.
fn erf(v: f32) -> f32 {
  let x = min(abs(v), 4.0);
  let p = 1.0 + x * (0.0705230784 + x * (0.0422820123 + x * (0.0092705272 + x * (0.0001520143 +
          x * (0.0002765672 + x * 0.0000430638)))));
  let p2 = p * p;
  let p4 = p2 * p2;
  let p8 = p4 * p4;
  return sign(v) * (1.0 - 1.0 / (p8 * p8));
}

// A round Gaussian spot, smeared evenly along the way of its agent (smear() in exposure-trace.ts): its whole light is
// the same at every length, and it ends at 0 at the edge of the quad. The crowd at the pixel lifts a line and dims a dot.
@fragment
fn pieceFs(p: Piece) -> @location(0) vec4f {
  let len = p.shape.x;
  let sigma = p.shape.y;
  // Pixels along the way and beside it. From the pixel itself: a GPU moves the corners of a quad to a grid of its own,
  // up to 1/16 pixel, and a value between the corners would move with them.
  let d0 = p.at.xy - p.line.xy;
  let way = vec2f(dot(d0, p.line.zw), dot(d0, vec2f(-p.line.w, p.line.z)));
  let across = exp(-0.5 * way.y * way.y / (sigma * sigma));
  var along = 0.0;
  if (len < 0.05) {
    along = exp(-0.5 * way.x * way.x / (sigma * sigma));
  } else {
    let g = 0.70710678 / sigma;
    along = sigma * 1.2533141 / len * (erf(way.x * g) - erf((way.x - len) * g));
  }
  let light = max(across - EDGE, 0.0) * max(along - p.edge, 0.0) / ((1.0 - EDGE) * (1.0 - EDGE));
  let d = textureSampleLevel(nearMap, mapSampler, mapAt(p.at.xy), 0.0)[p.strain];
  let e = d / L.gain.w;
  let e2 = e * e;
  let line = L.gain.y + L.gain.z * d * d / (1.0 + e2 * e2 * e2);
  let gain = select(line, L.gain.x * (1.0 - 0.5 * d), p.shape.w > 0.5);
  return laneOf(p.strain) * (gain * p.shape.z * light);
}
