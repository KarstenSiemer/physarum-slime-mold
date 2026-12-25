// The rules of Closed rim in three dimensions. Many agents share a cell. `reference.ts` is the copy on the processor.
// The random numbers come from the agent itself (its place and its heading) and from the step. So the order of the
// agents in the buffer changes nothing, and the same seed gives the same run on the same graphics card.

@group(0) @binding(0) var<uniform> S: Step;
@group(0) @binding(1) var<storage, read_write> agents: array<Agent>;
@group(0) @binding(2) var<storage, read_write> marks: array<atomic<u32>>; // two cells in a word
@group(0) @binding(3) var trail: texture_3d<f32>;

fn wrap(p: vec3f) -> vec3f {
  let n = f32(S.n);
  let q = p - n * floor(p / n);
  return select(q, vec3f(0.0), q >= vec3f(n));
}
/** The cell of a place that lies at most one box outside. */
fn cell(p: vec3f) -> vec3i {
  let n = i32(S.n);
  var c = vec3i(floor(p));
  c = select(c, c + n, c < vec3i(0));
  return select(c, c - n, c >= vec3i(n));
}
fn at_cell(p: vec3f) -> f32 {
  return textureLoad(trail, cell(p), 0).x;
}
/** The trail near a place: the cell of a point that chance moves by up to half a cell. In the mean a linear read. */
fn near(p: vec3f, word: u32) -> f32 {
  let j = vec3f(vec3u(word, word >> 10u, word >> 20u) & vec3u(1023u)) + 0.5;
  return at_cell(p + j / 1024.0 - 0.5);
}

/**
 * A slow stream that carries all agents a little way. Without it the tubes pull themselves straight in time. It is a sum
 * of sines that repeats with the box, and nothing gathers in it: as much flows in as out everywhere (the ABC flow).
 */
fn stream(p: vec3f) -> vec3f {
  let q = S.wave * p.yzx + S.phase;
  let r = S.wave * p.zxy + S.phase.yzx;
  return S.drift * (sin(q) + cos(r));
}

fn mark(p: vec3f) {
  let c = vec3u(cell(p));
  let i = (c.z * S.n + c.y) * S.n + c.x;
  atomicAdd(&marks[i >> 1u], select(1u, 65536u, (i & 1u) == 1u));
}

/** The first ball. */
@compute @workgroup_size(256)
fn begin(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= S.agents) { return; }
  let a = unit3(pcg3(vec3u(id.x, S.seed, 1u)));
  let b = unit3(pcg3(vec3u(id.x, S.seed, 2u)));
  let p = vec3f(0.5 * f32(S.n)) + S.start * pow(a.z, 1.0 / 3.0) * sphere(a.xy);
  agents[id.x] = Agent(p, pack_heading(sphere(b.xy), 0u));
}

@compute @workgroup_size(256)
fn go(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= S.agents) { return; }
  let agent = agents[id.x];
  let p = agent.p;
  let own = pcg3(bitcast<vec3u>(p) ^ vec3u(agent.heading, 0u, S.step * 2654435769u));
  let a = unit3(pcg3(own + vec3u(1u, 0u, 0u)));
  let b = unit3(pcg3(own + vec3u(2u, 0u, 0u)));
  var flight = agent.heading >> 26u;
  var word = agent.heading;
  // Fly out: a crowded tube loses agents. They leave in a straight line and lay a fine thread.
  if (flight == 0u) {
    let t = at_cell(p);
    if (t > S.above && a.x < S.chance * (t / S.above - 1.0)) {
      flight = u32(ceil(S.flight * (0.5 + b.z)));
      word = pack_heading(sphere(a.yz), flight);
    }
  }
  if (flight > 0u) {
    let q = wrap(p + unpack_heading(word) + stream(p));
    agents[id.x] = Agent(q, word - (1u << 26u));
    mark(q);
    return;
  }

  var h = unpack_heading(word);
  let j1 = pcg3(own + vec3u(3u, 0u, 0u));
  let j2 = pcg3(own + vec3u(4u, 0u, 0u));
  let j3 = pcg3(own + vec3u(5u, 0u, 0u));
  let c = unit3(pcg3(own + vec3u(6u, 0u, 0u)));
  // On thick trail an agent looks far.
  let k = min(1.0, near(p + S.look * h, j1.x) / S.thick);
  let far = S.sensor + S.sensor_add * k * k * k;
  // Two directions across the heading (Duff and others 2017).
  let s = select(-1.0, 1.0, h.z >= 0.0);
  let q = -1.0 / (s + h.z);
  let m = h.x * h.y * q;
  let u = vec3f(1.0 + s * h.x * h.x * q, s * m, -s * h.x);
  let v = vec3f(m, s + h.y * h.y * q, -h.y);
  let front = near(p + far * h, j1.y);
  var jitter = array<u32, 6>(j1.z, j2.x, j2.y, j2.z, j3.x, j3.y);
  var best = -1.0;
  var side = vec3f(0.0);
  for (var i = 0u; i < 6u; i++) {
    let w = TAU * (c.x + f32(i) / 6.0);
    let across = cos(w) * u + sin(w) * v;
    let t = near(p + far * (S.sensor_turn.x * h + S.sensor_turn.y * across), jitter[i]);
    if (t > best) {
      best = t;
      side = across;
    }
  }
  if (best > front) { h = normalize(S.turn.x * h + S.turn.y * side); }
  if (c.y < S.random_turn) { h = sphere(b.xy); }
  // On thick trail it takes long steps.
  let fast = min(1.0, near(p + S.look * h, j3.z) / S.thick);
  let size = min(8.0, (S.step_size + S.step_add * fast) * (1.0 + S.noise * (2.0 * c.z - 1.0)));
  let to = wrap(p + size * h + stream(p));
  agents[id.x] = Agent(to, pack_heading(h, 0u));
  mark(to);
}
