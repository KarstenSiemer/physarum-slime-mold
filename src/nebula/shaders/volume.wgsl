// The volumes: r = scent (spreads and fades), g = density of the agents over the last steps
// (1 = the mean of the box), b = the same, spread over 2 to 3 cells. Where g is above b lies the middle of a thread.
// A coarse volume holds the density of a wide region; it sets the colour of the threads and is the body of the clouds.

@group(0) @binding(1) var<storage, read> sources: array<f32>;
@group(0) @binding(2) var<storage, read_write> marks: array<atomic<u32>>;

// One word per cell holds both: agents in the low 18 bits, the points in 1/64 in the high 14 bits.
const SHARE = 64.0;
const SHIFT = 18u;

/** Adds the points of the web, shared out to the 8 cells around each. */
@compute @workgroup_size(64)
fn feed(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x * 8u;
  if (k + 7u >= arrayLength(&sources)) { return; }
  let ramp = smoothstep(0.0, 1.2, F.time - sources[k + 4u]);
  if (ramp <= 0.0) { return; }
  let p = sway(vec3f(sources[k], sources[k + 1u], sources[k + 2u]), F.time) - 0.5;
  let base = floor(p);
  let f = p - base;
  let n = i32(F.n);
  for (var i = 0; i < 8; i++) {
    let o = vec3i(i & 1, (i >> 1u) & 1, i >> 2u);
    let c = (vec3i(base) + o + n) % n;
    let w = mix(1.0 - f, f, vec3f(o));
    let v = u32(SHARE * sources[k + 3u] * ramp * w.x * w.y * w.z + 0.5);
    if (v > 0u) { atomicAdd(&marks[(c.z * n + c.y) * n + c.x], v << SHIFT); }
  }
}

@group(0) @binding(3) var<storage, read_write> taken: array<u32>;
@group(0) @binding(4) var old: texture_3d<f32>;
@group(0) @binding(5) var next: texture_storage_3d<rgba16float, write>;

// Only dense threads add scent of their own. Scent of lone agents would fill the voids with noise, and the web stayed wide.
// Half floats hold 6e-8 to 65504. This scale keeps a point below the top and 20 cells of scent above the bottom.
const SCENT = 800.0;

/** One slab of the volume; it also empties its marks, which hold SLABS steps. */
@compute @workgroup_size(8, 8, 4)
fn relax(@builtin(global_invocation_id) id: vec3u) {
  let n = i32(F.n);
  let c = vec3i(id) + vec3i(0, 0, i32(F.slab) * n / i32(SLABS));
  let l = (c + n - 1) % n;
  let r = (c + 1) % n;
  let here = textureLoad(old, c, 0).rgb;
  let ring =
    textureLoad(old, vec3i(l.x, c.y, c.z), 0).rgb + textureLoad(old, vec3i(r.x, c.y, c.z), 0).rgb +
    textureLoad(old, vec3i(c.x, l.y, c.z), 0).rgb + textureLoad(old, vec3i(c.x, r.y, c.z), 0).rgb +
    textureLoad(old, vec3i(c.x, c.y, l.z), 0).rgb + textureLoad(old, vec3i(c.x, c.y, r.z), 0).rgb;
  let i = (c.z * n + c.y) * n + c.x;
  let word = taken[i];
  taken[i] = 0u;
  let count = f32(word & ((1u << SHIFT) - 1u)) * (F.n * F.n * F.n / F.agents / f32(SLABS));
  let given = f32(word >> SHIFT) / (SHARE * f32(SLABS));
  // It levels off, so that no single rope takes every agent.
  let own = F.deposit * 60.0 * (1.0 - exp(-max(here.g - 8.0, 0.0) / 60.0));
  let scent = 0.9 / 7.0 * (here.r + ring.r) + SCENT * (given + own);
  let density = 0.90 * mix(here.g, ring.g / 6.0, 0.10) + 0.10 * count;
  let spread = 0.90 * mix(here.b, ring.b / 6.0, 0.95) + 0.10 * count;
  textureStore(next, c, vec4f(min(scent, 6e4), min(density, 6e4), min(spread, 6e4), 0.0));
}

@group(0) @binding(6) var smp: sampler;
@group(0) @binding(7) var fine: texture_3d<f32>;

/** The brightest stars light the gas around them. They come first in the list (web.ts). */
const LAMPS = 64u;
fn starlight(p: vec3f) -> f32 {
  var sum = 0.0;
  for (var k = 0u; k < LAMPS; k++) {
    let o = k * 8u;
    let age = F.time - sources[o + 4u];
    if (sources[o + 6u] > 0.0 || age <= 0.0) { continue; }
    let r = length(sway(vec3f(sources[o], sources[o + 1u], sources[o + 2u]), F.time) - p) * 224.0 / F.n;
    sum += sources[o + 3u] * smoothstep(0.0, 2.5, age) * exp(-r / 11.0) / (1.0 + r * r / 60.0);
  }
  return sum;
}

/**
 * The coarse volume, the density of wide regions: r over about 12 fine cells (the colour of the threads), g over about
 * 20 (the light inside the clouds), b over about 6 (the body of the clouds). a is the light of the stars.
 */
@compute @workgroup_size(4, 4, 4)
fn region(@builtin(global_invocation_id) id: vec3u) {
  let size = vec3i(textureDimensions(old));
  let c = vec3i(id);
  let l = (c + size - 1) % size;
  let r = (c + 1) % size;
  let ring =
    textureLoad(old, c, 0).rgb +
    textureLoad(old, vec3i(l.x, c.y, c.z), 0).rgb + textureLoad(old, vec3i(r.x, c.y, c.z), 0).rgb +
    textureLoad(old, vec3i(c.x, l.y, c.z), 0).rgb + textureLoad(old, vec3i(c.x, r.y, c.z), 0).rgb +
    textureLoad(old, vec3i(c.x, c.y, l.z), 0).rgb + textureLoad(old, vec3i(c.x, c.y, r.z), 0).rgb;
  var fresh = 0.0;
  for (var i = 0; i < 8; i++) {
    let o = vec3f(vec3i(i & 1, (i >> 1u) & 1, i >> 2u)) * 0.5 + 0.25;
    fresh += min(textureSampleLevel(fine, smp, (vec3f(c) + o) / vec3f(size), 0.0).g, 40.0);
  }
  textureStore(next, c, vec4f(mix(ring / 7.0, vec3f(fresh / 8.0), vec3f(0.035, 0.012, 0.13)), starlight((vec3f(c) + 0.5) * F.n / vec3f(size).x)));
}
