// Puts the agents in the order of their place, by blocks of 8 cells. Neighbours in the box are then neighbours in
// memory, and the reads of the volume become about twice as fast. The picture does not change.
// The first agents keep their number: they show as single points (dust.wgsl), and a point must not jump.

struct Agent {
  p: vec3f,
  heading: u32,
}

@group(0) @binding(1) var<storage, read> agents: array<Agent>;
@group(0) @binding(2) var<storage, read_write> bins: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> sorted: array<Agent>;
@group(0) @binding(4) var<storage, read_write> starts: array<u32>; // the same buffer as `bins`

fn bin_of(p: vec3f) -> u32 {
  let side = u32(F.n) / 8u;
  let b = min(vec3u(p / 8.0), vec3u(side - 1u));
  return (b.z * side + b.y) * side + b.x;
}
fn fixed() -> u32 {
  return arrayLength(&agents) / GRAIN;
}

@compute @workgroup_size(64)
fn count(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < fixed() || id.x >= arrayLength(&agents)) { return; }
  atomicAdd(&bins[bin_of(agents[id.x].p)], 1u);
}

// `bins` holds the count of every block and, behind them, the sums of rows of 128 blocks.
const ROW = 128u;
fn blocks() -> u32 {
  let side = u32(F.n) / 8u;
  return side * side * side;
}

/** Inside each row: from the counts to the first places. */
@compute @workgroup_size(16)
fn rows(@builtin(global_invocation_id) id: vec3u) {
  if (id.x * ROW >= blocks()) { return; }
  var sum = 0u;
  for (var i = id.x * ROW; i < min((id.x + 1u) * ROW, blocks()); i++) {
    let c = starts[i];
    starts[i] = sum;
    sum += c;
  }
  starts[blocks() + id.x] = sum;
}

/** The first place of each row. */
@compute @workgroup_size(1)
fn total() {
  var sum = 0u;
  for (var i = blocks(); i < arrayLength(&starts); i++) {
    let c = starts[i];
    starts[i] = sum;
    sum += c;
  }
}

@compute @workgroup_size(64)
fn place(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&agents)) { return; }
  let agent = agents[i];
  if (i < fixed()) {
    sorted[i] = agent;
    return;
  }
  let b = bin_of(agent.p);
  sorted[fixed() + atomicLoad(&bins[blocks() + b / ROW]) + atomicAdd(&bins[b], 1u)] = agent;
}
