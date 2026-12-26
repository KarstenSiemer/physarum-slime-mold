// The repellent of slime (ADR 0134, repel.ts), for the extended model while Slime repels is above 0. After common.wgsl and
// amount.wgsl. gl/glsl/repel.frag mirrors it, and repel-reference.ts is the CPU copy.
//
// `repel` runs once per step, after the diffusion and before the stamps of the slime: so it reads the slime as the step
// before left it. The field spreads by the mean of the 9 cells around a cell, once per step whatever Diffusion passes and
// Step order say, and it loses DECAY of itself. Then every cell with slime, also under plasm, adds P.slime.y grains.
// - A wall and a cell outside the arena hold no repellent, and the mean counts only the open cells. So nothing is lost at
//   a wall or at the rim: a substance in the agar does not leave it.
// - Every value is a whole number of 1 / GRAIN, so a field that is even stays even to the last bit (repel.ts).
// - The wound of a held cut holds none, as it holds no scent (diffuse.wgsl).

@group(0) @binding(1) var fieldIn: texture_2d<f32>;
@group(0) @binding(2) var fieldOut: texture_storage_2d<r32float, write>;
@group(0) @binding(3) var<storage, read> env: array<u32>;
@group(0) @binding(4) var<storage, read> stamps: array<u32>; // of the slime, slime.wgsl

const DECAY = 0.01;
const GRAIN = 4096.0;

// Whether the cell with the index c (cellAt()) is a cell of the arena and no wall.
fn openAt(c: i32) -> bool { return c >= 0 && !isWall(env[c]); }

fn wound(q: vec2i) -> bool {
  return P.tool.w == 2.0 && P.tool2.z == 0.0 && toolDistance(vec2f(q) + 0.5, P.tool.xy) < P.tool.z;
}

@compute @workgroup_size(8, 8)
fn repel(@builtin(global_invocation_id) gid: vec3u) {
  let p = vec2i(gid.xy);
  if (p.x >= i32(W()) || p.y >= i32(H())) { return; }
  let c = cellAt(p);
  var v = 0.0;
  if (openAt(c)) {
    var sum = 0.0;
    var open = 0.0;
    for (var dy = -1; dy <= 1; dy++) {
      for (var dx = -1; dx <= 1; dx++) {
        let q = cellXY(p + vec2i(dx, dy));
        if (!openAt(indexOf(q))) { continue; }
        open += 1.0;
        if (!wound(q)) { sum += textureLoad(fieldIn, q, 0).x; }
      }
    }
    v = floor(sum * ((1.0 - DECAY) / open) * GRAIN + 0.5) / GRAIN;
    if (hasSlime(stamps[c]) && !wound(p)) { v += f32(P.slime.y) / GRAIN; }
  }
  textureStore(fieldOut, p, vec4f(v, 0.0, 0.0, 0.0));
}
