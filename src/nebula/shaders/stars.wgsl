// The knots shine as stars: a small core and a soft glow. Each lights up when the growing web reaches it.

@group(0) @binding(1) var<storage, read> stars: array<f32>;

struct Out {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f, // from the middle of the star, in pixels
  @location(1) @interpolate(flat) size: f32,
  @location(2) @interpolate(flat) color: vec3f,
  @location(3) @interpolate(flat) reach: f32,
}

@vertex
fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> Out {
  let o = k * 8u;
  let mass = stars[o + 3u];
  let age = F.time - stars[o + 4u];
  let hue = stars[o + 5u];
  let p = sway(vec3f(stars[o], stars[o + 1u], stars[o + 2u]), F.time) - 0.5 * F.n;
  let V = F.now;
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
  out.reach = min(26.0 * wide + 6.0, 0.4 * V.height);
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
  let g = 1.4 * min(in.size, 2.0) / (1.0 + d2 / (0.8 * s2)) / (1.0 + d2 / (6.0 * s2)) + 0.02 * min(in.size, 2.0) / (1.0 + d2 / (30.0 * s2));
  return vec4f(in.color * (g * fade * fade * fade), 0.0);
}
