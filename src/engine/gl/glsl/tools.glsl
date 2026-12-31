// The agent tools, after common.glsl, for the agent pass (agents.frag) and the claim points (points.vert kind 1),
// which both need the cell of a tool's spot. Mirrors openCell and placement in ../../shaders/agents.wgsl.

uniform sampler2D trail; // of the step before, a lane per strain
uniform sampler2D env;
uniform sampler2D occ; // agents per cell at the start of the step (collision mode); kind 5: cells taken so far

// The setting Light shuts the way (`//#if SHUT` in ../../shaders/agents.wgsl, ADR 0132) and the supply from the foods
// (`//#if SUPPLY`): programs.ts compiles the agent pass and the claim points with them only while they are on.
#ifndef SHUT
#define SHUT 0
#endif
#ifndef SUPPLY
#define SUPPLY 0
#endif
// The joined rules (ADR 0133, ../../joined.ts): growth on the trail (`//#if TRAIL` in ../../shaders/agents.wgsl) and the
// way back (`//#if BACK`). Only the agent pass has them, since agents share cells there.
#ifndef TRAIL
#define TRAIL 0
#endif
#ifndef BACK
#define BACK 0
#endif
#if TRAIL
const float TRAIL_LEAST = 0.45; // low levels of a tube of the strain, as in agents.wgsl
const float TRAIL_MOST = 18.0;
#endif
#if BACK
const float ON_WAY = -1.0; // the heading of a dead agent on its way back
const float AHEAD = 6.0;
const uint WAYS = 8u;
const float ALIVE_FROM = 0.01;
const uint HOMEWARD = 22u;
const uint HOP = 26u;
const int HOP_CELLS = 3;
const float CLOSED_BELOW = 0.01; // Empty tubes close (ADR 0143)
const uint LUMEN = 23u;
const uint LAY = 25u;
const float HOLD_FROM = 0.1; // The wall of a thick tube holds its plasm (ADR 0143)
const float HOLD_SHARE = 0.25;
const float LEAVE = 0.05;
const uint WALL = 24u;
const float WALL_TICKS = 500.0; // The wall of a tube (ADR 0143)
const float WALL_ADD = 15.0;
const float ARM_TRAIL = 9.5; // The wall of a new arm (ADR 0143)
const float ARM_SHARE = 0.5;
const float SMELL = 1000.0; // The smell of new food (ADR 0143)

// The smell and the supply in the lane w of the flow memory, and whether the ground is cut off (../../shaders/agents.wgsl).
float smellOf(float w) { return w >= 0.0 ? 0.0 : floor((-1.0 - w) * 0.5); }
float supplyIn(float w) { return w >= 0.0 ? 1.0 : -1.0 - w - 2.0 * smellOf(w); }
bool outOf(float w) { return w < 0.0 && supplyIn(w) <= 0.0; }
#endif

// Separate random streams, so a tool or shrinkage never shifts the steering draws.
const uint STEER = 0u;
const uint TOOL = 1u;
const uint SHRINK = 2u;
const uint BLOCK = 3u;

bool habitable(int c) { return c >= 0 && !isWall(texelFetch(env, cellCoord(c), 0)); }

// The same for a cell as cellXY() gives it, without the division of cellCoord().
bool habitable(ivec2 q) { return q.x >= 0 && !isWall(texelFetch(env, q, 0)); }

bool vacant(int c) { return texelFetch(occ, cellCoord(c), 0).r < 0.5; }

// A cell a tool may put an agent in: habitable, and with the rule empty at the start of the step (ADR 0008). Only
// the rule reads `occ`.
#if SHUT
// With Light shuts the way also not lit (ADR 0132).
bool openCell(int c) {
  return habitable(c) && !isShut(texelFetch(env, cellCoord(c), 0)) && (P.cfg.w == 0u || vacant(c));
}
#else
bool openCell(int c) { return habitable(c) && (P.cfg.w == 0u || vacant(c)); }
#endif

vec2 randomIn(vec2 center, float radius, inout uint rng) {
  float r = radius * sqrt(rand(rng));
  return center + r * dir(rand(rng) * TAU);
}

// Where a tool puts an agent in this step (ADR 0023): a position, its heading and its cell, or cell −1 for none.
struct Spot {
  vec2 pos;
  float heading;
  int cell;
};

// The territory of each strain (ADR 0068; `//#if TERRITORY` in ../../shaders/agents.wgsl): programs.ts compiles the
// agent pass and the claim points with it, and gl/sim.ts uses them only while the rules of stage 4 run, always with
// the flow. An agent moves and comes to life only onto a cell of the territory of its strain.
#ifndef TERRITORY
#define TERRITORY 0
#endif
#if TERRITORY
uniform highp usampler2D territory; // bit s while the cell lies in the territory of strain s (territory.frag)

// Whether the cell at q (cellXY()) lies in the territory of strain s; never outside a closed arena.
bool inTerritoryAt(ivec2 q, uint s) { return q.x >= 0 && (texelFetch(territory, q, 0).r & (1u << s)) != 0u; }

// The same for the index of a cell, or −1.
bool inTerritory(int c, uint s) { return c >= 0 && inTerritoryAt(cellCoord(c), s); }
#endif

// Flow in the tubes (ADR 0029; `//#if FLOW` in ../../shaders/agents.wgsl): programs.ts compiles the agent pass and the
// claim points with it, and gl/sim.ts uses them only while the flow is on. Without it the source is the one of the
// code before.
#ifndef FLOW
#define FLOW 0
#endif
#if FLOW
// Every strain has a flow of its own (ADR 0031): the memory of the flow of strain A, and of strains B, C and D. A scene
// with fewer strains binds the memory of strain A in their place, and no agent reads it there.
uniform sampler2D flowMemory; // x flow memory, y tube body (flow.frag)
uniform sampler2D flowMemory1;
uniform sampler2D flowMemory2;
uniform sampler2D flowMemory3;
layout(std140) uniform Flow {
  vec4 a;
  vec4 b;
  vec4 c; // z: the tube body below which a cell holds no tube
  vec4 d;
  vec4 e; // death, half², birth, birth from
} F;
const uint STARVE = 9u; // streams 4 to 6: growth.glsl; 7 and every 7 + k * 65536: the start (init.frag)
const uint RESPAWN = 8u;
const uint PAY_RESPAWN = 13u;

// The memory of the flow of strain s at cell q (a layer of `flowMemory` in agents.wgsl).
vec4 flowMemoryOf(uint s, ivec2 q) {
  if (s == 1u) return texelFetch(flowMemory1, q, 0);
  if (s == 2u) return texelFetch(flowMemory2, q, 0);
  if (s == 3u) return texelFetch(flowMemory3, q, 0);
  return texelFetch(flowMemory, q, 0);
}

// Where the flow brings a dead agent to life, or cell −1 (respawn in agents.wgsl): the agent draws one random point of
// the grid. If its cell is open and holds a tube of the agent's strain, the agent comes to life there with the chance
// birth · (D − from) / (1 − from), D the flow memory of the cell for that strain. While the cut is held, a point in its
// wound is no respawn point (ADR 0041).
Spot respawn(vec4 a, uint i) {
  Spot none = Spot(a.xy, a.z, -1);
  if ((bitsOf(a) & ALIVE) != 0u) return none;
  uint rng = rngSeed(i, RESPAWN);
#if BACK
  // On its way back an agent comes to life where it is, on food in every tube (agents.wgsl, ADR 0133, ADR 0143). Until then it
  // draws no other cell.
  if (a.z < 0.0) {
    ivec2 at = cellXY(ivec2(floor(a.xy)));
    if (!openCell(indexOf(at)) || (P.tool.w == 2.0 && toolDistance(a.xy, P.tool.xy) < P.tool.z)) return none;
    vec4 here = flowMemoryOf(bitsOf(a) & 3u, at);
    if (outOf(here.w) || here.y < F.c.z) return none;
    if (here.x < ALIVE_FROM && texelFetch(env, at, 0).g <= 0.0) return none;
    return Spot(a.xy, rand(rng) * TAU, indexOf(at));
  }
#endif
  float rx = rand(rng);
  float ry = rand(rng);
  vec2 p = vec2(rx * float(W()), ry * float(H()));
  if (P.tool.w == 2.0 && toolDistance(p, P.tool.xy) < P.tool.z) return none;
  ivec2 q = cellXY(ivec2(floor(p)));
  int c = indexOf(q);
  if (!openCell(c)) return none;
#if TERRITORY
  // While the rules of stage 4 run, only onto the territory of the agent's strain (ADR 0068). No draw.
  if (!inTerritoryAt(q, bitsOf(a) & 3u)) return none;
#endif
  vec4 m = flowMemoryOf(bitsOf(a) & 3u, q);
#if SUPPLY
  // No dead agent comes to life where the supply is out (ADR 0132). No draw.
#if BACK
  if (outOf(m.w)) return none;
#else
  if (cutOff(m.w)) return none;
#endif
#endif
#if TRAIL
  // Growth on the trail (agents.wgsl, ADR 0133).
  float near = texelFetch(trail, q, 0)[bitsOf(a) & 3u] / P.slimeLow[bitsOf(a) & 3u];
  if (m.x * m.x >= F.e.y && near >= TRAIL_LEAST && near <= TRAIL_MOST &&
      rand(rng) < P.electrode.w * (1.0 - P.electrode.y * texelFetch(env, q, 0).b)) {
    return Spot(wrapPos(p), rand(rng) * TAU, c);
  }
#endif
  if (m.y < F.c.z || rand(rng) >= F.e.z * (m.x - F.e.w) / (1.0 - F.e.w)) return none;
  return Spot(wrapPos(p), rand(rng) * TAU, c);
}
#endif

// An alive agent whose cell is a wall: a wall was painted onto it (underWall in agents.wgsl, ADR 0038). Only while a
// wall may lie over an alive agent (P.extra.w above 0, decision 8; gl/sim.ts painted).
// With Light shuts the way an agent in a lit cell counts as one under a wall, also without P.extra.w (ADR 0132).
bool underWall(vec4 a) {
#if SHUT
  if ((bitsOf(a) & ALIVE) == 0u) return false;
  ivec2 q = cellXY(ivec2(floor(a.xy)));
  if (q.x < 0) return false;
  vec4 e = texelFetch(env, q, 0);
  return (P.extra.w > 0u && isWall(e)) || isShut(e);
#else
  if (P.extra.w == 0u || (bitsOf(a) & ALIVE) == 0u) return false;
  ivec2 q = cellXY(ivec2(floor(a.xy)));
  return q.x >= 0 && isWall(texelFetch(env, q, 0));
#endif
}

// While growth runs (P.growth.x: Gf, 0 without growth or without its test), an alive agent in the wound of a held cut
// or under a wall dies (removed in agents.wgsl, ADR 0039); without growth, placement() puts it elsewhere.
bool removed(vec4 a) {
  if (P.growth.x == 0u) return false;
  return (P.tool.w == 2.0 && toolDistance(a.xy, P.tool.xy) < P.tool.z) || underWall(a);
}

// Whether the cell c of the grid holds plasm of strain s (hasPlasm in agents.wgsl, ADR 0131).
bool hasPlasm(int c, uint s) { return texelFetch(trail, cellCoord(c), 0)[int(s)] >= P.slimeLow[int(s)]; }

// Inoculate takes a dead agent of the tool's strain to a random point of the brush, never a living one; cut takes a
// living agent in the wound to the first point outside it whose cell is open. An agent under a wall goes the cut's way,
// with or without a tool, and outside the wound while the cut is held (ADR 0038). In the extended model it goes back
// into its colony: a cell with plasm of its strain, near it (ADR 0131). In the Jones model it goes to the first of 8 random
// points of the grid. While growth runs, such an agent is dead already (removed(), ADR 0039). A pure function of the
// agent after shrinkage, so the claim pass, the claim points and the settle pass find the same spot.
Spot placement(vec4 a, uint i) {
  bool walled = underWall(a);
#if FLOW
  if (P.tool.w == 0.0 && !walled) return respawn(a, i);
#else
  if (P.tool.w == 0.0 && !walled) return Spot(a.xy, a.z, -1); // no tool held: the usual step
#endif
  uint rng = rngSeed(i, TOOL);
  uint bits = bitsOf(a);
  bool alive = (bits & ALIVE) != 0u;
  bool cut = P.tool.w == 2.0;
  if (P.tool.w == 1.0 && !alive && float(bits & 3u) == P.tool2.x && rand(rng) < P.tool2.y) {
    vec2 p = randomIn(P.tool.xy, P.tool.z, rng);
    int c = cellOf(p);
    if (openCell(c)) return Spot(wrapPos(p), rand(rng) * TAU, c);
  } else if (walled || (cut && alive && toolDistance(a.xy, P.tool.xy) < P.tool.z)) {
    if (P.model.z == 0.0) {
      float reach = 2.0 * (cut ? max(8.0, P.tool.z) : 8.0);
      if (walled) reach = max(reach, float(P.extra.w));
      float last = walled ? reach : 2.0 * reach;
      for (; reach <= last; reach *= 2.0) {
        for (int k = 0; k < 8; k++) {
          // One draw after the other: GLSL does not fix the order of two calls in a constructor.
          float u = rand(rng);
          float v = rand(rng);
          vec2 p = a.xy + reach * vec2(2.0 * u - 1.0, 2.0 * v - 1.0);
          int c = cellOf(p);
          if (!openCell(c) || (cut && toolDistance(p, P.tool.xy) < P.tool.z)) continue;
          if (hasPlasm(c, bits & 3u)) return Spot(wrapPos(p), a.z, c);
        }
      }
    } else {
      for (int k = 0; k < 8; k++) {
        vec2 p = vec2(rand(rng) * float(W()), rand(rng) * float(H()));
        int c = cellOf(p);
        if (openCell(c) && (!cut || toolDistance(p, P.tool.xy) >= P.tool.z)) return Spot(wrapPos(p), a.z, c);
      }
    }
  }
#if FLOW
  return respawn(a, i);
#else
  return Spot(a.xy, a.z, -1);
#endif
}

#if TERRITORY
// Whether the spot of the dead agent a is a respawn of the flow, and not a dab of the tool Inoculate (respawns in
// agents.wgsl, ADR 0100): the test of the tool with its draws, which placement() makes first.
bool respawns(vec4 a, uint i) {
  uint bits = bitsOf(a);
  if ((bits & ALIVE) != 0u) return false;
  if (P.tool.w != 1.0 || float(bits & 3u) != P.tool2.x) return true;
  uint rng = rngSeed(i, TOOL);
  if (rand(rng) >= P.tool2.y) return true;
  return !openCell(cellOf(randomIn(P.tool.xy, P.tool.z, rng)));
}
#endif
