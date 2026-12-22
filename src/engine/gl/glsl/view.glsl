// Shared by the WebGL2 view passes (render.frag, height.frag): the View block and grid lookups.
// ENV is defined by programs.ts: 1 compiles in the food, light and walls (see render.wgsl).
precision highp float;
precision highp int;
precision highp sampler2D;

// std140 = the layout of `struct View` in render.wgsl, filled by packView() in render.ts.
layout(std140) uniform View {
  vec2 canvas;
  vec2 center;
  float scale;
  float exposure;
  uint style;
  uint boundary;
  vec4 colors[4];
  vec4 background;
  uvec4 frame; // frame counter, strain count, overlays on/off, occupancy on/off (collision mode)
  vec4 fx;     // bloom strength, black level, copies (packView), level of the trail's map (0 to 4)
  // The stream of the plasm: drawn (1) or not (0), the phases of its pattern and of its swing. w is not of the stream:
  // 1 while an electrode may be painted (ADR 0047).
  vec4 streamFx;
  // gel style: the white in the colour of the thinnest gel, the ground that it hides; z: 1 while the picture draws
  // the veins (ADR 0099), in every style that draws the trail; w: the share of the agents of this frame in the mean of
  // the agents per cell (count-mean.frag, ADR 0113)
  vec4 gelFx;
  vec4 scentFx; // scent view: map level (0 to 3), unused, unused, unused
  vec4 scentHalf;  // scent view: half the spread of the sensors of up to 4 strains (0: none), cells
  vec4 scentHolds; // scent view: the hold of a strand of each, as a difference of food scent (scentSensors())
  // The slime: the steps that ran so far, the life time of the slime in steps, what the frame draws (1 the film of
  // the slime, 2 the skirt of the growth front), unused.
  uvec4 slime;
  vec4 slimeFx;    // the slime: the colour of its body, linear RGB, and how much of it full slime shows
  vec4 slimeLight; // the slime: its highlight, its wide light, the height of its relief, the height of its beads
  // The looks of ADR 0113: Detail from agents (0: off), the height of `density` agents in a cell, Gel depth, Clear thin
  // gel.
  vec4 look;
  vec4 gains; // the factor of each strain for Balance strains (ADR 0113), 1 while it is off
} V;

// The dish's diameter as a share of the grid's short side (DISH_FILL in common.wgsl, ADR 0027).
const float DISH_FILL = 0.945;

// The samplers of the view passes. WebGL2 promises 16 samplers to a fragment shader (MAX_TEXTURE_IMAGE_UNITS), and the
// fullest render program uses all 16 since ADR 0113: these 5, the 5 at the top of render.frag (bloom, heights, stream,
// trailLevels, veins), and with ENV, SLIME, FRONT and SCENT: poles, film, filmLevels, youngMap, scent and scentLevels.
// A new sampler in the render pass needs a program variant without another one, or a texture shared by two.
uniform sampler2D trail;
uniform sampler2D shape; // outline distances and light (shape.frag)
uniform sampler2D occ;   // agents per cell, kept in collision mode only
uniform sampler2D counts; // the agents that moved into each cell in the step, one strain per channel
// The mean of the agents per cell over the last frames, 4 strains (count-mean.frag, ADR 0113); read for Detail from
// agents.
uniform sampler2D agentMean;

out vec4 result;

ivec2 gridSize() { return textureSize(trail, 0); }

// v wrapped into [0, n), in integers, and a cell coordinate wrapped into a periodic grid of n cells: wrapAxis and
// wrapCell in common.glsl. A float floor(v / n) is not exact on every GPU (ADR 0023).
// - Less than one period outside the grid, as every tap of a view that shows the grid about once is: comparisons, then
//   one addition or subtraction of n. That is the cell the remainder gives, and an integer remainder is slow on Apple
//   GPUs (ADR 0028).
// - Farther out, in the copies of a view zoomed out or panned away: the remainder.
int wrapAxis(int v, int n) {
  if (v >= -n && v < 2 * n) return v < 0 ? v + n : (v >= n ? v - n : v);
  return v >= 0 ? v % n : n - 1 - (-1 - v) % n;
}
ivec2 wrapCell(ivec2 c, ivec2 n) { return ivec2(wrapAxis(c.x, n.x), wrapAxis(c.y, n.y)); }

// The cell at c as texel coordinates: wrapped (periodic), or (−1, −1) outside the arena (cellXY in render.wgsl). The
// lookups read their texel here, with no index of the cell and no division to get the coordinates back from it.
ivec2 cellXY(ivec2 c) {
  ivec2 s = gridSize();
  if (V.boundary == 0u) return wrapCell(c, s);
  if (any(lessThan(c, ivec2(0))) || any(greaterThanEqual(c, s))) return ivec2(-1);
  return c;
}

vec4 trailAt(ivec2 c) {
  ivec2 q = cellXY(c);
  return q.x < 0 ? vec4(0.0) : texelFetch(trail, q, 0);
}

// The share of each strain in the trail v; strain A where there is none.
vec4 strainMix(vec4 v) {
  float t = v.x + v.y + v.z + v.w;
  return t > 1e-6 ? v / t : vec4(1.0, 0.0, 0.0, 0.0);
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

// The mean of the agents in cell c, per strain; none outside the arena (ADR 0113).
vec4 meanCell(ivec2 c) {
  ivec2 q = cellXY(c);
  return q.x < 0 ? vec4(0.0) : texelFetch(agentMean, q, 0);
}

// The mean of the agents of all strains around cell c, by a binomial filter over 3 × 3 cells: the gel height.
float meanSmooth(ivec2 c) {
  float sum = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      float w = float((2 - abs(i)) * (2 - abs(j))) / 16.0;
      sum += w * dot(meanCell(c + ivec2(i, j)), vec4(1.0));
    }
  }
  return sum;
}

// Texels per side of a coarse map of level k (1 and up), of the trail or of the scent (see levelSize in render.wgsl).
ivec2 levelSize(int k) { return (gridSize() + ((1 << k) - 1)) >> k; }

const float SHAPE_RANGE = 4.0; // cells; outline distances in `shape` are clamped to ± this (shape.frag)
const int FRONT_LEVEL = 2;         // the map of the growth front has texels of 2^2 = 4 cells per side (ADR 0060)
const float SKIRT_STEPS = 150.0;   // steps in which the skirt of a cell goes, by the factor e (5 min)
const float SKIRT_RISE = 8.0;      // steps in which the skirt of a cell comes
const float PRESENCE = 0.9;      // tone-curve input of an occupied food cell (render.frag presence())
const float PRESENCE_RAMP = 1.5; // cells inside the food outline over which presence fades in

// The texel of `shape` for a grid cell: wrapped on the periodic grid, else clamped to the arena; outside the dish, the
// cell inside the rim on the way to the centre (see shapeIndex in render.wgsl).
ivec2 shapeTexel(ivec2 c) {
  ivec2 s = gridSize();
  ivec2 q = clamp(c, ivec2(0), s - 1);
  if (V.boundary == 0u) {
    q = wrapCell(c, s);
  } else if (V.boundary == 2u) {
    vec2 o = 0.5 * vec2(s);
    vec2 m = vec2(c) + 0.5 - o;
    float rim = DISH_FILL * 0.5 * float(min(s.x, s.y));
    if (dot(m, m) > rim * rim) q = ivec2(floor(o + m * ((rim - 0.75) * inversesqrt(dot(m, m)))));
  }
  return q;
}

// A cell of `shape` (shapeTexel()).
vec4 shapeAt(ivec2 c) {
  return texelFetch(shape, shapeTexel(c), 0);
}

// How much the agent in cell q (cellXY) shows on food: 0 without an agent or outside the food, rising to 1 over
// the outer PRESENCE_RAMP cells inside the outline (see presenceWeight in render.wgsl).
float presenceWeight(ivec2 q, float food) {
  if (q.x < 0 || texelFetch(occ, q, 0).r < 0.5) return 0.0;
  return smoothstep(0.0, PRESENCE_RAMP, food);
}
