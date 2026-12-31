// Gel height field, one texel per cell plus a one-cell border, rendered before the main pass
// (gl/backend.ts). Mirrors `heightField` in ../../shaders/render.wgsl: the summed trail above the
// black level times the exposure (levelAt), an affine function of the trail, so filtering it equals
// filtering the trail first. Clamped to keep fp16 finite. In collision mode occupied food cells raise it by up
// to PRESENCE, weighted by the spline of render.frag at the cell centre. A wall cell takes the mean of
// its neighbours outside walls, and of the 5 × 5 cells if it has none (see besideWall in render.wgsl). Prepended
// with view.glsl.

// The trail of cell c: each strain times its factor of Balance strains first, then the black level off (sumAt in
// render.wgsl, ADR 0113).
float sumAt(ivec2 c) {
  vec4 t = trailAt(c) * V.gains;
  return (t.x + t.y + t.z + t.w - V.fx.y) * V.exposure;
}

// ---- Fine traces (ADR 0116, see render.wgsl) ----
const float TRACE_GAIN = 8.0;              // the lift of the thinnest line is 1 plus this
const float TRACE_THIN = 0.1;              // the trail (sumAt) at which half of the lift is left
const vec2 TRACE_SIDES = vec2(1.2, 2.2);   // the ratios of the trail of a line to that beside it
const vec2 TRACE_ALONG = vec2(0.2, 0.4);   // the shares of its trail along it, on both sides

const ivec2 TRACE_DIRS[8] = ivec2[8](ivec2(1, 0), ivec2(1, 1), ivec2(0, 1), ivec2(-1, 1),
                                     ivec2(-1, 0), ivec2(-1, -1), ivec2(0, -1), ivec2(1, -1));

float traceLift(ivec2 c, float x) {
  if (V.look.z <= 0.0 || x <= 1e-5) return 1.0;
  float far[8];
  float mean[8];
  for (int d = 0; d < 8; d++) {
    ivec2 r = d % 2 == 1 ? ivec2(1, 3) : ivec2(2, 4);
    far[d] = max(sumAt(c + TRACE_DIRS[d] * r.y), 0.0);
    mean[d] = 0.5 * (max(sumAt(c + TRACE_DIRS[d] * r.x), 0.0) + far[d]);
  }
  float line = 0.0;
  for (int d = 0; d < 4; d++) {
    float beside = max(far[d + 2], far[(d + 6) % 8]);
    float along = min(mean[d], mean[d + 4]);
    line = max(line, smoothstep(TRACE_SIDES.x, TRACE_SIDES.y, x / max(beside, 1e-6)) *
                     smoothstep(TRACE_ALONG.x, TRACE_ALONG.y, along / x));
  }
  float u = x / TRACE_THIN;
  return 1.0 + TRACE_GAIN * V.look.z * line / (1.0 + u * u);
}

// The height of the gel at cell c: its trail, lifted by Fine traces, times Gel depth.
float levelAt(ivec2 c) {
  float x = sumAt(c);
  return x * traceLift(c, x) * V.look.x;
}

// ---- The whole net (ADR 0145, see render.wgsl) ----
const vec2 NET_EDGE = vec2(0.5, 4.0); // a line begins and is whole at these numbers of marks
const float NET_VALLEY = 2.0;         // how much deeper a cell below the mean of the 3 × 3 cells around it gets

vec4 strandAt(ivec2 c) { return max(trailAt(c) * V.gains, vec4(0.0)); }

// What the picture draws of each strain in cell c, times the exposure.
vec4 netAt(ivec2 c) {
  vec4 t = strandAt(c);
  if (all(lessThanEqual(t * (1.0 + V.net.w), NET_EDGE.x * V.marks))) return vec4(0.0);
  vec4 sum = t;
  for (int k = 0; k < 9; k++) {
    if (k != 4) sum += strandAt(c + ivec2(k % 3 - 1, k / 3 - 1));
  }
  vec4 d = t - sum / 9.0;
  vec4 x = max(t + mix(vec4(V.net.w), vec4(NET_VALLEY), lessThan(d, vec4(0.0))) * d, vec4(0.0));
  vec4 edge = smoothstep(vec4(NET_EDGE.x), vec4(NET_EDGE.y), x / V.marks);
  vec4 y = edge * (V.net.z + (1.0 - V.net.z) * x / V.net.y) * V.net.y * V.exposure;
  return y * y / max(y.x + y.y + y.z + y.w, 1e-6);
}

// With Fine traces the glow reads the factor of each cell here, in place of a height (ADR 0116). With the whole net the
// field holds what the picture draws of each strain, and their sum is the height.
vec4 fieldAt(ivec2 c) {
  if (V.net.x != 0.0) return netAt(c) * (V.style == 1u ? V.look.x : 1.0);
  return vec4(V.style == 0u ? traceLift(c, sumAt(c)) : levelAt(c), 0.0, 0.0, 0.0);
}

#if ENV
vec4 besideWall(ivec2 c, vec4 y) {
  for (int r = 1; r <= 2; r++) {
    vec4 sum = vec4(0.0);
    float n = 0.0;
    for (int j = -r; j <= r; j++) {
      for (int i = -r; i <= r; i++) {
        ivec2 k = c + ivec2(i, j);
        if (cellXY(k).x < 0 || shapeAt(k).r >= 0.5) continue;
        sum += fieldAt(k);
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
  vec4 y = fieldAt(c);
#if ENV
  if (V.frame.z != 0u) {
    vec4 own = shapeAt(c);
    if (own.r >= 0.5 && cellXY(c).x >= 0) y = besideWall(c, y);
    // A food byte of 0 lies SHAPE_RANGE cells outside the food, so no cell of the 3 × 3 holds food.
    if (V.style != 0u && V.frame.w != 0u && own.g > 0.0) {
      const vec3 b = vec3(0.125, 0.75, 0.125); // the spline of render.frag at a cell centre
      float w = 0.0;
      for (int j = 0; j < 3; j++) {
        for (int i = 0; i < 3; i++) {
          ivec2 n = c + ivec2(i - 1, j - 1);
          w += b[i] * b[j] * presenceWeight(cellXY(n), (shapeAt(n).g - 0.5) * 2.0 * SHAPE_RANGE);
        }
      }
      y.x = mix(y.x, max(y.x, 0.0), w) + PRESENCE * w;
    }
  }
#endif
  result = clamp(y, vec4(-6e4), vec4(6e4));
}
