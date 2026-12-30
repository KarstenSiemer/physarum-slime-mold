// What lies behind the net, free choice for the look: faint stars, and soft clouds without lines.

@group(0) @binding(0) var<uniform> V: View;
@group(0) @binding(1) var net: texture_2d<f32>; // a: what shines through
@group(0) @binding(2) var smp: sampler;

struct Out {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f, // from the middle of the star, in pixels
  @location(1) @interpolate(flat) size: f32,
  @location(2) @interpolate(flat) color: vec3f,
}

fn hash(a: u32, b: u32) -> vec3f {
  var v = vec3u(a, b, 77u) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3f(v >> vec3u(8u)) / 16777216.0;
}

@vertex
fn star(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> Out {
  let A = V.now;
  let a = hash(k, u32(V.seed));
  let b = hash(k, u32(V.seed) + 1000003u);
  let z = 2.0 * a.x - 1.0;
  let r = sqrt(1.0 - z * z);
  let way = vec3f(r * cos(TAU * a.y), z, r * sin(TAU * a.y));
  var out: Out;
  out.pos = vec4f(2.0, 2.0, 0.0, 1.0);
  let depth = dot(way, A.forward);
  if (depth < 0.1) { return out; }
  let at = vec2f(dot(way, A.right), dot(way, A.up)) * (A.focal / depth) * 2.0 / vec2f(A.width, A.height);
  if (any(abs(at) > vec2f(1.02))) { return out; }
  let fine = max(1.0, A.height / 1200.0);
  // Many faint ones and a few bright ones.
  let light = 0.05 + 0.9 * pow(b.x, 14.0);
  out.size = (0.62 + 0.5 * light) * fine;
  let reach = 5.0 * out.size + 1.0;
  out.q = (vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0) * reach;
  out.pos = vec4f(at + out.q * 2.0 / vec2f(A.width, A.height), 0.0, 1.0);
  let clear = textureSampleLevel(net, smp, at * vec2f(0.5, -0.5) + 0.5, 0.0).a;
  out.color = mix(vec3f(1.0, 0.80, 0.62), vec3f(0.70, 0.84, 1.0), smoothstep(0.2, 0.7, b.y)) * (light * clear * clear * V.stars);
  return out;
}

@fragment
fn shine(in: Out) -> @location(0) vec4f {
  let d = dot(in.q, in.q) / (in.size * in.size);
  return vec4f(in.color * (exp(-0.9 * d) + 0.03 / (1.0 + d) * max(0.0, 1.0 - sqrt(d) / 5.0)), 0.0);
}

@vertex
fn all(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}

/** Folds in folds: each size of waves bends the next smaller one. */
fn folds(way: vec3f) -> f32 {
  var q = way * 2.1 + V.seed * vec3f(0.37, 0.71, 0.13);
  var sum = 0.0;
  var share = 0.5;
  for (var k = 0; k < 6; k++) {
    let s = sin(q.yzx + 0.9 * cos(q.zxy * 0.83));
    sum += share * s.x * s.y;
    q = 1.83 * vec3f(0.8 * q.x - 0.6 * q.z, q.y, 0.6 * q.x + 0.8 * q.z) + 0.8 * s;
    share *= 0.56;
  }
  return sum;
}

@fragment
fn cloud(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let A = V.now;
  let clear = textureLoad(net, vec2u(pos.xy), 0).a;
  if (clear < 0.02) { return vec4f(0.0); }
  let xy = (pos.xy - 0.5 * vec2f(A.width, A.height)) / A.focal;
  let way = normalize(A.right * xy.x - A.up * xy.y + A.forward);
  let a = folds(way);
  let b = folds(way.zxy + vec3f(3.1, 1.7, 0.4));
  let body = smoothstep(-0.25, 0.65, a);
  let color = mix(vec3f(0.010, 0.030, 0.110), vec3f(0.085, 0.022, 0.110), smoothstep(-0.3, 0.45, b));
  return vec4f(color * (body * body * clear * V.clouds), 0.0);
}
