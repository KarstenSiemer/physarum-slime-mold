// Flow in the tubes (ADR 0029), after common.glsl. Mirrors ../../shaders/flow.wgsl, where the model is described:
// PASS 0 is `update` (the memory of each cell), PASS 1 is `pressure` (one iteration of the pressure of the four lanes).
// The port of every site and strain takes three passes (`blocks` and `sites` in flow.wgsl): PASS 2 is `blocks`, a texel
// per block of the list of cells and strain; PASS 3 looks at the blocks of a site, a texel per site, strain and lane
// of 64; PASS 4 takes the least of the lanes, a texel per site and strain. PASS 5, only with the rules of stage 4, is
// what the sensors read of the flow of a strain (`takes` in flow.wgsl, ADR 0075).
//
// With the joined rules (JOINED, ADR 0143) the solver runs in place of PASS 1 (`find`, `gather`, `links` and `solve` in
// flow.wgsl). A texel per block of 8 × 8 cells: PASS 6 finds the quarters with a tube, and PASS 7 the blocks at work.
// PASS 8 gives the roots of the conductances, PASS 9 the levels of the pressure. Two iterations take two passes (ADR 0150):
// PASS 10 is the first one and writes only the pressure; PASS 11 works out the flux of the first one again, then does the
// second one and writes the pressure and the flux. PASS 8, 10 and 11 draw a square for each block (blocks.vert), so a block
// at rest costs nothing.

// The flow takes the sinks of its strain while the rules of stage 4 run (ADR 0070; `//#if TERRITORY` in
// ../../shaders/flow.wgsl): programs.ts compiles the update and the pressure with it, and gl/sim.ts uses them only
// then. Without it the source is the one of the code before.
#ifndef TERRITORY
#define TERRITORY 0
#endif
// The flow over 8 neighbours (ADR 0086; `//#if EIGHT` in ../../shaders/flow.wgsl): programs.ts compiles the update and
// the pressure with it, and gl/sim.ts uses them only then.
#ifndef EIGHT
#define EIGHT 0
#endif
// The supply from the foods (`//#if SUPPLY` in ../../shaders/flow.wgsl, ADR 0132): programs.ts compiles the update with
// it, and gl/sim.ts uses it only while Supply reach is above 0.
#ifndef SUPPLY
#define SUPPLY 0
#endif
#ifndef SHUT
#define SHUT 0
#endif
// The solver of the joined rules (`//#if JOINED` in ../../shaders/flow.wgsl, ADR 0143), always with EIGHT and with flux.glsl
// before this file: programs.ts compiles the update and the solver with it, and gl/sim.ts uses them only then.
#ifndef JOINED
#define JOINED 0
#endif
#if JOINED
precision highp usampler2D;
#endif
const int SITES = 256; // FLOW_SITES in flow.ts
layout(std140) uniform Flow {
  vec4 a; // I0, gamma, rate, recover
  vec4 b; // base, food conductivity, ghost conductivity, omega
  vec4 c; // weight, body rate, body low, fresh memory
  vec4 d; // memory floor, trail low, 1 / (trail full − trail low), site count
  vec4 e; // death, half², birth, birth from (tools.glsl, agents.frag)
  vec4 f; // reference cell x, y, the strain of the pass, blocks of `cells`
  vec4 g; // steps that a lane keeps its roles, pressure limit of a site, 1 / (the part of it where the flux falls)
  vec4 sites[SITES]; // its first cell x, y; its cells in `cells`: from z, w of them (sites.ts FlowSites)
#if TERRITORY
  // The constants of the rules of stage 4 after the sites (territory.ts packTerritory()): the chances of the push, the
  // constants of the sinks (sinks.frag), and in x of `take` what the sinks of a strain take together, in units of I0.
  vec4 push[2];
  vec4 sinks;
  vec4 take;
#endif
} U;

uniform sampler2D env;
uniform sampler2D memory; // x flow memory, y tube body, z conductivity, w above 0 the roles of a site that gives or takes
#if PASS == 0
#if JOINED
uniform usampler2DArray fluxIn; // the flux that the solver keeps (flux.glsl)
uniform sampler2D smellIn; // the smell of new food and its signal after the step before (smells in flow.wgsl)
uniform sampler2D smelling; // PASS 12
#else
uniform sampler2D pressureIn;
#endif
uniform sampler2D trail;
#elif PASS == 1
uniform sampler2D pressureIn;
uniform sampler2D pressureBefore;
// 1 and 2: the first two iterations of a step take the pressure of the reference cell off (RECENTRE in flow.wgsl).
uniform int recentre;
#elif PASS == 5
// The pressure of the strain as the flow of the step before left it.
uniform sampler2D pressureIn;
#elif PASS == 12
uniform sampler2D pressureIn;
#elif PASS == 7
uniform usampler2D quarters; // PASS 6
uniform usampler2D blocksBefore; // PASS 7 of the step before, for the same strain
#elif PASS == 8
uniform usampler2D blocks; // PASS 7
uniform sampler2D smellIn; // the smell and its signal of this step
#elif PASS == 9
uniform usampler2D blocks; // PASS 7
uniform sampler2D pressureIn;
// 1 in the first iteration of a step.
uniform int first;
#elif PASS == 10 || PASS == 11
uniform sampler2D pressureIn;
uniform usampler2DArray fluxIn;
uniform usampler2D roots; // PASS 8
uniform sampler2D levels; // PASS 9
uniform int first;
#if PASS == 11
uniform sampler2D pressureMid; // PASS 10
#endif
#elif PASS < 5
// The cells of every site, as indices y · W + x, W per row of the texture, and −1 for no cell (siteCells in
// flow.wgsl).
uniform sampler2D cells;
// Per block of `cells` and strain (blockHits in flow.wgsl): x the first entry of the block that covers its site,
// counted in the block, or −1. Block b of strain s is texel (b % W, s · hitRows + b / W).
uniform sampler2D hits;
uniform int hitRows;
#endif
#if PASS == 2
// The memory of strains B, C and D (`memory` is that of strain A); a scene with fewer strains binds strain A in their
// place, and no texel reads it there.
uniform sampler2D memory1;
uniform sampler2D memory2;
uniform sampler2D memory3;
// The row after the strains, which asks for no tube: where each food smells (sourceOf in flow.wgsl, ADR 0143).
uniform int bareRow;
#elif PASS == 4
// The hit of each lane of PASS 3: texel (site, strain · 64 + lane), x the block, y the entry in it; −1 for none.
uniform sampler2D lanes;
// The ports of the step before (`ports` in flow.wgsl): texel (site, strain), x the port, y the port before it.
uniform sampler2D portsIn;
#endif
#if PASS < 2 || PASS == 9 || PASS == 12
// The ports of this step: texel (site, strain), x the port of the site, y its port in the step before; −1 for none.
uniform sampler2D ports;
#endif
#if TERRITORY && (PASS < 2 || PASS == 5)
// The state of the sinks of every strain (sinks.frag PASS 3), texel (k, strain): the update reads the copy of the step
// before, the pressure the copy of this step. PASS 5 reads the copy that the flow of the step before wrote.
uniform sampler2D state;
#endif
#if TERRITORY && (PASS == 1 || PASS == 5)
// The sink rates of the strain of this step (sinks.frag PASS 0), with a minus sign for a sink; for PASS 5 those of
// the step before.
uniform sampler2D rates;
#endif

#if PASS == 5
// Lane s of two targets, which gl/sim.ts masks to the lane of the strain of the pass.
layout(location = 0) out vec4 result;
layout(location = 1) out vec4 share;
#elif PASS == 11
layout(location = 0) out vec4 result; // the pressure
layout(location = 1) out uvec4 edge0; // the flux, a layer each (flux.glsl)
layout(location = 2) out uvec4 edge1;
layout(location = 3) out uvec4 edge2;
#elif PASS >= 6 && PASS <= 8
out uvec4 result;
#elif PASS == 0 && JOINED
layout(location = 0) out vec4 result; // the memory
layout(location = 1) out vec4 smellOut;
#else
out vec4 result;
#endif

#if PASS < 2 || PASS == 9 || PASS == 12
// The port of site i for the strain of the pass in this step, or −1 (port in flow.wgsl).
int port(int i) { return int(texelFetch(ports, ivec2(i, int(U.f.z)), 0).x); }
#endif

// The cell at c as coordinates inside the grid if it is open: inside the arena and no wall. Else (−1, −1).
ivec2 openXY(ivec2 c) {
  ivec2 q = cellXY(c);
  if (q.x < 0) return q;
  if (isWall(texelFetch(env, q, 0))) return ivec2(-1);
  return q;
}

// The conductance of an edge: two half cells in series, the harmonic mean. 0 if one cell does not conduct.
float edge(float a, float b) {
  if (a <= 0.0 || b <= 0.0) return 0.0;
  return 2.0 * a * b / (a + b);
}
#if EIGHT && (PASS < 2 || PASS == 8 || PASS == 10 || PASS == 11)

// The weights of an axis edge and of a diagonal edge over 8 neighbours (AXIS and DIAG in flow.wgsl, ADR 0086). U.g.w is
// 1 then: no pass reads it, the CPU copy does.
const float AXIS = 0.414213568; // √2 − 1
const float DIAG = 0.292893231; // 1 − 1/√2

// The diagonal neighbour of the cell p at p + o, as openXY() gives it, if the two cells beside the edge, a and b, are
// open too (diagonalXY in flow.wgsl); else (−1, −1).
ivec2 diagonalXY(ivec2 p, ivec2 o, ivec2 a, ivec2 b) {
  if (a.x < 0 || b.x < 0) return ivec2(-1);
  return openXY(p + o);
}
#endif
#if PASS == 8 || PASS == 10 || PASS == 11

// The sign bit of the first half of the roots says that the cell gives or takes (GIVES in flow.wgsl).
const uint GIVES = 0x8000u;
#endif
#if PASS == 10 || PASS == 11
const float FRONT_TAKES = 0.3; // the part of the flux of a food that a front takes (ADR 0143)
#endif
#if PASS >= 9 || (PASS == 0 && JOINED)

// The value v as it is: no compiler joins or reorders what stands on its two sides (exact in flow.wgsl, with the reason).
vec4 exact(vec4 v) { return uintBitsToFloat(floatBitsToUint(v) ^ P.slime.w); }
float exactly(float v) { return uintBitsToFloat(floatBitsToUint(v) ^ P.slime.w); }
vec4 sumOf(vec4 a, vec4 b, vec4 c, vec4 d) { return exact(exact(exact(a + b) + c) + d); }
#endif
#if TERRITORY && (PASS == 1 || PASS == 5)

// What the sinks of strain s take together while its front takes flux (frontTotal in flow.wgsl): S for each covered
// port, at least one (ADR 0100).
float frontTotal(int s) { return U.take.x * U.a.x * max(1.0, texelFetch(state, ivec2(0, s), 0).w); }

// What the sink of the tube cell p takes while the front of the strain takes flux (taken in flow.wgsl, ADR 0070).
float taken(ivec2 p) {
  int s = int(U.f.z);
  float total = frontTotal(s);
  uint steps = uint(abs(texelFetch(rates, p, 0).r) * 16777216.0);
  float r = float((steps + 128u) >> 8u) * (1.0 / 65536.0);
  return total * r / texelFetch(state, ivec2(0, s), 0).x;
}
#endif

#if PASS == 1 || PASS == 8
// The edge for the pressure iteration: both cells with the ghost conductivity; 0 without a neighbour.
float ghostEdge(float a, ivec2 q) {
  if (q.x < 0) return 0.0;
  return edge(a + U.b.z, texelFetch(memory, q, 0).z + U.b.z);
}
#endif
#if PASS == 1 || PASS == 10 || PASS == 11

// The roles of a site's cell as a sign per lane: +1 gives, −1 takes, 0 neither.
vec4 roleSigns(float code) {
  uint c = uint(code);
  uvec4 d = uvec4(c % 3u, (c / 3u) % 3u, (c / 9u) % 3u, (c / 27u) % 3u);
  return vec4(equal(d, uvec4(1u))) - vec4(equal(d, uvec4(2u)));
}
#endif
#if PASS == 1 || PASS == 9

// The cell whose pressure the first two iterations of a step take off: the port of the first site that gives or
// takes, else the cell of the uniform block (referenceCell in flow.wgsl).
ivec2 referenceCell() {
  int n = int(U.d.w);
  for (int i = 0; i < SITES; i++) {
    if (i >= n) break;
    int c = port(i);
    if (c < 0) continue;
    ivec2 s = cellCoord(c);
    if (texelFetch(memory, s, 0).w > 0.0) return s;
  }
  return ivec2(U.f.xy);
}
#endif

#if PASS == 0
// The conductivity of the cell at q (openXY), 0 for none.
float conductivity(ivec2 q) {
  if (q.x < 0) return 0.0;
  return texelFetch(memory, q, 0).z;
}
#if EIGHT

#if JOINED
// The wall of a tube, as in flow.wgsl (ADR 0143).
const float SHEAR = 2.0;
const float SHEAR_MOST = 10.0;
const float THICK_TRAIL = 30.0;
const float THICK_LEAST = 0.02;
const float THICK_LAG = 0.002;
const float WALL_TICKS = 500.0;
const uint WALL_EVERY = 3u;
// The smell of new food (ADR 0143), and the smell and the supply in the lane w of the memory (smellOf and supplyIn in flow.wgsl).
const float SMELL = 1000.0;
const float SMELL_LOSS = 10.0;
const float SMELL_GROW = 0.25;
const float CLOSED_BELOW = 0.01;
float smellOf(float w) { return w >= 0.0 ? 0.0 : floor((-1.0 - w) * 0.5); }
float supplyIn(float w) { return w >= 0.0 ? 1.0 : -1.0 - w - 2.0 * smellOf(w); }

// The stored flux of the own edge k of the cell at q (fluxOf in flow.wgsl).
vec4 fluxOf(ivec2 q, int k) { return unpackF(fluxWords(fluxIn, q, k)); }

// The sum of the sizes of the fluxes over the edges of the cell p, whose conductivity is g, from the flux that the solver
// keeps (carried in flow.wgsl).
vec4 carried(ivec2 p, float g, ivec2 qe, ivec2 qw, ivec2 qs, ivec2 qn) {
  vec4 f = vec4(0.0);
  if (g <= 0.0) return f;
  ivec2 qse = diagonalXY(p, ivec2(1, 1), qe, qs);
  ivec2 qnw = diagonalXY(p, ivec2(-1, -1), qw, qn);
  ivec2 qsw = diagonalXY(p, ivec2(-1, 1), qw, qs);
  ivec2 qne = diagonalXY(p, ivec2(1, -1), qe, qn);
  if (conductivity(qe) > 0.0) f += abs(fluxOf(p, 0));
  if (conductivity(qs) > 0.0) f += abs(fluxOf(p, 1));
  if (conductivity(qse) > 0.0) f += abs(fluxOf(p, 2));
  if (conductivity(qsw) > 0.0) f += abs(fluxOf(p, 3));
  if (conductivity(qw) > 0.0) f += abs(fluxOf(qw, 0));
  if (conductivity(qn) > 0.0) f += abs(fluxOf(qn, 1));
  if (conductivity(qnw) > 0.0) f += abs(fluxOf(qnw, 2));
  if (conductivity(qne) > 0.0) f += abs(fluxOf(qne, 3));
  return f;
}
#else

// The size of the flux per lane over the diagonal edge from the cell whose conductivity is g and whose pressure is pc to
// the cell q (diagonalXY()), without its weight; 0 without the edge (diagonalFlux in flow.wgsl).
vec4 diagonalFlux(float g, vec4 pc, ivec2 q) {
  float e = edge(g, conductivity(q));
  if (e <= 0.0) return vec4(0.0);
  return abs(e * (pc - texelFetch(pressureIn, q, 0)));
}
#endif
#endif

// Whether the plasmodium covers site i: a cell of the site held food and a tube in the step before (covered in
// flow.wgsl).
bool covered(int i) { return port(i) >= 0; }

// The roles of the food site whose port is p, as a number whose digit k in base 3 is its role in lane k: 1
// gives, 2 takes, 0 neither (roleCode in flow.wgsl; flowRoles() in ../../flow.ts has the rule and the reasons).
float roleCode(ivec2 p) {
  int n = int(U.d.w);
  bool cover[SITES];
  int count = 0;
  int first = -1;
  int mine = -1;
  int c = p.y * int(W()) + p.x;
  for (int i = 0; i < SITES; i++) {
    cover[i] = i < n && covered(i);
    if (cover[i]) {
      count++;
      if (first < 0) first = i;
      if (port(i) == c) mine = i;
    }
  }
  if (mine < 0 || count < 2) return 0.0;
  int pairs = count / 2;
  uint hold = uint(U.g.x);
  float code = 0.0;
  float unit = 1.0;
  for (uint k = 0u; k < 4u; k++) {
    float digit = 0.0;
    if (count == 2) {
      digit = mine == first ? 1.0 : 2.0;
    } else {
      uint epoch = (P.grid.w + k * hold / 4u) / hold;
      uint salt = pcg(epoch ^ pcg((k + 1u) ^ pcg(P.cfg.x ^ 0x1abu)));
      uint h = pcg(uint(mine) ^ salt);
      int rank = 0;
      for (int j = 0; j < SITES; j++) {
        if (!cover[j] || j == mine) continue;
        uint other = pcg(uint(j) ^ salt);
        if (other < h || (other == h && j < mine)) rank++;
      }
      if (rank < pairs) digit = 1.0;
      else if (rank < 2 * pairs) digit = 2.0;
    }
    code += digit * unit;
    unit *= 3.0;
  }
  return code;
}

// Whether a flux runs between foods: at least two food sites gave or took in the step before, at their ports of that
// step (fed in flow.wgsl).
bool fed() {
#if TERRITORY
  // While the rules of stage 4 run, also while the front of the strain took flux in the step before (fed in flow.wgsl).
  if (texelFetch(state, ivec2(1, int(U.f.z)), 0).x != 0.0) return true;
#endif
  int found = 0;
  for (int i = 0; i < SITES; i++) {
    int c = int(texelFetch(ports, ivec2(i, int(U.f.z)), 0).y);
    if (c >= 0 && texelFetch(memory, cellCoord(c), 0).w > 0.0) {
      found++;
      if (found == 2) return true;
    }
  }
  return false;
}
#if SUPPLY

// The supply from the foods (supply in flow.wgsl, ADR 0132): a hop goes 3 cells far; over thin trail it costs THIN_LOSS in
// place of P.electrode.z; below NO_PLASM of the low level of a tube lies no plasm, below THIN of the full level it is
// thin.
const int HOP = 3;
const float THIN_LOSS = 0.37;
const float NO_PLASM = 0.45;
const float THIN = 0.4;

// The cell at c if the supply can pass it: open, and with Light shuts the way not lit (passXY in flow.wgsl).
ivec2 passXY(ivec2 c) {
  ivec2 q = openXY(c);
#if SHUT
  if (q.x >= 0 && isShut(texelFetch(env, q, 0))) return ivec2(-1);
#endif
  return q;
}

float supply(ivec2 p, float t, bool fed) {
  if (fed) return 1.0;
  if (t < NO_PLASM * U.d.y || passXY(p).x < 0) return 0.0;
#if JOINED
  bool covers = texelFetch(smelling, ivec2(0), 0).y > 0.0;
#else
  bool covers = false;
  int n = int(U.d.w);
  for (int i = 0; i < SITES; i++) {
    if (i >= n || covers) break;
    covers = covered(i);
  }
#endif
  if (!covers) return 1.0;
  float left = 0.0;
  for (int k = 0; k < 9; k++) {
    ivec2 o = ivec2(k % 3 - 1, k / 3 - 1);
    ivec2 q = passXY(p + HOP * o);
    if (k == 4 || q.x < 0) continue;
    bool way = true;
    for (int j = 1; j < HOP; j++) way = way && passXY(p + j * o).x >= 0;
#if JOINED
    if (way) left = max(left, supplyIn(texelFetch(memory, q, 0).w));
#else
    if (way) left = max(left, supplyOf(texelFetch(memory, q, 0).w));
#endif
  }
  bool thin = t < THIN * (U.d.y + 1.0 / U.d.z);
#if JOINED
  return max(0.0, exactly(left - (thin ? THIN_LOSS : P.electrode.z)));
#else
  return max(0.0, left - (thin ? THIN_LOSS : P.electrode.z));
#endif
}
#if JOINED

// Whether the cell q holds a tube before the step.
bool tubeOn(ivec2 q) { return q.x >= 0 && texelFetch(memory, q, 0).y >= U.c.z; }

// Whether the open cell p is a source of the smell of the food at c (startsAt in flow.wgsl).
bool startsAt(ivec2 p, ivec2 c) {
  ivec2 o = p - c;
  ivec2 n = ivec2(P.grid.xy);
  if (P.cfg.z == 0u) o = (o + n + n / 2) % n - n / 2;
  int far = max(abs(o.x), abs(o.y));
  if (far != 2) return far < 2;
  if (openXY(c + ivec2(abs(o.x) == 2 ? o.x / 2 : o.x, abs(o.y) == 2 ? o.y / 2 : o.y)).x < 0) return false;
  for (int k = 0; k < 9; k++) {
    if (openXY(c + ivec2(k % 3 - 1, k / 3 - 1)).x < 0) return true;
  }
  return false;
}

// The smell of new food and its signal at the open cell p after this step, below 0 at a front (smells in flow.wgsl, where the rule
// is described, ADR 0143).
vec2 smells(ivec2 p, vec4 m, bool food) {
  vec2 list = texelFetch(smelling, ivec2(0), 0).xy;
  if (list.x < 0.0) return vec2(0.0);
  float held = list.y;
  bool source = false;
  for (int i = 0; i < SITES; i++) {
    int c = int(texelFetch(smelling, ivec2(i, 0), 0).x);
    if (c < 0 || source) break;
    source = startsAt(p, cellCoord(c));
  }
  bool tube = tubeOn(p);
  float ns = 0.0;
  float ew = 0.0;
  float near = 0.0;
  for (int k = 0; k < 9; k++) {
    if (k == 4) continue;
    ivec2 o = ivec2(k % 3 - 1, k / 3 - 1);
    ivec2 n = openXY(p + o);
    if (tubeOn(n)) near = max(near, abs(texelFetch(smellIn, n, 0).y));
    ivec2 q = openXY(p + HOP * o);
    if (q.x < 0) continue;
    bool way = true;
    bool full = true;
    for (int j = 1; j < HOP; j++) {
      ivec2 b = openXY(p + j * o);
      way = way && b.x >= 0;
      full = full && tubeOn(b);
    }
    if (!way) continue;
    vec2 far = texelFetch(smellIn, q, 0).xy;
    if (o.x == 0) ns = max(ns, far.x);
    if (o.y == 0) ew = max(ew, far.x);
    if ((full || !tube) && tubeOn(q)) near = max(near, abs(far.y));
  }
  float was = texelFetch(smellIn, p, 0).x;
  float gap = exactly(abs(ns - ew));
  float s = max(ns, ew) - SMELL_LOSS;
  if (gap < SMELL_LOSS) {
    float root = exactly(sqrt(exactly(2.0 * SMELL_LOSS * SMELL_LOSS - exactly(gap * gap))));
    s = exactly(0.5 * exactly(exactly(ns + ew) - root));
  }
  s = max(s, 0.0);
  if (source) s = max(s, min(exactly(was + SMELL_GROW), SMELL));
  float signal = max(0.0, exactly(near - exactly(SMELL * P.electrode.z)));
  bool lives = tube && m.x >= CLOSED_BELOW;
  if (lives) signal = max(signal, s);
  bool front = lives && !food && held >= 2.0 && was > near && signal > 0.0;
  return vec2(s, front ? -signal : signal);
}
#endif
#endif

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  if (openXY(p).x < 0) {
#if SUPPLY
    result = vec4(U.c.w, 0.0, 0.0, -1.0);
#if JOINED
    smellOut = vec4(0.0);
#endif
#else
    result = vec4(U.c.w, 0.0, 0.0, 0.0);
#endif
    return;
  }
  vec4 m = texelFetch(memory, p, 0);
  ivec2 qe = openXY(p + ivec2(1, 0));
  ivec2 qw = openXY(p + ivec2(-1, 0));
  ivec2 qs = openXY(p + ivec2(0, 1));
  ivec2 qn = openXY(p + ivec2(0, -1));
  // The flux through the cell per lane: half the sum of the absolute fluxes over its edges.
#if JOINED
  vec4 flux = carried(p, m.z, qe, qw, qs, qn);
#else
  vec4 pc = texelFetch(pressureIn, p, 0);
  vec4 flux = vec4(0.0);
  float ge = edge(m.z, conductivity(qe));
  float gw = edge(m.z, conductivity(qw));
  float gs = edge(m.z, conductivity(qs));
  float gn = edge(m.z, conductivity(qn));
  if (ge > 0.0) flux += abs(ge * (pc - texelFetch(pressureIn, qe, 0)));
  if (gw > 0.0) flux += abs(gw * (pc - texelFetch(pressureIn, qw, 0)));
  if (gs > 0.0) flux += abs(gs * (pc - texelFetch(pressureIn, qs, 0)));
  if (gn > 0.0) flux += abs(gn * (pc - texelFetch(pressureIn, qn, 0)));
#if EIGHT
  // Over 8 edges (ADR 0086): the 4 axis edges with the weight AXIS, the 4 diagonal edges with DIAG (update in flow.wgsl).
  vec4 across = diagonalFlux(m.z, pc, diagonalXY(p, ivec2(1, 1), qe, qs))
    + diagonalFlux(m.z, pc, diagonalXY(p, ivec2(-1, -1), qw, qn))
    + diagonalFlux(m.z, pc, diagonalXY(p, ivec2(-1, 1), qw, qs))
    + diagonalFlux(m.z, pc, diagonalXY(p, ivec2(1, -1), qe, qn));
  flux = AXIS * flux + DIAG * across;
#endif
#endif
  flux *= 0.5;
#if JOINED
  // What D goes to: the mean of Q² over the two lanes with the older roles, over SHEAR² √D (update in flow.wgsl, ADR 0143,
  // ADR 0152).
  uint hold = uint(U.g.x);
  uvec4 age = (uvec4(P.grid.w + hold - 1u) + uvec4(0u, 1u, 2u, 3u) * hold / 4u) % hold;
  vec4 settled = vec4(greaterThanEqual(age, uvec4(hold / 2u)));
  vec4 power = exact(flux * flux) * settled;
  float root = exactly(sqrt(max(m.x, U.d.x)));
  float most = exactly(sumOf(power.xxxx, power.yyyy, power.zzzz, power.wwww).x * (0.5 / (SHEAR * SHEAR)));
  float mean = min(SHEAR_MOST, exactly(most * exactly(1.0 / root)));
#else
  // f(Q) per lane and its mean. pow(0, gamma) is 0 by hand: GLSL leaves it undefined.
  vec4 qg = mix(pow(max(flux, vec4(1e-30)), vec4(U.a.y)), vec4(0.0), lessThanEqual(flux, vec4(0.0)));
  vec4 f = qg / (1.0 + qg);
  float mean = (f.x + f.y + f.z + f.w) * 0.25;
#endif
  // A cell that held a tube adapts while a flux runs between foods (Tero 2007, Eq. 5). Ground without a tube has at
  // most the memory of fresh ground; a smaller memory stays, and the mark fades slowly (update in flow.wgsl).
  float d = m.x;
  if (m.y >= U.c.z) {
    if (fed()) d = max(U.d.x, d + U.a.z * (mean - d));
    // With the joined rules (update in flow.wgsl, ADR 0133).
    else if (P.electrode.w > 0.0) d = max(d, d + U.a.z * (U.c.w - d));
  } else {
    d = min(U.c.w, max(d, U.d.x) * (1.0 + U.a.w));
  }
  // The tube body follows the plasmodium of the strain, which the trail of the strain shows (ADR 0031).
  float t = texelFetch(trail, p, 0)[int(U.f.z)];
  float presence = clamp((t - U.d.y) * U.d.z, 0.0, 1.0);
#if JOINED
  float old = bodyOf(m.y);
  float next = old + U.c.y * (presence - old);
  bool tube = next >= U.c.z;
  // Each tube that goes leaves the mark (update in flow.wgsl, ADR 0143).
  if (m.y >= U.c.z && !tube) d = U.d.x;
  // An arm that grows to new food takes marked ground as fresh ground.
  bool led = smellOf(m.w) > 0.0;
  if (m.y < U.c.z && tube && led) d = max(d, U.c.w);
  // The wall gets a tick older every WALL_EVERY steps, and that of a new arm counts from WALL_TICKS + 1 on. `held` is the body and
  // the age, `body` the body as it is stored.
  float ticks = 0.0;
  if (tube) {
    float was = floor(m.y * 0.5);
    float tick = P.grid.w % WALL_EVERY == 0u ? 1.0 : 0.0;
    if (led && was <= WALL_TICKS) ticks = WALL_TICKS + 1.0;
    else ticks = min(was > WALL_TICKS ? 2.0 * WALL_TICKS + 1.0 : WALL_TICKS, was + tick);
  }
  float held = exactly(min(next, 1.0) + 2.0 * ticks);
  float body = bodyOf(held);
#else
  float body = m.y + U.c.y * (presence - m.y);
  // A starved tube that vanishes leaves its ground at the floor of the memory (ADR 0054; update in flow.wgsl).
  if (m.y >= U.c.z && body < U.c.z && d * d < U.e.y) d = U.d.x;
#endif
  // Only a cell with a tube conducts: food that the plasmodium does not cover is open ground, as any other.
  bool food = texelFetch(env, p, 0).g > 0.0;
  float g = 0.0;
#if JOINED
  if (tube) {
    // The thickness h of the tube, which follows its plasm slowly (update in flow.wgsl).
    float share = min(1.0, exactly(t * (1.0 / THICK_TRAIL)));
    float aim = max(THICK_LEAST, exactly(share * share));
    float h = aim;
    if (!food && m.y >= U.c.z && m.z > 0.0) {
      float full = exactly(old * exactly(U.b.x + m.x));
      h = clamp(exactly(m.z * exactly(1.0 / full)), 0.0, 1.0);
      h = exactly(h + exactly(THICK_LAG * exactly(aim - h)));
    }
    g = body * (food ? U.b.y : exactly(exactly(U.b.x + d) * h));
  }
#else
  if (body >= U.c.z) g = body * (food ? U.b.y : U.b.x + d);
#endif
  // The roles, if this cell is the port of a food site that the plasmodium covers (roleCode()).
  float code = 0.0;
#if JOINED
  // A port whose tube vanishes in this step has no role (update in flow.wgsl).
  if (food && m.y >= U.c.z && g > 0.0) code = roleCode(p);
#else
  if (food && m.y >= U.c.z) code = roleCode(p);
#endif
#if SUPPLY
#if JOINED
  // The smell counts for the agents only where it is as strong as its signal (update in flow.wgsl).
  vec2 smell = smells(p, m, food);
  float nose = smell.x >= abs(smell.y) ? floor(smell.x) : 0.0;
  if (code == 0.0) code = exactly(exactly(-1.0 - supply(p, t, food && m.y >= U.c.z)) - 2.0 * nose);
  smellOut = vec4(smell, 0.0, 0.0);
#else
  if (code == 0.0) code = -1.0 - supply(p, t, food && m.y >= U.c.z);
#endif
#endif
#if JOINED
  result = vec4(d, held, g, code);
#else
  result = vec4(d, body, g, code);
#endif
}
#elif PASS == 1
// The share of its flux that the site at this port gives or takes, per lane: all of it while its pressure lies within
// the limit U.g.y of the mean pressure of the sites that give or take in at least one lane, and none beyond (headroom
// in flow.wgsl).
vec4 headroom(vec4 pc, vec4 signs) {
  int n = int(U.d.w);
  vec4 level = vec4(0.0);
  float count = 0.0;
  for (int i = 0; i < SITES; i++) {
    if (i >= n) break;
    int c = port(i);
    if (c < 0) continue;
    ivec2 s = cellCoord(c);
    if (texelFetch(memory, s, 0).w > 0.0) {
      level += texelFetch(pressureIn, s, 0);
      count += 1.0;
    }
  }
  if (count > 0.0) level /= count;
  return clamp((U.g.y - signs * (pc - level)) * U.g.z, vec4(0.0), vec4(1.0));
}
#if TERRITORY

// What the sinks of the strain take and what its sources give at the cell p, whose conductivity is g, in this step
// (sinksAndSources in flow.wgsl, ADR 0070).
float sinksAndSources(ivec2 p, float g) {
  int s = int(U.f.z);
  if (texelFetch(state, ivec2(1, s), 0).x == 0.0) return 0.0;
  // R, C, N and the covered ports P.
  vec4 sums = texelFetch(state, ivec2(0, s), 0);
  float total = frontTotal(s);
  int c = p.y * W() + p.x;
  float q = 0.0;
  if (g > 0.0) {
    q -= taken(p);
    if (sums.w == 0.0) q += total / sums.y;
  }
  // Only a cell with food is the port of a site.
  if (sums.w > 0.0 && texelFetch(env, p, 0).g > 0.0) {
    int n = int(U.d.w);
    for (int i = 0; i < SITES; i++) {
      if (i >= n) break;
      if (port(i) == c) q += total / sums.w;
    }
  }
  return q;
}
#endif

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  if (openXY(p).x < 0) {
    result = vec4(0.0);
    return;
  }
  vec4 m = texelFetch(memory, p, 0);
  ivec2 qe = openXY(p + ivec2(1, 0));
  ivec2 qw = openXY(p + ivec2(-1, 0));
  ivec2 qs = openXY(p + ivec2(0, 1));
  ivec2 qn = openXY(p + ivec2(0, -1));
  float ee = ghostEdge(m.z, qe);
  float ew = ghostEdge(m.z, qw);
  float es = ghostEdge(m.z, qs);
  float en = ghostEdge(m.z, qn);
#if EIGHT
  // Over 8 edges (ADR 0086): the axis edges with the weight AXIS, the diagonal edges with DIAG, each with the ghost
  // conductivity on both cells (pressure in flow.wgsl).
  ivec2 qse = diagonalXY(p, ivec2(1, 1), qe, qs);
  ivec2 qnw = diagonalXY(p, ivec2(-1, -1), qw, qn);
  ivec2 qsw = diagonalXY(p, ivec2(-1, 1), qw, qs);
  ivec2 qne = diagonalXY(p, ivec2(1, -1), qe, qn);
  float ese = ghostEdge(m.z, qse);
  float enw = ghostEdge(m.z, qnw);
  float esw = ghostEdge(m.z, qsw);
  float ene = ghostEdge(m.z, qne);
  float sum = AXIS * (ee + ew + es + en) + DIAG * (ese + enw + esw + ene);
#else
  float sum = ee + ew + es + en;
#endif
  vec4 pc = texelFetch(pressureIn, p, 0);
  vec4 before = texelFetch(pressureBefore, p, 0);
  vec4 next = pc;
  if (sum > 0.0) {
    vec4 acc = vec4(0.0);
    if (ee > 0.0) acc += ee * texelFetch(pressureIn, qe, 0);
    if (ew > 0.0) acc += ew * texelFetch(pressureIn, qw, 0);
    if (es > 0.0) acc += es * texelFetch(pressureIn, qs, 0);
    if (en > 0.0) acc += en * texelFetch(pressureIn, qn, 0);
#if EIGHT
    vec4 across = vec4(0.0);
    if (ese > 0.0) across += ese * texelFetch(pressureIn, qse, 0);
    if (enw > 0.0) across += enw * texelFetch(pressureIn, qnw, 0);
    if (esw > 0.0) across += esw * texelFetch(pressureIn, qsw, 0);
    if (ene > 0.0) across += ene * texelFetch(pressureIn, qne, 0);
    acc = AXIS * acc + DIAG * across;
#endif
    // Kirchhoff's law of the cell, with the flux that a site gives or takes.
    vec4 given = vec4(0.0);
    if (m.w > 0.0) {
      vec4 signs = roleSigns(m.w);
      given = signs * U.a.x * headroom(pc, signs);
    }
#if TERRITORY
    // The same in every lane: what the sinks take and the sources give (ADR 0070).
    given += vec4(sinksAndSources(p, m.z));
#endif
    vec4 balanced = (acc + given) / sum;
    vec4 jacobi = pc + U.c.x * (balanced - pc);
    if (recentre == 2) before -= texelFetch(pressureBefore, referenceCell(), 0);
    // Only a cell that conducts takes the momentum of the iteration (pressure in flow.wgsl).
    float omega = m.z > 0.0 ? U.b.w : 1.0;
    next = omega * jacobi + (1.0 - omega) * before;
  }
  if (recentre == 1) next -= texelFetch(pressureIn, referenceCell(), 0);
  result = next;
}
#elif PASS == 2
// The memory of strain s at cell q.
vec4 memoryOf(int s, ivec2 q) {
  if (s == 1) return texelFetch(memory1, q, 0);
  if (s == 2) return texelFetch(memory2, q, 0);
  if (s == 3) return texelFetch(memory3, q, 0);
  return texelFetch(memory, q, 0);
}

// The first entry of block b of the list of cells whose cell is open and holds food and a tube of strain s in the memory
// before the step, counted in the block, or −1 (blocks in flow.wgsl).
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  int w = W();
  int s = at.y / hitRows;
  int b = (at.y % hitRows) * w + at.x;
  float hit = -1.0;
  if (b < int(U.f.w)) {
    for (int o = 0; o < 64; o++) {
      int k = b * 64 + o;
      int c = int(texelFetch(cells, ivec2(k % w, k / w), 0).r);
      if (c < 0) break;
      ivec2 q = cellCoord(c);
      vec4 e = texelFetch(env, q, 0);
      if (!isWall(e) && e.g > 0.0 && (s == bareRow || memoryOf(s, q).y >= U.c.z)) {
        hit = float(o);
        break;
      }
    }
  }
  result = vec4(hit, 0.0, 0.0, 0.0);
}
#elif PASS == 6
// The quarters of the block in which a cell conducts, as 4 bits: north-west, north-east, south-west, south-east (find in
// flow.wgsl).
void main() {
  ivec2 b = ivec2(gl_FragCoord.xy);
  uint quarters = 0u;
  for (int k = 0; k < 64; k++) {
    ivec2 o = ivec2(k % 8, k / 8);
    ivec2 p = 8 * b + o;
    if (p.x >= W() || p.y >= H()) continue;
    if (texelFetch(memory, p, 0).z > 0.0) quarters |= 1u << (o.x / 4 + 2 * (o.y / 4));
  }
  result = uvec4(quarters, 0u, 0u, 0u);
}
#elif PASS == 7
// The quarters that lie next to the block, for the 3 × 3 blocks around it.
const uint NEAR[9] = uint[9](8u, 12u, 4u, 10u, 15u, 5u, 2u, 3u, 1u);

// What the block does for the strain of the pass: 1 while it works, 2 in the step in which it stops, else 0 (gather in
// flow.wgsl, where the rule is described).
void main() {
  ivec2 b = ivec2(gl_FragCoord.xy);
  ivec2 n = textureSize(quarters, 0);
  bool periodic = P.cfg.z == 0u;
  bool on = false;
  for (int k = 0; k < 9; k++) {
    ivec2 q = b + ivec2(k % 3 - 1, k / 3 - 1);
    if (periodic) q = (q + n) % n;
    if (any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, n))) continue;
    on = on || (texelFetch(quarters, q, 0).r & (periodic ? 15u : NEAR[k])) != 0u;
  }
  bool was = texelFetch(blocksBefore, b, 0).r == 1u;
  result = uvec4(on ? 1u : was ? 2u : 0u, 0u, 0u, 0u);
}
#elif PASS == 8
bool working(ivec2 q) { return texelFetch(blocks, q / 8, 0).r == 1u; }

// The 4 roots as half floats (packRoots in flow.wgsl). The rounding is by hand, to the nearest and to the even one of two.
uvec2 packRoots(vec4 v) {
  uvec4 b = floatBitsToUint(v);
  vec4 r = uintBitsToFloat((b + 0xfffu + ((b >> 13u) & 1u)) & 0xffffe000u);
  return uvec2(packHalf2x16(r.xy), packHalf2x16(r.zw));
}

// The roots of the conductances of the own edges, which stay the same for all iterations of a step (links in flow.wgsl). A
// block that stops gets none: then the first two pairs of iterations leave no pressure and no flux in both copies.
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  result = uvec4(0u);
  if (!working(p)) return;
  vec4 s = vec4(0.0);
  vec4 m = texelFetch(memory, p, 0);
  if (openXY(p).x >= 0) {
    ivec2 qe = openXY(p + ivec2(1, 0));
    ivec2 qw = openXY(p + ivec2(-1, 0));
    ivec2 qs = openXY(p + ivec2(0, 1));
    ivec2 to[4] = ivec2[4](qe, qs, diagonalXY(p, ivec2(1, 1), qe, qs), diagonalXY(p, ivec2(-1, 1), qw, qs));
    for (int k = 0; k < 4; k++) {
      if (to[k].x >= 0 && working(to[k])) s[k] = sqrt(ghostEdge(m.z, to[k]));
    }
  }
  result.xy = packRoots(s);
  if (m.w > 0.0 || texelFetch(smellIn, p, 0).y < 0.0) result.x |= GIVES;
}
#elif PASS == 9
// Before every second iteration, as a pass of flow.wgsl runs two. Texel 0: the mean pressure of the sites that give or take
// (meanLevel). Texel 1: the pressure of the reference cell at the start of the step, which the first iteration takes off
// every pressure that it reads (startLevel); 0 later in the step. A block at rest holds no pressure. One that stops in this step
// still has the old one here, which `links` in flow.wgsl has cleared: so it counts as 0 too.
void main() {
  ivec2 at = referenceCell();
  bool on = first == 1 && texelFetch(blocks, at / 8, 0).r == 1u;
  vec4 start = on ? texelFetch(pressureIn, at, 0) : vec4(0.0);
  if (int(gl_FragCoord.x) == 1) {
    result = start;
    return;
  }
  vec4 level = vec4(0.0);
  float count = 0.0;
  int n = int(U.d.w);
  for (int i = 0; i < SITES; i++) {
    if (i >= n) break;
    int c = port(i);
    if (c < 0) continue;
    ivec2 s = cellCoord(c);
    if (texelFetch(memory, s, 0).w > 0.0) {
      level = exact(level + exact(texelFetch(pressureIn, s, 0) - start));
      count += 1.0;
    }
  }
  result = level / max(1.0, count);
}
#elif PASS == 12
// Where the food of site i smells, or −1 (sourceOf in flow.wgsl): the last row of the ports.
int sourceOf(int i) { return int(texelFetch(ports, ivec2(i, textureSize(ports, 0).y - 1), 0).x); }

bool covered(int i) { return port(i) >= 0; }

// The foods that smell for the strain of the pass in this step, once for all cells (smelling in flow.wgsl). Texel i: x the cell of
// the food number i that smells, −1 behind the last one; y how many foods the strain covers.
void main() {
  int sites = int(U.d.w);
  vec4 level = vec4(0.0);
  float held = 0.0;
  for (int i = 0; i < SITES; i++) {
    if (i >= sites) break;
    if (covered(i)) {
      level = exact(level + texelFetch(pressureIn, cellCoord(port(i)), 0));
      held += 1.0;
    }
  }
  level = exact(level / max(1.0, held));
  int before = int(gl_FragCoord.x);
  float found = -1.0;
  for (int i = 0; i < SITES; i++) {
    if (i >= sites) break;
    if (covered(i)) {
      if (held < 2.0) continue;
      vec4 off = abs(exact(texelFetch(pressureIn, cellCoord(port(i)), 0) - level));
      if (max(max(off.x, off.y), max(off.z, off.w)) < U.g.y - 1.0 / U.g.z) continue;
    }
    int cell = sourceOf(i);
    if (cell < 0) continue;
    if (before == 0) {
      found = float(cell);
      break;
    }
    before--;
  }
  result = vec4(found, held, 0.0, 0.0);
}
#elif PASS == 10 || PASS == 11
const vec4 WEIGHTS = vec4(AXIS, AXIS, DIAG, DIAG);
const vec4 SPEEDS = CARRY * WEIGHTS;

// gainOf and keepOf in flow.wgsl: what a drop adds to the flux of an edge, and the share of its flux that the edge keeps.
vec4 gainOf(vec4 s) { return exact(s + exact(DAMP * exact(s * s))); }
vec4 keepOf(vec4 s) { return s / exact(s + exact(CARRY * exact(1.0 + exact(DAMP * s)))); }

// The sum of 4 roots with the weights of their edges.
float weighted(vec4 v) {
  vec4 w = exact(v * WEIGHTS);
  return sumOf(w.xxxx, w.yyyy, w.zzzz, w.wwww).x;
}

vec4 rootsAt(uvec2 w) { return vec4(unpackHalf2x16(w.x & ~GIVES), unpackHalf2x16(w.y)); }
vec4 rootsOf(ivec2 q) { return rootsAt(texelFetch(roots, q, 0).xy); }

// The flux that a food gives, solved together with the pressure of its cell (limitAt in flow.wgsl).
vec4 limitAt(vec4 level, vec4 acc, float sum, float inv, vec4 signs, float much) {
  vec4 rest = signs * exact(exact(acc * inv) - level);
  vec4 most = exact(vec4(much * inv));
  vec4 full = exact(rest + most);
  vec4 part = exact(rest + exact(exact(most * U.g.y) * U.g.z)) / exact(1.0 + exact(most * U.g.z));
  vec4 there = mix(full, part, greaterThan(full, vec4(U.g.y - 1.0 / U.g.z)));
  there = mix(there, rest, greaterThanEqual(rest, vec4(U.g.y)));
  return exact(signs * exact(there - rest) * sum);
}

// The pressure of a cell before the first iteration of the two, and after it. PASS 10 has only the first.
struct Cell {
  vec4 before;
  vec4 mid;
};
Cell cellAt(ivec2 q, vec4 start) {
  Cell c;
  c.before = exact(texelFetch(pressureIn, q, 0) - start);
#if PASS == 11
  c.mid = exact(texelFetch(pressureMid, q, 0));
#endif
  return c;
}

// The flux of an edge from a to b after an iteration, from the flux before it: the edge keeps the share `keep` and gains
// `gain` for each unit of the drop.
vec4 follow(float keep, float gain, vec4 flux, vec4 drop) { return exact(exact(keep * flux) + exact(gain * drop)); }
vec4 fluxAfter(float keep, float gain, uvec3 words, Cell a, Cell b) {
  vec4 flux = follow(keep, gain, unpackF(words), a.before - b.before);
#if PASS == 11
  // PASS 10 did not store this flux. So it gets the rounding of the store here.
  flux = follow(keep, gain, storedF(flux), a.mid - b.mid);
#endif
  return flux;
}

// One iteration at a cell, or the second of two (solve in flow.wgsl, where the solver is described): the flux of its 4 own edges
// and of the 4 edges that end at it, then its pressure. The neighbour computes the same flux for the edge that it owns, to
// the last bit. An edge without a root keeps nothing and gains nothing, so its flux is 0. The edges are written out one by
// one: a loop over them is slower.
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 n = ivec2(W(), H());
  result = vec4(0.0);
#if PASS == 11
  edge0 = edge1 = edge2 = uvec4(0u);
#endif
  uvec2 mine = texelFetch(roots, p, 0).xy;
  vec4 s = rootsAt(mine);
  // The columns and the rows beside the cell, and the cells whose own edges end here: west, north, north-west, north-east.
  ivec2 lo = ivec2(wrapAxis(p.x - 1, n.x), wrapAxis(p.y - 1, n.y));
  ivec2 hi = ivec2(wrapAxis(p.x + 1, n.x), wrapAxis(p.y + 1, n.y));
  ivec2 qw = ivec2(lo.x, p.y);
  ivec2 qn = ivec2(p.x, lo.y);
  ivec2 qnw = lo;
  ivec2 qne = ivec2(hi.x, lo.y);
  vec4 t = vec4(rootsOf(qw).x, rootsOf(qn).y, rootsOf(qnw).z, rootsOf(qne).w);
  vec4 gs = gainOf(s);
  vec4 gt = gainOf(t);
  float sum = weighted(gs) + weighted(gt);
  // A cell without an edge holds no pressure and no flux.
  if (sum == 0.0) return;
  vec4 start = first == 1 ? texelFetch(levels, ivec2(1, 0), 0) : vec4(0.0);
  Cell here = cellAt(p, start);
  vec4 a = keepOf(s);
  vec4 g = exact(exact(a * gs) * SPEEDS);
  uvec4 was0 = texelFetch(fluxIn, ivec3(p, 0), 0);
  uvec4 was1 = texelFetch(fluxIn, ivec3(p, 1), 0);
  uvec4 was2 = texelFetch(fluxIn, ivec3(p, 2), 0);
  vec4 east = fluxAfter(a.x, g.x, was0.xyz, here, cellAt(ivec2(hi.x, p.y), start));
  vec4 south = fluxAfter(a.y, g.y, was1.xyz, here, cellAt(ivec2(p.x, hi.y), start));
  vec4 southEast = fluxAfter(a.z, g.z, was2.xyz, here, cellAt(hi, start));
  vec4 southWest = fluxAfter(a.w, g.w, uvec3(was0.w, was1.w, was2.w), here, cellAt(ivec2(lo.x, hi.y), start));
  vec4 b = keepOf(t);
  vec4 h = exact(exact(b * gt) * SPEEDS);
  vec4 west = fluxAfter(b.x, h.x, fluxWords(fluxIn, qw, 0), cellAt(qw, start), here);
  vec4 north = fluxAfter(b.y, h.y, fluxWords(fluxIn, qn, 1), cellAt(qn, start), here);
  vec4 northWest = fluxAfter(b.z, h.z, fluxWords(fluxIn, qnw, 2), cellAt(qnw, start), here);
  vec4 northEast = fluxAfter(b.w, h.w, fluxWords(fluxIn, qne, 3), cellAt(qne, start), here);
#if PASS == 11
  uvec3 last = packF(southWest);
  edge0 = uvec4(packF(east), last.x);
  edge1 = uvec4(packF(south), last.y);
  edge2 = uvec4(packF(southEast), last.z);
  vec4 pc = here.mid;
#else
  vec4 pc = here.before;
#endif
  // The pressure moves by what leaves the cell, before the flux is stored.
  vec4 off = exact(sumOf(east, south, southEast, southWest) - sumOf(west, north, northWest, northEast));
  float r = exact(vec4(STIFF * sum)).x;
  float inv = exact(vec4(1.0 / r)).x;
  if ((mine.x & GIVES) != 0u) {
    vec4 acc = exact(exact(r * pc) - off);
    vec4 level = texelFetch(levels, ivec2(0, 0), 0);
    // A cell without a role is a front (pushed in flow.wgsl).
    float role = texelFetch(memory, p, 0).w;
    vec4 signs = vec4(-1.0);
    float much = exactly(FRONT_TAKES * U.a.x);
    if (role > 0.0) {
      signs = roleSigns(role);
      much = U.a.x;
    }
    result = exact(acc + limitAt(level, acc, r, inv, signs, much)) * inv;
  } else {
    result = pc - exact(off * inv);
  }
}
#elif PASS == 3
// Lane l of site i and strain s: every 64th block of the site from the block l on, up to the first block with a hit
// (sites in flow.wgsl). x the block, y the entry in it, or −1.
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  int i = at.x;
  int s = at.y / 64;
  int lane = at.y % 64;
  int w = W();
  vec4 found = vec4(-1.0, -1.0, 0.0, 0.0);
  if (i < int(U.d.w)) {
    int first = int(U.sites[i].z) / 64;
    int end = (int(U.sites[i].z) + int(U.sites[i].w) + 63) / 64;
    for (int b = first + lane; b < end; b += 64) {
      float hit = texelFetch(hits, ivec2(b % w, s * hitRows + b / w), 0).x;
      if (hit >= 0.0) {
        found = vec4(float(b), hit, 0.0, 0.0);
        break;
      }
    }
  }
  result = found;
}
#elif PASS == 5
// What the sensors of the strain read of its flow (agents.frag driftOf(), ADR 0075), from the flow of the step before:
// the mean pressure of the four lanes, and in `share` what the sink of the cell takes over its conductivity, 0 at a
// cell without a tube and while the front takes no flux (`takes` in flow.wgsl).
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 pr = texelFetch(pressureIn, p, 0);
  result = vec4((pr.x + pr.y + pr.z + pr.w) * 0.25);
  float g = texelFetch(memory, p, 0).z;
  float t = 0.0;
  if (g > 0.0 && texelFetch(state, ivec2(1, int(U.f.z)), 0).x != 0.0) t = taken(p) / g;
  share = vec4(t);
}
#else
// The port of site i (x of the texel) for strain s (y of the texel): the cell of the least entry of the lanes of
// PASS 3, else −1; the port of the step before moves to y (sites in flow.wgsl).
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  int least = -1;
  for (int lane = 0; lane < 64; lane++) {
    vec4 hit = texelFetch(lanes, ivec2(at.x, at.y * 64 + lane), 0);
    if (hit.x < 0.0) continue;
    int j = int(hit.x) * 64 + int(hit.y);
    if (least < 0 || j < least) least = j;
  }
  float found = -1.0;
  int w = W();
  if (least >= 0) found = texelFetch(cells, ivec2(least % w, least / w), 0).r;
  result = vec4(found, texelFetch(portsIn, at, 0).x, 0.0, 0.0);
}
#endif
