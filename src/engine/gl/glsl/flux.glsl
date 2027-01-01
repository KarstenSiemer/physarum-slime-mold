// The flux of an edge as the solver of the joined rules stores it (ADR 0143): the 4 lanes in 3 words, with the bits of
// ../../shaders/flux.wgsl, where the form is described. programs.ts puts it before flow.frag and tubes.frag with JOINED.
//
// The flux of a strain is a texture with 3 layers. Layer k holds the 3 words of the own edge k of the cell in xyz: 0 east, 1 south,
// 2 south-east. The w of layer k is word k of the edge 3, south-west. So the solver reads most edges with one texel (ADR 0150).
// A flux above 0 leaves the cell.
precision highp usampler2DArray;

// The exponent that the store keeps for the largest lane, 0 for a flux that it stores as 0: below 2^-67.
uint exponentF(vec4 v) {
  vec4 a = abs(v);
  uint e = floatBitsToUint(max(max(a.x, a.y), max(a.z, a.w))) >> 23u;
  return e < 60u ? 0u : e;
}
// The lanes as whole numbers of units of the store.
ivec4 unitsF(vec4 v, uint e) {
  return clamp(ivec4(roundEven(v * uintBitsToFloat((274u - e) << 23u))), ivec4(-0x1fffff), ivec4(0x1fffff));
}

uvec3 packF(vec4 v) {
  uint e = exponentF(v);
  if (e == 0u) return uvec3(0u);
  uvec4 i = uvec4(unitsF(v, e)) & 0x3fffffu;
  return uvec3(i.x | (i.w << 22u), i.y | ((i.w >> 10u) << 22u), i.z | ((i.w >> 20u) << 22u) | (e << 24u));
}

vec4 unpackF(uvec3 w) {
  uint e = w.z >> 24u;
  if (e == 0u) return vec4(0.0);
  uint last = (w.x >> 22u) | ((w.y >> 22u) << 10u) | (((w.z >> 22u) & 3u) << 20u);
  return vec4(ivec4(uvec4(w, last) << 10u) >> 10) * uintBitsToFloat((e - 20u) << 23u);
}

// unpackF(packF(v)) without the words: what the store gives back.
vec4 storedF(vec4 v) {
  uint e = exponentF(v);
  if (e == 0u) return vec4(0.0);
  return vec4(unitsF(v, e)) * uintBitsToFloat((e - 20u) << 23u);
}

// The stored words of the own edge k of the cell at q.
uvec3 fluxWords(usampler2DArray flux, ivec2 q, int k) {
  if (k < 3) return texelFetch(flux, ivec3(q, k), 0).xyz;
  return uvec3(texelFetch(flux, ivec3(q, 0), 0).w, texelFetch(flux, ivec3(q, 1), 0).w, texelFetch(flux, ivec3(q, 2), 0).w);
}

// The tube body in the lane y of the flow memory (bodyOf in ../../shaders/flux.wgsl).
float bodyOf(float y) { return y - 2.0 * floor(y * 0.5); }
