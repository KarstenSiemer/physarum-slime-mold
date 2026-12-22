// Gel height field, one texel per cell plus a one-cell border, rendered before the main pass
// (gl/backend.ts). Mirrors `heightField` in ../../shaders/render.wgsl: the summed trail above the
// black level times the exposure (levelAt), without the looks of ADR 0113 an affine function of the trail, so
// filtering it equals filtering the trail first. Clamped to keep fp16 finite. In collision mode occupied food cells raise it by up
// to PRESENCE, weighted by the spline of render.frag at the cell centre. A wall cell takes the mean of
// its neighbours outside walls, and of the 5 × 5 cells if it has none (see besideWall in render.wgsl). Prepended
// with view.glsl.

// The height of cell c: each strain times its factor of Balance strains first, then the black level off, with Detail
// from agents and Gel depth (levelAt in render.wgsl, ADR 0113).
float levelAt(ivec2 c) {
  vec4 t = trailAt(c) * V.gains;
  float y = (t.x + t.y + t.z + t.w - V.fx.y) * V.exposure;
  if (V.look.x > 0.0) y = mix(y, meanSmooth(c) * V.look.y, V.look.x);
  return y * V.look.z;
}

#if ENV
float besideWall(ivec2 c, float y) {
  for (int r = 1; r <= 2; r++) {
    float sum = 0.0;
    float n = 0.0;
    for (int j = -r; j <= r; j++) {
      for (int i = -r; i <= r; i++) {
        ivec2 k = c + ivec2(i, j);
        if (cellXY(k).x < 0 || shapeAt(k).r >= 0.5) continue;
        sum += levelAt(k);
        n += 1.0;
      }
    }
    if (n > 0.0) return sum / n;
  }
  return y;
}
#endif

void main() {
  ivec2 c = ivec2(floor(gl_FragCoord.xy)) - 1;
  float y = levelAt(c);
#if ENV
  if (V.frame.z != 0u) {
    vec4 own = shapeAt(c);
    if (own.r >= 0.5 && cellXY(c).x >= 0) y = besideWall(c, y);
    // A food byte of 0 lies SHAPE_RANGE cells outside the food, so no cell of the 3 × 3 holds food.
    if (V.frame.w != 0u && own.g > 0.0) {
      const vec3 b = vec3(0.125, 0.75, 0.125); // the spline of render.frag at a cell centre
      float w = 0.0;
      for (int j = 0; j < 3; j++) {
        for (int i = 0; i < 3; i++) {
          ivec2 n = c + ivec2(i - 1, j - 1);
          w += b[i] * b[j] * presenceWeight(cellXY(n), (shapeAt(n).g - 0.5) * 2.0 * SHAPE_RANGE);
        }
      }
      y = mix(y, max(y, 0.0), w) + PRESENCE * w;
    }
  }
#endif
  result = vec4(clamp(y, -6e4, 6e4), 0.0, 0.0, 1.0);
}
