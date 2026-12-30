// Puts the agents in the order of their place, by blocks of 8 cells. Neighbours in the box are then neighbours in
// memory, and the reads of the volume are faster. Nothing else changes: an agent draws its chance from its place.

@group(0) @binding(0) var<uniform> S: Step;
@group(0) @binding(1) var<storage, read> agents: array<Agent>;
@group(0) @binding(2) var<storage, read_write> bins: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> sorted: array<Agent>;
@group(0) @binding(4) var<storage, read_write> starts: array<u32>; // the same buffer as `bins`

fn bin_of(p: vec3f) -> u32 {
  let side = S.n / 8u;
  let b = min(vec3u(p / 8.0), vec3u(side - 1u));
  return (b.z * side + b.y) * side + b.x;
}

@compute @workgroup_size(256)
fn count(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < S.agents) { atomicAdd(&bins[bin_of(agents[id.x].p)], 1u); }
}

// `bins` holds the count of every block and, behind them, the sums of rows of 128 blocks.
const ROW = 128u;
fn blocks() -> u32 {
  let side = S.n / 8u;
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

@compute @workgroup_size(256)
fn place(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= S.agents) { return; }
  let agent = agents[id.x];
  let b = bin_of(agent.p);
  sorted[atomicLoad(&bins[blocks() + b / ROW]) + atomicAdd(&bins[b], 1u)] = agent;
}
