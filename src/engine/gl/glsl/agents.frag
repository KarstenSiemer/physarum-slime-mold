// One fragment per agent (texel of the agent texture), after tools.glsl. Mirrors ../../shaders/agents.wgsl.
// mode 0 advance (several agents per cell), 1 claim and 2 settle (one agent per cell, ADR 0008).

uniform sampler2D agentsIn;
uniform sampler2D scent;
uniform sampler2D claims; // highest claim key per cell (collision mode); in mode 3 the counts of the step
uniform sampler2D clearance; // per clearance tile (walls.frag)
uniform int agentWidth;
uniform int mode;
#if !TERRITORY
uniform sampler2D order; // mode 0: the id of the agent of each texel, in y (order.frag PASS 3, ADR 0142)
#endif
#if TERRITORY
// Mode 3, the respawns that the budget pays (`pay` in agents.wgsl, ADR 0100): the state of the sinks (sinks.frag PASS
// 3), texel (1, s) with the budget of strain s in y (and texel (0, s) with its covered foods in w, for the drift of
// mode 1). Mode 3 reads the counts of the step (paid.vert), texel 2 the respawns that wait, a lane per strain, through
// `claims`, which only mode 2 needs for the claims: so the pass has 16 samplers with slime that repels too.
uniform sampler2D paidState;
#endif

out vec4 result;

// Sensors check the cells between the agent and the sensor for walls: programs.ts compiles the pass with and without
// the check, and gl/sim.ts uses the one with it while the environment may hold walls (SENSE_WALLS in agents.wgsl).
#ifndef SENSE_WALLS
#define SENSE_WALLS 0
#endif
// Saturating trail perception of the extended model (SATURATE in agents.wgsl, ADR 0022): programs.ts compiles the pass
// with it, and gl/sim.ts uses that one only while K = P.model.x is above 0.
#ifndef SATURATE
#define SATURATE 0
#endif
// Thick trail and uneven steps (`//#if THICK` in agents.wgsl): programs.ts compiles the pass with it, and gl/sim.ts uses
// that one only while a strain has a rule of them (params.ts thickOn()). Never with TERRITORY.
#ifndef THICK
#define THICK 0
#endif
// The way back of plasm that starves (`//#if BACK` in agents.wgsl, ADR 0133), and the sensors that flee slime (`//#if
// REPEL`, ADR 0134): programs.ts compiles the pass with them, and gl/sim.ts uses that one only while they are on. The
// numbers of the way back are in tools.glsl.
#ifndef REPEL
#define REPEL 0
#endif
#if REPEL
uniform sampler2D repellent; // the repellent of slime as the step before left it (repel.frag)
#endif

#if SHUT
// True while a move walks its way (openWay()), so that wallIn() and clearPath() count the light too (ADR 0132).
bool moving = false;
#endif

// A wall at w, a cell that a walk enters, wrapped into the periodic grid; never outside a closed arena (wallIn in
// agents.wgsl).
bool wallIn(ivec2 w) {
  ivec2 size = ivec2(W(), H());
  if (any(lessThan(w, ivec2(0))) || any(greaterThanEqual(w, size))) return false;
#if SHUT
  vec4 e = texelFetch(env, w, 0);
  if (!isWall(e) && !(moving && isShut(e))) return false;
#else
  if (!isWall(texelFetch(env, w, 0))) return false;
#endif
  return P.cfg.z != 2u || distance(vec2(w) + 0.5, 0.5 * vec2(size)) <= dishRadius();
}

// The next cell along an axis of n cells: around the periodic grid, or past the edge of a closed arena.
int stepAxis(int v, int s, int n) {
  int u = v + s;
  if (P.cfg.z != 0u) return u;
  return u < 0 ? u + n : (u >= n ? u - n : u);
}

const float CORNER = 1e-3;
// The most cells a walk enters, as WALK in agents.wgsl: 92 for a sensor 64 cells away, 13 for a move of 8 cells.
const int WALK = 92;

// The clearance of the tile that holds the cell of p (walls.frag); 0 outside a closed arena (clearanceAt in
// agents.wgsl).
int clearanceAt(vec2 p) {
  if (P.extra.y == 0u) return 0;
  ivec2 q = cellXY(ivec2(floor(p)));
  if (q.x < 0) return 0;
  return int(texelFetch(clearance, q / CLEAR_TILE, 0).r);
}

// False if the segment from p to q passes through a wall, for moves and sensors; below the clearance `clear` of the
// start cell no wall is near enough. Mirrors clearPath in agents.wgsl.
bool clearPath(vec2 p, vec2 q, int clear) {
#if SHUT
  // The clearance counts the walls alone, so a move walks every cell on its way for the light.
  if (P.extra.y == 0u && !moving) return true;
#else
  if (P.extra.y == 0u) return true;
#endif
  ivec2 c = ivec2(floor(p));
  ivec2 end = ivec2(floor(q));
  ivec2 span = abs(end - c);
#if SHUT
  if (span.x + span.y < 2 || (!moving && max(span.x, span.y) < clear)) return true;
#else
  if (span.x + span.y < 2 || max(span.x, span.y) < clear) return true;
#endif
  vec2 d = q - p;
  ivec2 s = ivec2(sign(d));
  float len = length(d);
  vec2 t = vec2(2.0);
  vec2 dt = vec2(2.0);
  if (s.x != 0) {
    t.x = (float(c.x) + (d.x > 0.0 ? 1.0 : 0.0) - p.x) / d.x;
    dt.x = 1.0 / abs(d.x);
  }
  if (s.y != 0) {
    t.y = (float(c.y) + (d.y > 0.0 ? 1.0 : 0.0) - p.y) / d.y;
    dt.y = 1.0 / abs(d.y);
  }
  // w is c wrapped into the periodic grid, kept step by step (cellAt wraps the same way).
  ivec2 size = ivec2(W(), H());
  ivec2 w = P.cfg.z == 0u ? wrapCell(c, size) : c;
  for (int k = 0; k < WALK; k++) {
    bool needX = c.x != end.x;
    bool needY = c.y != end.y;
    if (!needX && !needY) break;
    if (needX && needY && abs(t.x - t.y) * len < CORNER) {
      int wx = stepAxis(w.x, s.x, size.x);
      int wy = stepAxis(w.y, s.y, size.y);
      if (wallIn(ivec2(wx, w.y)) || wallIn(ivec2(w.x, wy))) return false;
      c += s;
      w = ivec2(wx, wy);
      t += dt;
    } else if (needX && (!needY || t.x < t.y)) {
      c.x += s.x;
      w.x = stepAxis(w.x, s.x, size.x);
      t.x += dt.x;
    } else {
      c.y += s.y;
      w.y = stepAxis(w.y, s.y, size.y);
      t.y += dt.y;
    }
    if (c != end && wallIn(w)) return false;
  }
  return true;
}
#if SHUT

// Whether an agent may move from p to q, in the cell c: neither c nor a cell on the way is a wall or shut by light
// (openWay in agents.wgsl).
bool openWay(vec2 p, vec2 q, ivec2 c, int clear) {
  if (!habitable(c) || isShut(texelFetch(env, c, 0))) return false;
  moving = true;
  bool clean = clearPath(p, q, clear);
  moving = false;
  return clean;
}
#endif
#if TERRITORY

// What the sensors read of the flow of each strain while the rules of stage 4 run, lane s for strain s, from the flow
// of the step before (PASS 5 of flow.frag, ADR 0075): the mean pressure of its four lanes (`pressure` in agents.wgsl,
// ADR 0070), and what the sink of each cell takes over the conductivity of the cell (`takes` in agents.wgsl). Two
// targets in place of the four pressures, so that the pass samples 14 textures, of the 16 that every device has.
uniform sampler2D pressures;
uniform sampler2D takes;

// Whether the cell q holds a tube of strain s: a conductivity above 0, as the update of the flow of the step before
// left it.
bool tubeAt(ivec2 q, int s) { return flowMemoryOf(uint(s), q).z > 0.0; }

// What the cell of an agent of strain s gives its sensors (driftOf in agents.wgsl, ADR 0075): whether it holds a tube
// of s, and what a sensor on a cell without a tube of s reads, the mean pressure there less `so` times take / G; and the
// drift of one food (ADR 0100, part B): the drift of s over the foods that its last flow pass covered, at least one
// (texel (0, s) of the state, w; sinks.frag PASS 3).
struct Drift {
  bool on;
  float ground;
  float weight;
};

Drift driftOf(vec2 pos, int s, float so) {
  ivec2 q = cellXY(ivec2(floor(pos)));
  if (q.x < 0 || !tubeAt(q, s)) return Drift(false, 0.0, 0.0);
  float weight = P.drift[s] / max(1.0, texelFetch(paidState, ivec2(0, s), 0).w);
  return Drift(true, texelFetch(pressures, q, 0)[s] - so * texelFetch(takes, q, 0)[s], weight);
}
#endif

// The sensor at p of an agent at pos; a wall between them reads BLOCKED too (sense in agents.wgsl, ADR 0020).
#if TERRITORY
float sensed(vec2 pos, vec2 p, int s, int clear) {
#else
float sense(vec2 pos, vec2 p, int s, int clear) {
#endif
  // The cell as coordinates straight from the wrap (cellXY): cellCoord() of its index would divide.
  ivec2 c = cellXY(ivec2(floor(p)));
#if SENSE_WALLS
  if (!habitable(c) || !clearPath(pos, p, clear)) return BLOCKED;
#else
  if (!habitable(c)) return BLOCKED;
#endif
  ivec2 q = c;
  vec2 sc = texelFetch(scent, q, 0).xy;
#if SATURATE
  vec4 t = texelFetch(trail, q, 0);
  t = t / (1.0 + t / P.model.x);
  return dot(t, P.attraction[s]) + P.food[s] * sc.x - P.light[s] * sc.y;
#else
  return dot(texelFetch(trail, q, 0), P.attraction[s]) + P.food[s] * sc.x - P.light[s] * sc.y;
#endif
}
#if TERRITORY

// What the sensor at p reads while the rules of stage 4 run: minus the drift of one food (`d.weight`) times the mean pressure of
// its flow at the cell of the sensor if it holds a tube of the strain, else times the ground of the agent's cell `d`;
// nothing more for an agent off the tubes (sense in agents.wgsl, ADR 0070, ADR 0075). A blocked sensor stays blocked.
float sense(vec2 pos, vec2 p, int s, int clear, Drift d) {
  float read = sensed(pos, p, s, clear);
  if (read == BLOCKED || !d.on) return read;
  ivec2 q = cellXY(ivec2(floor(p)));
  float v = d.ground;
  if (tubeAt(q, s)) v = texelFetch(pressures, q, 0)[s];
  return read - d.weight * v;
}
#endif

#if THICK
// The longest step, as STEP_MAX in agents.wgsl.
const float STEP_MAX = 8.0;

// k: the trail of strain s Look ahead cells from p along the heading h, as a share of Thick trail, at most 1; 0 outside
// a closed arena (thickness in agents.wgsl).
float thickness(vec2 p, float h, int s) {
  ivec2 q = cellXY(ivec2(floor(p + P.lookAhead[s] * dir(h))));
  if (q.x < 0) return 0.0;
  return min(texelFetch(trail, q, 0)[s] / P.thickTrail[s], 1.0);
}

#if BACK
// Extra sensor distance of an agent at p, which falls while the wall of its tube gets old (addedLook in agents.wgsl).
float addedLook(vec2 p, int s) {
  float ticks = floor(flowMemoryOf(uint(s), cellXY(ivec2(floor(p)))).y * 0.5);
  float age = min(1.0, ticks * (1.0 / WALL_TICKS));
  return P.sensorAdd[s] - age * max(0.0, P.sensorAdd[s] - WALL_ADD);
}
#endif
#endif
#if BACK
float exactly(float v) { return uintBitsToFloat(floatBitsToUint(v) ^ P.slime.w); }
vec2 exactly(vec2 v) { return uintBitsToFloat(floatBitsToUint(v) ^ P.slime.w); }

// The smell of new food at the sensor at p of an agent at pos, and what the sensor reads with it (smellAt and smelled in
// agents.wgsl, ADR 0143).
float smellAt(vec2 pos, vec2 p, int s, float so) {
  float there = smellOf(flowMemoryOf(uint(s), cellXY(ivec2(floor(p)))).w);
  if (there <= 0.0) return 0.0;
  int cells = int(ceil(so));
  vec2 part = exactly((p - pos) * exactly(1.0 / float(max(cells, 1))));
  for (int j = 0; j < cells; j++) {
    ivec2 q = cellXY(ivec2(floor(exactly(pos + exactly(float(j) * part)))));
    if (q.x < 0) return 0.0;
    vec4 m = flowMemoryOf(uint(s), q);
    if (m.y < F.c.z) {
      if (smellOf(m.w) <= 0.0) return 0.0;
      break;
    }
  }
  return exactly(exactly((1.0 / SMELL) * there) * exactly(P.scent.x * exactly(1.0 / exactly(1.0 - P.scent.z))));
}

float smelled(vec2 pos, vec2 p, int s, int clear, float so) {
  float read = sense(pos, p, s, clear);
  if (read == BLOCKED) return read;
  float smell = smellAt(pos, p, s, so);
  if (smell <= 0.0) return read;
  return exactly(exactly(read) + exactly(P.food[s] * smell));
}
#endif
#if REPEL
// The repellent of slime at the sensor at p that reads `read`, and whether one sensor lies better than another over it
// (slimeAt and better in agents.wgsl, ADR 0134).
float slimeAt(vec2 p, float read) {
  if (read == BLOCKED) return 0.0;
  return texelFetch(repellent, cellXY(ivec2(floor(p))), 0).x;
}

bool better(float a, float ra, float b, float rb) { return ra == rb ? a > b : a - b > ra - rb; }

#endif
// Jones 2010, Fig. 3, then the random turn pCD.
float steer(vec4 a, int s, inout uint rng, int clear) {
  float sa = P.sensorAngle[s];
#if THICK
  // On thick trail the sensors lie farther ahead, by the cube of k at the heading before the turn.
  float k = thickness(a.xy, a.z, s);
#if BACK
  float so = P.sensorOffset[s] + addedLook(a.xy, s) * (k * k * k);
#else
  float so = P.sensorOffset[s] + P.sensorAdd[s] * (k * k * k);
#endif
#else
  float so = P.sensorOffset[s];
#endif
  float ra = P.rotationAngle[s];
#if TERRITORY
  // The cell of the agent, read once for its three sensors (ADR 0075).
  Drift d = driftOf(a.xy, s, so);
  float f = sense(a.xy, a.xy + so * dir(a.z), s, clear, d);
  float l = sense(a.xy, a.xy + so * dir(a.z - sa), s, clear, d);
  float r = sense(a.xy, a.xy + so * dir(a.z + sa), s, clear, d);
#elif BACK
  float f = smelled(a.xy, a.xy + so * dir(a.z), s, clear, so);
  float l = smelled(a.xy, a.xy + so * dir(a.z - sa), s, clear, so);
  float r = smelled(a.xy, a.xy + so * dir(a.z + sa), s, clear, so);
#else
  float f = sense(a.xy, a.xy + so * dir(a.z), s, clear);
  float l = sense(a.xy, a.xy + so * dir(a.z - sa), s, clear);
  float r = sense(a.xy, a.xy + so * dir(a.z + sa), s, clear);
#endif
  float h = a.z;
#if REPEL
  float sf = slimeAt(a.xy + so * dir(a.z), f);
  float sl = slimeAt(a.xy + so * dir(a.z - sa), l);
  float sr = slimeAt(a.xy + so * dir(a.z + sa), r);
  if (better(f, sf, l, sl) && better(f, sf, r, sr)) {
    // keep heading
  } else if (better(l, sl, f, sf) && better(r, sr, f, sf)) {
    h += rand(rng) < 0.5 ? ra : -ra;
  } else if (better(r, sr, l, sl)) {
    h += ra;
  } else if (better(l, sl, r, sr)) {
    h -= ra;
  }
#else
  if (f > l && f > r) {
    // keep heading
  } else if (f < l && f < r) {
    h += rand(rng) < 0.5 ? ra : -ra;
  } else if (l < r) {
    h += ra;
  } else if (r < l) {
    h -= ra;
  }
#endif
  if (rand(rng) < P.randomTurn[s]) h = rand(rng) * TAU;
  return h - TAU * floor(h / TAU);
}

// Whether a step senses and turns before its move (senses() in agents.wgsl, ADR 0027): moving first, a step senses
// and turns for the moves of the step before, and the first step after a reset moves with the start heading; sensing
// first, every step senses.
bool senses() { return P.grid.w > 0u || P.model.w > 0.0; }

#if FLOW
// Starvation (starved in agents.wgsl, ADR 0029): an agent dies with the chance death · half² / (D² + half²), D the
// flow memory of its cell for its strain.
bool starved(vec4 a, uint i) {
  ivec2 q = cellXY(ivec2(floor(a.xy)));
  if (q.x < 0) return false;
  float d = flowMemoryOf(bitsOf(a) & 3u, q).x;
  uint r = rngSeed(i, STARVE);
#if SUPPLY
  // Without supply an agent starves with the full chance, whatever the flow memory says (ADR 0132).
#if BACK
  if (outOf(flowMemoryOf(bitsOf(a) & 3u, q).w)) return rand(r) < F.e.x;
#else
  if (cutOff(flowMemoryOf(bitsOf(a) & 3u, q).w)) return rand(r) < F.e.x;
#endif
#endif
  return rand(r) < F.e.x * F.e.y / (d * d + F.e.y);
}

#endif
#if BACK
// The direction of WAYS in which the supply of its strain AHEAD cells away is greatest, or −1 where no free way leads to
// more supply than here (homeward in agents.wgsl, ADR 0133).
float homeward(vec4 a, uint i) {
  uint s = bitsOf(a) & 3u;
  int clear = clearanceAt(a.xy);
  float best = supplyIn(flowMemoryOf(s, cellXY(ivec2(floor(a.xy)))).w);
  float h = -1.0;
  uint r = rngSeed(i, HOMEWARD);
  uint first = uint(rand(r) * float(WAYS));
  for (uint k = 0u; k < WAYS; k++) {
    float t = float((first + k) % WAYS) * (TAU / float(WAYS));
    vec2 p = a.xy + AHEAD * dir(t);
    ivec2 q = cellXY(ivec2(floor(p)));
    if (q.x < 0) continue;
    float there = supplyIn(flowMemoryOf(s, q).w);
#if SHUT
    if (there > best && openWay(a.xy, p, q, clear)) {
#else
    if (there > best && clearPath(a.xy, p, clear)) {
#endif
      best = there;
      h = t;
    }
  }
  return h;
}

// Whether a hop of the supply from the cell c along o is open (hopOpen in agents.wgsl).
bool hopOpen(ivec2 c, ivec2 o) {
  for (int j = 1; j <= HOP_CELLS; j++) {
    ivec2 k = cellXY(c + j * o);
    if (!habitable(k)) return false;
#if SHUT
    if (isShut(texelFetch(env, k, 0))) return false;
#endif
  }
  return true;
}

// The hop of the supply that leads to the most supply, or none where no open hop leads to more than here (hopHome in
// agents.wgsl, ADR 0143).
vec2 hopHome(vec4 a, uint i) {
  uint s = bitsOf(a) & 3u;
  ivec2 c = ivec2(floor(a.xy));
  float best = supplyIn(flowMemoryOf(s, cellXY(c)).w);
  vec2 hop = vec2(0.0);
  uint r = rngSeed(i, HOP);
  uint first = uint(rand(r) * 9.0);
  for (uint k = 0u; k < 9u; k++) {
    int n = int((first + k) % 9u);
    ivec2 o = ivec2(n % 3 - 1, n / 3 - 1);
    ivec2 q = cellXY(ivec2(floor(a.xy + float(HOP_CELLS) * vec2(o))));
    if (n == 4 || q.x < 0) continue;
    float there = supplyIn(flowMemoryOf(s, q).w);
    if (there > best && hopOpen(c, o)) {
      best = there;
      hop = float(HOP_CELLS) * vec2(o);
    }
  }
  return hop;
}

// One step of a dead agent on its way back (goBack in agents.wgsl, ADR 0143).
void goBack(inout vec4 a, uint i) {
  ivec2 q = cellXY(ivec2(floor(a.xy)));
  if (q.x < 0 || outOf(flowMemoryOf(bitsOf(a) & 3u, q).w)) {
    a.z = 0.0;
    return;
  }
  float h = homeward(a, i);
  if (h < 0.0) {
    a.xy = wrapPos(a.xy + hopHome(a, i));
    return;
  }
  a.xy = wrapPos(a.xy + AHEAD * dir(h));
}

// The tube body without the ticks of the wall.
float bodyOf(float y) { return y - 2.0 * floor(y * 0.5); }

// Whether a step leads to new food (leads in agents.wgsl).
bool leads(float here, float there) { return smellOf(there) > 0.0 && smellOf(there) >= smellOf(here); }

// The walls of the tubes (ADR 0143): whether a tube that starves lets the plasm in, whether the wall of a thick tube or of a new
// arm holds it, and whether one of them stops the step from `at` to `p` (letsIn, holds, armHolds and stopped in agents.wgsl).
bool letsIn(vec4 here, vec4 there, uint i) {
  if (there.x >= CLOSED_BELOW || there.y < F.c.z || here.x < CLOSED_BELOW || leads(here.w, there.w)) return true;
  uint r = rngSeed(i, LUMEN);
  return rand(r) * CLOSED_BELOW < there.x;
}

bool holds(vec4 here, vec4 there, uint i) {
  if (here.y < F.c.z || there.y < F.c.z) return false;
  float full = exactly(bodyOf(here.y) * exactly(F.b.x + here.x));
  float less = exactly(bodyOf(there.y) * exactly(F.b.x + there.x));
  float g = min(here.z, full);
  if (g <= exactly(HOLD_FROM * full) || exactly(there.z * full) >= exactly(HOLD_SHARE * exactly(g * less))) return false;
  uint r = rngSeed(i, WALL);
  return rand(r) >= LEAVE;
}

bool armHolds(ivec2 start, ivec2 end, vec4 there, uint s, uint i) {
  float ticks = floor(there.y * 0.5);
  if (ticks <= WALL_TICKS || ticks > 2.0 * WALL_TICKS) return false;
  float t = texelFetch(trail, start, 0)[s];
  if (t <= ARM_TRAIL || texelFetch(trail, end, 0)[s] >= ARM_SHARE * t) return false;
  uint r = rngSeed(i, WALL);
  return rand(r) >= LEAVE;
}

bool stopped(vec2 at, vec2 p, uint s, uint i) {
  ivec2 start = cellXY(ivec2(floor(at)));
  ivec2 end = cellXY(ivec2(floor(p)));
  if (start.x < 0 || end.x < 0) return false;
  vec4 here = flowMemoryOf(s, start);
  vec4 there = flowMemoryOf(s, end);
  return !letsIn(here, there, i) || holds(here, there, i) || armHolds(start, end, there, s, i);
}

// Whether a step into the cell q lays its trail (laysTrail in agents.wgsl, ADR 0143). points.vert draws the deposit of an agent
// with the bit MOVED, and nothing else reads the bit here: growth never runs with these rules.
bool laysTrail(vec2 at, ivec2 q, uint s, uint i) {
  vec4 m = flowMemoryOf(s, q);
  ivec2 start = cellXY(ivec2(floor(at)));
  if (m.x >= CLOSED_BELOW || m.y < F.c.z) return true;
  if (start.x >= 0 && leads(flowMemoryOf(s, start).w, m.w)) return true;
  uint r = rngSeed(i, LAY);
  return rand(r) * CLOSED_BELOW < m.x;
}

#endif
// Shrinkage: an agent alive at the start of the step dies with the shrink probability, and while growth runs in the
// wound of a cut or under a wall (removed() in tools.glsl, ADR 0039). Returns false if it is dead. Clears the markers
// of the last step.
bool shrinkage(inout vec4 a, uint i) {
  uint s = bitsOf(a) & 3u;
  bool alive = (bitsOf(a) & ALIVE) != 0u;
  if (alive) {
    uint r = rngSeed(i, SHRINK);
    alive = rand(r) >= P.scent.w;
  }
#if BACK
  if (alive) {
    alive = !starved(a, i);
    if (!alive) a.z = ON_WAY;
  }
#elif FLOW
  if (alive) alive = !starved(a, i);
#endif
  if (alive) alive = !removed(a);
  a.w = float(s | (alive ? ALIVE : 0u));
  return alive;
}

bool canClaim(vec4 a, int c, int clear) {
#if TERRITORY
  // While the rules of stage 4 run, also a cell of the territory of the agent's strain (ADR 0068).
  if (!inTerritory(c, bitsOf(a) & 3u)) return false;
#endif
#if SHUT
  return c >= 0 && c != cellOf(a.xy) && openWay(a.xy, destination(a), cellCoord(c), clear) && vacant(c);
#else
  return habitable(c) && c != cellOf(a.xy) && vacant(c) && clearPath(a.xy, destination(a), clear);
#endif
}

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  // The id names the agent: every random draw takes it. The sort moves agents that share cells (mode 0), and with one
  // agent per cell the slot is the id. The rules of stage 4 run only there.
  uint i = uint(t.y * agentWidth + t.x);
#if !TERRITORY
  if (mode == 0) i = uint(texelFetch(order, t, 0).y);
#endif
  vec4 a = texelFetch(agentsIn, t, 0);
  if (i >= P.grid.z) {
    result = a;
    return;
  }
  int s = int(bitsOf(a) & 3u);
  if (mode == 0) {
    bool alive = shrinkage(a, i);
    Spot spot = placement(a, i);
    if (spot.cell >= 0) {
      // A tool puts the agent here instead of its move: it deposits nothing in this step.
      a = vec4(spot.pos, spot.heading, float(uint(s) | ALIVE));
    } else if (alive) {
      uint rng = rngSeed(i, STEER);
      int clear = clearanceAt(a.xy);
      float h = a.z;
      if (senses()) h = steer(a, s, rng, clear);
#if THICK
      // On thick trail the step is longer, by k at the heading after the turn. Then a draw of the stream STEER, after
      // those of steer(), makes it shorter or longer.
      float base = P.stepSize[s] + P.stepAdd[s] * thickness(a.xy, h, s);
      float uneven = 1.0 + P.stepNoise[s] * (2.0 * rand(rng) - 1.0);
      vec2 p = a.xy + min(base * uneven, STEP_MAX) * dir(h);
#else
      vec2 p = a.xy + P.stepSize[s] * dir(h);
#endif
      ivec2 to = cellXY(ivec2(floor(p)));
#if BACK
      // The wall of a tube that stops the step is as a wall of the grid: no cell to go to (agents.wgsl, ADR 0143).
      if (stopped(a.xy, p, uint(s), i)) to = ivec2(-1);
#endif
#if SHUT
      if (openWay(a.xy, p, to, clear)) {
#else
      if (habitable(to) && clearPath(a.xy, p, clear)) {
#endif
#if BACK
        vec2 at = a.xy;
#endif
        a.xy = wrapPos(p);
        a.z = h;
#if BACK
        if (laysTrail(at, to, uint(s), i)) a.w += float(MOVED);
#else
        a.w += float(MOVED);
#endif
      } else {
        uint b = rngSeed(i, BLOCK);
        a.z = rand(b) * TAU;
      }
    }
#if BACK
    if ((bitsOf(a) & ALIVE) == 0u && a.z < 0.0) goBack(a, i);
#endif
  } else if (mode == 1) {
#if TERRITORY
    vec4 found = a;
#endif
    bool alive = shrinkage(a, i);
#if TERRITORY
    // A death that the model makes gives its plasm back to the budget (ADR 0100); the cut and a wall take it away.
    if ((bitsOf(found) & ALIVE) != 0u && !alive && !removed(found)) a.w += float(DIED);
    if (placement(a, i).cell >= 0 && respawns(a, i)) {
      // A respawn waits for the budget: mode 3 draws for it.
      a.w += float(WAITS);
    } else if (placement(a, i).cell >= 0) {
#else
    if (placement(a, i).cell >= 0) {
#endif
      // A tool's spot is claimed like a move (points.vert kind 1); the agent stays as it is until mode 2.
      a.w += float(WANTS | PLACE);
    } else if (alive) {
      uint rng = rngSeed(i, STEER);
      int clear = clearanceAt(a.xy);
      if (senses()) a.z = steer(a, s, rng, clear);
      if (canClaim(a, cellOf(destination(a)), clear)) a.w += float(WANTS);
    }
#if TERRITORY
  } else if (mode == 3) {
    // Each of the n respawns of strain s that wait claims its cell with the chance min(1, max(0, B) / n) and a draw of
    // its own (`pay` in agents.wgsl).
    uint bits = bitsOf(a);
    if ((bits & WAITS) != 0u) {
      int s = int(bits & 3u);
      float waiting = texelFetch(claims, ivec2(2, 0), 0)[s];
      float chance = min(1.0, max(0.0, texelFetch(paidState, ivec2(1, s), 0).y) / waiting);
      uint rng = rngSeed(i, PAY_RESPAWN);
      if (rand(rng) < chance) a.w += float(WANTS | PLACE);
    }
#endif
  } else {
    uint bits = bitsOf(a) & (ALIVE | 3u);
    if ((bitsOf(a) & PLACE) != 0u) {
      // The winner of the spot's cell goes there. A loser stays as it is: dead (inoculate), or where it was (cut).
      Spot spot = placement(vec4(a.xyz, float(bits)), i);
      if (spot.cell >= 0 && texelFetch(claims, cellCoord(spot.cell), 0).r == claimKey(i)) {
        a.xyz = vec3(spot.pos, spot.heading);
        bits |= ALIVE;
#if TERRITORY
        // A respawn that came to life costs one from the budget (ADR 0100).
        if ((bitsOf(a) & WAITS) != 0u) bits |= REBORN;
#endif
      }
    } else if ((bits & ALIVE) != 0u) {
      vec2 p = destination(a);
      int c = cellOf(p);
      // Moving inside the own cell is always allowed; otherwise the claim must have won.
      bool ok = habitable(c) && c == cellOf(a.xy);
#if SHUT
      // In a lit cell not even that, as under a wall.
      ok = ok && !isShut(texelFetch(env, cellCoord(c), 0));
#endif
      if (!ok && canClaim(a, c, clearanceAt(a.xy))) ok = texelFetch(claims, cellCoord(c), 0).r == claimKey(i);
      if (ok) {
        a.xy = wrapPos(p);
        bits |= MOVED;
      } else {
        uint b = rngSeed(i, BLOCK);
        a.z = rand(b) * TAU;
      }
    }
    a.w = float(bits);
  }
  result = a;
}
