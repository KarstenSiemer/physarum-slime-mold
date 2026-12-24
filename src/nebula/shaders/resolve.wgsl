// From counts to a picture: the light of this frame joins the last picture, moved to where its threads now stand.

@group(0) @binding(1) var<storage, read> light: array<u32>;
@group(0) @binding(2) var<storage, read> depths: array<u32>;
@group(0) @binding(3) var depth: texture_2d<f32>;
@group(0) @binding(4) var last: texture_2d<f32>;
@group(0) @binding(5) var smp: sampler;

@group(0) @binding(6) var gas: texture_2d<f32>;

const UNIT = 4096.0;

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}

/** The mean depth of the light around a pixel, at a quarter of the size. Dark places take the sharp depth. */
@fragment
fn depth_of(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let size = vec2i((i32(F.now.width) + 3) / 4, (i32(F.now.height) + 3) / 4);
  let c = vec2i(pos.xy);
  var sum = vec2f(F.now.focus, 1.0) * 0.5;
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) {
      let q = c + vec2i(x, y);
      if (any(q < vec2i(0)) || any(q >= size)) { continue; }
      let o = u32(q.y * size.x + q.x) * 2u;
      let w = exp(-0.6 * f32(x * x + y * y));
      sum += w * vec2f(f32(depths[o]), f32(depths[o + 1u]));
    }
  }
  return vec4f(sum.x / sum.y, 0.0, 0.0, 1.0);
}

fn fresh(c: vec2i) -> vec3f {
  let q = clamp(c, vec2i(0), vec2i(i32(F.now.width), i32(F.now.height)) - 1);
  let o = u32(q.y * i32(F.now.width) + q.x) * 3u;
  return vec3f(f32(light[o]), f32(light[o + 1u]), f32(light[o + 2u])) / UNIT;
}

/** The mean light around a pixel with a round, soft weight. */
fn around(c: vec2i, reach: i32, sharpness: f32) -> vec3f {
  var sum = vec4f(0.0);
  for (var y = -reach; y <= reach; y++) {
    for (var x = -reach; x <= reach; x++) {
      sum += vec4f(fresh(c + vec2i(x, y)), 1.0) * exp(-sharpness * f32(x * x + y * y));
    }
  }
  return sum.rgb / sum.a;
}

/** A sharp sample between pixels (Catmull-Rom in 5 reads): many small shifts in a row do not soften the threads. */
fn sharp(at: vec2f) -> vec3f {
  let size = vec2f(F.now.width, F.now.height);
  let c = floor(at - 0.5) + 0.5;
  let f = at - c;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let m = (c + w2 / w12) / size;
  let a = (c - 1.0) / size;
  let b = (c + 2.0) / size;
  var sum = vec4f(textureSampleLevel(last, smp, m, 0.0).rgb, 1.0) * (w12.x * w12.y);
  sum += vec4f(textureSampleLevel(last, smp, vec2f(m.x, a.y), 0.0).rgb, 1.0) * (w12.x * w0.y);
  sum += vec4f(textureSampleLevel(last, smp, vec2f(a.x, m.y), 0.0).rgb, 1.0) * (w0.x * w12.y);
  sum += vec4f(textureSampleLevel(last, smp, vec2f(b.x, m.y), 0.0).rgb, 1.0) * (w3.x * w12.y);
  sum += vec4f(textureSampleLevel(last, smp, vec2f(m.x, b.y), 0.0).rgb, 1.0) * (w12.x * w3.y);
  return max(sum.rgb / sum.a, vec3f(0.0));
}

@fragment
fn join(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let c = vec2i(pos.xy);
  var now = around(c, 1, 1.1);
  // A picture that keeps little of the last one is sandy: it takes its light from a wider place.
  if (F.keep < 0.6) { now = mix(around(c, 3, 0.22), now, F.keep / 0.6); }

  // The clouds have a quarter of the size: 9 soft reads leave neither cells nor grain.
  let uv = pos.xy / vec2f(F.now.width, F.now.height);
  let cell = 1.1 / vec2f(textureDimensions(gas));
  var cloud = vec4f(0.0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      cloud += textureSampleLevel(gas, smp, uv + vec2f(f32(x), f32(y)) * cell, 0.0) * (f32((2 - abs(x)) * (2 - abs(y))) / 16.0);
    }
  }
  // About half of the threads lie behind the gas, and its dust dims them.
  now = now * mix(1.0, cloud.a, 0.6) + cloud.rgb;

  // Where did this light stand in the last picture?
  let size = vec2f(F.now.width, F.now.height);
  let z = textureSampleLevel(depth, smp, pos.xy / size, 0.0).r;
  let xy = (pos.xy - 0.5 * size) * (z / F.now.focal);
  let q = F.now.eye + F.now.right * xy.x - F.now.up * xy.y + F.now.forward * z - F.before.eye;
  let d = dot(q, F.before.forward);
  let at = vec2f(dot(q, F.before.right), -dot(q, F.before.up)) * (F.before.focal / max(d, 0.1)) + 0.5 * size;
  if (d < 0.1 || any(at < vec2f(0.0)) || any(at > size) || F.keep <= 0.0) { return vec4f(now, 1.0); }
  // Where the light itself moves fast, one depth per pixel is not exact enough either.
  let keep = F.keep * (1.0 - smoothstep(3.0, 14.0, length(at - pos.xy)));
  return vec4f(mix(now, sharp(at), keep), 1.0);
}
