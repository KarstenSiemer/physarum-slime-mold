// Full-screen pass: trail (or agent counts) → color. Mirrors ../../shaders/render.wgsl.
// Prepended with view.glsl.

uniform sampler2D counts;
uniform sampler2D bloom;
uniform sampler2D heights; // written by height.frag each frame (render.ts readsHeights)
uniform sampler2D stream;  // the direction of the flow of the plasm times its speed (tubes.frag PASS 2)
uniform sampler2D trailLevels; // the trail on a coarser map (trail-down.frag), zoomed out
// The fourth root of the strength across the tube of each cell and strain (tubes.frag PASS 0); read for the veins only
// (V.gelFx.z, ADR 0099).
uniform sampler2D veins;

// On the periodic grid one wrap serves the 4 cells (see bilinear in render.wgsl).
vec4 bilinear(vec2 p) {
  vec2 q = p - 0.5;
  ivec2 i = ivec2(floor(q));
  vec2 f = q - floor(q);
  if (V.boundary != 0u) {
    vec4 a = mix(trailAt(i), trailAt(i + ivec2(1, 0)), f.x);
    vec4 b = mix(trailAt(i + ivec2(0, 1)), trailAt(i + ivec2(1, 1)), f.x);
    return mix(a, b, f.y);
  }
  ivec2 s = gridSize();
  ivec2 w = wrapCell(i, s);
  ivec2 x = ivec2(w.x, w.x == s.x - 1 ? 0 : w.x + 1);
  ivec2 y = ivec2(w.y, w.y == s.y - 1 ? 0 : w.y + 1);
  vec4 a = mix(texelFetch(trail, ivec2(x.x, y.x), 0), texelFetch(trail, ivec2(x.y, y.x), 0), f.x);
  vec4 b = mix(texelFetch(trail, ivec2(x.x, y.y), 0), texelFetch(trail, ivec2(x.y, y.y), 0), f.x);
  return mix(a, b, f.y);
}

// Zoomed out: the mean of the trail over the square of the pixel, from the map of level V.fx.w, whose texels are 1/2
// to 1 pixel wide (level 0 is the trail itself). The square covers at most 3 × 3 texels, each by the share that lies
// under the pixel (see trailArea in render.wgsl).
vec4 trailArea(vec2 p) {
  int k = int(V.fx.w);
  ivec2 n = k > 0 ? levelSize(k) : gridSize();
  vec2 ratio = vec2(n) / vec2(gridSize());
  vec2 half_ = 0.5 * V.scale * ratio;
  vec2 lo = p * ratio - half_;
  vec2 hi = p * ratio + half_;
  ivec2 i = ivec2(floor(lo));
  ivec3 xs = ivec3(i.x, i.x + 1, i.x + 2);
  ivec3 ys = ivec3(i.y, i.y + 1, i.y + 2);
  if (V.boundary == 0u) {
    // One wrap for the 3 × 3 texels: the column after the last one is the first, and so the row.
    ivec2 w = wrapCell(i, n);
    int x1 = w.x == n.x - 1 ? 0 : w.x + 1;
    int y1 = w.y == n.y - 1 ? 0 : w.y + 1;
    xs = ivec3(w.x, x1, x1 == n.x - 1 ? 0 : x1 + 1);
    ys = ivec3(w.y, y1, y1 == n.y - 1 ? 0 : y1 + 1);
  }
  vec4 sum = vec4(0.0);
  vec2 area = vec2(0.0);
  for (int j = 0; j < 3; j++) {
    float wy = max(min(hi.y, float(i.y + j + 1)) - max(lo.y, float(i.y + j)), 0.0);
    area.y += wy;
    vec4 row = vec4(0.0);
    for (int c = 0; c < 3; c++) {
      float wx = max(min(hi.x, float(i.x + c + 1)) - max(lo.x, float(i.x + c)), 0.0);
      if (j == 0) area.x += wx;
      ivec2 q = ivec2(xs[c], ys[j]);
      if (any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, n))) continue;
      row += wx * (k == 0 ? texelFetch(trail, q, 0) : texelFetch(trailLevels, q, 0));
    }
    sum += wy * row;
  }
  return sum / (area.x * area.y);
}

vec4 trailFiltered(vec2 p) {
  if (V.scale <= 1.0) return bilinear(p);
  return trailArea(p);
}

// Auto levels: subtract the black level from the summed trail, keep the strain ratios. The trail comes in with each
// strain times its factor of Balance strains (levels in render.wgsl, ADR 0113).
vec4 levels(vec4 v) {
  float t = v.x + v.y + v.z + v.w;
  return v * (max(t - V.fx.y, 0.0) / max(t, 1e-20));
}

// The share of each strain in the trail v; strain A where there is none.
vec4 strainMix(vec4 v) {
  float t = v.x + v.y + v.z + v.w;
  return t > 1e-6 ? v / t : vec4(1.0, 0.0, 0.0, 0.0);
}

vec3 tint(vec4 v) {
  vec3 c = vec3(0.0);
  for (int s = 0; s < int(V.frame.y); s++) c += v[s] * V.colors[s].rgb;
  return c;
}

// ---- The veins (ADR 0099; see render.wgsl) ----
const float VEIN_DEEP = 0.8;  // how far a whole vein goes from the colour of its strain to the deep shade
const float VEIN_DARK = 0.8;  // the deep shade: the colour of the strain squared, which is more saturated, times this
const float VEIN_LOW = 0.2;   // the strength of a vein at which the shade begins
const float VEIN_HIGH = 0.7;  // and at which it is whole
const float VEIN_RISE = 1.0;  // gel style: the height of the ridge of a whole vein, in cells

struct Veins {
  vec4 deep;  // per strain: how far the colour goes to the deep shade, 0 to VEIN_DEEP
  vec2 slope; // the slope of the ridge, per cell: the gradient of the sum of `deep`
};

// The colour of strain s where its colour goes `deep` of the way to the deep shade.
vec3 shade(int s, float deep) {
  vec3 c = V.colors[s].rgb;
  if (deep <= 0.0) return c;
  return mix(c, VEIN_DARK * c * c, deep);
}

// tint() with the veins: each strain in its shade (`deep`: Veins.deep).
vec3 veined(vec4 v, vec4 deep) {
  vec3 c = vec3(0.0);
  for (int s = 0; s < int(V.frame.y); s++) c += v[s] * shade(s, deep[s]);
  return c;
}

vec3 srgb(vec3 c) {
  return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, 12.92 * c, vec3(lessThanEqual(c, vec3(0.0031308))));
}

float hash(uvec2 p) {
  uint x = p.x * 1664525u + p.y * 1013904223u + V.frame.x * 2654435761u;
  x = (x ^ (x >> 16u)) * 0x7feb352du;
  x = (x ^ (x >> 15u)) * 0x846ca68bu;
  return float((x ^ (x >> 16u)) >> 8u) * (1.0 / 16777216.0);
}

// Coverage of a shape from its signed distance (cells, positive inside): a ramp one pixel wide.
float cover(float sd) {
  float w = 0.5 * V.scale;
  return smoothstep(-w, w, sd);
}

// `base` is what lies below the trail: the background, or food on it.
vec3 glow(vec4 v, vec4 halo, vec3 base, vec4 vein) {
  vec3 l = 1.0 - exp(-(veined(v, vein) * V.exposure + tint(halo) * V.fx.x * 0.2));
  return base + (1.0 - base) * l;
}

vec3 paper(vec4 v, vec3 base, vec4 vein) {
  vec3 absorb = vec3(0.0);
  for (int s = 0; s < int(V.frame.y); s++) absorb += v[s] * (0.15 + 0.85 * (1.0 - shade(s, vein[s])));
  return base * exp(-absorb * V.exposure);
}

// The gel height field (height.frag) with hardware bilinear filtering at grid position q, wrapped
// for the periodic boundary; outside a closed arena the border holds the value of an empty cell.
// The parts of the strains: what the whole net draws of each (netAt in height.frag). Without it the first holds all.
vec4 partsAt(vec2 q) {
  vec2 s = vec2(gridSize());
  vec2 p = V.boundary == 0u ? q - s * floor(q / s) : q;
  return textureLod(heights, (p + 1.0) / (s + 2.0), 0.0);
}
float heightAt(vec2 q) { return dot(partsAt(q), vec4(1.0)); }

// The height field at q as a quadratic B-spline over the 3 × 3 cells around q, from four bilinear lookups (see
// heightSmooth in render.wgsl): the line at which the gel ends has no tooth at the edge of a cell.
vec4 partsSmooth(vec2 q) {
  vec2 c = floor(q);
  vec2 u = q - c - 0.5;
  vec2 w0 = 0.5 * (0.5 - u) * (0.5 - u);
  vec2 w1 = 0.75 - u * u;
  vec2 w2 = 0.5 * (0.5 + u) * (0.5 + u);
  vec2 a = w0 + 0.5 * w1; // the weight of the lookup between the cell before and the middle cell
  vec2 b = 0.5 * w1 + w2; // and of the one between the middle cell and the cell after
  vec2 lo = c - 0.5 + 0.5 * w1 / a;
  vec2 hi = c + 0.5 + w2 / b;
  return a.x * a.y * partsAt(lo) + b.x * a.y * partsAt(vec2(hi.x, lo.y)) +
         a.x * b.y * partsAt(vec2(lo.x, hi.y)) + b.x * b.y * partsAt(hi);
}
float heightSmooth(vec2 q) { return dot(partsSmooth(q), vec4(1.0)); }

// Zoomed in, the height as a smooth surface. Zoomed out, four taps spread over the pixel footprint, against aliasing.
float heightFiltered(vec2 p) {
  if (V.scale <= 1.0) return heightSmooth(p);
  float o = 0.25 * V.scale;
  return 0.25 * (heightAt(p + vec2(-o, -o)) + heightAt(p + vec2(o, -o)) + heightAt(p + vec2(-o, o)) +
                 heightAt(p + vec2(o, o)));
}

// The parts of the strains at p for the colour. Zoomed out, taps at most 2 cells apart: a line is not left out.
vec4 partsFiltered(vec2 p) {
  if (V.scale <= 1.0) return partsSmooth(p);
  int n = int(clamp(ceil(0.5 * V.scale), 2.0, 4.0));
  vec4 sum = vec4(0.0);
  for (int j = 0; j < n; j++) {
    for (int i = 0; i < n; i++) sum += partsAt(p + V.scale * ((vec2(i, j) + 0.5) / float(n) - 0.5));
  }
  return sum / float(n * n);
}

// How thick the gel is where the height field holds y (see thick in render.wgsl).
float thick(float y) {
  float h = max(y, 0.0);
  return h / (1.0 + 0.25 * h);
}

// A flake of food (see flakeAt in render.wgsl).
struct Flake {
  vec3 body;
  vec3 edge;
  float rim;
  float cover;
};

const float GEL_CLEAR = 0.6; // how much of a flake of food shows through the gel style's trail
const float GEL_HIGH = 4.0;  // cells of height for one unit of the gel's thickness
// Clear thin gel (ADR 0113): the thickness of gel that hides the ground wholly, and the heights between which it ends.
const float CLEAR_FULL = 1.2;
const vec2 CLEAR_EDGE = vec2(0.06, 0.2);
const vec2 NET_CLEAR = vec2(0.01, 0.2); // the same for the whole net (ADR 0145)

// ---- Light and shade (ADR 0116, see render.wgsl) ----
const float RELIEF_NEAR = 6.0;     // the two rings of points around p
const float RELIEF_WIDE = 13.0;
const float RELIEF_SLOPE = 3.5;    // how much of the slope over the rings the light takes, beside the slope at p
const float RELIEF_WET = 0.5;      // and how much of it the highlight takes
const float RELIEF_HOLLOW = 1.4;   // how much darker p is where the gel around it is higher by 1
const float RELIEF_CAST = 0.55;    // how much darker the shadow of a higher tube is
const int RELIEF_STEPS = 12;       // the points on the way to the light
const float RELIEF_STEP = 1.75;    // and the way between two of them
const float RELIEF_FALL = 0.03;    // how much lower the shadow lies with each cell from what throws it
const float RELIEF_GLOSS = 0.3;    // how much weaker the small highlight is, of 0.9
const float RELIEF_EDGE = 3.0;     // the way before a wall over which the gel goes over to that at p (formAt)

const vec2 RELIEF_RING[8] = vec2[8](vec2(1.0, 0.0), vec2(0.70710678, 0.70710678), vec2(0.0, 1.0),
  vec2(-0.70710678, 0.70710678), vec2(-1.0, 0.0), vec2(-0.70710678, -0.70710678), vec2(0.0, -1.0),
  vec2(0.70710678, -0.70710678));

#if ENV
// The distance from the centre of cell c to the outline of the walls, in cells, above 0 in a wall (shape.frag).
float wallAt(ivec2 c) { return (shapeAt(c).r - 0.5) * 2.0 * SHAPE_RANGE; }
#endif

// How far q lies beyond the edge of the arena or inside a wall, in cells (see render.wgsl).
float beyond(vec2 q) {
  vec2 s = vec2(gridSize());
  float d = -SHAPE_RANGE;
  if (V.boundary != 0u) {
    vec2 past = max(-q, q - s);
    d = max(d, max(past.x, past.y));
  }
  if (V.boundary == 2u) d = max(d, distance(q, 0.5 * s) - DISH_FILL * 0.5 * min(s.x, s.y));
#if ENV
  if (V.frame.z != 0u) {
    ivec2 c = ivec2(floor(q - 0.5));
    vec2 u = fract(q - 0.5);
    d = max(d, mix(mix(wallAt(c), wallAt(c + ivec2(1, 0)), u.x),
                   mix(wallAt(c + ivec2(0, 1)), wallAt(c + ivec2(1, 1)), u.x), u.y));
  }
#endif
  return d;
}

// The thickness of the gel at q; a wall and the ground beyond the edge count as `h` (see render.wgsl).
float formAt(vec2 q, float h) {
  return mix(thick(heightAt(q)), h, smoothstep(-RELIEF_EDGE, 0.0, beyond(q)));
}

struct Relief {
  vec2 slope;  // the slope of the gel over the rings, per cell
  float light; // the share of the light that p gets: 1 without a shadow
};

Relief reliefAt(vec2 p, float h) {
  Relief form = Relief(vec2(0.0), 1.0);
  float around = 0.0;
  for (int i = 0; i < 8; i++) {
    vec2 a = RELIEF_RING[i];
    vec2 b = vec2(0.92387953 * a.x - 0.38268343 * a.y, 0.38268343 * a.x + 0.92387953 * a.y);
    float near = formAt(p + RELIEF_NEAR * a, h);
    float wide = formAt(p + RELIEF_WIDE * b, h);
    form.slope += near * a / (8.0 * RELIEF_NEAR) + wide * b / (8.0 * RELIEF_WIDE);
    around += (near + wide) / 16.0;
  }
  float over = 0.0;
  for (int i = 1; i <= RELIEF_STEPS; i++) {
    float t = RELIEF_STEP * float(i);
    over = max(over, formAt(p + t * vec2(-0.6, -0.8), h) - h - RELIEF_FALL * t);
  }
  float k = V.look.w;
  form.light =
      (1.0 - k * RELIEF_HOLLOW * clamp(around - h, 0.0, 0.5)) * (1.0 - k * RELIEF_CAST * smoothstep(0.0, 0.45, over));
  return form;
}

// A gel with a wet surface (see gel in render.wgsl). Over a flake of food the gel takes in its colour.
vec3 gel(vec2 p, vec4 v, vec3 base, Flake f, Veins vein) {
  float here = heightFiltered(p);
  // Gel too thin to show is the ground (ADR 0142).
  vec2 ends = V.net.x != 0.0 ? NET_CLEAR : CLEAR_EDGE;
  if (here <= mix(0.02, ends.x, V.look.y)) return base;
  float a = 1.25 * max(V.scale, 1.0);
  float b = 0.5 * max(V.scale, 1.0);
  vec2 east = vec2(thick(heightFiltered(p + vec2(a, b))), thick(heightFiltered(p + vec2(a, -b))));
  vec2 west = vec2(thick(heightFiltered(p + vec2(-a, b))), thick(heightFiltered(p + vec2(-a, -b))));
  vec2 south = vec2(thick(heightFiltered(p + vec2(b, a))), thick(heightFiltered(p + vec2(-b, a))));
  vec2 north = vec2(thick(heightFiltered(p + vec2(b, -a))), thick(heightFiltered(p + vec2(-b, -a))));
  vec2 rise = vec2(east.x + east.y - west.x - west.y, south.x + south.y - north.x - north.y) / (4.0 * a);
  // Light and shade (ADR 0116): off, the light takes the slope at p alone.
  float relief = V.look.w;
  Relief form = Relief(vec2(0.0), 1.0);
  if (relief > 0.0) form = reliefAt(p, thick(here));
  // A vein is a low ridge on the gel (ADR 0099).
  vec3 n = normalize(vec3(-GEL_HIGH * (rise + relief * RELIEF_SLOPE * form.slope) - VEIN_RISE * vein.slope, 1.0));
  vec3 wet = normalize(vec3(-GEL_HIGH * (rise + relief * RELIEF_WET * form.slope) - VEIN_RISE * vein.slope, 1.0));
  vec3 l = normalize(vec3(-0.45, -0.6, 0.65));
  float diffuse = clamp((dot(n, l) + 0.35) / 1.35, 0.0, 1.0);
  float shine = max(dot(wet, normalize(l + vec3(0.0, 0.0, 1.0))), 0.0);
  float spec = (0.9 - RELIEF_GLOSS * relief) * pow(shine, 120.0) + 0.1 * pow(shine, 14.0);
  float total = v.x + v.y + v.z + v.w;
  vec3 albedo = total > 1e-6 ? veined(v, vein.deep) / total : V.colors[0].rgb;
#if ENV
  if (f.cover > 0.0) albedo = mix(albedo, mix(f.body, f.edge, f.rim * 0.85), GEL_CLEAR * f.cover);
#endif
  vec2 around = max(max(east, west), max(south, north));
  float full = smoothstep(0.05, 0.5, max(thick(here), max(around.x, around.y)));
  // Clear thin gel (ADR 0113): no white, an edge a little higher, and it hides and shines by its thickness at p.
  float clear = V.look.y;
  vec3 lit = mix(albedo, vec3(1.0), V.gelFx.x * (1.0 - full) * (1.0 - clear)) * (0.3 + 0.8 * diffuse) * form.light;
  float body = smoothstep(mix(0.02, ends.x, clear), mix(0.14, ends.y, clear), here);
  float t = min(thick(here) / CLEAR_FULL, 1.0);
  float hides = t * (2.0 - t);
  return mix(base, lit, body * mix(mix(V.gelFx.y, 1.0, full), hides, clear)) + spec * body * mix(1.0, hides, clear);
}

// ---- The stream of the plasm (see render.wgsl) ----
const float STREAM_GRAIN = 2.2;  // cells of the side of a square of the pattern, which holds one grain
const float STREAM_REACH = 10.0; // cells that a grain goes on in one period of the pattern where the speed is 1
const float STREAM_SWING = 12.0; // cells that a grain goes to each side in a swing where the speed is 1
const float STREAM_GAIN = 1.5;   // how much more trail a grain shows where the speed is 1
const float STREAM_DARK = 0.3;   // how much darker a grain makes the gel there

vec2 streamCell(ivec2 c) {
  ivec2 q = cellXY(c);
  return q.x < 0 ? vec2(0.0) : texelFetch(stream, q, 0).xy;
}

uint grainBits(ivec2 i) {
  uint x = uint(i.x) * 1664525u + uint(i.y) * 1013904223u;
  x = (x ^ (x >> 16u)) * 0x7feb352du;
  x = (x ^ (x >> 15u)) * 0x846ca68bu;
  return x ^ (x >> 16u);
}

// The brightest of the round grains near x (grains in render.wgsl).
float grains(vec2 x) {
  ivec2 i = ivec2(floor(x));
  vec2 f = x - floor(x);
  float most = 0.0;
  for (int k = 0; k < 9; k++) {
    ivec2 o = ivec2(k % 3 - 1, k / 3 - 1);
    uint b = grainBits(i + o);
    vec2 at = vec2(o) + vec2(float(b & 1023u), float((b >> 10u) & 1023u)) / 1024.0;
    most = max(most, (1.0 - 0.9 * distance(at, f)) * (0.55 + 0.45 * float(b >> 20u) / 4096.0));
  }
  return most;
}

// How much of a grain lies at p, 0 to 1 (streaming in render.wgsl).
float streaming(vec2 p) {
  vec2 q = p - 0.5;
  ivec2 c = ivec2(floor(q));
  vec2 f = q - floor(q);
  vec2 v = mix(mix(streamCell(c), streamCell(c + ivec2(1, 0)), f.x),
               mix(streamCell(c + ivec2(0, 1)), streamCell(c + ivec2(1, 1)), f.x), f.y);
  float speed = length(v);
  if (speed <= 0.0) return 0.0;
  float t = V.streamFx.y;
  float swing = STREAM_SWING * sin(6.283185307 * V.streamFx.z);
  float first = grains((p - v * (STREAM_REACH * (t - 0.5) + swing)) / STREAM_GRAIN);
  float second = grains((p - v * (STREAM_REACH * (fract(t + 0.5) - 0.5) + swing)) / STREAM_GRAIN + vec2(37.0, 17.0));
  float n = mix(second, first, 1.0 - abs(2.0 * t - 1.0));
  return sqrt(speed) * smoothstep(0.45, 0.8, n) * clamp(3.0 - 2.0 * V.scale, 0.0, 1.0);
}

// Agents in cell c, per strain; in collision mode also those that stayed put (agentCell in render.wgsl).
vec4 agentCell(ivec2 c) {
  ivec2 q = cellXY(c);
  if (q.x < 0) return vec4(0.0);
  vec4 moved = texelFetch(counts, q, 0);
  if (V.frame.w == 0u) return moved;
  float stayed = max(texelFetch(occ, q, 0).r - (moved.x + moved.y + moved.z + moved.w), 0.0);
  return moved + strainMix(trailAt(c)) * stayed;
}

// The light of the traces of the agents, per strain, at this pixel, from agent-light.frag (lightAt in render.wgsl).
vec4 lightAt() {
  ivec2 room = textureSize(bloom, 0);
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  ivec2 at = pixel + (room - ivec2(V.canvas)) / 2;
  if (V.boundary != 0u) return texelFetch(bloom, at, 0);
  vec2 side = max(floor(vec2(gridSize()) / V.scale + 0.5), vec2(1.0));
  vec2 d = vec2(pixel) + 0.5 - 0.5 * V.canvas;
  vec2 turn = floor(d / side + 0.5);
  ivec2 first = at - ivec2(turn * side);
  ivec2 other = first - ivec2(d.x >= turn.x * side.x ? side.x : -side.x, d.y >= turn.y * side.y ? side.y : -side.y);
  vec4 sum = vec4(0.0);
  for (int k = 0; k < 4; k++) {
    ivec2 q = ivec2((k & 1) == 1 ? other.x : first.x, k > 1 ? other.y : first.y);
    if (all(greaterThanEqual(q, ivec2(0))) && all(lessThan(q, room))) sum += texelFetch(bloom, q, 0);
  }
  return sum;
}

// The agents style at p (agentsAt in render.wgsl, ADR 0114): with one agent per cell the share of the cells near p
// that hold an agent, by a tent filter 1.5 to 4.5 cells wide on each side.
vec4 agentsAt(vec2 p) {
  if (V.gelFx.w != 0.0) return lightAt();
  if (V.frame.w == 0u) return agentCell(ivec2(floor(p)));
  float r = clamp(0.5 + V.scale, 1.5, 4.5);
  ivec2 lo = ivec2(floor(p - r));
  ivec2 hi = ivec2(floor(p + r));
  vec4 sum = vec4(0.0);
  float weight = 0.0;
  for (int y = lo.y; y <= hi.y; y++) {
    for (int x = lo.x; x <= hi.x; x++) {
      vec2 d = abs(vec2(float(x), float(y)) + 0.5 - p);
      float w = max(r - d.x, 0.0) * max(r - d.y, 0.0);
      if (w <= 0.0) continue;
      sum += w * agentCell(ivec2(x, y));
      weight += w;
    }
  }
  return sum / max(weight, 1e-6);
}

// ---- Shared by the food, the walls and the film of the slime (see render.wgsl) ----

const vec3 SUN = vec3(-0.45, -0.6, 0.65) / sqrt(0.985); // toward the light, as in gel()

// Quadratic B-spline weights and their derivatives (see render.wgsl).
vec3 spline(float u) { return vec3(0.5 * (0.5 - u) * (0.5 - u), 0.75 - u * u, 0.5 * (0.5 + u) * (0.5 + u)); }
vec3 splineSlope(float u) { return vec3(u - 0.5, -2.0 * u, u + 0.5); }

// The strength across the tube of cell c, per strain: 0 outside the arena (veinCell in render.wgsl).
vec4 veinCell(ivec2 c) {
  ivec2 q = cellXY(c);
  if (q.x < 0) return vec4(0.0);
  vec4 r = texelFetch(veins, q, 0);
  vec4 a = r * r;
  return a * a;
}

// The veins at p: the strength across the tube as a quadratic B-spline over the 3 × 3 cells around p, and its gradient
// from the same cells (veinsAt in render.wgsl).
Veins veinsAt(vec2 p) {
  vec2 q = p - 0.5;
  ivec2 c = ivec2(floor(q + 0.5));
  vec2 u = q - vec2(c);
  vec3 wx = spline(u.x);
  vec3 wy = spline(u.y);
  vec3 sx = splineSlope(u.x);
  vec3 sy = splineSlope(u.y);
  vec4 sum = vec4(0.0);
  vec4 gx = vec4(0.0);
  vec4 gy = vec4(0.0);
  for (int j = 0; j < 3; j++) {
    vec4 row = vec4(0.0);
    vec4 rowSlope = vec4(0.0);
    for (int i = 0; i < 3; i++) {
      vec4 a = veinCell(c + ivec2(i - 1, j - 1));
      row += wx[i] * a;
      rowSlope += sx[i] * a;
    }
    sum += wy[j] * row;
    gx += wy[j] * rowSlope;
    gy += sy[j] * row;
  }
  vec4 v = sqrt(sum);
  vec4 t = clamp((v - VEIN_LOW) / (VEIN_HIGH - VEIN_LOW), vec4(0.0), vec4(1.0));
  Veins r;
  r.deep = VEIN_DEEP * t * t * (3.0 - 2.0 * t);
  // d deep / d sum: the slope of the smoothstep times that of the square root.
  // Below VEIN_LOW t is 0, and so is the slope.
  vec4 k = VEIN_DEEP * 6.0 * t * (1.0 - t) / ((VEIN_HIGH - VEIN_LOW) * 2.0 * max(v, vec4(1e-30)));
  r.slope = vec2(dot(k, gx), dot(k, gy));
  return r;
}

float lattice(ivec2 c) {
  uint x = uint(c.x) * 1664525u + uint(c.y) * 1013904223u;
  x = (x ^ (x >> 16u)) * 0x7feb352du;
  x = (x ^ (x >> 15u)) * 0x846ca68bu;
  return float((x ^ (x >> 16u)) >> 8u) * (1.0 / 16777216.0);
}

#if ENV
// ---- Food, light and walls (see render.wgsl) ----

struct Env {
  float wall;      // the spline, for the light
  float food;
  float wallCover; // set right at the centre of the cell under p, for the coverage (see envAt in render.wgsl)
  float foodCover;
  float light;
  float shadow;
  vec2 wallGrad;
  vec2 foodGrad;
  ivec2 cell; // the cell under p, the middle one of the 3 × 3 cells the values come from
  vec3 weightX;
  vec3 weightY;
};

// The columns and rows of the 3 × 3 cells around c: wrapped once on the periodic grid, else as they are (see
// shapeCells in render.wgsl).
void around(ivec2 c, out ivec3 xs, out ivec3 ys) {
  ivec2 s = gridSize();
  xs = ivec3(c.x - 1, c.x, c.x + 1);
  ys = ivec3(c.y - 1, c.y, c.y + 1);
  if (V.boundary == 0u) {
    ivec2 q = wrapCell(c, s);
    xs = ivec3(q.x == 0 ? s.x - 1 : q.x - 1, q.x, q.x == s.x - 1 ? 0 : q.x + 1);
    ys = ivec3(q.y == 0 ? s.y - 1 : q.y - 1, q.y, q.y == s.y - 1 ? 0 : q.y + 1);
  }
}

// The texels of the 3 × 3 cells around c, row by row, each as shapeTexel() gives it (see cellsAround in render.wgsl).
void cellsAround(ivec2 c, out ivec2 texels[9]) {
  ivec2 s = gridSize();
  if (V.boundary == 2u) {
    vec2 m = vec2(c) + 0.5 - 0.5 * vec2(s);
    float rim = DISH_FILL * 0.5 * float(min(s.x, s.y));
    if (dot(m, m) > (rim - 1.5) * (rim - 1.5)) {
      for (int j = 0; j < 3; j++) {
        for (int i = 0; i < 3; i++) texels[j * 3 + i] = shapeTexel(c + ivec2(i - 1, j - 1));
      }
      return;
    }
  }
  ivec3 xs;
  ivec3 ys;
  around(c, xs, ys);
  xs = clamp(xs, ivec3(0), ivec3(s.x - 1));
  ys = clamp(ys, ivec3(0), ivec3(s.y - 1));
  for (int j = 0; j < 3; j++) {
    for (int i = 0; i < 3; i++) texels[j * 3 + i] = ivec2(xs[i], ys[j]);
  }
}

// The 3 × 3 cells of `shape` around c (see shapeCells in render.wgsl).
void shapeCells(ivec2 c, out vec4 cells[9]) {
  ivec2 texels[9];
  cellsAround(c, texels);
  for (int i = 0; i < 9; i++) cells[i] = texelFetch(shape, texels[i], 0);
}

// `cells`: the 3 × 3 cells of `shape` around the cell under p, row by row (see envAt in render.wgsl).
Env envAt(vec2 p, vec4 cells[9]) {
  vec2 q = p - 0.5;
  ivec2 c = ivec2(floor(q + 0.5));
  vec2 u = q - vec2(c);
  vec3 wx = spline(u.x);
  vec3 wy = spline(u.y);
  vec3 sx = splineSlope(u.x);
  vec3 sy = splineSlope(u.y);
  vec4 v = vec4(0.0);
  vec4 gx = vec4(0.0);
  vec4 gy = vec4(0.0);
  const vec3 CENTRE = vec3(0.125, 0.75, 0.125); // the spline at the centre of the cell
  vec2 centre = vec2(0.0);
  for (int j = 0; j < 3; j++) {
    vec4 row = vec4(0.0);
    vec4 rowSlope = vec4(0.0);
    for (int i = 0; i < 3; i++) {
      vec4 s = cells[j * 3 + i];
      row += wx[i] * s;
      rowSlope += sx[i] * s;
      centre += CENTRE[i] * CENTRE[j] * s.xy;
    }
    v += wy[j] * row;
    gx += wy[j] * rowSlope;
    gy += sy[j] * row;
  }
  float k = 2.0 * SHAPE_RANGE;
  Env e;
  e.wall = (v.x - 0.5) * k;
  e.food = (v.y - 0.5) * k;
  // The cell's own distances, against the spline's at its centre (see envAt in render.wgsl).
  vec2 own = (cells[4].xy - 0.5) * k;
  centre = (centre - 0.5) * k;
  float side = (1.0 - 4.0 * u.x * u.x) * (1.0 - 4.0 * u.y * u.y);
  vec2 fix = (own - centre) * side * side;
  e.wallCover = e.wall + ((own.x > 0.0) != (centre.x > 0.0) ? fix.x : 0.0);
  e.foodCover = e.food + ((own.y > 0.0) != (centre.y > 0.0) ? fix.y : 0.0);
  e.light = clamp(v.z, 0.0, 1.0);
  e.shadow = clamp(v.w, 0.0, 1.0);
  e.wallGrad = vec2(gx.x, gy.x) * k;
  e.foodGrad = vec2(gx.y, gy.y) * k;
  e.cell = c;
  e.weightX = wx;
  e.weightY = wy;
  return e;
}

vec3 byStyle(vec3 glowStyle, vec3 gelStyle, vec3 paperStyle) {
  return V.style == 1u ? gelStyle : V.style == 2u ? paperStyle : glowStyle;
}

vec3 rimNormal(float sd, vec2 grad, float width, float steep) {
  float t = clamp(sd / width, 0.0, 1.0);
  float rise = 6.0 * t * (1.0 - t) / width;
  return normalize(vec3(-grad * rise * steep, 1.0));
}

float valueNoise(vec2 q, ivec2 period) {
  ivec2 i = ivec2(floor(q));
  vec2 f = q - floor(q);
  vec2 u = f * f * (3.0 - 2.0 * f);
  ivec2 i0 = wrapCell(i, period);
  ivec2 i1 = wrapCell(i + 1, period);
  float a = mix(lattice(i0), lattice(ivec2(i1.x, i0.y)), u.x);
  float b = mix(lattice(ivec2(i0.x, i1.y)), lattice(i1), u.x);
  return mix(a, b, u.y);
}

float grain(vec2 p) {
  vec2 s = vec2(gridSize());
  vec2 n = max(round(s * (320.0 / max(s.x, s.y))), vec2(1.0));
  vec2 q = p * n / s;
  ivec2 period = ivec2(n);
  return 0.65 * valueNoise(q, period) + 0.35 * valueNoise(q * 3.0 + vec2(17.3, 5.1), 3 * period);
}

Flake flakeAt(vec2 p, Env e) {
  Flake f = Flake(vec3(0.0), vec3(0.0), 0.0, cover(e.foodCover));
  if (f.cover <= 0.0) return f;
  vec3 n = rimNormal(e.food, e.foodGrad, 2.0, 1.2);
  float shade = 0.55 + 0.65 * max(dot(n, SUN), 0.0);
  f.body = byStyle(vec3(0.15, 0.105, 0.045), vec3(0.46, 0.33, 0.14), vec3(0.80, 0.65, 0.40)) *
           ((0.72 + 0.56 * grain(p)) * shade);
  f.edge = byStyle(vec3(0.32, 0.24, 0.12), vec3(0.66, 0.52, 0.30), vec3(0.46, 0.34, 0.18));
  f.rim = 1.0 - smoothstep(0.0, max(0.6, 1.5 * V.scale), e.food);
  return f;
}

vec3 substrate(Flake f, vec3 bg) {
  if (f.cover <= 0.0) return bg;
  return mix(mix(bg, f.body, f.cover * 0.95), f.edge, f.cover * f.rim * 0.85);
}

vec4 presence(Env e, vec4 cells[9], vec4 raw) {
  float a = cover(e.foodCover);
  if (a <= 0.0) return vec4(0.0);
  ivec2 s = gridSize();
  ivec3 xs;
  ivec3 ys;
  around(e.cell, xs, ys);
  float share = 0.0;
  for (int j = 0; j < 3; j++) {
    for (int i = 0; i < 3; i++) {
      bool inGrid = xs[i] >= 0 && ys[j] >= 0 && xs[i] < s.x && ys[j] < s.y;
      ivec2 q = inGrid ? ivec2(xs[i], ys[j]) : ivec2(-1);
      share += e.weightX[i] * e.weightY[j] * presenceWeight(q, (cells[j * 3 + i].g - 0.5) * 2.0 * SHAPE_RANGE);
    }
  }
  return strainMix(raw) * (a * share * PRESENCE / V.exposure);
}

// The trail at p without the cells of walls, and whether a wall holds one of the 4 cells around p (see
// trailBesideWalls in render.wgsl).
vec4 trailBesideWalls(vec2 p, vec4 cells[9]) {
  vec2 q = p - 0.5;
  ivec2 i = ivec2(floor(q));
  vec2 f = q - floor(q);
  ivec2 o = i - ivec2(floor(p)) + 1;
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int dy = 0; dy < 2; dy++) {
    for (int dx = 0; dx < 2; dx++) {
      if (cells[(o.y + dy) * 3 + o.x + dx].r >= 0.5) continue;
      float w = (dx == 1 ? f.x : 1.0 - f.x) * (dy == 1 ? f.y : 1.0 - f.y);
      sum += w * trailAt(i + ivec2(dx, dy));
      total += w;
    }
  }
  return total > 0.0 ? sum / total : vec4(0.0);
}

bool wallBeside(vec2 p, vec4 cells[9]) {
  ivec2 o = ivec2(floor(p - 0.5)) - ivec2(floor(p)) + 1;
  bool wall = false;
  for (int dy = 0; dy < 2; dy++) {
    for (int dx = 0; dx < 2; dx++) wall = wall || cells[(o.y + dy) * 3 + o.x + dx].r >= 0.5;
  }
  return wall;
}

vec3 walls(vec3 c, Env e) {
  float aw = cover(e.wallCover);
  float shadow = e.shadow * (1.0 - aw);
  vec3 o = c * (1.0 - byStyle(vec3(0.75), vec3(0.6), vec3(0.3)).x * shadow);
  if (aw <= 0.0) return o;
  vec3 n = rimNormal(e.wall, e.wallGrad, 1.5, 1.0);
  float diffuse = max(dot(n, SUN), 0.0);
  float spec = pow(max(dot(n, normalize(SUN + vec3(0.0, 0.0, 1.0))), 0.0), 40.0);
  vec3 albedo = byStyle(vec3(0.05, 0.055, 0.065), vec3(0.11, 0.10, 0.08), vec3(0.68, 0.66, 0.62));
  vec3 wall = albedo * (0.35 + 0.9 * diffuse) + byStyle(vec3(0.06), vec3(0.3), vec3(0.04)).x * spec;
  return mix(o, wall, aw);
}
#endif

#if ENV
// ---- Electrodes (see render.wgsl, ADR 0047 and ADR 0058) ----
uniform sampler2D poles; // the outline distances of the electrodes (shape.frag POLES); read for the electrodes only

const vec3 CATHODE = vec3(0.05, 0.32, 1.0);
const vec3 ANODE = vec3(1.0, 0.08, 0.04);
const float POLE_RIM = 1.5;    // cells: the slope of a pole, from its outline to its flat top (shape.frag POLE_RIM)
const float POLE_SHADOW = 2.0; // cells that the shadow of a pole reaches beside its outline

// The 3 × 3 cells of `poles` around c (see poleCells in render.wgsl).
void poleCells(ivec2 c, out vec4 cells[9]) {
  ivec2 texels[9];
  cellsAround(c, texels);
  for (int i = 0; i < 9; i++) cells[i] = texelFetch(poles, texels[i], 0);
}

// A pole at a point: its lit surface, how much of the pixel it covers, and its shadow (see Stud in render.wgsl).
struct Stud {
  vec3 color;
  float cover;
  float shadow;
};

// The stud of the colour `base` at the distance `sd` to its outline (see studAt in render.wgsl).
Stud studAt(vec3 base, float sd, float coverSd, vec2 grad) {
  Stud s = Stud(vec3(0.0), cover(coverSd), 0.0);
  float toLight = clamp(dot(grad, normalize(SUN.xy)), 0.0, 1.0);
  s.shadow = smoothstep(-POLE_SHADOW, 0.0, sd) * toLight * (1.0 - s.cover);
  if (s.cover <= 0.0) return s;
  float t = clamp(sd / POLE_RIM, 0.0, 1.0);
  vec3 n = normalize(vec3(-grad * (2.0 * (1.0 - t) / POLE_RIM), 1.0));
  float diffuse = max(dot(n, SUN), 0.0);
  float spec = pow(max(dot(n, normalize(SUN + vec3(0.0, 0.0, 1.0))), 0.0), 60.0);
  vec3 lit = base * (0.5 + 0.7 * diffuse) + 0.6 * spec;
  float line = 1.0 - smoothstep(0.0, clamp(1.5 * V.scale, 0.35, 0.75), sd);
  s.color = mix(lit, 0.25 * base, 0.6 * line);
  return s;
}

// The picture c with the electrodes at p over it (see electrodes in render.wgsl).
vec3 electrodes(vec3 c, vec2 p) {
  vec4 cells[9];
  poleCells(ivec2(floor(p)), cells);
  bool near = false;
  for (int k = 0; k < 9; k++) near = near || cells[k] != vec4(0.0);
  // No pole within the reach of the outline distances.
  if (!near) return c;
  Env e = envAt(p, cells);
  Stud cathode = studAt(CATHODE, e.wall, e.wallCover, e.wallGrad);
  Stud anode = studAt(ANODE, e.food, e.foodCover, e.foodGrad);
  vec3 ground = c * (1.0 - byStyle(vec3(0.75), vec3(0.6), vec3(0.3)).x * max(cathode.shadow, anode.shadow));
  float both = cathode.cover + anode.cover;
  if (both <= 0.0) return ground;
  vec3 surface = (cathode.cover * cathode.color + anode.cover * anode.color) / both;
  return mix(ground, surface, min(both, 1.0));
}
#endif

#ifdef SLIME
// ---- The slime (SLIME; see render.wgsl, ADR 0055 and ADR 0057) ----
// The slime as a wet film on the ground. slime-film.frag writes the thickness of the film of every cell into a map,
// and slime-down.frag the mean of that map for a view that is zoomed out; this pass reads the 3 × 3 texels of its map
// around a pixel as a smooth surface, and lights it.
uniform sampler2D film;       // the film of the slime, one texel per cell (slime-film.frag)
uniform sampler2D filmLevels; // the film on a coarser map (slime-down.frag), zoomed out

const float SLIME_WAVES = 12.0;  // cells per step of the lattice of the waves of the film
const float SLIME_BEADS = 7.0;   // cells per step of the lattice of the beads
const float SLIME_RIPPLE = 0.16; // how much the waves change the thickness of the film, as a share of it

struct Film {
  float h; // the thickness of the film at a point, 0 to 1
  vec2 g;  // its gradient, per cell
};

// The film at p: a quadratic B-spline over the 3 × 3 texels around p of the map of level V.fx.w, with its gradient
// (filmAt in render.wgsl).
Film filmAt(vec2 p) {
  int k = int(V.fx.w);
  ivec2 n = k > 0 ? levelSize(k) : gridSize();
  vec2 ratio = vec2(n) / vec2(gridSize()); // texels per cell
  vec2 q = p * ratio - 0.5;
  ivec2 c = ivec2(floor(q + 0.5));
  vec2 u = q - vec2(c);
  vec3 wx = spline(u.x);
  vec3 wy = spline(u.y);
  vec3 sx = splineSlope(u.x);
  vec3 sy = splineSlope(u.y);
  ivec3 xs = clamp(ivec3(c.x - 1, c.x, c.x + 1), ivec3(0), ivec3(n.x - 1));
  ivec3 ys = clamp(ivec3(c.y - 1, c.y, c.y + 1), ivec3(0), ivec3(n.y - 1));
  if (V.boundary == 0u) {
    // One wrap for the 3 × 3 texels.
    ivec2 w = wrapCell(c, n);
    xs = ivec3(w.x == 0 ? n.x - 1 : w.x - 1, w.x, w.x == n.x - 1 ? 0 : w.x + 1);
    ys = ivec3(w.y == 0 ? n.y - 1 : w.y - 1, w.y, w.y == n.y - 1 ? 0 : w.y + 1);
  }
  Film f = Film(0.0, vec2(0.0));
  for (int j = 0; j < 3; j++) {
    for (int i = 0; i < 3; i++) {
      ivec2 t = ivec2(xs[i], ys[j]);
      float h = k == 0 ? texelFetch(film, t, 0).r : texelFetch(filmLevels, t, 0).r;
      f.h += wx[i] * wy[j] * h;
      f.g += vec2(sx[i] * wy[j], wx[i] * sy[j]) * h;
    }
  }
  f.g *= ratio;
  return f;
}

// The steps of the lattice of a pattern along each side of the grid, about one per `step` cells: whole numbers,
// computed in whole numbers (patternSteps in render.wgsl).
vec2 patternSteps(float step_) {
  int n = int(step_);
  return vec2(max((2 * gridSize() + n) / (2 * n), ivec2(1)));
}

// Value noise that repeats every `period` lattice steps, with its gradient (noiseSlope in render.wgsl).
vec3 noiseSlope(vec2 x, ivec2 period) {
  ivec2 i = ivec2(floor(x));
  vec2 f = x - floor(x);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  ivec2 i0 = wrapCell(i, period);
  ivec2 i1 = wrapCell(i + 1, period);
  float a = lattice(i0);
  float b = lattice(ivec2(i1.x, i0.y));
  float c = lattice(ivec2(i0.x, i1.y));
  float d = lattice(i1);
  float k1 = b - a;
  float k2 = c - a;
  float k3 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k3 * u.x * u.y, du.x * (k1 + k3 * u.y), du.y * (k2 + k3 * u.x));
}

// The waves of the film, a pattern that is fixed in the grid (slimeWaves in render.wgsl).
vec3 slimeWaves(vec2 p) {
  vec2 n = patternSteps(SLIME_WAVES);
  vec2 scale = n / vec2(gridSize()); // lattice steps per cell
  vec2 x = p * scale;
  vec3 a = noiseSlope(x, ivec2(n));
  vec3 b = noiseSlope(2.0 * x + vec2(19.7, 7.3), 2 * ivec2(n));
  return vec3((a.x + 0.25 * b.x) / 1.25, (a.yz + 0.5 * b.yz) * scale / 1.25);
}

// The beads on the film: small round drops at places that are fixed in the grid (slimeBeads in render.wgsl).
vec3 slimeBeads(vec2 p) {
  vec2 n = patternSteps(SLIME_BEADS);
  vec2 scale = n / vec2(gridSize()); // lattice steps per cell
  vec2 x = p * scale;
  ivec2 i = ivec2(floor(x));
  vec3 best = vec3(0.0);
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 k = i + ivec2(dx, dy);
      ivec2 w = wrapCell(k, ivec2(n));
      if (lattice(w + ivec2(7, 211)) > 0.25) continue;
      // The place of the bead in its step of the lattice, and its radius: 0.1 to 0.32 steps.
      vec2 o = vec2(lattice(w), lattice(w + ivec2(57, 113)));
      float r = 0.1 + 0.22 * lattice(w + ivec2(191, 31));
      vec2 d = x - (vec2(k) + o);
      float m = 1.0 - dot(d, d) / (r * r);
      if (m > best.x) best = vec3(m, -2.0 * d * scale / (r * r));
    }
  }
  if (best.x <= 0.0) return vec3(0.0);
  return vec3(best.x * best.x, 2.0 * best.x * best.yz);
}

// The light of the lamp on a wet surface with the normal n, less what a flat film shows (wetShine in render.wgsl).
vec2 wetShine(vec3 n) {
  vec3 half_ = normalize(SUN + vec3(0.0, 0.0, 1.0));
  float shine = max(dot(n, half_), 0.0);
  return vec2(pow(shine, 110.0), pow(shine, 10.0) - pow(half_.z, 10.0));
}

// The ground `bg` at p with the film of the slime on it (slimed in render.wgsl).
vec3 slimed(vec3 bg, vec2 p) {
  Film f = filmAt(p);
  if (f.h <= 0.0) return bg;
  float fine = clamp(3.0 - 2.0 * V.scale, 0.0, 1.0);
  float cov = smoothstep(0.0, 0.05, f.h);
  vec3 waves = slimeWaves(p);
  float wave = 1.0 + SLIME_RIPPLE * (2.0 * waves.x - 1.0);
  float h = f.h * wave;
  vec2 g = f.g * wave + f.h * SLIME_RIPPLE * 2.0 * waves.yz * fine;
  vec2 shine = wetShine(normalize(vec3(-V.slimeLight.z * g, 1.0)));
  float spark = shine.x;
  float bead = V.slimeLight.w * fine * smoothstep(0.15, 0.45, f.h);
  if (bead > 0.0) {
    vec3 beads = slimeBeads(p);
    vec2 glint = wetShine(normalize(vec3(-V.slimeLight.z * (g + bead * beads.yz), 1.0)));
    spark = max(shine.x, glint.x) + 0.25 * max(glint.y - shine.y, 0.0);
  }
  float depth = pow(clamp(h, 0.0, 1.0), 1.6);
  if (V.style == 2u) {
    float edge = smoothstep(0.0, 0.04, f.h) * (1.0 - smoothstep(0.05, 0.2, f.h));
    vec3 stain = mix(bg, V.slimeFx.rgb, V.slimeFx.a * depth) *
                 (1.0 - 0.04 * edge + V.slimeLight.y * cov * clamp(shine.y, -0.4, 0.1));
    return mix(stain, vec3(1.0), min(V.slimeLight.x * spark * cov, 1.0));
  }
  float wide = V.slimeLight.y * cov * clamp(shine.y, -0.15, 0.5);
  return max(bg + V.slimeFx.rgb * (V.slimeFx.a * depth + wide), vec3(0.0)) +
         vec3(min(V.slimeLight.x * spark * cov, 0.8));
}

#ifdef FRONT
// ---- The growth front (see render.wgsl, ADR 0060) ----
// Display only. The picture draws a skirt around young ground: a thin clear veil of slime on the ground, below the
// plasm. front-map.frag writes a coarse map of the young ground; this pass reads the texels around a pixel as a smooth
// hill.
uniform sampler2D youngMap; // the map of the growth front (front-map.frag)

const float SKIRT_RADIUS = 2.0;  // texels of the map from which a point takes the young ground around it
const float SKIRT_LOW = 0.04;    // the share of young ground around a point at which the skirt begins
const float SKIRT_HIGH = 0.3;    // and at which the skirt has its whole thickness
const float SKIRT_BODY = 0.09;   // the light that the whole skirt adds to the ground, and three times its share on paper
const float SKIRT_TINT = 0.5;    // how much of the colour of its strain the skirt takes; the rest is that of the slime
const float SKIRT_RELIEF = 0.35; // the height of the relief of the skirt, as a share of that of the film of the slime
const int FRONT_REACH = 9;       // cells that the skirt reaches from its plasm, at most: SKIRT_RADIUS texels and one more

struct Skirt {
  float h;   // the thickness of the skirt at a point, 0 to 1
  vec2 g;    // its gradient, per cell
  vec2 up;   // the slope of the young ground around the point: its plasm lies up this slope
  vec3 tint; // the colour of the strains of that young ground
};

// The skirt of the growth front at p (skirtAt in render.wgsl): the young ground around p is the mean of the texels of
// the map of the front within SKIRT_RADIUS texels, each with the weight (1 − r² / R²)³, so it is a round, smooth hill
// at any zoom. The skirt begins where the hill has the level SKIRT_LOW and has its whole thickness from SKIRT_HIGH on.
Skirt skirtAt(vec2 p) {
  Skirt k = Skirt(0.0, vec2(0.0), vec2(0.0), vec3(0.0));
  ivec2 n = levelSize(FRONT_LEVEL);
  vec2 ratio = vec2(n) / vec2(gridSize()); // texels per cell
  vec2 q = p * ratio - 0.5;                // in texels: texel i has its centre at i
  ivec2 c = ivec2(floor(q));
  float weight = 0.0;
  vec2 slopeW = vec2(0.0);
  vec4 young = vec4(0.0);
  vec2 slopeY = vec2(0.0);
  for (int j = -1; j <= 2; j++) {
    for (int i = -1; i <= 2; i++) {
      ivec2 at = c + ivec2(i, j);
      vec2 d = q - vec2(at);
      float near = 1.0 - dot(d, d) / (SKIRT_RADIUS * SKIRT_RADIUS);
      if (near <= 0.0) continue;
      float w = near * near * near;
      vec2 dw = -6.0 * near * near * d / (SKIRT_RADIUS * SKIRT_RADIUS);
      weight += w;
      slopeW += dw;
      // A texel outside a closed arena holds no young ground.
      ivec2 t = at;
      if (V.boundary == 0u) {
        t = wrapCell(at, n);
      } else if (any(lessThan(at, ivec2(0))) || any(greaterThanEqual(at, n))) {
        continue;
      }
      vec4 m = texelFetch(youngMap, t, 0);
      young += w * m;
      slopeY += dw * (m.x + m.y + m.z + m.w);
    }
  }
  float total = young.x + young.y + young.z + young.w;
  if (!(total > 1e-5 * weight)) return k;
  float around = total / weight;
  vec2 up = (slopeY * weight - total * slopeW) / (weight * weight) * ratio;
  float u = clamp((around - SKIRT_LOW) / (SKIRT_HIGH - SKIRT_LOW), 0.0, 1.0);
  k.h = u * u * (3.0 - 2.0 * u);
  k.g = 6.0 * u * (1.0 - u) / (SKIRT_HIGH - SKIRT_LOW) * up;
  k.up = up;
  k.tint = tint(young) / total;
  return k;
}

// The ground `bg` at p with the skirt `k` on it (skirtOn in render.wgsl): a clear veil in the colour of the slime and
// of its strain, with the waves of the film of the slime in its surface. The veil only adds light, and on paper it is
// a faint stain: the skirt has no dark rim.
vec3 skirtOn(vec3 bg, vec2 p, Skirt k) {
  float fine = clamp(3.0 - 2.0 * V.scale, 0.0, 1.0);
  vec3 ripple = slimeWaves(p);
  float swell = 1.0 + SLIME_RIPPLE * (2.0 * ripple.x - 1.0);
  float h = k.h * swell;
  vec2 g = k.g * swell + k.h * SLIME_RIPPLE * 2.0 * ripple.yz * fine;
  vec2 shine = wetShine(normalize(vec3(-SKIRT_RELIEF * V.slimeLight.z * g, 1.0)));
  vec3 body = mix(V.slimeFx.rgb, k.tint, SKIRT_TINT);
  float soft = V.slimeLight.y * k.h * max(shine.y, 0.0);
  float spark = min(V.slimeLight.x * k.h * shine.x, 0.8);
  if (V.style == 2u) {
    return mix(mix(bg, body, min(3.0 * SKIRT_BODY * h, 1.0)), vec3(1.0), min(spark + 0.5 * soft, 1.0));
  }
  return bg + body * (SKIRT_BODY * h + soft) + vec3(spark);
}

#if ENV
// How much of the skirt of the growth front shows at p, 0 to 1: nothing where a wall stands between p and the young
// ground that the skirt comes from, up the slope `up` of the young ground around p (skirtOpen in render.wgsl).
float skirtOpen(vec2 p, vec2 up) {
  float l = length(up);
  if (l <= 1e-12) return 1.0;
  vec2 dir = up / l;
  float open = 1.0;
  for (int k = 0; k < FRONT_REACH; k++) {
    vec2 q = p + dir * float(k) - 0.5;
    ivec2 c = ivec2(floor(q));
    vec2 u = q - floor(q);
    float a = mix(wallAt(c), wallAt(c + ivec2(1, 0)), u.x);
    float b = mix(wallAt(c + ivec2(0, 1)), wallAt(c + ivec2(1, 1)), u.x);
    open = min(open, 1.0 - smoothstep(-1.0, 0.0, mix(a, b, u.y)));
    if (open <= 0.0) break;
    vec4 t = trailAt(ivec2(floor(q + 0.5))) * V.gains;
    if (k > 0 && (t.x + t.y + t.z + t.w - V.fx.y) * V.exposure > 0.14) break;
  }
  return open;
}
#endif
#endif

// How much of the ground the plasm `v` hides, 0 to 1 (plasmCover in render.wgsl): the film of the slime does not show
// through a tube, in any style. The plasm hides its ground from the light 0.02 on, and all of it from 0.14 on.
float plasmCover(vec4 v) {
  return smoothstep(0.02, 0.14, (v.x + v.y + v.z + v.w) * V.exposure);
}
#endif

#ifdef SCENT
// ---- Scent view (SCENT; see render.wgsl and src/engine/scent.ts) ----

uniform sampler2D scent;       // food scent (r) and light repellent (g)
uniform sampler2D scentLevels; // the scent on a coarser map (scent-down.frag), zoomed out

const float SCENT_LOW = -2.0;              // log10 of the lowest level drawn: 0.01
const float SCENT_TOP = 6.0;               // powers of ten from 0.01 to the top of the glow: 10^4
const float SCENT_GLOW = 0.45;             // opacity of the glow at the top
const float SCENT_LINE = 0.8;              // opacity of the line
const float SCENT_PAPER_FILL = 1.5;        // the glow over paper, times this (see render.wgsl)
const float SCENT_FLAT = 1e-4;             // powers of ten per pixel below which the scent counts as flat
const float LN10 = 2.302585093;

struct Scent {
  vec2 v;
  vec2 gx;
  vec2 gy;
  float w; // the weight of the cells that hold scent among those read (0: none, in a wall)
};

// Clamped to the box, and outside the dish the cell inside the rim on the way to the centre (see scentTexel in
// render.wgsl).
ivec2 scentTexel(ivec2 c) {
  ivec2 s = gridSize();
  ivec2 q = clamp(c, ivec2(0), s - 1);
  if (V.boundary == 2u) {
    vec2 o = 0.5 * vec2(s);
    vec2 m = vec2(c) + 0.5 - o;
    float rim = DISH_FILL * 0.5 * float(min(s.x, s.y));
    if (dot(m, m) > rim * rim) q = ivec2(floor(o + m * ((rim - 0.75) * inversesqrt(dot(m, m)))));
  }
  return q;
}

// The bilinear mix of a (top left), b (top right), c (bottom left) and d (bottom right) at fraction f, without the
// corners that `open` weighs 0, with its gradient (see scentMix in render.wgsl).
Scent scentMix(vec2 a, vec2 b, vec2 c, vec2 d, vec2 f, vec4 open) {
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y) * open;
  vec4 wx = vec4(f.y - 1.0, 1.0 - f.y, -f.y, f.y) * open;
  vec4 wy = vec4(f.x - 1.0, -f.x, 1.0 - f.x, f.x) * open;
  float total = w.x + w.y + w.z + w.w;
  Scent r = Scent(vec2(0.0), vec2(0.0), vec2(0.0), 0.0);
  if (total <= 0.0) return r;
  r.w = total;
  vec2 sum = a * w.x + b * w.y + c * w.z + d * w.w;
  r.v = sum / total;
  r.gx = (a * wx.x + b * wx.y + c * wx.z + d * wx.w - r.v * (wx.x + wx.y + wx.z + wx.w)) / total;
  r.gy = (a * wy.x + b * wy.y + c * wy.z + d * wy.w - r.v * (wy.x + wy.y + wy.z + wy.w)) / total;
  return r;
}

// The 4 cells around p that a lookup reads; on the periodic grid the columns and rows are wrapped once (see
// scentCells in render.wgsl).
void scentCells(vec2 p, out ivec2 t[4]) {
  ivec2 s = gridSize();
  ivec2 i = ivec2(floor(p - 0.5));
  ivec2 x = ivec2(i.x, i.x + 1);
  ivec2 y = ivec2(i.y, i.y + 1);
  if (V.boundary == 0u) {
    ivec2 w = wrapCell(i, s);
    x = ivec2(w.x, w.x == s.x - 1 ? 0 : w.x + 1);
    y = ivec2(w.y, w.y == s.y - 1 ? 0 : w.y + 1);
  } else {
    x = clamp(x, ivec2(0), ivec2(s.x - 1));
    y = clamp(y, ivec2(0), ivec2(s.y - 1));
  }
  t[0] = ivec2(x.x, y.x);
  t[1] = ivec2(x.y, y.x);
  t[2] = ivec2(x.x, y.y);
  t[3] = ivec2(x.y, y.y);
  vec2 m = p - 0.5 * vec2(s);
  float rim = DISH_FILL * 0.5 * float(min(s.x, s.y));
  if (V.boundary == 2u && dot(m, m) > (rim - 1.5) * (rim - 1.5)) {
    // Near the rim: some of the 4 cells may lie outside the dish.
    t[0] = scentTexel(i);
    t[1] = scentTexel(i + ivec2(1, 0));
    t[2] = scentTexel(i + ivec2(0, 1));
    t[3] = scentTexel(i + ivec2(1, 1));
  }
}

// Bilinear over the 4 cells around p without the cells that `open` marks 0, with the gradient (see scentBilinear in
// render.wgsl).
Scent scentBilinear(vec2 p, vec4 open) {
  ivec2 t[4];
  scentCells(p, t);
  vec2 f = fract(p - 0.5);
  return scentMix(texelFetch(scent, t[0], 0).xy, texelFetch(scent, t[1], 0).xy, texelFetch(scent, t[2], 0).xy,
                  texelFetch(scent, t[3], 0).xy, f, open);
}

// Which of the 4 cells around p that scentBilinear() reads hold no wall: 1 open, 0 wall (see scentOpenAt in
// render.wgsl).
vec4 scentOpenAt(vec2 p) {
  ivec2 t[4];
  scentCells(p, t);
  return vec4(lessThan(vec4(texelFetch(shape, t[0], 0).r, texelFetch(shape, t[1], 0).r, texelFetch(shape, t[2], 0).r,
                            texelFetch(shape, t[3], 0).r), vec4(0.5)));
}

// The scent at p from the scent s at a point d cells away, with its logarithm going on in a straight line (see
// scentFrom in render.wgsl).
Scent scentFrom(Scent s, vec2 d) {
  vec2 k = exp(mix(vec2(0.0), (s.gx * d.x + s.gy * d.y) / max(s.v, vec2(1e-30)), greaterThan(s.v, vec2(0.0))));
  return Scent(s.v * k, s.gx * k, s.gy * k, s.w);
}

// The scent at p on the coarse map of level k, with the gradient per cell (see scentCoarse in render.wgsl).
Scent scentCoarse(vec2 p, int k) {
  ivec2 s = gridSize();
  ivec2 n = levelSize(k);
  vec2 ratio = vec2(n) / vec2(s);
  vec2 q = p * ratio - 0.5;
  ivec2 i = ivec2(floor(q));
  vec2 f = q - floor(q);
  ivec2 x = ivec2(i.x, i.x + 1);
  ivec2 y = ivec2(i.y, i.y + 1);
  if (V.boundary == 0u) {
    ivec2 w = wrapCell(i, n);
    x = ivec2(w.x, w.x == n.x - 1 ? 0 : w.x + 1);
    y = ivec2(w.y, w.y == n.y - 1 ? 0 : w.y + 1);
  } else {
    x = clamp(x, ivec2(0), ivec2(n.x - 1));
    y = clamp(y, ivec2(0), ivec2(n.y - 1));
  }
  vec3 a = texelFetch(scentLevels, ivec2(x.x, y.x), 0).xyz;
  vec3 b = texelFetch(scentLevels, ivec2(x.y, y.x), 0).xyz;
  vec3 c = texelFetch(scentLevels, ivec2(x.x, y.y), 0).xyz;
  vec3 d = texelFetch(scentLevels, ivec2(x.y, y.y), 0).xyz;
  vec4 open = vec4(a.z, b.z, c.z, d.z);
  vec4 mean = 1.0 / max(open, vec4(1e-30));
  Scent r = scentMix(a.xy * mean.x, b.xy * mean.y, c.xy * mean.z, d.xy * mean.w, f, open);
  r.gx *= ratio.x;
  r.gy *= ratio.y;
  return r;
}

// The opacity of the glow for a scent v (see scentGlow in render.wgsl).
float scentGlow(float v) {
  if (!(v > 0.0)) return 0.0;
  return SCENT_GLOW * clamp((log2(v) / log2(10.0) - SCENT_LOW) / SCENT_TOP, 0.0, 1.0);
}

// The opacity of the line where the ratio r (gradient g per cell) is 1 (see scentLine in render.wgsl).
float scentLine(float r, vec2 g) {
  if (!(r > 0.0)) return 0.0;
  float dt = max(length(g) * V.scale / (r * LN10), SCENT_FLAT);
  float d = abs(log2(r) / log2(10.0)) / dt;
  return (1.0 - smoothstep(0.25, 1.25, d)) * SCENT_LINE;
}

#if ENV
// Which of the 4 cells around p that bilinear() reads hold no wall: 1 open, 0 wall (see openCells in render.wgsl).
vec4 openCells(vec2 p, vec4 cells[9]) {
  ivec2 o = ivec2(floor(p - 0.5)) - ivec2(floor(p)) + 1;
  return vec4(lessThan(vec4(cells[o.y * 3 + o.x].r, cells[o.y * 3 + o.x + 1].r, cells[(o.y + 1) * 3 + o.x].r,
                            cells[(o.y + 1) * 3 + o.x + 1].r), vec4(0.5)));
}
#endif

// The scent at a sensor point p, as the view reads it at a pixel: from the coarse map at level k > 0, else from the 4
// cells around p without those of walls (see scentSensed in render.wgsl).
Scent scentSensed(vec2 p, int k) {
  if (k > 0) return scentCoarse(p, k);
  vec2 q = V.boundary == 1u ? clamp(p, vec2(0.5), vec2(gridSize()) - 0.5) : p;
  vec4 open = vec4(1.0);
#if ENV
  open = scentOpenAt(q);
#endif
  return scentFrom(scentBilinear(q, open), p - q);
}

// The line where the food steers an agent across its sensors as hard as a strand holds it (see scentSensorLine in
// render.wgsl).
float scentSensorLine(vec2 p, Scent s, int k) {
  vec2 g = vec2(s.gx.x, s.gy.x);
  float slope = length(g);
  if (!(slope > 0.0)) return 0.0;
  vec2 n = g / slope;
  float best = 0.0;
  float change = 0.0;
  for (int j = 0; j < 4; j++) {
    float h = V.scentHalf[j];
    float hold = V.scentHolds[j];
    if (!(h > 0.0) || !(hold > 0.0)) continue;
    float guess = slope * 2.0 * h / hold;
    if (guess < 0.05 || guess > 20.0) continue;
    Scent up = scentSensed(p + h * n, k);
    Scent down = scentSensed(p - h * n, k);
    if (up.w <= 0.0 || down.w <= 0.0) continue;
    float r = (up.v.x - down.v.x) / hold;
    if (r > best) {
      best = r;
      change = dot(vec2(up.gx.x, up.gy.x) - vec2(down.gx.x, down.gy.x), n) / hold;
    }
  }
  return scentLine(best, change * n);
}

// The view of the scent s at p over colour c: the glow of the food scent, its line, then the glow of the repellent
// (see scentView in render.wgsl).
vec3 scentView(vec2 p, Scent s, vec3 c, int k) {
  bool paperStyle = V.style == 2u;
  float fill = paperStyle ? SCENT_PAPER_FILL : 1.0;
  float repellent = scentGlow(s.v.y);
  vec3 o = mix(c, paperStyle ? vec3(0.0207, 0.2429, 0.033) : vec3(0.1383, 0.7091, 0.1623), scentGlow(s.v.x) * fill);
  o = mix(o, paperStyle ? vec3(0.0063, 0.1096, 0.0124) : vec3(0.3553, 0.9273, 0.3684),
          scentSensorLine(p, s, k));
  return mix(o, paperStyle ? vec3(0.4023, 0.024, 0.2555) : vec3(0.9216, 0.1742, 0.6301), repellent * fill);
}
#endif

vec3 scene(vec2 p, vec2 s) {
  // The whole net (ADR 0145) reads the field of the cells below, and not the trail.
  bool net = V.net.x != 0.0 && V.style != 3u;
#if ENV
  bool near = false;
  vec4 cells[9];
  if (V.frame.z != 0u) {
    // The cells the spline reads decide whether anything is painted near p (see scene in render.wgsl).
    shapeCells(ivec2(floor(p)), cells);
    for (int k = 0; k < 9; k++) near = near || cells[k] != vec4(0.0);
  }
  vec4 raw = net ? vec4(0.0) : near && V.scale <= 1.0 && wallBeside(p, cells) ? trailBesideWalls(p, cells) : trailFiltered(p);
#else
  vec4 raw = net ? vec4(0.0) : trailFiltered(p);
#endif
  // Balance strains (ADR 0113): each strain times its factor, 1 while it is off, before the black level goes off.
  vec4 v = levels(raw * V.gains);
  // Fine traces in the glow (ADR 0116): the height field holds the factor of each cell. In the gel it is in the height.
  if (net) v = partsFiltered(p) / max(V.exposure * (V.style == 1u ? V.look.x : 1.0), 1e-12);
  else if (V.style == 0u && V.look.z > 0.0) v *= heightFiltered(p);
  float grain = V.streamFx.x != 0.0 ? streaming(p) : 0.0;
  v *= 1.0 + STREAM_GAIN * grain;
  vec4 halo = texture(bloom, p / s);
  Flake f = Flake(vec3(0.0), vec3(0.0), 0.0, 0.0);
#if ENV
  Env e;
  if (near) {
    e = envAt(p, cells);
    f = flakeAt(p, e);
    if (V.frame.w != 0u) v += presence(e, cells, raw);
  }
#endif
  vec4 dots = V.style == 3u ? agentsAt(p) : vec4(0.0);
  vec3 base = V.background.rgb;
#ifdef SLIME
  // The film of the slime lies on the ground, the skirt of the growth front on the film, and the plasm on both
  // (ADR 0060): where the plasm covers the ground, the picture shows nothing of them. The flake of food, the trail and
  // all else lie on them. The agents style draws no skirt.
  bool filmy = (V.slime.z & 1u) != 0u;
#ifdef FRONT
  bool skirted = (V.slime.z & 2u) != 0u && V.style != 3u;
#else
  bool skirted = false;
#endif
  if (filmy || skirted) {
    float hidden = plasmCover(V.style == 3u ? dots : v);
    if (hidden < 1.0) {
      vec3 under = base;
      if (filmy) under = slimed(under, p);
#ifdef FRONT
      if (skirted) {
        Skirt k = skirtAt(p);
#if ENV
        // The skirt stays on the side of a wall on which its young ground lies (skirtOpen()).
        if (V.frame.z != 0u && k.h > 0.0) {
          float open = skirtOpen(p, k.up);
          k.h *= open;
          k.g *= open;
        }
#endif
        if (k.h > 0.0) under = skirtOn(under, p, k);
      }
#endif
      base = mix(under, base, hidden);
    }
  }
#endif
#if ENV
  if (near) base = substrate(f, base);
#endif
  vec3 c;
  // The veins, while the picture of the tubes shows (ADR 0099). The agents style draws none.
  Veins vein = Veins(vec4(0.0), vec2(0.0));
  if (V.gelFx.z != 0.0 && V.style != 3u) vein = veinsAt(p);
  if (V.style == 1u) c = gel(p, v, base, f, vein) * (1.0 - STREAM_DARK * grain);
  else if (V.style == 2u) c = paper(v, base, vein.deep);
  else if (V.style == 3u) c = glow(dots, vec4(0.0), base, vec4(0.0));
  else c = glow(v, halo, base, vein.deep);
#if ENV
  if (near) {
    c += e.light * (V.style == 2u ? vec3(-0.04, -0.03, -0.12) : vec3(0.22, 0.2, 0.12));
  }
#endif
#ifdef SCENT
  // The view lies below the flake of food and the walls (see scene in render.wgsl).
  Scent sc;
  int level = int(V.scentFx.x);
  if (level > 0) {
    sc = scentCoarse(p, level);
  } else {
    vec2 q = V.boundary == 1u ? clamp(p, vec2(0.5), vec2(gridSize()) - 0.5) : p;
    vec4 open = vec4(1.0);
#if ENV
    if (near) open = openCells(q, cells);
#endif
    sc = scentFrom(scentBilinear(q, open), p - q);
  }
  c = mix(scentView(p, sc, c, level), c, f.cover);
#endif
#if ENV
  if (near) {
    c = walls(c, e);
  }
  if (V.streamFx.w != 0.0 && V.frame.z != 0u) c = electrodes(c, p);
#endif
  return c;
}

void main() {
  // GL has its origin bottom-left; the view maps a top-left pixel grid (as in WebGPU).
  vec2 frag = vec2(gl_FragCoord.x, V.canvas.y - gl_FragCoord.y);
  vec2 p = (frag - 0.5 * V.canvas) * V.scale + V.center;
  vec2 s = vec2(gridSize());
  // How much of the pixel lies in the arena: a ramp one pixel wide across the box edge and the dish rim.
  float inside = 1.0;
  if (V.boundary == 1u) inside = cover(min(min(p.x, p.y), min(s.x - p.x, s.y - p.y)));
  else if (V.boundary == 2u) inside = cover(DISH_FILL * 0.5 * min(s.x, s.y) - distance(p, 0.5 * s));
  vec3 space = V.background.rgb * (V.style == 2u ? 0.92 : 0.55);
  vec3 c = space;
  // One call: a GPU that runs both sides of a branch (SwiftShader in CI) would draw the scene twice.
  if (inside > 0.0) {
    vec3 inner = scene(p, s);
    c = inside >= 1.0 ? inner : mix(c, inner, inside);
  }
  // A periodic lattice (ADR 0026): its copies show dimmed in the free space beside it (see render.wgsl).
  if (V.fx.z < 1.0) {
    float edge = cover(min(min(p.x, p.y), min(s.x - p.x, s.y - p.y)));
    c = mix(mix(space, clamp(c, vec3(0.0), vec3(1.0)), V.fx.z), c, edge);
  }
  uvec2 px = uvec2(gl_FragCoord.xy);
  float n = hash(px) - hash(px + uvec2(7919u, 104729u));
  result = vec4(srgb(clamp(c, vec3(0.0), vec3(1.0))) + n / 255.0, 1.0);
}
