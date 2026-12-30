// The picture of the net: light in a volume, one ray per place. A ray adds the light of the trail and takes away the
// light behind it. Everything that shines is trail of the agents. `clouds` is the only light that is not, and it lies
// behind the net.

@group(0) @binding(0) var<uniform> V: View;
@group(0) @binding(1) var<uniform> C: Camera;
@group(0) @binding(2) var volume: texture_3d<f32>;
@group(0) @binding(3) var wide: texture_3d<f32>;
@group(0) @binding(4) var smp: sampler;

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}

struct Light {
  @location(0) color: vec4f, // a: what still shines through from behind
  @location(1) depth: vec4f, // mean depth of the light
}

fn hue(heat: f32, young: f32) -> vec3f {
  let h = clamp(heat * 5.0, 0.0, 4.999);
  let i = u32(h);
  return mix(mix(V.colors[i], V.colors[i + 1u], h - f32(i)), V.colors[6], young).rgb;
}

fn dense(p: vec3f) -> f32 {
  let w = textureSampleLevel(wide, smp, p / V.n + 0.5, 0.0);
  return mix(w.y, w.x, V.blend);
}

/** Cells from the middle of a smooth read to each of its reads, along every axis. */
const REACH = 0.65;
/** How much the slope against the trail grows from the skin of a tube to nothing: near the eye and far away. */
const SKIN_NEAR = 0.08;
const SKIN_FAR = 0.18;

struct Trail {
  value: f32,
  slow: f32,
  slope: vec3f,
}
/**
 * A smooth read of the volume, so that no cell shows, and its slope: the mean of 8 linear reads and their differences.
 * With only 4 of them the slope leans to one side, and the skin of a tube, which hangs on it, gets a fur.
 */
fn smoothly(p: vec3f, slow: f32) -> Trail {
  var sum = 0.0;
  var slope = vec3f(0.0);
  for (var k = 0u; k < 8u; k++) {
    let o = vec3f(vec3u(k, k >> 1u, k >> 2u) & vec3u(1u)) * 2.0 - 1.0;
    let r = textureSampleLevel(volume, smp, (p + REACH * o) / V.n + 0.5, 0.0);
    let v = mix(r.z, r.y, V.blend);
    sum += v;
    slope += v * o;
  }
  return Trail(sum / 8.0, slow, slope / (8.0 * REACH));
}

/** Near the eye, a tube fades in and a cell is many pixels wide: with fewer reads there the noise shows as a knitted grid. */
const STRIDE_NEAR = 0.32;
/** Cells between two reads. The noise must cover all of it: else some depths have no read, and a tube shows ribs. */
fn stride_at(t: f32) -> f32 {
  return mix(min(V.stride, STRIDE_NEAR), V.stride * min(1.4, 1.0 + t * 0.004), smoothstep(22.0, 40.0, t));
}

@fragment
fn fs(@builtin(position) pos: vec4f) -> Light {
  let A = V.now;
  let scale = vec2f(A.width, A.height) / V.rays;
  let xy = ((pos.xy - 0.5 + V.shift) * scale - 0.5 * vec2f(A.width, A.height)) / A.focal;
  let long = length(vec3f(xy, 1.0));
  let ray = (A.right * xy.x - A.up * xy.y + A.forward) / long;
  let lamp = normalize(-0.45 * A.right + 0.75 * A.up - 0.45 * A.forward);
  let half_way = normalize(lamp - ray);
  // Noise hides the steps of a ray.
  let noise = fract(52.9829189 * fract(dot(pos.xy, vec2f(0.06711056, 0.00583715))) + V.lead);

  var t = V.near;
  var end = V.far;
  if (V.ball > 0.0) {
    // Only the part inside the round window.
    let eye = C.eye - C.middle;
    let b = dot(eye, ray);
    let c = dot(eye, eye) - V.ball * V.ball;
    let d = b * b - c;
    if (d <= 0.0) { return Light(vec4f(0.0, 0.0, 0.0, 1.0), vec4f(V.far)); }
    t = max(t, -b - sqrt(d));
    end = min(end, -b + sqrt(d));
  }
  let first = t;
  t += noise * stride_at(t);
  var light = vec3f(0.0);
  var clear = 1.0;
  var depth = 0.0;
  var seen = 0.0;
  var jump = 0.0;
  for (var k = 0u; k < 900u; k++) {
    if (t >= end || clear < 0.025) { break; }
    let p = C.eye + ray * t;
    var fade = exp(-V.fog * (t - first) / V.far);
    // Near the round window a tube gets thin and ends in a point. Only fading out, it would look sawn off.
    var thin = 0.0;
    if (V.ball > 0.0) {
      let out = length(p - C.middle) / V.ball;
      thin = smoothstep(0.66, 0.99, out);
      fade *= 1.0 - smoothstep(0.80, 0.98, out);
    }
    fade *= 1.0 - smoothstep(0.6, 1.0, t / V.far);
    // The same for what comes too near to the eye: as glass it would hide the picture.
    let there = smoothstep(V.near, V.near + V.open, t);
    thin = max(thin, 1.0 - there);
    fade *= smoothstep(V.near, V.near + 0.6 * V.open, t);
    let ds = stride_at(t);
    let q = (p / V.n + 0.5 - floor(p / V.n + 0.5)) * V.n;
    let block = floor(q * 0.25);
    let empty = textureLoad(wide, vec3i(block), 0).z;
    if (empty > 0.0) {
      // To the end of this empty block, or of the 27 empty blocks around it.
      let room = (4.0 * empty - 2.0 - sign(ray) * (q - 4.0 * block - 2.0)) / max(abs(ray), vec3f(1e-4));
      t += min(room.x, min(room.y, room.z)) + 0.02 + noise * ds;
      jump = 0.0;
      continue;
    }
    // Where a tube is thick, its thin skirt does not shine: so its edge is sharp, and a fine thread still shows.
    let r = textureSampleLevel(volume, smp, p / V.n + 0.5, 0.0);
    let rough = mix(r.z, r.y, V.blend);
    if (rough < 0.7 * V.least) {
      // The trail falls off softly: where it is almost nothing, no thread is near.
      // The jump is a number of whole steps, so that the noise still covers every depth.
      jump = ds * max(1.0, round(select(1.0, 1.7, rough < 0.1 * V.least) / ds));
      t += jump;
      continue;
    }
    if (jump > ds) {
      // A thread begins somewhere in the last long step: back, and on in short ones.
      t -= jump - ds;
      jump = 0.0;
      continue;
    }
    let around = dense(p);
    let edge = V.least + V.edge * around;
    if (rough < 0.7 * edge) {
      t += ds;
      continue;
    }
    let s = smoothly(p, r.w);
    let d = s.value;
    if (d > edge) {
      // The slope against the trail itself tells how far the skin is, for a thread as for a tube. Only what lies inside
      // of the skin shines: so the edge is sharp, however wide the trail fades out.
      let steep = length(s.slope);
      let thick = smoothstep(3.0, 12.0, around);
      // Near the eye a cell is many pixels wide, so the skin is thinner there.
      let soft = mix(SKIN_NEAR, SKIN_FAR, smoothstep(20.0, 90.0, t)) + 0.3 * thin;
      let side = mix(V.skin * (1.0 + 0.4 * thick), -soft, thin);
      let skin = 1.0 - smoothstep(side, side + soft, steep / d);
      let body = d * d / (d + V.firm) * smoothstep(edge, 1.6 * edge, d) * skin * (1.0 + 2.0 * thick);
      let heat = mix(0.60, 0.36, thick) * pow(min(d / V.warm, 1.2), 0.75) + mix(0.40, 0.88, thick) * around / (around + 0.45 * V.warm);
      let young = 0.38 * smoothstep(1.8, 6.0, d / (s.slow + 0.4)) * (1.0 - 0.5 * heat);
      // The slope of the trail is the side of a tube. Deep inside there is none.
      let normal = -s.slope / (steep + 1e-6);
      let sure = steep / (steep + 0.08 * d);
      let facing = dot(normal, lamp) * sure;
      var lit = 1.0 + V.shade * select(0.85, 1.1, facing > 0.0) * facing;
      // What lies towards the lamp takes light away.
      lit *= 0.16 + 1.15 * exp(-V.dark * (dense(p + 6.0 * lamp) + 0.8 * dense(p + 14.0 * lamp)));
      // A tube glows at its rim, where the eye looks along its skin, and is wet.
      let across = 1.0 - abs(dot(normal, ray));
      let rim = V.rim * across * across * across * sure;
      let wet = V.wet * pow(max(0.0, dot(normal, half_way)), 40.0) * sure * lit * there * there;
      let take = (1.0 - exp(-V.dens * body * ds)) * fade;
      let bright = 0.30 + 1.8 * d / (d + 0.6 * V.warm);
      let color = hue(heat, young);
      light += clear * take * (color * (lit * bright) + mix(color, vec3f(0.45, 0.75, 1.0), 0.45) * rim + vec3f(0.8, 0.9, 1.0) * wet);
      depth += clear * take * t;
      seen += clear * take;
      clear *= 1.0 - take;
    }
    t += ds;
  }
  return Light(vec4f(light * V.gain * V.begin, mix(1.0, clear, V.begin)), vec4f(select(V.far, depth / seen, seen > 1e-3) / long));
}
