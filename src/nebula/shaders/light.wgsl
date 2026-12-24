// The light of the agents: each lays a short streak of a few points of light along its last flight into the picture.
// Every point gets a new random shift per picture (lens blur and size of a pixel), so threads are smooth, without steps.

struct Agent {
  p: vec3f,
  heading: u32,
}

@group(0) @binding(1) var<storage, read> agents: array<Agent>;
@group(0) @binding(2) var<storage, read_write> light: array<atomic<u32>>; // red, green, blue per pixel
@group(0) @binding(3) var<storage, read_write> depths: array<atomic<u32>>; // light × depth, light per 4 × 4 pixels
@group(0) @binding(4) var volume: texture_3d<f32>;
@group(0) @binding(5) var region: texture_3d<f32>;
@group(0) @binding(6) var smp: sampler;

const UNIT = 4096.0;

// Cold threads, warm clusters, a violet distance. Free choice, no spectrum of a gas.
const TEAL = vec3f(0.05, 0.60, 0.62);
const BLUE = vec3f(0.06, 0.30, 0.95);
const VIOLET = vec3f(0.30, 0.12, 0.80);
const ORCHID = vec3f(0.44, 0.18, 0.72);
const ROSE = vec3f(0.95, 0.12, 0.30);
const AMBER = vec3f(1.00, 0.46, 0.12);
const HOT = vec3f(1.00, 0.86, 0.70);

/** Adds light to a pixel, rounded by chance: no light is lost, however faint. */
fn shine(c: vec2i, value: vec3f, r: vec3f) {
  let w = i32(F.now.width);
  if (c.x < 0 || c.y < 0 || c.x >= w || c.y >= i32(F.now.height)) { return; }
  let o = u32(c.y * w + c.x) * 3u;
  let v = vec3u(value + r);
  if (v.x > 0u) { atomicAdd(&light[o], v.x); }
  if (v.y > 0u) { atomicAdd(&light[o + 1u], v.y); }
  if (v.z > 0u) { atomicAdd(&light[o + 2u], v.z); }
}

/** Depth and amount of light, for the way back into the last picture. */
fn mark(c: vec2i, depth: f32, amount: f32, r: f32) {
  let w = i32(F.now.width);
  if (c.x < 0 || c.y < 0 || c.x >= w || c.y >= i32(F.now.height)) { return; }
  let m = u32(clamp(amount * 4000.0, 0.0, 1000.0) + r);
  if (m == 0u) { return; }
  let t = (u32(c.y / 4) * ((u32(w) + 3u) / 4u) + u32(c.x / 4)) * 2u;
  atomicAdd(&depths[t], u32(f32(m) * depth));
  atomicAdd(&depths[t + 1u], m);
}

/** The place in the picture of a point seen from the eye. */
fn project(e: vec3f) -> vec2f {
  let V = F.now;
  return vec2f(dot(e, V.right), -dot(e, V.up)) * (V.focal / dot(e, V.forward)) + 0.5 * vec2f(V.width, V.height);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&agents)) { return; }
  let agent = agents[i];
  let V = F.now;
  let q = agent.p - 0.5 * F.n;
  let edge = inside(q);
  if (edge <= 0.0) { return; }
  let e = q - V.eye;
  let z = dot(e, V.forward);
  let near = smoothstep(0.04, 0.20, z / F.n);
  if (near <= 0.0) { return; }
  let px = project(e);
  if (any(px < vec2f(-40.0)) || any(px > vec2f(V.width, V.height) + 40.0)) { return; }

  // Read at a random place within half a cell: the cells of the volume then leave no beads on a thin thread.
  let shift = unit3(pcg3(vec3u(i, F.frame, 22u))) - 0.5;
  let place = textureSampleLevel(volume, smp, (agent.p + shift) / F.n, 0.0).gb;
  let around = textureSampleLevel(region, smp, agent.p / F.n, 0.0).r;

  // Lone agents are faint dust. Agents in a thread shine more, the denser the more, up to a limit.
  // The middle of a thread shines, its fringe is a soft hem: threads stay fine at every zoom.
  let density = place.x;
  let crest = smoothstep(0.95, 3.0, place.x / (place.y + 0.4));
  let thread = smoothstep(1.0, 9.0, density) * mix(0.05, 1.0, crest);
  let core = smoothstep(30.0, 150.0, density) * crest;
  // The light of a dense thread levels off, so that a rope or a short thread full of agents does not outshine all.
  let weight = thread * (0.5 + 1.4 * core) / (1.0 + density / 45.0);
  if (weight < 0.002) { return; } // lone agents: see dust.wgsl

  let warm = smoothstep(F.warm, 2.0 * F.warm, around);
  let far = smoothstep(-0.35, 0.45, (z - V.focus) / F.n);
  let cold = mix(mix(TEAL, BLUE, 0.25 + 0.6 * far), VIOLET, 0.55 * far * far);
  let fire = mix(ROSE, AMBER, smoothstep(15.0, 160.0, density));
  // The way from cold to warm goes over orchid: straight from teal to rose would be grey.
  let heat = warm * (1.0 - 0.35 * far);
  var hue = mix(mix(cold, ORCHID, smoothstep(0.0, 0.5, heat)), fire, smoothstep(0.4, 1.0, heat));
  hue = mix(hue, HOT, 0.45 * core);

  // Light falls with the square of the distance; the haze of space takes a part of the far light.
  let flux = min(7.0, (F.n * 0.78 / z) * (F.n * 0.78 / z)) * mix(1.5, 0.2, far);
  let r0 = unit3(pcg3(vec3u(i, F.frame, 21u)));
  let amount = F.exposure * weight * flux * edge * near / f32(F.samples);
  let value = hue * (amount * UNIT);
  let h = unpack_direction(agent.heading);
  // The picture is a mean over the last steps. While paused the agents stand still, and each streak moves back by
  // chance instead: else single streaks would show as hair.
  let back = -F.slide * log(1.0 - unit3(pcg3(vec3u(i, F.frame, 23u))).x);

  let blur = 0.42 + F.aperture * abs(z - V.focus) / z;
  for (var k = 0u; k < F.samples; k++) {
    let r = unit3(pcg3(vec3u(i, F.frame, 32u + k)));
    let s = e - h * (back + F.streak * (f32(k) + r.z) / f32(F.samples));
    let d = dot(s, V.forward);
    if (d < 1.0) { continue; }
    let lens = blur * sqrt(-2.0 * log(1.0 - r.x));
    let c = vec2i(floor(project(s) + lens * vec2f(cos(TAU * r.y), sin(TAU * r.y))));
    shine(c, value, fract(r.zxy * 97.0 + r0));
    if (k == 0u) { mark(c, d, amount, r0.x); }
  }
}
