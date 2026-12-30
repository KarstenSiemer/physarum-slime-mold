// Shared by every pass of the nebula: the uniforms of a frame, random numbers, the slow sway of the web.

struct View {
  eye: vec3f, // seen from the middle of the box, in cells
  focal: f32, // pixels per unit of x / depth
  right: vec3f,
  width: f32,
  up: vec3f,
  height: f32,
  forward: vec3f,
  focus: f32, // the depth that is sharp, in cells
}

struct Frame {
  now: View,
  before: View,
  time: f32, // seconds of the web
  n: f32, // cells per side of the box
  agents: f32,
  step: u32, // counts the steps, for the random numbers
  frame: u32, // counts the pictures
  sense: f32, // cells to the sensor, at speed 1
  stride: f32, // cells per step, at speed 1
  cone: f32, // widest angle of the side sensor, radians
  exponent: f32, // sharpness of the choice
  deposit: f32, // scent of an agent against a point
  streak: f32, // length of a streak of light, cells
  exposure: f32,
  aperture: f32, // blur per relative distance from the sharp depth, pixels
  keep: f32, // share of the last picture that stays
  samples: u32, // points of light per streak
  warm: f32, // density of a region that starts to glow warm
  dust: f32, // light of a lone agent
  slab: u32, // the part of the volume that this step moves on
  gas: f32, // light of the clouds
  slide: f32, // while paused: cells that a streak moves back by chance, in the mean
  side: f32, // pixels along a side of the picture for one ray of the clouds
}

@group(0) @binding(0) var<uniform> F: Frame;

const TAU = 6.2831853;
/** One agent in so many also shows as a point of its own (dust.wgsl). They are the first in the buffer. */
const GRAIN = 20u;
/** The volume moves on in so many parts, one per step: a large volume costs no more than a small one. */
const SLABS = 2u;

/** Three random words from three words (Jarzynski and Olano 2020, pcg3d). */
fn pcg3(seed: vec3u) -> vec3u {
  var v = seed * 1664525u + 1013904223u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  return v;
}
fn unit3(v: vec3u) -> vec3f {
  return vec3f(v >> vec3u(8u)) / 16777216.0;
}

/** Mean life of an agent, in steps. */
const LIFE = 900u;
/** The age of a single point, in steps: every point has its own hour of birth. */
fn age_of(i: u32) -> u32 {
  return (F.step + pcg3(vec3u(i, 8u, 9u)).x % LIFE) % LIFE;
}

fn unpack_direction(v: u32) -> vec3f {
  let q = unpack2x16snorm(v);
  let z = 1.0 - abs(q.x) - abs(q.y);
  let t = max(-z, 0.0);
  let s = select(vec2f(1.0), vec2f(-1.0), q >= vec2f(0.0));
  return normalize(vec3f(q + s * t, z));
}

/** 1 inside the box, 0 near its faces: nobody sees an agent leave on one side and enter on the other. */
fn inside(q: vec3f) -> f32 {
  let a = abs(q) / (0.5 * F.n);
  return 1.0 - smoothstep(0.80, 0.98, pow(a.x * a.x * a.x + a.y * a.y * a.y + a.z * a.z * a.z, 1.0 / 3.0));
}

/** The whole web sways: long, slow waves of a few cells, the same for the points, the knots and nothing else. */
fn sway(p: vec3f, t: f32) -> vec3f {
  let q = p * (TAU / F.n);
  let size = F.n * 0.011;
  return p + size * vec3f(
    sin(q.y * 1.3 + q.z * 0.7 + t * 0.21) + 0.5 * sin(q.z * 2.3 - t * 0.33),
    sin(q.z * 1.1 - q.x * 0.9 + t * 0.17) + 0.5 * sin(q.x * 2.1 + t * 0.29),
    sin(q.x * 1.2 + q.y * 0.8 - t * 0.19) + 0.5 * sin(q.y * 2.2 - t * 0.31),
  );
}
