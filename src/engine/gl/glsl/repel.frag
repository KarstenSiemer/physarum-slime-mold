// The repellent of slime (ADR 0134), after common.glsl and amount.glsl. Mirrors ../../shaders/repel.wgsl: once per step,
// after the diffusion and before the stamps of the slime, the mean of the open cells around the cell, less DECAY, in whole
// grains, and P.slime.y grains from a cell with slime.

uniform sampler2D fieldIn;
uniform sampler2D env;
uniform highp usampler2D stamps; // of the slime, slime.frag

out vec4 result;

const float DECAY = 0.01;
const float GRAIN = 4096.0;

// Whether the cell q (cellXY()) is a cell of the arena and no wall.
bool openAt(ivec2 q) { return q.x >= 0 && !isWall(texelFetch(env, q, 0)); }

bool wound(ivec2 q) {
  return P.tool.w == 2.0 && P.tool2.z == 0.0 && toolDistance(vec2(q) + 0.5, P.tool.xy) < P.tool.z;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float v = 0.0;
  if (openAt(cellXY(p))) {
    float sum = 0.0;
    float open = 0.0;
    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        ivec2 q = cellXY(p + ivec2(dx, dy));
        if (!openAt(q)) continue;
        open += 1.0;
        if (!wound(q)) sum += texelFetch(fieldIn, q, 0).x;
      }
    }
    v = floor(sum * ((1.0 - DECAY) / open) * GRAIN + 0.5) / GRAIN;
    if (hasSlime(texelFetch(stamps, p, 0).r) && !wound(p)) v += float(P.slime.y) / GRAIN;
  }
  result = vec4(v, 0.0, 0.0, 1.0);
}
