// The knots shine as stars: a small core and a soft glow. Each lights up when the growing web reaches it.

@group(0) @binding(1) var<storage, read> stars: array<f32>;
@group(0) @binding(2) var gas: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;

struct Out {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f, // from the middle of the star, in pixels
  @location(1) @interpolate(flat) size: f32,
  @location(2) @interpolate(flat) color: vec3f,
  @location(3) @interpolate(flat) reach: f32,
  @location(4) @interpolate(flat) spikes: f32,
}

/** A star far behind the box: only the turn of the camera moves it. The gas in front of it dims it. */
fn far_star(direction: vec3f, light: f32, hue: f32, i: u32) -> Out {
  let V = F.now;
  var out: Out;
  out.pos = vec4f(2.0, 2.0, 0.0, 1.0);
  let z = dot(direction, V.forward);
  if (z < 0.1) { return out; }
  let at = vec2f(dot(direction, V.right), dot(direction, V.up)) * (V.focal / z) * 2.0 / vec2f(V.width, V.height);
  if (any(abs(at) > vec2f(1.02))) { return out; }
  let clear = textureSampleLevel(gas, smp, at * vec2f(0.5, -0.5) + 0.5, 0.0).a;
  out.size = 0.75 * max(1.0, V.height / 1200.0);
  out.reach = 8.0 * out.size + 2.0;
  out.q = (vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0) * out.reach;
  out.pos = vec4f(at + out.q * 2.0 / vec2f(V.width, V.height), 0.0, 1.0);
  out.color = mix(vec3f(1.0, 0.82, 0.64), vec3f(0.74, 0.86, 1.0), smoothstep(0.2, 0.8, hue)) * (light * clear * clear);
  return out;
}

@vertex
fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> Out {
  let o = k * 8u;
  let mass = stars[o + 3u];
  let age = F.time - stars[o + 4u];
  let hue = stars[o + 5u];
  let V = F.now;
  let place = vec3f(stars[o], stars[o + 1u], stars[o + 2u]);
  if (stars[o + 6u] > 0.0) { return far_star(place, mass, hue, i); }
  let p = sway(place, F.time) - 0.5 * F.n;
  let e = p - V.eye;
  let z = dot(e, V.forward);
  var out: Out;
  out.pos = vec4f(2.0, 2.0, 0.0, 1.0);
  if (age <= 0.0 || z < 0.04 * F.n) { return out; }
  // The birth: a short flash that settles.
  let glow = smoothstep(0.0, 0.7, age) * (1.0 + 1.8 * exp(-1.6 * age) * smoothstep(0.0, 0.5, age));
  let near = smoothstep(0.04, 0.2, z / F.n);
  let haze = mix(1.0, 0.35, smoothstep(-0.35, 0.45, (z - V.focus) / F.n));
  let blur = F.aperture * abs(z - V.focus) / z;
  let size = max(0.55, sqrt(mass) * 0.0006 * F.n * V.focal / z);
  let wide = sqrt(size * size + blur * blur);
  out.spikes = 0.55 * smoothstep(1.6, 4.0, mass) * size / wide;
  out.reach = min((26.0 + 34.0 * out.spikes) * wide + 6.0, 0.4 * V.height);
  let corner = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0;
  let at = vec2f(dot(e, V.right), dot(e, V.up)) * (V.focal / z);
  out.q = corner * out.reach;
  out.pos = vec4f((at + out.q) * 2.0 / vec2f(V.width, V.height), 0.0, 1.0);
  out.size = wide;
  let tint = mix(vec3f(1.0, 0.72, 0.46), vec3f(0.72, 0.86, 1.0), smoothstep(0.35, 0.9, hue));
  out.color = tint * (glow * near * haze * min(1.0, size / wide));
  return out;
}

@fragment
fn fs(in: Out) -> @location(0) vec4f {
  let d2 = dot(in.q, in.q);
  let s2 = in.size * in.size;
  let fade = max(0.0, 1.0 - sqrt(d2) / in.reach);
  // The mirror of a telescope gives a bright star thin rays: six long ones, and two short ones across.
  let q = abs(in.q);
  let off = vec3f(q.x, abs(0.8660254 * in.q.x - 0.5 * in.q.y), abs(0.8660254 * in.q.x + 0.5 * in.q.y));
  let line = exp(-off * off / (0.35 * s2 + 0.25));
  let rays = in.spikes * (line.x + line.y + line.z + 0.35 * exp(-q.y * q.y / (0.35 * s2 + 0.25)) * exp(-q.x / (0.12 * in.reach))) * exp(-sqrt(d2) / (0.22 * in.reach));
  let g = rays + 1.4 * min(in.size, 2.0) / (1.0 + d2 / (0.8 * s2)) / (1.0 + d2 / (6.0 * s2)) + 0.02 * min(in.size, 2.0) / (1.0 + d2 / (30.0 * s2));
  return vec4f(in.color * (g * fade * fade * fade), 0.0);
}
