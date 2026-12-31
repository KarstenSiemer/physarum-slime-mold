// A square for each block of 8 × 8 cells at work, for PASS 8 and PASS 10 of flow.frag (ADR 0143): an instance per block and
// a strip of 4 corners. A block at rest gives an empty square, so no fragment runs there, and its cells keep what they hold.
precision highp usampler2D;
uniform usampler2D blocks; // PASS 7 of flow.frag: 1 while a block works, 2 in the step in which it stops
uniform int stopping; // 1: also the blocks that stop

void main() {
  ivec2 n = textureSize(blocks, 0);
  ivec2 b = ivec2(gl_InstanceID % n.x, gl_InstanceID / n.x);
  uint state = texelFetch(blocks, b, 0).r;
  bool drawn = state == 1u || (state == 2u && stopping == 1);
  ivec2 corner = drawn ? b + ivec2(gl_VertexID & 1, gl_VertexID >> 1) : ivec2(0);
  gl_Position = vec4(vec2(min(8 * corner, ivec2(W(), H()))) / vec2(W(), H()) * 2.0 - 1.0, 0.0, 1.0);
}
