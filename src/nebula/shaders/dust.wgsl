// One agent in 20 also shows as a point of its own: dust while it is alone, now and then a spark inside a thread.
// The points lie on top of the kept picture, so they leave no trail.

struct Agent {
  p: vec3f,
  heading: u32,
}

@group(0) @binding(1) var<storage, read> agents: array<Agent>;
@group(0) @binding(2) var volume: texture_3d<f32>;
@group(0) @binding(3) var smp: sampler;

struct Out {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f, // from the middle, in units of the size
  @location(1) @interpolate(flat) color: vec3f,
}

@vertex
fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> Out {
  var out: Out;
  out.pos = vec4f(2.0, 2.0, 0.0, 1.0);
  let agent = agents[k];
  let q = agent.p - 0.5 * F.n;
  let V = F.now;
  let e = q - V.eye;
  let z = dot(e, V.forward);
  if (z < 0.03 * F.n) { return out; }
  let luck = unit3(pcg3(vec3u(k, 5u, 6u)));
  let density = textureSampleLevel(volume, smp, agent.p / F.n, 0.0).g;
  let thread = smoothstep(1.0, 9.0, density);
  // Most points are faint, a few are bright. Only few shine inside a thread.
  let dust = F.dust * (0.10 + 1.6 * pow(luck.x, 14.0)) * (1.0 - thread);
  let spark = select(0.0, 0.5, luck.y < 0.05) * smoothstep(3.0, 20.0, density);
  let near = smoothstep(0.03, 0.2, z / F.n);
  let flux = min(3.0, (F.n * 0.6 / z) * (F.n * 0.6 / z));
  let blur = 0.6 * F.aperture * abs(z - V.focus) / z;
  // In a small picture a point must not fall between the pixels.
  let size = max(0.6, sqrt(0.75 * 0.75 + blur * blur) * V.height / 1200.0);
  let age = f32(age_of(k));
  let alive = smoothstep(0.0, 50.0, age) * (1.0 - smoothstep(f32(LIFE) - 50.0, f32(LIFE), age));
  // At the start all points are there already.
  let life = mix(1.0, alive, step(0.9, F.time));
  let light = life * (dust + spark) * near * flux * inside(q) * 0.75 * 0.75 / (size * size);
  if (light < 0.003) { return out; }
  let corner = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0;
  let at = vec2f(dot(e, V.right), dot(e, V.up)) * (V.focal / z);
  out.q = corner * 2.6;
  out.pos = vec4f((at + out.q * size) * 2.0 / vec2f(V.width, V.height), 0.0, 1.0);
  out.color = mix(vec3f(0.42, 0.62, 1.0), vec3f(1.0, 0.80, 0.62), smoothstep(0.55, 0.95, luck.z)) * light;
  return out;
}

@fragment
fn fs(in: Out) -> @location(0) vec4f {
  let d2 = dot(in.q, in.q);
  return vec4f(in.color * max(0.0, exp(-0.5 * d2) - 0.034), 0.0);
}
