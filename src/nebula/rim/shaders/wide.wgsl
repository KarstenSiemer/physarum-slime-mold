// The wide density, for shade and for the camera, and how far a ray may jump. One cell stands for 4 x 4 x 4 cells.
// x the wide density, y the same one step before, z what is empty: 0 when
// something shines in the block, 1 when the block is empty, 2 when the 26 blocks around it are empty too.

@group(0) @binding(0) var blocks: texture_3d<f32>;
@group(0) @binding(1) var old: texture_3d<f32>;
@group(0) @binding(2) var next: texture_storage_3d<rgba16float, write>;
@group(0) @binding(3) var smp: sampler;
/** From this trail on a ray stops for a block; a little under the least that shines. */
override LEAST = 0.15;

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(blocks).x;
  // Weights 1 6 15 20 15 6 1 along each axis, in 4 linear reads.
  let at = vec3f(id) + 0.5;
  var offset = array<f32, 4>(-2.142857, -0.6, 0.6, 2.142857);
  var weight = array<f32, 4>(0.109375, 0.390625, 0.390625, 0.109375);
  var sum = 0.0;
  for (var k = 0u; k < 64u; k++) {
    let o = vec3u(k & 3u, (k >> 2u) & 3u, k >> 4u);
    let p = (at + vec3f(offset[o.x], offset[o.y], offset[o.z])) / f32(n);
    sum += textureSampleLevel(blocks, smp, p, 0.0).x * weight[o.x] * weight[o.y] * weight[o.z];
  }
  var most = 0.0;
  for (var k = 0u; k < 27u; k++) {
    let o = vec3u(k % 3u, (k / 3u) % 3u, k / 9u);
    most = max(most, textureLoad(blocks, (id + o + n - 1u) % n, 0).y);
  }
  var empty = f32(textureLoad(blocks, id, 0).y <= LEAST);
  if (most <= LEAST) { empty = 2.0; }
  textureStore(next, id, vec4f(sum, textureLoad(old, id, 0).x, empty, 0.0));
}
