// One step of the agents: the probabilistic turn of a Monte Carlo Physarum machine in 3D (after Elek et al. 2022).
// Each agent compares the scent ahead with the scent in one random direction on a cone, and turns by chance.

struct Agent {
  p: vec3f, // cells, 0 to n; the box repeats
  heading: u32, // packed, see pack_direction
}

@group(0) @binding(1) var<storage, read_write> agents: array<Agent>;
@group(0) @binding(2) var<storage, read_write> deposits: array<atomic<u32>>;
@group(0) @binding(3) var scent: texture_3d<f32>;
@group(0) @binding(4) var smp: sampler;

fn pack_direction(d: vec3f) -> u32 {
  let q = d.xy / (abs(d.x) + abs(d.y) + abs(d.z));
  let s = select(vec2f(-1.0), vec2f(1.0), q >= vec2f(0.0));
  return pack2x16snorm(select(q, (1.0 - abs(q.yx)) * s, d.z < 0.0));
}
/** The speed of a step from its random numbers: a Maxwell law with mean 1, the length of three normal numbers. */
fn maxwell(a: vec3f, b: vec3f) -> f32 {
  let g1 = sqrt(-2.0 * log(1.0 - a.x));
  let g2 = sqrt(-2.0 * log(1.0 - a.y)) * cos(TAU * b.x);
  return 0.62666 * sqrt(g1 * g1 + g2 * g2);
}

// A crowded thread loses agents: each looks at its cell once in LOOK steps, and leaves it the sooner the denser it is.
// Without this rule a few ropes take over in minutes, and agents pile up on short threads.
const LOOK = 16u;
/** The density at which agents begin to leave, and the density above it at which the chance to begin anew doubles. */
const CROWD = 40.0;
const PRESS = 40.0;

/** Whether agent `i` leaves a crowded cell in this step. `r` is a random word. */
fn leaves(p: vec3f, r: u32) -> bool {
  if (r % LOOK != 0u) { return false; }
  let over = max(0.0, textureSampleLevel(scent, smp, p / F.n, 0.0).g - CROWD) / PRESS;
  return f32(r >> 8u) / 16777216.0 < over * over * f32(LOOK) / f32(LIFE);
}

fn sniff(p: vec3f) -> f32 {
  return textureSampleLevel(scent, smp, p / F.n, 0.0).r;
}

/** An agent at a random place with a random heading. */
fn newborn(i: u32) -> Agent {
  let a = unit3(pcg3(vec3u(i, F.step, 11u)));
  let b = unit3(pcg3(vec3u(i, F.step, 12u)));
  let z = 2.0 * b.x - 1.0;
  let r = sqrt(max(0.0, 1.0 - z * z));
  return Agent(a * F.n, pack_direction(vec3f(r * cos(TAU * b.y), r * sin(TAU * b.y), z)));
}

/** Scatters all agents. */
@compute @workgroup_size(64)
fn scatter(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&agents)) { return; }
  agents[i] = newborn(i);
}

@compute @workgroup_size(64)
fn fly(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&agents)) { return; }
  // Every agent begins anew once in a life. Without this the ropes take all agents in a minute, and the fine
  // threads go out. A single point does so at a known time (age_of), so that its light can fade in and out.
  var agent = agents[i];
  var ends = false;
  if (i < arrayLength(&agents) / GRAIN) {
    ends = age_of(i) == 0u;
  } else {
    let r = pcg3(vec3u(i, F.step, 3u));
    ends = r.x % LIFE == 0u || leaves(agent.p, r.y);
  }
  if (ends) {
    agents[i] = newborn(i);
    return;
  }
  var h = unpack_direction(agent.heading);
  let a = unit3(pcg3(vec3u(i, F.step, 1u)));
  let b = unit3(pcg3(vec3u(i, F.step, 2u)));

  let speed = maxwell(a, b);
  let angle = a.z * F.cone;
  let axis = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), abs(h.z) > 0.9);
  let u = normalize(cross(axis, h));
  let w = u * cos(TAU * b.y) + cross(h, u) * sin(TAU * b.y);
  let far = F.sense * speed;
  let ahead = sniff(agent.p + h * far);
  let side = sniff(agent.p + (h * cos(angle) + w * sin(angle)) * far);
  let top = max(ahead, side);
  if (top > 1e-6) {
    // The larger value scales both, so that a small number to a power stays above zero.
    let pa = pow(ahead / top, F.exponent);
    let ps = pow(side / top, F.exponent);
    if (b.z * (pa + ps) < ps) {
      h = normalize(h * cos(angle * 0.5) + w * sin(angle * 0.5));
    }
  }
  var p = agent.p + h * (F.stride * speed);
  p -= F.n * floor(p / F.n);
  agents[i] = Agent(p, pack_direction(h));

  let c = min(vec3u(p), vec3u(u32(F.n) - 1u));
  let n = u32(F.n);
  atomicAdd(&deposits[(c.z * n + c.y) * n + c.x], 1u);
}
