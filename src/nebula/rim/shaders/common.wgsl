// Shared by the passes of the simulation: the uniforms of a step, random numbers, headings.

struct Step {
  n: u32, // cells per side of the box
  agents: u32,
  step: u32, // counts the steps since the seed
  seed: u32,
  sensor: f32, // cells to the sensors where the trail is thin, and what a thick trail adds
  sensor_add: f32,
  step_size: f32, // cells per step where the trail is thin, and what a thick trail adds
  step_add: f32,
  thick: f32, // the trail that counts as thick
  look: f32, // cells ahead where an agent reads how thick the trail is
  noise: f32, // a step is longer or shorter by up to this share
  random_turn: f32, // the chance of a new heading
  sensor_turn: vec2f, // cosine and sine of the angle of the sensors
  turn: vec2f, // cosine and sine of the turn
  deposit: f32,
  keep: f32, // the share of the trail that stays
  crowd: f32, // agents in a cell that count, at most
  slow: f32, // how fast the slow mean of the trail follows
  above: f32, // the trail from which on agents fly out, and how likely
  chance: f32,
  flight: f32, // mean steps of a flight
  shown: f32, // how fast the shown trail follows the trail
  start: f32, // radius of the first ball, in cells
  // The camera (flight.wgsl).
  distance: f32, // from the eye to its pivot, in cells
  speed: f32, // cells per step along the way
  dodge: f32, // cells per step away from dense places, at most
  way: vec3f, // where the camera flies
  settle: f32, // how fast the speed of the camera follows
  ahead: vec3f, // where the camera looks
  // The slow stream that bends the tubes: cells per step along each wave, where its waves are now, and waves per cell.
  drift: f32,
  phase: vec3f,
  wave: f32,
  aside: f32, // cells per step to the emptiest side, while the camera goes in
}

const TAU = 6.2831853;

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

/** A direction, even on the sphere, from two numbers. */
fn sphere(u: vec2f) -> vec3f {
  let z = 2.0 * u.x - 1.0;
  let r = sqrt(max(0.0, 1.0 - z * z));
  return vec3f(r * cos(TAU * u.y), r * sin(TAU * u.y), z);
}

struct Agent {
  p: vec3f, // place in the box, in cells
  heading: u32, // 13 and 13 bits of the heading, and 6 bits: the steps of free flight that are left
}

const FULL = 4095.0;
fn pack_heading(d: vec3f, flight: u32) -> u32 {
  let o = d.xy / (abs(d.x) + abs(d.y) + abs(d.z));
  let s = select(vec2f(-1.0), vec2f(1.0), o >= vec2f(0.0));
  let e = select(o, (1.0 - abs(o.yx)) * s, d.z < 0.0);
  let q = vec2u(vec2i(floor(e * FULL + 0.5)) + 4095);
  return q.x | (q.y << 13u) | (flight << 26u);
}
fn unpack_heading(v: u32) -> vec3f {
  let q = vec2f(vec2i(vec2u(v, v >> 13u) & vec2u(8191u)) - 4095) / FULL;
  let z = 1.0 - abs(q.x) - abs(q.y);
  let t = max(-z, 0.0);
  let s = select(vec2f(1.0), vec2f(-1.0), q >= vec2f(0.0));
  return normalize(vec3f(q + s * t, z));
}
