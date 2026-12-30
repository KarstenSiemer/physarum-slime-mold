// The clouds: light and shade of the wide density around the threads, added up along one ray per `side` x `side` pixels.
// The density comes from the agents. Whirls that only this pass has bend it: they give a cloud its folds and torn
// edges, and move nothing. Free choice for the look, no physics of a gas.

@group(0) @binding(1) var region: texture_3d<f32>;
@group(0) @binding(2) var smp: sampler;

const STEPS = 56u;

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}

/** Waves of the largest whirl along a side of the box, and the number of sizes of whirls. */
const WAVES = 3.0;
const SIZES = 8;

/** The whirls: each turn of the loop bends the last one at a smaller size. xyz the place, w the folds, about -1 to 1. */
fn whirl(p: vec3f) -> vec4f {
  var q = p * (TAU * WAVES / F.n);
  let straight = q;
  var size = 1.0;
  var share = 1.0;
  var fold = 0.0;
  var fine = 0.0;
  for (var k = 0; k < SIZES; k++) {
    let a = q.yzx * size + vec3f(1.7, 4.1, 2.9) * f32(k) + F.time * vec3f(0.031, -0.023, 0.027);
    let s = sin(a + 0.7 * cos(a.zxy * 0.77));
    q += 0.55 * s * share / size;
    fold += s.x * s.y * share;
    // Sharp ridges from the small whirls: the threads of a cloud.
    if (k > 1) { fine += (1.0 - 2.4 * abs(s.y)) * share; }
    // A turn of 36.87 degrees, which fits no axis: the whirls show no grid.
    q = vec3f(0.8 * q.x - 0.6 * q.z, q.y, 0.6 * q.x + 0.8 * q.z);
    size *= 1.75;
    share *= 0.82;
  }
  // Take the turns back.
  let t = 0.6435011 * f32(SIZES);
  q = vec3f(cos(t) * q.x + sin(t) * q.z, q.y, cos(t) * q.z - sin(t) * q.x);
  return vec4f(p + (q - straight) * (0.8 * F.n / (TAU * WAVES)), fold * 0.6 + 0.24 * fine);
}

fn wide(at: vec3f) -> vec4f {
  return textureSampleLevel(region, smp, at, 0.0);
}

@fragment
fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let V = F.now;
  let xy = (pos.xy * F.side - 0.5 * vec2f(V.width, V.height)) / V.focal;
  let ray = V.right * xy.x - V.up * xy.y + V.forward;
  // The part of the ray inside the box.
  let a = (-0.5 * F.n - V.eye) / ray;
  let b = (0.5 * F.n - V.eye) / ray;
  let start = max(0.05 * F.n, max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z)));
  let end = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
  if (end <= start) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let ds = (end - start) / f32(STEPS);
  let shift = fract(52.9829189 * fract(dot(pos.xy + 5.588238 * f32(F.frame % 64u), vec2f(0.06711056, 0.00583715))));
  var light = vec3f(0.0);
  var clear = 1.0;
  for (var k = 0u; k < STEPS; k++) {
    let z = start + (f32(k) + shift) * ds;
    let q = V.eye + ray * z;
    let edge = inside(q) * smoothstep(0.08, 0.45, z / F.n);
    if (edge <= 0.0) { continue; }
    let w = whirl(q);
    let at = w.xyz / F.n + 0.5;
    let d = wide(at);
    // Near the threads the gas is dense, and a thin veil fills the wide places between them. The folds tear it.
    let over = max(0.0, (0.40 * d.b + 0.30 * d.r + 0.55 * d.g) * exp(1.7 * w.w) - 1.75);
    if (over <= 0.0) { continue; }
    // A soft rim, then a limit: a thread in the cloud does not make it a wall.
    let body = 12.0 * over / (over + 5.0) * smoothstep(0.0, 1.0, over) * edge;
    // The light of a cloud comes from its densest place: the side towards it is lit, the side behind it lies in shade.
    let g = vec3f(wide(at + vec3f(0.03, 0.0, 0.0)).g, wide(at + vec3f(0.0, 0.03, 0.0)).g, wide(at + vec3f(0.0, 0.0, 0.03)).g) - d.g;
    let between = wide(at + 0.04 * g / (length(g) + 0.1)).b;
    let lit = exp(-0.20 * max(between - 1.5, 0.0)) + 0.18;
    // Dark dust in the folds takes light and gives none.
    let clean = smoothstep(-0.40, 0.30, w.w);
    let far = smoothstep(-0.35, 0.45, (z - V.focus) / F.n);
    let heat = smoothstep(0.7 * F.warm, 1.9 * F.warm, d.g + 0.10 * body) * (1.0 - 0.3 * far);
    // The thin veil is deep blue, and denser gas goes over teal and orchid to rose.
    let teal = smoothstep(0.7, 2.0, d.g) * (1.0 - 0.7 * far);
    let cold = mix(vec3f(0.05, 0.10, 0.60), vec3f(0.02, 0.38, 0.46), teal);
    let hue = mix(mix(cold, vec3f(0.42, 0.09, 0.50), smoothstep(0.0, 0.5, heat)), vec3f(1.0, 0.30, 0.15), smoothstep(0.4, 1.0, heat));
    // Bright ridges and dark furrows: this fine contrast makes the cloud sharp.
    let ridge = mix(0.35, 1.75, smoothstep(-0.55, 0.85, w.w));
    let taken = 1.0 - exp(-mix(0.120, 0.034, clean) * body * ds * 224.0 / F.n);
    // A bright star lights the gas around it, most where the ray meets the skin of a fold. Close to it the gas glows gold.
    // Read without the whirls: they would move the light away from its star.
    let near = wide(q / F.n + 0.5).a;
    let star = near / (1.0 + 0.22 * near) * mix(0.06, 1.0, clean);
    let skin = clear * smoothstep(0.0, 0.6, over) * (1.0 - smoothstep(0.6, 3.5, over));
    let glow = mix(mix(hue, vec3f(0.10, 0.50, 0.75), 0.25), vec3f(1.0, 0.40, 0.13), smoothstep(0.4, 2.6, near));
    light += clear * taken * glow * star * ridge * (1.0 + 3.6 * skin) * mix(1.2, 0.4, far);
    light += clear * taken * hue * (d.g * d.g / (1.0 + 0.04 * d.g * d.g) * mix(0.5, 1.0, smoothstep(0.8, 2.6, d.g)) * lit * mix(0.04, 1.0, clean) * ridge * mix(1.2, 0.3, far));
    clear *= 1.0 - taken;
  }
  return vec4f(light * F.gas, clear);
}
