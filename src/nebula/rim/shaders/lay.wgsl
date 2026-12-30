// The trail of the next step: the agents lay theirs, it spreads to the neighbours (1 : 4 : 1 along each axis) and fades.
// The volume holds x the trail, y the shown trail, z the shown trail one step before, w the slow mean of the trail.
// A second result is coarse: the mean and the largest shown trail of each block of 4 x 4 x 4 cells.

@group(0) @binding(0) var<uniform> S: Step;
@group(0) @binding(1) var<storage, read> marks: array<u32>;
@group(0) @binding(2) var old: texture_3d<f32>;
@group(0) @binding(3) var next: texture_storage_3d<rgba16float, write>;
@group(0) @binding(4) var blocks: texture_storage_3d<rgba16float, write>;

// 8 x 8 x 4 cells and one more all around.
var<workgroup> around: array<f32, 600>;
var<workgroup> shown: array<vec2f, 256>;

/** Trail that the agents of a cell lay. A crowd lays less for each agent: the root of their number, at most of `crowd`. */
fn laid(i: u32) -> f32 {
  let count = f32((marks[i >> 1u] >> ((i & 1u) * 16u)) & 65535u);
  return S.deposit * sqrt(min(count, S.crowd));
}

fn row(i: u32) -> f32 {
  return around[i - 1u] + 4.0 * around[i] + around[i + 1u];
}

@compute @workgroup_size(8, 8, 4)
fn main(
  @builtin(workgroup_id) group: vec3u,
  @builtin(local_invocation_id) local: vec3u,
  @builtin(local_invocation_index) index: u32,
) {
  let n = S.n;
  let corner = group * vec3u(8u, 8u, 4u) + n - 1u;
  for (var i = index; i < 600u; i += 256u) {
    let c = (corner + vec3u(i % 10u, (i / 10u) % 10u, i / 100u)) % n;
    around[i] = textureLoad(old, c, 0).x + laid((c.z * n + c.y) * n + c.x);
  }
  workgroupBarrier();
  let m = ((local.z + 1u) * 10u + local.y + 1u) * 10u + local.x + 1u;
  // Four middles along each axis against one of both neighbours.
  let flat = row(m) * 16.0
    + (row(m - 10u) + row(m + 10u) + row(m - 100u) + row(m + 100u)) * 4.0
    + row(m - 110u) + row(m - 90u) + row(m + 90u) + row(m + 110u);
  var t = S.keep * flat / 216.0;
  if (t < 1e-4) { t = 0.0; }
  let c = group * vec3u(8u, 8u, 4u) + local;
  let before = textureLoad(old, c, 0);
  let show = mix(before.y, t, S.shown);
  textureStore(next, c, vec4f(t, show, before.y, mix(before.w, t, S.slow)));
  shown[index] = vec2f(show, max(show, before.y));
  workgroupBarrier();
  if (index >= 4u) { return; }
  var mean = 0.0;
  var most = 0.0;
  let first = vec3u((index & 1u) * 4u, (index >> 1u) * 4u, 0u);
  for (var k = 0u; k < 64u; k++) {
    let o = first + vec3u(k & 3u, (k >> 2u) & 3u, k >> 4u);
    let s = shown[(o.z * 8u + o.y) * 8u + o.x];
    mean += s.x;
    most = max(most, s.y);
  }
  textureStore(blocks, vec3u(group.x * 2u + (index & 1u), group.y * 2u + (index >> 1u), group.z), vec4f(mean / 64.0, most, 0.0, 0.0));
}
