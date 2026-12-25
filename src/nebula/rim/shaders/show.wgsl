// The picture on the screen: the light, a weak glow in several widths, and the curve of a film.

struct Level {
  texel: vec2f, // 1 / size of the source
  gain: f32,
  clouds: f32,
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
  return textureSampleLevel(src, smp, in.uv, 0.0) * L.gain;
}

/** Half the size, 13 reads: a small bright point does not jump from pixel to pixel. */
@fragment
fn down(in: Out) -> @location(0) vec4f {
  var sum = read(in.uv) * 0.125;
  for (var k = 0u; k < 4u; k++) {
    let s = vec2f(f32(k & 1u), f32(k >> 1u)) * 2.0 - 1.0;
    let r = select(vec2f(0.0, s.x), vec2f(s.x, 0.0), s.y > 0.0);
    sum += read(in.uv + L.texel * s) * 0.125;
    sum += read(in.uv + L.texel * 2.0 * r) * 0.0625;
    sum += read(in.uv + L.texel * 2.0 * s) * 0.03125;
  }
  return vec4f(sum, 1.0);
}

/** Twice the size, a round tent of 9 reads. */
@fragment
fn up(in: Out) -> @location(0) vec4f {
  var sum = vec3f(0.0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      sum += read(in.uv + L.texel * vec2f(vec2i(x, y))) * f32((2 - abs(x)) * (2 - abs(y)));
    }
  }
  return vec4f(sum / 16.0 * L.gain, 1.0);
}

@fragment
fn show(in: Out) -> @location(0) vec4f {
  var c = read(in.uv) + textureSampleLevel(glow, smp, in.uv, 0.0).rgb * L.gain;
  c += vec3f(0.0008, 0.0012, 0.0040);
  // One curve for the brightest channel keeps the colour, one for each channel lets bright light turn pale: a mix.
  let top = max(1e-6, max(c.r, max(c.g, c.b)));
  let kept = c * ((1.0 - exp(-1.25 * top)) / top);
  let even = pow(clamp(mix(1.0 - exp(-1.25 * c), kept, 0.75), vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
  // A soft S: dark room stays dark.
  let v = mix(even, even * even * (3.0 - 2.0 * even), 0.55);
  // Noise of half a step of a screen colour hides the steps in soft glows.
  let n = fract(52.9829189 * fract(dot(in.pos.xy, vec2f(0.06711056, 0.00583715)))) - 0.5;
  return vec4f(v + n / 255.0, 1.0);
}
