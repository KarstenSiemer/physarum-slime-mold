// From the picture of the rays to the full size. Each picture has rays at other places, and the last picture fills the
// rest: moved by the way of the camera, and held inside the light that the new rays see near by, so nothing smears.

@group(0) @binding(0) var<uniform> V: View;
@group(0) @binding(1) var<uniform> C: Camera;
@group(0) @binding(2) var rays: texture_2d<f32>;
@group(0) @binding(3) var depths: texture_2d<f32>;
@group(0) @binding(4) var last: texture_2d<f32>;
@group(0) @binding(5) var smp: sampler;

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}

/** The last picture, sharp: 5 reads of a Catmull-Rom curve. */
fn sharp(at: vec2f) -> vec4f {
  let size = vec2f(V.now.width, V.now.height);
  let base = floor(at - 0.5) + 0.5;
  let f = at - base;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let p0 = (base - 1.0) / size;
  let p3 = (base + 2.0) / size;
  let p12 = (base + w2 / w12) / size;
  var sum = textureSampleLevel(last, smp, p12, 0.0) * (w12.x * w12.y);
  sum += textureSampleLevel(last, smp, vec2f(p12.x, p0.y), 0.0) * (w12.x * w0.y);
  sum += textureSampleLevel(last, smp, vec2f(p12.x, p3.y), 0.0) * (w12.x * w3.y);
  sum += textureSampleLevel(last, smp, vec2f(p0.x, p12.y), 0.0) * (w0.x * w12.y);
  sum += textureSampleLevel(last, smp, vec2f(p3.x, p12.y), 0.0) * (w3.x * w12.y);
  return sum / (w12.x * w12.y + w12.x * w0.y + w12.x * w3.y + w0.x * w12.y + w3.x * w12.y);
}

// Bright light weighs less, so that a single bright ray does not flicker.
fn tame(c: vec4f) -> vec4f {
  return vec4f(c.rgb / (1.0 + max(c.r, max(c.g, c.b))), c.a);
}
fn untame(c: vec4f) -> vec4f {
  return vec4f(c.rgb / max(1e-3, 1.0 - max(c.r, max(c.g, c.b))), c.a);
}

@fragment
fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let size = vec2f(V.now.width, V.now.height);
  let scale = size / V.rays;
  // The place of this pixel among the rays, counted in rays.
  let at = pos.xy / scale - V.shift;
  let mid = vec2i(floor(at + 0.5));
  let top = vec2i(V.rays) - 1;
  var sum = vec4f(0.0);
  var weight = 0.0;
  var around = 0.0;
  var mean = vec4f(0.0);
  var square = vec4f(0.0);
  var depth = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let i = clamp(mid + vec2i(x, y), vec2i(0), top);
      let c = tame(textureLoad(rays, i, 0));
      let d = vec2f(mid + vec2i(x, y)) - at;
      let w = exp(-2.3 * dot(d, d));
      sum += c * w;
      depth += w * textureLoad(depths, i, 0).x;
      weight += w;
      // The mean and the spread near by, with soft weights: hard ones would show the squares of the rays.
      let v = exp(-0.9 * dot(d, d));
      mean += v * c;
      square += v * c * c;
      around += v;
    }
  }
  let fresh = sum / weight;
  let off = (vec2f(mid) - at) * scale;
  let best = exp(-1.4 * dot(off, off));
  if (V.fresh > 0.0) { return untame(fresh); }
  depth /= weight;
  // Where this light was in the last picture.
  let xy = (pos.xy - 0.5 * size) / V.now.focal;
  let p = C.eye + (V.now.right * xy.x - V.now.up * xy.y + V.now.forward) * depth - C.eye_before;
  let z = dot(p, V.before.forward);
  let was = vec2f(dot(p, V.before.right), -dot(p, V.before.up)) * (V.before.focal / max(z, 1e-3)) + 0.5 * size;
  if (z <= 0.0 || any(was < vec2f(0.0)) || any(was > size)) { return untame(fresh); }
  mean /= around;
  let wide = 1.5 * sqrt(max(square / around - mean * mean, vec4f(0.0))) + 0.004;
  let old = clamp(tame(max(sharp(was), vec4f(0.0))), mean - wide, mean + wide);
  // A ray through this pixel counts much, a ray far from its middle little.
  let usual = (1.0 - V.keep) * mix(0.25, 1.0, best);
  // After a fast turn by hand the old place is only a guess, for near and far tubes have one depth: the new rays count
  // more there. So the picture gets soft for a moment, and does not tear.
  let quick = smoothstep(0.01, 0.03, length(was - pos.xy) / size.y);
  let share = mix(usual, max(usual, 0.7), quick);
  return max(untame(mix(old, fresh, share)), vec4f(0.0));
}
