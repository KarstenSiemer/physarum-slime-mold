// The flux of an edge as the solver of the joined rules stores it (ADR 0143): the 4 lanes in 3 words. Prepended to flow.wgsl
// and tubes.wgsl with their lines of JOINED. flux.ts packedFlux() and unpackedFlux() compute the same bits.
//
// 22 bits per lane, a whole number of units of 2^-21 of the next power of two above the largest lane. The top 8 bits of the
// last word hold the exponent of that power. Half floats are not enough: they have 11 bits, so at a flux of 24 the smallest
// step is 0.016. That kept the pressure of thick tubes swinging and idle tubes open.

// The 4 own edges of a cell: east, south, south-east, south-west. A flux above 0 leaves the cell.
struct Edges { e: array<array<u32, 3>, 4> }

fn packF(v: vec4f) -> array<u32, 3> {
  let most = max(max(abs(v.x), abs(v.y)), max(abs(v.z), abs(v.w)));
  let e = bitcast<u32>(most) >> 23u;
  // Below 2^-67 the flux is 0.
  if (e < 60u) { return array<u32, 3>(); }
  let steps = clamp(vec4i(round(v * bitcast<f32>((274u - e) << 23u))), vec4i(-0x1fffff), vec4i(0x1fffff));
  let i = vec4u(steps) & vec4u(0x3fffffu);
  return array<u32, 3>(i.x | (i.w << 22u), i.y | ((i.w >> 10u) << 22u), i.z | ((i.w >> 20u) << 22u) | (e << 24u));
}

fn unpackF(w: array<u32, 3>) -> vec4f {
  let e = w[2] >> 24u;
  if (e == 0u) { return vec4f(0.0); }
  let last = (w[0] >> 22u) | ((w[1] >> 22u) << 10u) | (((w[2] >> 22u) & 3u) << 20u);
  return vec4f(vec4i(vec4u(w[0], w[1], w[2], last) << vec4u(10u)) >> vec4u(10u)) * bitcast<f32>((e - 20u) << 23u);
}

// The tube body in the lane y of the flow memory: with the joined rules y holds body + 2 · ticks, the ticks the age of the wall
// (joined.ts bodyOf()).
fn bodyOf(y: f32) -> f32 { return y - 2.0 * floor(y * 0.5); }
