// The points and the quads of the style Agents only with one agent per cell: each agent as a long exposure of its last
// places. Mirrors ../../shaders/agent-light.wgsl (crowdVs, pieceVs). programs.ts compiles one program per PASS:
//   1 the points of the crowd, 2 the quads of the lines and dots.
// The other passes of agent-light.frag draw a full screen (fullscreen.vert).
precision highp float;
precision highp int;
precision highp usampler2D;

// std140 = the layout of `struct Light` in agent-light.wgsl, filled by packLight() in exposure-trace.ts.
layout(std140) uniform Light {
  vec2 canvas;   // pixels of the target: the canvas, and more beside it (tracePad())
  vec2 center;   // grid position shown at the canvas centre, cells
  vec2 grid;     // cells
  float px;      // pixels per cell
  uint periodic; // 1: the grid is periodic
  uint slots;
  uint places;   // K
  uint layers;   // even
  uint head;     // the layer of the present places
  uint parts;    // straight parts of a line per step
  uint span;     // steps that one part covers zoomed out, else 1
  uint group;    // places in a row that share one point of the crowd
  uint unused;
  vec4 width;    // a line, its growth per place, the dot (pixels); the light of an agent zoomed out
  vec4 gain;     // the dot, a line, its lift by the crowd, the crowd at which that ends
  vec4 tone;     // the crowd: haze (N²), body (N⁴), core (D¹⁰); reach of a quad, cells
  vec4 weights[4]; // of each place, the present one first
} L;

// The memory of places (PASS 0 of agent-light.frag): the even layers and the odd ones, one above the other, each in the
// layout of the agents.
uniform usampler2D evenPlaces;
uniform usampler2D oddPlaces;
uniform int agentWidth;
uniform int agentRows;

const float PLACE_UNIT = 1024.0; // exposure-trace.ts

vec2 placePos(uvec2 v) { return vec2(v >> 8u) / PLACE_UNIT; }

vec2 shortWay(vec2 d) {
  if (L.periodic == 0u) return d;
  return d - L.grid * floor(d / L.grid + 0.5);
}

uvec2 placeOf(int id, uint age) {
  int layer = int((L.head + L.layers - age) % L.layers);
  ivec2 t = ivec2(id % agentWidth, (layer >> 1) * agentRows + id / agentWidth);
  return (layer & 1) == 0 ? texelFetch(evenPlaces, t, 0).xy : texelFetch(oddPlaces, t, 0).xy;
}

float weightOf(uint age) { return L.weights[int(age >> 2u)][int(age & 3u)]; }

const vec4 NOWHERE = vec4(2.0, 2.0, 0.0, 1.0); // outside the clip volume: dropped

#if PASS == 1

flat out vec4 value;

// One point per agent and place, or per group of places in a row, into a target of one texel per cell.
void main() {
  int slots = int(L.slots);
  int id = gl_VertexID % slots;
  uint age = uint(gl_VertexID / slots) * L.group;
  uvec2 now = placeOf(id, 0u);
  gl_PointSize = 1.0;
  gl_Position = NOWHERE;
  value = vec4(0.0);
  uint count = now.x & 0xffu;
  if (age >= count) return;
  uint end = min(age + L.group, count);
  float weight = 0.0;
  for (uint a = age; a < end; a++) weight += weightOf(a);
  vec2 c = min(floor(placePos(placeOf(id, (age + end) / 2u))), L.grid - 1.0);
  // Row y of the target is row y of the grid, as in every map of the cells.
  gl_Position = vec4((c + 0.5) / L.grid * 2.0 - 1.0, 0.0, 1.0);
  value = vec4(equal(ivec4(0, 1, 2, 3), ivec4(int(now.y & 3u)))) * weight;
}

#else

flat out vec4 line;    // the start of the way in pixels from the top left, and its direction
flat out vec4 shape;   // length, sigma, peak, 1 for the dot
flat out int strain;
flat out float edge;   // the light at 3 sigma, taken off

const float EDGE = 0.011108997; // a Gaussian at 3 sigma

// erf by Abramowitz and Stegun 7.1.28 for v >= 0, within 3e-7.
float erf(float v) {
  float x = min(v, 4.0);
  float p = 1.0 + x * (0.0705230784 + x * (0.0422820123 + x * (0.0092705272 + x * (0.0001520143 +
            x * (0.0002765672 + x * 0.0000430638)))));
  float p2 = p * p;
  float p4 = p2 * p2;
  float p8 = p4 * p4;
  return 1.0 - 1.0 / (p8 * p8);
}

// A point of the cubic B-spline between p1 and p2.
vec2 spline3(vec2 p0, vec2 p1, vec2 p2, vec2 p3, float t) {
  float s = 1.0 - t;
  float t2 = t * t;
  float t3 = t2 * t;
  return (s * s * s * p0 + (3.0 * t3 - 6.0 * t2 + 4.0) * p1 + (-3.0 * t3 + 3.0 * t2 + 3.0 * t + 1.0) * p2 + t3 * p3) /
         6.0;
}

// The quads, instanced, 4 corners each as a strip: first the dots of all agents, then part after part of the lines, the
// youngest first.
void main() {
  gl_Position = NOWHERE;
  line = vec4(0.0);
  shape = vec4(0.0);
  strain = 0;
  edge = EDGE;
  int slots = int(L.slots);
  int piece = gl_InstanceID / slots;
  int id = gl_InstanceID % slots;
  uvec2 now = placeOf(id, 0u);
  uint count = now.x & 0xffu;
  if (count == 0u) return;
  uint age = 0u;
  if (piece > 0) {
    age = uint(piece - 1) / L.parts * L.span;
    if (age + 1u >= count) return;
  }
  vec2 p1 = placePos(placeOf(id, age)); // cells
  // On a periodic grid the place nearest to the centre of the view. A quad beside the target ends here.
  vec2 origin = shortWay(p1 - L.center);
  if (any(greaterThan(abs(origin), 0.5 * L.canvas / L.px + L.tone.w))) return;
  vec2 from = vec2(0.0);   // pixels from p1
  vec2 to = vec2(0.0);
  float sigma = L.width.z;
  float peak = 1.0;
  if (piece > 0 && L.span > 1u) {
    uint end = min(age + L.span, count - 1u);
    to = shortWay(placePos(placeOf(id, end)) - p1) * L.px;
    sigma = length(vec2(L.width.x, L.width.y * (float(age) + 0.5 * float(L.span))));
    peak = 0.0;
    for (uint a = age + 1u; a <= end; a++) peak += weightOf(a);
    peak *= pow(L.width.x / sigma, 1.5);
  } else if (piece > 0) {
    float part = float(uint(piece - 1) % L.parts);
    // The places around the part, as ways from p1: no jump at the edge of a periodic grid.
    vec2 p2 = shortWay(placePos(placeOf(id, age + 1u)) - p1);
    vec2 p0 = -p2;
    if (age > 0u) p0 = shortWay(placePos(placeOf(id, age - 1u)) - p1);
    vec2 p3 = p2;
    if (age + 2u < count) p3 = p2 + shortWay(placePos(placeOf(id, age + 2u)) - p1 - p2);
    float parts = float(L.parts);
    from = spline3(p0, vec2(0.0), p2, p3, part / parts) * L.px;
    to = spline3(p0, vec2(0.0), p2, p3, (part + 1.0) / parts) * L.px;
    sigma = length(vec2(L.width.x, L.width.y * (float(age) + (part + 0.5) / parts)));
    peak = weightOf(age + 1u) / parts * pow(L.width.x / sigma, 1.5);
  }
  vec2 d = to - from;
  float len = length(d);
  vec2 along = len > 1e-6 ? d / len : vec2(1.0, 0.0);
  float r = 3.0 * sigma + 0.1; // a GPU moves corners up to 1/16 pixel, and no pixel with light may fall off
  float u = (gl_VertexID & 1) != 0 ? len + r : -r;
  float v = (gl_VertexID & 2) != 0 ? r : -r;
  vec2 start = origin * L.px + 0.5 * L.canvas + from;
  vec2 pixel = start + along * u + vec2(-along.y, along.x) * v;
  // Pixels count from the top left, and GL has its origin bottom-left.
  gl_Position = vec4(pixel.x / L.canvas.x * 2.0 - 1.0, 1.0 - pixel.y / L.canvas.y * 2.0, 0.0, 1.0);
  line = vec4(start, along);
  shape = vec4(len, sigma, peak * L.width.w, piece == 0 ? 1.0 : 0.0);
  strain = int(now.y & 3u);
  if (len >= 0.05) edge = sigma * 1.2533141 / len * (erf(2.1213203 + len * 0.70710678 / sigma) - erf(2.1213203));
}

#endif
