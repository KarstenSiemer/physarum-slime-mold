// The flux of an edge as the solver of the joined rules stores it (ADR 0143): the 4 lanes in 3 words, with the bits of
// ../../shaders/flux.wgsl, where the form is described. programs.ts puts it before flow.frag and tubes.frag with JOINED.
//
// The flux of a strain is a texture with 3 layers. Lane k of layer w is word w of the own edge k of the cell: east, south,
// south-east, south-west. A flux above 0 leaves the cell.
precision highp usampler2DArray;

uvec3 packF(vec4 v) {
  vec4 a = abs(v);
  uint e = floatBitsToUint(max(max(a.x, a.y), max(a.z, a.w))) >> 23u;
  // Below 2^-67 the flux is 0.
  if (e < 60u) return uvec3(0u);
  ivec4 steps = clamp(ivec4(roundEven(v * uintBitsToFloat((274u - e) << 23u))), ivec4(-0x1fffff), ivec4(0x1fffff));
  uvec4 i = uvec4(steps) & 0x3fffffu;
  return uvec3(i.x | (i.w << 22u), i.y | ((i.w >> 10u) << 22u), i.z | ((i.w >> 20u) << 22u) | (e << 24u));
}

vec4 unpackF(uvec3 w) {
  uint e = w.z >> 24u;
  if (e == 0u) return vec4(0.0);
  uint last = (w.x >> 22u) | ((w.y >> 22u) << 10u) | (((w.z >> 22u) & 3u) << 20u);
  return vec4(ivec4(uvec4(w, last) << 10u) >> 10) * uintBitsToFloat((e - 20u) << 23u);
}

// The stored words of the own edge k of the cell at q.
uvec3 fluxWords(usampler2DArray flux, ivec2 q, int k) {
  return uvec3(
    texelFetch(flux, ivec3(q, 0), 0)[k],
    texelFetch(flux, ivec3(q, 1), 0)[k],
    texelFetch(flux, ivec3(q, 2), 0)[k]
  );
}

// The tube body in the lane y of the flow memory (bodyOf in ../../shaders/flux.wgsl).
float bodyOf(float y) { return y - 2.0 * floor(y * 0.5); }
