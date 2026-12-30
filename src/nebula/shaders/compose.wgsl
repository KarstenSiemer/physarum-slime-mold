// The picture on the screen: the light, the glow of the bright places in several widths, and the curve of a film.

struct Level {
  texel: vec2f, // 1 / size of the source
  gain: f32,
  first: f32, // 1 for the first, which takes only bright light
}

@group(0) @binding(0) var<uniform> L: Level;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var glow: texture_2d<f32>;

struct Out {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) i: u32) -> Out {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Out(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}

fn read(uv: vec2f) -> vec3f {
  return textureSampleLevel(src, smp, uv, 0.0).rgb;
}

@fragment
fn copy(in: Out) -> @location(0) vec4f {
  return vec4f(read(in.uv), 1.0);
}

/** Half the size, 13 reads in a soft kernel: a small bright star does not jump from pixel to pixel. */
@fragment
fn down(in: Out) -> @location(0) vec4f {
  let t = L.texel;
  var sum = read(in.uv) * 0.125;
  sum += (read(in.uv + t * vec2f(-1.0, -1.0)) + read(in.uv + t * vec2f(1.0, -1.0)) + read(in.uv + t * vec2f(-1.0, 1.0)) + read(in.uv + t * vec2f(1.0, 1.0))) * 0.125;
  sum += (read(in.uv + t * vec2f(-2.0, 0.0)) + read(in.uv + t * vec2f(2.0, 0.0)) + read(in.uv + t * vec2f(0.0, -2.0)) + read(in.uv + t * vec2f(0.0, 2.0))) * 0.0625;
  sum += (read(in.uv + t * vec2f(-2.0, -2.0)) + read(in.uv + t * vec2f(2.0, -2.0)) + read(in.uv + t * vec2f(-2.0, 2.0)) + read(in.uv + t * vec2f(2.0, 2.0))) * 0.03125;
  if (L.first > 0.0) {
    // Only light above a soft limit glows, and a very bright point counts less.
    let top = max(sum.r, max(sum.g, sum.b));
    let over = max(0.0, top - 0.16);
    sum *= over / (over + 0.25) / (1.0 + 0.12 * top);
  }
  return vec4f(sum, 1.0);
}

/** Twice the size, a round tent of 9 reads. */
@fragment
fn up(in: Out) -> @location(0) vec4f {
  let t = L.texel;
  var sum = read(in.uv) * 4.0;
  sum += (read(in.uv + vec2f(t.x, 0.0)) + read(in.uv - vec2f(t.x, 0.0)) + read(in.uv + vec2f(0.0, t.y)) + read(in.uv - vec2f(0.0, t.y))) * 2.0;
  sum += read(in.uv + t) + read(in.uv - t) + read(in.uv + vec2f(t.x, -t.y)) + read(in.uv + vec2f(-t.x, t.y));
  return vec4f(sum / 16.0 * L.gain, 1.0);
}

@fragment
fn compose(in: Out) -> @location(0) vec4f {
  let light = read(in.uv) + textureSampleLevel(glow, smp, in.uv, 0.0).rgb * L.gain;
  let c = (in.uv - 0.5) * 1.8;
  let edge = 1.0 - 0.42 * smoothstep(0.55, 1.3, length(c));
  let shown = 1.0 - exp(-1.5 * edge * max(light - 0.006, vec3f(0.0)));
  // A little more colour and contrast than the curve leaves.
  let grey = dot(shown, vec3f(0.25, 0.60, 0.15));
  let v = pow(max(mix(vec3f(grey), shown, 1.18), vec3f(0.0)), vec3f(1.0 / 1.95));
  // Noise of half a step of a screen colour hides the steps in soft glows.
  let n = fract(52.9829189 * fract(dot(in.pos.xy, vec2f(0.06711056, 0.00583715)))) - 0.5;
  return vec4f(v + n / 255.0, 1.0);
}
