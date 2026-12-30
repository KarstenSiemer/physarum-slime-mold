// The style Agents only with one agent per cell: each agent as a long exposure of its last places. Display only.
// Mirrors ../../shaders/agent-light.wgsl, where the comments stand. programs.ts compiles one program per PASS:
//   0 the memory of places, 1 the points of the crowd, 2 the lines and dots, 3 one axis of a blur, 4 the light of the
//   crowd.
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;

#if PASS == 0

// After a step: the place of each agent into one layer of the memory. The traces run only with one agent per cell
// (exposure-trace.ts traceOn()), where WebGL2 never moves agents between slots, so the slot is the id. The layer before lies in the other texture (exposure-trace.ts traceLayers()).
uniform sampler2D agentsIn;  // x, y, heading, bits (common.glsl)
uniform usampler2D before;   // the texture that holds the layer before
uniform int slots;
uniform int agentWidth;
uniform int rowsHere;        // the first row of the layer that this pass writes
uniform int rowsBefore;      // and of the layer before, in its texture
uniform int places;          // K, or with `fill` the places that an agent counts as resting here for
uniform int fill;            // 1: the memory starts anew with the present place
uniform int periodic;
uniform vec2 grid;
uniform float reach;

out uvec2 result;

const float PLACE_UNIT = 1024.0; // exposure-trace.ts
const uint ALIVE = 4u;           // common.glsl

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy) - ivec2(0, rowsHere);
  result = uvec2(0u);
  if (t.y * agentWidth + t.x >= slots) return;
  vec4 a = texelFetch(agentsIn, t, 0);
  uint bits = uint(a.w + 0.5);
  uvec2 here = uvec2(max(a.xy, vec2(0.0)) * PLACE_UNIT) << 8u;
  uint count = 0u;
  if ((bits & ALIVE) != 0u) {
    count = uint(places);
    if (fill == 0) {
      count = 1u;
      uvec2 last = texelFetch(before, t + ivec2(0, rowsBefore), 0).xy;
      uint held = last.x & 0xffu;
      vec2 way = (vec2(here >> 8u) - vec2(last >> 8u)) / PLACE_UNIT;
      if (periodic != 0) way -= grid * floor(way / grid + 0.5);
      if (held > 0u && length(way) < reach) count = min(held + 1u, uint(places));
    }
  }
  result = uvec2(here.x | count, here.y | (bits & 3u));
}

#elif PASS == 1

flat in vec4 value;
out vec4 result;

void main() { result = value; }

#elif PASS == 3

// One axis of a Gaussian blur over the cells.
uniform sampler2D source;
uniform int axis;     // 0 along x, 1 along y
uniform float sigma;  // cells
uniform int periodic;

out vec4 result;

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  ivec2 size = textureSize(source, 0);
  int n = int(ceil(3.0 * sigma));
  vec4 sum = vec4(0.0);
  float weight = 0.0;
  for (int k = -n; k <= n; k++) {
    float x = float(k) / sigma;
    float w = exp(-0.5 * x * x);
    weight += w;
    ivec2 q = c + (axis == 1 ? ivec2(0, k) : ivec2(k, 0));
    // A grid is wider than the kernel, so one period is enough.
    if (periodic != 0) q = ivec2(q.x < 0 ? q.x + size.x : q.x >= size.x ? q.x - size.x : q.x,
                                 q.y < 0 ? q.y + size.y : q.y >= size.y ? q.y - size.y : q.y);
    if (any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, size))) continue;
    sum += w * texelFetch(source, q, 0);
  }
  result = sum / weight;
}

#else

// std140 = the layout of `struct Light` in agent-light.wgsl (see agent-light.vert).
layout(std140) uniform Light {
  vec2 canvas;
  vec2 center;
  vec2 grid;
  float px;
  uint periodic;
  uint slots;
  uint places;
  uint layers;
  uint head;
  uint parts;
  uint span;
  uint group;
  uint unused;
  vec4 width;
  vec4 gain;
  vec4 tone;
  vec4 weights[4];
} L;

uniform sampler2D nearMap; // D, a lane per strain; bilinear, repeats on the periodic grid
#if PASS == 4
uniform sampler2D fineMap; // N
#endif

out vec4 result;

// The grid position, as a share of the grid, at a pixel of the canvas counted from the top left.
vec2 mapAt(vec2 pixel) { return ((pixel - 0.5 * L.canvas) / L.px + L.center) / L.grid; }
vec2 pixelAt() { return vec2(gl_FragCoord.x, L.canvas.y - gl_FragCoord.y); }

#if PASS == 4

// The light of the crowd. Zoomed out a pixel takes the mean of up to 4 × 4 samples, so no cell is skipped.
void main() {
  // A periodic arena lies in the target once, around the centre of the view (lightAt() in render.frag).
  if (L.periodic != 0u) {
    vec2 side = max(floor(L.grid * L.px + 0.5), vec2(1.0));
    result = vec4(0.0);
    if (any(notEqual(floor((gl_FragCoord.xy - 0.5 * L.canvas) / side + 0.5), vec2(0.0)))) return;
  }
  int taps = clamp(int(ceil(0.5 / L.px)), 1, 4);
  vec4 n = vec4(0.0);
  vec4 d = vec4(0.0);
  for (int b = 0; b < taps; b++) {
    for (int a = 0; a < taps; a++) {
      vec2 at = mapAt(pixelAt() + (vec2(float(a), float(b)) + 0.5) / float(taps) - 0.5);
      n += textureLod(fineMap, at, 0.0);
      d += textureLod(nearMap, at, 0.0);
    }
  }
  n /= float(taps * taps);
  d /= float(taps * taps);
  vec4 n2 = n * n;
  vec4 d2 = d * d;
  vec4 d4 = d2 * d2;
  result = L.tone.x * n2 + L.tone.y * n2 * n2 + L.tone.z * d4 * d4 * d2;
}

#else

flat in vec4 line;
flat in vec4 shape;
flat in int strain;
flat in float edge; // the light at 3 sigma, taken off

const float EDGE = 0.011108997; // a Gaussian at 3 sigma

// erf by Abramowitz and Stegun 7.1.28, within 3e-7.
float erf(float v) {
  float x = min(abs(v), 4.0);
  float p = 1.0 + x * (0.0705230784 + x * (0.0422820123 + x * (0.0092705272 + x * (0.0001520143 +
            x * (0.0002765672 + x * 0.0000430638)))));
  float p2 = p * p;
  float p4 = p2 * p2;
  float p8 = p4 * p4;
  return sign(v) * (1.0 - 1.0 / (p8 * p8));
}

// A round Gaussian spot, smeared evenly along the way of its agent (smear() in exposure-trace.ts): its whole light is
// the same at every length, and it ends at 0 at the edge of the quad. The crowd at the pixel lifts a line and dims a dot.
void main() {
  float len = shape.x;
  float sigma = shape.y;
  // Pixels along the way and beside it, from the pixel itself (agent-light.wgsl pieceFs).
  vec2 d0 = pixelAt() - line.xy;
  vec2 way = vec2(dot(d0, line.zw), dot(d0, vec2(-line.w, line.z)));
  float across = exp(-0.5 * way.y * way.y / (sigma * sigma));
  float along = 0.0;
  if (len < 0.05) {
    along = exp(-0.5 * way.x * way.x / (sigma * sigma));
  } else {
    float g = 0.70710678 / sigma;
    along = sigma * 1.2533141 / len * (erf(way.x * g) - erf((way.x - len) * g));
  }
  float light = max(across - EDGE, 0.0) * max(along - edge, 0.0) / ((1.0 - EDGE) * (1.0 - EDGE));
  float d = textureLod(nearMap, mapAt(pixelAt()), 0.0)[strain];
  float e = d / L.gain.w;
  float e2 = e * e;
  float lift = L.gain.y + L.gain.z * d * d / (1.0 + e2 * e2 * e2);
  float gain = shape.w > 0.5 ? L.gain.x * (1.0 - 0.5 * d) : lift;
  vec4 lane = vec4(equal(ivec4(0, 1, 2, 3), ivec4(strain)));
  result = lane * (gain * shape.z * light);
}

#endif
#endif
